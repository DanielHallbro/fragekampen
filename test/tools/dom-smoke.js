'use strict';
// Kör tv.js och player.js mot en låtsas-DOM och riktiga vyer från game.js.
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
  click() { (this.listeners.click || []).forEach((f) => f({ detail: 0, preventDefault() {} })); }
}
// route: skickar mobilens anrop vidare till spelet, så att tryck och klocksynk går hela vägen.
function page(file, cls, lang = 'sv', pathname = '/', route) {
  const body = new El('body'); body.root = true;
  const appEl = new El('main'); appEl.className = 'app'; const bar = new El('footer'); bar.className = 'bar'; const off = new El('div'); off.className = 'offline';
  body.append(appEl, bar, off);
  let es = null; const posts = [];
  const ctx = {
    document: { createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), addEventListener() {}, hidden: false, querySelector: (s) => (s.endsWith('.app') ? appEl : s.endsWith('.bar') ? bar : s.endsWith('.offline') ? off : body.querySelector(s)), documentElement: {} },
    location: { pathname }, history: { replaceState() {} }, navigator: {}, localStorage: { getItem: (k) => (k === 'sprak' && lang === 'en' ? 'en' : null), setItem() {} },
    EventSource: class { constructor() { es = this; this.listeners = {}; } addEventListener(t, f) { this.listeners[t] = f; } close() {} },
    fetch: async (u, o) => { const b = JSON.parse(o.body); posts.push({ url: u, ...b }); const r = route ? route(u, b) : { ok: true }; return { json: async () => r }; },
    setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, Date, Math, JSON, String, Number, Object, Array, Set, Map, console, Promise,
    matchMedia: () => ({ matches: false }), performance: { now: () => 0 }, requestAnimationFrame() {}, AudioContext: class {},
    qrcode: () => ({ addData() {}, make() {}, getModuleCount: () => 21, isDark: () => false }), createMusic: () => () => {},
  };
  vm.createContext(ctx);
  for (const f of ['common.js', ...(cls === 'tv' ? ['music.js'] : []), file]) vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), ctx, { filename: f });
  const labels = () => [...appEl.all(), ...bar.all()].map((e) => e.attrs['aria-label']).filter(Boolean).join(' | ');
  // Ett tryck på den stora knappen, som med ett finger.
  const tap = () => { const b = appEl.all().find((e) => e.className.split(' ').includes('buzz')); (b.listeners.pointerdown || []).forEach((f) => f({ preventDefault() {}, timeStamp: 0 })); };
  return { tap, feed: (v) => es.onmessage({ data: JSON.stringify(v) }), text: () => appEl.textContent.replace(/\s+/g, ' ') + ' || ' + bar.textContent.replace(/\s+/g, ' '), labels, app: appEl, bar, off, posts, ctx };
}
// Svenska som får synas i engelskt läge: namn, skrivna svar och frågor som saknar engelska.
// Språkknappen i engelskt läge heter "Svenska" och har en svensk etikett, med flit.
const { PRACTICE, TIEBREAK } = require(path.join(ROOT, 'game.js'));
const CONTENT = new Set(['Anna', 'Bert', 'Cilla', 'Slutsvar ett', 'Gissning', 'Mellandagskampen', 'Byt språk till svenska', PRACTICE.cat, PRACTICE.q, PRACTICE.fact]);
// Namnet på den slumpade omgången är innehåll, som omgångarnas namn. TV:n på engelska visar det svenska smått.
CONTENT.add(require(path.join(ROOT, 'bank.js')).RANDOM_NAME.name);
for (const x of TIEBREAK) for (const y of [x.q, x.a, x.fact, ...[].concat(x.accept || [])]) CONTENT.add(y);
for (const b of BOARDS) {
  CONTENT.add(b.name);
  for (const c of b.categories) { CONTENT.add(c.name); for (const k of c.clues) for (const x of [k.q, k.a, k.fact, ...[].concat(k.accept || [])]) if (x) CONTENT.add(x); }
  const f = b.final; for (const x of [f.cat, f.q, f.a, f.fact, ...[].concat(f.accept || [])]) if (x) CONTENT.add(x);
}
const SV_WORDS = /\b(och|är|du|ni|på|med|till|frågan|fråga|poäng|värd|värden|nästa|rätt|fel|svar|svaret|spelare|visa|satsa|satsat|inget|slut|tryck|vänta|omgång|övning|genomgång|mobilen|spelet|börja|kvar|sek)\b/iu;
let svT = null;
// Engelskt innehåll som TV:n på svenska inte ska visa. Mobilerna visar alltid det andra språket smått.
const EN_CONTENT = ['Round 1', 'Geography', 'G1 question', 'G1 answer', 'G1 fact', 'Christmas', 'Final question one', 'Final answer one', 'Fun fact', PRACTICE.q_en, PRACTICE.fact_en,
  ...TIEBREAK.map((x) => x.q_en), 'Tiebreaker', 'DOUBLE POINTS'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Väntar tills spelet är i ett visst läge, högst en stund.
async function until(S, phase) { for (let i = 0; i < 100 && S.phase !== phase; i++) await sleep(10); if (S.phase !== phase) { console.log(`!! fastnade, väntade på ${phase} men är i ${S.phase}`); process.exitCode = 1; } }
// Krav på texten som visas: varje mönster ska finnas.
function expect(pg, who, where, ...want) {
  const txt = pg.text();
  for (const w of want) if (!w.test(txt)) { console.log(`!! ${who} ${where}: saknar ${w} i: ${txt.slice(0, 300)}`); process.exitCode = 1; }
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
  for (const x of svT) if (txt.includes(x) && x !== T.lang.en) bad.push(x);
  if (bad.length) { console.log(`!! SVENSKA i engelskt läge, ${who} ${where}: ${[...new Set(bad)].join(', ')}`); process.exitCode = 1; }
  return bad.length;
}
let checked = 0;
async function flow(lang, board) {
  console.log(`\n##### SPRÅK ${lang}, omgång ${board + 1}`);
  const off = new Set();
  let n = 0, ahead = 0;
  // Kort nedräkning så att flödet kan vänta på riktiga timers.
  const g = createGame({ boards: BOARDS, randInt: () => 0, newId: () => `p${++n}`, isOnline: (id) => !off.has(id), onChange: () => {}, countdownMs: 40 });
  const S = g.state();
  const ids = ['Anna', 'Bert', 'Cilla'].map((x) => g.join(x).id);
  S.host = 'h';
  const route = (who) => (u, b) => (u === '/api/time' ? { now: Date.now() + ahead } : { ok: g.act(who, b) });
  const tv = page('tv.js', 'tv', lang, '/', route({ tv: true })), host = page('player.js', 'phone', lang, '/', route({ host: true })), pl = page('player.js', 'phone', lang, '/', route({ pid: ids[0] }));
  const cl = page('player.js', 'phone', lang, '/', route({ pid: ids[2] }));
  // ahead: låtsas att klockan har gått så här långt, för svarstid och dubbelskylt.
  // Flyttar sidornas klocka framåt, som om tiden har gått.
  const setAhead = (ms) => { ahead = ms; for (const pg of [tv, host, pl, cl]) vm.runInContext(`clock.offset = ${ms}`, pg.ctx); };
  const views = () => [[tv, g.view({ tv: true }), 'TV'], [host, g.view({ host: true }), 'VÄRD'], [pl, g.view({ pid: ids[0] }), 'ANNA'], [cl, g.view({ pid: ids[2] }), 'CILLA']]
    .map(([pg, v, who]) => [pg, v.now ? { ...v, now: v.now + ahead } : v, who]);
  function show(label) {
    console.log(`\n=== ${S.phase} ${label || ''}`);
    for (const [pg, v, who] of views()) {
      try { pg.feed(v); console.log(`${who}: ${pg.text()}`.slice(0, 400));
      if (lang === 'sv' && who === 'TV') { const en = EN_CONTENT.filter((x) => pg.text().includes(x)); if (en.length) { console.log(`!! ENGELSKA på svensk ${who}: ${en.join(', ')}`); process.exitCode = 1; } } if (lang === 'en') checked += 1 + 0 * leftovers(pg, who, `${S.phase} ${label || ''}`); } catch (e) { console.log(`${who}: FEL ${e.stack}`); process.exitCode = 1; }
    }
  }
  const run = (type, x) => { const ok = g.act({ tv: true }, { type, seq: S.seq, ...x }); if (!ok && type !== 'fjudge') console.log('!! avvisad', type); };
  show();
  run('pick', { b: board }); show(`omgång ${board + 1} vald`);
  run('start', { intro: true }); show('bild 1');
  for (let i = 2; i <= 4; i++) { run('next'); show(`bild ${i}`); }
  run('next'); show('övningstavla');
  run('select', { practice: true }); show('övningsfråga');
  // Anna trycker för tidigt under nedräkningen, med sin riktiga knapp.
  run('open'); show();
  pl.tap(); await sleep(5); show('Anna för tidigt');
  expect(pl, 'ANNA', 'för tidigt', lang === 'en' ? /Too early!/ : /För tidigt!/);
  if (!S.clue.early.includes(ids[0])) { console.log('!! servern fick inte veta att Anna var för tidig'); process.exitCode = 1; }
  await until(S, 'open'); show('öppet, Anna spärrad');
  expect(pl, 'ANNA', 'spärrad', lang === 'en' ? /Too early!/ : /För tidigt!/);
  expect(tv, 'TV', 'öppet', lang === 'en' ? /Buzz now!/ : /Tryck nu!/);
  g.act({ pid: ids[1] }, { type: 'buzz', openAt: S.clue.openAt, pressedAt: S.clue.openAt + 240 }); show('Bert har tryckt, insamling pågår');
  await until(S, 'buzzed'); show('övning buzz');
  expect(tv, 'TV', 'svarstid', /\b15\b/);
  // Alla tider: Bert vann, Anna tryckte för tidigt och syns ändå.
  expect(tv, 'TV', 'tider', lang === 'en' ? /Bert \d\.\d\d s Fastest/ : /Bert \d,\d\d s Snabbast/, lang === 'en' ? /Anna Too early/ : /Anna För tidigt/);
  expect(pl, 'ANNA', 'för tidigt efter buzzen', lang === 'en' ? /Too early(?!!)/ : /För tidigt(?!!)/);
  if (/Du: |You: /.test(cl.text())) { console.log('!! Cilla fick en tid utan att trycka'); process.exitCode = 1; }
  if (tv.app.querySelectorAll('.race').length !== 1 || tv.app.querySelectorAll('li').filter((e) => e.className.includes('early')).length !== 1) { console.log('!! TV:n saknar listan med det för tidiga trycket'); process.exitCode = 1; }
  g.act({ host: true }, { type: 'judge', ok: false, seq: S.seq }); show('övning fel');
  await until(S, 'open');
  // Anna trycker när knappen lyser: "Tryckt!" medan servern samlar in.
  pl.feed(g.view({ pid: ids[0] })); pl.tap(); await sleep(5); show('Anna har tryckt');
  expect(pl, 'ANNA', 'tryckt', lang === 'en' ? /Buzzed!/ : /Tryckt!/);
  if (!pl.posts.some((x) => x.type === 'buzz' && Number.isFinite(x.pressedAt) && x.openAt === S.clue.openAt)) { console.log('!! trycket saknar pressedAt eller openAt'); process.exitCode = 1; }
  await until(S, 'buzzed'); show('Anna svarar');
  expect(pl, 'ANNA', 'svarar', lang === 'en' ? /Answer!/ : /Svara!/, /\b15\b/);
  // Cillas tryck kommer fram efter insamlingen: det visas men Anna svarar fortfarande.
  if (!g.act({ pid: ids[2] }, { type: 'buzz', openAt: S.clue.openAt, pressedAt: S.clue.openAt + 1 })) { console.log('!! sent tryck avvisades'); process.exitCode = 1; }
  show('Cilla sent');
  if (S.clue.buzz !== ids[0]) { console.log('!! sent tryck bytte vinnare'); process.exitCode = 1; }
  expect(pl, 'ANNA', 'egen tid', lang === 'en' ? /You: \d\.\d\d s/ : /Du: \d,\d\d s/);
  expect(cl, 'CILLA', 'egen sen tid', lang === 'en' ? /You: \d\.\d\d s/ : /Du: \d,\d\d s/);
  expect(tv, 'TV', 'ny öppning', lang === 'en' ? /Anna \d\.\d\d s Fastest/ : /Anna \d,\d\d s Snabbast/, /Cilla \d[,.]\d\d s/,
    lang === 'en' ? /Previous: Bert \d\.\d\d s · Anna Too early/ : /Förra: Bert \d,\d\d s · Anna För tidigt/);
  setAhead(ANSWER_MS + 1000); show('svarstiden ute');
  expect(tv, 'TV', 'tiden ute', lang === 'en' ? /Time's up – host decides/ : /Tiden är ute – värden avgör/);
  expect(host, 'VÄRD', 'tiden ute', lang === 'en' ? /You decide/ : /Du avgör/);
  setAhead(0);
  g.act({ host: true }, { type: 'judge', ok: true, seq: S.seq }); show('övning rätt');
  run('next'); show('på riktigt');
  run('select', { c: 0, r: 0 }); show();
  run('reveal'); show();
  run('next'); run('select', { c: 1, r: 0 }); run('reveal'); show('fråga utan engelska'); run('next');
  // Dubbla poäng: skylten först, sedan märket, och mobilerna vet om det.
  run('select', { c: 0, r: 2 }); show('dubbla, skylten');
  expect(tv, 'TV', 'dubbelskylt', lang === 'en' ? /DOUBLE POINTS!/ : /DUBBLA POÄNG!/, /600/);
  expect(pl, 'ANNA', 'dubbla', lang === 'en' ? /Double points! 600 points/ : /Dubbla poäng! 600 poäng/);
  expect(host, 'VÄRD', 'dubbla', lang === 'en' ? /Double points! 600 points/ : /Dubbla poäng! 600 poäng/);
  setAhead(3000); show('dubbla, frågan');
  expect(tv, 'TV', 'dubbelmärke', lang === 'en' ? /Double points! 600/ : /Dubbla poäng! 600/, lang === 'en' && board === 0 ? /G1 question 3/ : /(G1|H2) fråga 3/);
  setAhead(0);
  run('open'); await until(S, 'open');
  g.act({ pid: ids[1] }, { type: 'buzz' }); await until(S, 'buzzed'); off.add('host'); show('värden borta'); off.delete('host');
  g.act({ host: true }, { type: 'judge', ok: true, seq: S.seq }); run('next');
  S.players[0].score = 1200; S.players[2].score = -300;
  run('finish'); show();
  g.act({ pid: ids[0] }, { type: 'bet', amount: 700 }); show('Anna har satsat');
  // Samma seq: formuläret ska stå kvar (samma objekt).
  const before = pl.app.kids[0]; pl.feed(g.view({ pid: ids[0] })); console.log('formulär kvar:', pl.app.kids[0] === before);
  run('fq', { force: true }); show();
  g.act({ pid: ids[0] }, { type: 'answer', text: 'Slutsvar ett' }); g.act({ pid: ids[1] }, { type: 'answer', text: 'Gissning' }); show('två svar');
  run('fstop'); show();
  g.act({ host: true }, { type: 'fjudge', id: ids[0], ok: true, seq: S.seq }); g.act({ host: true }, { type: 'fjudge', id: ids[1], ok: false, seq: S.seq }); show('rättat');
  run('freveal'); show();
  for (let i = 0; i < 4; i++) { run('fnext'); show(`steg ${S.fin && S.fin.step}`); }
  // Lika poäng i toppen: skiljefråga.
  S.players[1].score = S.players[0].score;
  run('fnext'); show('skiljefråga');
  expect(tv, 'TV', 'skiljefråga', lang === 'en' ? /Tiebreaker!/ : /Skiljefråga!/, /Anna/, /Bert/);
  expect(cl, 'CILLA', 'skiljefråga', lang === 'en' ? /Only Anna and Bert are playing now/ : /Bara Anna och Bert tävlar nu/);
  run('next'); show('skiljefråga 1');
  run('open'); await until(S, 'open'); show('skiljefråga öppen');
  expect(cl, 'CILLA', 'öppen', lang === 'en' ? /Only Anna and Bert/ : /Bara Anna och Bert/);
  g.act({ pid: ids[1] }, { type: 'buzz' }); await until(S, 'buzzed'); show('Bert svarar');
  g.act({ host: true }, { type: 'judge', ok: false, seq: S.seq }); show('Bert fel, Anna får chansen');
  await until(S, 'open'); g.act({ pid: ids[0] }, { type: 'buzz' }); await until(S, 'buzzed');
  g.act({ host: true }, { type: 'judge', ok: false, seq: S.seq }); show('ingen rätt');
  expect(tv, 'TV', 'ingen rätt', lang === 'en' ? /Another tiebreaker/ : /ny skiljefråga/, new RegExp(TIEBREAK[0][lang === 'en' ? 'a_en' : 'a']));
  run('next'); show('skiljefråga 2');
  run('open'); await until(S, 'open'); g.act({ pid: ids[0] }, { type: 'buzz' }); await until(S, 'buzzed');
  g.act({ host: true }, { type: 'judge', ok: true, seq: S.seq }); show('Anna rätt');
  expect(tv, 'TV', 'Anna rätt', lang === 'en' ? /Anna wins the tiebreaker/ : /Anna vinner skiljefrågan/);
  run('next'); show('vinnare efter skiljefråga');
  expect(tv, 'TV', 'vinnare', lang === 'en' ? /Anna wins!/ : /Anna vinner!/, lang === 'en' ? /won the tiebreaker/ : /vann skiljefrågan/);
  expect(pl, 'ANNA', 'vinnare', lang === 'en' ? /1st place/ : /Plats 1/);
  run('newgame'); show();
  // Delad seger direkt från skiljefrågan.
  run('start'); run('finish'); run('fq', { force: true }); run('fstop'); run('freveal');
  for (let i = 0; i < 5; i++) run('fnext');
  show('skiljefråga igen'); run('next'); show();
  g.act({ host: true }, { type: 'tieshare', seq: S.seq }); show('delad seger');
  expect(tv, 'TV', 'delad', lang === 'en' ? /Shared win/ : /Delad seger/);
  run('newgame');
  // Gästen på anslutningssidan, och felet från servern på rätt språk.
  for (const kind of ['j', 'v']) {
    const guest = page('player.js', 'phone', lang, `/${kind}/${'a'.repeat(22)}`);
    guest.feed({ role: 'guest' });
    console.log(`GÄST ${kind}: ${guest.text()}`); if (lang === 'en') leftovers(guest, 'GÄST', kind);
  }
  const nolink = page('player.js', 'phone', lang);
  nolink.feed({ role: 'guest' });
  console.log(`GÄST utan kod: ${nolink.text()}`); if (lang === 'en') leftovers(nolink, 'GÄST', 'utan kod');
}
// Byt språk mitt i insatsen: det man skrivit ska stå kvar.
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
  console.log('\nbyt språk mitt i insatsen:', pl.app.textContent.replace(/\s+/g, ' '), '| ifyllt:', after.value, '| ny ruta:', after !== input);
  if (after.value !== '123' || !/How much do you bet/.test(pl.app.textContent)) { console.log('!! språkbytet tappade det ifyllda'); process.exitCode = 1; }
  if (leftovers(pl, 'ANNA', 'efter språkbyte')) process.exitCode = 1;
}
const { ANSWER_MS } = require(path.join(ROOT, 'game.js'));
// Slutställningen med plus och minus: staplarna går åt rätt håll från samma nollinje.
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
  if (S.phase !== 'end') { console.log(`!! ${label}: kom inte till slutet (${S.phase})`); process.exitCode = 1; return; }
  const tv = page('tv.js', 'tv', lang);
  try { tv.feed(g.view({ tv: true })); } catch (e) { console.log(`!! ${label}: FEL ${e.stack}`); process.exitCode = 1; return; }
  console.log(`SLUT ${lang} ${label}: ${tv.text()}`);
  // SVG får sin klass med setAttribute, inte className.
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
  // Längre stapel för större belopp, åt båda hållen.
  for (let i = 1; i < rects.length; i++) if (Math.abs(sorted[i]) > Math.abs(sorted[i - 1]) && Number(rects[i].attrs.height) < Number(rects[i - 1].attrs.height)) bad.push('höjderna följer inte poängen');
  const sad = els.filter((e) => cls(e) === 'ouch').length, want = Math.min(...scores) < 0 ? scores.filter((x) => x === Math.min(...scores)).length : 0;
  if (sad !== want) bad.push(`${sad} ledsna miner, väntade ${want}`);
  for (const x of scores) if (!tv.text().includes(String(x).replace('-', '\u2212'))) bad.push(`poängen ${x} syns inte`);
  if (bad.length) { console.log(`!! ${label}: ${bad.join('; ')}`); process.exitCode = 1; }
  if (lang === 'en') leftovers(tv, 'TV', `slut ${label}`);
}
// Lobbyn med en slumpad omgång ur testbanken, och felet när banken är tom.
function randomLobby(lang) {
  let n = 0;
  const bank = require(path.join(ROOT, 'test/fixture-bank.js'));
  for (const [b, label] of [[bank, 'slumpad'], [{ cats: bank.cats, questions: [] }, 'tom bank']]) {
    const g = createGame({ boards: BOARDS, bank: b, rand: () => 0.5, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
    const S = g.state(); ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h';
    if (!g.act({ tv: true }, { type: 'random', seq: S.seq })) { console.log(`!! ${label}: random avvisades`); process.exitCode = 1; }
    const tv = page('tv.js', 'tv', lang), host = page('player.js', 'phone', lang, '/', null);
    for (const [pg, who, v] of [[tv, 'TV', g.view({ tv: true })], [host, 'VÄRD', g.view({ host: true })]]) {
      try { pg.feed(v); } catch (e) { console.log(`!! ${label} ${who}: FEL ${e.stack}`); process.exitCode = 1; continue; }
      console.log(`LOBBY ${lang} ${label} ${who}: ${pg.text()}`.slice(0, 400));
      if (label === 'slumpad') expect(pg, who, label, lang === 'en' ? /Random round.*Make a new random round/ : /Slumpad omgång.*Slumpa en ny omgång/);
      else expect(pg, who, label, lang === 'en' ? /too small for a random round/ : /räcker inte till en slumpad omgång/);
      if (lang === 'en') { checked++; leftovers(pg, who, `lobby ${label}`); }
    }
  }
}
(async () => {
  randomLobby('sv');
  randomLobby('en');
  await flow('sv', 1);
  await flow('sv', 0);
  await flow('en', 0);
  await flow('en', 1);
  switchMidBet();
  for (const lang of ['sv', 'en']) {
    endScreen(lang, [1200, 300, 0], 'alla plus');
    endScreen(lang, [800, -300, 0, -1200, 150], 'blandat');
    endScreen(lang, [-200, -500, -100], 'alla minus');
    endScreen(lang, [-400, -400, 700], 'två lägst');
  }
  console.log(`\nKollade ${checked} engelska vyer. ${process.exitCode ? 'FEL HITTADES' : 'Inga fel.'}`);
})();

