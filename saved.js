'use strict';
// Saved rounds: a random or picked round saved under a name, to be played again later.
// They are saved in saved-boards.json in the data folder, which the server writes: { v: 1, saved: [{ id, name, at, board }] }.
// board has the same id form as S.rnd in game.js: { categories: [{ name, name_en, cat, clues: [5 id] }], final: id, tiebreak: [id] }.
// Only ids and names, never question texts, and the file is never run as code.
// Everything except loadSaved and saveSaved is a pure function, so the tests can control it.

const MAX_SAVED = 200;         // at most this many saved rounds
const MAX_SAVED_NAME = 40;     // characters in a name
const MAX_BOARD_CATS = 6;      // categories on a saved board (like a random round)
const MAX_TIEBREAKS = 10;
const MAX_HEADING = 60;        // characters in a category heading
const VERSION = 1;
const ID = /^sparad-[0-9a-f]{10}$/;
// The ids of questions and categories in the bank (bank/*.js and own questions): lowercase letters, digits and hyphens.
const QID = /^[a-z0-9-]{1,80}$/;

const bad = (sv, en) => ({ error: sv, error_en: en });
// Cleans text like own category names: no control characters, one space at a time. Anything other than text becomes null.
function clean(raw) {
  if (typeof raw !== 'string') return null;
  return raw.normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
}
const len = (s) => [...s].length;
const norm = (s) => s.toLocaleLowerCase('sv');

// A name from the TV. Returns { name } or { error, error_en }.
function cleanName(raw) {
  const name = clean(raw);
  if (name === null) return bad('Namnet ska vara text.', 'The name must be text.');
  if (!name) return bad('Skriv ett namn på omgången.', 'Write a name for the round.');
  if (len(name) > MAX_SAVED_NAME) return bad(`Namnet får vara högst ${MAX_SAVED_NAME} tecken.`, `The name can be at most ${MAX_SAVED_NAME} characters.`);
  return { name };
}

// The board in id form, with nothing else (name, random, saved). Returns null if it can't be saved:
// only ids are allowed, so a board with embedded questions (questions.js) can't be saved.
function boardOf(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.categories)) return null;
  const { categories: cs, final, tiebreak = [] } = raw;
  if (!cs.length || cs.length > MAX_BOARD_CATS || typeof final !== 'string' || !QID.test(final)) return null;
  if (!Array.isArray(tiebreak) || tiebreak.length > MAX_TIEBREAKS || !tiebreak.every((x) => typeof x === 'string' && QID.test(x))) return null;
  const categories = [];
  for (const c of cs) {
    if (!c || typeof c !== 'object' || typeof c.cat !== 'string' || !QID.test(c.cat)) return null;
    const name = clean(c.name), nameEn = c.name_en === undefined ? undefined : clean(c.name_en);
    if (!name || len(name) > MAX_HEADING || nameEn === null || (nameEn && len(nameEn) > MAX_HEADING)) return null;
    if (!Array.isArray(c.clues) || c.clues.length !== 5 || !c.clues.every((x) => typeof x === 'string' && QID.test(x))) return null;
    categories.push({ name, ...(nameEn ? { name_en: nameEn } : {}), cat: c.cat, clues: [...c.clues] });
  }
  return { categories, final, tiebreak: [...tiebreak] };
}

// A name already used by another saved round, ignoring case.
const taken = (list, name, id) => list.some((x) => x.id !== id && norm(x.name) === norm(name));
const clash = (name) => bad(`Det finns redan en sparad omgång som heter ${name}. Välj ett annat namn.`, `There is already a saved round called ${name}. Choose another name.`);
const gone = () => bad('Omgången finns inte längre. Öppna listan igen.', 'The round no longer exists. Open the list again.');

// Saves board under name. newId() gives a new id, now() the time. Returns { list, entry } or { error, error_en }.
function addSaved(list, { name, board }, { newId, now = Date.now }) {
  if (list.length >= MAX_SAVED) return bad(`Det får finnas högst ${MAX_SAVED} sparade omgångar. Ta bort någon först.`, `You can have at most ${MAX_SAVED} saved rounds. Delete one first.`);
  const n = cleanName(name);
  if (n.error) return n;
  if (taken(list, n.name)) return clash(n.name);
  const b = boardOf(board);
  if (!b) return bad('Den här omgången går inte att spara. Bara slumpade och valda omgångar kan sparas.', 'This round cannot be saved. Only random and custom rounds can be saved.');
  let id;
  for (let i = 0; i < 20 && (id === undefined || list.some((x) => x.id === id)); i++) id = newId();
  if (typeof id !== 'string' || !ID.test(id) || list.some((x) => x.id === id)) return bad('Kunde inte skapa ett id. Försök igen.', 'Could not make an id. Try again.');
  const entry = { id, name: n.name, at: now(), board: b };
  return { list: [...list, entry], entry };
}
// Renames. Returns { list, entry } or { error, error_en }.
function renameSaved(list, id, name) {
  const i = typeof id === 'string' ? list.findIndex((x) => x.id === id) : -1;
  if (i < 0) return gone();
  const n = cleanName(name);
  if (n.error) return n;
  if (taken(list, n.name, id)) return clash(n.name);
  const entry = { ...list[i], name: n.name };
  return { list: list.map((x, j) => (j === i ? entry : x)), entry };
}
// Deletes one. Returns { list } or { error, error_en }.
function deleteSaved(list, id) {
  if (typeof id !== 'string' || !list.some((x) => x.id === id)) return gone();
  return { list: list.filter((x) => x.id !== id) };
}
// What the TV's list shows: name, when it was saved and the category headings. Newest first.
function summary(list) {
  return [...list].sort((a, b) => b.at - a.at)
    .map((x) => ({ id: x.id, name: x.name, at: x.at, cats: x.board.categories.map((c) => ({ name: c.name, name_en: c.name_en || c.name })) }));
}

// Checks the contents of the file. Returns { list } or { error } in Swedish.
function checkSaved(d, label = 'saved-boards.json') {
  const raw = d && typeof d === 'object' && !Array.isArray(d) ? d.saved : null;
  if (!Array.isArray(raw)) return { error: `${label} ska innehålla { "saved": [ ... ] }.` };
  if (raw.length > MAX_SAVED) return { error: `${label} har fler än ${MAX_SAVED} sparade omgångar.` };
  const list = [];
  for (const [i, x] of raw.entries()) {
    const at = `${label}, omgång nummer ${i + 1}`;
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !ID.test(x.id) || list.some((y) => y.id === x.id)) return { error: `${at}: id ska vara sparad- och tio hexsiffror, och unikt.` };
    const n = cleanName(x.name);
    if (n.error) return { error: `${at}: ${n.error}` };
    if (taken(list, n.name)) return { error: `${at}: namnet ${n.name} finns redan.` };
    if (!Number.isFinite(x.at)) return { error: `${at}: at ska vara en tid i millisekunder.` };
    const board = boardOf(x.board);
    if (!board) return { error: `${at}: board ska ha 1 till ${MAX_BOARD_CATS} kategorier med 5 id var, ett id för slutfrågan och en lista med id för skiljefrågorna.` };
    list.push({ id: x.id, name: n.name, at: x.at, board });
  }
  return { list };
}
// Reads the file. If it is missing there are no saved rounds.
function loadSaved(file) {
  const fs = require('node:fs');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { list: [] };
    return { error: `Kunde inte läsa ${file}: ${e.message}` };
  }
  let d;
  try { d = JSON.parse(text); } catch (e) { return { error: `${file} är inte giltig JSON: ${e.message}` }; }
  return checkSaved(d, file);
}
// Writes the file safely: first a temporary file readable only by the owner, then it is swapped in. Throws if that failed.
function saveSaved(file, list) {
  const fs = require('node:fs');
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ v: VERSION, saved: list }, null, 1)}\n`, { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

// Export and import: a saved round as a file, so it can be sent to someone else.
// The file: { format, v, name, board, own: { questions, categories } }. The bank's questions are only ids. The own questions
// the round uses are included as they are in egna.json, with the own categories they use. No history or statistics.
const FORMAT = 'fragekampen-round';
const ROUND_VERSION = 1;
const MAX_IMPORT_BYTES = 256 * 1024;
// A round can't use more own questions than the cells, the final question and the tiebreakers.
const MAX_IMPORT_QUESTIONS = MAX_BOARD_CATS * 5 + 1 + MAX_TIEBREAKS;
const MAX_IMPORT_CATS = MAX_IMPORT_QUESTIONS * 5 + MAX_BOARD_CATS;
const ROUND_KEYS = ['format', 'v', 'name', 'board', 'own'];
// A cell whose question doesn't exist. Empty text never exists in the bank, so repairBoard replaces it.
const GONE = '';
// An own category that wasn't in the file. It isn't in any bank, so the heading from the file stays.
const GONE_CAT = 'saknad';

const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const idsOf = (b) => [...b.categories.flatMap((c) => c.clues), b.final, ...b.tiebreak];

// What is written in the file for a saved round. own and ownCats are the own questions and categories that exist now.
function exportRound(entry, { own = [], ownCats = [] } = {}) {
  const board = boardOf(entry.board);
  const ids = new Set(idsOf(board));
  const questions = own.filter((q) => ids.has(q.id));
  const used = new Set([...questions.flatMap((q) => q.cats), ...board.categories.map((c) => c.cat)]);
  return { format: FORMAT, v: ROUND_VERSION, name: entry.name, board, own: { questions, categories: ownCats.filter((c) => used.has(c.id)) } };
}
// The file name: Frågekampen – name.json, without characters that file systems can't handle. ascii is the fallback for old browsers.
function exportFileName(name) {
  const safe = String(name).replace(/[\\/:*?"<>|\p{C}]+/gu, '-').replace(/^[.\s-]+/, '').trim() || 'omgång';
  const full = `Frågekampen – ${safe}.json`;
  const ascii = `Fragekampen - ${safe.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_')}.json`;
  return { full, ascii };
}
// Content-Disposition for the download, with the full name as UTF-8 (RFC 6266 and 5987).
function exportDisposition(name) {
  const { full, ascii } = exportFileName(name);
  const enc = encodeURIComponent(full).replace(/['()*!]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii.replace(/["\\]/g, '_')}"; filename*=UTF-8''${enc}`;
}
// A name that doesn't clash with another saved round: Julafton, Julafton (2), Julafton (3) …, at most MAX_SAVED_NAME characters.
function uniqueName(list, name) {
  if (!taken(list, name)) return name;
  for (let n = 2; ; n++) {
    const tail = ` (${n})`;
    const x = `${[...name].slice(0, MAX_SAVED_NAME - tail.length).join('').trim()}${tail}`;
    if (!taken(list, x)) return x;
  }
}
const broken = (sv, en) => bad(`Filen går inte att importera: ${sv}`, `The file cannot be imported: ${en}`);

// Reads in an exported round. data is the file's contents (already parsed as JSON). The own questions are added to the own ones
// (with new ids), but a question that already exists (same type, question and answer) is used instead of becoming a copy.
// An own category with the same name as an existing one is also reused. If the bank's questions are missing (another version of the game)
// the round is repaired with repairBoard. Then it is saved as a saved round.
// opts: base and baseCats (the bank), own and ownCats (the own ones now), saved (the list), history and rand (for repairBoard),
// newQid, newCatId and newId (new ids), now. Returns { own, ownCats, list, entry, added, reused, newCats, swapped, dropped }
// or { error, error_en }. Nothing changes until everything has passed, so an error leaves everything as it was.
function importRound(data, opts) {
  // egna.js and bank.js are loaded here, so the rest of the file doesn't need them.
  const { normalizeOwn, upsertCat, catMap } = require('./egna.js');
  const { repairBoard, KINDS, AUDIENCE, FIELDS, OWN_CAT_ID } = require('./bank.js');
  const { base, baseCats, own = [], ownCats = [], saved = [], history, rand, newQid, newCatId, newId, now = Date.now } = opts;
  if (!plain(data) || data.format !== FORMAT) return bad('Filen är inte en omgång från Frågekampen.', 'The file is not a Frågekampen round.');
  if (data.v !== ROUND_VERSION) {
    return Number.isInteger(data.v) && data.v > ROUND_VERSION ? bad('Filen kommer från en nyare version av Frågekampen. Uppdatera spelet och försök igen.', 'The file comes from a newer version of Frågekampen. Update the game and try again.')
      : bad('Filen är inte en omgång från Frågekampen.', 'The file is not a Frågekampen round.');
  }
  const odd = Object.keys(data).find((k) => !ROUND_KEYS.includes(k));
  if (odd) return broken(`okänt fält ${odd.slice(0, 40)}.`, `unknown field ${odd.slice(0, 40)}.`);
  if (saved.length >= MAX_SAVED) return bad(`Det får finnas högst ${MAX_SAVED} sparade omgångar. Ta bort någon först.`, `You can have at most ${MAX_SAVED} saved rounds. Delete one first.`);
  const n = cleanName(data.name);
  if (n.error) return broken(n.error, n.error_en);
  const board = boardOf(data.board);
  if (!board) return broken(`omgången ska ha 1 till ${MAX_BOARD_CATS} kategorier med 5 frågor var och en slutfråga.`, `the round must have 1 to ${MAX_BOARD_CATS} categories with 5 questions each, and a final question.`);

  // The own questions and categories in the file. Only the shape is checked here; the contents are checked as in the editor.
  const fileOwn = data.own === undefined ? { questions: [], categories: [] } : data.own;
  if (!plain(fileOwn) || Object.keys(fileOwn).some((k) => k !== 'questions' && k !== 'categories')) return broken('own ska ha questions och categories.', 'own must have questions and categories.');
  const fq = fileOwn.questions === undefined ? [] : fileOwn.questions, fc = fileOwn.categories === undefined ? [] : fileOwn.categories;
  if (!Array.isArray(fq) || fq.length > MAX_IMPORT_QUESTIONS) return broken(`högst ${MAX_IMPORT_QUESTIONS} egna frågor.`, `at most ${MAX_IMPORT_QUESTIONS} questions of your own.`);
  if (!Array.isArray(fc) || fc.length > MAX_IMPORT_CATS) return broken(`för många egna kategorier.`, 'too many categories of your own.');
  const fileCats = new Map();
  for (const [i, c] of fc.entries()) {
    if (!plain(c) || Object.keys(c).some((k) => !['id', 'sv', 'en'].includes(k)) || typeof c.id !== 'string' || c.id.length > 80 || !OWN_CAT_ID.test(c.id) || fileCats.has(c.id)) {
      return broken(`egen kategori nummer ${i + 1} är trasig.`, `category of your own number ${i + 1} is broken.`);
    }
    fileCats.set(c.id, c);
  }
  const fileQs = new Map();
  for (const [i, q] of fq.entries()) {
    if (!plain(q) || Object.keys(q).some((k) => !FIELDS.includes(k)) || typeof q.id !== 'string' || !QID.test(q.id) || fileQs.has(q.id) || !KINDS.includes(q.kind)
      || !Array.isArray(q.cats) || !q.cats.every((c) => typeof c === 'string') || (q.tags !== undefined && (!Array.isArray(q.tags) || !q.tags.every((t) => typeof t === 'string')))) {
      return broken(`egen fråga nummer ${i + 1} är trasig.`, `question of your own number ${i + 1} is broken.`);
    }
    fileQs.set(q.id, q);
  }

  // Every id on the board: an own question from the file, a question in the bank, or one that is missing and gets repaired later.
  // A question of the wrong type (e.g. a final question in a cell) means the file is broken.
  const byId = new Map(base.map((q) => [q.id, q]));
  let swapped = 0;
  const kindName = { clue: ['en vanlig fråga', 'a normal question'], final: ['en slutfråga', 'a final question'], tiebreak: ['en skiljefråga', 'a tiebreaker'] };
  const refs = [...board.categories.flatMap((c) => c.clues.map((x) => [x, 'clue'])), [board.final, 'final'], ...board.tiebreak.map((x) => [x, 'tiebreak'])];
  for (const [x, kind] of refs) {
    const q = fileQs.get(x) || byId.get(x);
    if (!q) swapped++;
    else if (q.kind !== kind) return broken(`${x} är inte ${kindName[kind][0]}.`, `${x} is not ${kindName[kind][1]}.`);
  }

  // Own categories in use, in the file's order. The same name as an existing category (Swedish or English,
  // ignoring case): that one is used. Otherwise it becomes a new own category.
  const usedQs = [...new Set(refs.map(([x]) => x))].filter((x) => fileQs.has(x)).map((x) => fileQs.get(x));
  const usedCats = new Set([...usedQs.flatMap((q) => q.cats), ...board.categories.map((c) => c.cat)]);
  let cats = ownCats, newCats = 0;
  const catId = new Map();
  for (const [id, c] of fileCats) {
    if (!usedCats.has(id)) continue;
    const sv = clean(c.sv), en = c.en === undefined || c.en === null ? '' : clean(c.en);
    if (!sv || en === null) return broken(`en egen kategori saknar namn.`, 'a category of your own has no name.');
    const all = catMap(baseCats, cats);
    const same = Object.keys(all).find((k) => [all[k].sv, all[k].en].some((y) => typeof y === 'string' && norm(y) === norm(sv)));
    if (same) { catId.set(id, same); continue; }
    let r = upsertCat(cats, en ? { sv, en } : { sv }, { base: baseCats, newId: newCatId });
    // If only the English name clashes with another category, it is removed.
    if (r.error && en) r = upsertCat(cats, { sv }, { base: baseCats, newId: newCatId });
    if (r.error) return broken(`kategorin ${sv.slice(0, MAX_HEADING)}: ${r.error}`, `the category ${sv.slice(0, MAX_HEADING)}: ${r.error_en}`);
    cats = r.cats;
    newCats++;
    catId.set(id, r.category.id);
  }
  const allCats = catMap(baseCats, cats);
  const mapCat = (c) => (OWN_CAT_ID.test(c) ? catId.get(c) : Object.hasOwn(baseCats, c) ? c : undefined);

  // The own questions, checked like a new question in the editor.
  let mine = own, added = 0, reused = 0;
  const qId = new Map();
  for (const [i, q] of usedQs.entries()) {
    const kind = q.kind, qq = clean(q.q), aa = clean(q.a);
    const twin = qq && aa && mine.find((x) => x.kind === kind && x.q === qq && x.a === aa);
    if (twin) { qId.set(q.id, twin.id); reused++; continue; }
    const input = { kind, cats: [...new Set(q.cats.map(mapCat).filter(Boolean))], tag: (q.tags || []).find((t) => AUDIENCE.includes(t)) || 'alla' };
    if (kind === 'clue') input.level = q.level;
    for (const k of ['q', 'a', 'accept', 'fact', 'q_en', 'a_en', 'accept_en', 'fact_en', 'cat', 'cat_en', 'src']) if (q[k] !== undefined) input[k] = q[k];
    const r = normalizeOwn(input, { cats: allCats, base, own: mine, newId: newQid });
    if (r.error) return broken(`egen fråga nummer ${i + 1}: ${r.error}`, `question of your own number ${i + 1}: ${r.error_en}`);
    mine = [...mine, r.question];
    added++;
    qId.set(q.id, r.question.id);
  }

  // The board with the new ids. The category headings are taken from the categories as they are named here.
  const ref = (x) => (fileQs.has(x) ? qId.get(x) : byId.has(x) ? x : GONE);
  const raw = {
    categories: board.categories.map((c) => {
      const cat = OWN_CAT_ID.test(c.cat) ? catId.get(c.cat) || GONE_CAT : c.cat;
      const named = Object.hasOwn(allCats, cat) ? { name: allCats[cat].sv, name_en: allCats[cat].en } : { name: c.name, ...(c.name_en ? { name_en: c.name_en } : {}) };
      return { ...named, cat, clues: c.clues.map(ref) };
    }),
    final: ref(board.final), tiebreak: board.tiebreak.map(ref),
  };
  const fixed = repairBoard(raw, { bank: { cats: allCats, questions: [...base, ...mine] }, rand, history });
  const done = fixed && boardOf(fixed);
  if (!done) {
    return bad('Omgången går inte att importera: för många av dess frågor finns inte i den här versionen av spelet.',
      'The round cannot be imported: too many of its questions are not in this version of the game.');
  }
  const s = addSaved(saved, { name: uniqueName(saved, n.name), board: done }, { newId, now });
  if (s.error) return s;
  return { own: mine, ownCats: cats, list: s.list, entry: s.entry, added, reused, newCats, swapped, dropped: board.categories.length - done.categories.length };
}

module.exports = { cleanName, boardOf, addSaved, renameSaved, deleteSaved, summary, checkSaved, loadSaved, saveSaved,
  exportRound, exportFileName, exportDisposition, importRound, uniqueName,
  MAX_SAVED, MAX_SAVED_NAME, MAX_BOARD_CATS, MAX_IMPORT_BYTES, MAX_IMPORT_QUESTIONS, FORMAT };
