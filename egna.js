'use strict';
// Own questions and own categories, which the user writes in the editor. They are saved in bank/egna.json, which the server writes:
// { v: 2, categories: [{ id, sv, en? }], questions: [...] }. A file with v: 1 has only questions and is read as if categories were empty.
// The file is JSON and is never run as code. Each question has the same format as bank/*.js and the tag egen.
// Everything except loadOwn and saveOwn is a pure function, so the tests can control it.
const { checkBank, KINDS, AUDIENCE, OWN, OWN_CAT_ID, OWN_FILE } = require('./bank.js');

// At most this many own questions, and texts at most this long.
const MAX_OWN = 2000;
const MAX = { q: 300, a: 120, accept: 120, fact: 500, cat: 60, src: 500 };
const MAX_ALTS = 12;        // accepted answers per language
const MAX_SRC = 5;          // sources per question
const MAX_CATS = 5;         // categories per question
const INPUT = ['id', 'kind', 'cats', 'tag', 'level', 'q', 'a', 'accept', 'fact', 'q_en', 'a_en', 'accept_en', 'fact_en', 'cat', 'cat_en', 'src'];
const FILE_NAME = OWN_FILE;
const VERSION = 2;
// Own categories: at most this many, and names of at most this many characters.
const MAX_OWN_CATS = 200;
const MAX_CAT_NAME = 40;
const CAT_INPUT = ['id', 'sv', 'en'];

// Errors in both languages, since the editor shows the language the computer has chosen.
const bad = (sv, en) => ({ error: sv, error_en: en });
// Cleans text: no control characters, one space at a time. Empty text becomes ''. Anything other than text becomes null.
function clean(raw) {
  if (typeof raw !== 'string') return null;
  return raw.normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
}
const len = (s) => [...s].length;
// "a, b, c" or ['a', 'b'] becomes a list without empty items. undefined becomes [].
function list(raw, split) {
  if (raw === undefined || raw === null) return [];
  const parts = Array.isArray(raw) ? raw : [raw];
  if (!parts.every((x) => typeof x === 'string')) return null;
  return parts.flatMap((x) => (split ? x.split(split) : [x])).map(clean).filter(Boolean);
}
const LABEL = { q: ['frågan', 'the question'], a: ['svaret', 'the answer'], fact: ['faktan', 'the fact'], q_en: ['den engelska frågan', 'the English question'],
  a_en: ['det engelska svaret', 'the English answer'], fact_en: ['den engelska faktan', 'the English fact'], cat: ['rubriken', 'the heading'], cat_en: ['den engelska rubriken', 'the English heading'] };

// Turns a question from the editor into a question in the bank's format. own is the existing own questions, base the questions in bank/*.js.
// input.id is set when a question is edited. newId() gives a new id. Returns { question } or { error, error_en }.
function normalizeOwn(input, { cats, base = [], own = [], newId }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return bad('Frågan ska vara ett objekt.', 'The question must be an object.');
  const odd = Object.keys(input).find((k) => !INPUT.includes(k));
  if (odd) return bad(`Okänt fält: ${odd}.`, `Unknown field: ${odd}.`);
  let id = input.id;
  if (id !== undefined) {
    if (typeof id !== 'string' || !own.some((x) => x.id === id)) return bad('Frågan finns inte längre. Ladda om sidan.', 'The question no longer exists. Reload the page.');
  } else {
    if (own.length >= MAX_OWN) return bad(`Det får finnas högst ${MAX_OWN} egna frågor.`, `You can have at most ${MAX_OWN} questions of your own.`);
    const ids = new Set([...base, ...own].map((x) => x.id));
    for (let i = 0; i < 20 && (id === undefined || ids.has(id)); i++) id = newId();
    if (ids.has(id) || !/^egen-[a-z0-9-]+$/.test(id)) return bad('Kunde inte skapa ett id. Försök igen.', 'Could not make an id. Try again.');
  }
  const kind = input.kind === undefined ? 'clue' : input.kind;
  if (!KINDS.includes(kind)) return bad('Välj vanlig fråga, slutfråga eller skiljefråga.', 'Choose a normal question, a final question or a tiebreaker.');
  const qc = Array.isArray(input.cats) ? input.cats : [];
  if (!qc.length || qc.length > MAX_CATS || !qc.every((c) => typeof c === 'string' && Object.hasOwn(cats, c)) || new Set(qc).size !== qc.length) {
    return bad(`Välj 1 till ${MAX_CATS} kategorier ur listan.`, `Choose 1 to ${MAX_CATS} categories from the list.`);
  }
  const tag = input.tag === undefined ? 'alla' : input.tag;
  if (!AUDIENCE.includes(tag)) return bad(`Publiken ska vara ${AUDIENCE.join(', ')}.`, 'The audience must be alla, ung or äldre.');
  const level = typeof input.level === 'string' && /^[1-5]$/.test(input.level) ? Number(input.level) : input.level;
  if (kind === 'clue' && !(Number.isInteger(level) && level >= 1 && level <= 5)) return bad('Välj nivå 1 till 5 (100 till 500 poäng).', 'Choose level 1 to 5 (100 to 500 points).');
  const o = { id, kind, cats: [...qc], tags: [tag, OWN] };
  if (kind === 'clue') o.level = level;
  for (const k of ['q', 'a', 'fact', 'q_en', 'a_en', 'fact_en', 'cat', 'cat_en']) {
    if (input[k] === undefined || input[k] === null) continue;
    const v = clean(input[k]);
    if (v === null) return bad(`${LABEL[k][0][0].toUpperCase()}${LABEL[k][0].slice(1)} ska vara text.`, `${LABEL[k][1][0].toUpperCase()}${LABEL[k][1].slice(1)} must be text.`);
    if (!v) continue;
    const max = MAX[k.replace('_en', '')];
    if (len(v) > max) return bad(`${LABEL[k][0][0].toUpperCase()}${LABEL[k][0].slice(1)} får vara högst ${max} tecken.`, `${LABEL[k][1][0].toUpperCase()}${LABEL[k][1].slice(1)} can be at most ${max} characters.`);
    if ((k === 'cat' || k === 'cat_en') && kind !== 'final') continue;
    o[k] = v;
  }
  if (!o.q || !o.a) return bad('Fyll i både frågan och svaret.', 'Fill in both the question and the answer.');
  if (o.cat_en && !o.cat) return bad('Skriv den svenska rubriken också.', 'Write the Swedish heading too.');
  for (const k of ['accept', 'accept_en']) {
    const xs = list(input[k], ',');
    if (xs === null) return bad('Godtagna svar ska vara text, med komma emellan.', 'Accepted answers must be text, separated by commas.');
    if (xs.length > MAX_ALTS || xs.some((x) => len(x) > MAX.accept)) return bad(`Högst ${MAX_ALTS} godtagna svar, med högst ${MAX.accept} tecken var.`, `At most ${MAX_ALTS} accepted answers, at most ${MAX.accept} characters each.`);
    if (xs.length) o[k] = [...new Set(xs)];
  }
  const urls = list(input.src, /\s+/);
  if (urls === null || urls.length > MAX_SRC || !urls.every((u) => len(u) <= MAX.src && /^https?:\/\/\S+$/.test(u))) {
    return bad(`Källan ska vara en eller flera adresser som börjar med http:// eller https:// (högst ${MAX_SRC}).`, `The source must be one or more addresses starting with http:// or https:// (at most ${MAX_SRC}).`);
  }
  if (urls.length) o.src = urls.length === 1 ? urls[0] : urls;
  // The same rules as for the whole bank, so the server can always start with the file.
  const rest = own.filter((x) => x.id !== id);
  const e = checkBank({ cats, questions: [...base, ...rest, o], files: [...base.map(() => 'bank/*.js'), ...rest.map(() => FILE_NAME), FILE_NAME] });
  if (e) return bad(`Frågan gick inte att spara: ${e}`, 'The question could not be saved. Check the fields.');
  return { question: o };
}

// Adds or edits a question. Returns { own, question, same } or { error, error_en }.
// same is questions in the bank with the same answer, as a warning.
function upsertOwn(own, input, opts) {
  const r = normalizeOwn(input, { ...opts, own });
  if (r.error) return r;
  const q = r.question, i = own.findIndex((x) => x.id === q.id);
  const next = i < 0 ? [...own, q] : own.map((x, j) => (j === i ? q : x));
  return { own: next, question: q, same: sameAnswer(q, [...(opts.base || []), ...next]) };
}
// Deletes an own question. Returns { own } or { error, error_en }.
function deleteOwn(own, id) {
  if (typeof id !== 'string' || !own.some((x) => x.id === id)) return bad('Frågan finns inte längre. Ladda om sidan.', 'The question no longer exists. Reload the page.');
  return { own: own.filter((x) => x.id !== id) };
}

// Questions with the same answer as q, ignoring case. The answer is compared with the others' answers and accepted answers.
const norm = (s) => s.normalize('NFC').trim().toLocaleLowerCase('sv');
function answers(x) {
  const alts = (v) => (v === undefined ? [] : [].concat(v));
  return [x.a, x.a_en, ...alts(x.accept), ...alts(x.accept_en)].filter((v) => typeof v === 'string' && v.trim()).map(norm);
}
function sameAnswer(q, questions) {
  const mine = new Set([q.a, q.a_en].filter(Boolean).map(norm));
  return questions.filter((x) => x.id !== q.id && answers(x).some((v) => mine.has(v))).map((x) => x.id);
}

// Own categories. base is the categories in bank/categories.js ({ id: { sv, en } }), list the own ones ([{ id, sv, en? }]).
// The bank's categories plus the own ones, which the game uses. An own category without an English name gets the Swedish one.
function catMap(base, list) {
  const o = { ...base };
  for (const c of list) o[c.id] = { sv: c.sv, en: c.en || c.sv, own: true };
  return o;
}
// Turns a category from the editor into { id, sv, en? }. input.id is set when a category is renamed. newId() gives a new id.
// The name must not be the same as any other category's, in Swedish or English, ignoring case.
// Returns { category } or { error, error_en }.
function normalizeCat(input, { base, list = [], newId }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return bad('Kategorin ska vara ett objekt.', 'The category must be an object.');
  const odd = Object.keys(input).find((k) => !CAT_INPUT.includes(k));
  if (odd) return bad(`Okänt fält: ${odd}.`, `Unknown field: ${odd}.`);
  let id = input.id;
  if (id !== undefined) {
    if (typeof id !== 'string' || !list.some((c) => c.id === id)) return bad('Kategorin finns inte längre. Ladda om sidan.', 'The category no longer exists. Reload the page.');
  } else {
    if (list.length >= MAX_OWN_CATS) return bad(`Det får finnas högst ${MAX_OWN_CATS} egna kategorier.`, `You can have at most ${MAX_OWN_CATS} categories of your own.`);
    const ids = new Set([...Object.keys(base), ...list.map((c) => c.id)]);
    for (let i = 0; i < 20 && (id === undefined || ids.has(id)); i++) id = newId();
    if (typeof id !== 'string' || ids.has(id) || !OWN_CAT_ID.test(id)) return bad('Kunde inte skapa ett id. Försök igen.', 'Could not make an id. Try again.');
  }
  const opt = (x) => (x === undefined || x === null ? '' : clean(x));
  const sv = opt(input.sv), en = opt(input.en);
  if (sv === null || en === null) return bad('Namnet ska vara text.', 'The name must be text.');
  if (!sv) return bad('Skriv ett namn på kategorin.', 'Write a name for the category.');
  if (len(sv) > MAX_CAT_NAME || len(en) > MAX_CAT_NAME) return bad(`Namnet får vara högst ${MAX_CAT_NAME} tecken.`, `The name can be at most ${MAX_CAT_NAME} characters.`);
  const taken = new Map();
  for (const c of [...Object.values(base), ...list.filter((x) => x.id !== id)]) for (const x of [c.sv, c.en]) if (typeof x === 'string') taken.set(norm(x), c.sv);
  const clash = [sv, en].filter(Boolean).find((x) => taken.has(norm(x)));
  if (clash) return bad(`Det finns redan en kategori som heter ${clash}. Välj ett annat namn.`, `There is already a category called ${clash}. Choose another name.`);
  return { category: en ? { id, sv, en } : { id, sv } };
}
// Adds a category or renames one. Returns { cats, category } or { error, error_en }.
function upsertCat(list, input, opts) {
  const r = normalizeCat(input, { ...opts, list });
  if (r.error) return r;
  const c = r.category, i = list.findIndex((x) => x.id === c.id);
  return { cats: i < 0 ? [...list, c] : list.map((x, j) => (j === i ? c : x)), category: c };
}
// Deletes an own category. Only possible when no own question uses it (the questions in bank/*.js can't),
// so that no question is left without a category. Returns { cats } or { error, error_en }.
function deleteCat(list, id, own) {
  if (typeof id !== 'string' || !list.some((c) => c.id === id)) return bad('Kategorin finns inte längre. Ladda om sidan.', 'The category no longer exists. Reload the page.');
  const n = own.filter((q) => q.cats.includes(id)).length;
  if (n) {
    return bad(`Kategorin används av ${n} ${n === 1 ? 'fråga' : 'frågor'}. Flytta ${n === 1 ? 'den' : 'dem'} till en annan kategori eller ta bort ${n === 1 ? 'den' : 'dem'} först.`,
      `The category is used by ${n} ${n === 1 ? 'question' : 'questions'}. Move ${n === 1 ? 'it' : 'them'} to another category or delete ${n === 1 ? 'it' : 'them'} first.`);
  }
  return { cats: list.filter((c) => c.id !== id) };
}

// Reads the file. If it is missing there are no own questions or categories. cats is the categories in bank/categories.js.
// Returns { own, cats } (cats = the own categories) or { error } in Swedish.
function loadOwn(file, { cats, base = [] }) {
  const fs = require('node:fs');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { own: [], cats: [] };
    return { error: `Kunde inte läsa ${FILE_NAME}: ${e.message}` };
  }
  let d;
  try { d = JSON.parse(text); } catch (e) { return { error: `${FILE_NAME} är inte giltig JSON: ${e.message}` }; }
  const own = Array.isArray(d) ? d : d && Array.isArray(d.questions) ? d.questions : null;
  if (!own) return { error: `${FILE_NAME} ska innehålla { "questions": [ ... ] }.` };
  // Version 1 had no own categories.
  const rawCats = Array.isArray(d) || d.categories === undefined ? [] : d.categories;
  if (!Array.isArray(rawCats)) return { error: `${FILE_NAME}: categories ska vara en lista.` };
  if (rawCats.length > MAX_OWN_CATS) return { error: `${FILE_NAME} har fler än ${MAX_OWN_CATS} egna kategorier.` };
  let list = [];
  for (const [i, c] of rawCats.entries()) {
    const at = `${FILE_NAME}, kategori nummer ${i + 1}`;
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !OWN_CAT_ID.test(c.id)) return { error: `${at}: id ska vara egen-kat- och hexsiffror.` };
    if (list.some((x) => x.id === c.id) || Object.hasOwn(cats, c.id)) return { error: `${at}: id ${c.id} finns redan.` };
    const r = normalizeCat({ ...c, id: undefined }, { base: cats, list, newId: () => c.id });
    if (r.error) return { error: `${at}: ${r.error}` };
    list = [...list, r.category];
  }
  if (own.length > MAX_OWN) return { error: `${FILE_NAME} har fler än ${MAX_OWN} frågor.` };
  const noTag = own.findIndex((q) => !q || !Array.isArray(q.tags) || !q.tags.includes(OWN));
  if (noTag >= 0) return { error: `${FILE_NAME}, fråga nummer ${noTag + 1}: egna frågor ska ha taggen ${OWN}.` };
  const e = checkBank({ cats: catMap(cats, list), questions: [...base, ...own], files: [...base.map(() => 'bank/*.js'), ...own.map(() => FILE_NAME)] });
  if (e) return { error: `Fel i de egna frågorna: ${e}` };
  return { own, cats: list };
}
// Writes the file safely: first a temporary file readable only by the owner, then it is swapped in. Throws if that failed.
// Always version 2, so an old file becomes new the first time something is saved.
function saveOwn(file, own, cats = []) {
  const fs = require('node:fs');
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ v: VERSION, categories: cats, questions: own }, null, 1)}\n`, { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

module.exports = { normalizeOwn, upsertOwn, deleteOwn, sameAnswer, loadOwn, saveOwn, catMap, normalizeCat, upsertCat, deleteCat,
  MAX_OWN, MAX, MAX_ALTS, MAX_SRC, MAX_CATS, MAX_OWN_CATS, MAX_CAT_NAME };
