'use strict';
// Saved rounds: saved.js (pure functions and the file) and how game.js picks a saved round. Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cleanName, boardOf, addSaved, renameSaved, deleteSaved, summary, checkSaved, loadSaved, saveSaved, MAX_SAVED, MAX_SAVED_NAME } = require('../saved.js');
const { createGame } = require('../game.js');
const { boardIds } = require('../bank.js');
const BANK = require('./fixture-bank.js');
const BOARDS = require('./fixture-questions.js');

const TV = { tv: true };
const clone = (x) => JSON.parse(JSON.stringify(x));
let k = 0;
const newId = () => `sparad-${(++k).toString(16).padStart(10, '0')}`;
// A board in id form, like S.rnd.
const BOARD = { name: 'Slumpad omgång', name_en: 'Random round', random: true,
  categories: [{ name: 'Geografi', name_en: 'Geography', cat: 'geo', clues: ['geo-11', 'geo-21', 'geo-31', 'geo-41', 'geo-51'] },
    { name: 'Musik', name_en: 'Music', cat: 'mus', clues: ['mus-11', 'mus-21', 'mus-31', 'mus-41', 'mus-51'] }],
  final: 'fin-1', tiebreak: ['tie-1', 'tie-2'] };

test('saved rounds: the name is cleaned and has a maximum length', () => {
  assert.deepEqual(cleanName('  Jul\u0000afton \n i år '), { name: 'Jul afton i år' });
  assert.match(cleanName('   ').error, /Skriv ett namn/);
  assert.match(cleanName(5).error_en, /must be text/);
  assert.equal(cleanName('x'.repeat(MAX_SAVED_NAME)).name.length, MAX_SAVED_NAME);
  assert.match(cleanName('x'.repeat(MAX_SAVED_NAME + 1)).error, /högst 40 tecken/);
  // Characters count, not UTF-16 units.
  assert.ok(cleanName('🎄'.repeat(MAX_SAVED_NAME)).name);
});

test('saved rounds: only the board in id form is saved, and inline questions are refused', () => {
  const b = boardOf(BOARD);
  assert.deepEqual(Object.keys(b), ['categories', 'final', 'tiebreak']);
  assert.deepEqual(b.categories[0], BOARD.categories[0]);
  assert.equal(b.categories[0] === BOARD.categories[0], false, 'en kopia');
  assert.equal(boardOf({ ...BOARD, categories: [] }), null);
  assert.equal(boardOf({ ...BOARD, final: { q: 'x', a: 'y' } }), null, 'inbakad slutfråga');
  assert.equal(boardOf({ ...BOARD, categories: [{ ...BOARD.categories[0], clues: ['geo-11'] }] }), null);
  assert.equal(boardOf({ ...BOARD, categories: [{ ...BOARD.categories[0], clues: ['Geo 1', 'b', 'c', 'd', 'e'] }] }), null, 'id med fel tecken');
  assert.equal(boardOf({ ...BOARD, tiebreak: 'tie-1' }), null);
  assert.equal(boardOf({ ...BOARD, categories: Array(7).fill(BOARD.categories[0]) }), null, 'högst sex kategorier');
  assert.deepEqual(boardOf({ ...BOARD, tiebreak: undefined }).tiebreak, []);
  assert.equal(boardOf(null), null);
});

test('saved rounds: add, rename, delete, with unique names and a cap', () => {
  let r = addSaved([], { name: ' Julafton ', board: BOARD }, { newId, now: () => 1000 });
  assert.equal(r.entry.name, 'Julafton');
  assert.equal(r.entry.at, 1000);
  assert.match(r.entry.id, /^sparad-[0-9a-f]{10}$/);
  assert.deepEqual(r.entry.board, boardOf(BOARD));
  let list = r.list;
  assert.match(addSaved(list, { name: 'JULAFTON', board: BOARD }, { newId }).error, /redan en sparad omgång som heter JULAFTON/);
  assert.match(addSaved(list, { name: 'Nyår', board: { ...BOARD, final: 5 } }, { newId }).error, /går inte att spara/);
  assert.match(addSaved(list, { name: 'Nyår', board: BOARD }, { newId: () => 'fel' }).error, /id/);
  r = addSaved(list, { name: 'Nyår', board: BOARD }, { newId, now: () => 2000 });
  list = r.list;
  assert.equal(list.length, 2);
  // Newest first in the list the TV shows. No question texts, only headings.
  const sum = summary(list);
  assert.deepEqual(sum.map((x) => x.name), ['Nyår', 'Julafton']);
  assert.deepEqual(sum[0].cats, [{ name: 'Geografi', name_en: 'Geography' }, { name: 'Musik', name_en: 'Music' }]);
  assert.deepEqual(Object.keys(sum[0]), ['id', 'name', 'at', 'cats']);
  // Rename: the same name on itself works, another's name doesn't.
  const id = list[0].id;
  assert.equal(renameSaved(list, id, 'julafton').entry.name, 'julafton');
  assert.match(renameSaved(list, id, 'nyår').error, /redan/);
  assert.match(renameSaved(list, 'sparad-0000000000', 'X').error, /finns inte längre/);
  assert.match(renameSaved(list, id, '').error, /Skriv ett namn/);
  list = renameSaved(list, id, 'Midsommar').list;
  assert.deepEqual(list.map((x) => x.name), ['Midsommar', 'Nyår']);
  // Delete.
  assert.match(deleteSaved(list, 'nej').error, /finns inte längre/);
  list = deleteSaved(list, id).list;
  assert.deepEqual(list.map((x) => x.name), ['Nyår']);
  // The cap.
  const full = Array.from({ length: MAX_SAVED }, (_, i) => ({ id: `sparad-${i.toString(16).padStart(10, '0')}`, name: `O ${i}`, at: i, board: boardOf(BOARD) }));
  assert.match(addSaved(full, { name: 'En till', board: BOARD }, { newId }).error, /högst 200/);
});

test('saved rounds: the file is written atomically with 0600 and read back, a broken file gives an error', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-saved-'));
  const file = path.join(dir, 'saved-boards.json');
  assert.deepEqual(loadSaved(file), { list: [] }, 'saknas filen finns inga');
  const { list } = addSaved([], { name: 'Julafton', board: BOARD }, { newId, now: () => 5 });
  saveSaved(file, list);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.existsSync(`${file}.tmp`), false);
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(d.v, 1);
  assert.deepEqual(loadSaved(file).list, list);
  fs.writeFileSync(file, '{ inte json');
  assert.match(loadSaved(file).error, /inte giltig JSON/);
  fs.writeFileSync(file, JSON.stringify({ saved: [{ ...list[0], board: { ...list[0].board, final: { q: 'kod' } } }] }));
  assert.match(loadSaved(file).error, /board ska ha/);
  assert.match(checkSaved({ saved: [list[0], { ...list[0] }] }).error, /unikt/);
  assert.match(checkSaved({ saved: [list[0], { ...list[0], id: 'sparad-ffffffffff', name: 'JULAFTON' }] }).error, /finns redan/);
  assert.match(checkSaved({ saved: [{ ...list[0], name: 'x'.repeat(41) }] }).error, /högst 40/);
  assert.match(checkSaved([]).error, /ska innehålla/);
  // Unknown fields in the file aren't kept.
  assert.deepEqual(Object.keys(checkSaved({ saved: [{ ...list[0], extra: 1 }] }).list[0]), ['id', 'name', 'at', 'board']);
  fs.rmSync(dir, { recursive: true });
});

// A game with the test bank, like the server: pick a saved round, start, save and read in again.
function bankGame({ bank = BANK, saved } = {}) {
  let n = 0;
  const used = [];
  const history = { data: () => ({ round: 0, used: {}, stats: {} }), start: (ids) => used.push(ids), record() {}, clear() {} };
  const g = createGame({ boards: BOARDS, bank, saved, history, rand: () => 0.4, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
  const S = g.state();
  if (!saved) { ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h'; }
  return { g, S, used, run: (type, x) => g.act(TV, { type, seq: S.seq, ...x }) };
}

test('saved rounds in the game: save the random round, choose it again, play and resume after a restart', () => {
  const s = bankGame();
  assert.ok(s.run('random'));
  const board = clone(s.S.rnd);
  const { entry } = addSaved([], { name: 'Julafton', board: s.S.rnd }, { newId });
  // Saved: the round in the lobby gets the name and the badge.
  assert.ok(s.g.markSaved(entry.id, entry.name));
  assert.equal(s.S.rnd.name, 'Julafton');
  assert.deepEqual(s.g.view(TV).boards.at(-1), { name: 'Julafton', name_en: 'Julafton', played: false, random: true, saved: true });
  // Another round is picked (a new random one loses the badge), and then the saved one again.
  assert.ok(s.run('random'));
  assert.equal(s.g.view(TV).boards.at(-1).saved, undefined);
  assert.equal(s.S.rnd.name, 'Slumpad omgång');
  s.S.rnd.categories[0].clues[0] = 'geo-12';
  assert.ok(s.run('pick', { b: 0 }));
  const r = s.g.useSaved(entry);
  assert.deepEqual(r, { ok: true, repaired: false });
  assert.deepEqual(boardIds(s.S.rnd), boardIds(board), 'samma frågor');
  assert.equal(s.S.board, BOARDS.length);
  assert.equal(s.g.view(TV).round, 'Julafton');
  assert.equal(s.g.view(TV).notice, undefined);
  // The players see nothing about saved rounds.
  assert.equal(JSON.stringify(s.g.view({ pid: s.S.players[0].id })).includes('saved'), false);
  // Start: the history is stamped as for any round.
  assert.ok(s.run('start'));
  assert.deepEqual(s.used[0], boardIds(board));
  // Restart: the same round continues.
  const again = bankGame({ saved: clone(s.S) });
  assert.equal(again.S.phase, 'board');
  assert.deepEqual(boardIds(again.S.rnd), boardIds(board));
  assert.equal(again.g.view(TV).round, 'Julafton');
  // Mid-game a saved round can't be picked.
  assert.match(again.g.useSaved(entry).error, /inte i lobbyn/);
});

test('saved rounds in the game: rename and delete carry over, a name clashing with questions.js gets a suffix', () => {
  const s = bankGame();
  assert.ok(s.run('random'));
  const { entry } = addSaved([], { name: 'Julafton', board: s.S.rnd }, { newId });
  s.g.useSaved(entry);
  assert.equal(s.g.markSaved('sparad-ffffffffff', 'Annan', 'sparad-ffffffffff'), false, 'en annan sparad rör inte den valda');
  assert.ok(s.g.markSaved(entry.id, 'Nyår', entry.id));
  assert.equal(s.S.rnd.name, 'Nyår');
  assert.ok(s.g.markSaved(null, null, entry.id));
  assert.equal(s.S.rnd.saved, undefined);
  assert.equal(s.S.rnd.name, 'Nyår', 'namnet står kvar');
  assert.equal(s.g.markSaved(null, null, entry.id), false);
  // The same name as a round in questions.js.
  s.g.useSaved({ ...entry, name: BOARDS[0].name });
  assert.equal(s.S.rnd.name, `${BOARDS[0].name} (sparad)`);
  assert.equal(s.g.view(TV).boards.filter((b) => b.name === BOARDS[0].name).length, 1);
});

test('saved rounds in the game: missing questions are replaced, and if that fails the previous round stays', () => {
  const s = bankGame();
  assert.ok(s.run('random'));
  const { entry } = addSaved([], { name: 'Julafton', board: s.S.rnd }, { newId });
  const lost = clone(entry);
  lost.board.categories[0].clues[2] = 'borttagen-egen';
  lost.board.final = 'borttagen-final';
  const r = s.g.useSaved(lost);
  assert.deepEqual(r, { ok: true, repaired: true });
  assert.notEqual(s.S.rnd.categories[0].clues[2], 'borttagen-egen');
  assert.ok(BANK.questions.some((q) => q.id === s.S.rnd.final));
  assert.match(s.g.view(TV).notice.error, /bytts mot andra/);
  assert.match(s.g.view(TV).notice.error_en, /were replaced/);
  // A bank where nothing can be repaired: the error, and the round that was picked stays.
  const before = clone(s.S.rnd);
  const empty = bankGame({ bank: { cats: BANK.cats, questions: [] } });
  assert.match(empty.g.useSaved(entry).error, /går inte att spela längre/);
  assert.equal(empty.S.rnd, null);
  assert.deepEqual(s.S.rnd, before);
  // The categories get their names from the bank as they are called now.
  const renamed = clone(entry);
  renamed.board.categories[0].name = 'Gammalt namn';
  s.g.useSaved(renamed);
  assert.equal(s.S.rnd.categories[0].name, BANK.cats[renamed.board.categories[0].cat].sv);
});

// Export and import a saved round as a file.
const { exportRound, exportDisposition, exportFileName, importRound, uniqueName, FORMAT, MAX_IMPORT_QUESTIONS } = require('../saved.js');
const { MAX_OWN } = require('../egna.js');
const OWN_CAT = { id: 'egen-kat-aa', sv: 'Kategori A', en: 'Category A' };
const MINE = [
  { id: 'egen-a1', kind: 'clue', cats: ['egen-kat-aa'], tags: ['alla', 'egen'], level: 1, q: 'Vad heter katten?', a: 'Måns', accept: ['Månsan'] },
  { id: 'egen-a2', kind: 'clue', cats: ['egen-kat-aa', 'geo'], tags: ['ung', 'egen'], level: 2, q: 'Var ligger testorten?', a: 'Ystad', src: 'https://example.org/ystad' },
  { id: 'egen-f1', kind: 'final', cats: ['egen-kat-aa'], tags: ['alla', 'egen'], q: 'Vilket är testsvaret?', a: 'Testsvar', cat: 'Testfinal' },
  { id: 'egen-x9', kind: 'clue', cats: ['geo'], tags: ['alla', 'egen'], level: 3, q: 'Används inte', a: 'Nej' },
];
const ENTRY = { id: 'sparad-00000000aa', name: 'Testomgång', at: 7,
  board: { categories: [{ name: 'Kategori A', name_en: 'Category A', cat: 'egen-kat-aa', clues: ['egen-a1', 'egen-a2', 'mus-31', 'mus-41', 'mus-51'] }, BOARD.categories[0]],
    final: 'egen-f1', tiebreak: ['tie-1'] } };
// Like the server: the bank, the own questions and the list now, and counters for new ids.
function importer({ own = [], ownCats = [], saved = [], base = BANK.questions } = {}) {
  let q = 0, c = 0, s = 0;
  return { base, baseCats: BANK.cats, own, ownCats, saved, history: { round: 0, used: {}, stats: {} }, rand: () => 0.3,
    newQid: () => `egen-n${++q}`, newCatId: () => `egen-kat-${(++c).toString(16).padStart(4, '0')}`, newId: () => `sparad-${(++s).toString(16).padStart(10, 'b')}`, now: () => 99 };
}
const fileOf = (x) => JSON.parse(JSON.stringify(x));

test('export: only the round and the own questions and categories it uses', () => {
  const x = exportRound(ENTRY, { own: MINE, ownCats: [OWN_CAT, { id: 'egen-kat-bb', sv: 'Oanvänd' }] });
  assert.deepEqual(Object.keys(x), ['format', 'v', 'name', 'board', 'own']);
  assert.equal(x.format, FORMAT);
  assert.equal(x.v, 1);
  assert.equal(x.name, 'Testomgång');
  assert.deepEqual(x.board, boardOf(ENTRY.board));
  assert.deepEqual(x.own.questions.map((q) => q.id), ['egen-a1', 'egen-a2', 'egen-f1']);
  assert.deepEqual(x.own.questions[0], MINE[0], 'som i egna.json');
  assert.deepEqual(x.own.categories, [OWN_CAT]);
  // No id, no time, no history.
  assert.equal(JSON.stringify(x).includes('sparad-'), false);
  assert.equal(JSON.stringify(x).includes('"at"'), false);
  // The file name: no characters that file systems can't handle, and an ASCII fallback.
  assert.equal(exportFileName('Jul/afton: "del 2"?').full, 'Frågekampen – Jul-afton- -del 2-.json');
  assert.equal(exportFileName('..').full, 'Frågekampen – omgång.json');
  const d = exportDisposition('Midsommar på Öland');
  assert.match(d, /^attachment; filename="Fragekampen - Midsommar pa Oland\.json"; filename\*=UTF-8''Fr%C3%A5gekampen%20%E2%80%93%20Midsommar%20p%C3%A5%20%C3%96land\.json$/);
  assert.doesNotMatch(exportDisposition('a"b\\c'), /filename="[^"]*["\\][^"]*\.json"/);
});

test('import: all the way to another computer, with new ids for own questions and categories', () => {
  const file = fileOf(exportRound(ENTRY, { own: MINE, ownCats: [OWN_CAT] }));
  const before = fileOf(file);
  const r = importRound(file, importer());
  assert.equal(r.error, undefined, r.error);
  assert.deepEqual(file, before, 'filen ändras inte');
  assert.equal(r.added, 3);
  assert.equal(r.reused, 0);
  assert.equal(r.newCats, 1);
  assert.equal(r.swapped, 0);
  assert.equal(r.dropped, 0);
  assert.deepEqual(r.ownCats, [{ id: 'egen-kat-0001', sv: 'Kategori A', en: 'Category A' }]);
  assert.deepEqual(r.own.map((q) => q.id), ['egen-n1', 'egen-n2', 'egen-n3']);
  assert.deepEqual(r.own[0], { id: 'egen-n1', kind: 'clue', cats: ['egen-kat-0001'], tags: ['alla', 'egen'], level: 1, q: 'Vad heter katten?', a: 'Måns', accept: ['Månsan'] });
  assert.deepEqual(r.own[1].cats, ['egen-kat-0001', 'geo']);
  assert.equal(r.own[2].cat, 'Testfinal');
  // The board points to the new ids, the bank's ids stay.
  const b = r.entry.board;
  assert.deepEqual(b.categories[0], { name: 'Kategori A', name_en: 'Category A', cat: 'egen-kat-0001', clues: ['egen-n1', 'egen-n2', 'mus-31', 'mus-41', 'mus-51'] });
  assert.deepEqual(b.categories[1], BOARD.categories[0]);
  assert.equal(b.final, 'egen-n3');
  assert.deepEqual(b.tiebreak, ['tie-1']);
  assert.deepEqual(r.list, [r.entry]);
  assert.deepEqual({ name: r.entry.name, at: r.entry.at }, { name: 'Testomgång', at: 99 });
  // What was imported can be saved and read in again as usual.
  assert.deepEqual(checkSaved({ saved: r.list }).list, r.list);
  // And played: game.js finds all questions.
  const s = bankGame({ bank: { cats: { ...BANK.cats, 'egen-kat-0001': { sv: 'Kategori A', en: 'Category A', own: true } }, questions: [...BANK.questions, ...r.own] } });
  assert.deepEqual(s.g.useSaved(r.entry), { ok: true, repaired: false });
});

test('import: a question and category that already exist are reused, and the name gets a number', () => {
  const file = fileOf(exportRound(ENTRY, { own: MINE, ownCats: [OWN_CAT] }));
  const saved = [{ ...ENTRY, name: 'testomgång' }];
  let r = importRound(file, importer({ own: MINE, ownCats: [OWN_CAT], saved }));
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.added, 0);
  assert.equal(r.reused, 3);
  assert.equal(r.newCats, 0);
  assert.equal(r.own, MINE, 'inga nya egna frågor');
  assert.deepEqual(r.entry.board, ENTRY.board, 'samma id som förut');
  assert.equal(r.entry.name, 'Testomgång (2)');
  r = importRound(file, importer({ own: MINE, ownCats: [OWN_CAT], saved: r.list }));
  assert.equal(r.entry.name, 'Testomgång (3)');
  // A category with the same name (different case) but another id, and a question that only exists in another category.
  const other = [{ id: 'egen-kat-cc', sv: 'KATEGORI A' }];
  const theirs = [{ ...MINE[0], id: 'egen-zz', cats: ['egen-kat-cc'] }];
  r = importRound(file, importer({ own: theirs, ownCats: other }));
  assert.equal(r.newCats, 0);
  assert.equal(r.entry.board.categories[0].cat, 'egen-kat-cc');
  assert.equal(r.entry.board.categories[0].name, 'KATEGORI A');
  assert.equal(r.entry.board.categories[0].clues[0], 'egen-zz', 'samma fråga och svar');
  assert.deepEqual(r.own.slice(1).map((q) => q.cats[0]), ['egen-kat-cc', 'egen-kat-cc']);
  // A category with the same name as one in the bank: the one in the bank is used.
  const geoFile = fileOf(file);
  geoFile.own.categories[0] = { id: 'egen-kat-aa', sv: 'geografi' };
  r = importRound(geoFile, importer());
  assert.equal(r.newCats, 0);
  assert.deepEqual(r.own[0].cats, ['geo']);
  assert.deepEqual(r.own[1].cats, ['geo'], 'två kategorier som blev samma');
  assert.equal(r.entry.board.categories[0].cat, 'geo');
  // The same question twice in the file becomes one question.
  const twice = fileOf(file);
  twice.own.questions[1] = { ...twice.own.questions[0], id: 'egen-a2' };
  r = importRound(twice, importer());
  assert.equal(r.added, 2);
  assert.equal(r.reused, 1);
  // A 40-character name is shortened so the number fits.
  const long = 'x'.repeat(MAX_SAVED_NAME);
  assert.equal(uniqueName([{ id: 'sparad-0000000001', name: long }], long), `${'x'.repeat(MAX_SAVED_NAME - 4)} (2)`);
});

test('import: questions missing from the bank are repaired, and if that fails it is an error', () => {
  const file = fileOf(exportRound(ENTRY, { own: MINE, ownCats: [OWN_CAT] }));
  file.board.categories[1].clues[2] = 'finns-inte';
  file.board.tiebreak = ['tie-1', 'tie-borta'];
  // An own question not included in the file counts as missing, even if the recipient happens to have the same id.
  file.board.categories[0].clues[0] = 'egen-zz';
  const r = importRound(file, importer({ own: [{ ...MINE[3], id: 'egen-zz' }] }));
  assert.equal(r.error, undefined, r.error);
  assert.equal(r.swapped, 3);
  const b = r.entry.board;
  assert.notEqual(b.categories[0].clues[0], 'egen-zz');
  assert.ok(BANK.questions.some((q) => q.id === b.categories[1].clues[2] && q.level === 3));
  assert.deepEqual(b.tiebreak, ['tie-1']);
  assert.equal(r.added, 2, 'bara frågorna som används');
  // A bank where nothing exists: the error.
  const none = importRound(fileOf(exportRound({ ...ENTRY, board: BOARD }, {})), importer({ base: [] }));
  assert.match(none.error, /går inte att importera/);
  assert.match(none.error_en, /cannot be imported/);
  // A category that can't be filled is removed.
  const half = fileOf(exportRound({ ...ENTRY, board: BOARD }, {}));
  half.board.categories[1].clues = ['x-1', 'x-2', 'x-3', 'x-4', 'x-5'];
  const only = importRound(half, importer({ base: BANK.questions.filter((q) => !(q.kind === 'clue' && q.level === 5) || q.id === 'geo-51') }));
  assert.equal(only.dropped, 1);
  assert.equal(only.swapped, 5);
  assert.equal(only.entry.board.categories.length, 1);
});

test('import: broken and hostile files give an error and change nothing', () => {
  const good = exportRound(ENTRY, { own: MINE, ownCats: [OWN_CAT] });
  const tryIt = (f, opts) => importRound(typeof f === 'string' ? JSON.parse(f) : f, importer(opts));
  const err = (f, re, opts) => { const r = tryIt(f, opts); assert.ok(r.error && r.error_en, `väntade fel: ${JSON.stringify(r).slice(0, 200)}`); if (re) assert.match(r.error, re); };
  const edit = (fn) => { const f = fileOf(good); fn(f); return f; };
  for (const f of [null, [], '"text"', '5', {}, { ...good, format: 'annat' }, { ...good, v: '1' }, { ...good, v: 0 }]) err(f, /inte en omgång/);
  err({ ...good, v: 2 }, /nyare version/);
  err({ ...good, extra: 1 }, /okänt fält extra/);
  err({ ...good, name: '' }, /Skriv ett namn/);
  err({ ...good, name: ['x'] }, /ska vara text/);
  err({ ...good, name: 'x'.repeat(41) }, /högst 40/);
  err({ ...good, board: { ...good.board, final: { q: 'inbakad', a: 'kod' } } }, /kategorier med 5 frågor/);
  err({ ...good, board: { ...good.board, categories: Array(7).fill(good.board.categories[1]) } }, /kategorier/);
  err(edit((f) => { f.board.categories[1].clues[0] = 'fin-1'; }), /fin-1 är inte en vanlig fråga/);
  err(edit((f) => { f.board.final = 'egen-a1'; }), /egen-a1 är inte en slutfråga/);
  err(edit((f) => { f.own = []; }), /own/);
  err(edit((f) => { f.own.questions = Array(MAX_IMPORT_QUESTIONS + 1).fill(f.own.questions[0]); }), /högst 41/);
  err(edit((f) => { f.own.questions = Array(1e5).fill(0); }), /högst 41/);
  err(edit((f) => { f.own.questions.push(f.own.questions[0]); }), /nummer 4 är trasig/);
  err(edit((f) => { f.own.questions[0].kind = 'bonus'; }), /trasig/);
  err(edit((f) => { f.own.questions[0].cats = 'egen-kat-aa'; }), /trasig/);
  err(edit((f) => { f.own.questions[0].evil = 1; }), /trasig/);
  err(edit((f) => { f.own.categories[0].id = 'geo'; }), /kategori nummer 1 är trasig/);
  err(edit((f) => { f.own.categories[0].sv = '  '; }), /saknar namn/);
  err(edit((f) => { f.own.categories[0].sv = 'x'.repeat(41); }), /högst 40/);
  // The same checks as the editor: text length, level, accepted answers, sources, categories.
  err(edit((f) => { f.own.questions[0].q = 'x'.repeat(301); }), /högst 300/);
  err(edit((f) => { f.own.questions[0].level = 9; }), /nivå 1 till 5/);
  err(edit((f) => { f.own.questions[0].accept = [['inne']]; }), /Godtagna svar/);
  err(edit((f) => { f.own.questions[0].accept = Array(13).fill(0).map((_, i) => `s${i}`); }), /Högst 12/);
  err(edit((f) => { f.own.questions[1].src = 'javascript:alert(1)'; }), /Källan/);
  err(edit((f) => { f.own.questions[0].cats = ['finns-inte']; }), /Välj 1 till 5 kategorier/);
  err(edit((f) => { f.own.questions[0].a = 5; }), /ska vara text/);
  // The caps: own questions, own categories and saved rounds.
  const full = Array.from({ length: MAX_OWN }, (_, i) => ({ id: `egen-m${i}`, kind: 'clue', cats: ['geo'], tags: ['alla', 'egen'], level: 1, q: `fråga ${i}`, a: `svar ${i}` }));
  err(good, /högst 2000 egna frågor/, { own: full });
  const cats = Array.from({ length: 200 }, (_, i) => ({ id: `egen-kat-${i.toString(16)}0`, sv: `Kat ${i}` }));
  err(good, /högst 200 egna kategorier/, { ownCats: cats });
  const many = Array.from({ length: MAX_SAVED }, (_, i) => ({ id: `sparad-${i.toString(16).padStart(10, '0')}`, name: `O ${i}`, at: i, board: boardOf(BOARD) }));
  err(good, /högst 200 sparade/, { saved: many });
  // Keys like __proto__ and constructor pollute nothing.
  err('{"format":"fragekampen-round","v":1,"name":"x","board":{"categories":[],"final":"fin-1"},"__proto__":{"polluted":1}}', /okänt fält __proto__/);
  const proto = edit((f) => { f.own.questions[0] = JSON.parse(`{"__proto__":{"polluted":1},${JSON.stringify(f.own.questions[0]).slice(1)}`); });
  err(proto, /trasig/);
  err(edit((f) => { f.own.categories[0] = JSON.parse('{"id":"egen-kat-aa","sv":"A","constructor":{"prototype":{"polluted":1}}}'); }), /trasig/);
  err(edit((f) => { f.board.categories[0].cat = '__proto__'; }), /kategorier/);
  assert.equal({}.polluted, undefined);
  // Deeply nested JSON in a field.
  err({ ...good, name: JSON.parse(`${'['.repeat(100000)}${']'.repeat(100000)}`) }, /ska vara text/);
  err(edit((f) => { f.own.questions[0].q = JSON.parse(`${'{"a":'.repeat(5000)}1${'}'.repeat(5000)}`); }), /ska vara text/);
});
