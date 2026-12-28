'use strict';
// Egna frågor: frågor som användaren skriver i redigeraren. De sparas i bank/egna.json, som servern skriver.
// Filen är JSON och körs aldrig som kod. Varje fråga har samma format som bank/*.js och taggen egen.
// Allt utom loadOwn och saveOwn är rena funktioner, så att testerna kan styra dem.
const { checkBank, KINDS, AUDIENCE, OWN } = require('./bank.js');

// Högst så här många egna frågor, och högst så här långa texter.
const MAX_OWN = 2000;
const MAX = { q: 300, a: 120, accept: 120, fact: 500, cat: 60, src: 500 };
const MAX_ALTS = 12;        // godtagna svar per språk
const MAX_SRC = 5;          // källor per fråga
const MAX_CATS = 5;         // kategorier per fråga
const INPUT = ['id', 'kind', 'cats', 'tag', 'level', 'q', 'a', 'accept', 'fact', 'q_en', 'a_en', 'accept_en', 'fact_en', 'cat', 'cat_en', 'src'];
const FILE_NAME = 'bank/egna.json';

// Fel på båda språken, eftersom redigeraren visar det språk datorn har valt.
const bad = (sv, en) => ({ error: sv, error_en: en });
// Tvättar text: inga styrtecken, ett mellanslag i taget. Tom text blir ''. Annat än text blir null.
function clean(raw) {
  if (typeof raw !== 'string') return null;
  return raw.normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
}
const len = (s) => [...s].length;
// "a, b, c" eller ['a', 'b'] blir en lista utan tomma. undefined blir [].
function list(raw, split) {
  if (raw === undefined || raw === null) return [];
  const parts = Array.isArray(raw) ? raw : [raw];
  if (!parts.every((x) => typeof x === 'string')) return null;
  return parts.flatMap((x) => (split ? x.split(split) : [x])).map(clean).filter(Boolean);
}
const LABEL = { q: ['frågan', 'the question'], a: ['svaret', 'the answer'], fact: ['faktan', 'the fact'], q_en: ['den engelska frågan', 'the English question'],
  a_en: ['det engelska svaret', 'the English answer'], fact_en: ['den engelska faktan', 'the English fact'], cat: ['rubriken', 'the heading'], cat_en: ['den engelska rubriken', 'the English heading'] };

// Gör en fråga från redigeraren till en fråga i bankens format. own är de egna frågorna som finns, base frågorna i bank/*.js.
// input.id finns när en fråga ändras. newId() ger ett nytt id. Returnerar { question } eller { error, error_en }.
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
  // Samma regler som för hela banken, så att servern alltid kan starta med filen.
  const e = checkBank({ cats, questions: [...base, ...own.filter((x) => x.id !== id), o] });
  if (e) return bad(`Frågan gick inte att spara: ${e}`, 'The question could not be saved. Check the fields.');
  return { question: o };
}

// Lägger till eller ändrar en fråga. Returnerar { own, question, same } eller { error, error_en }.
// same är frågor i banken som har samma svar, som varning.
function upsertOwn(own, input, opts) {
  const r = normalizeOwn(input, { ...opts, own });
  if (r.error) return r;
  const q = r.question, i = own.findIndex((x) => x.id === q.id);
  const next = i < 0 ? [...own, q] : own.map((x, j) => (j === i ? q : x));
  return { own: next, question: q, same: sameAnswer(q, [...(opts.base || []), ...next]) };
}
// Tar bort en egen fråga. Returnerar { own } eller { error, error_en }.
function deleteOwn(own, id) {
  if (typeof id !== 'string' || !own.some((x) => x.id === id)) return bad('Frågan finns inte längre. Ladda om sidan.', 'The question no longer exists. Reload the page.');
  return { own: own.filter((x) => x.id !== id) };
}

// Frågor med samma svar som q, utan hänsyn till stora och små bokstäver. Svaret jämförs med de andras svar och godtagna svar.
const norm = (s) => s.normalize('NFC').trim().toLocaleLowerCase('sv');
function answers(x) {
  const alts = (v) => (v === undefined ? [] : [].concat(v));
  return [x.a, x.a_en, ...alts(x.accept), ...alts(x.accept_en)].filter((v) => typeof v === 'string' && v.trim()).map(norm);
}
function sameAnswer(q, questions) {
  const mine = new Set([q.a, q.a_en].filter(Boolean).map(norm));
  return questions.filter((x) => x.id !== q.id && answers(x).some((v) => mine.has(v))).map((x) => x.id);
}

// Läser filen. Saknas den finns inga egna frågor. Returnerar { own } eller { error } på svenska.
function loadOwn(file, { cats, base = [] }) {
  const fs = require('node:fs');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { own: [] };
    return { error: `Kunde inte läsa ${FILE_NAME}: ${e.message}` };
  }
  let d;
  try { d = JSON.parse(text); } catch (e) { return { error: `${FILE_NAME} är inte giltig JSON: ${e.message}` }; }
  const own = Array.isArray(d) ? d : d && Array.isArray(d.questions) ? d.questions : null;
  if (!own) return { error: `${FILE_NAME} ska innehålla { "questions": [ ... ] }.` };
  if (own.length > MAX_OWN) return { error: `${FILE_NAME} har fler än ${MAX_OWN} frågor.` };
  const noTag = own.findIndex((q) => !q || !Array.isArray(q.tags) || !q.tags.includes(OWN));
  if (noTag >= 0) return { error: `${FILE_NAME}, fråga nummer ${noTag + 1}: egna frågor ska ha taggen ${OWN}.` };
  const e = checkBank({ cats, questions: [...base, ...own], files: [...base.map(() => 'bank/*.js'), ...own.map(() => FILE_NAME)] });
  if (e) return { error: `Fel i de egna frågorna: ${e}` };
  return { own };
}
// Skriver filen säkert: först en tillfällig fil med läsrätt bara för ägaren, sedan byts den in. Kastar ett fel om det inte gick.
function saveOwn(file, own) {
  const fs = require('node:fs');
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ v: 1, questions: own }, null, 1)}\n`, { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

module.exports = { normalizeOwn, upsertOwn, deleteOwn, sameAnswer, loadOwn, saveOwn, MAX_OWN, MAX, MAX_ALTS, MAX_SRC, MAX_CATS };
