'use strict';
// Sparade omgångar: en slumpad eller vald omgång som sparats under ett namn, för att spelas igen senare.
// De sparas i saved-boards.json i datamappen, som servern skriver: { v: 1, saved: [{ id, name, at, board }] }.
// board har samma idform som S.rnd i game.js: { categories: [{ name, name_en, cat, clues: [5 id] }], final: id, tiebreak: [id] }.
// Bara id och namn, aldrig frågetexter, och filen körs aldrig som kod.
// Allt utom loadSaved och saveSaved är rena funktioner, så att testerna kan styra dem.

const MAX_SAVED = 200;         // högst så här många sparade omgångar
const MAX_SAVED_NAME = 40;     // tecken i ett namn
const MAX_BOARD_CATS = 6;      // kategorier på en sparad tavla (som en slumpad omgång)
const MAX_TIEBREAKS = 10;
const MAX_HEADING = 60;        // tecken i en kategorirubrik
const VERSION = 1;
const ID = /^sparad-[0-9a-f]{10}$/;
// Frågornas och kategoriernas id i banken (bank/*.js och egna frågor): små bokstäver, siffror och bindestreck.
const QID = /^[a-z0-9-]{1,80}$/;

const bad = (sv, en) => ({ error: sv, error_en: en });
// Tvättar text som egna kategorinamn: inga styrtecken, ett mellanslag i taget. Annat än text blir null.
function clean(raw) {
  if (typeof raw !== 'string') return null;
  return raw.normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
}
const len = (s) => [...s].length;
const norm = (s) => s.toLocaleLowerCase('sv');

// Ett namn från TV:n. Returnerar { name } eller { error, error_en }.
function cleanName(raw) {
  const name = clean(raw);
  if (name === null) return bad('Namnet ska vara text.', 'The name must be text.');
  if (!name) return bad('Skriv ett namn på omgången.', 'Write a name for the round.');
  if (len(name) > MAX_SAVED_NAME) return bad(`Namnet får vara högst ${MAX_SAVED_NAME} tecken.`, `The name can be at most ${MAX_SAVED_NAME} characters.`);
  return { name };
}

// Tavlan i idform, utan något annat (namn, random, saved). Returnerar null om den inte går att spara:
// bara id är tillåtna, så en tavla med inbakade frågor (questions.js) kan inte sparas.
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

// Ett namn som redan används av en annan sparad omgång, utan hänsyn till stora och små bokstäver.
const taken = (list, name, id) => list.some((x) => x.id !== id && norm(x.name) === norm(name));
const clash = (name) => bad(`Det finns redan en sparad omgång som heter ${name}. Välj ett annat namn.`, `There is already a saved round called ${name}. Choose another name.`);
const gone = () => bad('Omgången finns inte längre. Öppna listan igen.', 'The round no longer exists. Open the list again.');

// Sparar board under name. newId() ger ett nytt id, now() tiden. Returnerar { list, entry } eller { error, error_en }.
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
// Byter namn. Returnerar { list, entry } eller { error, error_en }.
function renameSaved(list, id, name) {
  const i = typeof id === 'string' ? list.findIndex((x) => x.id === id) : -1;
  if (i < 0) return gone();
  const n = cleanName(name);
  if (n.error) return n;
  if (taken(list, n.name, id)) return clash(n.name);
  const entry = { ...list[i], name: n.name };
  return { list: list.map((x, j) => (j === i ? entry : x)), entry };
}
// Tar bort en. Returnerar { list } eller { error, error_en }.
function deleteSaved(list, id) {
  if (typeof id !== 'string' || !list.some((x) => x.id === id)) return gone();
  return { list: list.filter((x) => x.id !== id) };
}
// Det TV:ns lista visar: namn, när den sparades och kategoriernas rubriker. Nyast först.
function summary(list) {
  return [...list].sort((a, b) => b.at - a.at)
    .map((x) => ({ id: x.id, name: x.name, at: x.at, cats: x.board.categories.map((c) => ({ name: c.name, name_en: c.name_en || c.name })) }));
}

// Kontrollerar innehållet i filen. Returnerar { list } eller { error } på svenska.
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
// Läser filen. Saknas den finns inga sparade omgångar.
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
// Skriver filen säkert: först en tillfällig fil med läsrätt bara för ägaren, sedan byts den in. Kastar ett fel om det inte gick.
function saveSaved(file, list) {
  const fs = require('node:fs');
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ v: VERSION, saved: list }, null, 1)}\n`, { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

module.exports = { cleanName, boardOf, addSaved, renameSaved, deleteSaved, summary, checkSaved, loadSaved, saveSaved,
  MAX_SAVED, MAX_SAVED_NAME, MAX_BOARD_CATS };
