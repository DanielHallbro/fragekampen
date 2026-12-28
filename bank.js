'use strict';
// Frågebanken: läser bank/*.js, kontrollerar frågorna, slår upp id i omgångarna och slumpar tavlor.
// Allt utom loadBank är rena funktioner utan filer eller nätverk, så att testerna kan styra dem.
const KINDS = ['clue', 'final', 'tiebreak'];
const AUDIENCE = ['ung', 'äldre', 'alla'];
const OWN = 'egen';         // taggen på frågor som användaren har skrivit själv
// Egna kategorier har id som egen-kat-<hex> och finns bara i bank/egna.json. Bara egna frågor får använda dem.
const OWN_CAT_ID = /^egen-kat-[0-9a-f]+$/;
const OWN_FILE = 'bank/egna.json';
// Textfälten i en fråga. Bara de följer med till spelet.
const TEXT = ['q', 'a', 'accept', 'fact', 'q_en', 'a_en', 'accept_en', 'fact_en', 'cat', 'cat_en'];
const FIELDS = ['id', 'kind', 'cats', 'tags', 'level', 'src', ...TEXT];
// En slumpad omgång tar inga frågor som använts de senaste så här många omgångarna.
const RECENT_ROUNDS = 2;
// Effektiv nivå: efter minst STAT_MIN_ASKED gånger flyttas en fråga upp en nivå om högst HARD_RATE av gångerna
// gav rätt svar, och ner en nivå om minst EASY_RATE gav rätt.
const STAT_MIN_ASKED = 3;
const HARD_RATE = 0.25;
const EASY_RATE = 0.85;
const BOARD_CATS = 6;
const TIEBREAKS = 3;
// Så många försök med olika ordning på kategorierna innan generatorn nöjer sig med färre än sex.
const ATTEMPTS = 40;
const RANDOM_NAME = { name: 'Slumpad omgång', name_en: 'Random round' };

const str = (x) => typeof x === 'string' && x.trim() !== '';
const alts = (x) => (x === undefined ? [] : [].concat(x));

// De valfria textfälten. Returnerar ett felmeddelande eller null. Används också av checkBoards i game.js.
function checkText(o, at) {
  for (const k of ['accept', 'accept_en']) if (o[k] !== undefined && !alts(o[k]).every(str)) return `${at}: ${k} ska vara text eller en lista med text.`;
  for (const k of ['fact', 'q_en', 'a_en', 'fact_en', 'cat_en']) if (o[k] !== undefined && !str(o[k])) return `${at}: ${k} ska vara text.`;
  return null;
}

// Läser bank/categories.js och alla andra .js-filer i mappen. Varje fil ska exportera en lista med frågor.
// files[i] är filen som questions[i] kom från, för felmeddelanden.
// readdir listar mappen. Den packade appen (tools/build.js) ger en som listar de inbyggda filerna.
function loadBank(folder, { readdir } = {}) {
  const fs = require('node:fs'), path = require('node:path'), dir = path.resolve(folder);
  const cats = require(path.join(dir, 'categories.js'));
  const questions = [], files = [];
  for (const f of (readdir || fs.readdirSync)(dir).filter((x) => x.endsWith('.js') && x !== 'categories.js').sort()) {
    const list = require(path.join(dir, f));
    if (!Array.isArray(list)) throw new Error(`bank/${f} ska exportera en lista med frågor.`);
    for (const q of list) { questions.push(q); files.push(`bank/${f}`); }
  }
  return { cats, questions, files };
}

// Kontrollerar banken. Returnerar ett felmeddelande på svenska, eller null om allt är rätt.
// En egen kategori (OWN_CAT_ID) får bara användas av frågor från bank/egna.json, alltså där files[i] är OWN_FILE.
function checkBank(bank) {
  const { cats, questions, files = [] } = bank || {};
  if (!cats || typeof cats !== 'object' || Array.isArray(cats)) return 'bank/categories.js ska exportera ett objekt med kategorier.';
  for (const [id, c] of Object.entries(cats)) if (!c || !str(c.sv) || !str(c.en)) return `bank/categories.js: kategorin "${id}" ska ha sv och en som text.`;
  if (!Array.isArray(questions)) return 'Frågebanken ska vara en lista med frågor.';
  const ids = new Set();
  for (const [i, q] of questions.entries()) {
    const file = files[i] || 'banken';
    if (!q || typeof q !== 'object') return `${file}, fråga nummer ${i + 1}: ska vara ett objekt.`;
    if (!str(q.id) || !/^[a-z0-9][a-z0-9-]*$/.test(q.id)) return `${file}, fråga nummer ${i + 1}: id ska vara text med små bokstäver a-z, siffror och bindestreck.`;
    const at = `${file}, ${q.id}`;
    if (ids.has(q.id)) return `${at}: id finns redan. Varje fråga ska ha ett eget id.`;
    ids.add(q.id);
    const odd = Object.keys(q).find((k) => !FIELDS.includes(k));
    if (odd) return `${at}: okänt fält ${odd}.`;
    if (!KINDS.includes(q.kind)) return `${at}: kind ska vara ${KINDS.join(', ')}.`;
    if (!Array.isArray(q.cats) || !q.cats.length) return `${at}: cats ska vara en lista med minst en kategori.`;
    for (const c of q.cats) {
      if (typeof c !== 'string' || !Object.hasOwn(cats, c)) return `${at}: kategorin "${c}" finns inte i ${OWN_CAT_ID.test(c) ? 'de egna kategorierna' : 'bank/categories.js'}.`;
      if (OWN_CAT_ID.test(c) && files[i] !== OWN_FILE) return `${at}: "${c}" är en egen kategori. Den får bara användas av egna frågor i ${OWN_FILE}.`;
    }
    if (new Set(q.cats).size !== q.cats.length) return `${at}: samma kategori står två gånger i cats.`;
    if (!Array.isArray(q.tags) || q.tags.some((t) => ![...AUDIENCE, OWN].includes(t)) || q.tags.filter((t) => AUDIENCE.includes(t)).length !== 1
      || new Set(q.tags).size !== q.tags.length) return `${at}: tags ska ha precis en av ${AUDIENCE.join(', ')}, och kanske ${OWN}.`;
    if (q.kind === 'clue' && !(Number.isInteger(q.level) && q.level >= 1 && q.level <= 5)) return `${at}: level ska vara 1 till 5 (100 till 500 poäng).`;
    if (q.kind !== 'clue' && q.level !== undefined) return `${at}: bara vanliga frågor har level.`;
    if (!str(q.q) || !str(q.a)) return `${at}: q och a ska vara text.`;
    if (q.cat !== undefined && !str(q.cat)) return `${at}: cat ska vara text.`;
    if (q.kind !== 'final' && (q.cat !== undefined || q.cat_en !== undefined)) return `${at}: bara slutfrågor har cat.`;
    const e = checkText(q, at);
    if (e) return e;
    const urls = alts(q.src);
    if (q.src === undefined ? !q.tags.includes(OWN) : !urls.length || !urls.every((u) => typeof u === 'string' && /^https?:\/\/\S+$/.test(u))) {
      return `${at}: src ska vara en kontrollerad källa, en URL eller en lista med URL:er.`;
    }
  }
  return null;
}

// Bara textfälten, plus id så att spelet kan föra statistik.
function toClue(q) {
  const o = { id: q.id };
  for (const k of TEXT) if (q[k] !== undefined) o[k] = q[k];
  return o;
}

// Byter id mot frågorna i banken. Frågor som står direkt i omgången lämnas som de är.
// Returnerar { boards } eller { error } på svenska.
function resolveBoards(raw, bank) {
  if (!Array.isArray(raw)) return { boards: raw };
  const byId = new Map(bank.questions.map((q) => [q.id, q]));
  const name = { clue: 'en vanlig fråga', final: 'en slutfråga', tiebreak: 'en skiljefråga' };
  let error = null;
  const look = (x, kind, at) => {
    if (typeof x !== 'string') return x;
    const q = byId.get(x);
    if (!q) { error = error || `${at}: id "${x}" finns inte i frågebanken.`; return null; }
    if (q.kind !== kind) { error = error || `${at}: "${x}" är inte ${name[kind]}.`; return null; }
    const o = toClue(q);
    // En slutfråga utan egen rubrik får sin första kategori som rubrik.
    if (kind === 'final' && o.cat === undefined) { o.cat = bank.cats[q.cats[0]].sv; o.cat_en = bank.cats[q.cats[0]].en; }
    return o;
  };
  const boards = raw.map((b, i) => {
    if (!b || typeof b !== 'object') return b;
    const bn = b.name || `Omgång nummer ${i + 1}`;
    const o = { ...b };
    if (Array.isArray(b.categories)) {
      o.categories = b.categories.map((c) => (c && Array.isArray(c.clues)
        ? { ...c, clues: c.clues.map((k, r) => look(k, 'clue', `${bn}, ${c.name}, fråga ${r + 1}`)) } : c));
    }
    if (b.final !== undefined) o.final = look(b.final, 'final', `${bn}, slutfrågan`);
    if (Array.isArray(b.tiebreak)) o.tiebreak = b.tiebreak.map((t, j) => look(t, 'tiebreak', `${bn}, skiljefråga ${j + 1}`));
    return o;
  });
  return error ? { error } : { boards };
}

// Grundnivån justerad efter hur ofta frågan har besvarats rätt.
function effLevel(q, stat) {
  if (!stat || !(stat.asked >= STAT_MIN_ASKED)) return q.level;
  const rate = stat.correct / stat.asked;
  if (rate <= HARD_RATE) return Math.min(5, q.level + 1);
  if (rate >= EASY_RATE) return Math.max(1, q.level - 1);
  return q.level;
}

// Frågor som använts de senaste RECENT_ROUNDS omgångarna.
function recent(history) {
  const H = history || {}, round = H.round || 0, used = H.used || {};
  return (id) => Object.hasOwn(used, id) && used[id] > round - RECENT_ROUNDS;
}

const shuffle = (list, rand) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const pickOne = (list, rand) => list[Math.floor(rand() * list.length)];

// Filtret i kategoriväljaren. aud: '' = alla frågor, 'alla' = bara frågor som passar alla,
// 'ung' eller 'äldre' = den publiken plus frågor som passar alla. own = bara egna frågor (taggen egen).
const AUD_FILTERS = ['', 'alla', 'ung', 'äldre'];
function pickFilter({ aud = '', own = false } = {}) {
  return (q) => (!own || q.tags.includes(OWN)) && (!aud || q.tags.includes(aud) || (aud !== 'alla' && q.tags.includes('alla')));
}
const toPass = (tagFilter) => (Array.isArray(tagFilter) ? (q) => q.tags.some((t) => tagFilter.includes(t)) : typeof tagFilter === 'function' ? tagFilter : () => true);

// Vanliga frågor som får användas nu, per kategori och effektiv nivå: kategori -> { 1: [frågor], ..., 5: [frågor] }.
// Frågor från de senaste RECENT_ROUNDS omgångarna räknas inte.
function available({ bank, tagFilter, history }) {
  const used = recent(history), stats = (history && history.stats) || {}, pass = toPass(tagFilter);
  const index = {};
  for (const q of bank.questions) {
    if (q.kind !== 'clue' || used(q.id) || !pass(q)) continue;
    const lvl = effLevel(q, stats[q.id]);
    for (const c of q.cats) ((index[c] = index[c] || { 1: [], 2: [], 3: [], 4: [], 5: [] })[lvl]).push(q);
  }
  return index;
}

// Hur många frågor som finns att ta per kategori och nivå, för varje filter i väljaren.
// Returnerar [{ id, sv, en, own?, n: { 'aud|own': [nivå 1, ..., nivå 5] } }], där own i n är 0 eller 1. own: true är en egen kategori.
// Inga frågetexter.
function catCounts({ bank, history }) {
  const out = Object.entries(bank.cats).map(([id, c]) => ({ id, sv: c.sv, en: c.en, ...(c.own ? { own: true } : {}), n: {} }));
  for (const aud of AUD_FILTERS) {
    for (const own of [0, 1]) {
      const index = available({ bank, history, tagFilter: pickFilter({ aud, own: !!own }) });
      for (const c of out) c.n[`${aud}|${own}`] = [1, 2, 3, 4, 5].map((l) => (index[c.id] ? index[c.id][l].length : 0));
    }
  }
  return out;
}

// Slumpar en tavla ur banken.
// cats: kategorier som ska vara med först, i ordning (resten slumpas). tagFilter: lista med taggar, där frågan
// måste ha minst en, eller en funktion (fråga) => true/false. rand: slumpkälla som ger 0 <= x < 1.
// history: { round, used, stats } från history.js. name: omgångens namn, { name, name_en }.
// Returnerar { board, missing } i samma form som omgångarna i questions.js (med id), eller { error, error_en }.
// missing är de önskade kategorierna som inte gick att fylla.
// Kategorier som liknar varandra för mycket för att stå på samma slumpade tavla. Kategorier som användaren har valt själv
// får alltid vara med, men slumpen lägger inte till en kategori ur en grupp som redan finns på tavlan.
const OVERLAP = [['film-tv', 'svensk-film-tv'], ['historia', 'svensk-historia'], ['mat-dryck', 'godis'], ['geografi', 'europa', 'varlden', 'stader']];
const overlapGroup = (c) => OVERLAP.findIndex((g) => g.includes(c));

function makeBoard({ bank, cats = [], tagFilter, rand = Math.random, history, size = BOARD_CATS, name = RANDOM_NAME } = {}) {
  const used = recent(history), pass = toPass(tagFilter);
  const index = available({ bank, tagFilter, history });
  const wanted = cats.filter((c, i) => Object.hasOwn(bank.cats, c) && cats.indexOf(c) === i).slice(0, size);
  const others = Object.keys(bank.cats).filter((c) => !wanted.includes(c) && index[c]);
  // Mjuk balans: välj helst den publik som det finns minst av hittills. 'alla' passar alltid.
  const OTHER = { ung: 'äldre', äldre: 'ung' };
  const audience = (q) => q.tags.find((t) => AUDIENCE.includes(t));
  function attempt() {
    const taken = new Set(), count = { ung: 0, äldre: 0, alla: 0 }, out = [], groups = new Set();
    const score = (q) => { const t = audience(q); return OTHER[t] ? count[t] - count[OTHER[t]] : 0; };
    for (const c of [...wanted, ...shuffle(others, rand)]) {
      if (out.length >= size) break;
      if (!index[c]) continue;
      const group = overlapGroup(c);
      if (group >= 0 && groups.has(group) && !wanted.includes(c)) continue;
      const picked = [];
      for (let lvl = 1; lvl <= 5; lvl++) {
        const free = index[c][lvl].filter((q) => !taken.has(q.id) && !picked.includes(q));
        if (!free.length) break;
        const best = Math.min(...free.map(score));
        const q = pickOne(shuffle(free.filter((x) => score(x) === best), rand), rand);
        picked.push(q);
        count[audience(q)]++;
      }
      if (picked.length < 5) { for (const q of picked) count[audience(q)]--; continue; }
      for (const q of picked) taken.add(q.id);
      if (group >= 0) groups.add(group);
      out.push({ cat: c, clues: picked.map((q) => q.id) });
    }
    return out;
  }
  let best = [];
  for (let i = 0; i < ATTEMPTS && best.length < size; i++) {
    const a = attempt();
    if (a.length > best.length) best = a;
    // Utan slump i ordningen blir alla försök lika.
    if (!others.length) break;
  }
  // Slutfråga och skiljefrågor: helst sådana som klarar filtret och inte använts nyss.
  const pool = (kind) => {
    const ofKind = bank.questions.filter((q) => q.kind === kind);
    const ok = ofKind.filter(pass);
    const base = ok.length ? ok : ofKind;
    return [...shuffle(base.filter((q) => !used(q.id)), rand), ...shuffle(base.filter((q) => used(q.id)), rand)];
  };
  const finals = pool('final');
  if (!best.length || !finals.length) {
    return { error: 'Frågebanken räcker inte till en slumpad omgång. Det behövs minst en kategori med en fråga på varje nivå och en slutfråga.',
      error_en: 'The question bank is too small for a random round. It needs at least one category with a question at every level, and a final question.' };
  }
  const board = { name: name.name, name_en: name.name_en, random: true,
    categories: best.map((x) => ({ name: bank.cats[x.cat].sv, name_en: bank.cats[x.cat].en, cat: x.cat, clues: x.clues })),
    final: finals[0].id, tiebreak: pool('tiebreak').slice(0, TIEBREAKS).map((q) => q.id) };
  return { board, missing: wanted.filter((c) => !best.some((x) => x.cat === c)) };
}

// Alla id som en omgång använder: rutor, slutfråga och skiljefrågor. Frågor utan id räknas inte.
function boardIds(b) {
  const ids = [...b.categories.flatMap((c) => c.clues), b.final, ...(b.tiebreak || [])].map((x) => (typeof x === 'string' ? x : x && x.id));
  return ids.filter((x) => typeof x === 'string');
}

// En sparad slumpad omgång (med id) där frågor har försvunnit ur banken, t.ex. en egen fråga som tagits bort.
// En saknad ruta byts mot en annan fråga på samma nivå, helst i samma kategori och helst en som inte använts nyss.
// En kategori som inte går att laga tas bort. En saknad slutfråga byts, saknade skiljefrågor tas bort.
// Returnerar omgången (samma objekt om inget saknades), eller null om den inte går att laga.
function repairBoard(raw, { bank, rand = Math.random, history } = {}) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.categories)) return null;
  const byId = new Map(bank.questions.map((q) => [q.id, q]));
  const ok = (x, kind) => (typeof x === 'string' ? byId.has(x) && byId.get(x).kind === kind : !!x && typeof x === 'object');
  const cluesOk = (c) => c && Array.isArray(c.clues) && c.clues.length === 5 && c.clues.every((x) => ok(x, 'clue'));
  if (raw.categories.every(cluesOk) && ok(raw.final, 'final') && (raw.tiebreak || []).every((x) => ok(x, 'tiebreak'))) return raw;
  const used = recent(history), stats = (history && history.stats) || {};
  const taken = new Set(boardIds({ ...raw, categories: raw.categories.filter((c) => c && Array.isArray(c.clues)) }).filter((id) => byId.has(id)));
  const choose = (list) => {
    const fresh = list.filter((q) => !used(q.id)), pool = fresh.length ? fresh : list;
    return pool.length ? pickOne(pool, rand) : null;
  };
  const categories = [];
  for (const c of raw.categories) {
    if (!c || !Array.isArray(c.clues) || c.clues.length !== 5) continue;
    const clues = [];
    for (const [r, x] of c.clues.entries()) {
      if (ok(x, 'clue')) { clues.push(x); continue; }
      const free = bank.questions.filter((q) => q.kind === 'clue' && !taken.has(q.id) && effLevel(q, stats[q.id]) === r + 1);
      const q = choose(free.filter((y) => y.cats.includes(c.cat))) || choose(free);
      if (!q) break;
      taken.add(q.id);
      clues.push(q.id);
    }
    if (clues.length === 5) categories.push({ ...c, clues });
  }
  let final = raw.final;
  if (!ok(final, 'final')) {
    const q = choose(bank.questions.filter((y) => y.kind === 'final' && !taken.has(y.id)));
    if (!q) return null;
    final = q.id;
  }
  if (!categories.length) return null;
  return { ...raw, categories, final, tiebreak: (raw.tiebreak || []).filter((x) => ok(x, 'tiebreak')) };
}

// Kategorierna som inte gick att fylla, med vilka nivåer som saknar frågor. Till felmeddelandet i väljaren.
// Returnerar [{ cat, levels: [nivåer utan frågor] }]. En tom lista betyder att frågorna fanns men inte räckte till alla.
function gaps({ bank, cats, tagFilter, history }) {
  const index = available({ bank, tagFilter, history });
  return cats.map((c) => ({ cat: c, levels: [1, 2, 3, 4, 5].filter((l) => !index[c] || !index[c][l].length) }));
}

module.exports = { OVERLAP, loadBank, checkBank, checkText, resolveBoards, effLevel, makeBoard, boardIds, recent, available, catCounts, pickFilter, repairBoard, gaps,
  KINDS, AUDIENCE, AUD_FILTERS, OWN, OWN_CAT_ID, OWN_FILE, TEXT, FIELDS, RECENT_ROUNDS, STAT_MIN_ASKED, HARD_RATE, EASY_RATE, BOARD_CATS, TIEBREAKS, RANDOM_NAME };

// Läser banken och questions.js från projektmappen och slår upp id. Returnerar { bank, boards, base, own, baseCats, ownCats } eller { error }.
// egnaFile: de egna frågorna och kategorierna (bank/egna.json). De läses bara om filen anges och finns. base är frågorna från
// bank/*.js och own de egna. baseCats är bank/categories.js och ownCats de egna kategorierna ([{ id, sv, en? }]).
// bank.cats har båda, och en egen kategori har own: true. checkBoards i game.js kontrollerar sedan omgångarna.
// questionsFile: en annan questions.js än projektmappens (användarens egen i den packade appen). readdir: se loadBank.
function loadAll(dir, { egnaFile, questionsFile, readdir } = {}) {
  const path = require('node:path'), root = path.resolve(dir);
  let bank, raw, own = [], ownCats = [];
  try { bank = loadBank(path.join(root, 'bank'), { readdir }); } catch (e) { return { error: `Kunde inte läsa frågebanken: ${e.message}` }; }
  const reserved = Object.keys(bank.cats || {}).find((id) => OWN_CAT_ID.test(id));
  if (reserved) return { error: `Fel i frågebanken: bank/categories.js: id som "${reserved}" är till för egna kategorier. Välj ett annat id.` };
  const bad = checkBank(bank);
  if (bad) return { error: `Fel i frågebanken: ${bad}` };
  const base = bank.questions, baseCats = bank.cats;
  if (egnaFile) {
    const E = require('./egna.js');
    const r = E.loadOwn(egnaFile, { cats: baseCats, base });
    if (r.error) return { error: r.error };
    own = r.own;
    ownCats = r.cats;
    bank = { cats: E.catMap(baseCats, ownCats), questions: [...base, ...own], files: [...bank.files, ...own.map(() => OWN_FILE)] };
  }
  const qFile = questionsFile || path.join(root, 'questions.js');
  try { raw = require(qFile); } catch (e) { return { error: `Kunde inte läsa ${questionsFile ? qFile : 'questions.js'}: ${e.message}` }; }
  const r = resolveBoards(raw, bank);
  if (r.error) return { error: `Fel i questions.js: ${r.error}` };
  return { bank, boards: r.boards, base, own, baseCats, ownCats };
}
module.exports.loadAll = loadAll;
