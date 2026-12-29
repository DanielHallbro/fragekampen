'use strict';
// End-to-end test for Frågekampen against the real server.
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const SOURCE = path.resolve(__dirname, '..', '..');
const SCRATCH = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'fk-e2e-'));
// Frozen copy (without dist/, which holds the large build output), so edits to the question files during the run (another agent edits them) can't change the boards between restarts.
const PROJECT = path.join(SCRATCH, `snap-${Date.now()}`);
fs.cpSync(SOURCE, PROJECT, { recursive: true, filter: (f) => !/(^|\/)(state\.json|history\.json|\.git|dist|egna\.json(\.tmp)?|saved-boards\.json(\.tmp)?)$/.test(f) });
const STATE = path.join(SCRATCH, `state-${Date.now()}.json`);
const HISTORY = path.join(SCRATCH, `history-${Date.now()}.json`);
// Own questions in a file of their own, so the user's bank/egna.json is never touched.
const EGNA = path.join(SCRATCH, `egna-${Date.now()}.json`);
// Saved rounds too, so the user's saved-boards.json is never touched.
const SAVED = path.join(SCRATCH, `saved-${Date.now()}.json`);
const PORT = 3999;
// E2E_BIN=dist/Fragekampen-mac-arm64: test the packaged app (tools/build.js) instead of node server.js. It must be built from
// the same source, since the boards below are read from this copy. HOME points at the scratch folder, so ~/Frågekampen is never touched.
const BIN = process.env.E2E_BIN ? path.resolve(process.env.E2E_BIN) : null;
// E2E_PHONE_ADDR=127.0.0.1: phones connect over loopback (still with the LAN Host header), for when the firewall
// hasn't allowed a freshly built binary on the LAN address yet.
const PHONE_ADDR = process.env.E2E_PHONE_ADDR || null;
// The boards as the server sees them: ids in questions.js looked up in the bank.
const LOADED = require(path.join(PROJECT, 'bank.js')).loadAll(PROJECT);
if (LOADED.error) throw new Error(LOADED.error);
const Q = LOADED.boards, BANK = LOADED.bank;
const { RANDOM_NAME: RANDOM, boardIds } = require(path.join(PROJECT, 'bank.js'));
const readHistory = () => JSON.parse(fs.readFileSync(HISTORY, 'utf8'));
const { EARLY_LOCK_MS, COLLECT_MS, OPEN_MS, outOfReach } = require(path.join(PROJECT, 'game.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The seed for the game's randomness (FRAGEKAMPEN_SEED, test only): random boards, repairs, doubles and who starts.
// E2E_SEED=<n> reruns a failed run with the same picks; otherwise a new seed every run.
if (process.env.E2E_SEED !== undefined && !/^\d{1,10}$/.test(process.env.E2E_SEED)) throw new Error('E2E_SEED must be a whole number');
const SEED = process.env.E2E_SEED !== undefined ? Number(process.env.E2E_SEED) % 2 ** 32 : require('node:crypto').randomInt(2 ** 32);
console.log(`e2e seed: ${SEED} (rerun with E2E_SEED=${SEED})`);

// ---------- checks ----------
// check(cond, label, detail?): detail is shown only on failure. It can be a function (evaluated only then), a value,
// or { expected, actual }. Long values are cut short.
let passed = 0; const failures = [];
let FIRST_CONTEXT = null; // the TV's phase and round at the first failure
let CONTEXT_TV = null;    // the main TV client, set in main()
const short = (x, n = 240) => {
  let t;
  try { t = typeof x === 'string' ? x : JSON.stringify(x); } catch { t = String(x); }
  if (t === undefined) t = String(x);
  t = t.replace(/\s*\n\s*/g, ' | ');
  return t.length > n ? `${t.slice(0, n)}… (${t.length} chars)` : t;
};
function describe(detail) {
  if (detail === undefined) return '';
  try {
    const d = typeof detail === 'function' ? detail() : detail;
    if (d && typeof d === 'object' && !Array.isArray(d) && ('expected' in d || 'actual' in d)) return `expected ${short(d.expected)}, got ${short(d.actual)}`;
    return short(d);
  } catch (e) { return `(detail failed: ${e.message})`; }
}
function tvContext() {
  const s = CONTEXT_TV && CONTEXT_TV.st;
  if (!s) return 'no TV state yet';
  return short({ phase: s.phase, round: s.round, seq: s.seq, used: s.used && s.used.length, players: (s.players || []).map((p) => `${p.name}:${p.score}`), clue: s.clue ? { cat: s.clue.cat, value: s.clue.value, opening: s.clue.opening, buzz: s.clue.buzz } : undefined }, 400);
}
function check(cond, msg, detail) {
  if (cond) { passed++; return true; }
  const d = describe(detail);
  failures.push(d ? `${msg}\n     ${d}` : msg);
  if (!FIRST_CONTEXT) FIRST_CONTEXT = { msg, tv: tvContext() };
  console.log('FAIL:', msg);
  if (d) console.log('     ', d);
  return false;
}
// Shorthands that say what came back when they fail.
const eq = (actual, expected, msg) => check(JSON.stringify(actual) === JSON.stringify(expected), msg, { expected, actual });
const status = (res, code, msg) => check(res.status === code, msg, () => ({ expected: code, actual: `${res.status} ${short(res.text || '', 160)}` }));
const accepted = (body, msg) => check(!!(body && body.ok), msg, () => ({ expected: 'ok', actual: body }));
// What a request got back, for a check on its status or body.
const said = (r) => () => `${r.status} ${short(r.text || '', 200)}`;
const modeOf = (f) => { try { return (fs.statSync(f).mode & 0o777).toString(8); } catch (e) { return e.code; } };
const modeIs = (f, m, msg) => check(modeOf(f) === m.toString(8), msg, () => ({ expected: m.toString(8), actual: `${modeOf(f)} (${f})` }));
const refused = (body, msg) => check(!!body && body.ok === false, msg, () => ({ expected: 'refused', actual: body }));

// ---------- server output, kept for the report on failure ----------
const OUTPUTS = []; // { name, lines } for every process the test starts; app-mode logs are read from their files
const LOG_FILES = []; // { name, file }
const CHILDREN = []; // every process started here, stopped at the end if one is still running
function capture(name, p) {
  const o = { name, lines: [], rest: '' };
  OUTPUTS.push(o); CHILDREN.push(p);
  const add = (tag) => (d) => {
    const parts = (o.rest + d).split('\n'); o.rest = parts.pop();
    for (const l of parts) { o.lines.push(tag + l); if (o.lines.length > 400) o.lines.shift(); }
  };
  if (p.stdout) p.stdout.on('data', add(''));
  if (p.stderr) p.stderr.on('data', add('[err] '));
  p.on('exit', (code, sig) => { if (o.rest) o.lines.push(o.rest); o.rest = ''; o.lines.push(`(exited ${code ?? sig})`); });
}
const tail = (lines, n = 40) => (lines.length > n ? [`… (${lines.length - n} earlier lines)`, ...lines.slice(-n)] : lines);
function report() {
  if (FIRST_CONTEXT) console.log(`first failure: ${FIRST_CONTEXT.msg.split('\n')[0]}\n  TV then: ${FIRST_CONTEXT.tv}`);
  for (const o of OUTPUTS) {
    const lines = o.rest ? [...o.lines, o.rest] : o.lines;
    if (!lines.length) continue;
    console.log(`\n--- ${o.name}: last lines of output ---`);
    for (const l of tail(lines)) console.log('  ' + l);
  }
  for (const { name, file } of LOG_FILES) {
    let lines; try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch { continue; }
    console.log(`\n--- ${name}: last lines of ${path.basename(file)} ---`);
    for (const l of tail(lines)) console.log('  ' + l);
  }
}

// ---------- server ----------
let srv = null, LAN = null, starts = 0;
function startServer() {
  return new Promise((resolve, reject) => {
    srv = spawn(BIN || process.execPath, BIN ? [] : ['server.js'], { cwd: PROJECT, env: { ...process.env, NO_OPEN: '1', PORT: String(PORT), STATE_FILE: STATE, HISTORY_FILE: HISTORY, EGNA_FILE: EGNA, SAVED_FILE: SAVED, COUNTDOWN: '1', FRAGEKAMPEN_SEED: String(SEED), ...(BIN ? { HOME: SCRATCH, FRAGEKAMPEN_APP: '0' } : {}) } });
    capture(`server on ${PORT}, start ${++starts}`, srv);
    let out = '';
    const t = setTimeout(() => reject(new Error('server did not start: ' + out)), 8000);
    srv.stdout.on('data', (d) => {
      out += d;
      const m = /Mobiler:\s+(\S+)/.exec(out);
      if (m) { clearTimeout(t); LAN = m[1]; resolve(out); }
    });
    srv.stderr.on('data', (d) => { out += d; process.stderr.write('[srv] ' + d); });
    srv.on('exit', (c) => { if (!LAN) reject(new Error('server exited ' + c + out)); });
  });
}
function stopServer() {
  return new Promise((r) => { if (!srv || srv.exitCode !== null) return r(); srv.once('exit', r); srv.kill('SIGTERM'); });
}

// ---------- clients ----------
class Client {
  constructor(name, kind) { // kind: 'tv' | 'phone'
    this.name = name; this.kind = kind; this.cookie = null; this.msgs = []; this.st = null; this.req = null; this.closed = false; this.waiters = [];
    this.port = PORT;
    this.host = kind === 'tv' ? `localhost:${PORT}` : LAN;
    this.addr = kind === 'tv' ? '127.0.0.1' : PHONE_ADDR || LAN.split(':')[0];
  }
  headers(extra = {}) { const h = { Host: this.host, ...extra }; if (this.cookie) h.Cookie = `sid=${this.cookie}`; return h; }
  connect() {
    const p = this.kind === 'tv' ? '/events?tv=1' : '/events';
    const req = http.get({ host: this.addr, port: this.port, path: p, headers: this.headers({ Accept: 'text/event-stream' }) }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          if (/^event: ping/m.test(block)) continue;
          const data = block.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('\n');
          if (!data) continue;
          const v = JSON.parse(data);
          this.msgs.push({ raw: data, v });
          this.st = v;
          this.waiters = this.waiters.filter((w) => { if (w.pred(v)) { w.resolve(v); return false; } return true; });
        }
      });
      res.on('end', () => this.lost(req));
      res.on('close', () => this.lost(req));
    });
    req.on('error', () => this.lost(req));
    this.req = req;
  }
  lost(req) { if (req !== this.req || this.closed || this._re) return; this._re = setTimeout(() => { this._re = null; this.connect(); }, 300); }
  reconnect() { this.closed = true; if (this.req) this.req.destroy(); this.closed = false; this._re = null; this.connect(); }
  close() { this.closed = true; if (this.req) this.req.destroy(); }
  waitFor(pred, what, ms = 4000) {
    if (this.st && pred(this.st)) return Promise.resolve(this.st);
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      this.waiters.push(w);
      setTimeout(() => { if (this.waiters.includes(w)) { this.waiters = this.waiters.filter((x) => x !== w); reject(new Error(`${this.name}: timeout waiting for ${what}; last=${JSON.stringify(this.st)}`)); } }, ms);
    });
  }
  post(url, body, { origin, ctype = 'application/json' } = {}) {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify(body);
      const req = http.request({ host: this.addr, port: this.port, path: url, method: 'POST',
        headers: this.headers({ Origin: origin === undefined ? `http://${this.host}` : origin, 'Content-Type': ctype, 'Content-Length': Buffer.byteLength(data) }) }, (res) => {
        let b = ''; res.setEncoding('utf8'); res.on('data', (d) => { b += d; });
        res.on('end', () => {
          const sc = [].concat(res.headers['set-cookie'] || []).map((c) => /^sid=([^;]+)/.exec(c)).find(Boolean);
          if (sc) this.cookie = sc[1];
          let j = null; try { j = JSON.parse(b); } catch { /* text */ }
          resolve({ status: res.statusCode, body: j, text: b });
        });
      });
      req.on('error', reject);
      req.end(data);
    });
  }
  // A raw body, for files that are not JSON or too big.
  postRaw(url, data, extra = {}) {
    return new Promise((resolve, reject) => {
      const req = http.request({ host: this.addr, port: this.port, path: url, method: 'POST',
        headers: this.headers({ Origin: `http://${this.host}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...extra }) }, (res) => {
        let b = ''; res.setEncoding('utf8'); res.on('data', (d) => { b += d; });
        res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* text */ } resolve({ status: res.statusCode, body: j, text: b }); });
      });
      req.on('error', reject);
      req.end(data);
    });
  }
  get(url, host = this.host, extra = {}) {
    return new Promise((resolve, reject) => {
      http.get({ host: this.addr, port: this.port, path: url, headers: { ...this.headers(), Host: host, ...extra } }, (res) => {
        let b = ''; res.on('data', (d) => { b += d; });
        res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* text */ } resolve({ status: res.statusCode, text: b, body: j, headers: res.headers }); });
      }).on('error', reject);
    });
  }
  // Like the real clients: seq from the last state.
  async act(type, extra = {}) {
    await sleep(70); // stay under the server's 25 actions/s per address
    const r = await this.post('/api/action', { type, seq: this.st.seq, ...extra });
    return r.body;
  }
}

// ---------- buzz helpers (new protocol) ----------
// The test runs on the same machine as the server, so Date.now() is server time.
const raw = (c, body) => c.post('/api/action', body).then((r) => r.body);
// Waits for a countdown/open with an openAt from a new opening, then until the buttons light. Returns openAt.
async function lightUp(c, minOpening = 1) {
  const s = await c.waitFor((x) => ['countdown', 'open'].includes(x.phase) && x.clue && x.clue.openAt && x.clue.opening >= minOpening, 'openAt', 4000);
  const openAt = s.clue.openAt, d = openAt - Date.now();
  if (d > 0) await sleep(d);
  return openAt;
}
// A press rt ms after openAt, sent now (like a real phone, pressedAt is in server time).
const buzzRt = (c, openAt, rt) => raw(c, { type: 'buzz', openAt, pressedAt: openAt + rt });
// A press now, after the button lit.
const buzzNow = (c, openAt) => raw(c, { type: 'buzz', openAt, pressedAt: Date.now() });
const EARLY = new Set(); // "pid|clue.at|opening" for every early press the test made

// ---------- leak checks over every SSE payload ----------
const board = (name) => Q.find((b) => b.name === name);
// behind: who gets double payout in the final (the catch-up rule). Public, since it follows from the public scores.
const PLAYER_FIN_KEYS = new Set(['cat', 'cat_en', 'q', 'q_en', 'max', 'myBet', 'myAnswer', 'mine', 'behind']);
const TV_FIN_KEYS_PRE = new Set(['cat', 'cat_en', 'q', 'q_en', 'betIds', 'ready', 'answered', 'behind']);
const SECRET_ANSWERS = {}; // pid -> unique answer text
const OWN_SEEN = new Map(); // id -> own question made through the API, for the leak checks
function audit(clients, players, tv, hostC) {
  // Every question the game can show: the boards, the whole bank (random rounds) and the built-in tiebreakers.
  const allClues = [...OWN_SEEN.values()].concat(Q.flatMap((b) => [...b.categories.flatMap((c) => c.clues), ...(b.tiebreak || [])])
    .concat(BANK.questions.filter((q) => q.kind !== 'final'), require(path.join(PROJECT, 'game.js')).TIEBREAK));
  const CLUE_KEYS = new Set(['cat', 'cat_en', 'value', 'double', 'locked', 'buzz', 'result', 'at', 'opening', 'openAt', 'openMs', 'earlyMs', 'race', 'practice', 'tb', 'early', 'myRt', 'rerace']);
  for (const c of [...players, tv, hostC]) for (const { v, raw } of c.msgs) {
    check(!raw.includes('"doubles"') && !raw.includes('"cands"') && !raw.includes('"sids"') && !raw.includes('Token'), `${c.name} got internal state (${v.phase})`);
    if (v.timer) check(Object.keys(v.timer).every((k) => ['from', 'to', 'total', 'left'].includes(k)), `${c.name} timer keys`);
    if (v.tie) check(Object.keys(v.tie).every((k) => ['ids', 'winner', 'left'].includes(k)), `${c.name} tie keys`);
    if (v.clue && v.clue.race) for (const x of v.clue.race) check(Object.keys(x).join() === 'id,rt', `${c.name} race entry keys`);
    // The times after the buzz: only ids and milliseconds, only once the buzz is decided. A player only gets their own time.
    if (v.clue) {
      const after = v.phase === 'buzzed' || v.phase === 'reveal';
      const pids = new Set(v.players.map((x) => x.id));
      const entries = (o) => [...o.race, ...o.late];
      // Re-race after tied times: only ids, and only while the buzz is undecided.
      if ('rerace' in v.clue) check(!after && Array.isArray(v.clue.rerace) && v.clue.rerace.length > 1 && v.clue.rerace.every((id) => pids.has(id)), `${c.name} rerace ${JSON.stringify(v.clue.rerace)} in ${v.phase}`);
      if (v.role === 'player') {
        check(!('late' in v.clue) && !('earlyIds' in v.clue) && !('prev' in v.clue), `${c.name} got everyone's late/early times`);
        if ('myRt' in v.clue) check(after && Number.isInteger(v.clue.myRt) && v.clue.myRt >= 0, `${c.name} myRt ${v.clue.myRt} in ${v.phase}`);
      } else if (after) {
        check(Array.isArray(v.clue.late) && Array.isArray(v.clue.earlyIds) && 'prev' in v.clue, `${c.name} missing late/earlyIds/prev in ${v.phase}`);
        for (const x of v.clue.late || []) check(Object.keys(x).join() === 'id,rt' && pids.has(x.id) && Number.isInteger(x.rt), `${c.name} late entry ${JSON.stringify(x)}`);
        for (const id of v.clue.earlyIds || []) check(typeof id === 'string' && pids.has(id), `${c.name} earlyIds entry ${id}`);
        const pr = v.clue.prev;
        if (pr) {
          check(Object.keys(pr).join() === 'race,late,earlyIds', `${c.name} prev keys ${Object.keys(pr)}`);
          for (const x of entries(pr)) check(Object.keys(x).join() === 'id,rt' && pids.has(x.id), `${c.name} prev entry`);
          for (const id of pr.earlyIds) check(pids.has(id), `${c.name} prev earlyIds entry`);
        }
        for (const x of v.clue.late || []) check(!v.clue.race.some((y) => y.id === x.id), `${c.name} same player in race and late`);
      } else {
        check(!('late' in v.clue) && !('earlyIds' in v.clue), `${c.name} got press lists before the buzz was decided (${v.phase})`);
        // During a re-race the TV and the host get the tied times as the previous opening, otherwise nothing.
        if (v.clue.rerace) check(v.clue.prev && Object.keys(v.clue.prev).join() === 'race,late,earlyIds' && entries(v.clue.prev).every((x) => Object.keys(x).join() === 'id,rt' && pids.has(x.id)), `${c.name} rerace prev ${JSON.stringify(v.clue.prev)}`);
        else check(!('prev' in v.clue), `${c.name} got press lists before the buzz was decided (${v.phase})`);
      }
      check(!('myRt' in v.clue) || v.role === 'player', `${c.name} got myRt`);
    }
    if (v.clue && c.kind === 'tv') check(!('early' in v.clue), 'tv got clue.early');
    if (v.clue && c === hostC) check(!('early' in v.clue), 'host got clue.early');
    if (v.role === 'player' && v.clue) {
      for (const k of Object.keys(v.clue)) check(CLUE_KEYS.has(k), `${c.name} got clue.${k} (${v.phase})`);
      if (v.clue.early) check(EARLY.has(`${v.me}|${v.clue.at}|${v.clue.opening}`) || EARLY.has(`${v.me}|${v.clue.at}|${v.clue.opening + 1}`), `${c.name} marked early without pressing early`);
    }
  }
  for (const pc of players) {
    for (const { v, raw } of pc.msgs) {
      if (v.clue) check(!('q' in v.clue) && !('a' in v.clue) && !('fact' in v.clue) && !('accept' in v.clue), `${pc.name} got clue q/a in phase ${v.phase}`);
      // Headings and the final question are public to players. A bank answer can appear in them
      // (the answer "Sverige" and the category Sverige, a clue answer named in a final question). The key checks guard the rest.
      const body = JSON.stringify({ ...v, round: '', round_en: '', ...(v.clue ? { clue: { ...v.clue, cat: '', cat_en: '' } } : {}), ...(v.fin ? { fin: { ...v.fin, cat: '', cat_en: '', q: '', q_en: '' } } : {}) });
      for (const k of allClues) if (body.includes(JSON.stringify(k.a).slice(1, -1)) && k.a.length > 6) check(false, `${pc.name} raw payload contains a clue answer "${k.a}" (${v.phase})`);
      if (v.fin) {
        for (const key of Object.keys(v.fin)) check(PLAYER_FIN_KEYS.has(key), `${pc.name} got fin.${key} in ${v.phase}`);
        if (v.fin.mine) eq(v.fin.mine.id, v.me, `${pc.name} got someone else's result`);
        if (v.phase === 'final-bet') check(!('q' in v.fin), `${pc.name} saw final q during final-bet`);
        if (!('a' in v.fin) === false) check(false, `${pc.name} got fin.a`);
      }
      for (const [pid, text] of Object.entries(SECRET_ANSWERS)) if (pid !== v.me && raw.includes(text)) check(false, `${pc.name} saw another player's answer ${text} in ${v.phase}`);
      check(!('ranks' in v) || v.phase === 'end', `${pc.name} ranks outside end`);
      check(!('cats' in v) && !('hostLink' in v) && !('playLink' in v) && !('boards' in v) && !('notice' in v), `${pc.name} got TV/host-only fields`);
      check(!/"(id|src|tags|level|kind|rnd)":/.test(raw.replace(/"id":"[\w-]{12}"/g, '')), `${pc.name} got bank metadata (${v.phase})`);
    }
  }
  for (const { v, raw } of tv.msgs) {
    if (v.clue) {
      check(v.clue.q !== undefined, 'tv should get clue q');
      if (v.phase !== 'reveal') check(!('a' in v.clue) && !('fact' in v.clue), `tv got clue a outside reveal (${v.phase})`);
      check(!('accept' in v.clue), 'tv got accept');
      if (v.phase !== 'reveal') for (const c of allClues) if (c.q === v.clue.q) check(!raw.includes(`"${c.a}"`), `tv raw contains answer ${c.a} in ${v.phase}`);
    }
    check(!/"(src|tags|kind|level|rnd|stats)":/.test(raw), `tv got bank metadata or history (${v.phase})`);
    if (v.fin) {
      if (v.phase !== 'final-reveal') {
        for (const key of Object.keys(v.fin)) check(TV_FIN_KEYS_PRE.has(key), `tv got fin.${key} in ${v.phase}`);
        for (const text of Object.values(SECRET_ANSWERS)) check(!raw.includes(text), `tv saw an answer in ${v.phase}`);
      } else {
        check(!('answers' in v.fin) && !('accept' in v.fin), 'tv got host-only judge data in reveal');
        if (v.fin.step <= v.fin.count) check(!('a' in v.fin) && !('fact' in v.fin), `tv got final a at step ${v.fin.step}/${v.fin.count}`);
        check(v.fin.shown.length === Math.min(v.fin.step, v.fin.count), 'tv shown length matches step', () => ({ expected: Math.min(v.fin.step, v.fin.count), actual: v.fin.shown.length }));
      }
    }
  }
  // Host may see answers in judge, but never bets before reveal.
  for (const { v } of hostC.msgs) {
    if (v.fin && v.phase !== 'final-reveal') check(!('bets' in v.fin) && !(v.fin.answers && v.phase !== 'final-judge'), `host got bets/answers in ${v.phase}`);
  }
}

async function main() {
  await seedRepro();
  const startOut = await startServer();
  console.log('server up, LAN =', LAN);
  const tv = new Client('tv', 'tv');
  CONTEXT_TV = tv;
  tv.connect();
  await tv.waitFor((s) => s.role === 'tv' && s.playLink && s.hostLink, 'tv links');
  const hostLink = new URL(tv.st.hostLink), playLink = new URL(tv.st.playLink);
  check(hostLink.host === LAN && playLink.host === LAN, 'links use LAN address');
  const hostToken = hostLink.pathname.split('/')[2], playToken = playLink.pathname.split('/')[2];

  const hostC = new Client('host', 'phone');
  const P = ['Anna', 'Bertil', 'Cecilia'].map((n) => new Client(n, 'phone'));
  const phones = [hostC, ...P];

  // --- request-level security checks ---
  status(await hostC.get('/tv'), 403, 'phone GET /tv refused');
  status(await hostC.get(hostLink.pathname), 200, 'host link page loads');
  status(await new Client('x', 'tv').get('/tv', LAN), 403, '/tv from 127.0.0.1 but LAN Host refused');
  status(await tv.get('/tv'), 200, 'TV GET /tv allowed');
  status(await hostC.get('/', 'evil.example:3999'), 403, 'bad Host refused');
  status(await hostC.post('/api/join', { token: hostToken, host: true }, { origin: 'http://evil.example' }), 403, 'bad Origin refused');
  status(await hostC.post('/api/join', { token: hostToken, host: true }, { origin: null }), 403, 'missing Origin refused');
  status(await hostC.post('/api/join', { token: hostToken, host: true }, { ctype: 'text/plain' }), 415, 'wrong content-type refused');
  eq(hostC.cookie, null, 'no cookie from refused requests');

  // --- /api/time: same Host/Origin/content-type/rate checks as everything else ---
  {
    const t0 = Date.now();
    const tr = await hostC.post('/api/time', {});
    check(tr.status === 200 && Number.isFinite(tr.body.now) && Math.abs(tr.body.now - t0) < 1000 && Object.keys(tr.body).join() === 'now', `/api/time answers with server time only: ${tr.text}`);
    status(await tv.post('/api/time', {}), 200, '/api/time works for the TV');
    status(await hostC.post('/api/time', {}, { origin: 'http://evil.example' }), 403, '/api/time bad Origin refused');
    status(await hostC.post('/api/time', {}, { origin: null }), 403, '/api/time missing Origin refused');
    status(await hostC.post('/api/time', {}, { ctype: 'text/plain' }), 415, '/api/time wrong content-type refused');
    const evil = new Client('evilhost', 'phone'); evil.host = 'evil.example:3999';
    status(await evil.post('/api/time', {}), 403, '/api/time bad Host (DNS rebinding) refused');
    status(await hostC.get('/api/time'), 404, 'GET /api/time is not served');
    status(await hostC.post('/api/time', [1]), 400, '/api/time rejects non-object body');
    eq(hostC.cookie, null, 'no cookie from /api/time');
    await sleep(1100);
    const many = await Promise.all(Array.from({ length: 24 }, () => hostC.post('/api/time', {})));
    check(many.filter((x) => x.status === 429).length >= 3 && many.filter((x) => x.status === 200).length <= 20, `/api/time is rate limited (${many.map((x) => x.status).join(',')})`);
    await sleep(1100);
  }

  // phone trying TV stream
  const sneaky = new Client('sneaky', 'phone');
  await new Promise((r) => { const req = http.get({ host: sneaky.addr, port: PORT, path: '/events?tv=1', headers: { Host: LAN } }, (res) => {
    res.setEncoding('utf8'); res.once('data', (d) => { check(/"role":"guest"/.test(d) && !d.includes('hostLink'), 'phone /events?tv=1 is guest, no links'); req.destroy(); r(); }); }); });

  // --- host claim, once ---
  hostC.connect();
  await hostC.waitFor((s) => s.role === 'guest', 'host guest');
  let r = await hostC.post('/api/join', { token: hostToken, host: true });
  check(r.status === 200 && r.body.ok && hostC.cookie, 'host claim ok', said(r));
  hostC.reconnect();
  await hostC.waitFor((s) => s.role === 'host', 'host role');
  await tv.waitFor((s) => s.hasHost && !s.hostLink, 'tv hides host link');
  const thief = new Client('thief', 'phone');
  r = await thief.post('/api/join', { token: hostToken, host: true });
  check(r.status === 400 && !thief.cookie, 'host link reused is refused', said(r));
  r = await thief.post('/api/join', { token: playToken, host: true });
  status(r, 400, 'player token cannot claim host');

  // --- players join ---
  await sleep(1100); // join limit is 5/s per address and all test phones share one address
  for (const pc of P) {
    pc.connect();
    await pc.waitFor((s) => s.role === 'guest', 'guest');
    await sleep(300); // join limit 5/s per address
    r = await pc.post('/api/join', { token: playToken, name: pc.name });
    check(r.status === 200 && pc.cookie, `${pc.name} joined: ${r.status} ${r.text}`);
    pc.reconnect();
    await pc.waitFor((s) => s.role === 'player' && s.me, 'player role');
  }
  await sleep(250);
  r = await new Client('dup', 'phone').post('/api/join', { token: playToken, name: 'anna' });
  status(r, 400, 'duplicate name refused');
  r = await hostC.post('/api/join', { token: playToken, name: 'Värd' });
  status(r, 400, 'host cannot join as player');
  const pid = Object.fromEntries(P.map((pc) => [pc.name, pc.st.me]));
  await tv.waitFor((s) => s.players.length === 3, 'tv 3 players');

  // phone cannot do TV/host actions
  refused(await P[0].act('newhost'), 'player cannot newhost');
  refused(await P[0].act('start'), 'player cannot start');
  refused(await hostC.act('newhost'), 'host cannot newhost (TV only)');

  // --- start Omgång 1 ---
  check(tv.st.phase === 'lobby' && tv.st.boards[tv.st.pick].name === 'Omgång 1', 'lobby preselects Omgång 1');
  refused(await hostC.act('start', { seq: hostC.st.seq - 1 }), 'stale seq start refused');
  check((await hostC.act('start')).ok === true, 'host starts');
  await hostC.waitFor((s) => s.phase === 'board', 'board');
  const B1 = board('Omgång 1');

  // --- clue 1: early press in clue, buzz, wrong, second buzz, right ---
  let s0 = hostC.st.seq;
  accepted(await hostC.act('select', { c: 0, r: 0 }), 'select 0,0');
  refused((await hostC.post('/api/action', { type: 'select', c: 0, r: 1, seq: s0 })).body, 'double-press select with old seq refused');
  await hostC.waitFor((s) => s.phase === 'clue', 'clue');
  check(hostC.st.clue.q === B1.categories[0].clues[0].q && hostC.st.clue.a === B1.categories[0].clues[0].a, 'host sees q and a');
  await tv.waitFor((s) => s.phase === 'clue', 'tv clue');
  check(tv.st.clue.q === B1.categories[0].clues[0].q && !('a' in tv.st.clue), 'tv sees q not a');
  check(tv.st.clue.openAt === null && tv.st.clue.earlyMs === EARLY_LOCK_MS, 'no openAt before open');
  // Cecilia presses while the host reads: locked for the first opening.
  await P[2].waitFor((s) => s.phase === 'clue', 'C clue');
  EARLY.add(`${pid.Cecilia}|${P[2].st.clue.at}|1`);
  accepted(await raw(P[2], { type: 'buzz', early: true }), 'early press in clue accepted (as early)');
  await P[2].waitFor((s) => s.clue && s.clue.early === true, 'Cecilia told she was early');
  await sleep(100);
  check(!('early' in P[0].st.clue), 'Anna not told about Cecilia');
  accepted(await hostC.act('open'), 'open');
  await P[0].waitFor((s) => s.phase === 'countdown' && s.timer && s.clue.openAt, 'countdown');
  check(P[0].st.timer.to === P[0].st.clue.openAt && P[0].st.clue.openAt > Date.now() - 50, 'countdown timer ends at openAt');
  let openAt = await lightUp(P[0]);
  await sleep(120);
  refused(await buzzRt(P[2], openAt, 100), 'Cecilia still early-locked (rt < EARLY_LOCK_MS)');
  accepted(await buzzNow(P[0], openAt), 'Anna buzz');
  await sleep(60);
  check(tv.st.phase === 'open' && !tv.st.clue.buzz, 'phase stays open during the collection window');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Anna, 'buzzed Anna');
  check(hostC.st.timer && hostC.st.timer.total === 15000, '15 s answer timer', () => ({ expected: 15000, actual: hostC.st.timer }));
  // A press after the window can't win, but it is kept for the TV's list of times.
  accepted(await buzzNow(P[1], openAt), 'buzz after the window kept for display');
  refused(await buzzNow(P[1], openAt), 'only one late press per player');
  await tv.waitFor((s) => s.clue.late && s.clue.late.some((x) => x.id === pid.Bertil), 'tv late Bertil');
  check(tv.st.phase === 'buzzed' && tv.st.clue.buzz === pid.Anna && tv.st.clue.race.length === 1, 'late press did not change the winner', () => ({ expected: { phase: 'buzzed', buzz: pid.Anna, race: 1 }, actual: { phase: tv.st.phase, buzz: tv.st.clue.buzz, race: tv.st.clue.race } }));
  check(JSON.stringify(tv.st.clue.earlyIds) === JSON.stringify([pid.Cecilia]), `tv shows Cecilia as too early: ${JSON.stringify(tv.st.clue.earlyIds)}`);
  await P[0].waitFor((s) => s.clue && Number.isInteger(s.clue.myRt), 'Anna gets her own time');
  await P[1].waitFor((s) => s.clue && Number.isInteger(s.clue.myRt), 'Bertil gets his late time');
  check(!('myRt' in P[2].st.clue) && P[2].st.clue.early === true, 'Cecilia: no time, told she was early');
  accepted(await hostC.act('judge', { ok: false }), 'judge wrong');
  await P[0].waitFor((s) => s.phase === 'countdown' && s.clue.locked.includes(pid.Anna) && s.clue.opening === 2, 'Anna locked');
  await P[2].waitFor((s) => s.clue && s.clue.opening === 2, 'C opening 2');
  check(!('early' in P[2].st.clue), 'early lock cleared for the new opening');
  // Stale press from opening 1 arriving in opening 2's countdown: ignored, and not counted as early.
  refused(await buzzRt(P[1], openAt, 300), 'stale openAt refused');
  await sleep(100);
  check(!('early' in P[1].st.clue), 'stale press did not early-lock Bertil');
  openAt = await lightUp(P[1], 2);
  refused(await buzzNow(P[0], openAt), 'locked Anna cannot buzz');
  await sleep(150);
  accepted(await buzzNow(P[1], openAt), 'Bertil buzz');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Bertil, 'buzzed Bertil');
  await tv.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Bertil, 'tv buzzed Bertil');
  { const pr = tv.st.clue.prev;
    check(pr && pr.race.map((x) => x.id).join() === pid.Anna && pr.late.map((x) => x.id).join() === pid.Bertil && pr.earlyIds.join() === pid.Cecilia,
      `tv keeps the previous opening's times: ${JSON.stringify(pr)}`);
    check(tv.st.clue.race.map((x) => x.id).join() === pid.Bertil && tv.st.clue.late.length === 0 && tv.st.clue.earlyIds.length === 0, 'current opening starts fresh', () => ({ race: tv.st.clue.race, late: tv.st.clue.late, earlyIds: tv.st.clue.earlyIds })); }
  const v1 = hostC.st.clue.value;
  accepted(await hostC.act('judge', { ok: true }), 'judge right');
  await tv.waitFor((s) => s.phase === 'reveal', 'tv reveal');
  eq(tv.st.clue.a, B1.categories[0].clues[0].a, 'tv gets a on reveal');
  check(tv.st.players.find((x) => x.id === pid.Anna).score === -v1 && tv.st.players.find((x) => x.id === pid.Bertil).score === v1, 'scores after wrong/right');
  check(tv.st.players.find((x) => x.id === pid.Bertil).turn, 'Bertil has turn');
  accepted(await hostC.act('next'), 'next');
  await hostC.waitFor((s) => s.phase === 'board', 'board');

  // --- clue 2: TV picks; host reveals without buzzing ---
  accepted(await tv.act('select', { c: 1, r: 0 }), 'tv select');
  await tv.waitFor((s) => s.phase === 'clue', 'clue2');
  accepted(await tv.act('reveal'), 'tv reveal skip');
  await hostC.waitFor((s) => s.phase === 'reveal' && s.clue.result === 'skipped', 'skipped');
  accepted(await tv.act('next'), 'tv next');
  await hostC.waitFor((s) => s.phase === 'board', 'board');

  // --- clue 3: slower-arriving but faster-reacting buzz wins ---
  accepted(await hostC.act('select', { c: 2, r: 0 }), 'select 3');
  await hostC.waitFor((s) => s.phase === 'clue', 'c3');
  await hostC.act('open');
  openAt = await lightUp(P[0]);
  await sleep(150);
  accepted(await buzzRt(P[0], openAt, 140), 'Anna rt 140 arrives first');
  await sleep(90);
  accepted(await buzzRt(P[1], openAt, 100), 'Bertil rt 100 arrives later');
  await tv.waitFor((s) => s.phase === 'buzzed', 'b3 race');
  eq(tv.st.clue.buzz, pid.Bertil, `faster reaction wins although it arrived later (winner ${tv.st.clue.buzz})`);
  check(JSON.stringify(tv.st.clue.race) === JSON.stringify([{ id: pid.Bertil, rt: 100 }, { id: pid.Anna, rt: 140 }]), `race shown: ${JSON.stringify(tv.st.clue.race)}`);
  // A dishonest claim is clamped: Cecilia can't claim a reaction later than arrival + slack (it only hurts her), never negative.
  // --- then everyone wrong -> nobody ---
  await hostC.act('judge', { ok: false });
  for (const [pc, op] of [[P[0], 2], [P[2], 3]]) {
    openAt = await lightUp(pc, op);
    await sleep(100);
    accepted(await buzzNow(pc, openAt), `${pc.name} buzz c3`);
    await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.opening === op, 'b3');
    await hostC.act('judge', { ok: false });
  }
  await hostC.waitFor((s) => s.phase === 'reveal' && s.clue.result === 'nobody', 'nobody');
  await hostC.act('next');

  // --- clue 4: early press in the countdown loses to a slower honest press ---
  await hostC.waitFor((s) => s.phase === 'board', 'board4');
  await hostC.act('select', { c: 3, r: 0 });
  await hostC.waitFor((s) => s.phase === 'clue', 'c4');
  await hostC.act('open');
  await P[2].waitFor((s) => s.phase === 'countdown' && s.clue.openAt, 'c4 countdown');
  EARLY.add(`${pid.Cecilia}|${P[2].st.clue.at}|${P[2].st.clue.opening}`);
  accepted(await raw(P[2], { type: 'buzz', early: true }), 'Cecilia presses during countdown');
  refused(await raw(P[2], { type: 'buzz', early: true }), 'second early press changes nothing');
  await P[2].waitFor((s) => s.clue.early === true, 'Cecilia early flag');
  openAt = await lightUp(P[2]);
  await sleep(300);
  refused(await buzzRt(P[2], openAt, 290), 'early presser refused inside the lock');
  await sleep(300);
  accepted(await buzzRt(P[0], openAt, 590), 'Anna rt 590');
  // Bertil is just as fast to the hundredth (0.59 s): nobody wins, only the two of them race again after 5 s.
  accepted(await buzzRt(P[1], openAt, 594), 'Bertil rt 594');
  await tv.waitFor((s) => s.phase === 'countdown' && s.clue.rerace, 'tv dead heat');
  check(JSON.stringify(tv.st.clue.rerace) === JSON.stringify([pid.Anna, pid.Bertil]) && !tv.st.clue.buzz, `re-race between Anna and Bertil: ${JSON.stringify(tv.st.clue.rerace)}`);
  check(tv.st.timer.total === 5000 && tv.st.clue.race.length === 0 && tv.st.clue.prev.race.map((x) => x.rt).join() === '590,594', 'tv: 5 s countdown, tied times shown as previous', () => ({ timer: tv.st.timer, race: tv.st.clue.race, prev: tv.st.clue.prev }));
  await P[2].waitFor((s) => s.clue && s.clue.rerace, 'Cecilia sees the re-race');
  refused(await raw(P[2], { type: 'buzz', early: true }), 'Cecilia is not in the re-race');
  openAt = await lightUp(P[0], tv.st.clue.opening);
  await sleep(300);
  refused(await buzzRt(P[2], openAt, 250), 'Cecilia refused in the re-race');
  accepted(await buzzRt(P[0], openAt, 250), 'Anna re-race rt 250');
  await tv.waitFor((s) => s.phase === 'buzzed', 'tv buzzed c4');
  eq(tv.st.clue.buzz, pid.Anna, 'early presser lost');
  // --- TV judges when host is offline ---
  hostC.close();
  await tv.waitFor((s) => !s.hostOnline, 'host offline');
  accepted(await tv.act('judge', { ok: true }), 'tv judges when host offline');
  hostC.closed = false; hostC.connect();
  await hostC.waitFor((s) => s.role === 'host' && s.phase === 'reveal', 'host back');
  await hostC.act('next');

  // --- finish the rest of the board by skipping ---
  await hostC.waitFor((s) => s.phase === 'board', 'board');
  const cBefore = hostC.st.players.find((x) => x.id === pid.Cecilia).score;
  accepted(await hostC.act('adjust', { id: pid.Cecilia, delta: 100 }), 'adjust +100');
  await hostC.waitFor((s) => s.players.find((x) => x.id === pid.Cecilia).score === cBefore + 100, 'adjusted', 2000).catch(() => check(false, 'adjust applied'));
  const ncat = B1.categories.length;
  const doubles = [];
  for (let c = 0; c < ncat; c++) for (let rr = 0; rr < 5; rr++) {
    if (hostC.st.used.includes(`${c},${rr}`)) continue;
    const seq = hostC.st.seq;
    accepted(await hostC.act('select', { c, r: rr }), `select ${c},${rr}`);
    await hostC.waitFor((s) => s.phase === 'clue' && s.seq > seq, 'clue');
    if (hostC.st.clue.double) {
      doubles.push(`${c},${rr}`);
      check(hostC.st.clue.value === (rr + 1) * 200, 'double value');
      await P[1].waitFor((s) => s.phase === 'clue' && s.clue.double === true, 'players see double');
      check((await tv.waitFor((s) => s.phase === 'clue' && s.clue.double, 'tv double')).clue.value === (rr + 1) * 200, 'tv double value');
      if (doubles.length === 1) {
        // Play the first double for real: right answer gives double points.
        const before = hostC.st.players.find((x) => x.id === pid.Bertil).score;
        await hostC.act('open');
        const oa = await lightUp(P[1]);
        await sleep(120);
        accepted(await buzzNow(P[1], oa), 'buzz double');
        await hostC.waitFor((s) => s.phase === 'buzzed', 'double buzzed');
        accepted(await hostC.act('judge', { ok: true }), 'judge double right');
        await tv.waitFor((s) => s.phase === 'reveal', 'double reveal');
        check(tv.st.players.find((x) => x.id === pid.Bertil).score === before + (rr + 1) * 200, 'double points awarded');
        accepted(await hostC.act('next'), 'next after double');
        await hostC.waitFor((s) => s.phase === 'board' || s.phase === 'final-bet', 'after double');
        continue;
      }
    } else check(!hostC.st.clue.double && hostC.st.clue.value === (rr + 1) * 100, 'normal value');
    accepted(await hostC.act('reveal'), `reveal ${c},${rr}`);
    await hostC.waitFor((s) => s.phase === 'reveal', 'reveal');
    accepted(await hostC.act('next'), `next ${c},${rr}`);
    await hostC.waitFor((s) => s.phase === 'board' || s.phase === 'final-bet', 'after next');
  }
  eq(hostC.st.phase, 'final-bet', 'last next goes to final-bet');
  check(doubles.length === 2 && doubles.every((d) => +d.split(',')[1] >= 2), `two doubles in rows 300-500: ${doubles}`);
  await Promise.all([tv, ...P].map((c) => c.waitFor((s) => s.phase === 'final-bet', 'final-bet')));
  const scores = Object.fromEntries(tv.st.players.map((x) => [x.id, x.score]));
  console.log('scores before final', scores);

  // --- final bets ---
  check(!('q' in tv.st.fin) && 'q' in hostC.st.fin, 'final q hidden from tv during bet, host has it');
  const maxA = P[0].st.fin.max;
  check(maxA === Math.max(500, scores[pid.Anna]), 'Anna max bet');
  refused(await P[0].act('bet', { amount: maxA + 1 }), 'over-max bet rejected');
  refused(await P[0].act('bet', { amount: -5 }), 'negative bet rejected');
  refused(await P[0].act('bet', { amount: 1.5 }), 'fractional bet rejected');
  refused(await P[0].act('bet', { amount: '100' }), 'string bet rejected');
  await sleep(150);
  eq(P[0].st.fin.myBet, null, 'rejected bet not saved');
  refused(await hostC.act('bet', { amount: 100 }), 'host cannot bet');
  const bets = { [pid.Anna]: 400, [pid.Bertil]: 250 };
  accepted(await P[0].act('bet', { amount: 200 }), 'Anna bet 200');
  accepted(await P[0].act('bet', { amount: 400 }), 'Anna changes bet to 400');
  accepted(await P[1].act('bet', { amount: 250 }), 'Bertil bet');
  await P[0].waitFor((s) => s.fin.myBet === 400, 'Anna sees own bet');
  await tv.waitFor((s) => s.fin.betIds.length === 2 && !s.fin.ready, 'tv sees 2 betIds');
  refused(await hostC.act('fq'), 'fq refused while not all bet');

  // --- restart mid final-bet ---
  console.log('restarting server mid final-bet');
  await stopServer();
  await sleep(300);
  await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'final-bet' && s.role !== 'guest', 'resume after restart', 6000)));
  check(P[0].st.fin.myBet === 400 && P[1].st.fin.myBet === 250 && P[2].st.fin.myBet === null, 'phones show own saved bets after restart', () => ({ expected: [400, 250, null], actual: P.map((c) => c.st.fin.myBet) }));
  eq(hostC.st.role, 'host', 'host still host after restart');
  check(tv.st.players.every((x) => x.score === scores[x.id]), 'scores survived restart');
  eq(tv.st.fin.betIds.length, 2, 'tv betIds survived restart');
  check(!tv.st.hostLink, 'still no host link after restart');
  status(await thief.post('/api/join', { token: hostToken, host: true }), 400, 'old host token still dead after restart');

  accepted(await P[2].act('bet', { amount: 0 }), 'Cecilia bets 0');
  bets[pid.Cecilia] = 0;
  await tv.waitFor((s) => s.fin.ready, 'ready');
  accepted(await hostC.act('fq'), 'fq');
  await Promise.all([tv, ...P].map((c) => c.waitFor((s) => s.phase === 'final-answer', 'final-answer')));
  const F1 = B1.final;
  check(tv.st.fin.q === F1.q && P[0].st.fin.q === F1.q && !('a' in tv.st.fin), 'q shown, a hidden in final-answer');
  refused(await P[0].act('bet', { amount: 1 }), 'bet after fq rejected');

  // answers: Anna right, Bertil wrong (unique secret), Cecilia none
  SECRET_ANSWERS[pid.Bertil] = 'HemligtSvarBertil';
  SECRET_ANSWERS[pid.Anna] = 'HemligAnna ' + F1.a;
  accepted(await P[0].act('answer', { text: 'fel först' }), 'Anna first answer');
  accepted(await P[0].act('answer', { text: SECRET_ANSWERS[pid.Anna] }), 'Anna changes answer');
  accepted(await P[1].act('answer', { text: SECRET_ANSWERS[pid.Bertil] }), 'Bertil answers');
  refused(await P[2].act('answer', { text: '   ' }), 'blank answer rejected');
  refused(await P[2].act('answer', { text: 'x'.repeat(61) }), 'too long answer rejected');
  await tv.waitFor((s) => s.fin.answered && s.fin.answered.length === 2, 'tv answered ids');
  eq(P[1].st.fin.myAnswer, SECRET_ANSWERS[pid.Bertil], 'Bertil sees own answer');
  console.log('restarting server mid final-answer');
  await stopServer(); await sleep(300); await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'final-answer' && s.role !== 'guest' && s.timer && s.timer.left > 58000, 'resume final-answer', 6000)));
  check(P[1].st.fin.myAnswer === SECRET_ANSWERS[pid.Bertil] && P[0].st.fin.myAnswer === SECRET_ANSWERS[pid.Anna] && P[2].st.fin.myAnswer === null, 'answers kept after restart');
  check(P[0].st.fin.myBet === 400 && tv.st.fin.answered.length === 2, 'bet and answered ids kept after restart', () => ({ expected: { myBet: 400, answered: 2 }, actual: { myBet: P[0].st.fin.myBet, answered: tv.st.fin.answered } }));
  accepted(await tv.act('fstop'), 'fstop');
  await hostC.waitFor((s) => s.phase === 'final-judge', 'judge');
  refused(await P[2].act('answer', { text: 'sent' }), 'answer after stop rejected');
  const ans = hostC.st.fin.answers;
  check(ans.find((x) => x.id === pid.Anna).text === SECRET_ANSWERS[pid.Anna] && ans.find((x) => x.id === pid.Cecilia).text === null && ans.find((x) => x.id === pid.Cecilia).ok === false, 'host sees answers, missing = wrong');
  check(!hostC.st.fin.ready, 'not ready before judging');
  refused(await tv.act('fjudge', { id: pid.Anna, ok: true }), 'tv cannot fjudge');
  refused(await hostC.act('freveal'), 'freveal refused before judging');
  accepted(await hostC.act('fjudge', { id: pid.Anna, ok: true }), 'judge Anna');
  accepted(await hostC.act('fjudge', { id: pid.Bertil, ok: true }), 'judge Bertil (oops)');
  accepted(await hostC.act('fjudge', { id: pid.Bertil, ok: false }), 'rejudge Bertil wrong');
  refused(await hostC.act('fjudge', { id: pid.Cecilia, ok: true }), 'cannot mark no-answer as right');
  await hostC.waitFor((s) => s.fin.ready, 'judge ready');
  check(tv.st.phase === 'final-judge' && Object.keys(tv.st.fin).every((k) => ['cat', 'cat_en', 'q', 'q_en', 'behind'].includes(k)), 'tv shows nothing in judge');
  accepted(await hostC.act('freveal'), 'freveal');
  await tv.waitFor((s) => s.phase === 'final-reveal', 'reveal');

  // reveal steps
  const order = Object.keys(scores).sort((a, b) => scores[a] - scores[b]);
  const n = tv.st.fin.count;
  check(n === 3 && tv.st.fin.step === 0 && tv.st.fin.shown.length === 0, 'reveal starts at 0 of 3', () => ({ expected: { count: 3, step: 0, shown: 0 }, actual: { count: n, step: tv.st.fin.step, shown: tv.st.fin.shown.length } }));
  const expected = {};
  // The catch-up rule: whoever can't reach the leader even with a full bet gets double for a right answer.
  const behind = outOfReach(Object.entries(scores).map(([id, score]) => ({ id, score })));
  check(JSON.stringify([...tv.st.fin.behind].sort()) === JSON.stringify([...behind].sort()) && P.every((pc) => JSON.stringify(pc.st.fin.behind) === JSON.stringify(tv.st.fin.behind)), `catch-up list ${JSON.stringify(tv.st.fin.behind)} = ${JSON.stringify(behind)}, same for all`);
  for (const id of order) { const ok = id === pid.Anna; expected[id] = scores[id] + (ok ? bets[id] * (behind.includes(id) ? 2 : 1) : -bets[id]); }
  console.log('catch-up rule, double payout for:', Object.keys(pid).filter((x) => behind.includes(pid[x])).join(', ') || 'nobody');
  for (let i = 0; i < n; i++) {
    const seq = tv.st.seq;
    accepted(await (i % 2 ? hostC : tv).act('fnext'), `fnext ${i}`);
    await tv.waitFor((s) => s.seq > seq, 'step');
    const sh = tv.st.fin.shown[i];
    eq(sh.id, order[i], `reveal order ${i} lowest first`);
    check(sh.after === expected[sh.id] && sh.bet === bets[sh.id] && sh.double === behind.includes(sh.id) && sh.gain === expected[sh.id] - scores[sh.id], `result ${i} math`);
    check(tv.st.players.find((x) => x.id === sh.id).score === expected[sh.id], `score applied at step ${i}`);
    // others not yet shown: nothing about them
    for (const id of order.slice(i + 1)) check(!tv.msgs.at(-1).raw.includes(SECRET_ANSWERS[id] || '\u0000none'), 'unrevealed answer hidden');
    const pc = P.find((x) => x.st.me === sh.id);
    await pc.waitFor((s) => s.fin.mine && s.fin.mine.id === sh.id, 'mine');
    for (const other of P) if (!order.slice(0, i + 1).includes(other.st.me)) check(!other.st.fin.mine, `${other.name} not shown yet`);
    check(!('a' in tv.st.fin), 'a hidden until last step');
  }
  check(tv.st.fin.shown.find((x) => x.id === pid.Cecilia).noBet === false, 'Cecilia bet 0 counts as bet');
  let seq = tv.st.seq;
  accepted(await tv.act('fnext'), 'fnext show answer');
  await tv.waitFor((s) => s.seq > seq && s.fin.a === F1.a, 'a revealed');
  check(!P.some((pc) => pc.st.fin && 'a' in pc.st.fin), 'players never get fin.a');
  seq = tv.st.seq;
  accepted(await tv.act('fnext'), 'fnext winner');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'end', 'end')));
  const ranks = tv.st.ranks;
  check(ranks.length === 3 && ranks[0].score === Math.max(...Object.values(expected)), 'ranks winner', () => ({ expected, actual: ranks }));
  check(P.every((pc) => pc.st.ranks && !pc.st.fin), 'players get ranks on end');

  // --- newgame, all boards from questions.js, pick Omgång 2, start ---
  refused(await P[0].act('newgame'), 'player cannot newgame');
  accepted(await tv.act('newgame'), 'newgame');
  await tv.waitFor((s) => s.phase === 'lobby', 'lobby');
  check(tv.st.boards.length === Q.length && Q.length >= 2, `${tv.st.boards.length} boards in lobby`);
  check(tv.st.boards.map((b) => b.name).join('|') === Q.map((b) => b.name).join('|'), 'board names match questions.js');
  await Promise.all([hostC, P[0]].map((c) => c.waitFor((s) => s.phase === 'lobby', 'lobby phones')));
  check(hostC.st.boards && hostC.st.boards.length === Q.length && !('boards' in P[0].st), 'host gets boards, players do not');
  check(tv.st.boards[0].played && !tv.st.boards[1].played, 'Omgång 1 marked played');
  eq(tv.st.pick, 1, 'Omgång 2 preselected');
  check(tv.st.players.every((x) => x.score === 0), 'scores reset', () => tv.st.players.map((x) => `${x.name}:${x.score}`));
  accepted(await tv.act('pick', { b: 0 }), 'tv pick 0');
  await sleep(100);
  accepted(await hostC.act('pick', { b: 1 }), 'host pick Omgång 2');
  await tv.waitFor((s) => s.pick === 1, 'picked 2');
  refused(await hostC.act('pick', { b: 9 }), 'bad pick refused');
  refused(await hostC.act('pick', { b: Q.length }), 'pick past the last board refused');
  refused(await P[0].act('pick', { b: 2 }), 'player cannot pick');
  accepted(await hostC.act('start'), 'start Omgång 2');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === 'Omgång 2', 'board 2')));
  check(tv.st.cats.join() === board('Omgång 2').categories.map((c) => c.name).join(), 'Omgång 2 categories');
  await hostC.act('select', { c: 0, r: 4 });
  await hostC.waitFor((s) => s.phase === 'clue', 'clue r2');
  check(hostC.st.clue.q === board('Omgång 2').categories[0].clues[4].q, 'Omgång 2 clue text');
  await hostC.act('reveal');
  await tv.waitFor((s) => s.phase === 'reveal', 'reveal r2');
  await hostC.act('next');
  await hostC.waitFor((s) => s.phase === 'board', 'board r2');

  // --- force a tie in the final: Anna 200, Bertil 200, Cecilia 0, all bet 0 ---
  for (const [name, n] of [['Anna', 2], ['Bertil', 2]]) for (let i = 0; i < n; i++) accepted(await hostC.act('adjust', { id: pid[name], delta: 100 }), `adjust ${name}`);
  await tv.waitFor((s) => s.players.find((x) => x.id === pid.Bertil).score === 200 && s.players.find((x) => x.id === pid.Anna).score === 200, 'tie scores');
  accepted(await hostC.act('finish'), 'finish round 2');
  await Promise.all(P.map((c) => c.waitFor((s) => s.phase === 'final-bet', 'fb2')));
  for (const pc of P) accepted(await pc.act('bet', { amount: 0 }), `${pc.name} bets 0`);
  await hostC.waitFor((s) => s.fin.ready, 'fb2 ready');
  accepted(await hostC.act('fq'), 'fq2');
  await hostC.waitFor((s) => s.phase === 'final-answer', 'fa2');
  accepted(await hostC.act('fstop'), 'fstop2');
  await hostC.waitFor((s) => s.phase === 'final-judge' && s.fin.ready, 'fj2 (no answers, all wrong)');
  accepted(await hostC.act('freveal'), 'freveal2');
  await hostC.waitFor((s) => s.phase === 'final-reveal', 'fr2');
  for (let i = 0; i < 4; i++) { const sq = tv.st.seq; check((await tv.act('fnext')).ok, `fnext2 ${i}`); await tv.waitFor((s) => s.seq > sq, 'fr2 step'); }
  eq(tv.st.phase, 'final-reveal', 'still in reveal before the winner step');
  accepted(await tv.act('fnext'), 'fnext2 winner -> tiebreak');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'tiebreak', 'tiebreak')));
  check(JSON.stringify([...tv.st.tie.ids].sort()) === JSON.stringify([pid.Anna, pid.Bertil].sort()) && tv.st.tie.winner === null, 'tie between Anna and Bertil');
  check(P[2].st.tie && P[2].st.tie.ids.length === 2 && !('clue' in P[2].st), 'Cecilia sees who is tied, no clue');
  // Host offline during the tiebreak: the TV runs it.
  hostC.close();
  await tv.waitFor((s) => !s.hostOnline, 'host offline in tiebreak');
  accepted(await tv.act('next'), 'tv shows the tiebreak question');
  await tv.waitFor((s) => s.phase === 'clue' && s.clue.tb, 'tb clue');
  check(tv.st.clue.value === 0 && typeof tv.st.clue.q === 'string' && !('a' in tv.st.clue), 'tv tb clue: q, no a, no value');
  await P[0].waitFor((s) => s.phase === 'clue' && s.clue && s.clue.tb, 'Anna tb clue');
  check(!('q' in P[0].st.clue || 'a' in P[0].st.clue), 'player gets no tb q/a');
  refused(await raw(P[2], { type: 'buzz', early: true }), 'Cecilia (not tied) cannot even press early');
  // Bertil offline: only Anna can buzz. She answers wrong, then the open times out (Bertil never buzzes).
  P[1].close();
  await tv.waitFor((s) => !s.players.find((x) => x.id === pid.Bertil).online, 'Bertil offline');
  accepted(await tv.act('open'), 'tv opens tb');
  openAt = await lightUp(P[0]);
  await sleep(100);
  refused(await buzzRt(P[2], openAt, 50), 'Cecilia cannot buzz the tiebreak');
  accepted(await buzzNow(P[0], openAt), 'Anna buzz tb');
  await tv.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Anna, 'tb buzzed');
  accepted(await tv.act('judge', { ok: false }), 'tv judges Anna wrong (host offline)');
  await tv.waitFor((s) => s.phase === 'countdown' && s.clue.opening === 2, 'tb reopen');
  console.log('waiting out the 15 s open timeout with Bertil offline...');
  await tv.waitFor((s) => s.phase === 'reveal' && s.clue.result === 'timeout', 'tb timeout', OPEN_MS + 4000);
  eq(tv.st.players.find((x) => x.id === pid.Anna).score, 200, 'tiebreak does not change scores');
  check(tv.st.tie.left >= 1, 'more tiebreakers left', () => tv.st.tie);
  accepted(await tv.act('next'), 'next tiebreaker');
  await tv.waitFor((s) => s.phase === 'clue' && s.clue.tb, 'tb clue 2');
  hostC.closed = false; hostC.connect(); P[1].closed = false; P[1].connect();
  await hostC.waitFor((s) => s.role === 'host' && s.phase === 'clue', 'host back in tb');
  await P[1].waitFor((s) => s.phase === 'clue', 'Bertil back');
  check(typeof hostC.st.clue.a === 'string', 'host sees tb answer');
  accepted(await hostC.act('open'), 'host opens tb 2');
  openAt = await lightUp(P[1]);
  await sleep(150);
  accepted(await buzzRt(P[1], openAt, 140), 'Bertil buzz tb');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Bertil, 'tb2 buzzed');
  accepted(await hostC.act('judge', { ok: true }), 'Bertil right');
  await tv.waitFor((s) => s.phase === 'reveal' && s.tie.winner === pid.Bertil, 'tb winner');
  accepted(await hostC.act('next'), 'to end');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'end', 'end after tb')));
  const rk = tv.st.ranks;
  check(rk[0].id === pid.Bertil && rk[0].place === 1 && rk.find((x) => x.id === pid.Anna).place === 2 && rk.find((x) => x.id === pid.Cecilia).place === 3, `tiebreak winner is sole 1st: ${JSON.stringify(rk)}`);
  eq(tv.st.players.find((x) => x.id === pid.Bertil).score, 200, 'scores unchanged by tiebreak');

  // --- board selection: Omgång 3 preselected, pick the 4th board and play a clue ---
  accepted(await tv.act('newgame'), 'newgame 3');
  await tv.waitFor((s) => s.phase === 'lobby', 'lobby 3');
  check(tv.st.boards[0].played && tv.st.boards[1].played && !tv.st.boards[2].played && !tv.st.boards[3].played, 'played marks after two rounds');
  eq(tv.st.pick, 2, 'Omgång 3 preselected');
  accepted(await hostC.act('pick', { b: 3 }), 'pick board 4');
  await tv.waitFor((s) => s.pick === 3, 'picked 4');
  accepted(await hostC.act('start', { intro: false }), 'start board 4');
  const B4 = Q[3];
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === B4.name, 'board 4')));
  check(tv.st.cats.join() === B4.categories.map((c) => c.name).join(), 'board 4 categories');
  await hostC.act('select', { c: 5, r: 0 });
  await tv.waitFor((s) => s.phase === 'clue', 'b4 clue');
  eq(tv.st.clue.q, B4.categories[5].clues[0].q, 'board 4 clue text');
  await tv.act('reveal');
  await tv.waitFor((s) => s.phase === 'reveal' && s.clue.a === B4.categories[5].clues[0].a, 'board 4 reveal a');

  // --- history: three rounds started, every bank question on them stamped ---
  let H = readHistory();
  modeIs(HISTORY, 0o600, 'history.json is 0600');
  const ids = (b) => [...b.categories.flatMap((c) => c.clues), b.final, ...(b.tiebreak || [])].map((x) => x.id).filter(Boolean);
  eq(H.round, 3, `history round ${H.round} after three started rounds`);
  check(ids(Q[0]).every((id) => H.used[id] === 1) && ids(Q[1]).every((id) => H.used[id] === 2) && ids(B4).every((id) => H.used[id] === 3), 'history stamps per round');
  check(Object.values(H.stats).some((x) => x.asked > 0 && x.correct > 0), 'history has statistics');
  const recentIds = new Set([...ids(Q[1]), ...ids(B4)]);

  // --- random round: finish board 4 (everyone tied at 0, share the win), then roll one in the lobby ---
  accepted(await hostC.act('next'), 'b4 next');
  await hostC.waitFor((s) => s.phase === 'board', 'b4 board');
  accepted(await hostC.act('finish'), 'b4 finish');
  await hostC.waitFor((s) => s.phase === 'final-bet', 'b4 final');
  accepted(await hostC.act('fq', { force: true }), 'b4 fq');
  await hostC.waitFor((s) => s.phase === 'final-answer', 'b4 fa');
  accepted(await hostC.act('fstop'), 'b4 fstop');
  await hostC.waitFor((s) => s.phase === 'final-judge', 'b4 fj');
  accepted(await hostC.act('freveal'), 'b4 freveal');
  await tv.waitFor((s) => s.phase === 'final-reveal', 'b4 fr');
  for (let i = 0; i < 8 && tv.st.phase === 'final-reveal'; i++) { const sq = tv.st.seq; check((await tv.act('fnext')).ok, 'b4 fnext'); await tv.waitFor((s) => s.seq > sq, 'b4 fnext'); }
  if (tv.st.phase === 'tiebreak') accepted(await tv.act('tieshare'), 'b4 shared win');
  await tv.waitFor((s) => s.phase === 'end', 'b4 end');
  accepted(await tv.act('newgame'), 'newgame random');
  await Promise.all([tv, hostC].map((c) => c.waitFor((s) => s.phase === 'lobby', 'lobby random')));
  refused(await P[0].act('random'), 'player cannot roll a random round');
  accepted(await hostC.act('random'), 'host rolls a random round');
  await Promise.all([tv, hostC].map((c) => c.waitFor((s) => s.boards && s.boards.length === Q.length + 1, 'random board in the list')));
  const last = tv.st.boards.at(-1);
  check(last.random === true && last.name === RANDOM.name && last.name_en === RANDOM.name_en && !last.played, 'random board listed');
  eq([tv.st.pick, hostC.st.pick], [Q.length, Q.length], 'random board preselected (tv, host)');
  check(!('boards' in P[0].st), 'players get no board list');
  accepted(await tv.act('start'), 'start random round');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === RANDOM.name, 'random board')));
  const catNames = Object.values(BANK.cats).map((c) => c.sv);
  check(tv.st.cats.length >= 1 && tv.st.cats.length <= 6 && tv.st.cats.every((c) => catNames.includes(c)), `random categories ${tv.st.cats}`);
  eq(tv.st.cats.length, 6, 'the real bank fills six categories');
  H = readHistory();
  eq(H.round, 4, 'random round stamps history');
  const usedNow = Object.keys(H.used).filter((id) => H.used[id] === 4);
  check(usedNow.length >= tv.st.cats.length * 5 + 1 && usedNow.every((id) => !recentIds.has(id)), 'random round uses nothing from the last two rounds');
  // Play a clue: Anna right.
  await hostC.act('select', { c: 0, r: 2 });
  await hostC.waitFor((s) => s.phase === 'clue' && s.clue.q, 'random clue');
  const rq = BANK.questions.find((q) => q.q === hostC.st.clue.q && q.kind === 'clue');
  check(!!rq && usedNow.includes(rq.id), 'random clue comes from the bank and this round');
  check(hostC.st.clue.value === 300 || hostC.st.clue.value === 600, 'random clue value', () => ({ expected: '300 or 600', actual: hostC.st.clue.value }));
  check(!('q' in P[0].st.clue) && !('a' in P[0].st.clue), 'player gets no random clue q/a');
  const before = (H.stats[rq.id] || { asked: 0, correct: 0 });
  accepted(await hostC.act('open'), 'open random clue');
  openAt = await lightUp(P[0]);
  accepted(await buzzRt(P[0], openAt, 200), 'Anna buzzes random clue');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Anna, 'random buzzed');
  accepted(await hostC.act('judge', { ok: true }), 'Anna right on random clue');
  await tv.waitFor((s) => s.phase === 'reveal' && s.clue.a === rq.a, 'random reveal a');
  H = readHistory();
  check(H.stats[rq.id].asked === before.asked + 1 && H.stats[rq.id].correct === before.correct + 1, 'random clue counted in statistics');

  // --- restart with the random round on screen ---
  const catsBefore = tv.st.cats.join('|');
  console.log(`random round: ${tv.st.cats.join(', ')}`);
  console.log('restarting server on a random round');
  await stopServer(); await sleep(300); await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'reveal' && s.role !== 'guest' && s.round === RANDOM.name, 'resume random', 6000)));
  check(tv.st.cats.join('|') === catsBefore && tv.st.clue.a === rq.a && hostC.st.clue.q === rq.q, 'random round resumed after restart');
  check(readHistory().stats[rq.id].asked === before.asked + 1, 'restart does not count the clue twice');
  accepted(await hostC.act('next'), 'random next');
  await tv.waitFor((s) => s.phase === 'board' && s.used.length === 1, 'random board after restart');

  await ownQuestions(tv, hostC, P, pid);
  await ownCategories(tv, hostC, P, pid);
  await savedRounds(tv, hostC, P);
  await savedShare(tv, hostC, P);
  await quitRefusals(tv, hostC, P);

  audit(null, P, tv, hostC);
  const counts = [tv, hostC, ...P].map((c) => `${c.name}:${c.msgs.length}`).join(' ');
  console.log('messages audited', counts);
  for (const c of [tv, hostC, ...P]) c.close();
  // Last: quit the game for real, and the Mac app mode against servers of its own.
  await quitForReal(tv);
  await appMode();
  await moveToApplications();
}

// The same seed gives the same random rounds, another seed others. Servers of their own on PORT - 1 with empty files,
// one at a time: the TV rolls two random rounds, and the rounds are read from state.json (id form).
async function seedRepro() {
  const SPORT = PORT - 1;
  const rollTwice = async (seed, k) => {
    const f = (x) => path.join(SCRATCH, `seed-${k}-${x}-${Date.now()}.json`);
    const files = { STATE_FILE: f('state'), HISTORY_FILE: f('history'), EGNA_FILE: f('egna'), SAVED_FILE: f('saved') };
    const p = spawn(BIN || process.execPath, BIN ? [] : ['server.js'], { cwd: PROJECT,
      env: { ...process.env, ...files, NO_OPEN: '1', PORT: String(SPORT), COUNTDOWN: '1', FRAGEKAMPEN_SEED: String(seed), ...(BIN ? { HOME: SCRATCH, FRAGEKAMPEN_APP: '0' } : {}) } });
    capture(`seed check ${k} (seed ${seed}) on ${SPORT}`, p);
    let out = '';
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`seed check server did not start: ${out}`)), 8000);
      const on = (d) => { out += d; if (/Mobiler:/.test(out)) { clearTimeout(t); resolve(); } };
      p.stdout.on('data', on); p.stderr.on('data', on);
      p.on('exit', (c) => { clearTimeout(t); reject(new Error(`seed check server exited ${c}: ${out}`)); });
    });
    check(out.includes(`Test mode: random seed ${seed} `), `seed check: the server says it runs with seed ${seed}`, () => out.split('\n').slice(0, 3).join(' | '));
    const c = new Client(`seed-tv-${k}`, 'tv'); c.port = SPORT; c.host = `localhost:${SPORT}`;
    c.connect();
    await c.waitFor((x) => x.role === 'tv' && x.phase === 'lobby' && x.playLink && x.hostLink, 'seed check TV');
    const boards = [];
    boards.tokens = [c.st.playLink, c.st.hostLink];
    for (let i = 0; i < 2; i++) {
      // state.json is written before the server answers.
      accepted(await c.act('random'), `seed check ${k}: roll a random round`);
      boards.push(JSON.parse(fs.readFileSync(files.STATE_FILE, 'utf8')).game.rnd);
    }
    c.close();
    await new Promise((r) => { if (p.exitCode !== null) r(); else { p.once('exit', r); p.kill('SIGTERM'); } });
    return boards;
  };
  const a = await rollTwice(SEED, 'a'), b = await rollTwice(SEED, 'b'), c = await rollTwice((SEED + 1) % 2 ** 32, 'c');
  const ids = (x) => x.map((r) => boardIds(r));
  eq(ids(b), ids(a), `the same seed (${SEED}) gives the same two random rounds`);
  check(JSON.stringify(ids(c)) !== JSON.stringify(ids(a)), `another seed (${(SEED + 1) % 2 ** 32}) gives other random rounds`, () => ids(c));
  check(JSON.stringify(ids(a)[0]) !== JSON.stringify(ids(a)[1]), 'the second roll differs from the first', () => ids(a));
  // Printed, so that two runs with the same E2E_SEED can be compared by eye: the same seed gives the same fingerprint.
  console.log(`seed check: random rounds for seed ${SEED} have fingerprint ${require('node:crypto').createHash('sha256').update(JSON.stringify(ids(a))).digest('hex').slice(0, 12)}`);
  // The seed only touches the game's picks: the QR codes stay crypto-random.
  check(a.tokens.every((t, i) => t !== b.tokens[i]), 'the same seed still gives new QR codes', () => [a.tokens, b.tokens]);
}

// Quit the game (POST /api/quit): only from the computer running the game, with the same checks as the others.
async function quitRefusals(tv, hostC, P) {
  const lanTv = new Client('lan-tv', 'tv'); lanTv.host = LAN;
  await sleep(1100);
  status(await hostC.post('/api/quit', {}), 403, 'phone POST /api/quit refused');
  status(await P[0].post('/api/quit', {}), 403, 'player POST /api/quit refused');
  status(await lanTv.post('/api/quit', {}), 403, 'POST /api/quit with the LAN Host refused');
  status(await tv.post('/api/quit', {}, { origin: 'http://evil.example' }), 403, 'POST /api/quit bad Origin refused');
  status(await tv.post('/api/quit', {}, { origin: null }), 403, 'POST /api/quit missing Origin refused');
  status(await tv.post('/api/quit', {}, { ctype: 'text/plain' }), 415, 'POST /api/quit wrong content-type refused');
  status(await tv.post('/api/quit', [1]), 400, 'POST /api/quit with a non-object body refused');
  let big = null;
  try { big = await tv.postRaw('/api/quit', JSON.stringify({ pad: 'x'.repeat(4000) })); } catch { /* the connection was closed */ }
  check(!big || big.status !== 200, 'POST /api/quit over the size limit refused');
  status(await tv.get('/api/quit'), 404, 'GET /api/quit is not served');
  eq(srv.exitCode, null, 'the server still runs after the refused quits');
}
const waitExit = (p, ms) => new Promise((r) => { if (p.exitCode !== null) return r(p.exitCode); const t = setTimeout(() => r('timeout'), ms); p.once('exit', (c) => { clearTimeout(t); r(c); }); return undefined; });
async function quitForReal(tv) {
  const before = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const watch = new Client('quit-tv', 'tv');
  watch.connect();
  await watch.waitFor((s) => s.role === 'tv', 'a TV before quitting');
  await sleep(1100);
  const r = await tv.post('/api/quit', {});
  check(r.status === 200 && r.body.ok === true, `quit: ${r.text}`);
  await watch.waitFor((s) => s.shutdown === 'quit', 'the other TV page is told the game was shut down', 2000).catch((e) => check(false, e.message));
  watch.close();
  const code = await waitExit(srv, 4000);
  eq(code, 0, `the server exits cleanly after quit (${code})`);
  const after = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  check(after.boardHash === before.boardHash && after.playToken === before.playToken && JSON.stringify(after.game.players.map((x) => [x.id, x.score])) === JSON.stringify(before.game.players.map((x) => [x.id, x.score])) && after.game.players.length >= 2,
    'state.json is intact after quit (same players, scores and codes)');
  check((fs.statSync(STATE).mode & 0o777) === 0o600 && !fs.existsSync(`${STATE}.tmp`), 'state.json stays 0600, no tmp file left');
}

// The Mac app mode (FRAGEKAMPEN_APP=1), like Fragekampen.app: no text window, everything in the log in the data folder,
// the launcher exits at once and the server runs as its own process. Tested with ports and data folders of its own.
async function appMode() {
  const LAN_IP = LAN.split(':')[0];
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(STATE_FILE|HISTORY_FILE|EGNA_FILE|SAVED_FILE|LOG_FILE|FRAGEKAMPEN_\w+|HOST_IP|PORT)$/.test(k)));
  const home = (name) => { const h = path.join(SCRATCH, `app-${name}-${Date.now()}`); fs.mkdirSync(h); LOG_FILES.push({ name: `app mode ${name}`, file: path.join(h, 'Frågekampen', 'fragekampen.log') }); return h; };
  const launchApp = (h, port, extra = {}) => new Promise((resolve) => {
    const p = spawn(BIN || process.execPath, BIN ? [] : ['server.js'], { cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...clean, HOME: h, FRAGEKAMPEN_HOME: path.join(h, 'Frågekampen'), FRAGEKAMPEN_APP: '1', NO_OPEN: '1', NO_DIALOG: '1', PORT: String(port), COUNTDOWN: '1', FRAGEKAMPEN_SEED: String(SEED), ...extra } });
    capture(`app-mode launcher on ${port}`, p);
    let out = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => { p.kill(); resolve({ code: 'timeout', out }); }, 8000);
    p.on('exit', (code) => { clearTimeout(t); resolve({ code, out }); });
  });
  const logOf = (h) => { try { return fs.readFileSync(path.join(h, 'Frågekampen', 'fragekampen.log'), 'utf8'); } catch { return ''; } };
  const until = async (fn, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (fn()) return true; await sleep(100); } return !!fn(); };
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const childPid = (h) => Number((/Startade servern \(process (\d+)\)/.exec(logOf(h)) || [])[1]);
  const tvOn = (port) => { const c = new Client(`app-tv-${port}`, 'tv'); c.port = port; c.host = `localhost:${port}`; return c; };

  // 1. Start: the launcher exits at once with no output, the server writes to the log (0600) in the data folder (0700).
  const A = home('a'), APORT = PORT - 2;
  let r = await launchApp(A, APORT);
  check(r.code === 0 && r.out === '', `app mode: the launcher exits 0 with no output (${r.code}: ${r.out.slice(0, 200)})`);
  check(await until(() => /Mobiler:/.test(logOf(A))), `app mode: the server writes its address to the log: ${logOf(A).slice(0, 300)}`);
  const pidA = childPid(A);
  check(pidA > 0 && alive(pidA), 'app mode: the server runs as its own process');
  check(/Frågekampen är igång \(Mac-appen\)/.test(logOf(A)) && /Stäng av: knappen Stäng av spelet på TV:n/.test(logOf(A)) && !/Låt det här fönstret/.test(logOf(A)), 'app mode: the log has the app text, not the window text');
  modeIs(path.join(A, 'Frågekampen', 'fragekampen.log'), 0o600, 'app mode: the log is 0600');
  modeIs(path.join(A, 'Frågekampen'), 0o700, 'app mode: the data folder is 0700');
  const tvA = tvOn(APORT);
  status(await tvA.get('/tv'), 200, 'app mode: the TV page loads');
  // 2. Double-click again: the game is running, so only the TV view opens. No new server.
  r = await launchApp(A, APORT);
  check(r.code === 0 && r.out === '', `app mode: a second launch exits 0 (${r.code})`);
  check(await until(() => /Frågekampen är redan igång\. Öppnar http:\/\/localhost:\d+\/tv\./.test(logOf(A)), 3000), 'app mode: the second launch opens the TV view of the running game');
  await sleep(300);
  check((logOf(A).match(/Frågekampen är igång \(Mac-appen\)/g) || []).length === 1 && (logOf(A).match(/Startade servern/g) || []).length === 1, 'app mode: no second server', () => logOf(A).split('\n').slice(-8).join(' | '));
  // 3. A player joins; quit is refused from the phone and the LAN address, and works from the TV.
  tvA.connect();
  await tvA.waitFor((s) => s.role === 'tv' && s.playLink, 'app TV links');
  const phone = new Client('app-phone', 'phone'); phone.port = APORT; phone.host = `${LAN_IP}:${APORT}`;
  r = await phone.post('/api/join', { token: new URL(tvA.st.playLink).pathname.split('/')[2], name: 'Appa' });
  check(r.status === 200 && r.body.ok, `app mode: a player joins: ${r.text}`);
  status(await phone.post('/api/quit', {}), 403, 'app mode: phone POST /api/quit refused');
  const lanA = tvOn(APORT); lanA.host = `${LAN_IP}:${APORT}`;
  status(await lanA.post('/api/quit', {}), 403, 'app mode: /api/quit with the LAN Host refused');
  status(await tvA.post('/api/quit', {}, { origin: 'http://evil.example' }), 403, 'app mode: /api/quit bad Origin refused');
  r = await tvA.post('/api/quit', {});
  check(r.status === 200 && r.body.ok, `app mode: quit: ${r.text}`);
  check(await until(() => !alive(pidA), 4000), 'app mode: the server process ends after quit');
  tvA.close();
  const stA = JSON.parse(fs.readFileSync(path.join(A, 'Frågekampen', 'state.json'), 'utf8'));
  check(stA.game.players.some((x) => x.name === 'Appa') && (fs.statSync(path.join(A, 'Frågekampen', 'state.json')).mode & 0o777) === 0o600, 'app mode: state.json in the data folder keeps the player');
  check(/Spelet stängdes av från TV:n\./.test(logOf(A)), 'app mode: the log says the game was shut down from the TV');
  // The next start resumes the same game.
  r = await launchApp(A, APORT);
  check(await until(() => (logOf(A).match(/Mobiler:/g) || []).length === 2), 'app mode: starts again');
  check(/Fortsätter det sparade spelet/.test(logOf(A)), 'app mode: the saved game resumes after quit');
  const pidA2 = Number([...logOf(A).matchAll(/Startade servern \(process (\d+)\)/g)].pop()[1]);
  const tvA2 = tvOn(APORT);
  await sleep(1100);
  await tvA2.post('/api/quit', {});
  check(await until(() => !alive(pidA2), 4000), 'app mode: the resumed server quits too');

  // 4. By itself: no TV page connected for FRAGEKAMPEN_IDLE_TV_MS.
  const B = home('b'), BPORT = PORT - 4;
  r = await launchApp(B, BPORT, { FRAGEKAMPEN_IDLE_TV_MS: '2500', FRAGEKAMPEN_IDLE_ACTIVITY_MS: '600000' });
  check(await until(() => /Mobiler:/.test(logOf(B))), 'idle: the server starts');
  const pidB = childPid(B);
  const tvB = tvOn(BPORT);
  tvB.connect();
  await tvB.waitFor((s) => s.role === 'tv', 'idle TV');
  // With the TV connected nothing happens, for longer than the limit.
  await sleep(3000);
  check(alive(pidB), 'idle: no shutdown while a TV page is connected');
  // A reload within the window cancels it.
  tvB.close(); await sleep(700); tvB.closed = false; tvB.connect(); await sleep(1200);
  check(alive(pidB), 'idle: reconnecting within the window cancels the shutdown');
  tvB.close();
  check(await until(() => !alive(pidB), 5000), 'idle: shuts down after the TV page has been gone for FRAGEKAMPEN_IDLE_TV_MS');
  check(/Spelet stängdes av eftersom ingen TV-sida har varit öppen på \d+ sekunder\./.test(logOf(B)), `idle: the log says why: ${logOf(B).split('\n').slice(-3).join(' | ')}`);
  check(fs.existsSync(path.join(B, 'Frågekampen', 'state.json')), 'idle: state.json was written');

  // 5. No game activity at all for FRAGEKAMPEN_IDLE_ACTIVITY_MS: off, even with the TV connected, and the TV is told why.
  const C = home('c'), CPORT = PORT - 5;
  r = await launchApp(C, CPORT, { FRAGEKAMPEN_IDLE_TV_MS: '600000', FRAGEKAMPEN_IDLE_ACTIVITY_MS: '3000' });
  check(await until(() => /Mobiler:/.test(logOf(C))), 'no activity: the server starts');
  const pidC = childPid(C);
  const tvC = tvOn(CPORT);
  tvC.connect();
  await tvC.waitFor((s) => s.role === 'tv', 'no-activity TV');
  // A game action postpones it.
  await sleep(2000);
  check((await tvC.act('pick', { b: 0 })).ok !== undefined, 'no activity: a TV action');
  await sleep(1500);
  check(alive(pidC), 'no activity: an action resets the timer');
  const st = await tvC.waitFor((s) => s.shutdown === 'no-activity', 'the TV is told the game was shut down for no activity', 5000).catch((e) => { check(false, e.message); return null; });
  check(st && st.shutdown === 'no-activity', 'no activity: the TV gets shutdown = no-activity');
  check(await until(() => !alive(pidC), 3000), 'no activity: the server exits');
  tvC.close();
  check(/Spelet stängdes av eftersom ingen har spelat på 3 sekunder\./.test(logOf(C)), 'no activity: the log says why');

  // 6. The port is used by another program, and the log is too big: a dialog (here only the log), nothing starts.
  const D = home('d'), DPORT = PORT - 3;
  fs.mkdirSync(path.join(D, 'Frågekampen'), { mode: 0o700 });
  const old = 'gammal rad\n'.repeat(110000);
  fs.writeFileSync(path.join(D, 'Frågekampen', 'fragekampen.log'), old, { mode: 0o600 });
  const other = http.createServer((q, s2) => s2.end('hej'));
  await new Promise((ok) => other.listen(DPORT, '127.0.0.1', ok));
  r = await launchApp(D, DPORT);
  eq(r.code, 0, `busy port: the launcher exits 0 (${r.code})`);
  check(await until(() => /Port \d+ används redan av ett annat program/.test(logOf(D)) && /is already used by another program/.test(logOf(D))), `busy port: the log has the message: ${logOf(D).slice(0, 400)}`);
  const pidD = childPid(D);
  check(await until(() => !alive(pidD), 4000), 'busy port: the server gives up');
  check(fs.readFileSync(path.join(D, 'Frågekampen', 'fragekampen.log.1'), 'utf8') === old && logOf(D).length < 20000, 'busy port: the big log was moved to fragekampen.log.1');
  modeIs(path.join(D, 'Frågekampen', 'fragekampen.log.1'), 0o600, 'the old log stays 0600');
  await new Promise((ok) => other.close(ok));

  // 7. A broken file in the data folder: the error in both languages in the log, and the server stops.
  const E = home('e'), EPORT = PORT - 6;
  fs.mkdirSync(path.join(E, 'Frågekampen'), { mode: 0o700 });
  fs.writeFileSync(path.join(E, 'Frågekampen', 'saved-boards.json'), '{ trasig');
  r = await launchApp(E, EPORT);
  check(await until(() => /Rätta eller flytta filen/.test(logOf(E)) && /A file could not be read/.test(logOf(E))), `broken file: the log has the message: ${logOf(E).slice(0, 300)}`);
  const pidE = childPid(E);
  check(await until(() => !alive(pidE), 3000), 'broken file: the server stops');
}

// The Mac app moves itself to Applications (macapp.js, moveApp), with real ditto, xattr and codesign. Mac only.
// The bundle: the built one (E2E_BIN inside a .app), otherwise one made here with this Node binary in it (ad hoc signed),
// running server.js. Nothing is started through Launch Services: FRAGEKAMPEN_TEST_OPEN_LOG only records open, and the
// dialogs are answered with FRAGEKAMPEN_TEST_DIALOG_ANSWER (no osascript). Applications and the Trash are test folders.
// No bundle that runs is quarantined or has a broken signature (that would bring up real macOS dialogs).
async function moveToApplications() {
  if (process.platform !== 'darwin') { console.log('move to Applications: skipped (needs macOS: ditto, xattr and codesign)'); return; }
  const { execFileSync } = require('node:child_process');
  const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const shOk = (cmd, args) => { try { sh(cmd, args); return true; } catch { return false; } };
  const ID = 'io.github.danielhallbro.fragekampen';
  const root = fs.realpathSync(fs.mkdtempSync(path.join(SCRATCH, 'flytt-')));
  // The template, which every part copies.
  const template = path.join(root, 'mall', 'Fragekampen.app');
  const realApp = BIN && /\.app\/Contents\/MacOS\/[^/]+$/.test(BIN) ? BIN.replace(/\/Contents\/MacOS\/[^/]+$/, '') : null;
  if (realApp) {
    fs.mkdirSync(path.dirname(template), { recursive: true });
    sh('/usr/bin/ditto', [realApp, template]);
  } else {
    fs.mkdirSync(path.join(template, 'Contents', 'MacOS'), { recursive: true });
    fs.mkdirSync(path.join(template, 'Contents', 'Resources'));
    fs.copyFileSync(fs.realpathSync(process.execPath), path.join(template, 'Contents', 'MacOS', 'Fragekampen'));
    fs.chmodSync(path.join(template, 'Contents', 'MacOS', 'Fragekampen'), 0o755);
    // Homebrew's Node finds libnode through @rpath (next to it, in ../lib). The Node from nodejs.org needs nothing.
    const libDir = path.join(path.dirname(fs.realpathSync(process.execPath)), '..', 'lib');
    const libs = fs.existsSync(libDir) ? fs.readdirSync(libDir).filter((f) => /^libnode.*\.dylib$/.test(f)) : [];
    if (libs.length) fs.mkdirSync(path.join(template, 'Contents', 'lib'));
    // Homebrew's files are read-only (0444); a real app has writable files, and xattr needs to write.
    for (const f of libs) { fs.copyFileSync(path.join(libDir, f), path.join(template, 'Contents', 'lib', f)); fs.chmodSync(path.join(template, 'Contents', 'lib', f), 0o644); }
    fs.writeFileSync(path.join(template, 'Contents', 'Info.plist'), '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
      + `<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${ID}</string><key>CFBundleExecutable</key><string>Fragekampen</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>\n`);
    fs.writeFileSync(path.join(template, 'Contents', 'Resources', 'test.txt'), 'test\n');
    sh('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', template]);
  }
  check(shOk('/usr/bin/codesign', ['--verify', '--deep', '--strict', template]), 'move: the test app is signed');
  const args = realApp ? [] : [path.join(PROJECT, 'server.js')];
  const MPORT = PORT - 7;
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(STATE_FILE|HISTORY_FILE|EGNA_FILE|SAVED_FILE|LOG_FILE|NO_DIALOG|FRAGEKAMPEN_\w+|HOST_IP|PORT)$/.test(k)));
  const until = async (fn, ms = 8000) => { for (let i = 0; i < ms / 100; i++) { if (fn()) return true; await sleep(100); } return !!fn(); };
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  let n = 0;
  // A new home with the app in home/<where> (like a real home folder: Downloads, Desktop or Documents).
  const place = (where) => {
    const h = path.join(root, `hem-${++n}`);
    const src = path.join(h, where, 'Spel för jul ö', 'Fragekampen.app');
    fs.mkdirSync(path.dirname(src), { recursive: true });
    sh('/usr/bin/ditto', [template, src]);
    // No quarantine mark here: a marked bundle that runs makes Gatekeeper show a real dialog on screen and stop the
    // program. That the mark is removed from the copy (and only there) is tested in test/macapp.test.js.
    const env = { ...clean, HOME: h, FRAGEKAMPEN_HOME: path.join(h, 'Frågekampen'), FRAGEKAMPEN_APP: '1', NO_OPEN: '1', PORT: String(MPORT), COUNTDOWN: '1', FRAGEKAMPEN_SEED: String(SEED),
      FRAGEKAMPEN_APPS_DIR: path.join(h, 'Appar test'), FRAGEKAMPEN_TRASH_DIR: path.join(h, 'Papperskorg'), FRAGEKAMPEN_TEST_OPEN_LOG: path.join(h, 'open.log') };
    fs.mkdirSync(env.FRAGEKAMPEN_TRASH_DIR);
    LOG_FILES.push({ name: `move ${where} #${n}`, file: path.join(h, 'Frågekampen', 'fragekampen.log') });
    return { h, src, env, apps: env.FRAGEKAMPEN_APPS_DIR, copy: path.join(env.FRAGEKAMPEN_APPS_DIR, 'Fragekampen.app'), trash: env.FRAGEKAMPEN_TRASH_DIR };
  };
  const quarantined = (p) => { try { return /com\.apple\.quarantine/.test(sh('/usr/bin/xattr', ['-r', p])); } catch { return null; } };
  // Guard: a bundle only runs if it is fully signed and not quarantined, so macOS never shows a dialog.
  const safeToRun = (app) => quarantined(app) === false && shOk('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  const run = (app, env, answer) => new Promise((resolve) => {
    if (!safeToRun(app)) { check(false, `move: refusing to run ${app} (quarantined or not validly signed)`); resolve({ code: 'not run', out: '' }); return; }
    const p = spawn(path.join(app, 'Contents', 'MacOS', 'Fragekampen'), args, { cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, ...(answer ? { FRAGEKAMPEN_TEST_DIALOG_ANSWER: answer } : {}) } });
    capture(`move: ${path.relative(root, app)}`, p);
    let out = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => { p.kill(); resolve({ code: 'timeout', out }); }, 60000);
    p.on('exit', (code) => { clearTimeout(t); resolve({ code, out }); });
  });
  const logOf = (h) => { try { return fs.readFileSync(path.join(h, 'Frågekampen', 'fragekampen.log'), 'utf8'); } catch { return ''; } };
  const portFree = () => new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port: MPORT, path: '/tv', headers: { Host: `localhost:${MPORT}` } }, (res) => { res.resume(); resolve(false); }).on('error', (e) => resolve(e.code === 'ECONNREFUSED'));
  });
  const leftovers = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.startsWith('.fragekampen-flytt-')) : []);
  const idOf = (app) => { try { return (/<key>CFBundleIdentifier<\/key>\s*<string>([^<]*)</.exec(fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8')) || [])[1]; } catch { return undefined; } };
  // The server started from here: wait for it and shut it down with the TV's button.
  const serverUpThenQuit = async (h, what) => {
    check(await until(() => /Mobiler:/.test(logOf(h)), 15000), `${what}: the server starts from where the app is: ${logOf(h).slice(-400)}`);
    const pid = Number([...logOf(h).matchAll(/Startade servern \(process (\d+)\)/g)].pop()?.[1]);
    const tv = new Client(`move-tv-${n}`, 'tv'); tv.port = MPORT; tv.host = `localhost:${MPORT}`;
    await sleep(1100);
    await tv.post('/api/quit', {}).catch(() => {});
    check(await until(() => !alive(pid), 5000), `${what}: the server quits`);
  };

  // With the firewall on, a server from the test app (a new program) would make macOS ask about incoming connections.
  // Then the parts that start a server are skipped.
  let fwOn = false;
  try { fwOn = /enabled|State = [12]/.test(sh('/usr/libexec/ApplicationFirewall/socketfilterfw', ['--getglobalstate'])); } catch { fwOn = true; }
  const serverParts = !fwOn;
  // The test then holds the port itself (on both addresses), so a server from the test app never gets going if the
  // move fails unexpectedly and the launcher starts from where it is instead.
  const holders = [];
  if (fwOn) {
    console.log('move to Applications: the firewall is on, so the parts that start a server from the test app are skipped');
    for (const addr of ['127.0.0.1', LAN.split(':')[0]]) {
      const h = http.createServer((q, res) => res.end('upptagen'));
      await new Promise((ok, no) => { h.once('error', no); h.listen(MPORT, addr, ok); });
      holders.push(h);
    }
  }
  const noServer = async () => (serverParts ? portFree() : true);

  // 1. From Downloads, the answer Move: the copy in Applications is signed and not quarantined, the original is in the
  //    Trash, open is recorded and the launcher exits without starting a server.
  let s = place('Downloads');
  let r = await run(s.src, s.env, 'move');
  let log = logOf(s.h);
  check(r.code === 0 && r.out === '', `move: the launcher exits 0 with no output (${r.code}: ${r.out.slice(0, 300)})`);
  check(fs.existsSync(path.join(s.copy, 'Contents', 'MacOS', 'Fragekampen')) && idOf(s.copy) === ID, `move: the copy is in Applications: ${log.slice(-600)}`);
  check(shOk('/usr/bin/codesign', ['--verify', '--deep', '--strict', s.copy]), 'move: the copy is signed and valid');
  check(quarantined(s.copy) === false, 'move: the copy has no quarantine flag');
  check(!fs.existsSync(s.src), 'move: the original is gone from Downloads');
  check(idOf(path.join(s.trash, 'Fragekampen.app')) === ID, 'move: the original is in the Trash');
  check(fs.readFileSync(s.env.FRAGEKAMPEN_TEST_OPEN_LOG, 'utf8') === `/usr/bin/open -n ${s.copy}\n`, 'move: the copy is started with open -n (recorded)');
  check(!/Startade servern/.test(log) && /Avslutar startaren: kopian i Appar startar spelet\./.test(log), 'move: the launcher starts no server');
  check(await noServer(), 'move: nothing listens on the port');
  check(/Kopierar .* till /.test(log) && /Tar bort karantänmärkningen/.test(log) && /Kontrollerar kopians signatur/.test(log) && /Lade originalet i papperskorgen/.test(log), 'move: every step is in the log');
  check(leftovers(s.apps).length === 0, 'move: no work folder left in Applications');
  // The copy in Applications: no dialog, the game starts.
  if (serverParts) {
    const before = log.length;
    r = await run(s.copy, s.env, 'quit');
    await serverUpThenQuit(s.h, 'move: the copy');
    check(!/Erbjuder att flytta/.test(logOf(s.h).slice(before)), 'move: the copy in Applications shows no move dialog');
  }

  // 2. An older Frågekampen in Applications is replaced (from Desktop).
  const first = s;
  s = place('Desktop');
  sh('/usr/bin/ditto', [first.copy, s.copy]);
  fs.writeFileSync(path.join(s.copy, 'Contents', 'gammal.txt'), 'gammal');
  r = await run(s.src, s.env, 'move');
  check(r.code === 0 && !fs.existsSync(path.join(s.copy, 'Contents', 'gammal.txt')) && shOk('/usr/bin/codesign', ['--verify', '--deep', '--strict', s.copy]), `replace: the old app was replaced: ${logOf(s.h).slice(-400)}`);
  check(/Bytte ut den gamla Frågekampen/.test(logOf(s.h)) && leftovers(s.apps).length === 0 && !fs.existsSync(s.src), 'replace: logged, nothing left over, original in the Trash');
  check(await noServer() && !/Startade servern/.test(logOf(s.h)), 'replace: no server');

  // 3. Another app with the same name in Applications is left alone, and the game starts from where it is (from Documents).
  if (serverParts) {
    s = place('Documents');
    fs.mkdirSync(path.join(s.copy, 'Contents'), { recursive: true });
    fs.writeFileSync(path.join(s.copy, 'Contents', 'Info.plist'), '<plist><dict><key>CFBundleIdentifier</key><string>com.example.annan</string></dict></plist>');
    r = await run(s.src, s.env, 'move');
    check(idOf(s.copy) === 'com.example.annan' && fs.readdirSync(s.copy).join() === 'Contents', 'not ours: the other app is untouched');
    check(fs.existsSync(s.src) && fs.readdirSync(s.trash).length === 0, 'not ours: the original stays');
    check(/Flyttar inte: .* är en annan app/.test(logOf(s.h)) && /Startar härifrån i stället/.test(logOf(s.h)), 'not ours: logged');
    await serverUpThenQuit(s.h, 'not ours');
  }

  // A copy that comes out broken (bad signature) is only tested in test/macapp.test.js: here it would mean running a
  // bundle with a broken signature, which the tests must never do.

  // 4. Quit: nothing is moved and no server. Continue anyway: starts from where it is.
  s = place('Downloads');
  r = await run(s.src, s.env, 'quit');
  check(r.code === 0 && !fs.existsSync(s.copy) && fs.existsSync(s.src) && /Avslutad från rutan om att flytta appen/.test(logOf(s.h)) && !/Startade servern/.test(logOf(s.h)), 'quit: nothing moved, no server');
  check(await noServer(), 'quit: nothing listens on the port');
  if (serverParts) {
    r = await run(s.src, s.env, 'continue');
    check(!fs.existsSync(s.copy) && fs.existsSync(s.src) && /Fortsätter ändå/.test(logOf(s.h)), 'continue anyway: nothing moved');
    await serverUpThenQuit(s.h, 'continue anyway');
  }
  for (const h of holders) { h.closeAllConnections(); await new Promise((ok) => h.close(ok)); }
}

// From a board to the lobby: final with no bets or answers, a shared win if tied, then a new game.
async function toLobby(tv, hostC) {
  accepted(await hostC.act('finish'), 'finish');
  await hostC.waitFor((s) => s.phase === 'final-bet', 'final');
  accepted(await hostC.act('fq', { force: true }), 'fq');
  await hostC.waitFor((s) => s.phase === 'final-answer', 'fa');
  accepted(await hostC.act('fstop'), 'fstop');
  await hostC.waitFor((s) => s.phase === 'final-judge', 'fj');
  accepted(await hostC.act('freveal'), 'freveal');
  await tv.waitFor((s) => s.phase === 'final-reveal', 'fr');
  for (let i = 0; i < 8 && tv.st.phase === 'final-reveal'; i++) { const sq = tv.st.seq; check((await tv.act('fnext')).ok, 'fnext'); await tv.waitFor((s) => s.seq > sq, 'fnext'); }
  if (tv.st.phase === 'tiebreak') accepted(await tv.act('tieshare'), 'shared win');
  await tv.waitFor((s) => s.phase === 'end', 'end');
  accepted(await tv.act('newgame'), 'newgame');
  await Promise.all([tv, hostC].map((c) => c.waitFor((s) => s.phase === 'lobby', 'lobby')));
}

// ---------- phase (b): the category picker and the editor for own questions ----------
async function ownQuestions(tv, hostC, P, pid) {
  const lanTv = new Client('lan-tv', 'tv'); lanTv.host = LAN; // 127.0.0.1 but the LAN Host header
  // Pages and API are for the computer only.
  for (const u of ['/tv/kategorier', '/tv/egna', '/api/egna', '/api/kategorier']) {
    status(await hostC.get(u), 403, `phone GET ${u} refused`);
    status(await P[0].get(u), 403, `player GET ${u} refused`);
    status(await lanTv.get(u), 403, `GET ${u} with the LAN Host refused`);
  }
  for (const u of ['/tv/kategorier', '/tv/egna']) {
    const r = await tv.get(u);
    check(r.status === 200 && /<script src="\/(kategorier|egna)\.js"><\/script>/.test(r.text) && !/<script>|style=/.test(r.text), `TV GET ${u}: page without inline code`);
    check(/script-src 'self'/.test(r.headers['content-security-policy']), `${u} has the strict CSP`);
  }
  status(await tv.get('/api/egna', undefined, { 'Sec-Fetch-Site': 'cross-site' }), 403, 'cross-site GET /api/egna refused');
  const good = (level, extra = {}) => ({ cats: ['godis'], level, tag: 'alla', q: `Egen godisfråga nummer ${level}?`, a: `EgetGodissvar${level}`, ...extra });
  status(await hostC.post('/api/egna', good(1)), 403, 'phone POST /api/egna refused');
  status(await hostC.post('/api/egna/delete', { id: 'egen-x' }), 403, 'phone POST /api/egna/delete refused');
  status(await lanTv.post('/api/egna', good(1)), 403, 'POST /api/egna with the LAN Host refused');
  status(await tv.post('/api/egna', good(1), { origin: 'http://evil.example' }), 403, 'POST /api/egna bad Origin refused');
  status(await tv.post('/api/egna', good(1), { origin: null }), 403, 'POST /api/egna missing Origin refused');
  status(await tv.post('/api/egna', good(1), { ctype: 'text/plain' }), 415, 'POST /api/egna wrong content-type refused');
  // The server stops reading at 16 KB: an error, or the connection is cut before the body is read.
  const big = await tv.post('/api/egna', { ...good(1), fact: 'x'.repeat(17000) }).catch(() => ({ status: 'cut' }));
  check([400, 'cut'].includes(big.status), `POST /api/egna over 16 KB refused (${big.status})`);
  check(!fs.existsSync(EGNA), 'nothing written by refused requests');
  await sleep(1100);
  // Bad input: 400 with the error in both languages.
  let r = await tv.post('/api/egna', { ...good(1), a: '' });
  check(r.status === 400 && /svaret/.test(r.body.error) && /answer/.test(r.body.error_en), `missing answer refused: ${r.text}`);
  r = await tv.post('/api/egna', { ...good(1), cats: ['finns-inte'] });
  check(r.status === 400 && r.body.error_en, 'unknown category refused', said(r));
  r = await tv.post('/api/egna', [good(1)]);
  status(r, 400, 'array body refused');
  // Create five, one per level.
  const made = [];
  for (let level = 1; level <= 5; level++) {
    await sleep(150);
    r = await tv.post('/api/egna', good(level, level === 1 ? { accept: 'godis ett, godis 1', q_en: 'Own sweets question?', a_en: 'OwnSweetsAnswer1' } : {}));
    check(r.status === 200 && r.body.ok && /^egen-[0-9a-f]{10}$/.test(r.body.question.id) && r.body.question.tags.join() === 'alla,egen' && r.body.question.level === level, `create own ${level}: ${r.text}`);
    made.push(r.body.question);
    OWN_SEEN.set(r.body.question.id, r.body.question);
  }
  check(made[0].accept.join('|') === 'godis ett|godis 1' && !('src' in made[0]), 'accept split on commas, src optional');
  modeIs(EGNA, 0o600, 'egna.json is 0600');
  let file = JSON.parse(fs.readFileSync(EGNA, 'utf8'));
  check(file.v === 2 && Array.isArray(file.categories) && file.questions.length === 5 && file.questions[2].id === made[2].id, 'egna.json (v2) has the five questions');
  check(!fs.existsSync(`${EGNA}.tmp`), 'no tmp file left');
  // Edit one.
  await sleep(150);
  r = await tv.post('/api/egna', { ...good(3), id: made[2].id, q: 'Ändrad godisfråga?', fact: 'Ny fakta.' });
  check(r.status === 200 && r.body.question.id === made[2].id && r.body.question.q === 'Ändrad godisfråga?', `edit own: ${r.text}`);
  made[2] = r.body.question; OWN_SEEN.set(made[2].id, made[2]);
  file = JSON.parse(fs.readFileSync(EGNA, 'utf8'));
  check(file.questions.length === 5 && file.questions.find((q) => q.id === made[2].id).fact === 'Ny fakta.', 'edit saved to the file');
  r = await tv.post('/api/egna', { ...good(3), id: BANK.questions[0].id });
  status(r, 400, 'a bank/*.js question cannot be edited');
  // The same answer as a bank question: saved, with a warning.
  await sleep(150);
  const twin = BANK.questions.find((q) => q.kind === 'clue');
  r = await tv.post('/api/egna', { cats: ['musik'], level: 2, tag: 'ung', q: 'Dubblettfråga?', a: twin.a.toUpperCase() });
  check(r.status === 200 && r.body.same.includes(twin.id), `duplicate answer warning: ${r.text}`);
  const dup = r.body.question;
  // GET /api/egna: own questions and the read-only bank.
  r = await tv.get('/api/egna');
  check(r.status === 200 && r.body.own.length === 6 && r.body.bank.length === BANK.questions.length && r.body.max === 2000 && r.body.cats.godis, 'GET /api/egna', said(r));
  // Delete.
  await sleep(150);
  r = await tv.post('/api/egna/delete', { id: dup.id });
  check(r.status === 200 && r.body.ok, 'delete own', said(r));
  r = await tv.post('/api/egna/delete', { id: dup.id });
  check(r.status === 400 && r.body.error_en, 'delete twice refused', said(r));
  eq(JSON.parse(fs.readFileSync(EGNA, 'utf8')).questions.length, 5, 'file has five after delete');
  // Rate limit on the editor API.
  await sleep(1100);
  const many = await Promise.all(Array.from({ length: 14 }, () => tv.post('/api/egna/delete', { id: 'egen-0' })));
  check(many.filter((x) => x.status === 429).length >= 3, `editor API is rate limited (${many.map((x) => x.status).join(',')})`);
  await sleep(1100);

  // The picker sees the own questions at once, without a restart. Counts only, no question text.
  await toLobby(tv, hostC);
  r = await tv.get('/api/kategorier');
  const picker = r;
  check(r.status === 200 && r.body.phase === 'lobby' && r.body.own === 5 && Number.isInteger(r.body.seq), 'GET /api/kategorier', said(r));
  const godis = r.body.cats.find((c) => c.id === 'godis');
  check(godis && godis.n['|1'].join() === '1,1,1,1,1' && godis.n['alla|1'].join() === '1,1,1,1,1' && godis.n['ung|1'].join() === '1,1,1,1,1', `own counts for godis: ${JSON.stringify(godis && godis.n)}`);
  check(r.body.cats.find((c) => c.id === 'musik').n['|1'].join() === '0,0,0,0,0', 'musik has no own questions', said(r));
  check(!made.some((q) => r.text.includes(q.a) || r.text.includes(q.q)) && !/"(q|a)":/.test(r.text), 'picker data has no question text');
  // Unfillable with "only my own": a clear message, no board.
  const nBoards = tv.st.boards.length;
  r = await tv.act('build', { cats: ['godis', 'musik'], own: true });
  check(r.ok && r.notice && /Musik \(saknar 100, 200, 300, 400, 500\)/.test(r.notice.error) && /Music \(missing/.test(r.notice.error_en), `unfillable category message: ${JSON.stringify(r)}`);
  await tv.waitFor((s) => s.notice, 'notice on the TV');
  eq(tv.st.boards.length, nBoards, 'no board made');
  check((await hostC.act('build', { cats: ['godis'] })).ok === true, 'host may build too');
  refused(await P[0].act('build', { cats: ['godis'] }), 'player cannot build');
  // Own questions in godis plus two bank categories: the board is selected in the lobby.
  // Two bank categories that have questions at every level right now (the last two rounds are excluded).
  const full = picker.body.cats.filter((c) => c.id !== 'godis' && c.n['|0'].every((x) => x > 0)).slice(0, 2).map((c) => c.id);
  eq(full.length, 2, `two full categories: ${full}`);
  r = await tv.act('build', { cats: ['godis', ...full], own: false });
  check(r.ok && !r.notice, `build: ${JSON.stringify(r)}`);
  r = await tv.act('build', { cats: ['godis'], own: true });
  check(r.ok && !r.notice, `build own: ${JSON.stringify(r)}`);
  await tv.waitFor((s) => s.boards.at(-1).name === 'Vald omgång' && s.pick === s.boards.length - 1, 'custom board selected');
  check(!('notice' in tv.st), 'notice cleared');
  accepted(await tv.act('start'), 'start custom board');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === 'Vald omgång', 'custom board')));
  eq(tv.st.cats.join(), BANK.cats.godis.sv, `custom board categories ${tv.st.cats}`);
  const H = readHistory();
  check(made.every((q) => H.used[q.id] === H.round), 'own questions stamped in the history');
  // Play an own clue: Bertil right.
  accepted(await hostC.act('select', { c: 0, r: 0 }), 'select own clue');
  await hostC.waitFor((s) => s.phase === 'clue' && s.clue.q === made[0].q && s.clue.a === made[0].a && s.clue.accept.join() === made[0].accept.join(), 'host sees own q, a and accept');
  await tv.waitFor((s) => s.phase === 'clue' && s.clue.q === made[0].q && !('a' in s.clue), 'tv sees own q, not a');
  accepted(await hostC.act('open'), 'open own clue');
  const oa = await lightUp(P[1]);
  accepted(await buzzRt(P[1], oa, 180), 'Bertil buzzes own clue');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Bertil, 'own buzzed');
  accepted(await hostC.act('judge', { ok: true }), 'own clue right');
  await tv.waitFor((s) => s.phase === 'reveal' && s.clue.a === made[0].a, 'tv reveals own answer');
  eq(readHistory().stats[made[0].id].correct, 1, 'own clue counted in statistics');
  accepted(await hostC.act('next'), 'next after own clue');
  await hostC.waitFor((s) => s.phase === 'board', 'board after own clue');
  // Delete an own question that the running board uses: no crash, the square gets another 500 question in Godis.
  await sleep(150);
  r = await tv.post('/api/egna/delete', { id: made[4].id });
  status(r, 200, 'delete own question used on the board');
  OWN_SEEN.set(made[4].id, made[4]);
  await sleep(200);
  check(tv.st.phase === 'board' && tv.st.cats.length === 1 && tv.st.used.join() === '0,0', 'board still running after the delete', () => ({ expected: { phase: 'board', cats: 1, used: ['0,0'] }, actual: { phase: tv.st.phase, cats: tv.st.cats, used: tv.st.used } }));
  const live = JSON.parse(fs.readFileSync(STATE, 'utf8')).game.rnd.categories[0].clues;
  check(live[4] !== made[4].id && BANK.questions.some((q) => q.id === live[4] && q.level === 5 && q.cats.includes('godis')), `square replaced with a bank 500 in godis: ${live[4]}`);
  // Restart: the board resumes (own questions are not in the board hash).
  console.log('restarting server on a custom board');
  await stopServer(); await sleep(300); await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.role !== 'guest' && s.round === 'Vald omgång', 'resume custom', 6000)));
  check(tv.st.used.join() === '0,0' && tv.st.players.find((x) => x.id === pid.Bertil).score > 0, 'custom board resumed with scores');
  r = await tv.get('/api/egna');
  check(r.body.own.length === 4 && !r.body.own.some((q) => q.id === made[4].id), 'own questions loaded from the file after restart', said(r));
  accepted(await hostC.act('select', { c: 0, r: 4 }), 'select the replaced square');
  await hostC.waitFor((s) => s.phase === 'clue' && s.clue.q === BANK.questions.find((q) => q.id === live[4]).q, 'replaced square shows the bank question');
  accepted(await hostC.act('reveal'), 'reveal replaced');
  await hostC.waitFor((s) => s.phase === 'reveal', 'reveal replaced');
  accepted(await hostC.act('next'), 'next replaced');
  await hostC.waitFor((s) => s.phase === 'board', 'board again');
}

// ---------- own categories: create, fill, build, play, rename, delete refused while in use ----------
async function ownCategories(tv, hostC, P, pid) {
  const lanTv = new Client('lan-tv', 'tv'); lanTv.host = LAN;
  const cat = { sv: 'Testkategori', en: 'Test category' };
  await sleep(1100);
  // Same protections as the rest of the editor API.
  for (const u of ['/api/egna/kategori', '/api/egna/kategori/delete']) {
    status(await hostC.post(u, cat), 403, `phone POST ${u} refused`);
    status(await P[0].post(u, cat), 403, `player POST ${u} refused`);
    status(await lanTv.post(u, cat), 403, `POST ${u} with the LAN Host refused`);
    status(await tv.post(u, cat, { origin: 'http://evil.example' }), 403, `POST ${u} bad Origin refused`);
    status(await tv.post(u, cat, { ctype: 'text/plain' }), 415, `POST ${u} wrong content-type refused`);
  }
  eq(JSON.parse(fs.readFileSync(EGNA, 'utf8')).categories.length, 0, 'no category written by refused requests');
  await sleep(1100);
  // Bad names: 400 in both languages.
  let r = await tv.post('/api/egna/kategori', { sv: BANK.cats.godis.sv.toUpperCase() });
  check(r.status === 400 && /redan en kategori/.test(r.body.error) && /already a category/.test(r.body.error_en), `name of a bank category refused: ${r.text}`);
  r = await tv.post('/api/egna/kategori', { sv: '  ' });
  check(r.status === 400 && r.body.error_en, 'empty name refused', said(r));
  r = await tv.post('/api/egna/kategori', { sv: 'x'.repeat(41) });
  check(r.status === 400 && /40/.test(r.body.error), 'long name refused', said(r));
  r = await tv.post('/api/egna/kategori', { ...cat, color: 'red' });
  status(r, 400, 'unknown field refused');
  // Create.
  await sleep(150);
  r = await tv.post('/api/egna/kategori', cat);
  check(r.status === 200 && r.body.ok && /^egen-kat-[0-9a-f]{10}$/.test(r.body.category.id) && r.body.category.sv === cat.sv && r.body.category.en === cat.en, `create own category: ${r.text}`);
  const id = r.body.category.id;
  let file = JSON.parse(fs.readFileSync(EGNA, 'utf8'));
  check(file.v === 2 && file.categories.length === 1 && file.categories[0].id === id && (fs.statSync(EGNA).mode & 0o777) === 0o600, 'category saved in egna.json (v2, 0600)');
  await sleep(150);
  r = await tv.post('/api/egna/kategori', { sv: 'testKATEGORI' });
  check(r.status === 400 && /redan/.test(r.body.error), 'duplicate own name refused', said(r));
  // Five own questions in it, levels 1 to 5.
  const made = [];
  for (let level = 1; level <= 5; level++) {
    await sleep(150);
    r = await tv.post('/api/egna', { cats: [id], level, tag: 'alla', q: `Testfråga nivå ${level}?`, a: `Testsvaret${level}` });
    check(r.status === 200 && r.body.question.cats.join() === id, `own question ${level} in the own category: ${r.text}`);
    made.push(r.body.question); OWN_SEEN.set(r.body.question.id, r.body.question);
  }
  r = await tv.get('/api/egna');
  check(r.body.ownCats.length === 1 && r.body.cats[id].own === true && r.body.cats[id].sv === cat.sv && r.body.maxCats === 200, 'GET /api/egna has the own category', said(r));
  // The picker: marked as own, full at every level, also with "only my own".
  r = await tv.get('/api/kategorier');
  const pc = r.body.cats.find((c) => c.id === id);
  check(pc && pc.own === true && pc.sv === cat.sv && pc.en === cat.en && pc.n['|0'].join() === '1,1,1,1,1' && pc.n['|1'].join() === '1,1,1,1,1', `picker counts for the own category: ${JSON.stringify(pc)}`);
  check(!r.body.cats.find((c) => c.id === 'godis').own, 'bank categories are not marked own');
  // Build a board with it and play a clue.
  await toLobby(tv, hostC);
  r = await tv.act('build', { cats: [id], own: true });
  check(r.ok && !r.notice, `build with the own category: ${JSON.stringify(r)}`);
  await tv.waitFor((s) => s.boards.at(-1).name === 'Vald omgång' && s.pick === s.boards.length - 1, 'own-category board selected');
  accepted(await tv.act('start'), 'start own-category board');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === 'Vald omgång', 'own-category board')));
  check(tv.st.cats.join() === cat.sv && tv.st.cats_en.join() === cat.en, `own category heading on the TV: ${tv.st.cats} / ${tv.st.cats_en}`);
  accepted(await hostC.act('select', { c: 0, r: 1 }), 'select own-category clue');
  await hostC.waitFor((s) => s.phase === 'clue' && s.clue.q === made[1].q && s.clue.a === made[1].a && s.clue.cat === cat.sv, 'host sees the own-category question');
  await tv.waitFor((s) => s.phase === 'clue' && s.clue.q === made[1].q && !('a' in s.clue), 'tv sees q, not a');
  accepted(await hostC.act('open'), 'open own-category clue');
  const oa = await lightUp(P[2]);
  accepted(await buzzRt(P[2], oa, 190), 'Cecilia buzzes');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Cecilia, 'own-category buzzed');
  accepted(await hostC.act('judge', { ok: true }), 'own-category clue right');
  await tv.waitFor((s) => s.phase === 'reveal' && s.clue.a === made[1].a, 'tv reveals the answer');
  accepted(await hostC.act('next'), 'next after own-category clue');
  await hostC.waitFor((s) => s.phase === 'board', 'board after own-category clue');
  // Rename while the board runs: the heading follows at once.
  await sleep(150);
  r = await tv.post('/api/egna/kategori', { id, sv: 'Omdöpt kategori' });
  check(r.status === 200 && r.body.category.sv === 'Omdöpt kategori' && !('en' in r.body.category), `rename: ${r.text}`);
  await tv.waitFor((s) => s.cats.join() === 'Omdöpt kategori' && s.cats_en.join() === 'Omdöpt kategori', 'renamed heading on the TV');
  // Delete is refused while questions use it.
  await sleep(150);
  r = await tv.post('/api/egna/kategori/delete', { id });
  check(r.status === 400 && /används av 5 frågor/.test(r.body.error) && /used by 5 questions/.test(r.body.error_en), `delete refused while in use: ${r.text}`);
  eq(JSON.parse(fs.readFileSync(EGNA, 'utf8')).categories.length, 1, 'category still in the file');
  // Delete its questions (the running board gets bank questions instead), then the category: the board keeps running.
  for (const q of made) { await sleep(150); check((await tv.post('/api/egna/delete', { id: q.id })).status === 200, `delete own question ${q.level}`); }
  await sleep(150);
  r = await tv.post('/api/egna/kategori/delete', { id });
  check(r.status === 200 && r.body.ok, `delete the unused category: ${r.text}`);
  file = JSON.parse(fs.readFileSync(EGNA, 'utf8'));
  check(file.categories.length === 0 && !file.questions.some((q) => q.cats.includes(id)), 'category gone from the file');
  await sleep(200);
  check(tv.st.phase === 'board' && tv.st.cats.join() === 'Omdöpt kategori' && tv.st.used.join() === '0,1', `board still running after the category was deleted: ${tv.st.phase} ${tv.st.cats}`);
  // Restart with a saved board that names the deleted category: no crash, it resumes.
  console.log('restarting server after deleting an own category');
  await stopServer(); await sleep(300); await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.role !== 'guest' && s.round === 'Vald omgång', 'resume after category delete', 6000)));
  r = await tv.get('/api/egna');
  check(r.body.ownCats.length === 0 && !r.body.cats[id], 'no own category after restart', said(r));
  accepted(await hostC.act('select', { c: 0, r: 4 }), 'select a repaired square');
  await hostC.waitFor((s) => s.phase === 'clue' && BANK.questions.some((q) => q.q === s.clue.q && q.level === 5), 'repaired square shows a bank 500 question');
  accepted(await hostC.act('reveal'), 'reveal repaired');
  await hostC.waitFor((s) => s.phase === 'reveal', 'reveal repaired');
  accepted(await hostC.act('next'), 'next repaired');
  await hostC.waitFor((s) => s.phase === 'board', 'board after repaired');
}

// ---------- saved rounds: save, list, rename, choose, play, restart, delete, a missing question ----------
async function savedRounds(tv, hostC, P) {
  const lanTv = new Client('lan-tv', 'tv'); lanTv.host = LAN;
  const readSaved = () => JSON.parse(fs.readFileSync(SAVED, 'utf8'));
  await toLobby(tv, hostC);
  check(tv.st.boards.at(-1).random && !tv.st.boards.at(-1).saved, 'a custom round in the lobby, not saved yet');
  await sleep(1100);
  // Computer only, like the picker and the editor.
  for (const u of ['/api/sparade']) {
    status(await hostC.get(u), 403, `phone GET ${u} refused`);
    status(await P[0].get(u), 403, `player GET ${u} refused`);
    status(await lanTv.get(u), 403, `GET ${u} with the LAN Host refused`);
    status(await tv.get(u, undefined, { 'Sec-Fetch-Site': 'cross-site' }), 403, `cross-site GET ${u} refused`);
  }
  for (const u of ['/api/sparade', '/api/sparade/rename', '/api/sparade/delete', '/api/sparade/start']) {
    const body = { name: 'Inbrott', id: 'sparad-0000000000' };
    status(await hostC.post(u, body), 403, `phone POST ${u} refused`);
    status(await P[0].post(u, body), 403, `player POST ${u} refused`);
    status(await lanTv.post(u, body), 403, `POST ${u} with the LAN Host refused`);
    status(await tv.post(u, body, { origin: 'http://evil.example' }), 403, `POST ${u} bad Origin refused`);
    status(await tv.post(u, body, { origin: null }), 403, `POST ${u} missing Origin refused`);
    status(await tv.post(u, body, { ctype: 'text/plain' }), 415, `POST ${u} wrong content-type refused`);
  }
  check(!fs.existsSync(SAVED), 'nothing written by refused requests');
  await sleep(1100);
  const big = await tv.post('/api/sparade', { name: 'x'.repeat(5000) }).catch(() => ({ status: 'cut' }));
  check([400, 'cut'].includes(big.status), `POST /api/sparade over 4 KB refused (${big.status})`);
  let r = await tv.post('/api/sparade', { name: '   ' });
  check(r.status === 400 && /Skriv ett namn/.test(r.body.error) && r.body.error_en, 'empty name refused', said(r));
  r = await tv.post('/api/sparade', { name: 'x'.repeat(41) });
  check(r.status === 400 && /40/.test(r.body.error), 'long name refused', said(r));
  // Save the custom round in the lobby.
  const NAME = 'Julafton e2e';
  r = await tv.post('/api/sparade', { name: `  ${NAME}  ` });
  check(r.status === 200 && r.body.ok && /^sparad-[0-9a-f]{10}$/.test(r.body.saved.id) && r.body.saved.name === `${NAME}`, `save: ${r.text}`);
  const id = r.body.saved.id;
  modeIs(SAVED, 0o600, 'saved-boards.json is 0600');
  let file = readSaved();
  const rnd = JSON.parse(fs.readFileSync(STATE, 'utf8')).game.rnd;
  check(file.v === 1 && file.saved.length === 1 && file.saved[0].id === id && JSON.stringify(file.saved[0].board.categories.map((c) => c.clues)) === JSON.stringify(rnd.categories.map((c) => c.clues))
    && file.saved[0].board.final === rnd.final && Object.keys(file.saved[0].board).join() === 'categories,final,tiebreak', 'the file holds the round in id form');
  await tv.waitFor((s) => s.boards.at(-1).name === NAME && s.boards.at(-1).saved === true, 'the lobby shows the saved name');
  await sleep(150);
  r = await tv.post('/api/sparade', { name: NAME.toUpperCase() });
  check(r.status === 400 && /redan en sparad omgång/.test(r.body.error) && /already a saved round/.test(r.body.error_en), 'duplicate name refused', said(r));
  // The list: names and category headings only, no question text.
  r = await tv.get('/api/sparade');
  check(r.status === 200 && r.body.max === 200 && r.body.saved.length === 1 && Object.keys(r.body.saved[0]).join() === 'id,name,at,cats', `GET /api/sparade: ${r.text}`);
  check(!BANK.questions.some((q) => r.text.includes(q.q)), 'the list holds no question text');
  // Roll a new random round, rename the saved one, then choose it again.
  accepted(await tv.act('random'), 'roll another random round');
  await tv.waitFor((s) => s.boards.at(-1).name === RANDOM.name && !s.boards.at(-1).saved, 'new random round, not saved');
  await sleep(150);
  r = await tv.post('/api/sparade/rename', { id, name: 'Nyårsafton e2e' });
  check(r.status === 200 && r.body.saved.name === 'Nyårsafton e2e' && readSaved().saved[0].name === 'Nyårsafton e2e', `rename: ${r.text}`);
  check(tv.st.boards.at(-1).name === RANDOM.name, 'renaming another saved round leaves the random round alone');
  await sleep(150);
  r = await tv.post('/api/sparade/start', { id: 'sparad-0000000000' });
  check(r.status === 400 && /finns inte längre/.test(r.body.error), 'unknown id refused', said(r));
  r = await tv.post('/api/sparade/start', { id });
  check(r.status === 200 && r.body.ok && r.body.repaired === false, `choose the saved round: ${r.text}`);
  await tv.waitFor((s) => s.boards.at(-1).name === 'Nyårsafton e2e' && s.pick === s.boards.length - 1, 'saved round chosen in the lobby');
  const saved = readSaved().saved[0].board;
  check(tv.st.cats.join('|') === saved.categories.map((c) => BANK.cats[c.cat] ? BANK.cats[c.cat].sv : c.name).join('|'), `saved categories on the TV: ${tv.st.cats}`);
  // Play it: the history is stamped like any round, and a clue is the saved question.
  const H0 = readHistory();
  accepted(await tv.act('start'), 'start the saved round');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === 'Nyårsafton e2e', 'saved round board')));
  const H = readHistory();
  const allIds = [...saved.categories.flatMap((c) => c.clues), saved.final, ...saved.tiebreak];
  check(H.round === H0.round + 1 && allIds.every((x) => H.used[x] === H.round), 'the saved round stamps the history');
  accepted(await hostC.act('select', { c: 0, r: 0 }), 'select a saved square');
  await hostC.waitFor((s) => s.phase === 'clue' && s.clue.q === BANK.questions.find((q) => q.id === saved.categories[0].clues[0]).q, 'the saved question');
  r = await tv.post('/api/sparade/start', { id });
  check(r.status === 400 && /inte i lobbyn/.test(r.body.error), 'choosing a saved round mid-game refused', said(r));
  accepted(await hostC.act('reveal'), 'reveal saved square');
  await hostC.waitFor((s) => s.phase === 'reveal', 'reveal saved');
  // Restart: the saved round resumes.
  console.log('restarting server on a saved round');
  await stopServer(); await sleep(300); await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'reveal' && s.role !== 'guest' && s.round === 'Nyårsafton e2e', 'resume saved round', 6000)));
  r = await tv.get('/api/sparade');
  check(r.body.saved.length === 1 && r.body.saved[0].name === 'Nyårsafton e2e', 'saved rounds loaded from the file after restart', said(r));
  accepted(await hostC.act('next'), 'next after restart');
  await hostC.waitFor((s) => s.phase === 'board', 'board after restart');
  // A saved round whose question is gone: written by hand, read at startup, repaired when chosen.
  await toLobby(tv, hostC);
  file = readSaved();
  const broken = JSON.parse(JSON.stringify(file.saved[0]));
  Object.assign(broken, { id: 'sparad-abcdef0123', name: 'Trasig', at: Date.now() });
  broken.board.categories[0].clues[3] = 'finns-inte-alls';
  fs.writeFileSync(SAVED, JSON.stringify({ v: 1, saved: [...file.saved, broken] }));
  await stopServer(); await sleep(300); await startServer();
  await tv.waitFor((s) => s.phase === 'lobby' && s.role === 'tv', 'lobby after restart');
  await sleep(1100);
  r = await tv.post('/api/sparade/start', { id: broken.id });
  check(r.status === 200 && r.body.repaired === true, `missing question repaired: ${r.text}`);
  await tv.waitFor((s) => s.boards.at(-1).name === 'Trasig' && s.notice && /bytts mot andra/.test(s.notice.error), 'repair notice on the TV');
  const live = JSON.parse(fs.readFileSync(STATE, 'utf8')).game.rnd.categories[0].clues[3];
  // The repair may pick an own question in the category (chance decides), so own questions count too.
  const ownNow = fs.existsSync(EGNA) ? JSON.parse(fs.readFileSync(EGNA, 'utf8')).questions : [];
  check(live !== 'finns-inte-alls' && [...BANK.questions, ...ownNow].some((q) => q.id === live && q.kind === 'clue'), `repaired square: ${live}`);
  // Delete both: the lobby keeps the round, without the saved mark.
  await sleep(150);
  status(await tv.post('/api/sparade/delete', { id: broken.id }), 200, 'delete the repaired one');
  await tv.waitFor((s) => !s.boards.at(-1).saved && s.boards.at(-1).name === 'Trasig', 'mark gone, name kept');
  await sleep(150);
  status(await tv.post('/api/sparade/delete', { id }), 200, 'delete the other');
  r = await tv.post('/api/sparade/delete', { id });
  check(r.status === 400 && /finns inte längre/.test(r.body.error), 'delete twice refused', said(r));
  eq(readSaved().saved.length, 0, 'the file is empty');
  await sleep(1100);
  const many = await Promise.all(Array.from({ length: 14 }, () => tv.post('/api/sparade/delete', { id })));
  check(many.some((x) => x.status === 429), 'rate limit on /api/sparade', () => many.map((x) => x.status).join(','));
}

// Export a saved round to a file and import one, as if it came from another computer.
async function savedShare(tv, hostC, P) {
  const lanTv = new Client('lan-tv', 'tv'); lanTv.host = LAN;
  const readSaved = () => JSON.parse(fs.readFileSync(SAVED, 'utf8'));
  const readEgna = () => (fs.existsSync(EGNA) ? JSON.parse(fs.readFileSync(EGNA, 'utf8')) : { questions: [], categories: [] });
  await sleep(1100);
  check(tv.st.phase === 'lobby' && tv.st.boards.at(-1).random, 'share: a round in the lobby');
  let r = await tv.post('/api/sparade', { name: 'Dela e2e' });
  check(r.status === 200 && r.body.ok, `share: save a round: ${r.text}`);
  const id = r.body.saved.id;
  const exportUrl = `/api/sparade/export?id=${id}`;
  // Export: a download from the computer only.
  status(await hostC.get(exportUrl), 403, 'phone GET export refused');
  status(await P[0].get(exportUrl), 403, 'player GET export refused');
  status(await lanTv.get(exportUrl), 403, 'GET export with the LAN Host refused');
  status(await tv.get(exportUrl, undefined, { 'Sec-Fetch-Site': 'cross-site' }), 403, 'cross-site GET export refused');
  r = await tv.get('/api/sparade/export?id=sparad-0000000000');
  check(r.status === 404 && /finns inte längre/.test(r.body.error), 'export of an unknown id refused', said(r));
  r = await tv.get(exportUrl, undefined, { 'Sec-Fetch-Site': 'same-origin' });
  const H = r.headers;
  check(r.status === 200 && /^application\/json/.test(H['content-type']), `export: ${r.status} ${H['content-type']}`);
  check(H['content-disposition'] === 'attachment; filename="Fragekampen - Dela e2e.json"; filename*=UTF-8\'\'Fr%C3%A5gekampen%20%E2%80%93%20Dela%20e2e.json', `export filename: ${H['content-disposition']}`);
  check(/default-src 'none'/.test(H['content-security-policy']) && H['x-content-type-options'] === 'nosniff' && H['cache-control'] === 'no-store', 'export has the usual security headers');
  const file = r.body;
  const entry = readSaved().saved.find((x) => x.id === id);
  check(file && file.format === 'fragekampen-round' && file.v === 1 && file.name === 'Dela e2e' && JSON.stringify(file.board) === JSON.stringify(entry.board)
    && Object.keys(file).join() === 'format,v,name,board,own', 'export holds the round in id form');
  check(!/"at"|sparad-|history|stats/.test(r.text), 'export holds no saved id, time or history');
  // A file from another computer: one own question in an own category, and a bank question this version does not have.
  const shared = JSON.parse(JSON.stringify(file));
  Object.assign(shared, { name: 'Delad omgång e2e' });
  shared.board.categories[0].clues[0] = 'egen-remote1';
  shared.board.categories[0].clues[1] = 'saknas-i-banken';
  // The export's own questions come along (a random round can contain some), and they already exist here, so they are reused.
  const fileOwn = file.own.questions.filter((q) => JSON.stringify(shared.board).includes(`"${q.id}"`));
  shared.own = { questions: [...fileOwn, { id: 'egen-remote1', kind: 'clue', cats: ['egen-kat-abc'], tags: ['alla', 'egen'], level: 1, q: 'E2E unik testfråga', a: 'E2E testsvar' }],
    categories: [...file.own.categories, { id: 'egen-kat-abc', sv: 'E2E testkategori' }] };
  const savedBefore = fs.readFileSync(SAVED, 'utf8'), egnaBefore = fs.existsSync(EGNA) ? fs.readFileSync(EGNA, 'utf8') : null;
  await sleep(1100);
  // Import: the same checks as the other saved-round calls.
  status(await hostC.post('/api/sparade/import', shared), 403, 'phone POST import refused');
  status(await P[0].post('/api/sparade/import', shared), 403, 'player POST import refused');
  status(await lanTv.post('/api/sparade/import', shared), 403, 'POST import with the LAN Host refused');
  status(await tv.post('/api/sparade/import', shared, { origin: 'http://evil.example' }), 403, 'POST import bad Origin refused');
  status(await tv.post('/api/sparade/import', shared, { origin: null }), 403, 'POST import missing Origin refused');
  status(await tv.post('/api/sparade/import', shared, { ctype: 'text/plain' }), 415, 'POST import wrong content-type refused');
  r = await tv.postRaw('/api/sparade/import', JSON.stringify({ ...shared, pad: 'x'.repeat(300 * 1024) }));
  check(r.status === 413 && /för stor/.test(r.body.error) && r.body.error_en, `POST import over 256 KB refused (${r.status})`);
  r = await tv.postRaw('/api/sparade/import', '{ inte json');
  check(r.status === 400 && /inte en omgång/.test(r.body.error), 'import of a file that is not JSON refused', said(r));
  r = await tv.post('/api/sparade/import', { ...shared, format: 'annat' });
  check(r.status === 400 && /inte en omgång/.test(r.body.error), 'import of another kind of file refused', said(r));
  r = await tv.postRaw('/api/sparade/import', JSON.stringify(shared).replace('{', '{"__proto__":{"polluted":1},'));
  check(r.status === 400 && /okänt fält __proto__/.test(r.body.error), 'import with a __proto__ key refused', said(r));
  r = await tv.post('/api/sparade/import', { ...shared, own: { ...shared.own, questions: [{ ...shared.own.questions[0], q: 'x'.repeat(301) }] } });
  check(r.status === 400 && /högst 300/.test(r.body.error), 'import with a too long own question refused', said(r));
  check(fs.readFileSync(SAVED, 'utf8') === savedBefore && (fs.existsSync(EGNA) ? fs.readFileSync(EGNA, 'utf8') : null) === egnaBefore, 'nothing written by refused imports');
  await sleep(1100);
  r = await tv.post('/api/sparade/import', shared);
  check(r.status === 200 && r.body.ok && r.body.saved.name === 'Delad omgång e2e' && r.body.added === 1 && r.body.reused === fileOwn.length && r.body.swapped === 1 && r.body.dropped === 0, `import: ${r.text}`);
  const egna = readEgna();
  const mine = egna.questions.find((q) => q.q === 'E2E unik testfråga');
  const cat = egna.categories.find((c) => c.sv === 'E2E testkategori');
  check(mine && mine.id !== 'egen-remote1' && /^egen-[0-9a-f]{10}$/.test(mine.id) && cat && /^egen-kat-[0-9a-f]{10}$/.test(cat.id) && mine.cats.join() === cat.id, `the own question and category were added: ${JSON.stringify(mine)}`);
  modeIs(EGNA, 0o600, 'egna.json stays 0600'); modeIs(SAVED, 0o600, 'saved-boards.json stays 0600');
  const got = readSaved().saved.find((x) => x.id === r.body.saved.id);
  const live = new Set([...BANK.questions.map((q) => q.id), ...egna.questions.map((q) => q.id)]);
  check(got && got.board.categories[0].clues[0] === mine.id && got.board.categories[0].clues[1] !== 'saknas-i-banken'
    && [...got.board.categories.flatMap((c) => c.clues), got.board.final, ...got.board.tiebreak].every((x) => live.has(x)), 'the imported round points at the new question and the repaired square');
  // The same file again: the question is reused, and the name gets a number.
  await sleep(150);
  r = await tv.post('/api/sparade/import', shared);
  check(r.status === 200 && r.body.added === 0 && r.body.reused === 1 + fileOwn.length && r.body.saved.name === 'Delad omgång e2e (2)', `import again: ${r.text}`);
  check(readEgna().questions.filter((q) => q.q === 'E2E unik testfråga').length === 1, 'no copy of the own question');
  // Export the imported round: its own question and category go along.
  r = await tv.get(`/api/sparade/export?id=${got.id}`);
  check(r.status === 200 && r.body.own.questions.length === 1 && r.body.own.questions[0].id === mine.id && r.body.own.categories.map((c) => c.id).join() === cat.id, `export with own questions: ${r.text.slice(0, 300)}`);
  check(!egna.questions.filter((q) => q.id !== mine.id).some((q) => r.text.includes(q.q)), 'export holds no other own questions');
  // Choose the imported round and see the own category on the board.
  await sleep(150);
  r = await tv.post('/api/sparade/start', { id: got.id });
  check(r.status === 200 && r.body.ok, `choose the imported round: ${r.text}`);
  await tv.waitFor((s) => s.boards.at(-1).name === 'Delad omgång e2e', 'the imported round chosen in the lobby');
  r = await tv.get('/api/sparade');
  check(r.body.maxImport === 256 * 1024 && r.body.saved.length === 3, `the list after import: ${r.body.saved.map((x) => x.name)}`);
}

main().catch((e) => { if (!FIRST_CONTEXT) FIRST_CONTEXT = { msg: 'EXCEPTION ' + e.message, tv: tvContext() }; failures.push('EXCEPTION ' + e.stack); console.log(e.stack); })
  .finally(async () => {
    await stopServer();
    for (const p of CHILDREN) if (p.exitCode === null && p.signalCode === null) p.kill('SIGTERM');
    if (failures.length) report();
    console.log(`\npassed checks: ${passed}, failures: ${failures.length}`);
    for (const f of failures) console.log(' -', f);
    if (failures.length) console.log(`\ne2e seed: ${SEED} (rerun with E2E_SEED=${SEED})`);
    process.exit(failures.length ? 1 : 0);
  });
