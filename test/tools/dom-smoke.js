'use strict';
// Runs tv.js and player.js against a fake DOM and real views from game.js.
const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const ROOT = process.argv[2] || path.resolve(__dirname, '..', '..');
const { createGame } = require(path.join(ROOT, 'game.js'));
const BOARDS = require(path.join(ROOT, 'test/fixture-questions.js'));
class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.className = ''; this.listeners = {}; this.parent = null; this._text = null; this.value = ''; this.style = {};
    this.classList = { toggle: (c, on) => { const s = new Set(this.className.split(' ').filter(Boolean)); if (on) s.add(c); else s.delete(c); this.className = [...s].join(' '); } }; }
  append(...k) { for (const x of k) { const n = typeof x === 'object' ? x : Object.assign(new El('#text'), { _text: String(x) }); n.parent = this; this.kids.push(n); } }
  replaceChildren(...k) { this.kids.forEach((x) => { x.parent = null; }); this.kids = []; this.append(...k); }
  replaceWith(n) { if (!this.parent) return; const i = this.parent.kids.indexOf(this); this.parent.kids[i] = n; n.parent = this.parent; this.parent = null; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value') this.value = String(v); }
  getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
  addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
  get isConnected() { let e = this; while (e.parent) e = e.parent; return e.root === true; }
  set textContent(t) { this.kids = []; this._text = String(t); } get textContent() { return this._text !== null && !this.kids.length ? this._text : this.kids.map((k) => k.textContent).join(' '); }
  all() { return [this, ...this.kids.flatMap((k) => k.all())]; }
  match(sel) { const parts = sel.trim().split(/\s+/); const last = parts[parts.length - 1]; if (last.startsWith('.')) return this.className.split(' ').includes(last.slice(1)); return this.tag === last; }
  querySelector(sel) { return this.all().slice(1).find((e) => e.match(sel)) || null; }
  querySelectorAll(sel) { return this.all().slice(1).filter((e) => e.match(sel)); }
  animate() {} blur() {} set disabled(v) { this.attrs.disabled = v; } get open() { return false; } set open(v) {}
  click() { (this.listeners.click || []).forEach((f) => f({ detail: 0, target: this, preventDefault() {} })); }
  focus() { El.focused = this; }
}
// route: passes the phone's requests on to the game, so presses and clock sync go all the way.
function page(file, cls, lang = 'sv', pathname = '/', route) {
  const body = new El('body'); body.root = true;
  const appEl = new El('main'); appEl.className = 'app'; const bar = new El('footer'); bar.className = 'bar'; const off = new El('div'); off.className = 'offline';
  const modal = new El('div'); modal.className = 'modal';
  body.append(appEl, bar, off, modal);
  let es = null; const posts = [], docOn = {};
  El.focused = null;
  const ctx = {
    document: { createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), addEventListener: (t, f) => { (docOn[t] ||= []).push(f); }, get activeElement() { return El.focused; }, hidden: false, querySelector: (s) => (s.endsWith('.app') ? appEl : s.endsWith('.bar') ? bar : s.endsWith('.offline') ? off : s.endsWith('.modal') ? modal : body.querySelector(s)), documentElement: {} },
    location: { pathname }, history: { replaceState() {} }, navigator: {}, localStorage: { getItem: (k) => (k === 'sprak' && lang === 'en' ? 'en' : null), setItem() {} },
    EventSource: class { constructor() { es = this; this.listeners = {}; } addEventListener(t, f) { this.listeners[t] = f; } close() {} },
    fetch: async (u, o = {}) => { const b = o.body ? JSON.parse(o.body) : null; if (b) posts.push({ url: u, ...b }); const r = route ? route(u, b) : { ok: true }; return { ok: true, json: async () => r }; },
    setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, Date, Math, JSON, String, Number, Object, Array, Set, Map, console, Promise,
    matchMedia: () => ({ matches: false }), performance: { now: () => 0 }, requestAnimationFrame() {}, AudioContext: class {},
    qrcode: () => ({ addData() {}, make() {}, getModuleCount: () => 21, isDark: () => false }), createMusic: () => () => {},
  };
  vm.createContext(ctx);
  if (cls === 'desk') body.kids = [appEl];
  for (const f of ['common.js', ...(cls === 'tv' ? ['music.js'] : []), file]) vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), ctx, { filename: f });
  const labels = () => [...appEl.all(), ...bar.all(), ...modal.all()].map((e) => e.attrs['aria-label']).filter(Boolean).join(' | ');
  // A press on the big button, as with a finger.
  const tap = () => { const b = appEl.all().find((e) => e.className.split(' ').includes('buzz')); (b.listeners.pointerdown || []).forEach((f) => f({ preventDefault() {}, timeStamp: 0 })); };
  return { tap, feed: (v) => es.onmessage({ data: JSON.stringify(v) }), text: () => appEl.textContent.replace(/\s+/g, ' ') + ' || ' + bar.textContent.replace(/\s+/g, ' ') + (modal.kids.length ? ` || ${modal.textContent.replace(/\s+/g, ' ')}` : ''),
    labels, app: appEl, bar, off, modal, posts, ctx,
    // A key press on the page, like Escape. Sound is not woken (the fake DOM has no real audio).
    key: (k) => { const wake = vm.runInContext('typeof wakeSound === "function" ? wakeSound : null', ctx); (docOn.keydown || []).filter((f) => f !== wake).forEach((f) => f({ key: k, preventDefault() {} })); } };
}
// Swedish that may show in English mode: names, typed answers and questions without English.
// The language button in English mode says "Svenska" and has a Swedish label, on purpose.
const { PRACTICE, TIEBREAK } = require(path.join(ROOT, 'game.js'));
const CONTENT = new Set(['Anna', 'Bert', 'Cilla', 'Slutsvar ett', 'Gissning', 'Frågekampen', 'Byt språk till svenska', PRACTICE.cat, PRACTICE.q, PRACTICE.fact]);
// The random round's name is content, like the rounds' names. The TV in English shows the Swedish small.
CONTENT.add(require(path.join(ROOT, 'bank.js')).RANDOM_NAME.name);
for (const x of TIEBREAK) for (const y of [x.q, x.a, x.fact, ...[].concat(x.accept || [])]) CONTENT.add(y);
for (const b of BOARDS) {
  CONTENT.add(b.name);
  for (const c of b.categories) { CONTENT.add(c.name); for (const k of c.clues) for (const x of [k.q, k.a, k.fact, ...[].concat(k.accept || [])]) if (x) CONTENT.add(x); }
  const f = b.final; for (const x of [f.cat, f.q, f.a, f.fact, ...[].concat(f.accept || [])]) if (x) CONTENT.add(x);
}
const SV_WORDS = /\b(och|är|du|ni|på|med|till|frågan|fråga|poäng|värd|värden|nästa|rätt|fel|svar|svaret|spelare|visa|satsa|satsat|inget|slut|tryck|vänta|omgång|övning|genomgång|mobilen|spelet|börja|kvar|sek)\b/iu;
let svT = null;
// English content the TV in Swedish must not show. The phones always show the other language small.
const EN_CONTENT = ['Round 1', 'Geography', 'G1 question', 'G1 answer', 'G1 fact', 'Christmas', 'Final question one', 'Final answer one', 'Fun fact', PRACTICE.q_en, PRACTICE.fact_en,
  ...TIEBREAK.map((x) => x.q_en), 'Tiebreaker', 'DOUBLE POINTS'];
const en = (lang) => lang === 'en';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits until the game is in a given phase, for a short while at most.
async function until(S, phase) { for (let i = 0; i < 100 && S.phase !== phase; i++) await sleep(10); if (S.phase !== phase) { console.log(`FAIL: stuck: expected phase ${phase}, got ${S.phase}`); process.exitCode = 1; } }
// A value in short form for failure output: JSON, with long values cut.
const short = (x, n = 700) => {
  let t;
  try { t = typeof x === 'string' ? x : JSON.stringify(x); } catch { t = String(x); }
  if (t === undefined) t = String(x);
  return t.length > n ? `${t.slice(0, n)}… (${t.length} tecken)` : t;
};
// A failure: the text, and what was expected and what came, if given ({ expected, actual } or a value).
function fail(msg, detail) {
  console.log(`FAIL: ${msg}`);
  if (detail && typeof detail === 'object' && ('expected' in detail || 'actual' in detail)) console.log(`   expected: ${short(detail.expected)}\n   got:      ${short(detail.actual)}`);
  else if (detail !== undefined) console.log(`   ${short(detail)}`);
  process.exitCode = 1;
}
// Requirements on the text shown: every pattern must be there.
function expect(pg, who, where, ...want) {
  const txt = pg.text();
  // Long pages: the start and the end (dialogs and messages often come last).
  const seen = txt.length > 600 ? `${txt.slice(0, 200)} … (${txt.length} tecken) … ${txt.slice(-400)}` : txt;
  for (const w of want) if (!w.test(txt)) fail(`${who} ${where}: missing ${w}`, { expected: String(w), actual: seen });
}
function leftovers(pg, who, where) {
  const T = vm.runInContext('T', pg.ctx);
  if (!svT) svT = Object.values(T).map((x) => x.sv).filter((x) => typeof x === 'string' && x.length > 3);
  let txt = `${pg.text()} | ${pg.labels()} | ${pg.off.textContent}`;
  for (const c of [...CONTENT].sort((a, b) => b.length - a.length)) txt = txt.split(c).join(' ');
  const bad = [];
  const m = txt.match(/[^\s|]*[åäöÅÄÖ][^\s|]*/gu);
  if (m) bad.push(...m);
  const w = txt.match(new RegExp(SV_WORDS.source, 'giu'));
  if (w) bad.push(...w);
  // T.lang.sv is the word English, which also appears in English texts like "English (optional)".
  for (const x of svT) if (txt.includes(x) && x !== T.lang.en && x !== T.lang.sv) bad.push(x);
  if (bad.length) { console.log(`FAIL: SWEDISH in English mode, ${who} ${where}: ${[...new Set(bad)].join(', ')}`); process.exitCode = 1; }
  return bad.length;
}
let checked = 0;
// The TV lobby: the Change round and More settings buttons each open a dialog. inModal finds a button or link in the dialog by its text.
const lobbyBtn = (tv, cls) => tv.app.all().find((e) => e.tag === 'button' && e.className.split(' ').includes(cls));
const openRounds = (tv) => lobbyBtn(tv, 'change').click();
const openMenu = (tv) => lobbyBtn(tv, 'more').click();
const inModal = (tv, label, tag = 'button') => tv.modal.all().find((e) => e.tag === tag && e.textContent.trim() === label);
// The TV's times and the game's hundredths (which decide a dead heat) must round exactly the same.
{
  const { hundredths } = require(path.join(ROOT, 'game.js'));
  const pg = page('tv.js', 'tv', 'sv', '/', null);
  const react = vm.runInContext('T.react', pg.ctx);
  let bad = 0;
  for (let ms = 0; ms <= 20000; ms++) {
    const want = (hundredths(ms) / 100).toFixed(2);
    if (react.sv(ms) !== `${want.replace('.', ',')} s` || react.en(ms) !== `${want} s`) bad++;
  }
  if (bad) { console.log(`FAIL: the TV's times and the game's hundredths round differently (${bad} cases)`); process.exitCode = 1; } else console.log('rounding: TV and game agree for 0-20000 ms');
}
async function flow(lang, board) {
  console.log(`\n##### LANGUAGE ${lang}, round ${board + 1}`);
  const off = new Set();
  let n = 0, ahead = 0;
  // A short countdown, so the flow can wait for real timers.
  const g = createGame({ boards: BOARDS, randInt: () => 0, newId: () => `p${++n}`, isOnline: (id) => !off.has(id), onChange: () => {}, countdownMs: 40, reraceMs: 300 });
  const S = g.state();
  const ids = ['Anna', 'Bert', 'Cilla'].map((x) => g.join(x).id);
  S.host = 'h';
  const route = (who) => (u, b) => (u === '/api/time' ? { now: Date.now() + ahead } : { ok: g.act(who, b) });
  const tv = page('tv.js', 'tv', lang, '/', route({ tv: true })), host = page('player.js', 'phone', lang, '/', route({ host: true })), pl = page('player.js', 'phone', lang, '/', route({ pid: ids[0] }));
  const cl = page('player.js', 'phone', lang, '/', route({ pid: ids[2] }));
  // ahead: pretend the clock has moved this far, for the answer time and the double sign.
  // Moves the pages' clock forward, as if time had passed.
  const setAhead = (ms) => { ahead = ms; for (const pg of [tv, host, pl, cl]) vm.runInContext(`clock.offset = ${ms}`, pg.ctx); };
  const views = () => [[tv, g.view({ tv: true }), 'TV'], [host, g.view({ host: true }), 'HOST'], [pl, g.view({ pid: ids[0] }), 'ANNA'], [cl, g.view({ pid: ids[2] }), 'CILLA']]
    .map(([pg, v, who]) => [pg, v.now ? { ...v, now: v.now + ahead } : v, who]);
  function show(label) {
    console.log(`\n=== ${S.phase} ${label || ''}`);
    for (const [pg, v, who] of views()) {
      try { pg.feed(v); console.log(`${who}: ${pg.text()}`.slice(0, 400));
      if (lang === 'sv' && who === 'TV') { const en = EN_CONTENT.filter((x) => pg.text().includes(x)); if (en.length) { console.log(`FAIL: ENGLISH on the Swedish ${who}: ${en.join(', ')}`); process.exitCode = 1; } } if (lang === 'en') checked += 1 + 0 * leftovers(pg, who, `${S.phase} ${label || ''}`); } catch (e) { console.log(`${who}: FEL ${e.stack}`); process.exitCode = 1; }
    }
  }
  const run = (type, x) => { const ok = g.act({ tv: true }, { type, seq: S.seq, ...x }); if (!ok && type !== 'fjudge') console.log('FAIL: refused', type); };
  show();
  run('pick', { b: board }); show(`round ${board + 1} chosen`);
  run('start', { intro: true }); show('slide 1');
  for (let i = 2; i <= 4; i++) { run('next'); show(`slide ${i}`); }
  run('next'); show('practice board');
  run('select', { practice: true }); show('practice question');
  // Anna presses too early during the countdown, with her real button.
  run('open'); show();
  pl.tap(); await sleep(5); show('Anna too early');
  expect(pl, 'ANNA', 'too early', lang === 'en' ? /Too early!/ : /För tidigt!/);
  if (!S.clue.early.includes(ids[0])) { console.log('FAIL: the server was not told that Anna was too early'); process.exitCode = 1; }
  await until(S, 'open'); show('open, Anna locked');
  expect(pl, 'ANNA', 'locked', lang === 'en' ? /Too early!/ : /För tidigt!/);
  expect(tv, 'TV', 'open', lang === 'en' ? /Buzz now!/ : /Tryck nu!/);
  g.act({ pid: ids[1] }, { type: 'buzz', openAt: S.clue.openAt, pressedAt: S.clue.openAt + 240 }); show('Bert has pressed, collecting');
  await until(S, 'buzzed'); show('practice buzz');
  expect(tv, 'TV', 'answer time', /\b15\b/);
  // All the times: Bert won, Anna pressed too early and is still shown.
  expect(tv, 'TV', 'times', lang === 'en' ? /Bert \d\.\d\d s Fastest/ : /Bert \d,\d\d s Snabbast/, lang === 'en' ? /Anna Too early/ : /Anna För tidigt/);
  expect(pl, 'ANNA', 'too early after the buzz', lang === 'en' ? /Too early(?!!)/ : /För tidigt(?!!)/);
  if (/Du: |You: /.test(cl.text())) { console.log('FAIL: Cilla got a time without pressing'); process.exitCode = 1; }
  if (tv.app.querySelectorAll('.race').length !== 1 || tv.app.querySelectorAll('li').filter((e) => e.className.includes('early')).length !== 1) { console.log('FAIL: the TV is missing the list with the early press'); process.exitCode = 1; }
  g.act({ host: true }, { type: 'judge', ok: false, seq: S.seq }); show('practice wrong');
  await until(S, 'open');
  // Anna presses when the button lights: "Tryckt!" while the server collects.
  pl.feed(g.view({ pid: ids[0] })); pl.tap(); await sleep(5); show('Anna has pressed');
  expect(pl, 'ANNA', 'pressed', lang === 'en' ? /Buzzed!/ : /Tryckt!/);
  if (!pl.posts.some((x) => x.type === 'buzz' && Number.isFinite(x.pressedAt) && x.openAt === S.clue.openAt)) { console.log('FAIL: the press has no pressedAt or openAt'); process.exitCode = 1; }
  await until(S, 'buzzed'); show('Anna answers');
  expect(pl, 'ANNA', 'answering', lang === 'en' ? /Answer!/ : /Svara!/, /\b15\b/);
  // Cilla's press arrives after the collection: it is shown but Anna still answers.
  if (!g.act({ pid: ids[2] }, { type: 'buzz', openAt: S.clue.openAt, pressedAt: S.clue.openAt + 1 })) { console.log('FAIL: a late press was refused'); process.exitCode = 1; }
  show('Cilla late');
  if (S.clue.buzz !== ids[0]) fail('a late press changed the winner', { expected: ids[0], actual: S.clue.buzz });
  expect(pl, 'ANNA', 'own time', lang === 'en' ? /You: \d\.\d\d s/ : /Du: \d,\d\d s/);
  expect(cl, 'CILLA', 'own late time', lang === 'en' ? /You: \d\.\d\d s/ : /Du: \d,\d\d s/);
  expect(tv, 'TV', 'new opening', lang === 'en' ? /Anna \d\.\d\d s Fastest/ : /Anna \d,\d\d s Snabbast/, /Cilla \d[,.]\d\d s/,
    lang === 'en' ? /Previous: Bert \d\.\d\d s · Anna Too early/ : /Förra: Bert \d,\d\d s · Anna För tidigt/);
  setAhead(ANSWER_MS + 1000); show('answer time up');
  expect(tv, 'TV', 'time is up', lang === 'en' ? /Time's up – host decides/ : /Tiden är ute – värden avgör/);
  expect(host, 'HOST', 'time is up', lang === 'en' ? /You decide/ : /Du avgör/);
  setAhead(0);
  g.act({ host: true }, { type: 'judge', ok: true, seq: S.seq }); show('practice right');
  run('next'); show('for real');
  run('select', { c: 0, r: 0 }); show();
  run('reveal'); show();
  run('next'); run('select', { c: 1, r: 0 }); run('reveal'); show('question without English'); run('next');
  // Double points: the sign first, then the badge, and the phones know about it.
  run('select', { c: 0, r: 2 }); show('double, the sign');
  expect(tv, 'TV', 'double sign', lang === 'en' ? /DOUBLE POINTS!/ : /DUBBLA POÄNG!/, /600/);
  expect(pl, 'ANNA', 'double', lang === 'en' ? /Double points! 600 points/ : /Dubbla poäng! 600 poäng/);
  expect(host, 'HOST', 'double', lang === 'en' ? /Double points! 600 points/ : /Dubbla poäng! 600 poäng/);
  setAhead(3000); show('double, the question');
  expect(tv, 'TV', 'double badge', lang === 'en' ? /Double points! 600/ : /Dubbla poäng! 600/, lang === 'en' && board === 0 ? /G1 question 3/ : /(G1|H2) fråga 3/);
  setAhead(0);
  run('open'); await until(S, 'open');
  // Anna and Bert are equally fast to the hundredth: a re-race between only them. Cilla is not in it.
  // Wait so the times are not cut down to when the press arrived.
  await sleep(260);
  g.act({ pid: ids[0] }, { type: 'buzz', openAt: S.clue.openAt, pressedAt: S.clue.openAt + 205 });
  g.act({ pid: ids[1] }, { type: 'buzz', openAt: S.clue.openAt, pressedAt: S.clue.openAt + 214 });
  await until(S, 'countdown'); show('dead heat');
  expect(tv, 'TV', 'dead heat', lang === 'en' ? /Dead heat!/ : /Lika snabba!/, lang === 'en' ? /Anna and Bert were exactly as fast/ : /Anna och Bert var exakt lika snabba/,
    lang === 'en' ? /Previous: Anna 0\.21 s · Bert 0\.21 s/ : /Förra: Anna 0,21 s · Bert 0,21 s/);
  expect(host, 'HOST', 'dead heat', lang === 'en' ? /Dead heat: Anna and Bert/ : /Lika snabba: Anna och Bert/);
  expect(pl, 'ANNA', 'dead heat', lang === 'en' ? /Dead heat! Go again/ : /Lika snabba! Ni gör om det/);
  expect(cl, 'CILLA', 'dead heat', lang === 'en' ? /Sitting out/ : /Inte med/, lang === 'en' ? /Only Anna and Bert press now/ : /Bara Anna och Bert trycker nu/);
  cl.tap(); await sleep(5);
  if (cl.posts.some((x) => x.type === 'buzz')) { console.log('FAIL: Cilla could press in the re-race'); process.exitCode = 1; }
  if (!tv.bar.all().some((e) => /\bout\b/.test(e.className) && e.className.includes('c2'))) { console.log('FAIL: Cilla is not dimmed on the TV during the re-race'); process.exitCode = 1; }
  await until(S, 'open'); show('re-race open');
  expect(cl, 'CILLA', 're-race open', lang === 'en' ? /Sitting out/ : /Inte med/);
  g.act({ pid: ids[1] }, { type: 'buzz' }); await until(S, 'buzzed'); off.add('host'); show('host gone'); off.delete('host');
  if (S.clue.buzz !== ids[1]) fail('wrong winner in the re-race', { expected: ids[1], actual: S.clue.buzz });
  g.act({ host: true }, { type: 'judge', ok: true, seq: S.seq }); run('next');
  S.players[0].score = 1200; S.players[2].score = -300;
  run('finish'); show();
  // Catch-up rule: Cilla (-300) can't reach Anna (1200) even with a full bet and gets double payout for a right answer.
  if (!S.fin.behind.includes(ids[2]) || S.fin.behind.includes(ids[0])) { console.log(`FAIL: wrong list for double payout: ${S.fin.behind}`); process.exitCode = 1; }
  expect(tv, 'TV', 'double payout', en(lang) ? /Double payout for a right answer: Cilla/ : /Dubbelt betalt för rätt svar: Cilla/,
    en(lang) ? /If you can't catch up even with a full bet, a right answer pays double/ : /Kan du inte komma ikapp ens med allt rätt/, /Cilla ×2/);
  expect(cl, 'CILLA', 'double payout', en(lang) ? /You're far behind: a right answer pays double!/ : /Du ligger långt efter: rätt svar ger dubbelt!/);
  if (/far behind|långt efter/.test(pl.text())) { console.log('FAIL: Anna got the double payout line'); process.exitCode = 1; }
  expect(host, 'HOST', 'double payout', en(lang) ? /Double payout for a right answer: Cilla/ : /Dubbelt betalt för rätt svar: Cilla/);
  g.act({ pid: ids[2] }, { type: 'bet', amount: 500 });
  g.act({ pid: ids[0] }, { type: 'bet', amount: 700 }); show('Anna has bet');
  // Same seq: the form must stay (the same object).
  const before = pl.app.kids[0]; pl.feed(g.view({ pid: ids[0] })); console.log('form kept:', pl.app.kids[0] === before);
  run('fq', { force: true }); show();
  g.act({ pid: ids[0] }, { type: 'answer', text: 'Slutsvar ett' }); g.act({ pid: ids[1] }, { type: 'answer', text: 'Gissning' }); g.act({ pid: ids[2] }, { type: 'answer', text: 'Slutsvar ett' }); show('three answers');
  run('fstop'); show();
  g.act({ host: true }, { type: 'fjudge', id: ids[0], ok: true, seq: S.seq }); g.act({ host: true }, { type: 'fjudge', id: ids[1], ok: false, seq: S.seq });
  g.act({ host: true }, { type: 'fjudge', id: ids[2], ok: true, seq: S.seq }); show('judged');
  run('freveal'); show();
  // Cilla has the lowest score and is shown first: the bet 500 gives +1000.
  run('fnext'); show('step 1, Cilla double');
  expect(tv, 'TV', 'double in the reveal', en(lang) ? /Bet 500, double payout: \+1000/ : /Insats 500, dubbelt betalt: \+1000/);
  expect(cl, 'CILLA', 'double in the reveal', en(lang) ? /\+1000 points, double payout! You now have 700\./ : /\+1000 poäng, dubbelt betalt! Nu har du 700\./);
  expect(host, 'HOST', 'double in the reveal', en(lang) ? /Right, \+1000 \(double\)\. Now 700 points/ : /Rätt, \+1000 \(dubbelt\)\. Nu 700 poäng/);
  for (let i = 1; i < 4; i++) { run('fnext'); show(`step ${S.fin && S.fin.step}`); }
  // A tie at the top: tiebreaker.
  S.players[1].score = S.players[0].score;
  run('fnext'); show('tiebreaker');
  expect(tv, 'TV', 'tiebreaker', lang === 'en' ? /Tiebreaker!/ : /Skiljefråga!/, /Anna/, /Bert/);
  expect(cl, 'CILLA', 'tiebreaker', lang === 'en' ? /Only Anna and Bert are playing now/ : /Bara Anna och Bert tävlar nu/);
  run('next'); show('tiebreaker 1');
  run('open'); await until(S, 'open'); show('tiebreaker open');
  expect(cl, 'CILLA', 'open', lang === 'en' ? /Only Anna and Bert/ : /Bara Anna och Bert/);
  g.act({ pid: ids[1] }, { type: 'buzz' }); await until(S, 'buzzed'); show('Bert answers');
  g.act({ host: true }, { type: 'judge', ok: false, seq: S.seq }); show('Bert wrong, Anna gets the chance');
  await until(S, 'open'); g.act({ pid: ids[0] }, { type: 'buzz' }); await until(S, 'buzzed');
  g.act({ host: true }, { type: 'judge', ok: false, seq: S.seq }); show('nobody right');
  expect(tv, 'TV', 'nobody right', lang === 'en' ? /Another tiebreaker/ : /ny skiljefråga/, new RegExp(TIEBREAK[0][lang === 'en' ? 'a_en' : 'a']));
  run('next'); show('tiebreaker 2');
  run('open'); await until(S, 'open'); g.act({ pid: ids[0] }, { type: 'buzz' }); await until(S, 'buzzed');
  g.act({ host: true }, { type: 'judge', ok: true, seq: S.seq }); show('Anna right');
  expect(tv, 'TV', 'Anna right', lang === 'en' ? /Anna wins the tiebreaker/ : /Anna vinner skiljefrågan/);
  run('next'); show('winner after the tiebreaker');
  expect(tv, 'TV', 'winner', lang === 'en' ? /Anna wins!/ : /Anna vinner!/, lang === 'en' ? /won the tiebreaker/ : /vann skiljefrågan/);
  expect(pl, 'ANNA', 'winner', lang === 'en' ? /1st place/ : /Plats 1/);
  run('newgame'); show();
  // A shared win straight from the tiebreaker.
  run('start'); run('finish'); run('fq', { force: true }); run('fstop'); run('freveal');
  for (let i = 0; i < 5; i++) run('fnext');
  show('tiebreaker again'); run('next'); show();
  g.act({ host: true }, { type: 'tieshare', seq: S.seq }); show('shared win');
  expect(tv, 'TV', 'shared win', lang === 'en' ? /Shared win/ : /Delad seger/);
  run('newgame');
  // The guest on the join page, and the server's error in the right language.
  for (const kind of ['j', 'v']) {
    const guest = page('player.js', 'phone', lang, `/${kind}/${'a'.repeat(22)}`);
    guest.feed({ role: 'guest' });
    console.log(`GUEST ${kind}: ${guest.text()}`); if (lang === 'en') leftovers(guest, 'GUEST', kind);
  }
  const nolink = page('player.js', 'phone', lang);
  nolink.feed({ role: 'guest' });
  console.log(`GUEST no code: ${nolink.text()}`); if (lang === 'en') leftovers(nolink, 'GUEST', 'no code');
}
// Switch language in the middle of the bet: what was typed must stay.
function switchMidBet() {
  const off = new Set(); let n = 0;
  const g = createGame({ boards: BOARDS, randInt: () => 0, newId: () => `p${++n}`, isOnline: (id) => !off.has(id), onChange: () => {} });
  const S = g.state(); const ids = ['Anna', 'Bert'].map((x) => g.join(x).id); S.host = 'h';
  g.act({ tv: true }, { type: 'start', seq: S.seq }); g.act({ tv: true }, { type: 'finish', seq: S.seq });
  const pl = page('player.js', 'phone', 'sv');
  pl.feed(g.view({ pid: ids[0] }));
  const input = pl.app.querySelectorAll('input')[0]; input.value = '123';
  const btn = pl.app.all().find((e) => e.className === 'lang');
  btn.click();
  const after = pl.app.querySelectorAll('input')[0];
  console.log('\nswitch language mid-bet:', pl.app.textContent.replace(/\s+/g, ' '), '| typed:', after.value, '| new field:', after !== input);
  if (after.value !== '123' || !/How much do you bet/.test(pl.app.textContent)) { console.log('FAIL: the language switch lost what was typed'); process.exitCode = 1; }
  if (leftovers(pl, 'ANNA', 'after the language switch')) process.exitCode = 1;
}
const { ANSWER_MS } = require(path.join(ROOT, 'game.js'));
// The final standings with plus and minus: the bars go the right way from the same zero line.
function endScreen(lang, scores, label) {
  let n = 0;
  const g = createGame({ boards: BOARDS, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
  const S = g.state(); const names = ['Anna', 'Bert', 'Cilla', 'Dan', 'Eva'].slice(0, scores.length);
  const ids = names.map((x) => g.join(x).id); S.host = 'h';
  const run = (type, x) => g.act({ tv: true }, { type, seq: S.seq, ...x });
  run('start');
  scores.forEach((x, i) => { S.players[i].score = x; });
  run('finish'); run('fq', { force: true }); run('fstop'); run('freveal');
  for (let i = 0; i <= scores.length + 1; i++) run('fnext');
  if (S.phase !== 'end') { console.log(`FAIL: ${label}: did not reach the end (${S.phase})`); process.exitCode = 1; return; }
  const tv = page('tv.js', 'tv', lang);
  try { tv.feed(g.view({ tv: true })); } catch (e) { console.log(`FAIL: ${label}: ERROR ${e.stack}`); process.exitCode = 1; return; }
  console.log(`END ${lang} ${label}: ${tv.text()}`);
  // SVG gets its class with setAttribute, not className.
  const cls = (e) => e.attrs.class || e.className;
  const els = tv.app.all(), rects = els.filter((e) => e.tag === 'rect'), line = els.find((e) => e.tag === 'line');
  const y0 = Number(line.attrs.y1), bad = [];
  for (const e of els) for (const [k, v] of Object.entries(e.attrs)) if (/NaN|undefined|Infinity/.test(v)) bad.push(`${e.tag}.${k}=${v}`);
  const sorted = [...scores].sort((a, b) => b - a);
  rects.forEach((r, i) => {
    const y = Number(r.attrs.y), h = Number(r.attrs.height), x = sorted[i];
    if (x > 0 && !(cls(r) === 'up' && Math.abs(y + h - y0) < 1e-6 && h > 0)) bad.push(`stapel ${x} går inte upp från nollinjen`);
    if (x < 0 && !(cls(r) === 'down' && Math.abs(y - y0) < 1e-6 && h > 0)) bad.push(`stapel ${x} går inte ner från nollinjen`);
    if (x === 0 && h !== 0) bad.push('noll ska inte ha någon stapel');
    if (y < 0 || y + h > 640) bad.push(`stapel ${x} utanför bilden`);
  });
  // A longer bar for a bigger amount, both ways.
  for (let i = 1; i < rects.length; i++) if (Math.abs(sorted[i]) > Math.abs(sorted[i - 1]) && Number(rects[i].attrs.height) < Number(rects[i - 1].attrs.height)) bad.push('höjderna följer inte poängen');
  const sad = els.filter((e) => cls(e) === 'ouch').length, want = Math.min(...scores) < 0 ? scores.filter((x) => x === Math.min(...scores)).length : 0;
  if (sad !== want) bad.push(`${sad} ledsna miner, väntade ${want}`);
  for (const x of scores) if (!tv.text().includes(String(x).replace('-', '\u2212'))) bad.push(`poängen ${x} syns inte`);
  if (bad.length) { console.log(`FAIL: ${label}: ${bad.join('; ')}`); process.exitCode = 1; }
  if (lang === 'en') leftovers(tv, 'TV', `end ${label}`);
}
// The lobby with a random round from the test bank, and the error when the bank is empty.
function randomLobby(lang) {
  let n = 0;
  const bank = require(path.join(ROOT, 'test/fixture-bank.js'));
  for (const [b, label] of [[bank, 'random'], [{ cats: bank.cats, questions: [] }, 'empty bank']]) {
    const g = createGame({ boards: BOARDS, bank: b, rand: () => 0.5, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
    const S = g.state(); ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h';
    if (!g.act({ tv: true }, { type: 'random', seq: S.seq })) { console.log(`FAIL: ${label}: random refused`); process.exitCode = 1; }
    const tv = page('tv.js', 'tv', lang), host = page('player.js', 'phone', lang, '/', null);
    for (const [pg, who, v] of [[tv, 'TV', g.view({ tv: true })], [host, 'HOST', g.view({ host: true })]]) {
      try { pg.feed(v); } catch (e) { console.log(`FAIL: ${label} ${who}: ERROR ${e.stack}`); process.exitCode = 1; continue; }
      console.log(`LOBBY ${lang} ${label} ${who}: ${pg.text()}`.slice(0, 400));
      // The TV shows the round on one line, with the Make your own row below.
      if (label === 'random' && who === 'TV') {
        expect(pg, who, label, lang === 'en' ? /Round: Random round (Slumpad omgång )?Change round Save round Make your own: Make a new random round/ : /Omgång: Slumpad omgång Byt omgång Spara omgången Skapa en egen: Slumpa en ny omgång/);
      } else if (label === 'random') expect(pg, who, label, lang === 'en' ? /Random round.*Make a new random round/ : /Slumpad omgång.*Slumpa en ny omgång/);
      else expect(pg, who, label, lang === 'en' ? /too small for a random round/ : /räcker inte till en slumpad omgång/);
      if (lang === 'en') { checked++; leftovers(pg, who, `lobby ${label}`); }
    }
  }
}
// Quit the game: the button in the lobby, two steps, then the page saying the window can be closed. And an error from the server.
async function quitLobby(lang) {
  const en = lang === 'en';
  for (const ok of [false, true]) {
    let n = 0;
    const g = createGame({ boards: BOARDS, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
    const S = g.state(); ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h';
    const route = (u) => (u === '/api/quit' ? (ok ? { ok: true } : { error: 'Bara på datorn', error_en: 'Only on the computer' }) : { ok: true });
    const tv = page('tv.js', 'tv', lang, '/', route);
    tv.feed(g.view({ tv: true }));
    // The button shows bottom left in the lobby.
    const btn = (label) => tv.app.all().find((e) => e.tag === 'button' && e.textContent.trim() === label);
    const first = btn(en ? 'Quit the game' : 'Stäng av spelet');
    if (!first || first.parent.className !== 'resets') { console.log('FAIL: the quit button is missing bottom left'); process.exitCode = 1; return; }
    first.click();
    expect(tv, 'TV', 'quit, sure', en ? /Sure\? The game is saved and shut down/ : /Säker\? Spelet sparas och stängs av/);
    if (tv.posts.some((x) => x.url === '/api/quit')) { console.log('FAIL: quit after one click'); process.exitCode = 1; }
    if (en) { checked++; leftovers(tv, 'TV', 'quit, sure'); }
    btn(en ? 'Sure? The game is saved and shut down' : 'Säker? Spelet sparas och stängs av').click();
    await sleep(5);
    if (!tv.posts.some((x) => x.url === '/api/quit')) { console.log('FAIL: /api/quit was not called'); process.exitCode = 1; }
    console.log(`QUIT ${lang} ${ok ? 'done' : 'error'}: ${tv.text()}`.slice(0, 300));
    if (ok) {
      expect(tv, 'TV', 'quit', en ? /The game is shut down\. You can close this window\./ : /Spelet är avstängt\. Du kan stänga fönstret\./,
        en ? /Everything is saved\. Open Frågekampen again/ : /Allt är sparat\. Öppna Frågekampen igen/);
      // A new state from the server (or a lost connection) does not draw the lobby back.
      tv.feed(g.view({ tv: true }));
      expect(tv, 'TV', 'quit, then a new state', en ? /The game is shut down/ : /Spelet är avstängt/);
      if (!tv.bar.hidden || !tv.off.hidden) { console.log('FAIL: the bar or "lost contact" shows after the game was shut down'); process.exitCode = 1; }
    } else expect(tv, 'TV', 'quit, error', en ? /Only on the computer/ : /Bara på datorn/, en ? /Quit the game/ : /Stäng av spelet/);
    if (en) { checked++; leftovers(tv, 'TV', `quit ${ok ? 'done' : 'error'}`); }
  }
  // The Mac app shuts itself down after a long time without play: the server sends shutdown to the TV.
  for (const why of ['no-activity', 'quit']) {
    let n = 0;
    const g = createGame({ boards: BOARDS, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
    const tv = page('tv.js', 'tv', lang);
    tv.feed(g.view({ tv: true }));
    tv.feed({ ...g.view({ tv: true }), shutdown: why });
    console.log(`SHUT DOWN ${lang} ${why}: ${tv.text()}`.slice(0, 300));
    if (why === 'no-activity') expect(tv, 'TV', 'quit for no activity', en ? /The game was shut down because nobody has played for a while\. Start Frågekampen again to continue\./ : /Spelet stängdes av eftersom ingen har spelat på ett tag\. Starta Frågekampen igen för att fortsätta\./);
    else expect(tv, 'TV', 'quit from another tab', en ? /The game is shut down/ : /Spelet är avstängt/);
    if (/Stäng av spelet|Quit the game/.test(tv.text())) { console.log('FAIL: the lobby shows although the game is shut down'); process.exitCode = 1; }
    if (en) { checked++; leftovers(tv, 'TV', `quit ${why}`); }
  }
}
// The TV lobby: the round line, the Change round dialog, the Make your own row, the buttons bottom left and
// the More settings dialog, with the two-step confirmations.
async function lobbyPopups(lang) {
  const en = lang === 'en', bad = (msg) => { console.log(`FAIL: lobby ${lang}: ${msg}`); process.exitCode = 1; };
  let n = 0, hostOn = true;
  const bank = require(path.join(ROOT, 'test/fixture-bank.js'));
  const g = createGame({ boards: BOARDS, bank, rand: () => 0.5, randInt: () => 0, newId: () => `p${++n}`, isOnline: (id) => id !== 'host' || hostOn, onChange: () => {} });
  const S = g.state(); ['Anna', 'Bert'].forEach((x) => g.join(x));
  const route = (u, b) => (u === '/api/action' ? { ok: g.act({ tv: true }, b) } : u === '/api/sparade' ? { saved: [], max: 200, maxName: 40, phase: S.phase } : { ok: true });
  const tv = page('tv.js', 'tv', lang, '/', route);
  const T_ = vm.runInContext('T', tv.ctx);
  const feed = () => tv.feed(g.view({ tv: true }));
  const say = (where) => { console.log(`LOBBY ${lang} ${where}: ${tv.text()}`.slice(0, 500)); if (en) { checked++; leftovers(tv, 'TV', `lobby ${where}`); } };
  const dialog = () => tv.modal.all().find((e) => e.attrs.role === 'dialog');
  const acts = () => tv.posts.filter((x) => x.url === '/api/action').map((x) => x.type);
  const row = (cls) => tv.app.querySelector(`.${cls}`);
  const texts = (el) => (el ? el.kids.filter((e) => e.tag !== '#text').map((e) => e.textContent.trim()) : []);
  const want = (...xs) => xs.map((x) => T_[x][lang]).join('|');
  const lbtn = (label) => tv.app.all().find((e) => e.tag === 'button' && e.textContent.trim() === label);
  feed();
  // The round line, the Make your own row and the buttons bottom left. No rows with all the rounds, no ⚙.
  expect(tv, 'TV', 'lobby', en ? /Round: Round 1 (Omgång 1 )?Change round Make your own: Make a new random round Choose categories My questions Saved rounds/
    : /Omgång: Omgång 1 Byt omgång Skapa en egen: Slumpa en ny omgång Välj kategorier Egna frågor Sparade omgångar/, en ? /The host needs to join first/ : /Värden behöver gå med först/);
  if (tv.app.querySelector('.pick') || tv.app.querySelector('.dice') || lobbyBtn(tv, 'gear')) bad('the old row of rounds or the ⚙ is still there');
  if (lobbyBtn(tv, 'save')) bad('the save button shows for a round from questions.js');
  if (!row('topright') || !row('topright').querySelector('.lang')) bad('the language button is missing top right');
  if (!tv.app.querySelector('.music')) bad('the music button is missing');
  const links = row('makeown').kids.filter((e) => e.tag === 'a').map((e) => e.attrs.href).join();
  if (links !== '/tv/kategorier,/tv/egna') bad(`the links in the Make your own row: ${links}`);
  // Without a host: Quit the game and More settings, no Change host phone.
  if (texts(row('resets')).join('|') !== want('quitGame', 'moreSettings')) bad(`bottom left without a host: ${texts(row('resets')).join('|')}`);
  say('start');
  // Change round: only the rounds. The chosen one marked, the played one marked.
  S.played = [BOARDS[1].name]; feed();
  openRounds(tv);
  const d = dialog();
  if (!d || d.attrs['aria-modal'] !== 'true' || d.attrs['aria-label'] !== T_.changeRound[lang] || !d.querySelector('h2')) bad('Change round is not a proper dialog');
  const list = tv.modal.querySelector('.roundlist').kids;
  if (list.length !== BOARDS.length) bad(`rounds in the list: expected ${BOARDS.length}, got ${list.length}`);
  if (list.map((b) => b.attrs['aria-pressed']).join() !== BOARDS.map((_, i) => String(i === 0)).join()) bad('the wrong round is marked as chosen');
  if (!new RegExp(en ? 'played' : 'spelad').test(list[1].textContent) || /spelad|played/.test(list[0].textContent)) bad('the played mark is wrong');
  if (El.focused !== list[0]) bad('the chosen round did not get focus');
  if (/Slumpa en ny|Make a new random|Sparade omgångar|Saved rounds/.test(tv.modal.textContent)) bad('Make your own is still in the dialog');
  say('change round');
  // A new state from the server redraws the dialog, and focus stays on the same button.
  list[1].focus(); g.join('Cilla'); feed();
  if (!tv.modal.kids.length || El.focused !== tv.modal.querySelector('.roundlist').kids[1]) bad('focus moved when the dialog was redrawn');
  // Choose a round (the played one works too): the dialog closes and Change round gets focus.
  tv.modal.querySelector('.roundlist').kids[1].click(); await sleep(5);
  if (S.board !== 1 || acts().at(-1) !== 'pick' || tv.modal.kids.length || !tv.modal.hidden) bad('the pick did not go through or the dialog did not close');
  if (El.focused !== lobbyBtn(tv, 'change')) bad('Change round did not get focus back');
  feed();
  expect(tv, 'TV', 'chosen', en ? /Round: Omgång 2 Change round/ : /Omgång: Omgång 2 Byt omgång/);
  // Roll straight from the lobby: the random round is chosen, can be saved and comes last in Change round.
  lobbyBtn(tv, 'random').click(); await sleep(5); feed();
  if (!S.rnd || acts().at(-1) !== 'random') bad('rolling a random round did not work');
  expect(tv, 'TV', 'random', en ? /Round: Random round (Slumpad omgång )?Change round Save round/ : /Omgång: Slumpad omgång Byt omgång Spara omgången/);
  openRounds(tv);
  if (tv.modal.querySelector('.roundlist').kids.at(-1).attrs['aria-pressed'] !== 'true') bad('the random round is not marked');
  // Escape closes. A click inside the dialog does not close it, a click outside does.
  tv.key('Escape');
  if (tv.modal.kids.length) bad('Escape did not close');
  openRounds(tv);
  const at = (target) => { for (const t of ['pointerdown', 'click']) (tv.modal.listeners[t] || []).forEach((f) => f({ target })); };
  at(dialog());
  if (!tv.modal.kids.length) bad('a click inside the dialog closed it');
  at(tv.modal);
  if (tv.modal.kids.length) bad('a click outside did not close');
  // Saved rounds and Save round open from the lobby.
  lobbyBtn(tv, 'savedbtn').click(); await sleep(5);
  expect(tv, 'TV', 'saved rounds', en ? /No saved rounds yet/ : /Inga sparade omgångar än/);
  tv.key('Escape');
  if (El.focused !== lobbyBtn(tv, 'savedbtn')) bad('Saved rounds did not get focus back');
  lobbyBtn(tv, 'save').click();
  expect(tv, 'TV', 'save', en ? /Name of the round/ : /Namn på omgången/);
  at(tv.modal);
  if (!tv.modal.kids.length) bad('a click outside closed the save form, and what was typed');
  tv.key('Escape');
  // More settings without played rounds: only Start over.
  S.played = []; feed(); openMenu(tv);
  const items = () => texts(tv.modal.querySelector('.items'));
  if (items().join('|') !== want('wipe')) bad(`more settings without a played round: ${items().join('|')}`);
  if (dialog().attrs['aria-modal'] !== 'true' || dialog().attrs['aria-label'] !== T_.moreSettings[lang] || !dialog().querySelector('h2')) bad('More settings is not a proper dialog');
  if (El.focused !== tv.modal.querySelector('.items').kids[0]) bad('the first item did not get focus');
  say('more settings');
  tv.key('Escape');
  if (El.focused !== lobbyBtn(tv, 'more')) bad('More settings did not get focus back');
  // With a played round: Forget played rounds and Start over.
  S.played = [BOARDS[0].name]; feed(); openMenu(tv);
  if (items().join('|') !== want('unplay', 'wipe')) bad(`more settings with a played round: ${items().join('|')}`);
  tv.key('Escape');
  // With a host: Change host phone shows bottom left, also when the host's phone is disconnected, and then with a hint.
  S.host = 'h'; feed();
  if (texts(row('resets')).join('|') !== want('quitGame', 'swapHost', 'moreSettings')) bad(`bottom left with a host: ${texts(row('resets')).join('|')}`);
  if (tv.app.querySelector('.hint')) bad('the hint shows although the host is connected');
  hostOn = false; feed();
  expect(tv, 'TV', 'host gone', en ? /The host's phone is disconnected Open the host page on the phone again, or press Change host phone\./ : /Värdens mobil är frånkopplad Öppna värdsidan igen på mobilen, eller tryck Byt värdmobil\./);
  if (!lbtn(T_.swapHost[lang])) bad('Change host phone is missing when the host phone is disconnected');
  say('host gone');
  // Two steps in the lobby: Change host phone.
  lbtn(T_.swapHost[lang]).click();
  if (!lbtn(T_.swapHostSure[lang]) || acts().includes('newhost')) bad('Change host phone: not two steps');
  lbtn(T_.swapHostSure[lang]).click(); await sleep(5); feed();
  if (!acts().includes('newhost') || S.host) bad('Change host phone did not go through');
  if (lbtn(T_.swapHost[lang]) || tv.app.querySelector('.hint')) bad('Change host phone or the hint is still there without a host');
  hostOn = true;
  // Two steps in the dialog, and the confirmation stays when the server sends a new state (someone joins).
  const two = async (label, sure, type, check) => {
    openMenu(tv);
    inModal(tv, label).click();
    if (!inModal(tv, sure) || acts().includes(type)) bad(`${label}: not two steps`);
    g.join(`Gäst ${type}`); feed();
    if (!inModal(tv, sure)) bad(`${label}: the confirmation vanished with a new state`);
    if (en) { checked++; CONTENT.add(`Gäst ${type}`); leftovers(tv, 'TV', `sure ${type}`); }
    inModal(tv, sure).click(); await sleep(5); feed();
    if (!acts().includes(type) || tv.modal.kids.length) bad(`${label}: did not go through or the dialog did not close`);
    if (!check()) bad(`${label}: the game did not change`);
  };
  // A confirmation is forgotten when the dialog closes.
  openMenu(tv); inModal(tv, T_.wipe[lang]).click(); tv.key('Escape'); openMenu(tv);
  if (!inModal(tv, T_.wipe[lang]) || inModal(tv, T_.wipeSure[lang])) bad('the confirmation stayed after the dialog closed');
  tv.key('Escape');
  // A confirmation whose button disappears (the rounds are forgotten from the host's phone) no longer counts.
  openMenu(tv); inModal(tv, T_.unplay[lang]).click();
  S.played = []; g.join('Dora'); feed();
  if (inModal(tv, T_.unplaySure[lang])) bad('Forget played rounds is still there without a played round');
  S.played = [BOARDS[0].name]; feed();
  if (!inModal(tv, T_.unplay[lang])) bad('Forget played rounds came back as Sure?');
  tv.key('Escape');
  await two(T_.unplay[lang], T_.unplaySure[lang], 'unplay', () => !S.played.length);
  await two(T_.wipe[lang], T_.wipeSure[lang], 'wipe', () => !S.players.length);
  // The dialog closes when the game leaves the lobby.
  ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h'; feed(); openMenu(tv);
  g.act({ tv: true }, { type: 'start', seq: S.seq }); feed();
  if (tv.modal.kids.length) bad('More settings is still open after the start');
}
// The category picker and the editor against real data from the test bank, with own questions.
const { catCounts } = require(path.join(ROOT, 'bank.js'));
const { upsertOwn, upsertCat, deleteCat, catMap } = require(path.join(ROOT, 'egna.js'));
const FIX = require(path.join(ROOT, 'test/fixture-bank.js'));
for (const c of Object.values(FIX.cats)) CONTENT.add(c.sv);
for (const q of FIX.questions) for (const x of [q.q, q.a]) CONTENT.add(x);
const OWN_TEXT = ['Egen geofråga', 'Eget svar', 'Kopia av svaret', 'MUS SVAR 11', 'Halvfärdig'];
// Own categories: the names are content. Kategori B has no English, so the Swedish name also shows in English mode.
['Kategori A', 'Kategori B', 'Omdöpt B', 'Testkategori', 'GEOGRAFI'].forEach((x) => CONTENT.add(x));
OWN_TEXT.forEach((x) => CONTENT.add(x));
function ownSetup() {
  let own = [], n = 0, k = 0, list = [];
  const catOpts = { base: FIX.cats, newId: () => `egen-kat-${(++k).toString(16)}` };
  list = upsertCat(list, { sv: 'Kategori A', en: 'Category A' }, catOpts).cats;
  list = upsertCat(list, { sv: 'Kategori B' }, catOpts).cats;
  const opts = { cats: catMap(FIX.cats, list), base: FIX.questions, newId: () => `egen-s${++n}` };
  // The own geography questions are also in the own category Kategori A, which then has a question at every level.
  for (let level = 1; level <= 5; level++) own = upsertOwn(own, { cats: ['geo', 'egen-kat-1'], level, tag: 'alla', q: `${OWN_TEXT[0]} ${level}`, a: `${OWN_TEXT[1]} ${level}` }, opts).own;
  const bank = { cats: opts.cats, questions: [...FIX.questions, ...own] };
  const g = createGame({ boards: BOARDS, bank, rand: () => 0.3, randInt: () => 0, newId: () => 'p', isOnline: () => true, onChange: () => {} });
  const S = g.state(); ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h';
  // Like the server: the GET replies and the actions.
  const route = (u, b) => {
    if (!b && u === '/api/kategorier') return { seq: S.seq, phase: S.phase, cats: catCounts({ bank, history: { round: 0, used: {}, stats: {} } }), own: own.length };
    if (!b && u === '/api/egna') return { cats: bank.cats, ownCats: list, maxCats: 200, own, bank: FIX.questions, max: 2000, curated: [] };
    if (u === '/api/egna/kategori' || u === '/api/egna/kategori/delete') {
      const r = u.endsWith('delete') ? deleteCat(list, b.id, own) : upsertCat(list, b, catOpts);
      if (r.error) return r;
      list = r.cats; bank.cats = catMap(FIX.cats, list); opts.cats = bank.cats; g.bankChanged();
      return r.category ? { ok: true, category: r.category } : { ok: true };
    }
    if (u === '/api/action') { const ok = g.act({ tv: true }, b); return ok && b.type === 'build' && S.notice ? { ok, notice: S.notice } : { ok }; }
    if (u === '/api/egna/delete') { own = own.filter((q) => q.id !== b.id); bank.questions = [...FIX.questions, ...own]; return { ok: true }; }
    if (u === '/api/egna') { const r = upsertOwn(own, b, opts); if (r.error) return r; own = r.own; bank.questions = [...FIX.questions, ...own]; return { ok: true, question: r.question, same: r.same }; }
    return { ok: false };
  };
  return { g, S, route, own: () => own, list: () => list };
}
const find = (pg, pred) => pg.app.all().find(pred);
const btn = (pg, label) => find(pg, (e) => e.tag === 'button' && e.textContent.replace(/\s+/g, ' ').replace(' )', ')').replace('( ', '(').trim() === label);
async function pickerPage(lang) {
  const en = lang === 'en', X = ownSetup();
  const pg = page('kategorier.js', 'desk', lang, '/tv/kategorier', X.route);
  await sleep(5);
  console.log(`\nPICKER ${lang}: ${pg.text()}`.slice(0, 600));
  expect(pg, 'PICKER', 'start', en ? /Choose categories/ : /Välj kategorier/, en ? /Geography/ : /Geografi/, en ? /Every level covered/ : /Alla nivåer finns/,
    en ? /Empty category.*Missing 100, 200, 300, 400, 500/ : /Tom kategori.*Saknar 100, 200, 300, 400, 500/, en ? /Empty slot/ : /Tom plats/, en ? /Only my own questions \(5\)/ : /Bara egna frågor \(5\)/);
  // Own categories show the Egen/Own mark and counts per level, like the others.
  expect(pg, 'PICKER', 'own categories', en ? /Category A Own Kategori A 1 1 1 1 1 Every level covered, 5 questions/ : /Kategori A Egen Category A 1 1 1 1 1 Alla nivåer finns, 5 frågor/,
    en ? /Kategori B Own 0 0 0 0 0 Missing 100, 200, 300, 400, 500/ : /Kategori B Egen 0 0 0 0 0 Saknar 100, 200, 300, 400, 500/);
  if (pg.app.querySelectorAll('.ownmark').length !== 2) fail('the picker does not mark the own categories', { expected: 2, actual: pg.app.querySelectorAll('.ownmark').length });
  if (en) { checked++; leftovers(pg, 'PICKER', 'start'); }
  // Search and pick with Enter, click a category in the list, fill the rest at random.
  const search = find(pg, (e) => e.tag === 'input');
  search.listeners.input[0]({ target: { value: 'mus' } });
  if (pg.app.querySelectorAll('.cat').filter((e) => e.tag === 'button').length !== 1) fail('the search does not filter', { expected: 1, actual: pg.app.querySelectorAll('.cat').filter((e) => e.tag === 'button').map((e) => e.textContent) });
  search.listeners.keydown[0]({ key: 'Enter' });
  const geo = find(pg, (e) => e.tag === 'button' && e.className.startsWith('cat') && /Geogra/.test(e.textContent));
  geo.click();
  expect(pg, 'PICKER', 'two picked', en ? /Remove|Music.*Geography/ : /Musik.*Geografi/, en ? /2 of 6 categories/ : /2 av 6 kategorier/);
  btn(pg, en ? 'Random for the rest' : 'Slumpa resten').click();
  const slots = pg.app.querySelectorAll('.take');
  if (slots.length !== 6) fail('Fill the rest gave the wrong number of slots', { expected: 6, actual: slots.length });
  if (en) { checked++; leftovers(pg, 'PICKER', 'six picked'); }
  // Remove one, move one up.
  slots[5].click();
  find(pg, (e) => e.className === 'up').click();
  if (pg.app.querySelectorAll('.take').length !== 5) fail('a slot could not be removed', { expected: 5, actual: pg.app.querySelectorAll('.take').length });
  // Own questions only and a category without own questions: the game's message shows, the page stays.
  btn(pg, en ? 'Clear' : 'Töm').click();
  btn(pg, en ? 'Only my own questions (5)' : 'Bara egna frågor (5)').click();
  find(pg, (e) => e.tag === 'button' && e.className.startsWith('cat') && /Musik|Music/.test(e.textContent)).click();
  btn(pg, en ? 'Create round' : 'Skapa omgång').click();
  await sleep(5);
  expect(pg, 'PICKER', 'error', en ? /Could not fill Music \(missing 100, 200, 300, 400, 500\)/ : /Det gick inte att fylla Musik \(saknar 100, 200, 300, 400, 500\)/);
  if (pg.ctx.location.href) { console.log('FAIL: the picker went to the lobby despite the error'); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'PICKER', 'error'); }
  // Fill the rest with own questions only: only the own category Kategori A has own questions at every level, and geo (the same questions).
  btn(pg, en ? 'Clear' : 'Töm').click();
  btn(pg, en ? 'Random for the rest' : 'Slumpa resten').click();
  const picked = pg.app.querySelectorAll('.take').map((e) => e.textContent);
  if (picked.length !== 2 || !picked.some((x) => (en ? /^Category A Own/ : /^Kategori A Egen/).test(x))) { console.log(`FAIL: Fill the rest with own questions only: ${picked.join(' | ')}`); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'PICKER', 'own category chosen'); }
  // The own category Kategori A with own questions works: the round is made and the page goes to the lobby.
  btn(pg, en ? 'Clear' : 'Töm').click();
  find(pg, (e) => e.tag === 'button' && e.className.startsWith('cat') && /Kategori A/.test(e.textContent)).click();
  btn(pg, en ? 'Create round' : 'Skapa omgång').click();
  await sleep(5);
  if (pg.ctx.location.href !== '/tv' || !X.S.rnd || X.S.rnd.categories[0].cat !== 'egen-kat-1' || !X.S.rnd.categories[0].clues.every((id) => /^egen-/.test(id))) { console.log(`FAIL: the round was not made (${pg.ctx.location.href}, ${pg.text().slice(-200)})`); process.exitCode = 1; }
  // The TV lobby has the links to the pages.
  const tv = page('tv.js', 'tv', lang);
  tv.feed(X.g.view({ tv: true }));
  expect(tv, 'TV', 'lobby with a chosen round', en ? /Round: Custom round/ : /Omgång: Vald omgång/);
  if (en) CONTENT.add('Vald omgång');
  // The links to the picker and the editor are in the Make your own row.
  expect(tv, 'TV', 'lobby med vald omgång, länkar', en ? /Choose categories My questions/ : /Välj kategorier Egna frågor/);
  if (!tv.app.all().some((e) => e.tag === 'a' && e.attrs.href === '/tv/kategorier') || !tv.app.all().some((e) => e.tag === 'a' && e.attrs.href === '/tv/egna')) { console.log('FAIL: the lobby is missing the links'); process.exitCode = 1; }
  if (en) { checked++; leftovers(tv, 'TV', 'lobby with a chosen round'); }
}
async function editorPage(lang) {
  const en = lang === 'en', X = ownSetup();
  const pg = page('egna.js', 'desk', lang, '/tv/egna', X.route);
  await sleep(5);
  console.log(`\nEDITOR ${lang}: ${pg.text()}`.slice(0, 600));
  expect(pg, 'EDITOR', 'start', en ? /My questions/ : /Egna frågor/, en ? /Your questions \(5 of at most 2000\)/ : /Dina frågor \(5 av högst 2000\)/, /Egen geofråga 1/,
    en ? /Questions in the bank \(read only\)/ : /Frågor i banken \(kan inte ändras här\)/, en ? /Showing 60 of 77/ : /Visar 60 av 77/,
    en ? /New question.*Categories \(one or more\)/ : /Ny fråga.*Kategorier \(en eller flera\)/, en ? /English \(optional\)/ : /Engelska \(valfritt\)/);
  // Own categories: the list, how many questions use them, and the Egen/Own mark at the checkboxes.
  expect(pg, 'EDITOR', 'categories', en ? /My categories \(2 of at most 200\)/ : /Egna kategorier \(2 av högst 200\)/,
    en ? /Category A Kategori A 5 questions Rename Delete/ : /Kategori A Category A 5 frågor Byt namn Ta bort/, en ? /Kategori B No questions yet/ : /Kategori B Inga frågor än/,
    en ? /A category can only be deleted when no question uses it/ : /En kategori kan bara tas bort när ingen fråga använder den/,
    en ? /Category A Own/ : /Kategori A Egen/, en ? /Geography, Category A/ : /Geografi, Kategori A/);
  const boxes = pg.app.querySelectorAll('.box');
  if (boxes.filter((e) => e.className.includes('own')).length !== 2 || boxes.length !== Object.keys(FIX.cats).length + 2) { console.log('FAIL: the checkboxes are missing the own categories'); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'EDITOR', 'start'); }
  const catIn = (label) => find(pg, (e) => e.tag === 'input' && e.attrs.placeholder === label);
  const write = (el, v) => { el.value = v; (el.listeners.input || []).forEach((f) => f({ target: el })); };
  const rowOf = (name) => find(pg, (e) => e.tag === 'li' && e.className.startsWith('owncat') && e.kids[0].kids[0] && e.kids[0].kids[0].textContent === name);
  const rowBtn = (name, label) => rowOf(name).kids.find((e) => e.tag === 'button' && e.textContent === label);
  // Add one, with English. It becomes a checkbox in the form at once.
  write(catIn(en ? 'Category name' : 'Namn på kategorin'), 'Testkategori');
  write(catIn(en ? 'Name in English (optional)' : 'Namn på engelska (valfritt)'), 'Test category');
  btn(pg, en ? 'Add category' : 'Lägg till kategori').click();
  await sleep(5);
  expect(pg, 'EDITOR', 'new category', en ? /My categories \(3 of/ : /Egna kategorier \(3 av/, en ? /The category is saved\./ : /Kategorin är sparad\./, en ? /Test category Testkategori/ : /Testkategori Test category/);
  if (!X.list().some((c) => c.sv === 'Testkategori' && c.en === 'Test category') || !find(pg, (e) => e.tag === 'input' && e.attrs.type === 'checkbox' && e.attrs.value === 'egen-kat-3')) { console.log('FAIL: the category was not saved'); process.exitCode = 1; }
  // The same name as a category in the bank: the server's error shows.
  write(catIn(en ? 'Category name' : 'Namn på kategorin'), 'GEOGRAFI');
  btn(pg, en ? 'Add category' : 'Lägg till kategori').click();
  await sleep(5);
  expect(pg, 'EDITOR', 'duplicate', en ? /There is already a category called GEOGRAFI/ : /Det finns redan en kategori som heter GEOGRAFI/);
  if (en) { checked++; leftovers(pg, 'EDITOR', 'categories'); }
  // Rename.
  rowBtn('Kategori B', en ? 'Rename' : 'Byt namn').click();
  if (catIn(en ? 'Category name' : 'Namn på kategorin').value !== 'Kategori B') { console.log('FAIL: the name field was not filled in'); process.exitCode = 1; }
  write(catIn(en ? 'Category name' : 'Namn på kategorin'), 'Omdöpt B');
  btn(pg, en ? 'Save the name' : 'Spara namnet').click();
  await sleep(5);
  if (!X.list().some((c) => c.sv === 'Omdöpt B') || !rowOf('Omdöpt B')) { console.log('FAIL: the name was not changed'); process.exitCode = 1; }
  // Kategori A is in use: the button is disabled, and the server refuses even if it is pressed.
  const fam = en ? 'Category A' : 'Kategori A', famDel = rowBtn(fam, en ? 'Delete' : 'Ta bort');
  if (!famDel.attrs.disabled) { console.log('FAIL: delete is not disabled for a category in use'); process.exitCode = 1; }
  famDel.click(); rowBtn(fam, en ? 'Sure?' : 'Säker?').click();
  await sleep(5);
  expect(pg, 'EDITOR', 'in use', en ? /The category is used by 5 questions\. Move them/ : /Kategorin används av 5 frågor\. Flytta dem/);
  if (!X.list().some((c) => c.sv === 'Kategori A')) { console.log('FAIL: a category in use was deleted'); process.exitCode = 1; }
  // Omdöpt B is not in use: two presses delete it.
  rowBtn('Omdöpt B', en ? 'Delete' : 'Ta bort').click();
  rowBtn('Omdöpt B', en ? 'Sure?' : 'Säker?').click();
  await sleep(5);
  expect(pg, 'EDITOR', 'category deleted', en ? /The category is deleted\./ : /Kategorin är borttagen\./, en ? /My categories \(2 of/ : /Egna kategorier \(2 av/);
  if (X.list().some((c) => c.sv === 'Omdöpt B') || rowOf('Omdöpt B')) { console.log('FAIL: the category was not deleted'); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'EDITOR', 'category deleted'); }
  // Fill in a new question with an answer that already exists: the warning shows at once.
  const field = (label) => { const l = find(pg, (e) => e.tag === 'label' && e.kids[0] && e.kids[0].textContent === label); return l.kids[1]; };
  const type = (el, v) => { el.value = v; (el.listeners.input || []).forEach((f) => f({ target: el })); };
  find(pg, (e) => e.tag === 'input' && e.attrs.type === 'checkbox' && e.attrs.value === 'mus').checked = true;
  type(field(en ? 'Question' : 'Fråga'), 'Kopia av svaret?');
  type(field(en ? 'Answer' : 'Svar'), 'MUS SVAR 11');
  expect(pg, 'EDITOR', 'same answer', en ? /The answer already exists in the bank: "mus fråga 11" \(mus-11\)/ : /Svaret finns redan i banken: "mus fråga 11" \(mus-11\)/);
  btn(pg, en ? 'Save' : 'Spara').click();
  await sleep(5);
  expect(pg, 'EDITOR', 'saved', en ? /Saved\. The answer already exists in the bank: mus-11/ : /Sparat\. Svaret finns redan i banken: mus-11/, en ? /Edit question egen-s6/ : /Ändra fråga egen-s6/,
    en ? /Your questions \(6 of/ : /Dina frågor \(6 av/);
  const saved = X.own().find((q) => q.id === 'egen-s6');
  if (!saved || saved.cats.join() !== 'mus' || saved.level !== 1 || saved.tags.join() !== 'alla,egen') { console.log(`FAIL: saved question ${JSON.stringify(saved)}`); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'EDITOR', 'saved'); }
  // Switch language midway: what was typed stays.
  type(field(en ? 'Fact shown afterwards' : 'Fakta som visas efteråt'), 'Halvfärdig');
  find(pg, (e) => e.className === 'lang').click();
  const kept = find(pg, (e) => e.tag === 'textarea' && e.value === 'Halvfärdig');
  if (!kept) { console.log('FAIL: the language switch lost what was typed'); process.exitCode = 1; }
  find(pg, (e) => e.className === 'lang').click();
  // Delete, in two steps.
  const del = btn(pg, en ? 'Delete the question' : 'Ta bort frågan');
  del.listeners.click[0]({ target: del });
  del.listeners.click[0]({ target: del });
  await sleep(5);
  expect(pg, 'EDITOR', 'deleted', en ? /Deleted\./ : /Borttagen\./, en ? /Your questions \(5 of/ : /Dina frågor \(5 av/);
  if (X.own().some((q) => q.id === 'egen-s6')) { console.log('FAIL: the question was not deleted'); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'EDITOR', 'deleted'); }
}
// Saved rounds: the save button in the lobby, the dialog with the list, rename, choose, delete. Like the server, with saved.js.
const SV = require(path.join(ROOT, 'saved.js'));
['Julafton', 'julafton', 'Nyår', 'Testomgång', 'Testkategori'].forEach((x) => CONTENT.add(x));
async function savedModal(lang) {
  const en = lang === 'en';
  let n = 0, k = 0, list = [], own = [], ownCats = [], q = 0;
  const bank = require(path.join(ROOT, 'test/fixture-bank.js'));
  const g = createGame({ boards: BOARDS, bank, rand: () => 0.5, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
  const S = g.state(); ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h';
  const route = (u, b) => {
    if (!b && u === '/api/sparade') return { saved: SV.summary(list), max: SV.MAX_SAVED, maxName: SV.MAX_SAVED_NAME, phase: S.phase };
    if (u === '/api/action') return { ok: g.act({ tv: true }, b) };
    if (u === '/api/sparade/start') { const e = list.find((x) => x.id === b.id); const r = g.useSaved(e); return r.error ? r : { ok: true }; }
    // Import, like the server: saved.js does the work.
    if (u === '/api/sparade/import') {
      const r = SV.importRound(b, { base: bank.questions, baseCats: bank.cats, own, ownCats, saved: list, history: { round: 0, used: {}, stats: {} }, rand: () => 0.5,
        newQid: () => `egen-i${++q}`, newCatId: () => `egen-kat-${(++q).toString(16)}`, newId: () => `sparad-${String(++k).padStart(10, '0')}` });
      if (r.error) return r;
      ({ list, own, ownCats } = r);
      return { ok: true, saved: SV.summary([r.entry])[0], added: r.added, reused: r.reused, swapped: r.swapped, dropped: r.dropped };
    }
    const r = u === '/api/sparade' ? SV.addSaved(list, { name: b.name, board: S.rnd }, { newId: () => `sparad-${String(++k).padStart(10, '0')}` })
      : u === '/api/sparade/rename' ? SV.renameSaved(list, b.id, b.name) : SV.deleteSaved(list, b.id);
    if (r.error) return r;
    list = r.list;
    if (u === '/api/sparade') g.markSaved(r.entry.id, r.entry.name);
    else if (u === '/api/sparade/rename') g.markSaved(r.entry.id, r.entry.name, r.entry.id);
    else g.markSaved(null, null, b.id);
    return { ok: true };
  };
  const tv = page('tv.js', 'tv', lang, '/', route);
  const feed = () => tv.feed(g.view({ tv: true }));
  const mbtn = (label) => tv.modal.all().find((e) => e.tag === 'button' && e.textContent.trim() === label);
  const lbtn = (label) => tv.app.all().find((e) => e.tag === 'button' && e.textContent.trim() === label);
  // Saved rounds is reached from the Make your own row.
  const savedBtn = () => lbtn(en ? 'Saved rounds' : 'Sparade omgångar');
  const type = (v) => { const i = tv.modal.querySelector('input'); i.value = v; i.listeners.input[0]({ target: i }); };
  const submit = () => tv.modal.all().find((e) => e.tag === 'form').listeners.submit[0]({ preventDefault() {} });
  const say = (where) => { console.log(`SAVED ROUNDS ${lang} ${where}: ${tv.text()}`.slice(0, 500)); if (en) { checked++; leftovers(tv, 'TV', `saved rounds ${where}`); } };
  // A curated round is chosen: only the Saved rounds button, no save button.
  feed();
  expect(tv, 'TV', 'lobby', en ? /Saved rounds/ : /Sparade omgångar/);
  if (lbtn(en ? 'Save round' : 'Spara omgången')) { console.log('FAIL: the save button shows for a round from questions.js'); process.exitCode = 1; }
  // Empty list.
  savedBtn().click(); await sleep(5);
  expect(tv, 'TV', 'empty list', en ? /Saved rounds \(0 of at most 200\)/ : /Sparade omgångar \(0 av högst 200\)/, en ? /No saved rounds yet/ : /Inga sparade omgångar än/);
  say('empty list');
  mbtn(en ? 'Close' : 'Stäng').click();
  if (tv.modal.kids.length || !tv.modal.hidden) { console.log('FAIL: the dialog did not close'); process.exitCode = 1; }
  // Roll: the save button shows. Save as Julafton.
  g.act({ tv: true }, { type: 'random', seq: S.seq }); feed();
  lbtn(en ? 'Save round' : 'Spara omgången').click();
  expect(tv, 'TV', 'save', en ? /Name of the round/ : /Namn på omgången/);
  say('save');
  // An empty name gives an error in the dialog.
  type('  '); submit(); await sleep(5);
  expect(tv, 'TV', 'empty name', en ? /Write a name for the round/ : /Skriv ett namn på omgången/);
  type('Julafton'); submit(); await sleep(5);
  if (tv.modal.kids.length || list.length !== 1 || S.rnd.saved !== list[0].id || S.rnd.name !== 'Julafton') { console.log(`FAIL: not saved: ${JSON.stringify(list)} ${JSON.stringify(S.rnd && S.rnd.name)}`); process.exitCode = 1; }
  feed();
  expect(tv, 'TV', 'saved, in the lobby', en ? /Start Julafton with the rules/ : /Starta Julafton med genomgång/);
  if (lbtn(en ? 'Save round' : 'Spara omgången')) { console.log('FAIL: the save button shows for a round that is already saved'); process.exitCode = 1; }
  say('saved, in the lobby');
  // A new random round with the same name (other letter case) is refused.
  g.act({ tv: true }, { type: 'random', seq: S.seq }); feed();
  lbtn(en ? 'Save round' : 'Spara omgången').click(); type('julafton'); submit(); await sleep(5);
  expect(tv, 'TV', 'same name', en ? /There is already a saved round called julafton/ : /Det finns redan en sparad omgång som heter julafton/);
  mbtn(en ? 'Cancel' : 'Avbryt').click();
  // The list: name, categories, the buttons.
  savedBtn().click(); await sleep(5);
  expect(tv, 'TV', 'list', en ? /Saved rounds \(1 of at most 200\)/ : /Sparade omgångar \(1 av högst 200\)/, /Julafton/, en ? /Geography/ : /Geografi/,
    en ? /saved \d/ : /sparad \d/, en ? /Choose Rename Export Delete/ : /Välj Byt namn Exportera Ta bort/, en ? /Import Close/ : /Importera Stäng/,
    en ? /Export saves the round as a file/ : /Exportera sparar omgången som en fil/);
  // Export is a link that downloads the file from the server.
  const exp = tv.modal.all().find((e) => e.tag === 'a' && e.textContent.trim() === (en ? 'Export' : 'Exportera'));
  if (!exp || exp.attrs.href !== `/api/sparade/export?id=${list[0].id}` || exp.attrs.download !== '') { console.log(`FAIL: the export link: ${JSON.stringify(exp && exp.attrs)}`); process.exitCode = 1; }
  say('list');
  // Rename.
  mbtn(en ? 'Rename' : 'Byt namn').click();
  if (tv.modal.querySelector('input').value !== 'Julafton') { console.log('FAIL: the name field was not filled in'); process.exitCode = 1; }
  say('rename');
  type('Nyår'); submit(); await sleep(5);
  expect(tv, 'TV', 'new name', /Nyår/, en ? /The name is changed\./ : /Namnet är bytt\./);
  if (list[0].name !== 'Nyår') fail('the name was not changed', { expected: 'Nyår', actual: list[0].name });
  // Choose: the saved round becomes the chosen one in the lobby, like a random round.
  mbtn(en ? 'Choose' : 'Välj').click(); await sleep(5);
  if (tv.modal.kids.length || S.rnd.saved !== list[0].id || S.board !== BOARDS.length || S.rnd.name !== 'Nyår') { console.log('FAIL: the saved round was not chosen'); process.exitCode = 1; }
  feed();
  expect(tv, 'TV', 'chosen', en ? /Start Nyår with the rules/ : /Starta Nyår med genomgång/);
  // Delete, in two steps. The round stays in the lobby and can be saved again.
  savedBtn().click(); await sleep(5);
  mbtn(en ? 'Delete' : 'Ta bort').click();
  expect(tv, 'TV', 'sure', en ? /Sure\?/ : /Säker\?/);
  mbtn(en ? 'Sure?' : 'Säker?').click(); await sleep(5);
  expect(tv, 'TV', 'deleted', en ? /The round is deleted\./ : /Omgången är borttagen\./, en ? /No saved rounds yet/ : /Inga sparade omgångar än/);
  say('deleted');
  if (list.length || S.rnd.saved) { console.log('FAIL: the round was not deleted'); process.exitCode = 1; }
  feed();
  if (!lbtn(en ? 'Save round' : 'Spara omgången')) { console.log('FAIL: the save button did not come back'); process.exitCode = 1; }
  // Import a file: a round with an own question in an own category and a bank question that doesn't exist here.
  const pickFile = async (text, size = text.length) => {
    mbtn(en ? 'Import' : 'Importera').click();
    const input = tv.modal.all().find((e) => e.tag === 'input' && e.attrs.type === 'file');
    if (!input || input.attrs.accept !== '.json,application/json') { console.log('FAIL: no file field'); process.exitCode = 1; return; }
    input.files = [{ size, text: async () => text }];
    input.listeners.change[0]({ target: input });
    await sleep(5);
  };
  const mine = { id: 'egen-k1', kind: 'clue', cats: ['egen-kat-9'], tags: ['alla', 'egen'], level: 1, q: 'Vem kom sist?', a: 'Testsvar' };
  const shared = SV.exportRound({ name: 'Testomgång', board: { categories: [{ name: 'Testkategori', cat: 'egen-kat-9', clues: ['egen-k1', 'mus-21', 'mus-31', 'mus-41', 'finns-inte'] }], final: 'fin-1', tiebreak: [] } },
    { own: [mine], ownCats: [{ id: 'egen-kat-9', sv: 'Testkategori' }] });
  await pickFile(JSON.stringify(shared));
  expect(tv, 'TV', 'imported', en ? /The round Testomgång is imported\. One question of your own was added\. One question was not in your version of the game/ : /Omgången Testomgång är importerad\. En egen fråga lades till\. En fråga fanns inte i din version av spelet/,
    en ? /Saved rounds \(1 of at most 200\)/ : /Sparade omgångar \(1 av högst 200\)/, /Testomgång/, /Testkategori/);
  say('imported');
  if (list.length !== 1 || own.length !== 1 || own[0].q !== mine.q || ownCats.length !== 1 || list[0].board.categories[0].clues[0] !== own[0].id) { console.log(`FAIL: the import was not saved: ${JSON.stringify({ list, own })}`); process.exitCode = 1; }
  // The same file again: the question is reused, and the name gets a number.
  await pickFile(JSON.stringify(shared));
  expect(tv, 'TV', 'imported again', /Testomgång \(2\)/);
  if (own.length !== 1 || list.length !== 2) fail('the second import made a copy of the question', { expected: { own: 1, list: 2 }, actual: { own: own.length, list: list.length } });
  // Errors: not JSON, another kind of file, too big, and an error from the server.
  await pickFile('{ inte json');
  expect(tv, 'TV', 'not json', en ? /The file is not a Frågekampen round\./ : /Filen är inte en omgång från Frågekampen\./);
  say('not json');
  await pickFile('{"format":"annat"}');
  expect(tv, 'TV', 'another file', en ? /The file is not a Frågekampen round\./ : /Filen är inte en omgång från Frågekampen\./);
  await pickFile('{}', 300 * 1024);
  expect(tv, 'TV', 'too big', en ? /The file is too big to be a round\./ : /Filen är för stor för att vara en omgång\./);
  say('too big');
  await pickFile(JSON.stringify({ ...shared, v: 2 }));
  expect(tv, 'TV', 'newer', en ? /The file comes from a newer version of Frågekampen/ : /Filen kommer från en nyare version av Frågekampen/);
  say('newer');
  if (list.length !== 2) fail('a broken file changed the list', { expected: 2, actual: list.map((x) => x.name) });
  // The dialog closes when the game leaves the lobby.
  g.act({ tv: true }, { type: 'start', seq: S.seq }); feed();
  if (tv.modal.kids.length) { console.log('FAIL: the dialog is still open after the start'); process.exitCode = 1; }
}
(async () => {
  for (const lang of ['sv', 'en']) await savedModal(lang);
  for (const lang of ['sv', 'en']) { await pickerPage(lang); await editorPage(lang); }
  randomLobby('sv');
  randomLobby('en');
  for (const lang of ['sv', 'en']) await quitLobby(lang);
  for (const lang of ['sv', 'en']) await lobbyPopups(lang);
  await flow('sv', 1);
  await flow('sv', 0);
  await flow('en', 0);
  await flow('en', 1);
  switchMidBet();
  for (const lang of ['sv', 'en']) {
    endScreen(lang, [1200, 300, 0], 'all positive');
    endScreen(lang, [800, -300, 0, -1200, 150], 'mixed');
    endScreen(lang, [-200, -500, -100], 'all negative');
    endScreen(lang, [-400, -400, 700], 'two lowest');
  }
  console.log(`\nChecked ${checked} English views. ${process.exitCode ? 'FAILURES FOUND' : 'No failures.'}`);
})();

