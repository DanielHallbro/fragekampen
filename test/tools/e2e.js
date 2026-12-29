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
// De egna frågorna i en egen fil, så att användarens bank/egna.json aldrig rörs.
const EGNA = path.join(SCRATCH, `egna-${Date.now()}.json`);
// Sparade omgångar likaså, så att användarens saved-boards.json aldrig rörs.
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
const RANDOM = require(path.join(PROJECT, 'bank.js')).RANDOM_NAME;
const readHistory = () => JSON.parse(fs.readFileSync(HISTORY, 'utf8'));
const { EARLY_LOCK_MS, COLLECT_MS, OPEN_MS, outOfReach } = require(path.join(PROJECT, 'game.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; const failures = [];
function check(cond, msg) { if (cond) { passed++; } else { failures.push(msg); console.log('FAIL:', msg); } }

// ---------- server ----------
let srv = null, LAN = null;
function startServer() {
  return new Promise((resolve, reject) => {
    srv = spawn(BIN || process.execPath, BIN ? [] : ['server.js'], { cwd: PROJECT, env: { ...process.env, NO_OPEN: '1', PORT: String(PORT), STATE_FILE: STATE, HISTORY_FILE: HISTORY, EGNA_FILE: EGNA, SAVED_FILE: SAVED, COUNTDOWN: '1', ...(BIN ? { HOME: SCRATCH, FRAGEKAMPEN_APP: '0' } : {}) } });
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
    // Tiderna efter buzzen: bara id och millisekunder, bara när buzzen är avgjord. Spelaren får bara sin egen tid.
    if (v.clue) {
      const after = v.phase === 'buzzed' || v.phase === 'reveal';
      const pids = new Set(v.players.map((x) => x.id));
      const entries = (o) => [...o.race, ...o.late];
      // Omtag efter lika snabba tider: bara id, och bara medan buzzen inte är avgjord.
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
        // Under ett omtag får TV:n och värden de lika tiderna som förra öppningen, annars inget.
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
        if (v.fin.mine) check(v.fin.mine.id === v.me, `${pc.name} got someone else's result`);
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
        check(v.fin.shown.length === Math.min(v.fin.step, v.fin.count), 'tv shown length matches step');
      }
    }
  }
  // Host may see answers in judge, but never bets before reveal.
  for (const { v } of hostC.msgs) {
    if (v.fin && v.phase !== 'final-reveal') check(!('bets' in v.fin) && !(v.fin.answers && v.phase !== 'final-judge'), `host got bets/answers in ${v.phase}`);
  }
}

async function main() {
  const startOut = await startServer();
  console.log('server up, LAN =', LAN);
  const tv = new Client('tv', 'tv');
  tv.connect();
  await tv.waitFor((s) => s.role === 'tv' && s.playLink && s.hostLink, 'tv links');
  const hostLink = new URL(tv.st.hostLink), playLink = new URL(tv.st.playLink);
  check(hostLink.host === LAN && playLink.host === LAN, 'links use LAN address');
  const hostToken = hostLink.pathname.split('/')[2], playToken = playLink.pathname.split('/')[2];

  const hostC = new Client('host', 'phone');
  const P = ['Anna', 'Bertil', 'Cecilia'].map((n) => new Client(n, 'phone'));
  const phones = [hostC, ...P];

  // --- request-level security checks ---
  check((await hostC.get('/tv')).status === 403, 'phone GET /tv refused');
  check((await hostC.get(hostLink.pathname)).status === 200, 'host link page loads');
  check((await new Client('x', 'tv').get('/tv', LAN)).status === 403, '/tv from 127.0.0.1 but LAN Host refused');
  check((await tv.get('/tv')).status === 200, 'TV GET /tv allowed');
  check((await hostC.get('/', 'evil.example:3999')).status === 403, 'bad Host refused');
  check((await hostC.post('/api/join', { token: hostToken, host: true }, { origin: 'http://evil.example' })).status === 403, 'bad Origin refused');
  check((await hostC.post('/api/join', { token: hostToken, host: true }, { origin: null })).status === 403, 'missing Origin refused');
  check((await hostC.post('/api/join', { token: hostToken, host: true }, { ctype: 'text/plain' })).status === 415, 'wrong content-type refused');
  check(hostC.cookie === null, 'no cookie from refused requests');

  // --- /api/time: same Host/Origin/content-type/rate checks as everything else ---
  {
    const t0 = Date.now();
    const tr = await hostC.post('/api/time', {});
    check(tr.status === 200 && Number.isFinite(tr.body.now) && Math.abs(tr.body.now - t0) < 1000 && Object.keys(tr.body).join() === 'now', `/api/time answers with server time only: ${tr.text}`);
    check((await tv.post('/api/time', {})).status === 200, '/api/time works for the TV');
    check((await hostC.post('/api/time', {}, { origin: 'http://evil.example' })).status === 403, '/api/time bad Origin refused');
    check((await hostC.post('/api/time', {}, { origin: null })).status === 403, '/api/time missing Origin refused');
    check((await hostC.post('/api/time', {}, { ctype: 'text/plain' })).status === 415, '/api/time wrong content-type refused');
    const evil = new Client('evilhost', 'phone'); evil.host = 'evil.example:3999';
    check((await evil.post('/api/time', {})).status === 403, '/api/time bad Host (DNS rebinding) refused');
    check((await hostC.get('/api/time')).status === 404, 'GET /api/time is not served');
    check((await hostC.post('/api/time', [1])).status === 400, '/api/time rejects non-object body');
    check(hostC.cookie === null, 'no cookie from /api/time');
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
  check(r.status === 200 && r.body.ok && hostC.cookie, 'host claim ok');
  hostC.reconnect();
  await hostC.waitFor((s) => s.role === 'host', 'host role');
  await tv.waitFor((s) => s.hasHost && !s.hostLink, 'tv hides host link');
  const thief = new Client('thief', 'phone');
  r = await thief.post('/api/join', { token: hostToken, host: true });
  check(r.status === 400 && !thief.cookie, 'host link reused is refused');
  r = await thief.post('/api/join', { token: playToken, host: true });
  check(r.status === 400, 'player token cannot claim host');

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
  check(r.status === 400, 'duplicate name refused');
  r = await hostC.post('/api/join', { token: playToken, name: 'Värd' });
  check(r.status === 400, 'host cannot join as player');
  const pid = Object.fromEntries(P.map((pc) => [pc.name, pc.st.me]));
  await tv.waitFor((s) => s.players.length === 3, 'tv 3 players');

  // phone cannot do TV/host actions
  check((await P[0].act('newhost')).ok === false, 'player cannot newhost');
  check((await P[0].act('start')).ok === false, 'player cannot start');
  check((await hostC.act('newhost')).ok === false, 'host cannot newhost (TV only)');

  // --- start Omgång 1 ---
  check(tv.st.phase === 'lobby' && tv.st.boards[tv.st.pick].name === 'Omgång 1', 'lobby preselects Omgång 1');
  check((await hostC.act('start', { seq: hostC.st.seq - 1 })).ok === false, 'stale seq start refused');
  check((await hostC.act('start')).ok === true, 'host starts');
  await hostC.waitFor((s) => s.phase === 'board', 'board');
  const B1 = board('Omgång 1');

  // --- clue 1: early press in clue, buzz, wrong, second buzz, right ---
  let s0 = hostC.st.seq;
  check((await hostC.act('select', { c: 0, r: 0 })).ok, 'select 0,0');
  check((await hostC.post('/api/action', { type: 'select', c: 0, r: 1, seq: s0 })).body.ok === false, 'double-press select with old seq refused');
  await hostC.waitFor((s) => s.phase === 'clue', 'clue');
  check(hostC.st.clue.q === B1.categories[0].clues[0].q && hostC.st.clue.a === B1.categories[0].clues[0].a, 'host sees q and a');
  await tv.waitFor((s) => s.phase === 'clue', 'tv clue');
  check(tv.st.clue.q === B1.categories[0].clues[0].q && !('a' in tv.st.clue), 'tv sees q not a');
  check(tv.st.clue.openAt === null && tv.st.clue.earlyMs === EARLY_LOCK_MS, 'no openAt before open');
  // Cecilia presses while the host reads: locked for the first opening.
  await P[2].waitFor((s) => s.phase === 'clue', 'C clue');
  EARLY.add(`${pid.Cecilia}|${P[2].st.clue.at}|1`);
  check((await raw(P[2], { type: 'buzz', early: true })).ok, 'early press in clue accepted (as early)');
  await P[2].waitFor((s) => s.clue && s.clue.early === true, 'Cecilia told she was early');
  await sleep(100);
  check(!('early' in P[0].st.clue), 'Anna not told about Cecilia');
  check((await hostC.act('open')).ok, 'open');
  await P[0].waitFor((s) => s.phase === 'countdown' && s.timer && s.clue.openAt, 'countdown');
  check(P[0].st.timer.to === P[0].st.clue.openAt && P[0].st.clue.openAt > Date.now() - 50, 'countdown timer ends at openAt');
  let openAt = await lightUp(P[0]);
  await sleep(120);
  check((await buzzRt(P[2], openAt, 100)).ok === false, 'Cecilia still early-locked (rt < EARLY_LOCK_MS)');
  check((await buzzNow(P[0], openAt)).ok, 'Anna buzz');
  await sleep(60);
  check(tv.st.phase === 'open' && !tv.st.clue.buzz, 'phase stays open during the collection window');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Anna, 'buzzed Anna');
  check(hostC.st.timer && hostC.st.timer.total === 15000, '15 s answer timer');
  // A press after the window can't win, but it is kept for the TV's list of times.
  check((await buzzNow(P[1], openAt)).ok, 'buzz after the window kept for display');
  check((await buzzNow(P[1], openAt)).ok === false, 'only one late press per player');
  await tv.waitFor((s) => s.clue.late && s.clue.late.some((x) => x.id === pid.Bertil), 'tv late Bertil');
  check(tv.st.phase === 'buzzed' && tv.st.clue.buzz === pid.Anna && tv.st.clue.race.length === 1, 'late press did not change the winner');
  check(JSON.stringify(tv.st.clue.earlyIds) === JSON.stringify([pid.Cecilia]), `tv shows Cecilia as too early: ${JSON.stringify(tv.st.clue.earlyIds)}`);
  await P[0].waitFor((s) => s.clue && Number.isInteger(s.clue.myRt), 'Anna gets her own time');
  await P[1].waitFor((s) => s.clue && Number.isInteger(s.clue.myRt), 'Bertil gets his late time');
  check(!('myRt' in P[2].st.clue) && P[2].st.clue.early === true, 'Cecilia: no time, told she was early');
  check((await hostC.act('judge', { ok: false })).ok, 'judge wrong');
  await P[0].waitFor((s) => s.phase === 'countdown' && s.clue.locked.includes(pid.Anna) && s.clue.opening === 2, 'Anna locked');
  await P[2].waitFor((s) => s.clue && s.clue.opening === 2, 'C opening 2');
  check(!('early' in P[2].st.clue), 'early lock cleared for the new opening');
  // Stale press from opening 1 arriving in opening 2's countdown: ignored, and not counted as early.
  check((await buzzRt(P[1], openAt, 300)).ok === false, 'stale openAt refused');
  await sleep(100);
  check(!('early' in P[1].st.clue), 'stale press did not early-lock Bertil');
  openAt = await lightUp(P[1], 2);
  check((await buzzNow(P[0], openAt)).ok === false, 'locked Anna cannot buzz');
  await sleep(150);
  check((await buzzNow(P[1], openAt)).ok, 'Bertil buzz');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Bertil, 'buzzed Bertil');
  await tv.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Bertil, 'tv buzzed Bertil');
  { const pr = tv.st.clue.prev;
    check(pr && pr.race.map((x) => x.id).join() === pid.Anna && pr.late.map((x) => x.id).join() === pid.Bertil && pr.earlyIds.join() === pid.Cecilia,
      `tv keeps the previous opening's times: ${JSON.stringify(pr)}`);
    check(tv.st.clue.race.map((x) => x.id).join() === pid.Bertil && tv.st.clue.late.length === 0 && tv.st.clue.earlyIds.length === 0, 'current opening starts fresh'); }
  const v1 = hostC.st.clue.value;
  check((await hostC.act('judge', { ok: true })).ok, 'judge right');
  await tv.waitFor((s) => s.phase === 'reveal', 'tv reveal');
  check(tv.st.clue.a === B1.categories[0].clues[0].a, 'tv gets a on reveal');
  check(tv.st.players.find((x) => x.id === pid.Anna).score === -v1 && tv.st.players.find((x) => x.id === pid.Bertil).score === v1, 'scores after wrong/right');
  check(tv.st.players.find((x) => x.id === pid.Bertil).turn, 'Bertil has turn');
  check((await hostC.act('next')).ok, 'next');
  await hostC.waitFor((s) => s.phase === 'board', 'board');

  // --- clue 2: TV picks; host reveals without buzzing ---
  check((await tv.act('select', { c: 1, r: 0 })).ok, 'tv select');
  await tv.waitFor((s) => s.phase === 'clue', 'clue2');
  check((await tv.act('reveal')).ok, 'tv reveal skip');
  await hostC.waitFor((s) => s.phase === 'reveal' && s.clue.result === 'skipped', 'skipped');
  check((await tv.act('next')).ok, 'tv next');
  await hostC.waitFor((s) => s.phase === 'board', 'board');

  // --- clue 3: slower-arriving but faster-reacting buzz wins ---
  check((await hostC.act('select', { c: 2, r: 0 })).ok, 'select 3');
  await hostC.waitFor((s) => s.phase === 'clue', 'c3');
  await hostC.act('open');
  openAt = await lightUp(P[0]);
  await sleep(150);
  check((await buzzRt(P[0], openAt, 140)).ok, 'Anna rt 140 arrives first');
  await sleep(90);
  check((await buzzRt(P[1], openAt, 100)).ok, 'Bertil rt 100 arrives later');
  await tv.waitFor((s) => s.phase === 'buzzed', 'b3 race');
  check(tv.st.clue.buzz === pid.Bertil, `faster reaction wins although it arrived later (winner ${tv.st.clue.buzz})`);
  check(JSON.stringify(tv.st.clue.race) === JSON.stringify([{ id: pid.Bertil, rt: 100 }, { id: pid.Anna, rt: 140 }]), `race shown: ${JSON.stringify(tv.st.clue.race)}`);
  // A dishonest claim is clamped: Cecilia can't claim a reaction later than arrival + slack (it only hurts her), never negative.
  // --- then everyone wrong -> nobody ---
  await hostC.act('judge', { ok: false });
  for (const [pc, op] of [[P[0], 2], [P[2], 3]]) {
    openAt = await lightUp(pc, op);
    await sleep(100);
    check((await buzzNow(pc, openAt)).ok, `${pc.name} buzz c3`);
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
  check((await raw(P[2], { type: 'buzz', early: true })).ok, 'Cecilia presses during countdown');
  check((await raw(P[2], { type: 'buzz', early: true })).ok === false, 'second early press changes nothing');
  await P[2].waitFor((s) => s.clue.early === true, 'Cecilia early flag');
  openAt = await lightUp(P[2]);
  await sleep(300);
  check((await buzzRt(P[2], openAt, 290)).ok === false, 'early presser refused inside the lock');
  await sleep(300);
  check((await buzzRt(P[0], openAt, 590)).ok, 'Anna rt 590');
  // Bertil is just as fast to the hundredth (0.59 s): nobody wins, only the two of them race again after 5 s.
  check((await buzzRt(P[1], openAt, 594)).ok, 'Bertil rt 594');
  await tv.waitFor((s) => s.phase === 'countdown' && s.clue.rerace, 'tv dead heat');
  check(JSON.stringify(tv.st.clue.rerace) === JSON.stringify([pid.Anna, pid.Bertil]) && !tv.st.clue.buzz, `re-race between Anna and Bertil: ${JSON.stringify(tv.st.clue.rerace)}`);
  check(tv.st.timer.total === 5000 && tv.st.clue.race.length === 0 && tv.st.clue.prev.race.map((x) => x.rt).join() === '590,594', 'tv: 5 s countdown, tied times shown as previous');
  await P[2].waitFor((s) => s.clue && s.clue.rerace, 'Cecilia sees the re-race');
  check((await raw(P[2], { type: 'buzz', early: true })).ok === false, 'Cecilia is not in the re-race');
  openAt = await lightUp(P[0], tv.st.clue.opening);
  await sleep(300);
  check((await buzzRt(P[2], openAt, 250)).ok === false, 'Cecilia refused in the re-race');
  check((await buzzRt(P[0], openAt, 250)).ok, 'Anna re-race rt 250');
  await tv.waitFor((s) => s.phase === 'buzzed', 'tv buzzed c4');
  check(tv.st.clue.buzz === pid.Anna, 'early presser lost');
  // --- TV judges when host is offline ---
  hostC.close();
  await tv.waitFor((s) => !s.hostOnline, 'host offline');
  check((await tv.act('judge', { ok: true })).ok, 'tv judges when host offline');
  hostC.closed = false; hostC.connect();
  await hostC.waitFor((s) => s.role === 'host' && s.phase === 'reveal', 'host back');
  await hostC.act('next');

  // --- finish the rest of the board by skipping ---
  await hostC.waitFor((s) => s.phase === 'board', 'board');
  const cBefore = hostC.st.players.find((x) => x.id === pid.Cecilia).score;
  check((await hostC.act('adjust', { id: pid.Cecilia, delta: 100 })).ok, 'adjust +100');
  await hostC.waitFor((s) => s.players.find((x) => x.id === pid.Cecilia).score === cBefore + 100, 'adjusted', 2000).catch(() => check(false, 'adjust applied'));
  const ncat = B1.categories.length;
  const doubles = [];
  for (let c = 0; c < ncat; c++) for (let rr = 0; rr < 5; rr++) {
    if (hostC.st.used.includes(`${c},${rr}`)) continue;
    const seq = hostC.st.seq;
    check((await hostC.act('select', { c, r: rr })).ok, `select ${c},${rr}`);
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
        check((await buzzNow(P[1], oa)).ok, 'buzz double');
        await hostC.waitFor((s) => s.phase === 'buzzed', 'double buzzed');
        check((await hostC.act('judge', { ok: true })).ok, 'judge double right');
        await tv.waitFor((s) => s.phase === 'reveal', 'double reveal');
        check(tv.st.players.find((x) => x.id === pid.Bertil).score === before + (rr + 1) * 200, 'double points awarded');
        check((await hostC.act('next')).ok, 'next after double');
        await hostC.waitFor((s) => s.phase === 'board' || s.phase === 'final-bet', 'after double');
        continue;
      }
    } else check(!hostC.st.clue.double && hostC.st.clue.value === (rr + 1) * 100, 'normal value');
    check((await hostC.act('reveal')).ok, `reveal ${c},${rr}`);
    await hostC.waitFor((s) => s.phase === 'reveal', 'reveal');
    check((await hostC.act('next')).ok, `next ${c},${rr}`);
    await hostC.waitFor((s) => s.phase === 'board' || s.phase === 'final-bet', 'after next');
  }
  check(hostC.st.phase === 'final-bet', 'last next goes to final-bet');
  check(doubles.length === 2 && doubles.every((d) => +d.split(',')[1] >= 2), `two doubles in rows 300-500: ${doubles}`);
  await Promise.all([tv, ...P].map((c) => c.waitFor((s) => s.phase === 'final-bet', 'final-bet')));
  const scores = Object.fromEntries(tv.st.players.map((x) => [x.id, x.score]));
  console.log('scores before final', scores);

  // --- final bets ---
  check(!('q' in tv.st.fin) && 'q' in hostC.st.fin, 'final q hidden from tv during bet, host has it');
  const maxA = P[0].st.fin.max;
  check(maxA === Math.max(500, scores[pid.Anna]), 'Anna max bet');
  check((await P[0].act('bet', { amount: maxA + 1 })).ok === false, 'over-max bet rejected');
  check((await P[0].act('bet', { amount: -5 })).ok === false, 'negative bet rejected');
  check((await P[0].act('bet', { amount: 1.5 })).ok === false, 'fractional bet rejected');
  check((await P[0].act('bet', { amount: '100' })).ok === false, 'string bet rejected');
  await sleep(150);
  check(P[0].st.fin.myBet === null, 'rejected bet not saved');
  check((await hostC.act('bet', { amount: 100 })).ok === false, 'host cannot bet');
  const bets = { [pid.Anna]: 400, [pid.Bertil]: 250 };
  check((await P[0].act('bet', { amount: 200 })).ok, 'Anna bet 200');
  check((await P[0].act('bet', { amount: 400 })).ok, 'Anna changes bet to 400');
  check((await P[1].act('bet', { amount: 250 })).ok, 'Bertil bet');
  await P[0].waitFor((s) => s.fin.myBet === 400, 'Anna sees own bet');
  await tv.waitFor((s) => s.fin.betIds.length === 2 && !s.fin.ready, 'tv sees 2 betIds');
  check((await hostC.act('fq')).ok === false, 'fq refused while not all bet');

  // --- restart mid final-bet ---
  console.log('restarting server mid final-bet');
  await stopServer();
  await sleep(300);
  await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'final-bet' && s.role !== 'guest', 'resume after restart', 6000)));
  check(P[0].st.fin.myBet === 400 && P[1].st.fin.myBet === 250 && P[2].st.fin.myBet === null, 'phones show own saved bets after restart');
  check(hostC.st.role === 'host', 'host still host after restart');
  check(tv.st.players.every((x) => x.score === scores[x.id]), 'scores survived restart');
  check(tv.st.fin.betIds.length === 2, 'tv betIds survived restart');
  check(!tv.st.hostLink, 'still no host link after restart');
  check((await thief.post('/api/join', { token: hostToken, host: true })).status === 400, 'old host token still dead after restart');

  check((await P[2].act('bet', { amount: 0 })).ok, 'Cecilia bets 0');
  bets[pid.Cecilia] = 0;
  await tv.waitFor((s) => s.fin.ready, 'ready');
  check((await hostC.act('fq')).ok, 'fq');
  await Promise.all([tv, ...P].map((c) => c.waitFor((s) => s.phase === 'final-answer', 'final-answer')));
  const F1 = B1.final;
  check(tv.st.fin.q === F1.q && P[0].st.fin.q === F1.q && !('a' in tv.st.fin), 'q shown, a hidden in final-answer');
  check((await P[0].act('bet', { amount: 1 })).ok === false, 'bet after fq rejected');

  // answers: Anna right, Bertil wrong (unique secret), Cecilia none
  SECRET_ANSWERS[pid.Bertil] = 'HemligtSvarBertil';
  SECRET_ANSWERS[pid.Anna] = 'HemligAnna ' + F1.a;
  check((await P[0].act('answer', { text: 'fel först' })).ok, 'Anna first answer');
  check((await P[0].act('answer', { text: SECRET_ANSWERS[pid.Anna] })).ok, 'Anna changes answer');
  check((await P[1].act('answer', { text: SECRET_ANSWERS[pid.Bertil] })).ok, 'Bertil answers');
  check((await P[2].act('answer', { text: '   ' })).ok === false, 'blank answer rejected');
  check((await P[2].act('answer', { text: 'x'.repeat(61) })).ok === false, 'too long answer rejected');
  await tv.waitFor((s) => s.fin.answered && s.fin.answered.length === 2, 'tv answered ids');
  check(P[1].st.fin.myAnswer === SECRET_ANSWERS[pid.Bertil], 'Bertil sees own answer');
  console.log('restarting server mid final-answer');
  await stopServer(); await sleep(300); await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'final-answer' && s.role !== 'guest' && s.timer && s.timer.left > 58000, 'resume final-answer', 6000)));
  check(P[1].st.fin.myAnswer === SECRET_ANSWERS[pid.Bertil] && P[0].st.fin.myAnswer === SECRET_ANSWERS[pid.Anna] && P[2].st.fin.myAnswer === null, 'answers kept after restart');
  check(P[0].st.fin.myBet === 400 && tv.st.fin.answered.length === 2, 'bet and answered ids kept after restart');
  check((await tv.act('fstop')).ok, 'fstop');
  await hostC.waitFor((s) => s.phase === 'final-judge', 'judge');
  check((await P[2].act('answer', { text: 'sent' })).ok === false, 'answer after stop rejected');
  const ans = hostC.st.fin.answers;
  check(ans.find((x) => x.id === pid.Anna).text === SECRET_ANSWERS[pid.Anna] && ans.find((x) => x.id === pid.Cecilia).text === null && ans.find((x) => x.id === pid.Cecilia).ok === false, 'host sees answers, missing = wrong');
  check(!hostC.st.fin.ready, 'not ready before judging');
  check((await tv.act('fjudge', { id: pid.Anna, ok: true })).ok === false, 'tv cannot fjudge');
  check((await hostC.act('freveal')).ok === false, 'freveal refused before judging');
  check((await hostC.act('fjudge', { id: pid.Anna, ok: true })).ok, 'judge Anna');
  check((await hostC.act('fjudge', { id: pid.Bertil, ok: true })).ok, 'judge Bertil (oops)');
  check((await hostC.act('fjudge', { id: pid.Bertil, ok: false })).ok, 'rejudge Bertil wrong');
  check((await hostC.act('fjudge', { id: pid.Cecilia, ok: true })).ok === false, 'cannot mark no-answer as right');
  await hostC.waitFor((s) => s.fin.ready, 'judge ready');
  check(tv.st.phase === 'final-judge' && Object.keys(tv.st.fin).every((k) => ['cat', 'cat_en', 'q', 'q_en', 'behind'].includes(k)), 'tv shows nothing in judge');
  check((await hostC.act('freveal')).ok, 'freveal');
  await tv.waitFor((s) => s.phase === 'final-reveal', 'reveal');

  // reveal steps
  const order = Object.keys(scores).sort((a, b) => scores[a] - scores[b]);
  const n = tv.st.fin.count;
  check(n === 3 && tv.st.fin.step === 0 && tv.st.fin.shown.length === 0, 'reveal starts at 0 of 3');
  const expected = {};
  // The catch-up rule: whoever can't reach the leader even with a full bet gets double for a right answer.
  const behind = outOfReach(Object.entries(scores).map(([id, score]) => ({ id, score })));
  check(JSON.stringify([...tv.st.fin.behind].sort()) === JSON.stringify([...behind].sort()) && P.every((pc) => JSON.stringify(pc.st.fin.behind) === JSON.stringify(tv.st.fin.behind)), `catch-up list ${JSON.stringify(tv.st.fin.behind)} = ${JSON.stringify(behind)}, same for all`);
  for (const id of order) { const ok = id === pid.Anna; expected[id] = scores[id] + (ok ? bets[id] * (behind.includes(id) ? 2 : 1) : -bets[id]); }
  console.log('catch-up rule, double payout for:', Object.keys(pid).filter((x) => behind.includes(pid[x])).join(', ') || 'nobody');
  for (let i = 0; i < n; i++) {
    const seq = tv.st.seq;
    check((await (i % 2 ? hostC : tv).act('fnext')).ok, `fnext ${i}`);
    await tv.waitFor((s) => s.seq > seq, 'step');
    const sh = tv.st.fin.shown[i];
    check(sh.id === order[i], `reveal order ${i} lowest first`);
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
  check((await tv.act('fnext')).ok, 'fnext show answer');
  await tv.waitFor((s) => s.seq > seq && s.fin.a === F1.a, 'a revealed');
  check(!P.some((pc) => pc.st.fin && 'a' in pc.st.fin), 'players never get fin.a');
  seq = tv.st.seq;
  check((await tv.act('fnext')).ok, 'fnext winner');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'end', 'end')));
  const ranks = tv.st.ranks;
  check(ranks.length === 3 && ranks[0].score === Math.max(...Object.values(expected)), 'ranks winner');
  check(P.every((pc) => pc.st.ranks && !pc.st.fin), 'players get ranks on end');

  // --- newgame, all boards from questions.js, pick Omgång 2, start ---
  check((await P[0].act('newgame')).ok === false, 'player cannot newgame');
  check((await tv.act('newgame')).ok, 'newgame');
  await tv.waitFor((s) => s.phase === 'lobby', 'lobby');
  check(tv.st.boards.length === Q.length && Q.length >= 2, `${tv.st.boards.length} boards in lobby`);
  check(tv.st.boards.map((b) => b.name).join('|') === Q.map((b) => b.name).join('|'), 'board names match questions.js');
  await Promise.all([hostC, P[0]].map((c) => c.waitFor((s) => s.phase === 'lobby', 'lobby phones')));
  check(hostC.st.boards && hostC.st.boards.length === Q.length && !('boards' in P[0].st), 'host gets boards, players do not');
  check(tv.st.boards[0].played && !tv.st.boards[1].played, 'Omgång 1 marked played');
  check(tv.st.pick === 1, 'Omgång 2 preselected');
  check(tv.st.players.every((x) => x.score === 0), 'scores reset');
  check((await tv.act('pick', { b: 0 })).ok, 'tv pick 0');
  await sleep(100);
  check((await hostC.act('pick', { b: 1 })).ok, 'host pick Omgång 2');
  await tv.waitFor((s) => s.pick === 1, 'picked 2');
  check((await hostC.act('pick', { b: 9 })).ok === false, 'bad pick refused');
  check((await hostC.act('pick', { b: Q.length })).ok === false, 'pick past the last board refused');
  check((await P[0].act('pick', { b: 2 })).ok === false, 'player cannot pick');
  check((await hostC.act('start')).ok, 'start Omgång 2');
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
  for (const [name, n] of [['Anna', 2], ['Bertil', 2]]) for (let i = 0; i < n; i++) check((await hostC.act('adjust', { id: pid[name], delta: 100 })).ok, `adjust ${name}`);
  await tv.waitFor((s) => s.players.find((x) => x.id === pid.Bertil).score === 200 && s.players.find((x) => x.id === pid.Anna).score === 200, 'tie scores');
  check((await hostC.act('finish')).ok, 'finish round 2');
  await Promise.all(P.map((c) => c.waitFor((s) => s.phase === 'final-bet', 'fb2')));
  for (const pc of P) check((await pc.act('bet', { amount: 0 })).ok, `${pc.name} bets 0`);
  await hostC.waitFor((s) => s.fin.ready, 'fb2 ready');
  check((await hostC.act('fq')).ok, 'fq2');
  await hostC.waitFor((s) => s.phase === 'final-answer', 'fa2');
  check((await hostC.act('fstop')).ok, 'fstop2');
  await hostC.waitFor((s) => s.phase === 'final-judge' && s.fin.ready, 'fj2 (no answers, all wrong)');
  check((await hostC.act('freveal')).ok, 'freveal2');
  await hostC.waitFor((s) => s.phase === 'final-reveal', 'fr2');
  for (let i = 0; i < 4; i++) { const sq = tv.st.seq; check((await tv.act('fnext')).ok, `fnext2 ${i}`); await tv.waitFor((s) => s.seq > sq, 'fr2 step'); }
  check(tv.st.phase === 'final-reveal', 'still in reveal before the winner step');
  check((await tv.act('fnext')).ok, 'fnext2 winner -> tiebreak');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'tiebreak', 'tiebreak')));
  check(JSON.stringify([...tv.st.tie.ids].sort()) === JSON.stringify([pid.Anna, pid.Bertil].sort()) && tv.st.tie.winner === null, 'tie between Anna and Bertil');
  check(P[2].st.tie && P[2].st.tie.ids.length === 2 && !('clue' in P[2].st), 'Cecilia sees who is tied, no clue');
  // Host offline during the tiebreak: the TV runs it.
  hostC.close();
  await tv.waitFor((s) => !s.hostOnline, 'host offline in tiebreak');
  check((await tv.act('next')).ok, 'tv shows the tiebreak question');
  await tv.waitFor((s) => s.phase === 'clue' && s.clue.tb, 'tb clue');
  check(tv.st.clue.value === 0 && typeof tv.st.clue.q === 'string' && !('a' in tv.st.clue), 'tv tb clue: q, no a, no value');
  await P[0].waitFor((s) => s.phase === 'clue' && s.clue && s.clue.tb, 'Anna tb clue');
  check(!('q' in P[0].st.clue || 'a' in P[0].st.clue), 'player gets no tb q/a');
  check((await raw(P[2], { type: 'buzz', early: true })).ok === false, 'Cecilia (not tied) cannot even press early');
  // Bertil offline: only Anna can buzz. She answers wrong, then the open times out (Bertil never buzzes).
  P[1].close();
  await tv.waitFor((s) => !s.players.find((x) => x.id === pid.Bertil).online, 'Bertil offline');
  check((await tv.act('open')).ok, 'tv opens tb');
  openAt = await lightUp(P[0]);
  await sleep(100);
  check((await buzzRt(P[2], openAt, 50)).ok === false, 'Cecilia cannot buzz the tiebreak');
  check((await buzzNow(P[0], openAt)).ok, 'Anna buzz tb');
  await tv.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Anna, 'tb buzzed');
  check((await tv.act('judge', { ok: false })).ok, 'tv judges Anna wrong (host offline)');
  await tv.waitFor((s) => s.phase === 'countdown' && s.clue.opening === 2, 'tb reopen');
  console.log('waiting out the 15 s open timeout with Bertil offline...');
  await tv.waitFor((s) => s.phase === 'reveal' && s.clue.result === 'timeout', 'tb timeout', OPEN_MS + 4000);
  check(tv.st.players.find((x) => x.id === pid.Anna).score === 200, 'tiebreak does not change scores');
  check(tv.st.tie.left >= 1, 'more tiebreakers left');
  check((await tv.act('next')).ok, 'next tiebreaker');
  await tv.waitFor((s) => s.phase === 'clue' && s.clue.tb, 'tb clue 2');
  hostC.closed = false; hostC.connect(); P[1].closed = false; P[1].connect();
  await hostC.waitFor((s) => s.role === 'host' && s.phase === 'clue', 'host back in tb');
  await P[1].waitFor((s) => s.phase === 'clue', 'Bertil back');
  check(typeof hostC.st.clue.a === 'string', 'host sees tb answer');
  check((await hostC.act('open')).ok, 'host opens tb 2');
  openAt = await lightUp(P[1]);
  await sleep(150);
  check((await buzzRt(P[1], openAt, 140)).ok, 'Bertil buzz tb');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Bertil, 'tb2 buzzed');
  check((await hostC.act('judge', { ok: true })).ok, 'Bertil right');
  await tv.waitFor((s) => s.phase === 'reveal' && s.tie.winner === pid.Bertil, 'tb winner');
  check((await hostC.act('next')).ok, 'to end');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'end', 'end after tb')));
  const rk = tv.st.ranks;
  check(rk[0].id === pid.Bertil && rk[0].place === 1 && rk.find((x) => x.id === pid.Anna).place === 2 && rk.find((x) => x.id === pid.Cecilia).place === 3, `tiebreak winner is sole 1st: ${JSON.stringify(rk)}`);
  check(tv.st.players.find((x) => x.id === pid.Bertil).score === 200, 'scores unchanged by tiebreak');

  // --- board selection: Omgång 3 preselected, pick the 4th board and play a clue ---
  check((await tv.act('newgame')).ok, 'newgame 3');
  await tv.waitFor((s) => s.phase === 'lobby', 'lobby 3');
  check(tv.st.boards[0].played && tv.st.boards[1].played && !tv.st.boards[2].played && !tv.st.boards[3].played, 'played marks after two rounds');
  check(tv.st.pick === 2, 'Omgång 3 preselected');
  check((await hostC.act('pick', { b: 3 })).ok, 'pick board 4');
  await tv.waitFor((s) => s.pick === 3, 'picked 4');
  check((await hostC.act('start', { intro: false })).ok, 'start board 4');
  const B4 = Q[3];
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === B4.name, 'board 4')));
  check(tv.st.cats.join() === B4.categories.map((c) => c.name).join(), 'board 4 categories');
  await hostC.act('select', { c: 5, r: 0 });
  await tv.waitFor((s) => s.phase === 'clue', 'b4 clue');
  check(tv.st.clue.q === B4.categories[5].clues[0].q, 'board 4 clue text');
  await tv.act('reveal');
  await tv.waitFor((s) => s.phase === 'reveal' && s.clue.a === B4.categories[5].clues[0].a, 'board 4 reveal a');

  // --- history: three rounds started, every bank question on them stamped ---
  let H = readHistory();
  check((fs.statSync(HISTORY).mode & 0o777) === 0o600, 'history.json is 0600');
  const ids = (b) => [...b.categories.flatMap((c) => c.clues), b.final, ...(b.tiebreak || [])].map((x) => x.id).filter(Boolean);
  check(H.round === 3, `history round ${H.round} after three started rounds`);
  check(ids(Q[0]).every((id) => H.used[id] === 1) && ids(Q[1]).every((id) => H.used[id] === 2) && ids(B4).every((id) => H.used[id] === 3), 'history stamps per round');
  check(Object.values(H.stats).some((x) => x.asked > 0 && x.correct > 0), 'history has statistics');
  const recentIds = new Set([...ids(Q[1]), ...ids(B4)]);

  // --- random round: finish board 4 (everyone tied at 0, share the win), then roll one in the lobby ---
  check((await hostC.act('next')).ok, 'b4 next');
  await hostC.waitFor((s) => s.phase === 'board', 'b4 board');
  check((await hostC.act('finish')).ok, 'b4 finish');
  await hostC.waitFor((s) => s.phase === 'final-bet', 'b4 final');
  check((await hostC.act('fq', { force: true })).ok, 'b4 fq');
  await hostC.waitFor((s) => s.phase === 'final-answer', 'b4 fa');
  check((await hostC.act('fstop')).ok, 'b4 fstop');
  await hostC.waitFor((s) => s.phase === 'final-judge', 'b4 fj');
  check((await hostC.act('freveal')).ok, 'b4 freveal');
  await tv.waitFor((s) => s.phase === 'final-reveal', 'b4 fr');
  for (let i = 0; i < 8 && tv.st.phase === 'final-reveal'; i++) { const sq = tv.st.seq; check((await tv.act('fnext')).ok, 'b4 fnext'); await tv.waitFor((s) => s.seq > sq, 'b4 fnext'); }
  if (tv.st.phase === 'tiebreak') check((await tv.act('tieshare')).ok, 'b4 shared win');
  await tv.waitFor((s) => s.phase === 'end', 'b4 end');
  check((await tv.act('newgame')).ok, 'newgame random');
  await Promise.all([tv, hostC].map((c) => c.waitFor((s) => s.phase === 'lobby', 'lobby random')));
  check((await P[0].act('random')).ok === false, 'player cannot roll a random round');
  check((await hostC.act('random')).ok, 'host rolls a random round');
  await Promise.all([tv, hostC].map((c) => c.waitFor((s) => s.boards && s.boards.length === Q.length + 1, 'random board in the list')));
  const last = tv.st.boards.at(-1);
  check(last.random === true && last.name === RANDOM.name && last.name_en === RANDOM.name_en && !last.played, 'random board listed');
  check(tv.st.pick === Q.length && hostC.st.pick === Q.length, 'random board preselected');
  check(!('boards' in P[0].st), 'players get no board list');
  check((await tv.act('start')).ok, 'start random round');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === RANDOM.name, 'random board')));
  const catNames = Object.values(BANK.cats).map((c) => c.sv);
  check(tv.st.cats.length >= 1 && tv.st.cats.length <= 6 && tv.st.cats.every((c) => catNames.includes(c)), `random categories ${tv.st.cats}`);
  check(tv.st.cats.length === 6, 'the real bank fills six categories');
  H = readHistory();
  check(H.round === 4, 'random round stamps history');
  const usedNow = Object.keys(H.used).filter((id) => H.used[id] === 4);
  check(usedNow.length >= tv.st.cats.length * 5 + 1 && usedNow.every((id) => !recentIds.has(id)), 'random round uses nothing from the last two rounds');
  // Play a clue: Anna right.
  await hostC.act('select', { c: 0, r: 2 });
  await hostC.waitFor((s) => s.phase === 'clue' && s.clue.q, 'random clue');
  const rq = BANK.questions.find((q) => q.q === hostC.st.clue.q && q.kind === 'clue');
  check(!!rq && usedNow.includes(rq.id), 'random clue comes from the bank and this round');
  check(hostC.st.clue.value === 300 || hostC.st.clue.value === 600, 'random clue value');
  check(!('q' in P[0].st.clue) && !('a' in P[0].st.clue), 'player gets no random clue q/a');
  const before = (H.stats[rq.id] || { asked: 0, correct: 0 });
  check((await hostC.act('open')).ok, 'open random clue');
  openAt = await lightUp(P[0]);
  check((await buzzRt(P[0], openAt, 200)).ok, 'Anna buzzes random clue');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Anna, 'random buzzed');
  check((await hostC.act('judge', { ok: true })).ok, 'Anna right on random clue');
  await tv.waitFor((s) => s.phase === 'reveal' && s.clue.a === rq.a, 'random reveal a');
  H = readHistory();
  check(H.stats[rq.id].asked === before.asked + 1 && H.stats[rq.id].correct === before.correct + 1, 'random clue counted in statistics');

  // --- restart with the random round on screen ---
  const catsBefore = tv.st.cats.join('|');
  console.log('restarting server on a random round');
  await stopServer(); await sleep(300); await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'reveal' && s.role !== 'guest' && s.round === RANDOM.name, 'resume random', 6000)));
  check(tv.st.cats.join('|') === catsBefore && tv.st.clue.a === rq.a && hostC.st.clue.q === rq.q, 'random round resumed after restart');
  check(readHistory().stats[rq.id].asked === before.asked + 1, 'restart does not count the clue twice');
  check((await hostC.act('next')).ok, 'random next');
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
  // Sist: Stäng av spelet på riktigt, och Mac-appens läge mot egna servrar.
  await quitForReal(tv);
  await appMode();
  await moveToApplications();
}

// Stäng av spelet (POST /api/quit): bara från datorn som kör spelet, med samma kontroller som de andra.
async function quitRefusals(tv, hostC, P) {
  const lanTv = new Client('lan-tv', 'tv'); lanTv.host = LAN;
  await sleep(1100);
  check((await hostC.post('/api/quit', {})).status === 403, 'phone POST /api/quit refused');
  check((await P[0].post('/api/quit', {})).status === 403, 'player POST /api/quit refused');
  check((await lanTv.post('/api/quit', {})).status === 403, 'POST /api/quit with the LAN Host refused');
  check((await tv.post('/api/quit', {}, { origin: 'http://evil.example' })).status === 403, 'POST /api/quit bad Origin refused');
  check((await tv.post('/api/quit', {}, { origin: null })).status === 403, 'POST /api/quit missing Origin refused');
  check((await tv.post('/api/quit', {}, { ctype: 'text/plain' })).status === 415, 'POST /api/quit wrong content-type refused');
  check((await tv.post('/api/quit', [1])).status === 400, 'POST /api/quit with a non-object body refused');
  let big = null;
  try { big = await tv.postRaw('/api/quit', JSON.stringify({ pad: 'x'.repeat(4000) })); } catch { /* anslutningen stängdes */ }
  check(!big || big.status !== 200, 'POST /api/quit over the size limit refused');
  check((await tv.get('/api/quit')).status === 404, 'GET /api/quit is not served');
  check(srv.exitCode === null, 'the server still runs after the refused quits');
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
  check(code === 0, `the server exits cleanly after quit (${code})`);
  const after = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  check(after.boardHash === before.boardHash && after.playToken === before.playToken && JSON.stringify(after.game.players.map((x) => [x.id, x.score])) === JSON.stringify(before.game.players.map((x) => [x.id, x.score])) && after.game.players.length >= 2,
    'state.json is intact after quit (same players, scores and codes)');
  check((fs.statSync(STATE).mode & 0o777) === 0o600 && !fs.existsSync(`${STATE}.tmp`), 'state.json stays 0600, no tmp file left');
}

// Mac-appens läge (FRAGEKAMPEN_APP=1), som Fragekampen.app: inget textfönster, allt i loggen i datamappen, startaren
// slutar direkt och servern kör som egen process. Testas med egna portar och datamappar.
async function appMode() {
  const LAN_IP = LAN.split(':')[0];
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(STATE_FILE|HISTORY_FILE|EGNA_FILE|SAVED_FILE|LOG_FILE|FRAGEKAMPEN_\w+|HOST_IP|PORT)$/.test(k)));
  const home = (name) => { const h = path.join(SCRATCH, `app-${name}-${Date.now()}`); fs.mkdirSync(h); return h; };
  const launchApp = (h, port, extra = {}) => new Promise((resolve) => {
    const p = spawn(BIN || process.execPath, BIN ? [] : ['server.js'], { cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...clean, HOME: h, FRAGEKAMPEN_HOME: path.join(h, 'Frågekampen'), FRAGEKAMPEN_APP: '1', NO_OPEN: '1', NO_DIALOG: '1', PORT: String(port), COUNTDOWN: '1', ...extra } });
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

  // 1. Start: startaren slutar direkt utan utdata, servern skriver i loggen (0600) i datamappen (0700).
  const A = home('a'), APORT = PORT - 2;
  let r = await launchApp(A, APORT);
  check(r.code === 0 && r.out === '', `app mode: the launcher exits 0 with no output (${r.code}: ${r.out.slice(0, 200)})`);
  check(await until(() => /Mobiler:/.test(logOf(A))), `app mode: the server writes its address to the log: ${logOf(A).slice(0, 300)}`);
  const pidA = childPid(A);
  check(pidA > 0 && alive(pidA), 'app mode: the server runs as its own process');
  check(/Frågekampen är igång \(Mac-appen\)/.test(logOf(A)) && /Stäng av: knappen Stäng av spelet på TV:n/.test(logOf(A)) && !/Låt det här fönstret/.test(logOf(A)), 'app mode: the log has the app text, not the window text');
  check((fs.statSync(path.join(A, 'Frågekampen', 'fragekampen.log')).mode & 0o777) === 0o600, 'app mode: the log is 0600');
  check((fs.statSync(path.join(A, 'Frågekampen')).mode & 0o777) === 0o700, 'app mode: the data folder is 0700');
  const tvA = tvOn(APORT);
  check((await tvA.get('/tv')).status === 200, 'app mode: the TV page loads');
  // 2. Dubbelklick igen: spelet är igång, så bara TV-vyn öppnas. Ingen ny server.
  r = await launchApp(A, APORT);
  check(r.code === 0 && r.out === '', `app mode: a second launch exits 0 (${r.code})`);
  check(await until(() => /Frågekampen är redan igång\. Öppnar http:\/\/localhost:\d+\/tv\./.test(logOf(A)), 3000), 'app mode: the second launch opens the TV view of the running game');
  await sleep(300);
  check((logOf(A).match(/Frågekampen är igång \(Mac-appen\)/g) || []).length === 1 && (logOf(A).match(/Startade servern/g) || []).length === 1, 'app mode: no second server');
  // 3. En spelare går med, Stäng av spelet nekas från mobilen och LAN-adressen, och fungerar från TV:n.
  tvA.connect();
  await tvA.waitFor((s) => s.role === 'tv' && s.playLink, 'app TV links');
  const phone = new Client('app-phone', 'phone'); phone.port = APORT; phone.host = `${LAN_IP}:${APORT}`;
  r = await phone.post('/api/join', { token: new URL(tvA.st.playLink).pathname.split('/')[2], name: 'Appa' });
  check(r.status === 200 && r.body.ok, `app mode: a player joins: ${r.text}`);
  check((await phone.post('/api/quit', {})).status === 403, 'app mode: phone POST /api/quit refused');
  const lanA = tvOn(APORT); lanA.host = `${LAN_IP}:${APORT}`;
  check((await lanA.post('/api/quit', {})).status === 403, 'app mode: /api/quit with the LAN Host refused');
  check((await tvA.post('/api/quit', {}, { origin: 'http://evil.example' })).status === 403, 'app mode: /api/quit bad Origin refused');
  r = await tvA.post('/api/quit', {});
  check(r.status === 200 && r.body.ok, `app mode: quit: ${r.text}`);
  check(await until(() => !alive(pidA), 4000), 'app mode: the server process ends after quit');
  tvA.close();
  const stA = JSON.parse(fs.readFileSync(path.join(A, 'Frågekampen', 'state.json'), 'utf8'));
  check(stA.game.players.some((x) => x.name === 'Appa') && (fs.statSync(path.join(A, 'Frågekampen', 'state.json')).mode & 0o777) === 0o600, 'app mode: state.json in the data folder keeps the player');
  check(/Spelet stängdes av från TV:n\./.test(logOf(A)), 'app mode: the log says the game was shut down from the TV');
  // Nästa start fortsätter samma spel.
  r = await launchApp(A, APORT);
  check(await until(() => (logOf(A).match(/Mobiler:/g) || []).length === 2), 'app mode: starts again');
  check(/Fortsätter det sparade spelet/.test(logOf(A)), 'app mode: the saved game resumes after quit');
  const pidA2 = Number([...logOf(A).matchAll(/Startade servern \(process (\d+)\)/g)].pop()[1]);
  const tvA2 = tvOn(APORT);
  await sleep(1100);
  await tvA2.post('/api/quit', {});
  check(await until(() => !alive(pidA2), 4000), 'app mode: the resumed server quits too');

  // 4. Av sig själv: ingen TV-sida ansluten i FRAGEKAMPEN_IDLE_TV_MS.
  const B = home('b'), BPORT = PORT - 4;
  r = await launchApp(B, BPORT, { FRAGEKAMPEN_IDLE_TV_MS: '2500', FRAGEKAMPEN_IDLE_ACTIVITY_MS: '600000' });
  check(await until(() => /Mobiler:/.test(logOf(B))), 'idle: the server starts');
  const pidB = childPid(B);
  const tvB = tvOn(BPORT);
  tvB.connect();
  await tvB.waitFor((s) => s.role === 'tv', 'idle TV');
  // Med TV:n ansluten händer inget, längre än gränsen.
  await sleep(3000);
  check(alive(pidB), 'idle: no shutdown while a TV page is connected');
  // En omladdning inom tiden avbryter.
  tvB.close(); await sleep(700); tvB.closed = false; tvB.connect(); await sleep(1200);
  check(alive(pidB), 'idle: reconnecting within the window cancels the shutdown');
  tvB.close();
  check(await until(() => !alive(pidB), 5000), 'idle: shuts down after the TV page has been gone for FRAGEKAMPEN_IDLE_TV_MS');
  check(/Spelet stängdes av eftersom ingen TV-sida har varit öppen på \d+ sekunder\./.test(logOf(B)), `idle: the log says why: ${logOf(B).split('\n').slice(-3).join(' | ')}`);
  check(fs.existsSync(path.join(B, 'Frågekampen', 'state.json')), 'idle: state.json was written');

  // 5. Ingen spelaktivitet alls i FRAGEKAMPEN_IDLE_ACTIVITY_MS: av, även med TV:n ansluten, och TV:n får veta varför.
  const C = home('c'), CPORT = PORT - 5;
  r = await launchApp(C, CPORT, { FRAGEKAMPEN_IDLE_TV_MS: '600000', FRAGEKAMPEN_IDLE_ACTIVITY_MS: '3000' });
  check(await until(() => /Mobiler:/.test(logOf(C))), 'no activity: the server starts');
  const pidC = childPid(C);
  const tvC = tvOn(CPORT);
  tvC.connect();
  await tvC.waitFor((s) => s.role === 'tv', 'no-activity TV');
  // En spelhändelse skjuter upp det.
  await sleep(2000);
  check((await tvC.act('pick', { b: 0 })).ok !== undefined, 'no activity: a TV action');
  await sleep(1500);
  check(alive(pidC), 'no activity: an action resets the timer');
  const st = await tvC.waitFor((s) => s.shutdown === 'no-activity', 'the TV is told the game was shut down for no activity', 5000).catch((e) => { check(false, e.message); return null; });
  check(st && st.shutdown === 'no-activity', 'no activity: the TV gets shutdown = no-activity');
  check(await until(() => !alive(pidC), 3000), 'no activity: the server exits');
  tvC.close();
  check(/Spelet stängdes av eftersom ingen har spelat på 3 sekunder\./.test(logOf(C)), 'no activity: the log says why');

  // 6. Porten är upptagen av ett annat program, och loggen är för stor: en ruta (här bara loggen), inget startas.
  const D = home('d'), DPORT = PORT - 3;
  fs.mkdirSync(path.join(D, 'Frågekampen'), { mode: 0o700 });
  const old = 'gammal rad\n'.repeat(110000);
  fs.writeFileSync(path.join(D, 'Frågekampen', 'fragekampen.log'), old, { mode: 0o600 });
  const other = http.createServer((q, s2) => s2.end('hej'));
  await new Promise((ok) => other.listen(DPORT, '127.0.0.1', ok));
  r = await launchApp(D, DPORT);
  check(r.code === 0, `busy port: the launcher exits 0 (${r.code})`);
  check(await until(() => /Port \d+ används redan av ett annat program/.test(logOf(D)) && /is already used by another program/.test(logOf(D))), `busy port: the log has the message: ${logOf(D).slice(0, 400)}`);
  const pidD = childPid(D);
  check(await until(() => !alive(pidD), 4000), 'busy port: the server gives up');
  check(fs.readFileSync(path.join(D, 'Frågekampen', 'fragekampen.log.1'), 'utf8') === old && logOf(D).length < 20000, 'busy port: the big log was moved to fragekampen.log.1');
  check((fs.statSync(path.join(D, 'Frågekampen', 'fragekampen.log.1')).mode & 0o777) === 0o600, 'the old log stays 0600');
  await new Promise((ok) => other.close(ok));

  // 7. En trasig fil i datamappen: felet på båda språken i loggen, och servern slutar.
  const E = home('e'), EPORT = PORT - 6;
  fs.mkdirSync(path.join(E, 'Frågekampen'), { mode: 0o700 });
  fs.writeFileSync(path.join(E, 'Frågekampen', 'saved-boards.json'), '{ trasig');
  r = await launchApp(E, EPORT);
  check(await until(() => /Rätta eller flytta filen/.test(logOf(E)) && /A file could not be read/.test(logOf(E))), `broken file: the log has the message: ${logOf(E).slice(0, 300)}`);
  const pidE = childPid(E);
  check(await until(() => !alive(pidE), 3000), 'broken file: the server stops');
}

// Mac-appen flyttar sig själv till Appar (macapp.js, moveApp), med riktiga ditto, xattr och codesign. Bara på Mac.
// Appaketet: det byggda (E2E_BIN i ett .app), annars ett eget med den här Node-filen i (ad hoc-signerat), som kör server.js.
// Inget startas via Launch Services: FRAGEKAMPEN_TEST_OPEN_LOG skriver bara upp open, och rutorna svaras med
// FRAGEKAMPEN_TEST_DIALOG_ANSWER (inget osascript). Appar och papperskorgen är testmappar. Inget appaket som körs har
// karantänmärkning eller trasig signatur (det ger riktiga rutor från macOS).
async function moveToApplications() {
  if (process.platform !== 'darwin') { console.log('move to Applications: skipped (needs macOS: ditto, xattr and codesign)'); return; }
  const { execFileSync } = require('node:child_process');
  const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const shOk = (cmd, args) => { try { sh(cmd, args); return true; } catch { return false; } };
  const ID = 'io.github.danielhallbro.fragekampen';
  const root = fs.realpathSync(fs.mkdtempSync(path.join(SCRATCH, 'flytt-')));
  // Mallen, som varje del kopierar.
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
    // Homebrews Node hittar libnode via @rpath (bredvid, i ../lib). Nodes egen Node från nodejs.org behöver inget.
    const libDir = path.join(path.dirname(fs.realpathSync(process.execPath)), '..', 'lib');
    const libs = fs.existsSync(libDir) ? fs.readdirSync(libDir).filter((f) => /^libnode.*\.dylib$/.test(f)) : [];
    if (libs.length) fs.mkdirSync(path.join(template, 'Contents', 'lib'));
    // Homebrews filer är skrivskyddade (0444); en riktig app har skrivbara filer, och xattr behöver kunna skriva.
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
  // Ett nytt hem med appen i hem/<where> (som en riktig hemmapp: Downloads, Desktop eller Documents).
  const place = (where) => {
    const h = path.join(root, `hem-${++n}`);
    const src = path.join(h, where, 'Spel för jul ö', 'Fragekampen.app');
    fs.mkdirSync(path.dirname(src), { recursive: true });
    sh('/usr/bin/ditto', [template, src]);
    // Ingen karantänmärkning här: ett märkt appaket som körs får Gatekeeper att visa en riktig ruta på skärmen och stoppa
    // programmet. Att märkningen tas bort från kopian (och bara där) testas i test/macapp.test.js.
    const env = { ...clean, HOME: h, FRAGEKAMPEN_HOME: path.join(h, 'Frågekampen'), FRAGEKAMPEN_APP: '1', NO_OPEN: '1', PORT: String(MPORT), COUNTDOWN: '1',
      FRAGEKAMPEN_APPS_DIR: path.join(h, 'Appar test'), FRAGEKAMPEN_TRASH_DIR: path.join(h, 'Papperskorg'), FRAGEKAMPEN_TEST_OPEN_LOG: path.join(h, 'open.log') };
    fs.mkdirSync(env.FRAGEKAMPEN_TRASH_DIR);
    return { h, src, env, apps: env.FRAGEKAMPEN_APPS_DIR, copy: path.join(env.FRAGEKAMPEN_APPS_DIR, 'Fragekampen.app'), trash: env.FRAGEKAMPEN_TRASH_DIR };
  };
  const quarantined = (p) => { try { return /com\.apple\.quarantine/.test(sh('/usr/bin/xattr', ['-r', p])); } catch { return null; } };
  // Skydd: ett appaket körs bara om det är helt signerat och saknar karantänmärkning, så att macOS aldrig visar en ruta.
  const safeToRun = (app) => quarantined(app) === false && shOk('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  const run = (app, env, answer) => new Promise((resolve) => {
    if (!safeToRun(app)) { check(false, `move: refusing to run ${app} (quarantined or not validly signed)`); resolve({ code: 'not run', out: '' }); return; }
    const p = spawn(path.join(app, 'Contents', 'MacOS', 'Fragekampen'), args, { cwd: PROJECT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, ...(answer ? { FRAGEKAMPEN_TEST_DIALOG_ANSWER: answer } : {}) } });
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
  // Servern startade härifrån: vänta på den och stäng av den med knappen på TV:n.
  const serverUpThenQuit = async (h, what) => {
    check(await until(() => /Mobiler:/.test(logOf(h)), 15000), `${what}: the server starts from where the app is: ${logOf(h).slice(-400)}`);
    const pid = Number([...logOf(h).matchAll(/Startade servern \(process (\d+)\)/g)].pop()?.[1]);
    const tv = new Client(`move-tv-${n}`, 'tv'); tv.port = MPORT; tv.host = `localhost:${MPORT}`;
    await sleep(1100);
    await tv.post('/api/quit', {}).catch(() => {});
    check(await until(() => !alive(pid), 5000), `${what}: the server quits`);
  };

  // Med brandväggen på skulle en server från testappen (ett nytt program) få macOS att fråga om inkommande anslutningar.
  // Då hoppas delarna som startar en server över.
  let fwOn = false;
  try { fwOn = /enabled|State = [12]/.test(sh('/usr/libexec/ApplicationFirewall/socketfilterfw', ['--getglobalstate'])); } catch { fwOn = true; }
  const serverParts = !fwOn;
  // Porten hålls då upptagen av testet självt (på båda adresserna), så att en server från testappen aldrig kommer
  // igång om flytten oväntat misslyckas och startaren startar härifrån i stället.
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

  // 1. Från Hämtade filer, svaret Flytta: kopian i Appar är signerad och utan karantän, originalet i papperskorgen,
  //    open skrivs upp och startaren slutar utan att starta någon server.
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
  // Kopian i Appar: ingen ruta, spelet startar.
  if (serverParts) {
    const before = log.length;
    r = await run(s.copy, s.env, 'quit');
    await serverUpThenQuit(s.h, 'move: the copy');
    check(!/Erbjuder att flytta/.test(logOf(s.h).slice(before)), 'move: the copy in Applications shows no move dialog');
  }

  // 2. En äldre Frågekampen i Appar byts ut (från Skrivbordet).
  const first = s;
  s = place('Desktop');
  sh('/usr/bin/ditto', [first.copy, s.copy]);
  fs.writeFileSync(path.join(s.copy, 'Contents', 'gammal.txt'), 'gammal');
  r = await run(s.src, s.env, 'move');
  check(r.code === 0 && !fs.existsSync(path.join(s.copy, 'Contents', 'gammal.txt')) && shOk('/usr/bin/codesign', ['--verify', '--deep', '--strict', s.copy]), `replace: the old app was replaced: ${logOf(s.h).slice(-400)}`);
  check(/Bytte ut den gamla Frågekampen/.test(logOf(s.h)) && leftovers(s.apps).length === 0 && !fs.existsSync(s.src), 'replace: logged, nothing left over, original in the Trash');
  check(await noServer() && !/Startade servern/.test(logOf(s.h)), 'replace: no server');

  // 3. En annan app med samma namn i Appar rörs inte, och spelet startar härifrån (från Dokument).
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

  // En kopia som inte blir hel (fel signatur) testas bara i test/macapp.test.js: här skulle det betyda att köra ett
  // appaket med trasig signatur, och det ska testerna aldrig göra.

  // 4. Avsluta: inget flyttas och ingen server. Fortsätt ändå: startar härifrån.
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
  check((await hostC.act('finish')).ok, 'finish');
  await hostC.waitFor((s) => s.phase === 'final-bet', 'final');
  check((await hostC.act('fq', { force: true })).ok, 'fq');
  await hostC.waitFor((s) => s.phase === 'final-answer', 'fa');
  check((await hostC.act('fstop')).ok, 'fstop');
  await hostC.waitFor((s) => s.phase === 'final-judge', 'fj');
  check((await hostC.act('freveal')).ok, 'freveal');
  await tv.waitFor((s) => s.phase === 'final-reveal', 'fr');
  for (let i = 0; i < 8 && tv.st.phase === 'final-reveal'; i++) { const sq = tv.st.seq; check((await tv.act('fnext')).ok, 'fnext'); await tv.waitFor((s) => s.seq > sq, 'fnext'); }
  if (tv.st.phase === 'tiebreak') check((await tv.act('tieshare')).ok, 'shared win');
  await tv.waitFor((s) => s.phase === 'end', 'end');
  check((await tv.act('newgame')).ok, 'newgame');
  await Promise.all([tv, hostC].map((c) => c.waitFor((s) => s.phase === 'lobby', 'lobby')));
}

// ---------- phase (b): the category picker and the editor for own questions ----------
async function ownQuestions(tv, hostC, P, pid) {
  const lanTv = new Client('lan-tv', 'tv'); lanTv.host = LAN; // 127.0.0.1 but the LAN Host header
  // Pages and API are for the computer only.
  for (const u of ['/tv/kategorier', '/tv/egna', '/api/egna', '/api/kategorier']) {
    check((await hostC.get(u)).status === 403, `phone GET ${u} refused`);
    check((await P[0].get(u)).status === 403, `player GET ${u} refused`);
    check((await lanTv.get(u)).status === 403, `GET ${u} with the LAN Host refused`);
  }
  for (const u of ['/tv/kategorier', '/tv/egna']) {
    const r = await tv.get(u);
    check(r.status === 200 && /<script src="\/(kategorier|egna)\.js"><\/script>/.test(r.text) && !/<script>|style=/.test(r.text), `TV GET ${u}: page without inline code`);
    check(/script-src 'self'/.test(r.headers['content-security-policy']), `${u} has the strict CSP`);
  }
  check((await tv.get('/api/egna', undefined, { 'Sec-Fetch-Site': 'cross-site' })).status === 403, 'cross-site GET /api/egna refused');
  const good = (level, extra = {}) => ({ cats: ['godis'], level, tag: 'alla', q: `Egen godisfråga nummer ${level}?`, a: `EgetGodissvar${level}`, ...extra });
  check((await hostC.post('/api/egna', good(1))).status === 403, 'phone POST /api/egna refused');
  check((await hostC.post('/api/egna/delete', { id: 'egen-x' })).status === 403, 'phone POST /api/egna/delete refused');
  check((await lanTv.post('/api/egna', good(1))).status === 403, 'POST /api/egna with the LAN Host refused');
  check((await tv.post('/api/egna', good(1), { origin: 'http://evil.example' })).status === 403, 'POST /api/egna bad Origin refused');
  check((await tv.post('/api/egna', good(1), { origin: null })).status === 403, 'POST /api/egna missing Origin refused');
  check((await tv.post('/api/egna', good(1), { ctype: 'text/plain' })).status === 415, 'POST /api/egna wrong content-type refused');
  // The server stops reading at 16 KB: an error, or the connection is cut before the body is read.
  const big = await tv.post('/api/egna', { ...good(1), fact: 'x'.repeat(17000) }).catch(() => ({ status: 'cut' }));
  check([400, 'cut'].includes(big.status), `POST /api/egna over 16 KB refused (${big.status})`);
  check(!fs.existsSync(EGNA), 'nothing written by refused requests');
  await sleep(1100);
  // Bad input: 400 with the error in both languages.
  let r = await tv.post('/api/egna', { ...good(1), a: '' });
  check(r.status === 400 && /svaret/.test(r.body.error) && /answer/.test(r.body.error_en), `missing answer refused: ${r.text}`);
  r = await tv.post('/api/egna', { ...good(1), cats: ['finns-inte'] });
  check(r.status === 400 && r.body.error_en, 'unknown category refused');
  r = await tv.post('/api/egna', [good(1)]);
  check(r.status === 400, 'array body refused');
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
  check((fs.statSync(EGNA).mode & 0o777) === 0o600, 'egna.json is 0600');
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
  check(r.status === 400, 'a bank/*.js question cannot be edited');
  // The same answer as a bank question: saved, with a warning.
  await sleep(150);
  const twin = BANK.questions.find((q) => q.kind === 'clue');
  r = await tv.post('/api/egna', { cats: ['musik'], level: 2, tag: 'ung', q: 'Dubblettfråga?', a: twin.a.toUpperCase() });
  check(r.status === 200 && r.body.same.includes(twin.id), `duplicate answer warning: ${r.text}`);
  const dup = r.body.question;
  // GET /api/egna: own questions and the read-only bank.
  r = await tv.get('/api/egna');
  check(r.status === 200 && r.body.own.length === 6 && r.body.bank.length === BANK.questions.length && r.body.max === 2000 && r.body.cats.godis, 'GET /api/egna');
  // Delete.
  await sleep(150);
  r = await tv.post('/api/egna/delete', { id: dup.id });
  check(r.status === 200 && r.body.ok, 'delete own');
  r = await tv.post('/api/egna/delete', { id: dup.id });
  check(r.status === 400 && r.body.error_en, 'delete twice refused');
  check(JSON.parse(fs.readFileSync(EGNA, 'utf8')).questions.length === 5, 'file has five after delete');
  // Rate limit on the editor API.
  await sleep(1100);
  const many = await Promise.all(Array.from({ length: 14 }, () => tv.post('/api/egna/delete', { id: 'egen-0' })));
  check(many.filter((x) => x.status === 429).length >= 3, `editor API is rate limited (${many.map((x) => x.status).join(',')})`);
  await sleep(1100);

  // The picker sees the own questions at once, without a restart. Counts only, no question text.
  await toLobby(tv, hostC);
  r = await tv.get('/api/kategorier');
  const picker = r;
  check(r.status === 200 && r.body.phase === 'lobby' && r.body.own === 5 && Number.isInteger(r.body.seq), 'GET /api/kategorier');
  const godis = r.body.cats.find((c) => c.id === 'godis');
  check(godis && godis.n['|1'].join() === '1,1,1,1,1' && godis.n['alla|1'].join() === '1,1,1,1,1' && godis.n['ung|1'].join() === '1,1,1,1,1', `own counts for godis: ${JSON.stringify(godis && godis.n)}`);
  check(r.body.cats.find((c) => c.id === 'musik').n['|1'].join() === '0,0,0,0,0', 'musik has no own questions');
  check(!made.some((q) => r.text.includes(q.a) || r.text.includes(q.q)) && !/"(q|a)":/.test(r.text), 'picker data has no question text');
  // Unfillable with "only my own": a clear message, no board.
  const nBoards = tv.st.boards.length;
  r = await tv.act('build', { cats: ['godis', 'musik'], own: true });
  check(r.ok && r.notice && /Musik \(saknar 100, 200, 300, 400, 500\)/.test(r.notice.error) && /Music \(missing/.test(r.notice.error_en), `unfillable category message: ${JSON.stringify(r)}`);
  await tv.waitFor((s) => s.notice, 'notice on the TV');
  check(tv.st.boards.length === nBoards, 'no board made');
  check((await hostC.act('build', { cats: ['godis'] })).ok === true, 'host may build too');
  check((await P[0].act('build', { cats: ['godis'] })).ok === false, 'player cannot build');
  // Own questions in godis plus two bank categories: the board is selected in the lobby.
  // Two bank categories that have questions at every level right now (the last two rounds are excluded).
  const full = picker.body.cats.filter((c) => c.id !== 'godis' && c.n['|0'].every((x) => x > 0)).slice(0, 2).map((c) => c.id);
  check(full.length === 2, `two full categories: ${full}`);
  r = await tv.act('build', { cats: ['godis', ...full], own: false });
  check(r.ok && !r.notice, `build: ${JSON.stringify(r)}`);
  r = await tv.act('build', { cats: ['godis'], own: true });
  check(r.ok && !r.notice, `build own: ${JSON.stringify(r)}`);
  await tv.waitFor((s) => s.boards.at(-1).name === 'Vald omgång' && s.pick === s.boards.length - 1, 'custom board selected');
  check(!('notice' in tv.st), 'notice cleared');
  check((await tv.act('start')).ok, 'start custom board');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === 'Vald omgång', 'custom board')));
  check(tv.st.cats.join() === BANK.cats.godis.sv, `custom board categories ${tv.st.cats}`);
  const H = readHistory();
  check(made.every((q) => H.used[q.id] === H.round), 'own questions stamped in the history');
  // Play an own clue: Bertil right.
  check((await hostC.act('select', { c: 0, r: 0 })).ok, 'select own clue');
  await hostC.waitFor((s) => s.phase === 'clue' && s.clue.q === made[0].q && s.clue.a === made[0].a && s.clue.accept.join() === made[0].accept.join(), 'host sees own q, a and accept');
  await tv.waitFor((s) => s.phase === 'clue' && s.clue.q === made[0].q && !('a' in s.clue), 'tv sees own q, not a');
  check((await hostC.act('open')).ok, 'open own clue');
  const oa = await lightUp(P[1]);
  check((await buzzRt(P[1], oa, 180)).ok, 'Bertil buzzes own clue');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Bertil, 'own buzzed');
  check((await hostC.act('judge', { ok: true })).ok, 'own clue right');
  await tv.waitFor((s) => s.phase === 'reveal' && s.clue.a === made[0].a, 'tv reveals own answer');
  check(readHistory().stats[made[0].id].correct === 1, 'own clue counted in statistics');
  check((await hostC.act('next')).ok, 'next after own clue');
  await hostC.waitFor((s) => s.phase === 'board', 'board after own clue');
  // Delete an own question that the running board uses: no crash, the square gets another 500 question in Godis.
  await sleep(150);
  r = await tv.post('/api/egna/delete', { id: made[4].id });
  check(r.status === 200, 'delete own question used on the board');
  OWN_SEEN.set(made[4].id, made[4]);
  await sleep(200);
  check(tv.st.phase === 'board' && tv.st.cats.length === 1 && tv.st.used.join() === '0,0', 'board still running after the delete');
  const live = JSON.parse(fs.readFileSync(STATE, 'utf8')).game.rnd.categories[0].clues;
  check(live[4] !== made[4].id && BANK.questions.some((q) => q.id === live[4] && q.level === 5 && q.cats.includes('godis')), `square replaced with a bank 500 in godis: ${live[4]}`);
  // Restart: the board resumes (own questions are not in the board hash).
  console.log('restarting server on a custom board');
  await stopServer(); await sleep(300); await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.role !== 'guest' && s.round === 'Vald omgång', 'resume custom', 6000)));
  check(tv.st.used.join() === '0,0' && tv.st.players.find((x) => x.id === pid.Bertil).score > 0, 'custom board resumed with scores');
  r = await tv.get('/api/egna');
  check(r.body.own.length === 4 && !r.body.own.some((q) => q.id === made[4].id), 'own questions loaded from the file after restart');
  check((await hostC.act('select', { c: 0, r: 4 })).ok, 'select the replaced square');
  await hostC.waitFor((s) => s.phase === 'clue' && s.clue.q === BANK.questions.find((q) => q.id === live[4]).q, 'replaced square shows the bank question');
  check((await hostC.act('reveal')).ok, 'reveal replaced');
  await hostC.waitFor((s) => s.phase === 'reveal', 'reveal replaced');
  check((await hostC.act('next')).ok, 'next replaced');
  await hostC.waitFor((s) => s.phase === 'board', 'board again');
}

// ---------- own categories: create, fill, build, play, rename, delete refused while in use ----------
async function ownCategories(tv, hostC, P, pid) {
  const lanTv = new Client('lan-tv', 'tv'); lanTv.host = LAN;
  const cat = { sv: 'Familjen Testsson', en: 'The Test family' };
  await sleep(1100);
  // Same protections as the rest of the editor API.
  for (const u of ['/api/egna/kategori', '/api/egna/kategori/delete']) {
    check((await hostC.post(u, cat)).status === 403, `phone POST ${u} refused`);
    check((await P[0].post(u, cat)).status === 403, `player POST ${u} refused`);
    check((await lanTv.post(u, cat)).status === 403, `POST ${u} with the LAN Host refused`);
    check((await tv.post(u, cat, { origin: 'http://evil.example' })).status === 403, `POST ${u} bad Origin refused`);
    check((await tv.post(u, cat, { ctype: 'text/plain' })).status === 415, `POST ${u} wrong content-type refused`);
  }
  check(JSON.parse(fs.readFileSync(EGNA, 'utf8')).categories.length === 0, 'no category written by refused requests');
  await sleep(1100);
  // Bad names: 400 in both languages.
  let r = await tv.post('/api/egna/kategori', { sv: BANK.cats.godis.sv.toUpperCase() });
  check(r.status === 400 && /redan en kategori/.test(r.body.error) && /already a category/.test(r.body.error_en), `name of a bank category refused: ${r.text}`);
  r = await tv.post('/api/egna/kategori', { sv: '  ' });
  check(r.status === 400 && r.body.error_en, 'empty name refused');
  r = await tv.post('/api/egna/kategori', { sv: 'x'.repeat(41) });
  check(r.status === 400 && /40/.test(r.body.error), 'long name refused');
  r = await tv.post('/api/egna/kategori', { ...cat, color: 'red' });
  check(r.status === 400, 'unknown field refused');
  // Create.
  await sleep(150);
  r = await tv.post('/api/egna/kategori', cat);
  check(r.status === 200 && r.body.ok && /^egen-kat-[0-9a-f]{10}$/.test(r.body.category.id) && r.body.category.sv === cat.sv && r.body.category.en === cat.en, `create own category: ${r.text}`);
  const id = r.body.category.id;
  let file = JSON.parse(fs.readFileSync(EGNA, 'utf8'));
  check(file.v === 2 && file.categories.length === 1 && file.categories[0].id === id && (fs.statSync(EGNA).mode & 0o777) === 0o600, 'category saved in egna.json (v2, 0600)');
  await sleep(150);
  r = await tv.post('/api/egna/kategori', { sv: 'familjen TESTSSON' });
  check(r.status === 400 && /redan/.test(r.body.error), 'duplicate own name refused');
  // Five own questions in it, levels 1 to 5.
  const made = [];
  for (let level = 1; level <= 5; level++) {
    await sleep(150);
    r = await tv.post('/api/egna', { cats: [id], level, tag: 'alla', q: `Familjefråga nivå ${level}?`, a: `Familjesvaret${level}` });
    check(r.status === 200 && r.body.question.cats.join() === id, `own question ${level} in the own category: ${r.text}`);
    made.push(r.body.question); OWN_SEEN.set(r.body.question.id, r.body.question);
  }
  r = await tv.get('/api/egna');
  check(r.body.ownCats.length === 1 && r.body.cats[id].own === true && r.body.cats[id].sv === cat.sv && r.body.maxCats === 200, 'GET /api/egna has the own category');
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
  check((await tv.act('start')).ok, 'start own-category board');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === 'Vald omgång', 'own-category board')));
  check(tv.st.cats.join() === cat.sv && tv.st.cats_en.join() === cat.en, `own category heading on the TV: ${tv.st.cats} / ${tv.st.cats_en}`);
  check((await hostC.act('select', { c: 0, r: 1 })).ok, 'select own-category clue');
  await hostC.waitFor((s) => s.phase === 'clue' && s.clue.q === made[1].q && s.clue.a === made[1].a && s.clue.cat === cat.sv, 'host sees the own-category question');
  await tv.waitFor((s) => s.phase === 'clue' && s.clue.q === made[1].q && !('a' in s.clue), 'tv sees q, not a');
  check((await hostC.act('open')).ok, 'open own-category clue');
  const oa = await lightUp(P[2]);
  check((await buzzRt(P[2], oa, 190)).ok, 'Cecilia buzzes');
  await hostC.waitFor((s) => s.phase === 'buzzed' && s.clue.buzz === pid.Cecilia, 'own-category buzzed');
  check((await hostC.act('judge', { ok: true })).ok, 'own-category clue right');
  await tv.waitFor((s) => s.phase === 'reveal' && s.clue.a === made[1].a, 'tv reveals the answer');
  check((await hostC.act('next')).ok, 'next after own-category clue');
  await hostC.waitFor((s) => s.phase === 'board', 'board after own-category clue');
  // Rename while the board runs: the heading follows at once.
  await sleep(150);
  r = await tv.post('/api/egna/kategori', { id, sv: 'Familjen Omdöpt' });
  check(r.status === 200 && r.body.category.sv === 'Familjen Omdöpt' && !('en' in r.body.category), `rename: ${r.text}`);
  await tv.waitFor((s) => s.cats.join() === 'Familjen Omdöpt' && s.cats_en.join() === 'Familjen Omdöpt', 'renamed heading on the TV');
  // Delete is refused while questions use it.
  await sleep(150);
  r = await tv.post('/api/egna/kategori/delete', { id });
  check(r.status === 400 && /används av 5 frågor/.test(r.body.error) && /used by 5 questions/.test(r.body.error_en), `delete refused while in use: ${r.text}`);
  check(JSON.parse(fs.readFileSync(EGNA, 'utf8')).categories.length === 1, 'category still in the file');
  // Delete its questions (the running board gets bank questions instead), then the category: the board keeps running.
  for (const q of made) { await sleep(150); check((await tv.post('/api/egna/delete', { id: q.id })).status === 200, `delete own question ${q.level}`); }
  await sleep(150);
  r = await tv.post('/api/egna/kategori/delete', { id });
  check(r.status === 200 && r.body.ok, `delete the unused category: ${r.text}`);
  file = JSON.parse(fs.readFileSync(EGNA, 'utf8'));
  check(file.categories.length === 0 && !file.questions.some((q) => q.cats.includes(id)), 'category gone from the file');
  await sleep(200);
  check(tv.st.phase === 'board' && tv.st.cats.join() === 'Familjen Omdöpt' && tv.st.used.join() === '0,1', `board still running after the category was deleted: ${tv.st.phase} ${tv.st.cats}`);
  // Restart with a saved board that names the deleted category: no crash, it resumes.
  console.log('restarting server after deleting an own category');
  await stopServer(); await sleep(300); await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.role !== 'guest' && s.round === 'Vald omgång', 'resume after category delete', 6000)));
  r = await tv.get('/api/egna');
  check(r.body.ownCats.length === 0 && !r.body.cats[id], 'no own category after restart');
  check((await hostC.act('select', { c: 0, r: 4 })).ok, 'select a repaired square');
  await hostC.waitFor((s) => s.phase === 'clue' && BANK.questions.some((q) => q.q === s.clue.q && q.level === 5), 'repaired square shows a bank 500 question');
  check((await hostC.act('reveal')).ok, 'reveal repaired');
  await hostC.waitFor((s) => s.phase === 'reveal', 'reveal repaired');
  check((await hostC.act('next')).ok, 'next repaired');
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
    check((await hostC.get(u)).status === 403, `phone GET ${u} refused`);
    check((await P[0].get(u)).status === 403, `player GET ${u} refused`);
    check((await lanTv.get(u)).status === 403, `GET ${u} with the LAN Host refused`);
    check((await tv.get(u, undefined, { 'Sec-Fetch-Site': 'cross-site' })).status === 403, `cross-site GET ${u} refused`);
  }
  for (const u of ['/api/sparade', '/api/sparade/rename', '/api/sparade/delete', '/api/sparade/start']) {
    const body = { name: 'Inbrott', id: 'sparad-0000000000' };
    check((await hostC.post(u, body)).status === 403, `phone POST ${u} refused`);
    check((await P[0].post(u, body)).status === 403, `player POST ${u} refused`);
    check((await lanTv.post(u, body)).status === 403, `POST ${u} with the LAN Host refused`);
    check((await tv.post(u, body, { origin: 'http://evil.example' })).status === 403, `POST ${u} bad Origin refused`);
    check((await tv.post(u, body, { origin: null })).status === 403, `POST ${u} missing Origin refused`);
    check((await tv.post(u, body, { ctype: 'text/plain' })).status === 415, `POST ${u} wrong content-type refused`);
  }
  check(!fs.existsSync(SAVED), 'nothing written by refused requests');
  await sleep(1100);
  const big = await tv.post('/api/sparade', { name: 'x'.repeat(5000) }).catch(() => ({ status: 'cut' }));
  check([400, 'cut'].includes(big.status), `POST /api/sparade over 4 KB refused (${big.status})`);
  let r = await tv.post('/api/sparade', { name: '   ' });
  check(r.status === 400 && /Skriv ett namn/.test(r.body.error) && r.body.error_en, 'empty name refused');
  r = await tv.post('/api/sparade', { name: 'x'.repeat(41) });
  check(r.status === 400 && /40/.test(r.body.error), 'long name refused');
  // Save the custom round in the lobby.
  const NAME = 'Julafton e2e';
  r = await tv.post('/api/sparade', { name: `  ${NAME}  ` });
  check(r.status === 200 && r.body.ok && /^sparad-[0-9a-f]{10}$/.test(r.body.saved.id) && r.body.saved.name === `${NAME}`, `save: ${r.text}`);
  const id = r.body.saved.id;
  check((fs.statSync(SAVED).mode & 0o777) === 0o600, 'saved-boards.json is 0600');
  let file = readSaved();
  const rnd = JSON.parse(fs.readFileSync(STATE, 'utf8')).game.rnd;
  check(file.v === 1 && file.saved.length === 1 && file.saved[0].id === id && JSON.stringify(file.saved[0].board.categories.map((c) => c.clues)) === JSON.stringify(rnd.categories.map((c) => c.clues))
    && file.saved[0].board.final === rnd.final && Object.keys(file.saved[0].board).join() === 'categories,final,tiebreak', 'the file holds the round in id form');
  await tv.waitFor((s) => s.boards.at(-1).name === NAME && s.boards.at(-1).saved === true, 'the lobby shows the saved name');
  await sleep(150);
  r = await tv.post('/api/sparade', { name: NAME.toUpperCase() });
  check(r.status === 400 && /redan en sparad omgång/.test(r.body.error) && /already a saved round/.test(r.body.error_en), 'duplicate name refused');
  // The list: names and category headings only, no question text.
  r = await tv.get('/api/sparade');
  check(r.status === 200 && r.body.max === 200 && r.body.saved.length === 1 && Object.keys(r.body.saved[0]).join() === 'id,name,at,cats', `GET /api/sparade: ${r.text}`);
  check(!BANK.questions.some((q) => r.text.includes(q.q)), 'the list holds no question text');
  // Roll a new random round, rename the saved one, then choose it again.
  check((await tv.act('random')).ok, 'roll another random round');
  await tv.waitFor((s) => s.boards.at(-1).name === RANDOM.name && !s.boards.at(-1).saved, 'new random round, not saved');
  await sleep(150);
  r = await tv.post('/api/sparade/rename', { id, name: 'Nyårsafton e2e' });
  check(r.status === 200 && r.body.saved.name === 'Nyårsafton e2e' && readSaved().saved[0].name === 'Nyårsafton e2e', `rename: ${r.text}`);
  check(tv.st.boards.at(-1).name === RANDOM.name, 'renaming another saved round leaves the random round alone');
  await sleep(150);
  r = await tv.post('/api/sparade/start', { id: 'sparad-0000000000' });
  check(r.status === 400 && /finns inte längre/.test(r.body.error), 'unknown id refused');
  r = await tv.post('/api/sparade/start', { id });
  check(r.status === 200 && r.body.ok && r.body.repaired === false, `choose the saved round: ${r.text}`);
  await tv.waitFor((s) => s.boards.at(-1).name === 'Nyårsafton e2e' && s.pick === s.boards.length - 1, 'saved round chosen in the lobby');
  const saved = readSaved().saved[0].board;
  check(tv.st.cats.join('|') === saved.categories.map((c) => BANK.cats[c.cat] ? BANK.cats[c.cat].sv : c.name).join('|'), `saved categories on the TV: ${tv.st.cats}`);
  // Play it: the history is stamped like any round, and a clue is the saved question.
  const H0 = readHistory();
  check((await tv.act('start')).ok, 'start the saved round');
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'board' && s.round === 'Nyårsafton e2e', 'saved round board')));
  const H = readHistory();
  const allIds = [...saved.categories.flatMap((c) => c.clues), saved.final, ...saved.tiebreak];
  check(H.round === H0.round + 1 && allIds.every((x) => H.used[x] === H.round), 'the saved round stamps the history');
  check((await hostC.act('select', { c: 0, r: 0 })).ok, 'select a saved square');
  await hostC.waitFor((s) => s.phase === 'clue' && s.clue.q === BANK.questions.find((q) => q.id === saved.categories[0].clues[0]).q, 'the saved question');
  r = await tv.post('/api/sparade/start', { id });
  check(r.status === 400 && /inte i lobbyn/.test(r.body.error), 'choosing a saved round mid-game refused');
  check((await hostC.act('reveal')).ok, 'reveal saved square');
  await hostC.waitFor((s) => s.phase === 'reveal', 'reveal saved');
  // Restart: the saved round resumes.
  console.log('restarting server on a saved round');
  await stopServer(); await sleep(300); await startServer();
  await Promise.all([tv, hostC, ...P].map((c) => c.waitFor((s) => s.phase === 'reveal' && s.role !== 'guest' && s.round === 'Nyårsafton e2e', 'resume saved round', 6000)));
  r = await tv.get('/api/sparade');
  check(r.body.saved.length === 1 && r.body.saved[0].name === 'Nyårsafton e2e', 'saved rounds loaded from the file after restart');
  check((await hostC.act('next')).ok, 'next after restart');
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
  // Lagningen kan välja en egen fråga i kategorin (slumpen avgör), så egna frågor räknas också.
  const ownNow = fs.existsSync(EGNA) ? JSON.parse(fs.readFileSync(EGNA, 'utf8')).questions : [];
  check(live !== 'finns-inte-alls' && [...BANK.questions, ...ownNow].some((q) => q.id === live && q.kind === 'clue'), `repaired square: ${live}`);
  // Delete both: the lobby keeps the round, without the saved mark.
  await sleep(150);
  check((await tv.post('/api/sparade/delete', { id: broken.id })).status === 200, 'delete the repaired one');
  await tv.waitFor((s) => !s.boards.at(-1).saved && s.boards.at(-1).name === 'Trasig', 'mark gone, name kept');
  await sleep(150);
  check((await tv.post('/api/sparade/delete', { id })).status === 200, 'delete the other');
  r = await tv.post('/api/sparade/delete', { id });
  check(r.status === 400 && /finns inte längre/.test(r.body.error), 'delete twice refused');
  check(readSaved().saved.length === 0, 'the file is empty');
  await sleep(1100);
  const many = await Promise.all(Array.from({ length: 14 }, () => tv.post('/api/sparade/delete', { id })));
  check(many.some((x) => x.status === 429), 'rate limit on /api/sparade');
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
  check((await hostC.get(exportUrl)).status === 403, 'phone GET export refused');
  check((await P[0].get(exportUrl)).status === 403, 'player GET export refused');
  check((await lanTv.get(exportUrl)).status === 403, 'GET export with the LAN Host refused');
  check((await tv.get(exportUrl, undefined, { 'Sec-Fetch-Site': 'cross-site' })).status === 403, 'cross-site GET export refused');
  r = await tv.get('/api/sparade/export?id=sparad-0000000000');
  check(r.status === 404 && /finns inte längre/.test(r.body.error), 'export of an unknown id refused');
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
  Object.assign(shared, { name: 'Kusinkväll e2e' });
  shared.board.categories[0].clues[0] = 'egen-remote1';
  shared.board.categories[0].clues[1] = 'saknas-i-banken';
  // Exportens egna frågor följer med (en slumpad omgång kan innehålla sådana), och de finns redan här, så de återanvänds.
  const fileOwn = file.own.questions.filter((q) => JSON.stringify(shared.board).includes(`"${q.id}"`));
  shared.own = { questions: [...fileOwn, { id: 'egen-remote1', kind: 'clue', cats: ['egen-kat-abc'], tags: ['alla', 'egen'], level: 1, q: 'E2E kusinfråga unik', a: 'E2E kusinsvar' }],
    categories: [...file.own.categories, { id: 'egen-kat-abc', sv: 'E2E kusiner' }] };
  const savedBefore = fs.readFileSync(SAVED, 'utf8'), egnaBefore = fs.existsSync(EGNA) ? fs.readFileSync(EGNA, 'utf8') : null;
  await sleep(1100);
  // Import: the same checks as the other saved-round calls.
  check((await hostC.post('/api/sparade/import', shared)).status === 403, 'phone POST import refused');
  check((await P[0].post('/api/sparade/import', shared)).status === 403, 'player POST import refused');
  check((await lanTv.post('/api/sparade/import', shared)).status === 403, 'POST import with the LAN Host refused');
  check((await tv.post('/api/sparade/import', shared, { origin: 'http://evil.example' })).status === 403, 'POST import bad Origin refused');
  check((await tv.post('/api/sparade/import', shared, { origin: null })).status === 403, 'POST import missing Origin refused');
  check((await tv.post('/api/sparade/import', shared, { ctype: 'text/plain' })).status === 415, 'POST import wrong content-type refused');
  r = await tv.postRaw('/api/sparade/import', JSON.stringify({ ...shared, pad: 'x'.repeat(300 * 1024) }));
  check(r.status === 413 && /för stor/.test(r.body.error) && r.body.error_en, `POST import over 256 KB refused (${r.status})`);
  r = await tv.postRaw('/api/sparade/import', '{ inte json');
  check(r.status === 400 && /inte en omgång/.test(r.body.error), 'import of a file that is not JSON refused');
  r = await tv.post('/api/sparade/import', { ...shared, format: 'annat' });
  check(r.status === 400 && /inte en omgång/.test(r.body.error), 'import of another kind of file refused');
  r = await tv.postRaw('/api/sparade/import', JSON.stringify(shared).replace('{', '{"__proto__":{"polluted":1},'));
  check(r.status === 400 && /okänt fält __proto__/.test(r.body.error), 'import with a __proto__ key refused');
  r = await tv.post('/api/sparade/import', { ...shared, own: { ...shared.own, questions: [{ ...shared.own.questions[0], q: 'x'.repeat(301) }] } });
  check(r.status === 400 && /högst 300/.test(r.body.error), 'import with a too long own question refused');
  check(fs.readFileSync(SAVED, 'utf8') === savedBefore && (fs.existsSync(EGNA) ? fs.readFileSync(EGNA, 'utf8') : null) === egnaBefore, 'nothing written by refused imports');
  await sleep(1100);
  r = await tv.post('/api/sparade/import', shared);
  check(r.status === 200 && r.body.ok && r.body.saved.name === 'Kusinkväll e2e' && r.body.added === 1 && r.body.reused === fileOwn.length && r.body.swapped === 1 && r.body.dropped === 0, `import: ${r.text}`);
  const egna = readEgna();
  const mine = egna.questions.find((q) => q.q === 'E2E kusinfråga unik');
  const cat = egna.categories.find((c) => c.sv === 'E2E kusiner');
  check(mine && mine.id !== 'egen-remote1' && /^egen-[0-9a-f]{10}$/.test(mine.id) && cat && /^egen-kat-[0-9a-f]{10}$/.test(cat.id) && mine.cats.join() === cat.id, `the own question and category were added: ${JSON.stringify(mine)}`);
  check((fs.statSync(EGNA).mode & 0o777) === 0o600 && (fs.statSync(SAVED).mode & 0o777) === 0o600, 'egna.json and saved-boards.json stay 0600');
  const got = readSaved().saved.find((x) => x.id === r.body.saved.id);
  const live = new Set([...BANK.questions.map((q) => q.id), ...egna.questions.map((q) => q.id)]);
  check(got && got.board.categories[0].clues[0] === mine.id && got.board.categories[0].clues[1] !== 'saknas-i-banken'
    && [...got.board.categories.flatMap((c) => c.clues), got.board.final, ...got.board.tiebreak].every((x) => live.has(x)), 'the imported round points at the new question and the repaired square');
  // The same file again: the question is reused, and the name gets a number.
  await sleep(150);
  r = await tv.post('/api/sparade/import', shared);
  check(r.status === 200 && r.body.added === 0 && r.body.reused === 1 + fileOwn.length && r.body.saved.name === 'Kusinkväll e2e (2)', `import again: ${r.text}`);
  check(readEgna().questions.filter((q) => q.q === 'E2E kusinfråga unik').length === 1, 'no copy of the own question');
  // Export the imported round: its own question and category go along.
  r = await tv.get(`/api/sparade/export?id=${got.id}`);
  check(r.status === 200 && r.body.own.questions.length === 1 && r.body.own.questions[0].id === mine.id && r.body.own.categories.map((c) => c.id).join() === cat.id, `export with own questions: ${r.text.slice(0, 300)}`);
  check(!egna.questions.filter((q) => q.id !== mine.id).some((q) => r.text.includes(q.q)), 'export holds no other own questions');
  // Choose the imported round and see the own category on the board.
  await sleep(150);
  r = await tv.post('/api/sparade/start', { id: got.id });
  check(r.status === 200 && r.body.ok, `choose the imported round: ${r.text}`);
  await tv.waitFor((s) => s.boards.at(-1).name === 'Kusinkväll e2e', 'the imported round chosen in the lobby');
  r = await tv.get('/api/sparade');
  check(r.body.maxImport === 256 * 1024 && r.body.saved.length === 3, `the list after import: ${r.body.saved.map((x) => x.name)}`);
}

main().catch((e) => { failures.push('EXCEPTION ' + e.stack); console.log(e.stack); })
  .finally(async () => {
    await stopServer();
    console.log(`\npassed checks: ${passed}, failures: ${failures.length}`);
    for (const f of failures) console.log(' -', f);
    process.exit(failures.length ? 1 : 0);
  });
