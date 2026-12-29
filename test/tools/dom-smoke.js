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
  click() { (this.listeners.click || []).forEach((f) => f({ detail: 0, target: this, preventDefault() {} })); }
  focus() { El.focused = this; }
}
// route: skickar mobilens anrop vidare till spelet, så att tryck och klocksynk går hela vägen.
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
  // Ett tryck på den stora knappen, som med ett finger.
  const tap = () => { const b = appEl.all().find((e) => e.className.split(' ').includes('buzz')); (b.listeners.pointerdown || []).forEach((f) => f({ preventDefault() {}, timeStamp: 0 })); };
  return { tap, feed: (v) => es.onmessage({ data: JSON.stringify(v) }), text: () => appEl.textContent.replace(/\s+/g, ' ') + ' || ' + bar.textContent.replace(/\s+/g, ' ') + (modal.kids.length ? ` || ${modal.textContent.replace(/\s+/g, ' ')}` : ''),
    labels, app: appEl, bar, off, modal, posts, ctx,
    // Ett tangenttryck på sidan, som Escape. Ljudet väcks inte (låtsas-DOM:en har inget riktigt ljud).
    key: (k) => { const wake = vm.runInContext('typeof wakeSound === "function" ? wakeSound : null', ctx); (docOn.keydown || []).filter((f) => f !== wake).forEach((f) => f({ key: k, preventDefault() {} })); } };
}
// Svenska som får synas i engelskt läge: namn, skrivna svar och frågor som saknar engelska.
// Språkknappen i engelskt läge heter "Svenska" och har en svensk etikett, med flit.
const { PRACTICE, TIEBREAK } = require(path.join(ROOT, 'game.js'));
const CONTENT = new Set(['Anna', 'Bert', 'Cilla', 'Slutsvar ett', 'Gissning', 'Frågekampen', 'Byt språk till svenska', PRACTICE.cat, PRACTICE.q, PRACTICE.fact]);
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
const en = (lang) => lang === 'en';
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
  // T.lang.sv är ordet English, som också står i engelska texter som "English (optional)".
  for (const x of svT) if (txt.includes(x) && x !== T.lang.en && x !== T.lang.sv) bad.push(x);
  if (bad.length) { console.log(`!! SVENSKA i engelskt läge, ${who} ${where}: ${[...new Set(bad)].join(', ')}`); process.exitCode = 1; }
  return bad.length;
}
let checked = 0;
// Lobbyn på TV:n: knapparna Byt omgång och Fler inställningar öppnar var sin ruta. inModal hittar en knapp eller länk i rutan på texten.
const lobbyBtn = (tv, cls) => tv.app.all().find((e) => e.tag === 'button' && e.className.split(' ').includes(cls));
const openRounds = (tv) => lobbyBtn(tv, 'change').click();
const openMenu = (tv) => lobbyBtn(tv, 'more').click();
const inModal = (tv, label, tag = 'button') => tv.modal.all().find((e) => e.tag === tag && e.textContent.trim() === label);
// TV:ns tider och spelets hundradelar (som avgör lika snabba) ska avrundas exakt lika.
{
  const { hundredths } = require(path.join(ROOT, 'game.js'));
  const pg = page('tv.js', 'tv', 'sv', '/', null);
  const react = vm.runInContext('T.react', pg.ctx);
  let bad = 0;
  for (let ms = 0; ms <= 20000; ms++) {
    const want = (hundredths(ms) / 100).toFixed(2);
    if (react.sv(ms) !== `${want.replace('.', ',')} s` || react.en(ms) !== `${want} s`) bad++;
  }
  if (bad) { console.log(`!! TV:ns tider och spelets hundradelar avrundas olika (${bad} fall)`); process.exitCode = 1; } else console.log('avrundning: TV och spel lika för 0–20000 ms');
}
async function flow(lang, board) {
  console.log(`\n##### SPRÅK ${lang}, omgång ${board + 1}`);
  const off = new Set();
  let n = 0, ahead = 0;
  // Kort nedräkning så att flödet kan vänta på riktiga timers.
  const g = createGame({ boards: BOARDS, randInt: () => 0, newId: () => `p${++n}`, isOnline: (id) => !off.has(id), onChange: () => {}, countdownMs: 40, reraceMs: 300 });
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
  // Anna och Bert är lika snabba på hundradelen: omtag mellan bara dem. Cilla är inte med.
  // Vänta så att tiderna inte kortas av till när trycket kom fram.
  await sleep(260);
  g.act({ pid: ids[0] }, { type: 'buzz', openAt: S.clue.openAt, pressedAt: S.clue.openAt + 205 });
  g.act({ pid: ids[1] }, { type: 'buzz', openAt: S.clue.openAt, pressedAt: S.clue.openAt + 214 });
  await until(S, 'countdown'); show('lika snabba');
  expect(tv, 'TV', 'lika snabba', lang === 'en' ? /Dead heat!/ : /Lika snabba!/, lang === 'en' ? /Anna and Bert were exactly as fast/ : /Anna och Bert var exakt lika snabba/,
    lang === 'en' ? /Previous: Anna 0\.21 s · Bert 0\.21 s/ : /Förra: Anna 0,21 s · Bert 0,21 s/);
  expect(host, 'VÄRD', 'lika snabba', lang === 'en' ? /Dead heat: Anna and Bert/ : /Lika snabba: Anna och Bert/);
  expect(pl, 'ANNA', 'lika snabba', lang === 'en' ? /Dead heat! Go again/ : /Lika snabba! Ni gör om det/);
  expect(cl, 'CILLA', 'lika snabba', lang === 'en' ? /Sitting out/ : /Inte med/, lang === 'en' ? /Only Anna and Bert press now/ : /Bara Anna och Bert trycker nu/);
  cl.tap(); await sleep(5);
  if (cl.posts.some((x) => x.type === 'buzz')) { console.log('!! Cilla kunde trycka i omtaget'); process.exitCode = 1; }
  if (!tv.bar.all().some((e) => /\bout\b/.test(e.className) && e.className.includes('c2'))) { console.log('!! Cilla är inte nedtonad på TV:n under omtaget'); process.exitCode = 1; }
  await until(S, 'open'); show('omtag öppet');
  expect(cl, 'CILLA', 'omtag öppet', lang === 'en' ? /Sitting out/ : /Inte med/);
  g.act({ pid: ids[1] }, { type: 'buzz' }); await until(S, 'buzzed'); off.add('host'); show('värden borta'); off.delete('host');
  if (S.clue.buzz !== ids[1]) { console.log('!! fel vinnare i omtaget'); process.exitCode = 1; }
  g.act({ host: true }, { type: 'judge', ok: true, seq: S.seq }); run('next');
  S.players[0].score = 1200; S.players[2].score = -300;
  run('finish'); show();
  // Ikappregeln: Cilla (-300) når inte Anna (1200) ens med max insats och får dubbelt betalt för rätt svar.
  if (!S.fin.behind.includes(ids[2]) || S.fin.behind.includes(ids[0])) { console.log(`!! fel lista för dubbelt betalt: ${S.fin.behind}`); process.exitCode = 1; }
  expect(tv, 'TV', 'dubbelt betalt', en(lang) ? /Double payout for a right answer: Cilla/ : /Dubbelt betalt för rätt svar: Cilla/,
    en(lang) ? /If you can't catch up even with a full bet, a right answer pays double/ : /Kan du inte komma ikapp ens med allt rätt/, /Cilla ×2/);
  expect(cl, 'CILLA', 'dubbelt betalt', en(lang) ? /You're far behind: a right answer pays double!/ : /Du ligger långt efter: rätt svar ger dubbelt!/);
  if (/far behind|långt efter/.test(pl.text())) { console.log('!! Anna fick raden om dubbelt betalt'); process.exitCode = 1; }
  expect(host, 'VÄRD', 'dubbelt betalt', en(lang) ? /Double payout for a right answer: Cilla/ : /Dubbelt betalt för rätt svar: Cilla/);
  g.act({ pid: ids[2] }, { type: 'bet', amount: 500 });
  g.act({ pid: ids[0] }, { type: 'bet', amount: 700 }); show('Anna har satsat');
  // Samma seq: formuläret ska stå kvar (samma objekt).
  const before = pl.app.kids[0]; pl.feed(g.view({ pid: ids[0] })); console.log('formulär kvar:', pl.app.kids[0] === before);
  run('fq', { force: true }); show();
  g.act({ pid: ids[0] }, { type: 'answer', text: 'Slutsvar ett' }); g.act({ pid: ids[1] }, { type: 'answer', text: 'Gissning' }); g.act({ pid: ids[2] }, { type: 'answer', text: 'Slutsvar ett' }); show('tre svar');
  run('fstop'); show();
  g.act({ host: true }, { type: 'fjudge', id: ids[0], ok: true, seq: S.seq }); g.act({ host: true }, { type: 'fjudge', id: ids[1], ok: false, seq: S.seq });
  g.act({ host: true }, { type: 'fjudge', id: ids[2], ok: true, seq: S.seq }); show('rättat');
  run('freveal'); show();
  // Cilla har lägst poäng och visas först: insatsen 500 ger +1000.
  run('fnext'); show('steg 1, Cilla dubbelt');
  expect(tv, 'TV', 'dubbelt i avslöjandet', en(lang) ? /Bet 500, double payout: \+1000/ : /Insats 500, dubbelt betalt: \+1000/);
  expect(cl, 'CILLA', 'dubbelt i avslöjandet', en(lang) ? /\+1000 points, double payout! You now have 700\./ : /\+1000 poäng, dubbelt betalt! Nu har du 700\./);
  expect(host, 'VÄRD', 'dubbelt i avslöjandet', en(lang) ? /Right, \+1000 \(double\)\. Now 700 points/ : /Rätt, \+1000 \(dubbelt\)\. Nu 700 poäng/);
  for (let i = 1; i < 4; i++) { run('fnext'); show(`steg ${S.fin && S.fin.step}`); }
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
      // TV:n visar omgången på en rad, och raden Skapa en egen under.
      if (label === 'slumpad' && who === 'TV') {
        expect(pg, who, label, lang === 'en' ? /Round: Random round (Slumpad omgång )?Change round Save round Make your own: Make a new random round/ : /Omgång: Slumpad omgång Byt omgång Spara omgången Skapa en egen: Slumpa en ny omgång/);
      } else if (label === 'slumpad') expect(pg, who, label, lang === 'en' ? /Random round.*Make a new random round/ : /Slumpad omgång.*Slumpa en ny omgång/);
      else expect(pg, who, label, lang === 'en' ? /too small for a random round/ : /räcker inte till en slumpad omgång/);
      if (lang === 'en') { checked++; leftovers(pg, who, `lobby ${label}`); }
    }
  }
}
// Stäng av spelet: knappen i lobbyn, två steg, sedan sidan som säger att fönstret kan stängas. Och ett fel från servern.
async function quitLobby(lang) {
  const en = lang === 'en';
  for (const ok of [false, true]) {
    let n = 0;
    const g = createGame({ boards: BOARDS, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
    const S = g.state(); ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h';
    const route = (u) => (u === '/api/quit' ? (ok ? { ok: true } : { error: 'Bara på datorn', error_en: 'Only on the computer' }) : { ok: true });
    const tv = page('tv.js', 'tv', lang, '/', route);
    tv.feed(g.view({ tv: true }));
    // Knappen syns nere till vänster i lobbyn.
    const btn = (label) => tv.app.all().find((e) => e.tag === 'button' && e.textContent.trim() === label);
    const first = btn(en ? 'Quit the game' : 'Stäng av spelet');
    if (!first || first.parent.className !== 'resets') { console.log('!! knappen Stäng av spelet saknas nere till vänster'); process.exitCode = 1; return; }
    first.click();
    expect(tv, 'TV', 'stäng av, säker', en ? /Sure\? The game is saved and shut down/ : /Säker\? Spelet sparas och stängs av/);
    if (tv.posts.some((x) => x.url === '/api/quit')) { console.log('!! stängdes av efter ett klick'); process.exitCode = 1; }
    if (en) { checked++; leftovers(tv, 'TV', 'stäng av, säker'); }
    btn(en ? 'Sure? The game is saved and shut down' : 'Säker? Spelet sparas och stängs av').click();
    await sleep(5);
    if (!tv.posts.some((x) => x.url === '/api/quit')) { console.log('!! /api/quit anropades inte'); process.exitCode = 1; }
    console.log(`STÄNG AV ${lang} ${ok ? 'klart' : 'fel'}: ${tv.text()}`.slice(0, 300));
    if (ok) {
      expect(tv, 'TV', 'avstängt', en ? /The game is shut down\. You can close this window\./ : /Spelet är avstängt\. Du kan stänga fönstret\./,
        en ? /Everything is saved\. Open Frågekampen again/ : /Allt är sparat\. Öppna Frågekampen igen/);
      // Ett nytt läge från servern (eller att kontakten tappas) ritar inte tillbaka lobbyn.
      tv.feed(g.view({ tv: true }));
      expect(tv, 'TV', 'avstängt efter nytt läge', en ? /The game is shut down/ : /Spelet är avstängt/);
      if (!tv.bar.hidden || !tv.off.hidden) { console.log('!! listen eller "Tappade kontakten" syns när spelet är avstängt'); process.exitCode = 1; }
    } else expect(tv, 'TV', 'stäng av, fel', en ? /Only on the computer/ : /Bara på datorn/, en ? /Quit the game/ : /Stäng av spelet/);
    if (en) { checked++; leftovers(tv, 'TV', `stäng av ${ok ? 'klart' : 'fel'}`); }
  }
  // Mac-appen stänger av sig själv efter lång tid utan spel: servern skickar shutdown till TV:n.
  for (const why of ['no-activity', 'quit']) {
    let n = 0;
    const g = createGame({ boards: BOARDS, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
    const tv = page('tv.js', 'tv', lang);
    tv.feed(g.view({ tv: true }));
    tv.feed({ ...g.view({ tv: true }), shutdown: why });
    console.log(`AVSTÄNGD ${lang} ${why}: ${tv.text()}`.slice(0, 300));
    if (why === 'no-activity') expect(tv, 'TV', 'avstängd utan spel', en ? /The game was shut down because nobody has played for a while\. Start Frågekampen again to continue\./ : /Spelet stängdes av eftersom ingen har spelat på ett tag\. Starta Frågekampen igen för att fortsätta\./);
    else expect(tv, 'TV', 'avstängd från en annan flik', en ? /The game is shut down/ : /Spelet är avstängt/);
    if (/Stäng av spelet|Quit the game/.test(tv.text())) { console.log('!! lobbyn syns fast spelet är avstängt'); process.exitCode = 1; }
    if (en) { checked++; leftovers(tv, 'TV', `avstängd ${why}`); }
  }
}
// Lobbyn på TV:n: raden med omgången, rutan Byt omgång, raden Skapa en egen, knapparna nere till vänster och
// rutan Fler inställningar, med bekräftelserna i två steg.
async function lobbyPopups(lang) {
  const en = lang === 'en', bad = (msg) => { console.log(`!! lobby ${lang}: ${msg}`); process.exitCode = 1; };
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
  // Raden med omgången, raden Skapa en egen och knapparna nere till vänster. Inga rader med alla omgångar, ingen ⚙.
  expect(tv, 'TV', 'lobby', en ? /Round: Round 1 (Omgång 1 )?Change round Make your own: Make a new random round Choose categories My questions Saved rounds/
    : /Omgång: Omgång 1 Byt omgång Skapa en egen: Slumpa en ny omgång Välj kategorier Egna frågor Sparade omgångar/, en ? /The host needs to join first/ : /Värden behöver gå med först/);
  if (tv.app.querySelector('.pick') || tv.app.querySelector('.dice') || lobbyBtn(tv, 'gear')) bad('gamla raden med omgångar eller ⚙ finns kvar');
  if (lobbyBtn(tv, 'save')) bad('spara-knappen syns för en omgång ur questions.js');
  if (!row('topright') || !row('topright').querySelector('.lang')) bad('språkknappen saknas uppe till höger');
  if (!tv.app.querySelector('.music')) bad('Spela musik saknas');
  const links = row('makeown').kids.filter((e) => e.tag === 'a').map((e) => e.attrs.href).join();
  if (links !== '/tv/kategorier,/tv/egna') bad(`länkarna i Skapa en egen: ${links}`);
  // Utan värd: Stäng av spelet och Fler inställningar, ingen Byt värdmobil.
  if (texts(row('resets')).join('|') !== want('quitGame', 'moreSettings')) bad(`nere till vänster utan värd: ${texts(row('resets')).join('|')}`);
  say('start');
  // Byt omgång: bara omgångarna. Den valda markerad, spelad markerad.
  S.played = [BOARDS[1].name]; feed();
  openRounds(tv);
  const d = dialog();
  if (!d || d.attrs['aria-modal'] !== 'true' || d.attrs['aria-label'] !== T_.changeRound[lang] || !d.querySelector('h2')) bad('Byt omgång är ingen riktig ruta');
  const list = tv.modal.querySelector('.roundlist').kids;
  if (list.length !== BOARDS.length) bad(`${list.length} omgångar i listan, väntade ${BOARDS.length}`);
  if (list.map((b) => b.attrs['aria-pressed']).join() !== BOARDS.map((_, i) => String(i === 0)).join()) bad('fel omgång markerad som vald');
  if (!new RegExp(en ? 'played' : 'spelad').test(list[1].textContent) || /spelad|played/.test(list[0].textContent)) bad('spelad-märket står fel');
  if (El.focused !== list[0]) bad('den valda omgången fick inte fokus');
  if (/Slumpa en ny|Make a new random|Sparade omgångar|Saved rounds/.test(tv.modal.textContent)) bad('Skapa en egen står kvar i rutan');
  say('byt omgång');
  // Ett nytt läge från servern ritar om rutan, och fokus står kvar på samma knapp.
  list[1].focus(); g.join('Cilla'); feed();
  if (!tv.modal.kids.length || El.focused !== tv.modal.querySelector('.roundlist').kids[1]) bad('fokus flyttades när rutan ritades om');
  // Välj en omgång (den spelade går också): rutan stängs och Byt omgång får fokus.
  tv.modal.querySelector('.roundlist').kids[1].click(); await sleep(5);
  if (S.board !== 1 || acts().at(-1) !== 'pick' || tv.modal.kids.length || !tv.modal.hidden) bad('valet gick inte fram eller rutan stängdes inte');
  if (El.focused !== lobbyBtn(tv, 'change')) bad('Byt omgång fick inte tillbaka fokus');
  feed();
  expect(tv, 'TV', 'vald', en ? /Round: Omgång 2 Change round/ : /Omgång: Omgång 2 Byt omgång/);
  // Slumpa direkt från lobbyn: den slumpade är vald, kan sparas och står sist i Byt omgång.
  lobbyBtn(tv, 'random').click(); await sleep(5); feed();
  if (!S.rnd || acts().at(-1) !== 'random') bad('slumpa gick inte');
  expect(tv, 'TV', 'slumpad', en ? /Round: Random round (Slumpad omgång )?Change round Save round/ : /Omgång: Slumpad omgång Byt omgång Spara omgången/);
  openRounds(tv);
  if (tv.modal.querySelector('.roundlist').kids.at(-1).attrs['aria-pressed'] !== 'true') bad('den slumpade är inte markerad');
  // Escape stänger. Ett klick i rutan stänger inte, ett klick utanför gör det.
  tv.key('Escape');
  if (tv.modal.kids.length) bad('Escape stängde inte');
  openRounds(tv);
  const at = (target) => { for (const t of ['pointerdown', 'click']) (tv.modal.listeners[t] || []).forEach((f) => f({ target })); };
  at(dialog());
  if (!tv.modal.kids.length) bad('ett klick i rutan stängde den');
  at(tv.modal);
  if (tv.modal.kids.length) bad('ett klick utanför stängde inte');
  // Sparade omgångar och Spara omgången öppnas från lobbyn.
  lobbyBtn(tv, 'savedbtn').click(); await sleep(5);
  expect(tv, 'TV', 'sparade', en ? /No saved rounds yet/ : /Inga sparade omgångar än/);
  tv.key('Escape');
  if (El.focused !== lobbyBtn(tv, 'savedbtn')) bad('Sparade omgångar fick inte tillbaka fokus');
  lobbyBtn(tv, 'save').click();
  expect(tv, 'TV', 'spara', en ? /Name of the round/ : /Namn på omgången/);
  at(tv.modal);
  if (!tv.modal.kids.length) bad('ett klick utanför stängde spara-rutan, och det man skrivit');
  tv.key('Escape');
  // Fler inställningar utan spelade omgångar: bara Börja om helt.
  S.played = []; feed(); openMenu(tv);
  const items = () => texts(tv.modal.querySelector('.items'));
  if (items().join('|') !== want('wipe')) bad(`fler inställningar utan spelade: ${items().join('|')}`);
  if (dialog().attrs['aria-modal'] !== 'true' || dialog().attrs['aria-label'] !== T_.moreSettings[lang] || !dialog().querySelector('h2')) bad('Fler inställningar är ingen riktig ruta');
  if (El.focused !== tv.modal.querySelector('.items').kids[0]) bad('första valet fick inte fokus');
  say('fler inställningar');
  tv.key('Escape');
  if (El.focused !== lobbyBtn(tv, 'more')) bad('Fler inställningar fick inte tillbaka fokus');
  // Med en spelad omgång: Glöm spelade omgångar och Börja om helt.
  S.played = [BOARDS[0].name]; feed(); openMenu(tv);
  if (items().join('|') !== want('unplay', 'wipe')) bad(`fler inställningar med spelad: ${items().join('|')}`);
  tv.key('Escape');
  // Med värd: Byt värdmobil syns nere till vänster, också när värdens mobil är frånkopplad, och då med en hjälptext.
  S.host = 'h'; feed();
  if (texts(row('resets')).join('|') !== want('quitGame', 'swapHost', 'moreSettings')) bad(`nere till vänster med värd: ${texts(row('resets')).join('|')}`);
  if (tv.app.querySelector('.hint')) bad('hjälptexten syns fast värden är med');
  hostOn = false; feed();
  expect(tv, 'TV', 'värden borta', en ? /The host's phone is disconnected Open the host page on the phone again, or press Change host phone\./ : /Värdens mobil är frånkopplad Öppna värdsidan igen på mobilen, eller tryck Byt värdmobil\./);
  if (!lbtn(T_.swapHost[lang])) bad('Byt värdmobil saknas när värdens mobil är frånkopplad');
  say('värden borta');
  // Två steg i lobbyn: Byt värdmobil.
  lbtn(T_.swapHost[lang]).click();
  if (!lbtn(T_.swapHostSure[lang]) || acts().includes('newhost')) bad('Byt värdmobil: inte två steg');
  lbtn(T_.swapHostSure[lang]).click(); await sleep(5); feed();
  if (!acts().includes('newhost') || S.host) bad('Byt värdmobil gick inte fram');
  if (lbtn(T_.swapHost[lang]) || tv.app.querySelector('.hint')) bad('Byt värdmobil eller hjälptexten står kvar utan värd');
  hostOn = true;
  // Två steg i rutan, och bekräftelsen står kvar när servern skickar nytt läge (någon går med).
  const two = async (label, sure, type, check) => {
    openMenu(tv);
    inModal(tv, label).click();
    if (!inModal(tv, sure) || acts().includes(type)) bad(`${label}: inte två steg`);
    g.join(`Gäst ${type}`); feed();
    if (!inModal(tv, sure)) bad(`${label}: bekräftelsen försvann med nytt läge`);
    if (en) { checked++; CONTENT.add(`Gäst ${type}`); leftovers(tv, 'TV', `säker ${type}`); }
    inModal(tv, sure).click(); await sleep(5); feed();
    if (!acts().includes(type) || tv.modal.kids.length) bad(`${label}: gick inte fram eller rutan stängdes inte`);
    if (!check()) bad(`${label}: spelet ändrades inte`);
  };
  // En bekräftelse glöms när rutan stängs.
  openMenu(tv); inModal(tv, T_.wipe[lang]).click(); tv.key('Escape'); openMenu(tv);
  if (!inModal(tv, T_.wipe[lang]) || inModal(tv, T_.wipeSure[lang])) bad('bekräftelsen stod kvar efter att rutan stängdes');
  tv.key('Escape');
  // En bekräftelse vars knapp försvinner (omgångarna glöms från värdens mobil) gäller inte längre.
  openMenu(tv); inModal(tv, T_.unplay[lang]).click();
  S.played = []; g.join('Dora'); feed();
  if (inModal(tv, T_.unplaySure[lang])) bad('Glöm spelade omgångar står kvar utan spelade');
  S.played = [BOARDS[0].name]; feed();
  if (!inModal(tv, T_.unplay[lang])) bad('Glöm spelade omgångar kom tillbaka som Säker?');
  tv.key('Escape');
  await two(T_.unplay[lang], T_.unplaySure[lang], 'unplay', () => !S.played.length);
  await two(T_.wipe[lang], T_.wipeSure[lang], 'wipe', () => !S.players.length);
  // Rutan stängs när spelet lämnar lobbyn.
  ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h'; feed(); openMenu(tv);
  g.act({ tv: true }, { type: 'start', seq: S.seq }); feed();
  if (tv.modal.kids.length) bad('Fler inställningar står kvar efter start');
}
// Kategoriväljaren och redigeraren mot riktiga data från testbanken, med egna frågor.
const { catCounts } = require(path.join(ROOT, 'bank.js'));
const { upsertOwn, upsertCat, deleteCat, catMap } = require(path.join(ROOT, 'egna.js'));
const FIX = require(path.join(ROOT, 'test/fixture-bank.js'));
for (const c of Object.values(FIX.cats)) CONTENT.add(c.sv);
for (const q of FIX.questions) for (const x of [q.q, q.a]) CONTENT.add(x);
const OWN_TEXT = ['Egen geofråga', 'Eget svar', 'Kopia av svaret', 'MUS SVAR 11', 'Halvfärdig'];
// Egna kategorier: namnen är innehåll. Grannarna saknar engelska, så det svenska namnet visas också i engelskt läge.
['Familjen', 'Grannarna', 'Grannar', 'Kusinerna', 'GEOGRAFI'].forEach((x) => CONTENT.add(x));
OWN_TEXT.forEach((x) => CONTENT.add(x));
function ownSetup() {
  let own = [], n = 0, k = 0, list = [];
  const catOpts = { base: FIX.cats, newId: () => `egen-kat-${(++k).toString(16)}` };
  list = upsertCat(list, { sv: 'Familjen', en: 'The family' }, catOpts).cats;
  list = upsertCat(list, { sv: 'Grannarna' }, catOpts).cats;
  const opts = { cats: catMap(FIX.cats, list), base: FIX.questions, newId: () => `egen-s${++n}` };
  // De egna geofrågorna ligger också i den egna kategorin Familjen, som då har en fråga på varje nivå.
  for (let level = 1; level <= 5; level++) own = upsertOwn(own, { cats: ['geo', 'egen-kat-1'], level, tag: 'alla', q: `${OWN_TEXT[0]} ${level}`, a: `${OWN_TEXT[1]} ${level}` }, opts).own;
  const bank = { cats: opts.cats, questions: [...FIX.questions, ...own] };
  const g = createGame({ boards: BOARDS, bank, rand: () => 0.3, randInt: () => 0, newId: () => 'p', isOnline: () => true, onChange: () => {} });
  const S = g.state(); ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h';
  // Som servern: GET-svaren och åtgärderna.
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
  console.log(`\nVÄLJARE ${lang}: ${pg.text()}`.slice(0, 600));
  expect(pg, 'VÄLJARE', 'start', en ? /Choose categories/ : /Välj kategorier/, en ? /Geography/ : /Geografi/, en ? /Every level covered/ : /Alla nivåer finns/,
    en ? /Empty category.*Missing 100, 200, 300, 400, 500/ : /Tom kategori.*Saknar 100, 200, 300, 400, 500/, en ? /Empty slot/ : /Tom plats/, en ? /Only my own questions \(5\)/ : /Bara egna frågor \(5\)/);
  // Egna kategorier står med märket Egen och antal per nivå, som de andra.
  expect(pg, 'VÄLJARE', 'egna kategorier', en ? /The family Own Familjen 1 1 1 1 1 Every level covered, 5 questions/ : /Familjen Egen The family 1 1 1 1 1 Alla nivåer finns, 5 frågor/,
    en ? /Grannarna Own 0 0 0 0 0 Missing 100, 200, 300, 400, 500/ : /Grannarna Egen 0 0 0 0 0 Saknar 100, 200, 300, 400, 500/);
  if (pg.app.querySelectorAll('.ownmark').length !== 2) { console.log('!! väljaren märker inte de egna kategorierna'); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'VÄLJARE', 'start'); }
  // Sök och välj med Enter, klicka en kategori i listan, slumpa resten.
  const search = find(pg, (e) => e.tag === 'input');
  search.listeners.input[0]({ target: { value: 'mus' } });
  if (pg.app.querySelectorAll('.cat').filter((e) => e.tag === 'button').length !== 1) { console.log('!! sökningen filtrerar inte'); process.exitCode = 1; }
  search.listeners.keydown[0]({ key: 'Enter' });
  const geo = find(pg, (e) => e.tag === 'button' && e.className.startsWith('cat') && /Geogra/.test(e.textContent));
  geo.click();
  expect(pg, 'VÄLJARE', 'två valda', en ? /Remove|Music.*Geography/ : /Musik.*Geografi/, en ? /2 of 6 categories/ : /2 av 6 kategorier/);
  btn(pg, en ? 'Random for the rest' : 'Slumpa resten').click();
  const slots = pg.app.querySelectorAll('.take');
  if (slots.length !== 6) { console.log(`!! Slumpa resten gav ${slots.length} platser`); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'VÄLJARE', 'sex valda'); }
  // Ta bort en, flytta upp en.
  slots[5].click();
  find(pg, (e) => e.className === 'up').click();
  if (pg.app.querySelectorAll('.take').length !== 5) { console.log('!! en plats gick inte att ta bort'); process.exitCode = 1; }
  // Bara egna frågor och en kategori som saknar egna frågor: meddelandet från spelet syns, sidan står kvar.
  btn(pg, en ? 'Clear' : 'Töm').click();
  btn(pg, en ? 'Only my own questions (5)' : 'Bara egna frågor (5)').click();
  find(pg, (e) => e.tag === 'button' && e.className.startsWith('cat') && /Musik|Music/.test(e.textContent)).click();
  btn(pg, en ? 'Create round' : 'Skapa omgång').click();
  await sleep(5);
  expect(pg, 'VÄLJARE', 'fel', en ? /Could not fill Music \(missing 100, 200, 300, 400, 500\)/ : /Det gick inte att fylla Musik \(saknar 100, 200, 300, 400, 500\)/);
  if (pg.ctx.location.href) { console.log('!! väljaren gick till lobbyn trots felet'); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'VÄLJARE', 'fel'); }
  // Slumpa resten med Bara egna frågor: bara den egna kategorin Familjen har egna frågor på alla nivåer, och geo (samma frågor).
  btn(pg, en ? 'Clear' : 'Töm').click();
  btn(pg, en ? 'Random for the rest' : 'Slumpa resten').click();
  const picked = pg.app.querySelectorAll('.take').map((e) => e.textContent);
  if (picked.length !== 2 || !picked.some((x) => (en ? /^The family Own/ : /^Familjen Egen/).test(x))) { console.log(`!! Slumpa resten med egna: ${picked.join(' | ')}`); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'VÄLJARE', 'egen kategori vald'); }
  // Den egna kategorin Familjen med egna frågor går: omgången skapas och sidan går till lobbyn.
  btn(pg, en ? 'Clear' : 'Töm').click();
  find(pg, (e) => e.tag === 'button' && e.className.startsWith('cat') && /Familjen/.test(e.textContent)).click();
  btn(pg, en ? 'Create round' : 'Skapa omgång').click();
  await sleep(5);
  if (pg.ctx.location.href !== '/tv' || !X.S.rnd || X.S.rnd.categories[0].cat !== 'egen-kat-1' || !X.S.rnd.categories[0].clues.every((id) => /^egen-/.test(id))) { console.log(`!! omgången skapades inte (${pg.ctx.location.href}, ${pg.text().slice(-200)})`); process.exitCode = 1; }
  // Lobbyn på TV:n har länkarna till sidorna.
  const tv = page('tv.js', 'tv', lang);
  tv.feed(X.g.view({ tv: true }));
  expect(tv, 'TV', 'lobby med vald omgång', en ? /Round: Custom round/ : /Omgång: Vald omgång/);
  if (en) CONTENT.add('Vald omgång');
  // Länkarna till väljaren och redigeraren står i raden Skapa en egen.
  expect(tv, 'TV', 'lobby med vald omgång, länkar', en ? /Choose categories My questions/ : /Välj kategorier Egna frågor/);
  if (!tv.app.all().some((e) => e.tag === 'a' && e.attrs.href === '/tv/kategorier') || !tv.app.all().some((e) => e.tag === 'a' && e.attrs.href === '/tv/egna')) { console.log('!! lobbyn saknar länkarna'); process.exitCode = 1; }
  if (en) { checked++; leftovers(tv, 'TV', 'lobby med vald omgång'); }
}
async function editorPage(lang) {
  const en = lang === 'en', X = ownSetup();
  const pg = page('egna.js', 'desk', lang, '/tv/egna', X.route);
  await sleep(5);
  console.log(`\nREDIGERARE ${lang}: ${pg.text()}`.slice(0, 600));
  expect(pg, 'REDIGERARE', 'start', en ? /My questions/ : /Egna frågor/, en ? /Your questions \(5 of at most 2000\)/ : /Dina frågor \(5 av högst 2000\)/, /Egen geofråga 1/,
    en ? /Questions in the bank \(read only\)/ : /Frågor i banken \(kan inte ändras här\)/, en ? /Showing 60 of 77/ : /Visar 60 av 77/,
    en ? /New question.*Categories \(one or more\)/ : /Ny fråga.*Kategorier \(en eller flera\)/, en ? /English \(optional\)/ : /Engelska \(valfritt\)/);
  // Egna kategorier: listan, hur många frågor som använder dem, och märket Egen vid kryssrutorna.
  expect(pg, 'REDIGERARE', 'kategorier', en ? /My categories \(2 of at most 200\)/ : /Egna kategorier \(2 av högst 200\)/,
    en ? /The family Familjen 5 questions Rename Delete/ : /Familjen The family 5 frågor Byt namn Ta bort/, en ? /Grannarna No questions yet/ : /Grannarna Inga frågor än/,
    en ? /A category can only be deleted when no question uses it/ : /En kategori kan bara tas bort när ingen fråga använder den/,
    en ? /The family Own/ : /Familjen Egen/, en ? /Geography, The family/ : /Geografi, Familjen/);
  const boxes = pg.app.querySelectorAll('.box');
  if (boxes.filter((e) => e.className.includes('own')).length !== 2 || boxes.length !== Object.keys(FIX.cats).length + 2) { console.log('!! kryssrutorna saknar de egna kategorierna'); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'REDIGERARE', 'start'); }
  const catIn = (label) => find(pg, (e) => e.tag === 'input' && e.attrs.placeholder === label);
  const write = (el, v) => { el.value = v; (el.listeners.input || []).forEach((f) => f({ target: el })); };
  const rowOf = (name) => find(pg, (e) => e.tag === 'li' && e.className.startsWith('owncat') && e.kids[0].kids[0] && e.kids[0].kids[0].textContent === name);
  const rowBtn = (name, label) => rowOf(name).kids.find((e) => e.tag === 'button' && e.textContent === label);
  // Lägg till en, med engelska. Den blir en kryssruta i formuläret direkt.
  write(catIn(en ? 'Category name' : 'Namn på kategorin'), 'Kusinerna');
  write(catIn(en ? 'Name in English (optional)' : 'Namn på engelska (valfritt)'), 'The cousins');
  btn(pg, en ? 'Add category' : 'Lägg till kategori').click();
  await sleep(5);
  expect(pg, 'REDIGERARE', 'ny kategori', en ? /My categories \(3 of/ : /Egna kategorier \(3 av/, en ? /The category is saved\./ : /Kategorin är sparad\./, en ? /The cousins Kusinerna/ : /Kusinerna The cousins/);
  if (!X.list().some((c) => c.sv === 'Kusinerna' && c.en === 'The cousins') || !find(pg, (e) => e.tag === 'input' && e.attrs.type === 'checkbox' && e.attrs.value === 'egen-kat-3')) { console.log('!! kategorin sparades inte'); process.exitCode = 1; }
  // Samma namn som en kategori i banken: felet från servern visas.
  write(catIn(en ? 'Category name' : 'Namn på kategorin'), 'GEOGRAFI');
  btn(pg, en ? 'Add category' : 'Lägg till kategori').click();
  await sleep(5);
  expect(pg, 'REDIGERARE', 'dubblett', en ? /There is already a category called GEOGRAFI/ : /Det finns redan en kategori som heter GEOGRAFI/);
  if (en) { checked++; leftovers(pg, 'REDIGERARE', 'kategorier'); }
  // Byt namn.
  rowBtn('Grannarna', en ? 'Rename' : 'Byt namn').click();
  if (catIn(en ? 'Category name' : 'Namn på kategorin').value !== 'Grannarna') { console.log('!! namnfältet fylldes inte i'); process.exitCode = 1; }
  write(catIn(en ? 'Category name' : 'Namn på kategorin'), 'Grannar');
  btn(pg, en ? 'Save the name' : 'Spara namnet').click();
  await sleep(5);
  if (!X.list().some((c) => c.sv === 'Grannar') || !rowOf('Grannar')) { console.log('!! namnet byttes inte'); process.exitCode = 1; }
  // Familjen används: knappen är avstängd, och servern vägrar även om den trycks.
  const fam = en ? 'The family' : 'Familjen', famDel = rowBtn(fam, en ? 'Delete' : 'Ta bort');
  if (!famDel.attrs.disabled) { console.log('!! ta bort är inte avstängd för en kategori som används'); process.exitCode = 1; }
  famDel.click(); rowBtn(fam, en ? 'Sure?' : 'Säker?').click();
  await sleep(5);
  expect(pg, 'REDIGERARE', 'används', en ? /The category is used by 5 questions\. Move them/ : /Kategorin används av 5 frågor\. Flytta dem/);
  if (!X.list().some((c) => c.sv === 'Familjen')) { console.log('!! en kategori som används togs bort'); process.exitCode = 1; }
  // Grannar används inte: två tryck tar bort den.
  rowBtn('Grannar', en ? 'Delete' : 'Ta bort').click();
  rowBtn('Grannar', en ? 'Sure?' : 'Säker?').click();
  await sleep(5);
  expect(pg, 'REDIGERARE', 'kategori borttagen', en ? /The category is deleted\./ : /Kategorin är borttagen\./, en ? /My categories \(2 of/ : /Egna kategorier \(2 av/);
  if (X.list().some((c) => c.sv === 'Grannar') || rowOf('Grannar')) { console.log('!! kategorin togs inte bort'); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'REDIGERARE', 'kategori borttagen'); }
  // Fyll i en ny fråga med ett svar som redan finns: varningen syns direkt.
  const field = (label) => { const l = find(pg, (e) => e.tag === 'label' && e.kids[0] && e.kids[0].textContent === label); return l.kids[1]; };
  const type = (el, v) => { el.value = v; (el.listeners.input || []).forEach((f) => f({ target: el })); };
  find(pg, (e) => e.tag === 'input' && e.attrs.type === 'checkbox' && e.attrs.value === 'mus').checked = true;
  type(field(en ? 'Question' : 'Fråga'), 'Kopia av svaret?');
  type(field(en ? 'Answer' : 'Svar'), 'MUS SVAR 11');
  expect(pg, 'REDIGERARE', 'samma svar', en ? /The answer already exists in the bank: "mus fråga 11" \(mus-11\)/ : /Svaret finns redan i banken: "mus fråga 11" \(mus-11\)/);
  btn(pg, en ? 'Save' : 'Spara').click();
  await sleep(5);
  expect(pg, 'REDIGERARE', 'sparad', en ? /Saved\. The answer already exists in the bank: mus-11/ : /Sparat\. Svaret finns redan i banken: mus-11/, en ? /Edit question egen-s6/ : /Ändra fråga egen-s6/,
    en ? /Your questions \(6 of/ : /Dina frågor \(6 av/);
  const saved = X.own().find((q) => q.id === 'egen-s6');
  if (!saved || saved.cats.join() !== 'mus' || saved.level !== 1 || saved.tags.join() !== 'alla,egen') { console.log(`!! sparad fråga ${JSON.stringify(saved)}`); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'REDIGERARE', 'sparad'); }
  // Byt språk mitt i: det ifyllda står kvar.
  type(field(en ? 'Fact shown afterwards' : 'Fakta som visas efteråt'), 'Halvfärdig');
  find(pg, (e) => e.className === 'lang').click();
  const kept = find(pg, (e) => e.tag === 'textarea' && e.value === 'Halvfärdig');
  if (!kept) { console.log('!! språkbytet tappade det ifyllda'); process.exitCode = 1; }
  find(pg, (e) => e.className === 'lang').click();
  // Ta bort, i två steg.
  const del = btn(pg, en ? 'Delete the question' : 'Ta bort frågan');
  del.listeners.click[0]({ target: del });
  del.listeners.click[0]({ target: del });
  await sleep(5);
  expect(pg, 'REDIGERARE', 'borttagen', en ? /Deleted\./ : /Borttagen\./, en ? /Your questions \(5 of/ : /Dina frågor \(5 av/);
  if (X.own().some((q) => q.id === 'egen-s6')) { console.log('!! frågan togs inte bort'); process.exitCode = 1; }
  if (en) { checked++; leftovers(pg, 'REDIGERARE', 'borttagen'); }
}
// Sparade omgångar: spara knappen i lobbyn, rutan med listan, byt namn, välj, ta bort. Som servern, med saved.js.
const SV = require(path.join(ROOT, 'saved.js'));
['Julafton', 'julafton', 'Nyår', 'Kusinkalaset', 'Kusinerna'].forEach((x) => CONTENT.add(x));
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
    // Importera, som servern: saved.js gör jobbet.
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
  // Sparade omgångar nås från raden Skapa en egen.
  const savedBtn = () => lbtn(en ? 'Saved rounds' : 'Sparade omgångar');
  const type = (v) => { const i = tv.modal.querySelector('input'); i.value = v; i.listeners.input[0]({ target: i }); };
  const submit = () => tv.modal.all().find((e) => e.tag === 'form').listeners.submit[0]({ preventDefault() {} });
  const say = (where) => { console.log(`SPARADE ${lang} ${where}: ${tv.text()}`.slice(0, 500)); if (en) { checked++; leftovers(tv, 'TV', `sparade ${where}`); } };
  // En curated omgång är vald: bara knappen Sparade omgångar, ingen spara-knapp.
  feed();
  expect(tv, 'TV', 'lobby', en ? /Saved rounds/ : /Sparade omgångar/);
  if (lbtn(en ? 'Save round' : 'Spara omgången')) { console.log('!! spara-knappen syns för en omgång ur questions.js'); process.exitCode = 1; }
  // Tom lista.
  savedBtn().click(); await sleep(5);
  expect(tv, 'TV', 'tom lista', en ? /Saved rounds \(0 of at most 200\)/ : /Sparade omgångar \(0 av högst 200\)/, en ? /No saved rounds yet/ : /Inga sparade omgångar än/);
  say('tom lista');
  mbtn(en ? 'Close' : 'Stäng').click();
  if (tv.modal.kids.length || !tv.modal.hidden) { console.log('!! rutan stängdes inte'); process.exitCode = 1; }
  // Slumpa: spara-knappen syns. Spara som Julafton.
  g.act({ tv: true }, { type: 'random', seq: S.seq }); feed();
  lbtn(en ? 'Save round' : 'Spara omgången').click();
  expect(tv, 'TV', 'spara', en ? /Name of the round/ : /Namn på omgången/);
  say('spara');
  // Ett tomt namn ger ett fel i rutan.
  type('  '); submit(); await sleep(5);
  expect(tv, 'TV', 'tomt namn', en ? /Write a name for the round/ : /Skriv ett namn på omgången/);
  type('Julafton'); submit(); await sleep(5);
  if (tv.modal.kids.length || list.length !== 1 || S.rnd.saved !== list[0].id || S.rnd.name !== 'Julafton') { console.log(`!! sparades inte: ${JSON.stringify(list)} ${JSON.stringify(S.rnd && S.rnd.name)}`); process.exitCode = 1; }
  feed();
  expect(tv, 'TV', 'sparad i lobbyn', en ? /Start Julafton with the rules/ : /Starta Julafton med genomgång/);
  if (lbtn(en ? 'Save round' : 'Spara omgången')) { console.log('!! spara-knappen syns för en redan sparad omgång'); process.exitCode = 1; }
  say('sparad i lobbyn');
  // En ny slumpad omgång med samma namn (andra bokstäver) går inte.
  g.act({ tv: true }, { type: 'random', seq: S.seq }); feed();
  lbtn(en ? 'Save round' : 'Spara omgången').click(); type('julafton'); submit(); await sleep(5);
  expect(tv, 'TV', 'samma namn', en ? /There is already a saved round called julafton/ : /Det finns redan en sparad omgång som heter julafton/);
  mbtn(en ? 'Cancel' : 'Avbryt').click();
  // Listan: namn, kategorier, knapparna.
  savedBtn().click(); await sleep(5);
  expect(tv, 'TV', 'lista', en ? /Saved rounds \(1 of at most 200\)/ : /Sparade omgångar \(1 av högst 200\)/, /Julafton/, en ? /Geography/ : /Geografi/,
    en ? /saved \d/ : /sparad \d/, en ? /Choose Rename Export Delete/ : /Välj Byt namn Exportera Ta bort/, en ? /Import Close/ : /Importera Stäng/,
    en ? /Export saves the round as a file/ : /Exportera sparar omgången som en fil/);
  // Exportera är en länk som laddar ned filen från servern.
  const exp = tv.modal.all().find((e) => e.tag === 'a' && e.textContent.trim() === (en ? 'Export' : 'Exportera'));
  if (!exp || exp.attrs.href !== `/api/sparade/export?id=${list[0].id}` || exp.attrs.download !== '') { console.log(`!! exportlänken: ${JSON.stringify(exp && exp.attrs)}`); process.exitCode = 1; }
  say('lista');
  // Byt namn.
  mbtn(en ? 'Rename' : 'Byt namn').click();
  if (tv.modal.querySelector('input').value !== 'Julafton') { console.log('!! namnfältet fylldes inte i'); process.exitCode = 1; }
  say('byt namn');
  type('Nyår'); submit(); await sleep(5);
  expect(tv, 'TV', 'nytt namn', /Nyår/, en ? /The name is changed\./ : /Namnet är bytt\./);
  if (list[0].name !== 'Nyår') { console.log('!! namnet byttes inte'); process.exitCode = 1; }
  // Välj: den sparade blir vald i lobbyn, som en slumpad omgång.
  mbtn(en ? 'Choose' : 'Välj').click(); await sleep(5);
  if (tv.modal.kids.length || S.rnd.saved !== list[0].id || S.board !== BOARDS.length || S.rnd.name !== 'Nyår') { console.log('!! den sparade valdes inte'); process.exitCode = 1; }
  feed();
  expect(tv, 'TV', 'vald', en ? /Start Nyår with the rules/ : /Starta Nyår med genomgång/);
  // Ta bort, i två steg. Omgången står kvar i lobbyn och kan sparas igen.
  savedBtn().click(); await sleep(5);
  mbtn(en ? 'Delete' : 'Ta bort').click();
  expect(tv, 'TV', 'säker', en ? /Sure\?/ : /Säker\?/);
  mbtn(en ? 'Sure?' : 'Säker?').click(); await sleep(5);
  expect(tv, 'TV', 'borttagen', en ? /The round is deleted\./ : /Omgången är borttagen\./, en ? /No saved rounds yet/ : /Inga sparade omgångar än/);
  say('borttagen');
  if (list.length || S.rnd.saved) { console.log('!! omgången togs inte bort'); process.exitCode = 1; }
  feed();
  if (!lbtn(en ? 'Save round' : 'Spara omgången')) { console.log('!! spara-knappen kom inte tillbaka'); process.exitCode = 1; }
  // Importera en fil: en omgång med en egen fråga i en egen kategori och en bankfråga som inte finns här.
  const pickFile = async (text, size = text.length) => {
    mbtn(en ? 'Import' : 'Importera').click();
    const input = tv.modal.all().find((e) => e.tag === 'input' && e.attrs.type === 'file');
    if (!input || input.attrs.accept !== '.json,application/json') { console.log('!! inget filfält'); process.exitCode = 1; return; }
    input.files = [{ size, text: async () => text }];
    input.listeners.change[0]({ target: input });
    await sleep(5);
  };
  const mine = { id: 'egen-k1', kind: 'clue', cats: ['egen-kat-9'], tags: ['alla', 'egen'], level: 1, q: 'Vem kom sist?', a: 'Moster' };
  const shared = SV.exportRound({ name: 'Kusinkalaset', board: { categories: [{ name: 'Kusinerna', cat: 'egen-kat-9', clues: ['egen-k1', 'mus-21', 'mus-31', 'mus-41', 'finns-inte'] }], final: 'fin-1', tiebreak: [] } },
    { own: [mine], ownCats: [{ id: 'egen-kat-9', sv: 'Kusinerna' }] });
  await pickFile(JSON.stringify(shared));
  expect(tv, 'TV', 'importerad', en ? /The round Kusinkalaset is imported\. One question of your own was added\. One question was not in your version of the game/ : /Omgången Kusinkalaset är importerad\. En egen fråga lades till\. En fråga fanns inte i din version av spelet/,
    en ? /Saved rounds \(1 of at most 200\)/ : /Sparade omgångar \(1 av högst 200\)/, /Kusinkalaset/, /Kusinerna/);
  say('importerad');
  if (list.length !== 1 || own.length !== 1 || own[0].q !== mine.q || ownCats.length !== 1 || list[0].board.categories[0].clues[0] !== own[0].id) { console.log(`!! importen sparades inte: ${JSON.stringify({ list, own })}`); process.exitCode = 1; }
  // Samma fil igen: frågan används igen, och namnet får ett nummer.
  await pickFile(JSON.stringify(shared));
  expect(tv, 'TV', 'importerad igen', /Kusinkalaset \(2\)/);
  if (own.length !== 1 || list.length !== 2) { console.log('!! andra importen gjorde en kopia av frågan'); process.exitCode = 1; }
  // Fel: inte JSON, en annan sorts fil, för stor, och ett fel från servern.
  await pickFile('{ inte json');
  expect(tv, 'TV', 'inte json', en ? /The file is not a Frågekampen round\./ : /Filen är inte en omgång från Frågekampen\./);
  say('inte json');
  await pickFile('{"format":"annat"}');
  expect(tv, 'TV', 'annan fil', en ? /The file is not a Frågekampen round\./ : /Filen är inte en omgång från Frågekampen\./);
  await pickFile('{}', 300 * 1024);
  expect(tv, 'TV', 'för stor', en ? /The file is too big to be a round\./ : /Filen är för stor för att vara en omgång\./);
  say('för stor');
  await pickFile(JSON.stringify({ ...shared, v: 2 }));
  expect(tv, 'TV', 'nyare', en ? /The file comes from a newer version of Frågekampen/ : /Filen kommer från en nyare version av Frågekampen/);
  say('nyare');
  if (list.length !== 2) { console.log('!! en trasig fil ändrade listan'); process.exitCode = 1; }
  // Rutan stängs när spelet lämnar lobbyn.
  g.act({ tv: true }, { type: 'start', seq: S.seq }); feed();
  if (tv.modal.kids.length) { console.log('!! rutan står kvar efter start'); process.exitCode = 1; }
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
    endScreen(lang, [1200, 300, 0], 'alla plus');
    endScreen(lang, [800, -300, 0, -1200, 150], 'blandat');
    endScreen(lang, [-200, -500, -100], 'alla minus');
    endScreen(lang, [-400, -400, 700], 'två lägst');
  }
  console.log(`\nKollade ${checked} engelska vyer. ${process.exitCode ? 'FEL HITTADES' : 'Inga fel.'}`);
})();

