'use strict';
// Kör med: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGame, checkBoards, ranking, OPEN_MS, FINAL_MS, PRACTICE, slides } = require('../game.js');
const BOARDS = require('./fixture-questions.js');

const TV = { tv: true }, HOST = { host: true };
const P = (id) => ({ pid: id });

// Ett spel med styrd slump och styrd uppkoppling.
function setup({ players = ['Anna', 'Bert', 'Cilla'], saved, same, boards = BOARDS } = {}) {
  const offline = new Set();
  let n = 0;
  const g = createGame({
    boards, saved, same, countdownMs: 3000,
    randInt: () => 0, newId: () => `p${++n}`,
    isOnline: (id) => !offline.has(id), onChange: () => {},
  });
  const S = g.state();
  const ids = players.map((name) => g.join(name).id);
  const run = (who, type, extra) => g.act(who, { type, seq: S.seq, ...extra });
  return { g, S, ids, offline, run };
}
function start(t, opts) {
  const s = setup(opts);
  s.S.host = 'hostsid';
  assert.ok(s.run(TV, 'start'));
  return s;
}
// Hoppar fram till slutfrågan med givna poäng.
function toFinal(s, scores) {
  s.ids.forEach((id, i) => { s.S.players.find((p) => p.id === id).score = scores[i]; });
  assert.ok(s.run(TV, 'finish'));
  assert.equal(s.S.phase, 'final-bet');
}
const json = (v) => JSON.stringify(v);

test('checkBoards godkänner fixturen och hittar fel', () => {
  assert.equal(checkBoards(BOARDS), null);
  assert.match(checkBoards([]), /minst en omgång/);
  assert.match(checkBoards({}), /minst en omgång/);
  const bad = JSON.parse(JSON.stringify(BOARDS));
  bad[0].categories[0].clues.pop();
  assert.match(checkBoards(bad), /exakt 5 frågor/);
  const noFinal = JSON.parse(JSON.stringify(BOARDS));
  delete noFinal[1].final;
  assert.match(checkBoards(noFinal), /Omgång 2: final/);
  const badQ = JSON.parse(JSON.stringify(BOARDS));
  badQ[0].categories[1].clues[2].a = 5;
  assert.match(checkBoards(badQ), /Musik, fråga 3/);
  const badAccept = JSON.parse(JSON.stringify(BOARDS));
  badAccept[0].final.accept = ['ok', 5];
  assert.match(checkBoards(badAccept), /accept/);
  const oneAccept = JSON.parse(JSON.stringify(BOARDS));
  oneAccept[1].final.accept = 'Ett svar';
  assert.equal(checkBoards(oneAccept), null, 'accept får vara en enda text');
  const dup = JSON.parse(JSON.stringify(BOARDS));
  dup[1].name = 'Omgång 1';
  assert.match(checkBoards(dup), /Två omgångar/);
});

test('vanlig fråga: välj, öppna, buzza, rätt', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  const [a, b] = s.ids;
  assert.equal(s.S.phase, 'board');
  assert.ok(s.run(HOST, 'select', { c: 0, r: 0 }));
  assert.equal(s.S.phase, 'clue');
  // Spelaren får varken fråga eller svar, värden får båda plus accept.
  const pv = s.g.view(P(a)), hv = s.g.view(HOST), tv = s.g.view(TV);
  assert.equal(pv.clue.q, undefined); assert.equal(pv.clue.a, undefined);
  assert.equal(hv.clue.q, 'G1 fråga 1'); assert.equal(hv.clue.a, 'G1 svar 1'); assert.deepEqual(hv.clue.accept, ['G1 alt']);
  assert.equal(tv.clue.q, 'G1 fråga 1'); assert.equal(tv.clue.a, undefined); assert.equal(tv.clue.fact, undefined);
  assert.ok(s.run(HOST, 'open'));
  assert.equal(s.S.phase, 'countdown');
  assert.equal(s.g.view(P(a)).timer.total, 3000);
  t.mock.timers.tick(3000);
  assert.equal(s.S.phase, 'open');
  assert.ok(s.g.act(P(b), { type: 'buzz' }));
  assert.equal(s.S.phase, 'buzzed');
  assert.equal(s.g.act(P(a), { type: 'buzz' }), false, 'bara en kan buzza');
  assert.ok(s.run(HOST, 'judge', { ok: true }));
  assert.equal(s.S.phase, 'reveal');
  assert.equal(s.S.players[1].score, 100);
  assert.equal(s.S.turn, b);
  const tr = s.g.view(TV);
  assert.equal(tr.clue.a, 'G1 svar 1'); assert.equal(tr.clue.fact, 'G1 fakta'); assert.equal(tr.clue.accept, undefined);
  assert.ok(s.run(TV, 'next'));
  assert.equal(s.S.phase, 'board');
});

test('fel svar låser spelaren och de andra får chansen', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  const [a, b, c] = s.ids;
  s.run(HOST, 'select', { c: 0, r: 1 });
  s.run(HOST, 'open');
  // För tidigt tryck ger en halv sekunds spärr.
  t.mock.timers.tick(2900);
  assert.equal(s.g.act(P(a), { type: 'buzz' }), false);
  t.mock.timers.tick(100);
  assert.equal(s.S.phase, 'open');
  assert.equal(s.g.act(P(a), { type: 'buzz' }), false, 'spärrad');
  assert.ok(s.g.act(P(b), { type: 'buzz' }));
  assert.ok(s.run(HOST, 'judge', { ok: false }));
  assert.equal(s.S.players[1].score, -200);
  assert.equal(s.S.phase, 'countdown');
  assert.deepEqual(s.S.clue.locked, [b]);
  t.mock.timers.tick(3000);
  assert.equal(s.g.act(P(b), { type: 'buzz' }), false, 'utslagen');
  assert.ok(s.g.act(P(a), { type: 'buzz' }));
  s.run(HOST, 'judge', { ok: false });
  t.mock.timers.tick(3000);
  assert.ok(s.g.act(P(c), { type: 'buzz' }));
  s.run(HOST, 'judge', { ok: false });
  assert.equal(s.S.phase, 'reveal');
  assert.equal(s.S.clue.result, 'nobody');
});

test('tiden tar slut och TV:n kan döma när värden är borta', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  s.run(HOST, 'select', { c: 1, r: 0 });
  s.run(TV, 'open');
  t.mock.timers.tick(3000);
  t.mock.timers.tick(OPEN_MS);
  assert.equal(s.S.phase, 'reveal');
  assert.equal(s.S.clue.result, 'timeout');
  s.run(TV, 'next');
  s.run(TV, 'select', { c: 1, r: 1 });
  s.run(TV, 'open');
  t.mock.timers.tick(3000);
  s.g.act(P(s.ids[2]), { type: 'buzz' });
  assert.ok(s.run(TV, 'judge', { ok: true }));
  assert.equal(s.S.players[2].score, 200);
});

test('dubbla poäng och dubbeltryck', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  // randInt ger alltid 0, så de två första rutorna i poolen blir dubbla: 0,2 och 0,3.
  assert.deepEqual(s.S.doubles, ['0,2', '0,3']);
  const seq = s.S.seq;
  assert.ok(s.g.act(HOST, { type: 'select', c: 0, r: 2, seq }));
  assert.equal(s.g.act(TV, { type: 'select', c: 0, r: 4, seq }), false, 'gammalt seq avvisas');
  assert.equal(s.g.view(TV).clue.value, 600);
  assert.ok(s.g.view(TV).clue.double);
  s.run(HOST, 'open');
  t.mock.timers.tick(3000);
  s.g.act(P(s.ids[0]), { type: 'buzz' });
  s.run(HOST, 'judge', { ok: true });
  assert.equal(s.S.players[0].score, 600);
  s.run(HOST, 'next');
  assert.equal(s.run(HOST, 'select', { c: 0, r: 2 }), false, 'redan använd');
  assert.equal(s.run(HOST, 'select', { c: 2, r: 0 }), false, 'finns inte');
  assert.equal(s.run(HOST, 'select', { c: '0', r: 1 }), false, 'fel typ');
});

test('välj omgång i lobbyn, "spelad" och nytt spel går till omgång 2', (t) => {
  const s = setup();
  s.S.host = 'hostsid';
  let v = s.g.view(TV);
  assert.equal(v.pick, 0);
  assert.deepEqual(v.boards, [{ name: 'Omgång 1', name_en: 'Round 1', played: false }, { name: 'Omgång 2', name_en: 'Omgång 2', played: false }]);
  assert.equal(s.g.view(P(s.ids[0])).boards, undefined);
  assert.equal(s.run(TV, 'pick', { b: 2 }), false);
  assert.equal(s.run(TV, 'pick', { b: '1' }), false);
  assert.equal(s.g.act(P(s.ids[0]), { type: 'pick', b: 1, seq: s.S.seq }), false, 'spelare får inte välja');
  assert.ok(s.run(HOST, 'pick', { b: 1 }));
  assert.ok(s.run(HOST, 'pick', { b: 0 }));
  assert.ok(s.run(TV, 'start'));
  assert.deepEqual(s.g.view(TV).cats, ['Geografi', 'Musik']);
  assert.deepEqual(s.S.played, ['Omgång 1']);
  // Spela alla tio rutor utan svar, sedan slutfrågan utan insatser.
  for (let c = 0; c < 2; c++) for (let r = 0; r < 5; r++) {
    assert.ok(s.run(HOST, 'select', { c, r }));
    assert.ok(s.run(HOST, 'reveal'));
    assert.ok(s.run(HOST, 'next'));
  }
  assert.equal(s.S.phase, 'final-bet');
  s.run(HOST, 'fq', { force: true });
  s.run(HOST, 'fstop');
  s.run(HOST, 'freveal');
  for (let i = 0; i < 4; i++) assert.ok(s.run(TV, 'fnext'));
  assert.ok(s.run(TV, 'fnext'));
  assert.equal(s.S.phase, 'end');
  assert.ok(s.run(TV, 'newgame'));
  assert.equal(s.S.phase, 'lobby');
  v = s.g.view(HOST);
  assert.equal(v.pick, 1, 'första ospelade');
  assert.deepEqual(v.boards.map((b) => b.played), [true, false]);
  assert.ok(s.S.players.every((p) => p.score === 0));
  assert.ok(s.run(HOST, 'start'));
  assert.equal(s.g.view(TV).round, 'Omgång 2');
  assert.deepEqual(s.g.view(TV).cats, ['Historia', 'Film']);
  s.run(HOST, 'select', { c: 0, r: 0 });
  assert.equal(s.g.view(HOST).clue.q, 'H2 fråga 1');
  assert.deepEqual(s.S.played, ['Omgång 1', 'Omgång 2']);
  s.run(HOST, 'reveal'); s.run(HOST, 'next'); s.run(HOST, 'finish');
  assert.equal(s.g.view(HOST).fin.cat, 'Mat');
  assert.deepEqual(s.g.view(HOST).fin.accept, ['Svar två'], 'en enda accept-text blir en lista');
});

test('slutfrågan hela vägen: insatser, svar, rättning, avslöjande, poäng', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t, { players: ['Anna', 'Bert', 'Cilla', 'Dan'] });
  const [a, b, c, d] = s.ids;
  toFinal(s, [1200, -300, 400, 800]);
  // Insatser: max är poängen om den är över 500, annars 500. Minst 0.
  assert.equal(s.g.view(P(a)).fin.max, 1200);
  assert.equal(s.g.view(P(b)).fin.max, 500);
  assert.equal(s.g.view(P(c)).fin.max, 500);
  const bet = (id, amount) => s.g.act(P(id), { type: 'bet', amount });
  assert.equal(bet(a, 1201), false);
  assert.equal(bet(a, -1), false);
  assert.equal(bet(a, 10.5), false);
  assert.equal(bet(a, '100'), false);
  assert.equal(s.g.act(TV, { type: 'bet', amount: 100 }), false, 'TV:n satsar inte');
  assert.ok(bet(a, 1200));
  assert.ok(bet(b, 500), 'minuspoäng får satsa 500');
  assert.equal(bet(c, 501), false);
  assert.ok(bet(c, 100));
  assert.ok(bet(c, 0), 'kan ändra sig');
  // Dan har inte satsat än: vanligt fortsätt går inte, tvingat går.
  assert.equal(s.g.view(TV).fin.ready, false);
  assert.deepEqual(s.g.view(TV).fin.betIds, [a, b, c]);
  assert.equal(s.run(HOST, 'fq'), false);
  s.offline.add(d);
  assert.equal(s.g.view(HOST).fin.ready, true, 'frånkopplade räknas inte');
  s.offline.delete(d);
  assert.ok(s.run(HOST, 'fq', { force: true }));
  assert.equal(s.S.phase, 'final-answer');
  assert.equal(bet(a, 100), false, 'för sent att satsa');
  // Svar: tvättas, högst 60 tecken, kan skickas om.
  const ans = (id, text) => s.g.act(P(id), { type: 'answer', text });
  assert.equal(ans(a, 'x'.repeat(61)), false);
  assert.equal(ans(a, '   '), false);
  assert.equal(ans(a, 5), false);
  assert.ok(ans(a, '  Slutsvar\u0000  ett \n'));
  assert.equal(s.S.fin.answers[a], 'Slutsvar ett');
  assert.ok(ans(b, 'Fel svar'));
  assert.ok(ans(b, 'Annat svar'));
  assert.ok(ans(d, 'Gissning'), 'den som inte satsade får ändå svara');
  assert.equal(s.g.view(P(a)).fin.myAnswer, 'Slutsvar ett');
  assert.deepEqual(s.g.view(TV).fin.answered, [a, b, d]);
  // Tiden går ut: Cilla svarade inte och räknas som fel.
  t.mock.timers.tick(FINAL_MS);
  assert.equal(s.S.phase, 'final-judge');
  assert.equal(ans(c, 'sent'), false);
  const hv = s.g.view(HOST).fin;
  assert.equal(hv.a, 'Slutsvar ett'); assert.deepEqual(hv.accept, ['Annat svar']);
  assert.deepEqual(hv.answers.map((x) => [x.text, x.ok]), [['Slutsvar ett', null], ['Annat svar', null], [null, false], ['Gissning', null]]);
  assert.equal(hv.ready, false);
  const judge = (who, id, ok) => s.g.act(who, { type: 'fjudge', id, ok, seq: s.S.seq });
  assert.equal(judge(TV, a, true), false, 'bara värden rättar');
  assert.equal(judge(HOST, c, true), false, 'inget svar att rätta');
  assert.ok(judge(HOST, a, true));
  assert.ok(judge(HOST, b, false));
  assert.ok(judge(HOST, b, true), 'kan ändra sig');
  assert.equal(s.run(HOST, 'freveal'), false, 'Dan är inte rättad');
  assert.ok(judge(HOST, d, false));
  assert.ok(s.g.view(HOST).fin.ready);
  assert.ok(s.run(TV, 'freveal'));
  assert.equal(s.S.phase, 'final-reveal');
  // Lägst först: Bert -300, Cilla 400, Dan 800, Anna 1200.
  assert.deepEqual(s.S.fin.order, [b, c, d, a]);
  assert.deepEqual(s.g.view(TV).fin.shown, []);
  const seq = s.S.seq;
  assert.ok(s.run(TV, 'fnext'));
  assert.equal(s.g.act(HOST, { type: 'fnext', seq }), false, 'dubbeltryck');
  let shown = s.g.view(TV).fin.shown;
  assert.deepEqual(shown[0], { id: b, answer: 'Annat svar', ok: true, bet: 500, noBet: false, before: -300, after: 200 });
  assert.equal(s.S.players[1].score, 200);
  assert.equal(s.S.players[0].score, 1200, 'Anna inte avslöjad än');
  s.run(TV, 'fnext'); s.run(TV, 'fnext'); s.run(TV, 'fnext');
  shown = s.g.view(TV).fin.shown;
  assert.deepEqual(shown.map((x) => [x.ok, x.bet, x.after]), [[true, 500, 200], [false, 0, 400], [false, 0, 800], [true, 1200, 2400]]);
  assert.equal(shown[2].noBet, true);
  assert.equal(s.g.view(TV).fin.a, undefined, 'svaret visas efter alla spelare');
  assert.ok(s.run(TV, 'fnext'));
  assert.equal(s.g.view(TV).fin.a, 'Slutsvar ett');
  assert.equal(s.g.view(TV).fin.fact, 'Rolig fakta');
  assert.ok(s.run(TV, 'fnext'));
  assert.equal(s.S.phase, 'end');
  assert.deepEqual(s.S.players.map((p) => p.score), [2400, 200, 400, 800]);
  assert.deepEqual(s.g.view(P(c)).ranks.map((r) => [r.id, r.place]), [[a, 1], [d, 2], [c, 3], [b, 4]]);
});

test('slutfrågan: inga läckor till spelare eller TV', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  const [a, b, c] = s.ids;
  toFinal(s, [600, 300, 0]);
  s.g.act(P(a), { type: 'bet', amount: 432 });
  s.g.act(P(b), { type: 'bet', amount: 321 });
  const secretsIn = (v) => ['432', '321', 'Slutfråga ett', 'Slutsvar ett', 'Rolig fakta', 'Annat svar', 'Hemligt svar', 'Bert svarar'].filter((x) => json(v).includes(x));
  const check = (label, want) => {
    for (const [who, expect] of Object.entries(want)) {
      const v = who === 'tv' ? s.g.view(TV) : who === 'host' ? s.g.view(HOST) : s.g.view(P(s.ids['abc'.indexOf(who)]));
      assert.deepEqual(secretsIn(v).sort(), expect.sort(), `${label} ${who}`);
    }
  };
  // final-bet: frågan bara hos värden. Insatserna bara hos den som satsat.
  check('bet', { tv: [], host: ['Slutfråga ett', 'Slutsvar ett', 'Rolig fakta', 'Annat svar'], a: ['432'], b: ['321'], c: [] });
  assert.equal(s.g.view(TV).fin.cat, 'Jul');
  assert.equal(s.g.view(P(c)).fin.cat, 'Jul');
  s.run(HOST, 'fq', { force: true });
  s.g.act(P(a), { type: 'answer', text: 'Hemligt svar' });
  s.g.act(P(b), { type: 'answer', text: 'Bert svarar' });
  // final-answer: frågan hos alla. Svaren bara hos den som skrev dem.
  check('answer', { tv: ['Slutfråga ett'], host: ['Slutfråga ett', 'Slutsvar ett', 'Rolig fakta', 'Annat svar'],
    a: ['Slutfråga ett', '432', 'Hemligt svar'], b: ['Slutfråga ett', '321', 'Bert svarar'], c: ['Slutfråga ett'] });
  assert.ok(s.g.view(P(a)).timer.left > 0);
  s.run(HOST, 'fstop');
  // final-judge: värden ser svaren, inte insatserna.
  check('judge', { tv: ['Slutfråga ett'], host: ['Slutfråga ett', 'Slutsvar ett', 'Rolig fakta', 'Annat svar', 'Hemligt svar', 'Bert svarar'],
    a: ['Slutfråga ett', '432', 'Hemligt svar'], b: ['Slutfråga ett', '321', 'Bert svarar'], c: ['Slutfråga ett'] });
  assert.equal(s.g.view(TV).fin.answers, undefined);
  s.g.act(HOST, { type: 'fjudge', id: a, ok: true, seq: s.S.seq });
  s.g.act(HOST, { type: 'fjudge', id: b, ok: false, seq: s.S.seq });
  s.run(HOST, 'freveal');
  // final-reveal: ordningen är Cilla (0), Bert (300), Anna (600). Inget visas före Nästa.
  check('reveal 0', { tv: ['Slutfråga ett'], host: ['Slutfråga ett', 'Slutsvar ett', 'Rolig fakta', 'Annat svar'],
    a: ['Slutfråga ett', '432', 'Hemligt svar'], b: ['Slutfråga ett', '321', 'Bert svarar'], c: ['Slutfråga ett'] });
  s.run(TV, 'fnext'); // Cilla
  s.run(TV, 'fnext'); // Bert
  check('reveal 2', { tv: ['Slutfråga ett', '321', 'Bert svarar'], host: ['Slutfråga ett', 'Slutsvar ett', 'Rolig fakta', 'Annat svar', '321', 'Bert svarar'],
    a: ['Slutfråga ett', '432', 'Hemligt svar'], b: ['Slutfråga ett', '321', 'Bert svarar'], c: ['Slutfråga ett'] });
  assert.equal(s.g.view(P(b)).fin.mine.after, -21);
  assert.equal(s.g.view(P(a)).fin.mine, undefined);
  assert.equal(s.g.view(P(a)).fin.shown, undefined, 'spelare får inte de andras resultat');
  s.run(TV, 'fnext'); // Anna
  s.run(TV, 'fnext'); // rätt svar
  check('reveal svar', { tv: ['Slutfråga ett', '321', 'Bert svarar', '432', 'Hemligt svar', 'Slutsvar ett', 'Rolig fakta'] });
  assert.equal(json(s.g.view(P(c))).includes('Slutsvar ett'), false, 'spelare får aldrig facit');
});

test('omstart mitt i slutfrågan behåller insatser och svar', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  const [a, b] = s.ids;
  toFinal(s, [700, 200, 100]);
  s.g.act(P(a), { type: 'bet', amount: 700 });
  // Spara och starta om under insatserna.
  let saved = JSON.parse(json(s.S));
  let g2 = createGame({ boards: BOARDS, saved, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  assert.equal(g2.state().phase, 'final-bet');
  assert.equal(g2.view(P(a)).fin.myBet, 700, 'mobilen ser sin insats igen');
  assert.equal(g2.view(P(b)).fin.myBet, null);
  assert.ok(g2.act(P(b), { type: 'bet', amount: 50 }));
  assert.ok(g2.act(TV, { type: 'fq', force: true, seq: g2.state().seq }));
  assert.ok(g2.act(P(b), { type: 'answer', text: 'Mitt svar' }));
  // Omstart under svaren: timern startar om med en hel minut.
  saved = JSON.parse(json(g2.state()));
  let changed = 0;
  g2 = createGame({ boards: BOARDS, saved, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => { changed++; } });
  assert.equal(g2.state().phase, 'final-answer');
  assert.equal(g2.view(P(b)).fin.myAnswer, 'Mitt svar');
  assert.equal(g2.view(P(b)).fin.myBet, 50);
  assert.equal(g2.view(P(b)).timer.left, FINAL_MS);
  t.mock.timers.tick(FINAL_MS);
  assert.equal(g2.state().phase, 'final-judge');
  assert.equal(changed, 1);
  g2.act(HOST, { type: 'fjudge', id: b, ok: true, seq: g2.state().seq });
  g2.act(HOST, { type: 'freveal', seq: g2.state().seq });
  g2.act(TV, { type: 'fnext', seq: g2.state().seq });
  g2.act(TV, { type: 'fnext', seq: g2.state().seq });
  // Omstart under avslöjandet: redan visade poäng räknas inte två gånger.
  saved = JSON.parse(json(g2.state()));
  const g3 = createGame({ boards: BOARDS, saved, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  assert.equal(g3.view(TV).fin.shown.length, 2);
  assert.deepEqual(g3.state().players.map((p) => p.score), [700, 250, 100]);
  g3.act(TV, { type: 'fnext', seq: g3.state().seq });
  assert.deepEqual(g3.state().players.map((p) => p.score), [0, 250, 100], 'Anna satsade allt och svarade inte');
});

test('ändrade frågor: spelarna är kvar, spelet börjar om i lobbyn', (t) => {
  const s = start(t);
  s.run(HOST, 'select', { c: 0, r: 0 });
  const saved = JSON.parse(json(s.S));
  const changed = [{ ...BOARDS[0], name: 'Ny omgång' }, BOARDS[1]];
  const g = createGame({ boards: changed, saved, same: false, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  const S = g.state();
  assert.equal(S.phase, 'lobby');
  assert.equal(S.host, 'hostsid');
  assert.deepEqual(S.players.map((p) => p.name), ['Anna', 'Bert', 'Cilla']);
  assert.deepEqual(S.played, [], 'Omgång 1 finns inte längre');
  assert.ok(S.seq > saved.seq);
  assert.equal(g.view(TV).clue, undefined);
});

test('lika poäng ger delad placering', () => {
  assert.deepEqual(ranking([{ id: 'a', score: 300 }, { id: 'b', score: 500 }, { id: 'c', score: 500 }, { id: 'd', score: 100 }]).map((r) => [r.id, r.place]),
    [['b', 1], ['c', 1], ['a', 3], ['d', 4]]);
});

test('ogiltiga åtgärder avvisas', (t) => {
  const s = start(t);
  const [a] = s.ids;
  assert.equal(s.g.act(P(a), { type: 'select', c: 0, r: 0, seq: s.S.seq }), false, 'spelare styr inte');
  assert.equal(s.g.act({}, { type: 'bet', amount: 0 }), false);
  assert.equal(s.run(TV, 'fq', { force: true }), false, 'inte i slutfrågan än');
  assert.equal(s.run(TV, 'newgame'), false);
  assert.equal(s.run(TV, 'nope'), false);
  assert.equal(s.run(HOST, 'adjust', { id: a, delta: 500 }), false);
  assert.ok(s.run(HOST, 'adjust', { id: a, delta: -100 }));
  assert.equal(s.run(HOST, 'newhost'), false, 'bara TV:n byter värd');
  assert.ok(s.run(TV, 'newhost'));
  assert.equal(s.S.host, null);
});

test('Börja om helt nollar allt men behåller värden', () => {
  const s = start();
  s.run(HOST, 'select', { c: 0, r: 0 });
  assert.equal(s.run(P(s.ids[0]), 'wipe'), false, 'spelare får inte nolla');
  assert.ok(s.run(HOST, 'wipe'));
  assert.equal(s.S.phase, 'lobby');
  assert.deepEqual([s.S.players, s.S.played, s.S.used, s.S.clue, s.S.fin], [[], [], [], null, null]);
  assert.equal(s.S.host, 'hostsid');
  assert.equal(s.g.view(P(s.ids[0])).role, 'guest', 'gamla spelare måste gå med igen');
  assert.ok(s.g.join('Anna').isNew);
});

test('besvarade rutor minns vem som tog poängen', () => {
  const s = start();
  s.run(HOST, 'select', { c: 0, r: 1 });
  s.run(HOST, 'open'); s.S.phase = 'open';
  assert.ok(s.g.act(P(s.ids[1]), { type: 'buzz' }));
  assert.ok(s.run(HOST, 'judge', { ok: true }));
  assert.deepEqual(s.g.view(TV).won, { '0,1': s.ids[1] });
  assert.equal(s.g.view(P(s.ids[0])).won, undefined, 'spelare behöver inte tavlan');
  s.run(HOST, 'next');
  s.run(HOST, 'select', { c: 0, r: 2 });
  s.run(HOST, 'reveal');
  assert.deepEqual(Object.keys(s.g.view(HOST).won), ['0,1'], 'överhoppad fråga har ingen vinnare');
  assert.ok(s.run(HOST, 'wipe'));
  assert.deepEqual(s.S.won, {});
});

// Genomgång och övningsfråga
function startIntro(t) {
  const s = setup();
  s.S.host = 'hostsid';
  assert.ok(s.run(HOST, 'start', { intro: true }));
  return s;
}
// Den riktiga tavlan ska se ut som efter en vanlig start.
function assertFreshBoard(s) {
  assert.equal(s.S.phase, 'board');
  assert.ok(s.S.players.every((p) => p.score === 0), 'övningspoängen är nollade');
  assert.deepEqual(s.S.used, []);
  assert.deepEqual(s.S.won, {});
  assert.deepEqual(s.S.doubles, ['0,2', '0,3']);
  assert.equal(s.S.clue, null);
  assert.equal(s.S.practice, false);
  assert.equal(s.S.intro, null);
  assert.ok(s.ids.includes(s.S.turn), 'någon väljer först');
  assert.equal(s.g.view(TV).fresh, true);
  assert.equal(s.g.view(HOST).practice, undefined);
}

test('genomgång, övningsfråga och sedan riktiga spelet', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = startIntro(t);
  const [a, b] = s.ids;
  assert.equal(s.S.phase, 'intro');
  assert.deepEqual(s.S.played, ['Omgång 1']);
  assert.equal(s.S.turn, null, 'ingen väljer under genomgången');
  // Tiderna i texten kommer från inställningarna.
  const slides = [];
  for (let i = 0; i < 4; i++) {
    const tv = s.g.view(TV).intro, hv = s.g.view(HOST).intro, pv = s.g.view(P(a)).intro;
    assert.deepEqual([tv.step, tv.count], [i, 4]);
    assert.deepEqual(hv, tv, 'värden får samma text som TV:n');
    assert.deepEqual(pv, { step: i, count: 4, title: tv.title, title_en: tv.title_en }, 'spelare får bara rubriken');
    slides.push(tv);
    assert.ok(s.run(i % 2 ? TV : HOST, 'next'));
  }
  const all = json(slides);
  assert.match(all, /ner från 3\./);
  assert.ok(all.includes(`${OPEN_MS / 1000} sekunder`));
  assert.match(all, /en halv sekund/);
  assert.match(all, /dubbla poäng/);
  assert.ok(all.includes(`${FINAL_MS / 1000} sekunder`));
  // Övningstavlan: inga riktiga rutor går att välja.
  assert.equal(s.S.phase, 'practice');
  assert.equal(s.g.view(P(a)).practice, true);
  assert.equal(s.run(HOST, 'select', { c: 0, r: 0 }), false, 'riktig ruta under övningen');
  assert.equal(s.run(HOST, 'adjust', { id: a, delta: 100 }), false);
  assert.equal(s.run(HOST, 'finish'), false);
  assert.ok(s.run(HOST, 'select', { practice: true }));
  assert.equal(s.S.phase, 'clue');
  const hv = s.g.view(HOST).clue, tv = s.g.view(TV).clue;
  assert.deepEqual([hv.cat, hv.q, hv.a, hv.value, hv.double, hv.practice], ['Övning', PRACTICE.q, PRACTICE.a, 100, false, true]);
  assert.equal(tv.q, PRACTICE.q); assert.equal(tv.a, undefined);
  // Hela flödet: för tidigt tryck, fel svar, ny chans, rätt svar.
  assert.ok(s.run(HOST, 'open'));
  t.mock.timers.tick(2900);
  assert.equal(s.g.act(P(a), { type: 'buzz' }), false);
  t.mock.timers.tick(100);
  assert.equal(s.S.phase, 'open');
  assert.equal(s.g.act(P(a), { type: 'buzz' }), false, 'spärrad en halv sekund');
  assert.ok(s.g.act(P(b), { type: 'buzz' }));
  assert.ok(s.run(HOST, 'judge', { ok: false }));
  assert.equal(s.S.players[1].score, -100, 'poängen syns under övningen');
  assert.equal(s.S.phase, 'countdown');
  t.mock.timers.tick(3000);
  assert.equal(s.g.act(P(b), { type: 'buzz' }), false, 'utslagen');
  assert.ok(s.g.act(P(a), { type: 'buzz' }));
  assert.ok(s.run(HOST, 'judge', { ok: true }));
  assert.equal(s.S.phase, 'reveal');
  assert.equal(s.S.players[0].score, 100);
  assert.deepEqual(s.S.won, {}, 'övningen ger ingen ruta');
  assert.equal(s.S.turn, null);
  const tr = s.g.view(TV).clue;
  assert.equal(tr.a, PRACTICE.a); assert.equal(tr.fact, PRACTICE.fact);
  assert.equal(s.run(HOST, 'skipintro'), false);
  assert.ok(s.run(TV, 'next'));
  assertFreshBoard(s);
  assert.equal(s.run(HOST, 'skippractice'), false, 'övningen är redan slut');
  assert.ok(s.run(HOST, 'select', { c: 0, r: 2 }));
  assert.equal(s.g.view(TV).clue.double, true, 'dubbla rutor finns kvar');
  assert.equal(s.g.view(TV).fresh, undefined, 'raden försvinner när första rutan väljs');
});

test('egen övningsfråga i questions.js', () => {
  const own = JSON.parse(JSON.stringify(BOARDS));
  own[0].practice = { cat: 'Prov', q: 'Egen fråga', a: 'Eget svar', accept: ['Alt'] };
  assert.equal(checkBoards(own), null);
  const s = setup({ boards: own });
  s.S.host = 'hostsid';
  s.run(HOST, 'start', { intro: true });
  for (let i = 0; i < 4; i++) s.run(HOST, 'next');
  s.run(HOST, 'select', { practice: true });
  const hv = s.g.view(HOST).clue;
  assert.deepEqual([hv.cat, hv.q, hv.a, hv.accept, hv.fact], ['Prov', 'Egen fråga', 'Eget svar', ['Alt'], undefined]);
  // Fel i övningsfrågan hittas.
  const bad = (practice) => { const x = JSON.parse(JSON.stringify(BOARDS)); x[1].practice = practice; return checkBoards(x); };
  assert.match(bad(null), /Omgång 2: practice ska ha cat, q och a/);
  assert.match(bad({ cat: 'X', q: 'Fråga' }), /practice/);
  assert.match(bad({ cat: 'X', q: 'F', a: 'S', accept: [1] }), /övningsfrågan: accept/);
  assert.match(bad({ cat: 'X', q: 'F', a: 'S', fact: '' }), /övningsfrågan: fact/);
});

test('hoppa över genomgången går direkt till riktiga spelet', () => {
  const s = startIntro();
  s.run(HOST, 'next');
  assert.equal(s.g.act(P(s.ids[0]), { type: 'skipintro', seq: s.S.seq }), false, 'spelare får inte hoppa över');
  const seq = s.S.seq;
  assert.ok(s.run(TV, 'skipintro'));
  assert.equal(s.g.act(HOST, { type: 'skipintro', seq }), false, 'dubbeltryck');
  assertFreshBoard(s);
});

test('hoppa över övningen, även mitt i frågan', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let s = startIntro(t);
  for (let i = 0; i < 4; i++) s.run(HOST, 'next');
  assert.ok(s.run(HOST, 'skippractice'));
  assertFreshBoard(s);
  // Mitt i övningsfrågan, efter ett fel svar.
  s = startIntro(t);
  for (let i = 0; i < 4; i++) s.run(HOST, 'next');
  s.run(HOST, 'select', { practice: true });
  s.run(HOST, 'open');
  t.mock.timers.tick(3000);
  s.g.act(P(s.ids[0]), { type: 'buzz' });
  s.run(HOST, 'judge', { ok: false });
  assert.equal(s.S.phase, 'countdown');
  assert.ok(s.run(TV, 'skippractice'));
  assertFreshBoard(s);
  // Nedräkningens timer är stoppad.
  t.mock.timers.tick(10000);
  assert.equal(s.S.phase, 'board');
});

test('start utan genomgång fungerar som förut', () => {
  const s = setup();
  s.S.host = 'hostsid';
  assert.ok(s.run(TV, 'start', { intro: false }));
  assert.equal(s.S.phase, 'board');
  assert.equal(s.g.view(TV).fresh, undefined, 'ingen "på riktigt"-rad');
  assert.equal(s.g.view(TV).practice, undefined);
  assert.equal(s.S.turn, s.ids[0]);
  const s2 = start();
  assert.equal(s2.S.phase, 'board');
  assert.equal(s2.S.intro, null);
  assert.equal(s2.run(HOST, 'skipintro'), false);
  assert.equal(s2.run(HOST, 'skippractice'), false);
  assert.equal(s2.run(HOST, 'select', { practice: true }), false, 'ingen övningsruta på riktiga tavlan');
});

test('övningssvaret läcker inte till spelarna', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = startIntro(t);
  const [a, b] = s.ids;
  for (let i = 0; i < 4; i++) s.run(HOST, 'next');
  s.run(HOST, 'select', { practice: true });
  const leaks = (v) => [PRACTICE.q, PRACTICE.a, PRACTICE.fact].filter((x) => json(v).includes(x));
  for (const step of ['clue', 'countdown', 'open', 'buzzed', 'reveal']) {
    if (step === 'countdown') s.run(HOST, 'open');
    if (step === 'open') t.mock.timers.tick(3000);
    if (step === 'buzzed') s.g.act(P(b), { type: 'buzz' });
    if (step === 'reveal') s.run(HOST, 'judge', { ok: true });
    assert.equal(s.S.phase, step);
    assert.deepEqual(leaks(s.g.view(P(a))), [], `spelare i ${step}`);
    assert.deepEqual(leaks(s.g.view(TV)), step === 'reveal' ? [PRACTICE.q, PRACTICE.a, PRACTICE.fact] : [PRACTICE.q], `TV i ${step}`);
    assert.equal(s.g.view(P(a)).clue.practice, true);
  }
});

test('omstart mitt i genomgången och mitt i övningen', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = startIntro(t);
  const [a, b] = s.ids;
  s.run(HOST, 'next'); s.run(HOST, 'next');
  const again = (S) => createGame({ boards: BOARDS, saved: JSON.parse(json(S)), randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  let g = again(s.S);
  assert.equal(g.state().phase, 'intro');
  assert.equal(g.view(TV).intro.step, 2);
  // Trasigt sparat steg börjar om från första bilden.
  g = again({ ...s.S, intro: { step: 9 } });
  assert.equal(g.view(TV).intro.step, 0);
  g = again(s.S);
  const run = (who, type, extra) => g.act(who, { type, seq: g.state().seq, ...extra });
  run(HOST, 'next'); run(HOST, 'next');
  assert.equal(g.state().phase, 'practice');
  g = again(g.state());
  assert.equal(g.state().phase, 'practice');
  assert.ok(run(HOST, 'select', { practice: true }));
  run(HOST, 'open');
  t.mock.timers.tick(3000);
  assert.ok(g.act(P(b), { type: 'buzz' }));
  run(HOST, 'judge', { ok: false });
  // Omstart under nedräkningen efter ett fel svar: frågan ligger kvar, poängen också.
  g = again(g.state());
  const S = g.state();
  assert.equal(S.phase, 'clue');
  assert.equal(S.practice, true);
  assert.deepEqual(S.clue.locked, [b]);
  assert.equal(S.players[1].score, -100);
  assert.equal(g.view(HOST).clue.q, PRACTICE.q);
  assert.ok(run(HOST, 'open'));
  t.mock.timers.tick(3000);
  assert.ok(g.act(P(a), { type: 'buzz' }));
  assert.ok(run(HOST, 'judge', { ok: true }));
  // Omstart när svaret visas, sedan till riktiga spelet.
  g = again(g.state());
  assert.equal(g.state().phase, 'reveal');
  assert.ok(run(TV, 'next'));
  assert.equal(g.state().phase, 'board');
  assert.ok(g.state().players.every((p) => p.score === 0));
  assert.deepEqual([g.state().used, g.state().won, g.state().doubles], [[], {}, ['0,2', '0,3']]);
  // Övningen utan fråga sparad går tillbaka till övningstavlan.
  g = again({ ...S, phase: 'buzzed', clue: null });
  assert.equal(g.state().phase, 'practice');
});

test('ogiltiga åtgärder under genomgång och övning avvisas', (t) => {
  const s = startIntro(t);
  const [a] = s.ids;
  assert.equal(s.run(HOST, 'start', { intro: true }), false, 'redan startat');
  assert.equal(s.run(HOST, 'select', { practice: true }), false, 'inte övning än');
  assert.equal(s.run(HOST, 'skippractice'), false, 'inte övning än');
  assert.equal(s.run(HOST, 'open'), false);
  assert.equal(s.run(HOST, 'reveal'), false);
  assert.equal(s.run(HOST, 'judge', { ok: true }), false);
  assert.equal(s.run(TV, 'newhost'), false, 'ingen QR att visa under genomgången');
  assert.equal(s.g.act(P(a), { type: 'next', seq: s.S.seq }), false, 'spelare bläddrar inte');
  assert.equal(s.g.act(HOST, { type: 'next', seq: s.S.seq - 1 }), false, 'gammalt seq');
  for (let i = 0; i < 4; i++) s.run(HOST, 'next');
  assert.equal(s.S.phase, 'practice');
  assert.equal(s.run(HOST, 'next'), false, 'Nästa först efter svaret');
  assert.equal(s.run(HOST, 'skipintro'), false, 'genomgången är slut');
  assert.equal(s.run(HOST, 'select', { practice: 'ja' }), false);
  assert.equal(s.run(HOST, 'select', { c: 0, r: 0, practice: false }), false);
  assert.equal(s.g.act(P(a), { type: 'select', practice: true, seq: s.S.seq }), false, 'spelare väljer inte');
  assert.equal(s.g.act(P(a), { type: 'skippractice', seq: s.S.seq }), false);
  assert.ok(s.run(HOST, 'select', { practice: true }));
  assert.equal(s.run(HOST, 'select', { practice: true }), false, 'redan vald');
  assert.equal(s.run(HOST, 'adjust', { id: a, delta: 100 }), false);
  assert.equal(s.run(TV, 'newhost'), false);
  // start med fel typ på flaggan avvisas.
  const s2 = setup();
  s2.S.host = 'hostsid';
  assert.equal(s2.run(HOST, 'start', { intro: 'ja' }), false);
  assert.equal(s2.run(HOST, 'start', { intro: 1 }), false);
  assert.equal(s2.S.phase, 'lobby');
});

test('Börja om helt och nytt spel rensar genomgång och övning', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = startIntro(t);
  s.run(HOST, 'next');
  assert.ok(s.run(HOST, 'wipe'));
  assert.deepEqual([s.S.phase, s.S.intro, s.S.practice, s.S.fresh], ['lobby', null, false, false]);
  const s2 = startIntro(t);
  for (let i = 0; i < 4; i++) s2.run(HOST, 'next');
  s2.run(HOST, 'select', { practice: true });
  s2.run(HOST, 'open');
  assert.ok(s2.run(HOST, 'wipe'));
  assert.deepEqual([s2.S.phase, s2.S.clue, s2.S.intro, s2.S.practice], ['lobby', null, null, false]);
  t.mock.timers.tick(10000);
  assert.equal(s2.S.phase, 'lobby', 'ingen gammal timer slår till');
  // newgame efter slutet, med spelet startat utan att "på riktigt"-raden försvunnit.
  const s3 = startIntro(t);
  s3.run(HOST, 'skipintro');
  s3.run(HOST, 'finish');
  s3.run(HOST, 'fq', { force: true }); s3.run(HOST, 'fstop'); s3.run(HOST, 'freveal');
  for (let i = 0; i < 5; i++) s3.run(TV, 'fnext');
  assert.equal(s3.S.phase, 'end');
  s3.S.intro = { step: 1 }; s3.S.practice = true; s3.S.fresh = true; // som om något hängt kvar
  assert.ok(s3.run(TV, 'newgame'));
  assert.deepEqual([s3.S.phase, s3.S.intro, s3.S.practice, s3.S.fresh], ['lobby', null, false, false]);
});

// Engelska

// Går igenom en vy och kollar att varje x_en har sitt svenska x bredvid sig.
function enPairs(v, at = 'vy', out = []) {
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (k.endsWith('_en')) { assert.ok(Object.hasOwn(v, k.slice(0, -3)), `${at}.${k} saknar ${k.slice(0, -3)}`); out.push(k); }
      enPairs(x, `${at}.${k}`, out);
    }
  }
  return out;
}

test('checkBoards godkänner engelska fält och hittar fel i dem', () => {
  const copy = () => JSON.parse(JSON.stringify(BOARDS));
  const ok = copy();
  ok[1].final.accept_en = 'One answer';
  ok[1].practice = { cat: 'Prov', q: 'Fråga', a: 'Svar', cat_en: 'Test', q_en: 'Question', a_en: 'Answer', accept_en: ['A', 'B'], fact_en: 'Fact' };
  assert.equal(checkBoards(ok), null, 'accept_en får vara en text eller en lista');
  const bad = [
    [(B) => { B[0].name_en = 5; }, /Omgång 1: name_en/],
    [(B) => { B[0].name_en = ' '; }, /Omgång 1: name_en/],
    [(B) => { B[0].categories[1].name_en = ['Music']; }, /Omgång 1, Musik: name_en/],
    [(B) => { B[0].categories[0].clues[2].q_en = ''; }, /Geografi, fråga 3: q_en/],
    [(B) => { B[0].categories[0].clues[0].a_en = null; }, /Geografi, fråga 1: a_en/],
    [(B) => { B[0].categories[0].clues[0].accept_en = ['ok', 5]; }, /fråga 1: accept_en ska vara text eller en lista/],
    [(B) => { B[0].categories[0].clues[0].fact_en = {}; }, /fråga 1: fact_en/],
    [(B) => { B[0].final.cat_en = 7; }, /slutfrågan: cat_en/],
    [(B) => { B[1].final.q_en = false; }, /Omgång 2, slutfrågan: q_en/],
    [(B) => { B[1].practice = { cat: 'P', q: 'F', a: 'S', cat_en: '' }; }, /övningsfrågan: cat_en/],
    [(B) => { B[1].practice = { cat: 'P', q: 'F', a: 'S', accept_en: [] }; }, null],
  ];
  for (const [change, want] of bad) {
    const B = copy();
    change(B);
    if (want) assert.match(checkBoards(B), want); else assert.equal(checkBoards(B), null);
  }
});

test('genomgången finns på båda språken, med samma tider', () => {
  const S = slides(5000, 30000);
  assert.equal(S.length, 4);
  for (const x of S) {
    assert.ok(x.title && x.title_en && x.title !== x.title_en);
    assert.equal(x.lines.length, x.lines_en.length);
    assert.ok(x.lines_en.every((l) => typeof l === 'string' && l && !/[åäö]/i.test(l)), 'ingen svenska i den engelska texten');
  }
  const en = JSON.stringify(S.map((x) => x.lines_en));
  assert.match(en, /counts down from 5\./);
  assert.ok(en.includes(`${OPEN_MS / 1000} seconds`));
  assert.match(en, /half a second/);
  assert.match(en, /30 seconds/);
  assert.match(en, /up to 500/);
  assert.match(JSON.stringify(S.map((x) => x.lines)), /30 sekunder/);
});

test('engelska följer med bara till den som får se den svenska texten', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = setup();
  s.S.host = 'hostsid';
  const [a, b] = s.ids;
  // Allt engelskt innehåll i fixturen. Spelare får aldrig se frågor, svar eller fakta.
  const EN = { q: 'G1 question 1', a: 'G1 answer 1', acc: 'G1 alt en', fact: 'G1 fact', fq: 'Final question one', fa: 'Final answer one', facc: 'Other answer', ffact: 'Fun fact' };
  const seen = (v) => Object.entries(EN).filter(([, x]) => json(v).includes(x)).map(([k]) => k).sort();
  const check = (label, want) => {
    for (const [who, expect] of Object.entries(want)) {
      const v = who === 'tv' ? s.g.view(TV) : who === 'host' ? s.g.view(HOST) : s.g.view(P(a));
      enPairs(v, `${label} ${who}`);
      assert.deepEqual(seen(v), expect.sort(), `${label} ${who}`);
    }
  };
  // Lobbyn: omgångarnas namn till TV och värd, inte till spelare.
  let v = s.g.view(TV);
  assert.deepEqual(v.boards.map((x) => x.name_en), ['Round 1', 'Omgång 2'], 'omgång 2 saknar engelska');
  assert.equal(s.g.view(P(a)).boards, undefined);
  assert.equal(s.g.view(P(a)).cats_en, undefined, 'spelare får inte kategorierna');
  assert.equal(s.g.view(P(a)).round_en, 'Round 1');
  check('lobby', { tv: [], host: [], p: [] });
  assert.ok(s.run(TV, 'start'));
  v = s.g.view(TV);
  assert.deepEqual([v.cats, v.cats_en], [['Geografi', 'Musik'], ['Geography', 'Musik']], 'Musik saknar engelska');
  assert.ok(s.run(HOST, 'select', { c: 0, r: 0 }));
  check('clue', { tv: ['q'], host: ['q', 'a', 'acc', 'fact'], p: [] });
  const hv = s.g.view(HOST).clue, pv = s.g.view(P(a)).clue;
  assert.deepEqual([hv.cat_en, hv.q_en, hv.a_en, hv.accept, hv.accept_en, hv.fact_en], ['Geography', 'G1 question 1', 'G1 answer 1', ['G1 alt'], ['G1 alt en'], 'G1 fact']);
  assert.deepEqual(Object.keys(pv).filter((k) => /^(q|a|accept|fact)(_en)?$/.test(k)), [], 'spelaren får varken fråga eller svar på något språk');
  assert.equal(pv.cat_en, 'Geography');
  assert.equal(s.g.view(TV).clue.a_en, undefined);
  s.run(HOST, 'open');
  t.mock.timers.tick(3000);
  s.g.act(P(b), { type: 'buzz' });
  check('buzzed', { tv: ['q'], host: ['q', 'a', 'acc', 'fact'], p: [] });
  s.run(HOST, 'judge', { ok: true });
  check('reveal', { tv: ['q', 'a', 'fact'], host: ['q', 'a', 'acc', 'fact'], p: [] });
  // En fråga utan engelska: de engelska fälten blir de svenska.
  s.run(HOST, 'next');
  s.run(HOST, 'select', { c: 1, r: 0 });
  s.run(HOST, 'reveal');
  const fb = s.g.view(HOST).clue;
  assert.deepEqual([fb.cat_en, fb.q_en, fb.a_en, fb.accept_en, fb.fact_en], ['Musik', 'M1 fråga 1', 'M1 svar 1', ['M1 alt'], 'M1 fakta']);
  assert.deepEqual([s.g.view(TV).clue.a_en, s.g.view(TV).clue.fact_en], ['M1 svar 1', 'M1 fakta']);
  s.run(HOST, 'next');
  s.run(HOST, 'select', { c: 1, r: 1 });
  assert.equal(s.g.view(HOST).clue.fact_en, undefined, 'ingen fakta på något språk');
  s.run(HOST, 'reveal'); s.run(HOST, 'next');
  // Slutfrågan
  s.run(HOST, 'finish');
  check('bet', { tv: [], host: ['fq', 'fa', 'facc', 'ffact'], p: [] });
  assert.equal(s.g.view(P(a)).fin.cat_en, 'Christmas');
  assert.equal(s.g.view(TV).fin.cat_en, 'Christmas');
  assert.equal(s.g.view(P(a)).fin.q_en, undefined);
  s.g.act(P(a), { type: 'bet', amount: 0 });
  s.run(HOST, 'fq', { force: true });
  check('answer', { tv: ['fq'], host: ['fq', 'fa', 'facc', 'ffact'], p: ['fq'] });
  assert.equal(s.g.view(P(a)).fin.q_en, 'Final question one');
  s.run(HOST, 'fstop');
  check('judge', { tv: ['fq'], host: ['fq', 'fa', 'facc', 'ffact'], p: ['fq'] });
  s.run(HOST, 'freveal');
  for (let i = 0; i < 3; i++) s.run(TV, 'fnext');
  check('reveal steg', { tv: ['fq'], host: ['fq', 'fa', 'facc', 'ffact'], p: ['fq'] });
  s.run(TV, 'fnext');
  check('rätt svar', { tv: ['fq', 'fa', 'ffact'], host: ['fq', 'fa', 'facc', 'ffact'], p: ['fq'] });
  assert.equal(s.g.view(P(a)).fin.a_en, undefined, 'spelare får aldrig facit');
});

test('engelska som saknas blir svenska, även i slutfrågan och övningen', (t) => {
  const s = setup();
  s.S.host = 'hostsid';
  s.run(TV, 'pick', { b: 1 });
  assert.ok(s.run(TV, 'start', { intro: true }));
  const iv = s.g.view(HOST).intro;
  assert.equal(iv.title_en, 'How it works');
  assert.equal(iv.lines_en.length, iv.lines.length);
  assert.equal(s.g.view(TV).round_en, 'Omgång 2');
  assert.deepEqual(s.g.view(TV).cats_en, ['Historia', 'Film']);
  for (let i = 0; i < 4; i++) s.run(HOST, 'next');
  s.run(HOST, 'select', { practice: true });
  // Den inbyggda övningsfrågan har engelska.
  const pq = s.g.view(HOST).clue;
  assert.deepEqual([pq.cat_en, pq.q_en, pq.a_en], [PRACTICE.cat_en, PRACTICE.q_en, 'Mellandagskampen']);
  assert.equal(PRACTICE.q_en, 'What is the name of the game you are playing right now?');
  assert.equal(s.g.view(P(s.ids[0])).clue.cat_en, 'Practice');
  s.run(HOST, 'skippractice');
  s.run(HOST, 'finish');
  const f = s.g.view(HOST).fin;
  assert.deepEqual([f.cat_en, f.q_en, f.a_en, f.accept_en, f.fact_en], ['Mat', 'Slutfråga två', 'Slutsvar två', ['Svar två'], undefined]);
  // En egen övningsfråga utan engelska.
  const own = JSON.parse(JSON.stringify(BOARDS));
  own[0].practice = { cat: 'Prov', q: 'Egen fråga', a: 'Eget svar' };
  const s2 = setup({ boards: own });
  s2.S.host = 'hostsid';
  s2.run(TV, 'start', { intro: true });
  for (let i = 0; i < 4; i++) s2.run(HOST, 'next');
  assert.ok(s2.run(HOST, 'select', { practice: true }));
  const oq = s2.g.view(HOST).clue;
  assert.deepEqual([oq.cat_en, oq.q_en, oq.a_en, oq.accept_en], ['Prov', 'Egen fråga', 'Eget svar', []]);
});

test('felen vid anslutning finns på båda språken', () => {
  const s = setup({ players: [] });
  for (const r of [s.g.join('   '), s.g.join('x'.repeat(15))]) assert.deepEqual(r, { error: 'Skriv ett namn på 1 till 14 tecken.', error_en: 'Enter a name of 1 to 14 characters.' });
  s.g.join('Anna');
  assert.equal(s.g.join('anna').error_en, 'That name is taken. Pick another one.');
  for (let i = 0; i < 7; i++) s.g.join(`P${i}`);
  assert.deepEqual(s.g.join('Nio'), { error: 'Spelet är fullt.', error_en: 'The game is full.' });
});
