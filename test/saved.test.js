'use strict';
// Sparade omgångar: saved.js (rena funktioner och filen) och hur game.js väljer en sparad omgång. Kör med: node --test test/*.test.js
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
// En tavla i idform, som S.rnd.
const BOARD = { name: 'Slumpad omgång', name_en: 'Random round', random: true,
  categories: [{ name: 'Geografi', name_en: 'Geography', cat: 'geo', clues: ['geo-11', 'geo-21', 'geo-31', 'geo-41', 'geo-51'] },
    { name: 'Musik', name_en: 'Music', cat: 'mus', clues: ['mus-11', 'mus-21', 'mus-31', 'mus-41', 'mus-51'] }],
  final: 'fin-1', tiebreak: ['tie-1', 'tie-2'] };

test('sparade: namnet tvättas och har en längd', () => {
  assert.deepEqual(cleanName('  Jul\u0000afton \n i år '), { name: 'Jul afton i år' });
  assert.match(cleanName('   ').error, /Skriv ett namn/);
  assert.match(cleanName(5).error_en, /must be text/);
  assert.equal(cleanName('x'.repeat(MAX_SAVED_NAME)).name.length, MAX_SAVED_NAME);
  assert.match(cleanName('x'.repeat(MAX_SAVED_NAME + 1)).error, /högst 40 tecken/);
  // Tecken räknas, inte UTF-16-enheter.
  assert.ok(cleanName('🎄'.repeat(MAX_SAVED_NAME)).name);
});

test('sparade: bara tavlan i idform sparas, och inbakade frågor går inte', () => {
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

test('sparade: lägg till, byt namn, ta bort, med unika namn och ett tak', () => {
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
  // Nyast först i listan som TV:n visar. Inga frågetexter, bara rubriker.
  const sum = summary(list);
  assert.deepEqual(sum.map((x) => x.name), ['Nyår', 'Julafton']);
  assert.deepEqual(sum[0].cats, [{ name: 'Geografi', name_en: 'Geography' }, { name: 'Musik', name_en: 'Music' }]);
  assert.deepEqual(Object.keys(sum[0]), ['id', 'name', 'at', 'cats']);
  // Byt namn: samma namn på sig själv går, en annans namn går inte.
  const id = list[0].id;
  assert.equal(renameSaved(list, id, 'julafton').entry.name, 'julafton');
  assert.match(renameSaved(list, id, 'nyår').error, /redan/);
  assert.match(renameSaved(list, 'sparad-0000000000', 'X').error, /finns inte längre/);
  assert.match(renameSaved(list, id, '').error, /Skriv ett namn/);
  list = renameSaved(list, id, 'Midsommar').list;
  assert.deepEqual(list.map((x) => x.name), ['Midsommar', 'Nyår']);
  // Ta bort.
  assert.match(deleteSaved(list, 'nej').error, /finns inte längre/);
  list = deleteSaved(list, id).list;
  assert.deepEqual(list.map((x) => x.name), ['Nyår']);
  // Taket.
  const full = Array.from({ length: MAX_SAVED }, (_, i) => ({ id: `sparad-${i.toString(16).padStart(10, '0')}`, name: `O ${i}`, at: i, board: boardOf(BOARD) }));
  assert.match(addSaved(full, { name: 'En till', board: BOARD }, { newId }).error, /högst 200/);
});

test('sparade: filen skrivs atomiskt med 0600 och läses tillbaka, trasig fil ger ett fel', () => {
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
  // Okända fält i filen följer inte med.
  assert.deepEqual(Object.keys(checkSaved({ saved: [{ ...list[0], extra: 1 }] }).list[0]), ['id', 'name', 'at', 'board']);
  fs.rmSync(dir, { recursive: true });
});

// Ett spel med testbanken, som servern: välj en sparad omgång, starta, spara och läs in igen.
function bankGame({ bank = BANK, saved } = {}) {
  let n = 0;
  const used = [];
  const history = { data: () => ({ round: 0, used: {}, stats: {} }), start: (ids) => used.push(ids), record() {}, clear() {} };
  const g = createGame({ boards: BOARDS, bank, saved, history, rand: () => 0.4, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
  const S = g.state();
  if (!saved) { ['Anna', 'Bert'].forEach((x) => g.join(x)); S.host = 'h'; }
  return { g, S, used, run: (type, x) => g.act(TV, { type, seq: S.seq, ...x }) };
}

test('sparade i spelet: spara den slumpade, välj den igen, spela och fortsätt efter omstart', () => {
  const s = bankGame();
  assert.ok(s.run('random'));
  const board = clone(s.S.rnd);
  const { entry } = addSaved([], { name: 'Julafton', board: s.S.rnd }, { newId });
  // Sparad: omgången i lobbyn får namnet och märket.
  assert.ok(s.g.markSaved(entry.id, entry.name));
  assert.equal(s.S.rnd.name, 'Julafton');
  assert.deepEqual(s.g.view(TV).boards.at(-1), { name: 'Julafton', name_en: 'Julafton', played: false, random: true, saved: true });
  // En annan omgång väljs (en ny slumpad tappar märket), och sedan den sparade igen.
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
  // Spelarna ser inget om sparade omgångar.
  assert.equal(JSON.stringify(s.g.view({ pid: s.S.players[0].id })).includes('saved'), false);
  // Starta: historiken stämplas som för vilken omgång som helst.
  assert.ok(s.run('start'));
  assert.deepEqual(s.used[0], boardIds(board));
  // Omstart: samma omgång fortsätter.
  const again = bankGame({ saved: clone(s.S) });
  assert.equal(again.S.phase, 'board');
  assert.deepEqual(boardIds(again.S.rnd), boardIds(board));
  assert.equal(again.g.view(TV).round, 'Julafton');
  // Mitt i spelet går det inte att välja en sparad omgång.
  assert.match(again.g.useSaved(entry).error, /inte i lobbyn/);
});

test('sparade i spelet: byt namn och ta bort följer med, namn som krockar med questions.js får ett tillägg', () => {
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
  // Samma namn som en omgång i questions.js.
  s.g.useSaved({ ...entry, name: BOARDS[0].name });
  assert.equal(s.S.rnd.name, `${BOARDS[0].name} (sparad)`);
  assert.equal(s.g.view(TV).boards.filter((b) => b.name === BOARDS[0].name).length, 1);
});

test('sparade i spelet: frågor som inte finns längre byts ut, och går det inte står den förra omgången kvar', () => {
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
  // En bank där inget går att laga: felet, och omgången som var vald står kvar.
  const before = clone(s.S.rnd);
  const empty = bankGame({ bank: { cats: BANK.cats, questions: [] } });
  assert.match(empty.g.useSaved(entry).error, /går inte att spela längre/);
  assert.equal(empty.S.rnd, null);
  assert.deepEqual(s.S.rnd, before);
  // Kategorierna får sina namn från banken som de heter nu.
  const renamed = clone(entry);
  renamed.board.categories[0].name = 'Gammalt namn';
  s.g.useSaved(renamed);
  assert.equal(s.S.rnd.categories[0].name, BANK.cats[renamed.board.categories[0].cat].sv);
});
