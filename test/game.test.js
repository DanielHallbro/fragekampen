'use strict';
// Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGame, checkBoards, ranking, OPEN_MS, FINAL_MS, ANSWER_MS, EARLY_LOCK_MS, COLLECT_MS, CLAIM_SLACK_MS, RERACE_MS, PRACTICE, TIEBREAK, slides, hundredths } = require('../game.js');
const BOARDS = require('./fixture-questions.js');

const TV = { tv: true }, HOST = { host: true };
const P = (id) => ({ pid: id });

// A game with controlled randomness and controlled connections.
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
// Skips ahead to the final question with given scores.
function toFinal(s, scores) {
  s.ids.forEach((id, i) => { s.S.players.find((p) => p.id === id).score = scores[i]; });
  assert.ok(s.run(TV, 'finish'));
  assert.equal(s.S.phase, 'final-bet');
}
const json = (v) => JSON.stringify(v);
// Buzzes and waits out the collection of reaction times. Requires mocked timers.
function press(t, g, id, extra) {
  const ok = g.act(P(id), { type: 'buzz', ...extra });
  t.mock.timers.tick(COLLECT_MS);
  return ok;
}

test('checkBoards accepts the fixture and finds errors', () => {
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

test('normal clue: select, open, buzz, right', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  const [a, b] = s.ids;
  assert.equal(s.S.phase, 'board');
  assert.ok(s.run(HOST, 'select', { c: 0, r: 0 }));
  assert.equal(s.S.phase, 'clue');
  // The player gets neither question nor answer, the host gets both plus accept.
  const pv = s.g.view(P(a)), hv = s.g.view(HOST), tv = s.g.view(TV);
  assert.equal(pv.clue.q, undefined); assert.equal(pv.clue.a, undefined);
  assert.equal(hv.clue.q, 'G1 fråga 1'); assert.equal(hv.clue.a, 'G1 svar 1'); assert.deepEqual(hv.clue.accept, ['G1 alt']);
  assert.equal(tv.clue.q, 'G1 fråga 1'); assert.equal(tv.clue.a, undefined); assert.equal(tv.clue.fact, undefined);
  assert.ok(s.run(HOST, 'open'));
  assert.equal(s.S.phase, 'countdown');
  assert.equal(s.g.view(P(a)).timer.total, 3000);
  t.mock.timers.tick(3000);
  assert.equal(s.S.phase, 'open');
  assert.ok(press(t, s.g, b));
  assert.equal(s.S.phase, 'buzzed');
  // A later press is saved only to be shown. Bert still answers.
  assert.ok(s.g.act(P(a), { type: 'buzz' }));
  assert.equal(s.S.clue.buzz, b, 'bara en kan buzza');
  assert.equal(s.g.act(P(a), { type: 'buzz' }), false, 'ett senare tryck per spelare');
  assert.ok(s.run(HOST, 'judge', { ok: true }));
  assert.equal(s.S.phase, 'reveal');
  assert.equal(s.S.players[1].score, 100);
  assert.equal(s.S.turn, b);
  const tr = s.g.view(TV);
  assert.equal(tr.clue.a, 'G1 svar 1'); assert.equal(tr.clue.fact, 'G1 fakta'); assert.equal(tr.clue.accept, undefined);
  assert.ok(s.run(TV, 'next'));
  assert.equal(s.S.phase, 'board');
});

test('a wrong answer locks the player and the others get the chance', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  const [a, b, c] = s.ids;
  s.run(HOST, 'select', { c: 0, r: 1 });
  s.run(HOST, 'open');
  // An early press gives a lock until the button has been lit for EARLY_LOCK_MS.
  t.mock.timers.tick(2900);
  assert.ok(s.g.act(P(a), { type: 'buzz' }), 'för tidigt registreras');
  assert.equal(s.g.act(P(a), { type: 'buzz' }), false, 'bara en gång');
  t.mock.timers.tick(100);
  assert.equal(s.S.phase, 'open');
  assert.equal(s.g.act(P(a), { type: 'buzz' }), false, 'spärrad');
  assert.ok(press(t, s.g, b));
  assert.ok(s.run(HOST, 'judge', { ok: false }));
  assert.equal(s.S.players[1].score, -200);
  assert.equal(s.S.phase, 'countdown');
  assert.deepEqual(s.S.clue.locked, [b]);
  t.mock.timers.tick(3000);
  assert.equal(s.g.act(P(b), { type: 'buzz' }), false, 'utslagen');
  assert.ok(press(t, s.g, a), 'spärren gällde bara förra öppningen');
  s.run(HOST, 'judge', { ok: false });
  t.mock.timers.tick(3000);
  assert.ok(press(t, s.g, c));
  s.run(HOST, 'judge', { ok: false });
  assert.equal(s.S.phase, 'reveal');
  assert.equal(s.S.clue.result, 'nobody');
});

test('time runs out, and the TV can judge when the host is gone', (t) => {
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
  press(t, s.g, s.ids[2]);
  assert.ok(s.run(TV, 'judge', { ok: true }));
  assert.equal(s.S.players[2].score, 200);
});

test('double points and double presses', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  // randInt always gives 0, so the first two cells in the pool become doubles: 0,2 and 0,3.
  assert.deepEqual(s.S.doubles, ['0,2', '0,3']);
  const seq = s.S.seq;
  assert.ok(s.g.act(HOST, { type: 'select', c: 0, r: 2, seq }));
  assert.equal(s.g.act(TV, { type: 'select', c: 0, r: 4, seq }), false, 'gammalt seq avvisas');
  assert.equal(s.g.view(TV).clue.value, 600);
  assert.ok(s.g.view(TV).clue.double);
  s.run(HOST, 'open');
  t.mock.timers.tick(3000);
  press(t, s.g, s.ids[0]);
  s.run(HOST, 'judge', { ok: true });
  assert.equal(s.S.players[0].score, 600);
  s.run(HOST, 'next');
  assert.equal(s.run(HOST, 'select', { c: 0, r: 2 }), false, 'redan använd');
  assert.equal(s.run(HOST, 'select', { c: 2, r: 0 }), false, 'finns inte');
  assert.equal(s.run(HOST, 'select', { c: '0', r: 1 }), false, 'fel typ');
});

test('pick a round in the lobby, "played", and a new game goes to round 2', (t) => {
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
  // Play all ten cells without answers, then the final question without bets.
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
  // Everyone has 0 points: tiebreaker, which the host ends with a shared win.
  assert.equal(s.S.phase, 'tiebreak');
  assert.ok(s.run(HOST, 'tieshare'));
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

test('the final all the way: bets, answers, judging, reveal, scores', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t, { players: ['Anna', 'Bert', 'Cilla', 'Dan'] });
  const [a, b, c, d] = s.ids;
  toFinal(s, [1200, -300, 400, 800]);
  // Bets: max is the score if it is over 500, otherwise 500. At least 0.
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
  // Dan hasn't bet yet: a normal continue doesn't work, a forced one does.
  assert.equal(s.g.view(TV).fin.ready, false);
  assert.deepEqual(s.g.view(TV).fin.betIds, [a, b, c]);
  assert.equal(s.run(HOST, 'fq'), false);
  s.offline.add(d);
  assert.equal(s.g.view(HOST).fin.ready, true, 'frånkopplade räknas inte');
  s.offline.delete(d);
  assert.ok(s.run(HOST, 'fq', { force: true }));
  assert.equal(s.S.phase, 'final-answer');
  assert.equal(bet(a, 100), false, 'för sent att satsa');
  // Answers: cleaned, at most 60 characters, can be resent.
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
  // Time runs out: Cilla didn't answer and counts as wrong.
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
  // Lowest first: Bert -300, Cilla 400, Dan 800, Anna 1200.
  assert.deepEqual(s.S.fin.order, [b, c, d, a]);
  assert.deepEqual(s.g.view(TV).fin.shown, []);
  const seq = s.S.seq;
  assert.ok(s.run(TV, 'fnext'));
  assert.equal(s.g.act(HOST, { type: 'fnext', seq }), false, 'dubbeltryck');
  let shown = s.g.view(TV).fin.shown;
  // Bert (-300) and Cilla (400) can't reach Anna (1200) even with the max bet: Bert gets paid double.
  assert.deepEqual(s.g.view(TV).fin.behind, [b, c]);
  assert.deepEqual(shown[0], { id: b, answer: 'Annat svar', ok: true, bet: 500, noBet: false, double: true, gain: 1000, before: -300, after: 700 });
  assert.equal(s.S.players[1].score, 700);
  assert.equal(s.S.players[0].score, 1200, 'Anna inte avslöjad än');
  s.run(TV, 'fnext'); s.run(TV, 'fnext'); s.run(TV, 'fnext');
  shown = s.g.view(TV).fin.shown;
  assert.deepEqual(shown.map((x) => [x.ok, x.bet, x.after]), [[true, 500, 700], [false, 0, 400], [false, 0, 800], [true, 1200, 2400]]);
  assert.equal(shown[2].noBet, true);
  assert.equal(s.g.view(TV).fin.a, undefined, 'svaret visas efter alla spelare');
  assert.ok(s.run(TV, 'fnext'));
  assert.equal(s.g.view(TV).fin.a, 'Slutsvar ett');
  assert.equal(s.g.view(TV).fin.fact, 'Rolig fakta');
  assert.ok(s.run(TV, 'fnext'));
  assert.equal(s.S.phase, 'end');
  assert.deepEqual(s.S.players.map((p) => p.score), [2400, 700, 400, 800]);
  assert.deepEqual(s.g.view(P(c)).ranks.map((r) => [r.id, r.place]), [[a, 1], [d, 2], [b, 3], [c, 4]]);
});

test('the final: no leaks to players or the TV', (t) => {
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
  // final-bet: the question only for the host. The bets only for whoever placed them.
  check('bet', { tv: [], host: ['Slutfråga ett', 'Slutsvar ett', 'Rolig fakta', 'Annat svar'], a: ['432'], b: ['321'], c: [] });
  assert.equal(s.g.view(TV).fin.cat, 'Jul');
  assert.equal(s.g.view(P(c)).fin.cat, 'Jul');
  s.run(HOST, 'fq', { force: true });
  s.g.act(P(a), { type: 'answer', text: 'Hemligt svar' });
  s.g.act(P(b), { type: 'answer', text: 'Bert svarar' });
  // final-answer: the question for everyone. The answers only for whoever wrote them.
  check('answer', { tv: ['Slutfråga ett'], host: ['Slutfråga ett', 'Slutsvar ett', 'Rolig fakta', 'Annat svar'],
    a: ['Slutfråga ett', '432', 'Hemligt svar'], b: ['Slutfråga ett', '321', 'Bert svarar'], c: ['Slutfråga ett'] });
  assert.ok(s.g.view(P(a)).timer.left > 0);
  s.run(HOST, 'fstop');
  // final-judge: the host sees the answers, not the bets.
  check('judge', { tv: ['Slutfråga ett'], host: ['Slutfråga ett', 'Slutsvar ett', 'Rolig fakta', 'Annat svar', 'Hemligt svar', 'Bert svarar'],
    a: ['Slutfråga ett', '432', 'Hemligt svar'], b: ['Slutfråga ett', '321', 'Bert svarar'], c: ['Slutfråga ett'] });
  assert.equal(s.g.view(TV).fin.answers, undefined);
  s.g.act(HOST, { type: 'fjudge', id: a, ok: true, seq: s.S.seq });
  s.g.act(HOST, { type: 'fjudge', id: b, ok: false, seq: s.S.seq });
  s.run(HOST, 'freveal');
  // final-reveal: the order is Cilla (0), Bert (300), Anna (600). Nothing is shown before Next.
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
  s.run(TV, 'fnext'); // correct answer
  check('reveal svar', { tv: ['Slutfråga ett', '321', 'Bert svarar', '432', 'Hemligt svar', 'Slutsvar ett', 'Rolig fakta'] });
  assert.equal(json(s.g.view(P(c))).includes('Slutsvar ett'), false, 'spelare får aldrig facit');
});

test('a restart in the middle of the final keeps bets and answers', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  const [a, b] = s.ids;
  toFinal(s, [700, 200, 100]);
  s.g.act(P(a), { type: 'bet', amount: 700 });
  // Save and restart during the bets.
  let saved = JSON.parse(json(s.S));
  let g2 = createGame({ boards: BOARDS, saved, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  assert.equal(g2.state().phase, 'final-bet');
  assert.equal(g2.view(P(a)).fin.myBet, 700, 'mobilen ser sin insats igen');
  assert.equal(g2.view(P(b)).fin.myBet, null);
  assert.ok(g2.act(P(b), { type: 'bet', amount: 50 }));
  assert.ok(g2.act(TV, { type: 'fq', force: true, seq: g2.state().seq }));
  assert.ok(g2.act(P(b), { type: 'answer', text: 'Mitt svar' }));
  // Restart during the answers: the timer restarts with a full minute.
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
  // Restart during the reveal: scores already shown aren't counted twice.
  saved = JSON.parse(json(g2.state()));
  const g3 = createGame({ boards: BOARDS, saved, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  assert.equal(g3.view(TV).fin.shown.length, 2);
  assert.deepEqual(g3.state().players.map((p) => p.score), [700, 250, 100]);
  g3.act(TV, { type: 'fnext', seq: g3.state().seq });
  assert.deepEqual(g3.state().players.map((p) => p.score), [0, 250, 100], 'Anna satsade allt och svarade inte');
});

test('changed questions: the players stay, the game restarts in the lobby', (t) => {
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

test('equal scores give a shared place', () => {
  assert.deepEqual(ranking([{ id: 'a', score: 300 }, { id: 'b', score: 500 }, { id: 'c', score: 500 }, { id: 'd', score: 100 }]).map((r) => [r.id, r.place]),
    [['b', 1], ['c', 1], ['a', 3], ['d', 4]]);
});

test('invalid actions are refused', (t) => {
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

test('Start over resets everything but keeps the host', () => {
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

test('answered squares remember who took the points', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start();
  s.run(HOST, 'select', { c: 0, r: 1 });
  s.run(HOST, 'open');
  t.mock.timers.tick(3000);
  assert.ok(press(t, s.g, s.ids[1]));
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

// Walkthrough and practice question
function startIntro(t) {
  const s = setup();
  s.S.host = 'hostsid';
  assert.ok(s.run(HOST, 'start', { intro: true }));
  return s;
}
// The real board should look as after a normal start.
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

test('rules, practice question and then the real game', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = startIntro(t);
  const [a, b] = s.ids;
  assert.equal(s.S.phase, 'intro');
  assert.deepEqual(s.S.played, ['Omgång 1']);
  assert.equal(s.S.turn, null, 'ingen väljer under genomgången');
  // The times in the text come from the settings.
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
  assert.match(all, /lyst i 1 sekund/);
  assert.ok(all.includes(`snabbast säger sitt svar högt och har ${ANSWER_MS / 1000} sekunder`));
  assert.match(all, /dubbla poäng/);
  assert.ok(all.includes(`${FINAL_MS / 1000} sekunder`));
  // The practice board: no real cells can be picked.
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
  // The whole flow: early press, wrong answer, new chance, correct answer.
  assert.ok(s.run(HOST, 'open'));
  t.mock.timers.tick(2900);
  assert.ok(s.g.act(P(a), { type: 'buzz' }));
  t.mock.timers.tick(100);
  assert.equal(s.S.phase, 'open');
  assert.equal(s.g.act(P(a), { type: 'buzz' }), false, 'spärrad');
  assert.ok(press(t, s.g, b));
  assert.ok(s.run(HOST, 'judge', { ok: false }));
  assert.equal(s.S.players[1].score, -100, 'poängen syns under övningen');
  assert.equal(s.S.phase, 'countdown');
  t.mock.timers.tick(3000);
  assert.equal(s.g.act(P(b), { type: 'buzz' }), false, 'utslagen');
  assert.ok(press(t, s.g, a));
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

test('own practice question in questions.js', () => {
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
  // Errors in the practice question are found.
  const bad = (practice) => { const x = JSON.parse(JSON.stringify(BOARDS)); x[1].practice = practice; return checkBoards(x); };
  assert.match(bad(null), /Omgång 2: practice ska ha cat, q och a/);
  assert.match(bad({ cat: 'X', q: 'Fråga' }), /practice/);
  assert.match(bad({ cat: 'X', q: 'F', a: 'S', accept: [1] }), /övningsfrågan: accept/);
  assert.match(bad({ cat: 'X', q: 'F', a: 'S', fact: '' }), /övningsfrågan: fact/);
});

test('skipping the rules goes straight to the real game', () => {
  const s = startIntro();
  s.run(HOST, 'next');
  assert.equal(s.g.act(P(s.ids[0]), { type: 'skipintro', seq: s.S.seq }), false, 'spelare får inte hoppa över');
  const seq = s.S.seq;
  assert.ok(s.run(TV, 'skipintro'));
  assert.equal(s.g.act(HOST, { type: 'skipintro', seq }), false, 'dubbeltryck');
  assertFreshBoard(s);
});

test('skip the practice, even in the middle of the question', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let s = startIntro(t);
  for (let i = 0; i < 4; i++) s.run(HOST, 'next');
  assert.ok(s.run(HOST, 'skippractice'));
  assertFreshBoard(s);
  // In the middle of the practice question, after a wrong answer.
  s = startIntro(t);
  for (let i = 0; i < 4; i++) s.run(HOST, 'next');
  s.run(HOST, 'select', { practice: true });
  s.run(HOST, 'open');
  t.mock.timers.tick(3000);
  press(t, s.g, s.ids[0]);
  s.run(HOST, 'judge', { ok: false });
  assert.equal(s.S.phase, 'countdown');
  assert.ok(s.run(TV, 'skippractice'));
  assertFreshBoard(s);
  // The countdown timer is stopped.
  t.mock.timers.tick(10000);
  assert.equal(s.S.phase, 'board');
});

test('a start without the rules works as before', () => {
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

test('the practice answer does not leak to the players', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = startIntro(t);
  const [a, b] = s.ids;
  for (let i = 0; i < 4; i++) s.run(HOST, 'next');
  s.run(HOST, 'select', { practice: true });
  const leaks = (v) => [PRACTICE.q, PRACTICE.a, PRACTICE.fact].filter((x) => json(v).includes(x));
  for (const step of ['clue', 'countdown', 'open', 'buzzed', 'reveal']) {
    if (step === 'countdown') s.run(HOST, 'open');
    if (step === 'open') t.mock.timers.tick(3000);
    if (step === 'buzzed') press(t, s.g, b);
    if (step === 'reveal') s.run(HOST, 'judge', { ok: true });
    assert.equal(s.S.phase, step);
    assert.deepEqual(leaks(s.g.view(P(a))), [], `spelare i ${step}`);
    assert.deepEqual(leaks(s.g.view(TV)), step === 'reveal' ? [PRACTICE.q, PRACTICE.a, PRACTICE.fact] : [PRACTICE.q], `TV i ${step}`);
    assert.equal(s.g.view(P(a)).clue.practice, true);
  }
});

test('a restart in the middle of the rules and of the practice', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = startIntro(t);
  const [a, b] = s.ids;
  s.run(HOST, 'next'); s.run(HOST, 'next');
  const again = (S) => createGame({ boards: BOARDS, saved: JSON.parse(json(S)), randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  let g = again(s.S);
  assert.equal(g.state().phase, 'intro');
  assert.equal(g.view(TV).intro.step, 2);
  // A broken saved step starts over from the first slide.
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
  assert.ok(press(t, g, b));
  run(HOST, 'judge', { ok: false });
  // Restart during the countdown after a wrong answer: the question stays, the scores too.
  g = again(g.state());
  const S = g.state();
  assert.equal(S.phase, 'clue');
  assert.equal(S.practice, true);
  assert.deepEqual(S.clue.locked, [b]);
  assert.equal(S.players[1].score, -100);
  assert.equal(g.view(HOST).clue.q, PRACTICE.q);
  assert.ok(run(HOST, 'open'));
  t.mock.timers.tick(3000);
  assert.ok(press(t, g, a));
  assert.ok(run(HOST, 'judge', { ok: true }));
  // Restart when the answer is shown, then on to the real game.
  g = again(g.state());
  assert.equal(g.state().phase, 'reveal');
  assert.ok(run(TV, 'next'));
  assert.equal(g.state().phase, 'board');
  assert.ok(g.state().players.every((p) => p.score === 0));
  assert.deepEqual([g.state().used, g.state().won, g.state().doubles], [[], {}, ['0,2', '0,3']]);
  // The practice without a saved question goes back to the practice board.
  g = again({ ...S, phase: 'buzzed', clue: null });
  assert.equal(g.state().phase, 'practice');
});

test('invalid actions during the rules and the practice are refused', (t) => {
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
  // start with the wrong type for the flag is rejected.
  const s2 = setup();
  s2.S.host = 'hostsid';
  assert.equal(s2.run(HOST, 'start', { intro: 'ja' }), false);
  assert.equal(s2.run(HOST, 'start', { intro: 1 }), false);
  assert.equal(s2.S.phase, 'lobby');
});

test('Start over and a new game clear the rules and the practice', (t) => {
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
  // newgame after the end, with the game started without the "på riktigt" line having disappeared.
  const s3 = startIntro(t);
  s3.run(HOST, 'skipintro');
  s3.run(HOST, 'finish');
  s3.run(HOST, 'fq', { force: true }); s3.run(HOST, 'fstop'); s3.run(HOST, 'freveal');
  for (let i = 0; i < 5; i++) s3.run(TV, 'fnext');
  s3.run(HOST, 'tieshare');
  assert.equal(s3.S.phase, 'end');
  s3.S.intro = { step: 1 }; s3.S.practice = true; s3.S.fresh = true; // as if something had been left behind
  assert.ok(s3.run(TV, 'newgame'));
  assert.deepEqual([s3.S.phase, s3.S.intro, s3.S.practice, s3.S.fresh], ['lobby', null, false, false]);
});

// English

// Walks through a view and checks that every x_en has its Swedish x next to it.
function enPairs(v, at = 'vy', out = []) {
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (k.endsWith('_en')) { assert.ok(Object.hasOwn(v, k.slice(0, -3)), `${at}.${k} saknar ${k.slice(0, -3)}`); out.push(k); }
      enPairs(x, `${at}.${k}`, out);
    }
  }
  return out;
}

test('checkBoards accepts English fields and finds errors in them', () => {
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

test('the rules exist in both languages, with the same times', () => {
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
  assert.match(en, /lit for 1 second\./);
  assert.match(en, /has 15 seconds\./);
  assert.match(en, /30 seconds/);
  assert.match(en, /up to 500/);
  assert.match(JSON.stringify(S.map((x) => x.lines)), /30 sekunder/);
});

test('English only goes to whoever may see the Swedish text', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = setup();
  s.S.host = 'hostsid';
  const [a, b] = s.ids;
  // All English content in the fixture. Players must never see questions, answers or facts.
  const EN = { q: 'G1 question 1', a: 'G1 answer 1', acc: 'G1 alt en', fact: 'G1 fact', fq: 'Final question one', fa: 'Final answer one', facc: 'Other answer', ffact: 'Fun fact' };
  const seen = (v) => Object.entries(EN).filter(([, x]) => json(v).includes(x)).map(([k]) => k).sort();
  const check = (label, want) => {
    for (const [who, expect] of Object.entries(want)) {
      const v = who === 'tv' ? s.g.view(TV) : who === 'host' ? s.g.view(HOST) : s.g.view(P(a));
      enPairs(v, `${label} ${who}`);
      assert.deepEqual(seen(v), expect.sort(), `${label} ${who}`);
    }
  };
  // The lobby: the rounds' names to the TV and the host, not to players.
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
  press(t, s.g, b);
  check('buzzed', { tv: ['q'], host: ['q', 'a', 'acc', 'fact'], p: [] });
  s.run(HOST, 'judge', { ok: true });
  check('reveal', { tv: ['q', 'a', 'fact'], host: ['q', 'a', 'acc', 'fact'], p: [] });
  // A question without English: the English fields become the Swedish ones.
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
  // The final question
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

test('missing English falls back to Swedish, also in the final and the practice', (t) => {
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
  // The built-in practice question has English.
  const pq = s.g.view(HOST).clue;
  assert.deepEqual([pq.cat_en, pq.q_en, pq.a_en], [PRACTICE.cat_en, PRACTICE.q_en, 'Frågekampen']);
  assert.equal(PRACTICE.q_en, 'What is the name of the game you are playing right now?');
  assert.equal(s.g.view(P(s.ids[0])).clue.cat_en, 'Practice');
  s.run(HOST, 'skippractice');
  s.run(HOST, 'finish');
  const f = s.g.view(HOST).fin;
  assert.deepEqual([f.cat_en, f.q_en, f.a_en, f.accept_en, f.fact_en], ['Mat', 'Slutfråga två', 'Slutsvar två', ['Svar två'], undefined]);
  // A custom practice question without English.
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

test('the join errors exist in both languages', () => {
  const s = setup({ players: [] });
  for (const r of [s.g.join('   '), s.g.join('x'.repeat(15))]) assert.deepEqual(r, { error: 'Skriv ett namn på 1 till 14 tecken.', error_en: 'Enter a name of 1 to 14 characters.' });
  s.g.join('Anna');
  assert.equal(s.g.join('anna').error_en, 'That name is taken. Pick another one.');
  for (let i = 0; i < 7; i++) s.g.join(`P${i}`);
  assert.deepEqual(s.g.join('Nio'), { error: 'Spelet är fullt.', error_en: 'The game is full.' });
});

// Synced buzzes: reaction time, early presses and answer time

// A game with its own clock. Only setTimeout is mocked, so the clock can run without timers firing.
function clocked(t, opts = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let clock = 1_000_000;
  let n = 0;
  const g = createGame({ boards: opts.boards || BOARDS, countdownMs: 3000, randInt: () => 0, newId: () => `p${++n}`,
    isOnline: () => true, onChange: () => {}, now: () => clock });
  const S = g.state();
  const ids = (opts.players || ['Anna', 'Bert', 'Cilla']).map((x) => g.join(x).id);
  S.host = 'hostsid';
  const run = (who, type, extra) => g.act(who, { type, seq: S.seq, ...extra });
  // wait: the clock and timers run, skip: only the clock runs (the timer hasn't had time to fire).
  const wait = (ms) => { clock += ms; t.mock.timers.tick(ms); };
  const skip = (ms) => { clock += ms; };
  const at = () => clock;
  const buzz = (id, extra) => g.act(P(id), { type: 'buzz', openAt: S.clue.openAt, ...extra });
  run(TV, 'start');
  return { g, S, ids, run, wait, skip, at, buzz };
}
// Picks a cell and waits until the buttons have opened.
function opened(c, cell = { c: 0, r: 0 }) {
  assert.ok(c.run(HOST, 'select', cell));
  assert.ok(c.run(HOST, 'open'));
  assert.equal(c.S.clue.openAt, c.at() + 3000);
  c.wait(3000);
  assert.equal(c.S.phase, 'open');
  return c.S.clue.openAt;
}

test('reaction time decides: a faster buzz that arrives later wins within the window', (t) => {
  const c = clocked(t);
  const [a, b, cc] = c.ids;
  const openAt = opened(c);
  // Anna arrives first but reacted in 290 ms. Bert arrives 100 ms later but reacted in 200 ms.
  c.wait(300);
  assert.ok(c.buzz(a, { pressedAt: openAt + 290 }));
  assert.equal(c.S.phase, 'open', 'läget byts först efter fönstret');
  assert.equal(c.g.view(TV).clue.buzz, null);
  c.wait(100);
  assert.ok(c.buzz(b, { pressedAt: openAt + 200 }));
  assert.equal(c.buzz(b, { pressedAt: openAt + 100 }), false, 'en buzz per spelare');
  c.wait(COLLECT_MS - 101);
  assert.equal(c.S.phase, 'open');
  c.wait(1);
  assert.equal(c.S.phase, 'buzzed');
  assert.equal(c.S.clue.buzz, b);
  assert.deepEqual(c.g.view(P(cc)).clue.race, [{ id: b, rt: 200 }, { id: a, rt: 290 }]);
  // After the window it is too late to win. The press is saved only to be shown, even if it claims to be faster.
  assert.ok(c.buzz(cc, { pressedAt: openAt + 10 }));
  assert.equal(c.S.phase, 'buzzed');
  assert.equal(c.S.clue.buzz, b);
  assert.deepEqual(c.S.clue.race, [{ id: b, rt: 200 }, { id: a, rt: 290 }]);
  assert.deepEqual(c.S.clue.late, [{ id: cc, rt: 10 }]);
});

test('claimed reaction times are sanity-checked', (t) => {
  const c = clocked(t);
  const [a, b, cc] = c.ids;
  let openAt = opened(c);
  // A negative reaction without the early flag (clock error) becomes 0. An unreasonably late one becomes the arrival time plus the margin.
  c.wait(400);
  assert.ok(c.buzz(a, { pressedAt: openAt + 5000 }));
  assert.ok(c.buzz(b, { pressedAt: openAt - 800 }));
  c.wait(10);
  assert.ok(c.buzz(cc, { pressedAt: 'snabbt' }), 'utan giltig tid räknas ankomsten');
  c.wait(COLLECT_MS);
  assert.deepEqual(c.S.clue.race, [{ id: b, rt: 0 }, { id: cc, rt: 410 }, { id: a, rt: 400 + CLAIM_SLACK_MS }]);
  assert.equal(c.S.clue.buzz, b);
  // Equal reaction time: nobody wins, the two redo it. Whoever wins the retake gets to answer.
  c.run(HOST, 'reveal'); c.run(HOST, 'next');
  openAt = opened(c, { c: 0, r: 1 });
  c.wait(500);
  assert.ok(c.buzz(cc, { pressedAt: openAt + 250 }));
  c.wait(50);
  assert.ok(c.buzz(a, { pressedAt: openAt + 250 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.clue.buzz, null);
  assert.deepEqual(c.S.clue.rerace, [cc, a]);
  c.wait(RERACE_MS);
  assert.ok(c.buzz(cc, { pressedAt: c.S.clue.openAt + 100 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.clue.buzz, cc);
  // A press from an earlier opening is rejected.
  const old = c.S.clue.openAt;
  c.run(HOST, 'judge', { ok: false });
  c.wait(3000);
  assert.notEqual(c.S.clue.openAt, old, 'ny öppning, ny tid');
  assert.equal(c.g.act(P(a), { type: 'buzz', openAt: old, pressedAt: old + 100 }), false);
  assert.ok(c.buzz(a, { pressedAt: c.S.clue.openAt + 100 }));
});

test('hundredths are rounded as the TV shows them', () => {
  // 0.205 s and 0.214 s both become 0.21 s. 0.216 s becomes 0.22 s.
  assert.equal(hundredths(205), 21);
  assert.equal(hundredths(214), 21);
  assert.equal(hundredths(204), 20);
  assert.equal(hundredths(216), 22);
  assert.equal(hundredths(0), 0);
  assert.equal(hundredths(1005), 101);
});

test('a dead heat to the hundredth: a re-race with a new countdown, only for the tied players', (t) => {
  const c = clocked(t);
  const [a, b, cc] = c.ids;
  const openAt = opened(c);
  c.wait(300);
  assert.ok(c.buzz(a, { pressedAt: openAt + 214 }));
  assert.ok(c.buzz(b, { pressedAt: openAt + 205 }));
  assert.ok(c.buzz(cc, { pressedAt: openAt + 260 }));
  const seq0 = c.S.seq, opening0 = c.S.clue.opening;
  c.wait(COLLECT_MS);
  // 0.21 s vs 0.21 s: nobody wins. New five-second countdown, only for Bert and Anna.
  assert.equal(c.S.phase, 'countdown');
  assert.equal(c.S.clue.buzz, null);
  assert.deepEqual(c.S.clue.rerace, [b, a]);
  assert.equal(c.S.clue.opening, opening0 + 1);
  assert.equal(c.S.clue.openAt, c.at() + RERACE_MS);
  assert.equal(c.g.act(HOST, { type: 'reveal', seq: seq0 }), false, 'gammalt seq avvisas');
  const tv = c.g.view(TV), pv = c.g.view(P(cc));
  assert.equal(tv.timer.total, RERACE_MS);
  assert.deepEqual(tv.clue.rerace, [b, a]);
  assert.deepEqual(tv.clue.race, [], 'nya tider börjar tomma');
  assert.deepEqual(tv.clue.prev.race, [{ id: b, rt: 205 }, { id: a, rt: 214 }, { id: cc, rt: 260 }], 'de lika tiderna visas som förra');
  assert.deepEqual(pv.clue.rerace, [b, a], 'spelarna vet vilka som gör om det');
  assert.equal(pv.clue.prev, undefined, 'spelare får inte allas tider');
  assert.equal(c.g.view(HOST).clue.prev.race.length, 3);
  // Cilla was slower and isn't in it. Neither early nor after the opening.
  assert.equal(c.buzz(cc, { early: true }), false);
  assert.deepEqual(c.S.clue.early, []);
  // Early in the retake: the lock applies as usual.
  assert.ok(c.buzz(a, { early: true }));
  assert.deepEqual(c.S.clue.early, [a]);
  c.wait(RERACE_MS);
  assert.equal(c.S.phase, 'open');
  const o2 = c.S.clue.openAt;
  c.wait(400);
  assert.equal(c.buzz(cc, { pressedAt: o2 + 150 }), false, 'den som inte var lika snabb får inte trycka');
  assert.equal(c.buzz(a, { pressedAt: o2 + 300 }), false, 'spärrad efter för tidigt tryck');
  assert.ok(c.buzz(b, { pressedAt: o2 + 380 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.phase, 'buzzed');
  assert.equal(c.S.clue.buzz, b);
  assert.equal(c.S.clue.rerace, null);
  assert.deepEqual(c.S.clue.race, [{ id: b, rt: 380 }]);
  assert.equal(c.g.view(TV).clue.prev.race.length, 3, 'förra öppningen är de lika tiderna');
  assert.equal(c.g.view(TV).clue.rerace, undefined);
  // Wrong answer: everyone not knocked out may try again, Cilla too. The countdown is the usual one.
  assert.ok(c.run(HOST, 'judge', { ok: false }));
  assert.equal(c.S.phase, 'countdown');
  assert.equal(c.g.view(TV).timer.total, 3000);
  c.wait(3000);
  assert.ok(c.buzz(cc, { pressedAt: c.S.clue.openAt + 200 }));
  assert.equal(c.buzz(b, { pressedAt: c.S.clue.openAt + 100 }), false, 'utslagen');
  c.wait(COLLECT_MS);
  assert.equal(c.S.clue.buzz, cc);
});

test('different hundredths are not a tie: 0.214 s beats 0.216 s', (t) => {
  const c = clocked(t);
  const [a, b] = c.ids;
  const openAt = opened(c);
  c.wait(300);
  assert.ok(c.buzz(a, { pressedAt: openAt + 216 }));
  assert.ok(c.buzz(b, { pressedAt: openAt + 214 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.phase, 'buzzed');
  assert.equal(c.S.clue.buzz, b);
  assert.equal(c.S.clue.rerace, null);
});

test('tied again in the re-race: a new re-race with only those tied again', (t) => {
  const c = clocked(t, { players: ['Anna', 'Bert', 'Cilla', 'Dan'] });
  const [a, b, cc, d] = c.ids;
  let openAt = opened(c);
  c.wait(300);
  for (const [id, ms] of [[a, 200], [b, 201], [cc, 204], [d, 290]]) assert.ok(c.buzz(id, { pressedAt: openAt + ms }));
  c.wait(COLLECT_MS);
  assert.deepEqual(c.S.clue.rerace, [a, b, cc]);
  c.wait(RERACE_MS);
  openAt = c.S.clue.openAt;
  c.wait(400);
  assert.equal(c.buzz(d, { pressedAt: openAt + 100 }), false);
  for (const [id, ms] of [[cc, 350], [a, 300], [b, 304]]) assert.ok(c.buzz(id, { pressedAt: openAt + ms }));
  c.wait(COLLECT_MS);
  // 0.30 vs 0.30 again: now only Anna and Bert.
  assert.equal(c.S.phase, 'countdown');
  assert.deepEqual(c.S.clue.rerace, [a, b]);
  assert.deepEqual(c.g.view(TV).clue.prev.race.map((x) => x.rt), [300, 304, 350], 'förra är det senaste omtaget');
  c.wait(RERACE_MS);
  openAt = c.S.clue.openAt;
  c.wait(400);
  assert.equal(c.buzz(cc, { pressedAt: openAt + 100 }), false, 'Cilla är inte med längre');
  assert.ok(c.buzz(b, { pressedAt: openAt + 180 }));
  assert.ok(c.buzz(a, { pressedAt: openAt + 150 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.phase, 'buzzed');
  assert.equal(c.S.clue.buzz, a);
  // Correct answer: Anna gets the points and picks the next cell.
  assert.ok(c.run(HOST, 'judge', { ok: true }));
  assert.equal(c.S.players.find((p) => p.id === a).score, 100);
  assert.equal(c.S.turn, a);
});

test('nobody presses in the re-race: time runs out as when nobody buzzes', (t) => {
  const c = clocked(t);
  const [a, b] = c.ids;
  const openAt = opened(c);
  c.wait(300);
  assert.ok(c.buzz(a, { pressedAt: openAt + 250 }));
  assert.ok(c.buzz(b, { pressedAt: openAt + 250 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.phase, 'countdown');
  c.wait(RERACE_MS);
  assert.equal(c.S.phase, 'open');
  c.wait(OPEN_MS);
  assert.equal(c.S.phase, 'reveal');
  assert.equal(c.S.clue.result, 'timeout');
  assert.equal(c.S.clue.rerace, null);
  assert.equal(c.g.view(TV).clue.rerace, undefined);
  assert.deepEqual(c.S.players.map((p) => p.score), [0, 0, 0]);
});

test('a re-race on a double square: the locked-out player stays locked out', (t) => {
  const c = clocked(t);
  const [a, b, cc] = c.ids;
  // With randInt 0, 0,2 becomes a double.
  assert.ok(c.run(HOST, 'select', { c: 0, r: 2 }));
  assert.equal(c.S.clue.double, true);
  assert.ok(c.run(HOST, 'open'));
  c.wait(3000);
  let openAt = c.S.clue.openAt;
  c.wait(300);
  assert.ok(c.buzz(a, { pressedAt: openAt + 200 }));
  c.wait(COLLECT_MS);
  assert.ok(c.run(HOST, 'judge', { ok: false }));
  c.wait(3000);
  openAt = c.S.clue.openAt;
  c.wait(300);
  assert.equal(c.buzz(a, { pressedAt: openAt + 100 }), false, 'utslagen efter fel svar');
  assert.ok(c.buzz(b, { pressedAt: openAt + 231 }));
  assert.ok(c.buzz(cc, { pressedAt: openAt + 227 }));
  c.wait(COLLECT_MS);
  assert.deepEqual(c.S.clue.rerace, [cc, b]);
  c.wait(RERACE_MS);
  openAt = c.S.clue.openAt;
  c.wait(300);
  assert.equal(c.buzz(a, { pressedAt: openAt + 100 }), false, 'fortfarande utslagen');
  assert.ok(c.buzz(b, { pressedAt: openAt + 200 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.clue.buzz, b);
  assert.ok(c.run(HOST, 'judge', { ok: true }));
  assert.deepEqual(c.S.players.map((p) => p.score), [-600, 600, 0]);
});

test('a re-race in the practice question', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = startIntro(t);
  const [a, b] = s.ids;
  for (let i = 0; i < 4; i++) assert.ok(s.run(HOST, 'next'));
  assert.equal(s.S.phase, 'practice');
  assert.ok(s.run(HOST, 'select', { practice: true }));
  assert.ok(s.run(HOST, 'open'));
  t.mock.timers.tick(3000);
  // The same moment gives the same reaction time.
  assert.ok(s.g.act(P(a), { type: 'buzz' }));
  assert.ok(s.g.act(P(b), { type: 'buzz' }));
  t.mock.timers.tick(COLLECT_MS);
  assert.equal(s.S.phase, 'countdown');
  assert.deepEqual(s.S.clue.rerace, [a, b]);
  assert.equal(s.g.view(TV).clue.practice, true);
  t.mock.timers.tick(RERACE_MS);
  assert.ok(press(t, s.g, b));
  assert.equal(s.S.phase, 'buzzed');
  assert.equal(s.S.clue.buzz, b);
});

test('a re-race interrupted by a restart: the host reopens and only the tied players may press', (t) => {
  const c = clocked(t);
  const [a, b, cc] = c.ids;
  const openAt = opened(c);
  c.wait(300);
  assert.ok(c.buzz(a, { pressedAt: openAt + 120 }));
  assert.ok(c.buzz(b, { pressedAt: openAt + 124 }));
  c.wait(COLLECT_MS);
  assert.ok(c.buzz(a, { early: true }));
  for (const phase of ['countdown', 'open']) {
    if (phase === 'open') c.wait(RERACE_MS);
    assert.equal(c.S.phase, phase);
    const g2 = createGame({ boards: BOARDS, saved: JSON.parse(json(c.S)), randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {}, now: () => c.at() });
    const S2 = g2.state();
    assert.equal(S2.phase, 'clue');
    assert.deepEqual(S2.clue.rerace, [a, b]);
    assert.deepEqual(S2.clue.early, [], 'för tidiga tryck från den avbrutna nedräkningen glöms');
    assert.ok(g2.act(HOST, { type: 'open', seq: S2.seq }));
    assert.equal(g2.view(TV).timer.total, RERACE_MS);
    assert.equal(g2.act(P(cc), { type: 'buzz', early: true }), false);
  }
  // Saved after the decision: no retake left.
  c.wait(300);
  assert.ok(c.buzz(b, { pressedAt: c.S.clue.openAt + 250 }));
  c.wait(COLLECT_MS);
  const g3 = createGame({ boards: BOARDS, saved: JSON.parse(json(c.S)), randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {}, now: () => c.at() });
  assert.equal(g3.state().phase, 'buzzed');
  assert.equal(g3.state().clue.rerace, null);
});

test('a press just before the opening loses to a later one', (t) => {
  const c = clocked(t);
  const [a, b, cc] = c.ids;
  c.run(HOST, 'select', { c: 0, r: 0 });
  c.run(HOST, 'open');
  const openAt = c.S.clue.openAt;
  // Anna presses 50 ms too early according to her phone. The press arrives after the opening.
  c.wait(2950);
  c.wait(80);
  assert.equal(c.S.phase, 'open');
  assert.ok(c.buzz(a, { early: true }));
  assert.equal(c.g.view(P(a)).clue.early, true, 'mobilen får veta att den var för tidig');
  assert.equal(c.g.view(P(b)).clue.early, undefined);
  assert.equal(c.g.view(TV).clue.early, undefined);
  // Anna's next press during the lock is rejected, even if she claims a fast reaction.
  c.wait(300);
  assert.equal(c.buzz(a, { pressedAt: openAt + 300 }), false);
  // Bert reacts slowly, 700 ms, but wins anyway.
  c.wait(320);
  assert.ok(c.buzz(b, { pressedAt: openAt + 700 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.clue.buzz, b);
  // The server itself sees a press before the opening, even without a flag from the phone.
  c.run(HOST, 'reveal'); c.run(HOST, 'next');
  c.run(HOST, 'select', { c: 0, r: 1 });
  c.run(HOST, 'open');
  const o2 = c.S.clue.openAt;
  c.wait(2980);
  assert.ok(c.buzz(cc, { pressedAt: o2 + 150 }), 'kom fram före öppningen');
  assert.equal(c.S.phase, 'countdown');
  assert.deepEqual(c.S.clue.early, [cc]);
  c.wait(20);
  assert.equal(c.buzz(cc, { pressedAt: o2 + 900 }), false, 'spärrad till öppningen plus EARLY_LOCK_MS');
  c.wait(EARLY_LOCK_MS);
  assert.ok(c.buzz(cc, { pressedAt: o2 + EARLY_LOCK_MS }), 'efter spärren går det');
  // Presses while the host reads the question count too, and apply to the first opening.
  c.wait(COLLECT_MS);
  c.run(HOST, 'reveal'); c.run(HOST, 'next');
  c.run(HOST, 'select', { c: 0, r: 2 });
  assert.ok(c.buzz(b, { early: true }));
  c.run(HOST, 'open');
  assert.deepEqual(c.S.clue.early, [b]);
  c.wait(3100);
  assert.equal(c.buzz(b, { pressedAt: c.S.clue.openAt + 100 }), false);
});

test('the server opens by itself if the timer has not fired yet', (t) => {
  const c = clocked(t);
  const [a] = c.ids;
  c.run(HOST, 'select', { c: 0, r: 0 });
  c.run(HOST, 'open');
  const seq = c.S.seq;
  c.skip(3010);
  assert.equal(c.S.phase, 'countdown');
  assert.ok(c.buzz(a, { pressedAt: c.S.clue.openAt + 5 }));
  assert.equal(c.S.phase, 'open');
  assert.equal(c.S.seq, seq + 1);
  c.wait(COLLECT_MS);
  assert.equal(c.S.clue.buzz, a);
  assert.deepEqual(c.S.clue.race, [{ id: a, rt: 5 }]);
});

test('the early-press lock also applies when a wrong answer reopens', (t) => {
  const c = clocked(t);
  const [a, b, cc] = c.ids;
  let openAt = opened(c);
  c.wait(200);
  c.buzz(b, { pressedAt: openAt + 180 });
  c.wait(COLLECT_MS);
  assert.ok(c.run(HOST, 'judge', { ok: false }));
  assert.equal(c.S.phase, 'countdown');
  openAt = c.S.clue.openAt;
  assert.equal(c.g.view(P(a)).clue.opening, 2);
  // Anna presses too early in the new countdown.
  c.wait(1500);
  assert.ok(c.buzz(a, { early: true }));
  c.wait(1500);
  assert.equal(c.S.phase, 'open');
  c.wait(EARLY_LOCK_MS - 100);
  assert.equal(c.buzz(a, { pressedAt: openAt + EARLY_LOCK_MS - 100 }), false, 'fortfarande spärrad');
  assert.equal(c.buzz(b, { pressedAt: openAt + 100 }), false, 'Bert har svarat fel');
  c.wait(100);
  assert.ok(c.buzz(a, { pressedAt: openAt + EARLY_LOCK_MS }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.clue.buzz, a);
  // And in the next opening Anna is no longer locked.
  c.run(HOST, 'judge', { ok: false });
  assert.deepEqual(c.S.clue.early, []);
  c.wait(3000);
  c.wait(50);
  assert.equal(c.buzz(a, { pressedAt: c.S.clue.openAt + 40 }), false, 'Anna har också svarat fel');
  assert.ok(c.buzz(cc, { pressedAt: c.S.clue.openAt + 40 }));
});

test('all times are sent as absolute server times, with an answer time after the buzz', (t) => {
  const c = clocked(t);
  const [a, b] = c.ids;
  c.run(HOST, 'select', { c: 0, r: 0 });
  assert.equal(c.g.view(TV).now, c.at());
  assert.equal(c.g.view(TV).timer, undefined);
  c.run(HOST, 'open');
  const t0 = c.at();
  let v = c.g.view(P(a));
  assert.deepEqual([v.timer.from, v.timer.to, v.timer.total], [t0, t0 + 3000, 3000]);
  assert.equal(v.clue.openAt, t0 + 3000);
  assert.deepEqual([v.clue.openMs, v.clue.earlyMs], [OPEN_MS, EARLY_LOCK_MS]);
  // The timer fires a little late: the time to buzz still counts from openAt.
  c.wait(3040);
  v = c.g.view(TV);
  assert.deepEqual([v.timer.from, v.timer.to], [t0 + 3000, t0 + 3000 + OPEN_MS]);
  c.buzz(b, { pressedAt: t0 + 3030 });
  c.wait(COLLECT_MS);
  const t1 = c.at();
  for (const who of [TV, HOST, P(a), P(b)]) {
    v = c.g.view(who);
    assert.equal(v.phase, 'buzzed');
    assert.deepEqual([v.timer.from, v.timer.to, v.timer.total, v.timer.left], [t1, t1 + ANSWER_MS, ANSWER_MS, ANSWER_MS]);
  }
  // When time is up, nothing happens on its own. The host decides.
  c.wait(ANSWER_MS + 5000);
  assert.equal(c.S.phase, 'buzzed');
  assert.equal(c.g.view(HOST).timer.left, 0);
  assert.ok(c.run(TV, 'judge', { ok: true }), 'TV:n kan fortfarande döma');
  assert.equal(c.g.view(TV).timer, undefined);
  // Restart while someone answers: the question stays and the answer time starts over.
  c.run(HOST, 'next');
  opened(c, { c: 0, r: 1 });
  c.buzz(a, { pressedAt: c.S.clue.openAt + 100 });
  c.wait(COLLECT_MS);
  const g2 = createGame({ boards: BOARDS, saved: JSON.parse(json(c.S)), randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {}, now: () => c.at() });
  assert.equal(g2.state().phase, 'buzzed');
  assert.equal(g2.view(TV).timer.to, c.at() + ANSWER_MS);
  assert.equal(g2.view(TV).clue.buzz, a);
});

test('a saved game from the previous version can be read', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  s.run(HOST, 'select', { c: 0, r: 1 });
  s.run(HOST, 'open');
  // This is how a question looked before: no fields for reaction times.
  const saved = JSON.parse(json(s.S));
  saved.clue = { c: 0, r: 1, double: false, buzz: null, result: null, locked: [] };
  delete saved.tie;
  const g = createGame({ boards: BOARDS, saved, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  assert.equal(g.state().phase, 'clue');
  assert.ok(g.act(HOST, { type: 'open', seq: g.state().seq }));
  t.mock.timers.tick(3000);
  assert.ok(press(t, g, s.ids[0]));
  assert.equal(g.state().phase, 'buzzed');
  // In the middle of a buzz from the previous version.
  const old = { ...JSON.parse(json(s.S)), phase: 'buzzed', clue: { c: 0, r: 1, double: false, buzz: s.ids[1], result: null, locked: [] } };
  const g2 = createGame({ boards: BOARDS, saved: old, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  assert.equal(g2.state().phase, 'buzzed');
  assert.equal(g2.view(TV).timer.total, ANSWER_MS);
  assert.ok(g2.act(HOST, { type: 'judge', ok: true, seq: g2.state().seq }));
});

test('double squares only show when chosen, and then to everyone', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t);
  const [a] = s.ids;
  const noDouble = (v, label) => {
    assert.equal(json(v).includes('double'), false, label);
    assert.equal(json(v).includes('"0,2"'), false, label);
  };
  for (const who of [TV, HOST, P(a)]) noDouble(s.g.view(who), 'tavlan avslöjar inget');
  // A regular cell: no doubles.
  s.run(HOST, 'select', { c: 0, r: 4 });
  assert.equal(s.g.view(P(a)).clue.double, false);
  s.run(HOST, 'reveal'); s.run(HOST, 'next');
  for (const who of [TV, HOST, P(a)]) noDouble(s.g.view(who), 'inte heller efter en fråga');
  s.run(HOST, 'select', { c: 0, r: 2 });
  for (const step of ['clue', 'countdown', 'open']) {
    if (step === 'countdown') s.run(HOST, 'open');
    if (step === 'open') t.mock.timers.tick(3000);
    for (const who of [TV, HOST, P(a)]) {
      const k = s.g.view(who).clue;
      assert.deepEqual([k.double, k.value], [true, 600], `${step} ${json(who)}`);
      assert.ok(Number.isFinite(k.at), 'tiden när rutan valdes, för TV:ns stora skylt');
    }
  }
  press(t, s.g, a);
  assert.equal(s.g.view(TV).clue.double, true, 'skylten står kvar när någon svarar');
});

// The tiebreaker
// The whole final question without bets and answers, so the scores end up as they were set.
function throughFinal(s, scores) {
  toFinal(s, scores);
  assert.ok(s.run(HOST, 'fq', { force: true }));
  assert.ok(s.run(HOST, 'fstop'));
  assert.ok(s.run(HOST, 'freveal'));
  for (let i = 0; i <= s.ids.length; i++) assert.ok(s.run(TV, 'fnext'));
  assert.ok(s.run(TV, 'fnext'));
}
function tieStart(t, scores, opts, again) {
  if (!again) t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t, opts);
  throughFinal(s, scores);
  return s;
}
// Reads the tiebreaker, opens and lets id buzz.
function tieBuzz(t, s, id) {
  if (s.S.phase === 'clue') assert.ok(s.run(HOST, 'open'));
  t.mock.timers.tick(3000);
  assert.ok(press(t, s.g, id));
  assert.equal(s.S.phase, 'buzzed');
}

test('tiebreaker: two share first place and one answers right', (t) => {
  const s = tieStart(t, [500, 500, 100]);
  const [a, b, c] = s.ids;
  assert.equal(s.S.phase, 'tiebreak');
  for (const who of [TV, HOST, P(c)]) assert.deepEqual(s.g.view(who).tie, { ids: [a, b], winner: null, left: TIEBREAK.length });
  assert.equal(s.g.view(TV).ranks, undefined, 'ingen vinnare än');
  assert.equal(s.run(HOST, 'judge', { ok: true }), false);
  assert.ok(s.run(HOST, 'next'));
  assert.equal(s.S.phase, 'clue');
  const hv = s.g.view(HOST).clue, pv = s.g.view(P(a)).clue;
  assert.deepEqual([hv.tb, hv.cat, hv.cat_en, hv.q, hv.a, hv.q_en, hv.value], [true, 'Skiljefråga', 'Tiebreaker', TIEBREAK[0].q, TIEBREAK[0].a, TIEBREAK[0].q_en, 0]);
  assert.equal(json(pv).includes(TIEBREAK[0].q), false, 'spelaren får inte frågan');
  assert.equal(json(s.g.view(TV)).includes(TIEBREAK[0].a), false, 'TV:n får inte svaret än');
  assert.equal(s.run(TV, 'newhost'), false);
  // Cilla isn't in it.
  s.run(HOST, 'open');
  t.mock.timers.tick(3000);
  assert.equal(s.g.act(P(c), { type: 'buzz' }), false, 'bara de som delar förstaplatsen får buzza');
  assert.equal(s.g.act(P(c), { type: 'buzz', early: true }), false);
  tieBuzz(t, s, a);
  assert.ok(s.run(HOST, 'judge', { ok: true }));
  assert.equal(s.S.phase, 'reveal');
  assert.deepEqual(s.S.players.map((p) => p.score), [500, 500, 100], 'poängen ändras inte');
  assert.deepEqual(s.S.won, {}, 'tavlan ändras inte');
  const tv = s.g.view(TV);
  assert.deepEqual([tv.clue.a, tv.clue.fact, tv.tie.winner], [TIEBREAK[0].a, TIEBREAK[0].fact, a]);
  assert.equal(s.run(HOST, 'tieshare'), false, 'vinnaren är redan klar');
  assert.ok(s.run(TV, 'next'));
  assert.equal(s.S.phase, 'end');
  const ev = s.g.view(P(b));
  assert.deepEqual(ev.tie.winner, a);
  assert.deepEqual(ev.ranks.map((r) => [r.id, r.place]), [[a, 1], [b, 2], [c, 3]]);
  assert.ok(s.run(TV, 'newgame'));
  assert.equal(s.S.tie, null);
});

test('tiebreaker: the first answers wrong, the second right', (t) => {
  const s = tieStart(t, [300, 800, 800]);
  const [a, b, c] = s.ids;
  assert.deepEqual(s.S.tie.ids, [b, c]);
  s.run(HOST, 'next');
  tieBuzz(t, s, c);
  assert.ok(s.run(HOST, 'judge', { ok: false }));
  assert.equal(s.S.phase, 'countdown', 'den andra får chansen');
  t.mock.timers.tick(3000);
  assert.equal(s.g.act(P(c), { type: 'buzz' }), false, 'utslagen');
  assert.equal(s.g.act(P(a), { type: 'buzz' }), false, 'inte med');
  assert.ok(press(t, s.g, b));
  assert.ok(s.run(HOST, 'judge', { ok: true }));
  assert.equal(s.S.tie.winner, b);
  s.run(HOST, 'next');
  assert.deepEqual(s.g.view(TV).ranks.map((r) => [r.id, r.place]), [[b, 1], [c, 2], [a, 3]]);
  assert.deepEqual(s.S.players.map((p) => p.score), [300, 800, 800]);
});

test('tiebreaker: all wrong, time up or skipped gives the next question, and then a shared win', (t) => {
  const own = JSON.parse(JSON.stringify(BOARDS));
  own[0].tiebreak = [{ q: 'Egen skiljefråga', a: 'Eget svar', q_en: 'Own tiebreaker' }];
  const s = tieStart(t, [700, 700, 0], { boards: own });
  const [a, b] = s.ids;
  assert.equal(s.g.view(TV).tie.left, 1 + TIEBREAK.length);
  s.run(HOST, 'next');
  assert.deepEqual([s.g.view(TV).clue.q, s.g.view(TV).clue.q_en], ['Egen skiljefråga', 'Own tiebreaker'], 'omgångens egna kommer först');
  // Both answer wrong.
  tieBuzz(t, s, a);
  s.run(HOST, 'judge', { ok: false });
  tieBuzz(t, s, b);
  s.run(HOST, 'judge', { ok: false });
  assert.deepEqual([s.S.phase, s.S.clue.result], ['reveal', 'nobody']);
  assert.ok(s.run(HOST, 'next'));
  assert.deepEqual([s.S.phase, s.g.view(TV).clue.q], ['clue', TIEBREAK[0].q]);
  // Nobody buzzes.
  s.run(HOST, 'open');
  t.mock.timers.tick(3000 + OPEN_MS);
  assert.deepEqual([s.S.phase, s.S.clue.result], ['reveal', 'timeout']);
  s.run(HOST, 'next');
  // The host skips twice. Then the questions have run out.
  assert.equal(s.g.view(HOST).clue.q, TIEBREAK[1].q);
  s.run(HOST, 'reveal'); s.run(HOST, 'next');
  assert.equal(s.g.view(HOST).clue.q, TIEBREAK[2].q);
  assert.equal(s.g.view(HOST).tie.left, 0);
  s.run(HOST, 'reveal');
  assert.equal(s.S.clue.result, 'skipped');
  assert.ok(s.run(HOST, 'next'));
  assert.equal(s.S.phase, 'end');
  assert.deepEqual(s.g.view(TV).tie.winner, null);
  assert.deepEqual(s.g.view(TV).ranks.map((r) => r.place), [1, 1, 3], 'delad seger');
});

test('tiebreaker: three share first place, and the host can end with a shared win', (t) => {
  const s = tieStart(t, [400, 400, 400, 100], { players: ['Anna', 'Bert', 'Cilla', 'Dan'] });
  const [a, b, c, d] = s.ids;
  assert.deepEqual(s.S.tie.ids, [a, b, c]);
  s.run(HOST, 'next');
  tieBuzz(t, s, a);
  s.run(HOST, 'judge', { ok: false });
  t.mock.timers.tick(3000);
  assert.equal(s.g.act(P(d), { type: 'buzz' }), false);
  assert.ok(press(t, s.g, c));
  s.run(HOST, 'judge', { ok: false });
  assert.equal(s.S.phase, 'countdown', 'Bert är kvar');
  tieBuzz(t, s, b);
  s.run(HOST, 'judge', { ok: true });
  s.run(HOST, 'next');
  assert.deepEqual(s.g.view(TV).ranks.map((r) => [r.id, r.place]), [[b, 1], [a, 2], [c, 2], [d, 4]]);
  // The same state, but the host decides on a shared win mid-question.
  const s2 = tieStart(t, [400, 400, 400, 100], { players: ['Anna', 'Bert', 'Cilla', 'Dan'] }, true);
  assert.equal(s2.g.act(P(s2.ids[0]), { type: 'tieshare', seq: s2.S.seq }), false, 'spelare bestämmer inte');
  s2.run(HOST, 'next');
  s2.run(HOST, 'open');
  assert.ok(s2.run(TV, 'tieshare'));
  assert.equal(s2.S.phase, 'end');
  t.mock.timers.tick(10000);
  assert.equal(s2.S.phase, 'end', 'ingen gammal timer slår till');
  assert.deepEqual(s2.g.view(TV).ranks.map((r) => r.place), [1, 1, 1, 4]);
  assert.equal(s2.run(HOST, 'tieshare'), false, 'redan slut');
});

test('no shared first place: straight to the end', (t) => {
  const s = tieStart(t, [900, 500, 500]);
  assert.equal(s.S.phase, 'end');
  assert.equal(s.S.tie, null);
  assert.equal(s.g.view(TV).tie, undefined);
  assert.equal(s.run(HOST, 'tieshare'), false);
  assert.deepEqual(s.g.view(TV).ranks.map((r) => r.place), [1, 2, 2]);
});

test('a restart in the middle of the tiebreaker', (t) => {
  const s = tieStart(t, [600, 600, 0]);
  const [a, b] = s.ids;
  const again = (S) => createGame({ boards: BOARDS, saved: JSON.parse(json(S)), randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  let g = again(s.S);
  assert.equal(g.state().phase, 'tiebreak');
  assert.deepEqual(g.view(TV).tie.ids, [a, b]);
  const run = (who, type, extra) => g.act(who, { type, seq: g.state().seq, ...extra });
  assert.ok(run(HOST, 'next'));
  run(HOST, 'open');
  t.mock.timers.tick(1000);
  // Restart during the countdown: back to the question, the same question.
  g = again(g.state());
  assert.deepEqual([g.state().phase, g.view(HOST).clue.q, g.view(HOST).clue.tb], ['clue', TIEBREAK[0].q, true]);
  assert.ok(run(HOST, 'open'));
  t.mock.timers.tick(3000);
  assert.ok(press(t, g, b));
  run(HOST, 'judge', { ok: false });
  t.mock.timers.tick(3000);
  assert.ok(press(t, g, a));
  // Restart while Anna is answering.
  g = again(g.state());
  assert.deepEqual([g.state().phase, g.view(TV).clue.buzz, g.view(TV).clue.locked], ['buzzed', a, [b]]);
  assert.ok(run(HOST, 'judge', { ok: true }));
  g = again(g.state());
  assert.equal(g.state().phase, 'reveal');
  assert.ok(run(TV, 'next'));
  assert.equal(g.view(TV).ranks[0].id, a);
  // Broken saved state: a tiebreaker without tie goes to the end.
  g = again({ ...s.S, phase: 'tiebreak', tie: null });
  assert.equal(g.state().phase, 'end');
  g = again({ ...s.S, phase: 'clue', clue: { tb: true, n: 99, c: null, r: 0, locked: [] } });
  assert.deepEqual([g.state().phase, g.state().clue], ['end', null]);
  g = again({ ...s.S, phase: 'buzzed', clue: null });
  assert.equal(g.state().phase, 'tiebreak');
});

test('checkBoards checks the tiebreakers', () => {
  const copy = () => JSON.parse(JSON.stringify(BOARDS));
  const ok = copy();
  ok[0].tiebreak = [{ q: 'Fråga', a: 'Svar', accept: 'Alt', fact: 'Fakta', q_en: 'Question', a_en: 'Answer', accept_en: ['A', 'B'], fact_en: 'Fact' }, { q: 'Två', a: 'Svar två' }];
  ok[1].tiebreak = [];
  assert.equal(checkBoards(ok), null);
  const bad = [
    [(B) => { B[0].tiebreak = { q: 'F', a: 'S' }; }, /Omgång 1: tiebreak ska vara en lista/],
    [(B) => { B[0].tiebreak = null; }, /Omgång 1: tiebreak ska vara en lista/],
    [(B) => { B[1].tiebreak = [{ q: 'F', a: 'S' }, { q: 'Bara fråga' }]; }, /Omgång 2, skiljefråga 2: q och a/],
    [(B) => { B[0].tiebreak = [null]; }, /skiljefråga 1: q och a/],
    [(B) => { B[0].tiebreak = [{ q: 'F', a: 'S', accept: [3] }]; }, /skiljefråga 1: accept ska vara text/],
    [(B) => { B[0].tiebreak = [{ q: 'F', a: 'S', q_en: '' }]; }, /skiljefråga 1: q_en ska vara text/],
  ];
  for (const [change, want] of bad) {
    const B = copy();
    change(B);
    assert.match(checkBoards(B), want);
  }
  // The built-in tiebreakers keep the same format, in both languages, and have words as answers.
  assert.equal(checkBoards([{ ...copy()[0], tiebreak: TIEBREAK }]), null);
  assert.equal(TIEBREAK.length, 3);
  for (const x of TIEBREAK) assert.ok(x.q_en && x.a_en && x.fact_en && !/\d/.test(x.a + x.a_en));
});

test('a press from an old opening does not lock in the next countdown', (t) => {
  const c = clocked(t);
  const [a, b] = c.ids;
  const old = opened(c);
  c.wait(200);
  assert.ok(c.buzz(b, { pressedAt: old + 180 }));
  c.wait(COLLECT_MS);
  assert.ok(c.run(HOST, 'judge', { ok: false }));
  assert.equal(c.S.phase, 'countdown');
  // Anna's phone was still showing the old opening. The press arrives during the new countdown.
  c.wait(500);
  assert.equal(c.g.act(P(a), { type: 'buzz', openAt: old, pressedAt: old + 900 }), false);
  assert.deepEqual(c.S.clue.early, [], 'inte låst som för tidig');
  c.wait(2500 + 150);
  assert.ok(c.buzz(a, { pressedAt: c.S.clue.openAt + 150 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.clue.buzz, a);
  // The same for a new question: a press from the previous question doesn't lock while the host reads.
  c.run(HOST, 'reveal'); c.run(HOST, 'next');
  const prevOpen = c.S.clue ? c.S.clue.openAt : null;
  assert.equal(prevOpen, null);
  c.run(HOST, 'select', { c: 0, r: 1 });
  assert.equal(c.g.act(P(b), { type: 'buzz', openAt: old, pressedAt: old + 100 }), false);
  assert.deepEqual(c.S.clue.early, []);
});

test('a press that opens the buttons itself is broadcast even if it is refused', (t) => {
  const c = clocked(t);
  const [a] = c.ids;
  c.run(HOST, 'select', { c: 0, r: 0 });
  c.run(HOST, 'open');
  assert.ok(c.buzz(a, { early: true }));
  const seq = c.S.seq;
  // The timer hasn't fired. Anna's press is within the lock and doesn't count, but the buttons have opened.
  c.skip(3010);
  assert.equal(c.buzz(a, { pressedAt: c.S.clue.openAt + 10 }), true, 'läget ändrades, så alla måste få veta');
  assert.equal(c.S.phase, 'open');
  assert.equal(c.S.seq, seq + 1);
  assert.deepEqual(c.S.clue.cands, []);
});

// All times after the buzz: the collection, late presses and early presses

test('early presses show to everyone once the buzz is decided, per opening', (t) => {
  const c = clocked(t);
  const [a, b, cc] = c.ids;
  c.run(HOST, 'select', { c: 0, r: 0 });
  // Cilla presses while the host reads, Anna during the countdown.
  assert.ok(c.buzz(cc, { early: true }));
  c.run(HOST, 'open');
  c.wait(1000);
  assert.ok(c.buzz(a, { early: true }));
  c.wait(2000);
  const openAt = c.S.clue.openAt;
  assert.equal(c.S.phase, 'open');
  // Before the buzz is settled, nobody else knows about the early presses.
  assert.equal(c.g.view(TV).clue.earlyIds, undefined);
  assert.equal(c.g.view(HOST).clue.earlyIds, undefined);
  c.wait(400);
  assert.ok(c.buzz(b, { pressedAt: openAt + 380 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.phase, 'buzzed');
  assert.equal(c.S.clue.buzz, b);
  for (const who of [TV, HOST]) {
    const v = c.g.view(who).clue;
    assert.deepEqual(v.race, [{ id: b, rt: 380 }]);
    assert.deepEqual(v.earlyIds, [cc, a]);
    assert.deepEqual(v.late, []);
    assert.equal(v.prev, null);
  }
  // The player only sees their own time, or that they were early.
  const pa = c.g.view(P(a)).clue, pb = c.g.view(P(b)).clue;
  assert.deepEqual([pa.early, pa.myRt, pa.earlyIds, pa.late, pa.prev], [true, undefined, undefined, undefined, undefined]);
  assert.deepEqual([pb.early, pb.myRt, pb.earlyIds], [undefined, 380, undefined]);
  // Wrong answer and new opening: the previous opening's times are saved, the new ones start empty.
  assert.ok(c.run(HOST, 'judge', { ok: false }));
  assert.equal(c.S.phase, 'countdown');
  assert.deepEqual([c.S.clue.race, c.S.clue.late, c.S.clue.early], [[], [], []]);
  assert.deepEqual(c.S.clue.prev, { race: [{ id: b, rt: 380 }], late: [], earlyIds: [cc, a] });
  assert.equal(c.g.view(TV).clue.prev, undefined, 'visas först när nästa buzz är avgjord');
  assert.equal(c.g.view(P(b)).clue.myRt, undefined);
  c.wait(3000);
  c.wait(300);
  assert.ok(c.buzz(cc, { pressedAt: c.S.clue.openAt + 250 }));
  c.wait(COLLECT_MS);
  const v = c.g.view(TV).clue;
  assert.deepEqual([v.buzz, v.race, v.earlyIds, v.late], [cc, [{ id: cc, rt: 250 }], [], []]);
  assert.deepEqual(v.prev, { race: [{ id: b, rt: 380 }], late: [], earlyIds: [cc, a] });
  assert.equal(c.g.view(P(cc)).clue.myRt, 250);
  assert.equal(c.g.view(P(cc)).clue.early, undefined, 'för tidigt gällde förra öppningen');
  // The times remain when the answer is shown.
  c.run(HOST, 'judge', { ok: true });
  assert.equal(c.S.phase, 'reveal');
  assert.deepEqual(c.g.view(TV).clue.race, [{ id: cc, rt: 250 }]);
  assert.deepEqual(c.g.view(TV).clue.prev.earlyIds, [cc, a]);
  assert.equal(c.g.view(P(cc)).clue.myRt, 250);
  // New question, new times.
  c.run(HOST, 'next');
  c.run(HOST, 'select', { c: 0, r: 1 });
  assert.deepEqual([c.S.clue.race, c.S.clue.late, c.S.clue.early, c.S.clue.prev], [[], [], [], null]);
});

test('late valid presses are shown but never change who won', (t) => {
  const c = clocked(t, { players: ['Anna', 'Bert', 'Cilla', 'Dan'] });
  const [a, b, cc, d] = c.ids;
  c.run(HOST, 'select', { c: 0, r: 0 });
  c.run(HOST, 'open');
  // Dan presses too early and is locked.
  c.wait(2900);
  assert.ok(c.buzz(d, { early: true }));
  c.wait(100);
  const openAt = c.S.clue.openAt;
  c.wait(300);
  assert.ok(c.buzz(a, { pressedAt: openAt + 290 }));
  c.wait(COLLECT_MS);
  assert.equal(c.S.phase, 'buzzed');
  const seq = c.S.seq;
  // Bert and Cilla arrived after the collection.
  c.wait(100);
  assert.ok(c.buzz(cc, { pressedAt: openAt + 600 }));
  assert.ok(c.buzz(b, { pressedAt: openAt + 450 }));
  assert.equal(c.buzz(b, { pressedAt: openAt + 460 }), false, 'ett tryck per spelare');
  assert.equal(c.buzz(a, { pressedAt: openAt + 300 }), false, 'vinnaren finns redan med');
  assert.equal(c.buzz(d, { pressedAt: openAt + 500 }), false, 'spärrad för tidigt tryck räknas inte');
  assert.equal(c.buzz(d, { early: true }), false, 'för tidigt efter avgörandet räknas inte');
  assert.equal(c.g.act(P(d), { type: 'buzz', openAt: openAt - 1, pressedAt: openAt + 500 }), false, 'fel öppning');
  assert.deepEqual(c.S.clue.late, [{ id: b, rt: 450 }, { id: cc, rt: 600 }], 'snabbast först');
  assert.deepEqual([c.S.phase, c.S.clue.buzz, c.S.seq], ['buzzed', a, seq], 'inget annat ändras');
  assert.deepEqual(c.S.clue.race, [{ id: a, rt: 290 }]);
  assert.deepEqual(c.S.clue.early, [d]);
  assert.deepEqual(c.g.view(TV).clue.late, [{ id: b, rt: 450 }, { id: cc, rt: 600 }]);
  assert.equal(c.g.view(P(b)).clue.myRt, 450, 'spelaren ser sin egen sena tid');
  assert.equal(c.g.view(P(b)).clue.late, undefined, 'men inte de andras');
  // After the time to buzz no presses count, not even to be shown.
  c.run(HOST, 'judge', { ok: false });
  c.wait(3000);
  const o2 = c.S.clue.openAt;
  c.wait(100);
  assert.ok(c.buzz(b, { pressedAt: o2 + 90 }));
  c.wait(COLLECT_MS);
  c.skip(OPEN_MS);
  assert.equal(c.buzz(cc, { pressedAt: o2 + OPEN_MS }), false);
  assert.deepEqual(c.S.clue.late, []);
  // After a correct answer the buttons accept nothing more.
  c.run(HOST, 'judge', { ok: true });
  assert.equal(c.buzz(d, { pressedAt: o2 + 1500 }), false);
});

test('the times after the buzz contain nothing about the question or the answer', (t) => {
  const c = clocked(t);
  const [a, b, cc] = c.ids;
  c.run(HOST, 'select', { c: 0, r: 0 });
  c.buzz(cc, { early: true });
  c.run(HOST, 'open');
  c.wait(3000);
  const openAt = c.S.clue.openAt;
  c.wait(200);
  c.buzz(a, { pressedAt: openAt + 150 });
  c.wait(COLLECT_MS);
  c.buzz(b, { pressedAt: openAt + 420 });
  c.run(HOST, 'judge', { ok: false });
  c.wait(3000);
  c.wait(200);
  c.buzz(b, { pressedAt: c.S.clue.openAt + 180 });
  c.wait(COLLECT_MS);
  const k = BOARDS[0].categories[0].clues[0];
  const secrets = [k.q, k.a, k.q_en, k.a_en, k.fact, ...[].concat(k.accept || [])].filter(Boolean);
  for (const p of ['buzzed', 'reveal']) {
    if (p === 'reveal') c.run(HOST, 'judge', { ok: true });
    for (const who of [TV, HOST, P(a), P(b), P(cc)]) {
      const v = c.g.view(who).clue;
      const timing = { race: v.race, late: v.late, earlyIds: v.earlyIds, prev: v.prev, myRt: v.myRt };
      const text = json(timing);
      for (const x of secrets) assert.equal(text.includes(x), false, `${x} i tiderna`);
      const entries = [...(v.race || []), ...(v.late || []), ...(v.prev ? [...v.prev.race, ...v.prev.late] : [])];
      for (const e of entries) assert.deepEqual(Object.keys(e), ['id', 'rt']);
      for (const id of [...(v.earlyIds || []), ...(v.prev ? v.prev.earlyIds : [])]) assert.ok(c.ids.includes(id));
      if (v.prev) assert.deepEqual(Object.keys(v.prev), ['race', 'late', 'earlyIds']);
      if (v.myRt !== undefined) assert.equal(typeof v.myRt, 'number');
    }
  }
  assert.deepEqual(c.g.view(TV).clue.prev, { race: [{ id: a, rt: 150 }], late: [{ id: b, rt: 420 }], earlyIds: [cc] });
});

test('the tiebreaker also shows all times, but only for those sharing first place', (t) => {
  const s = tieStart(t, [500, 500, 100]);
  const [a, b, c] = s.ids;
  s.run(HOST, 'next');
  assert.ok(s.g.act(P(b), { type: 'buzz', early: true }));
  tieBuzz(t, s, a);
  assert.equal(s.g.act(P(b), { type: 'buzz' }), false, 'Bert är spärrad för sitt för tidiga tryck');
  t.mock.timers.tick(EARLY_LOCK_MS);
  assert.ok(s.g.act(P(b), { type: 'buzz' }), 'sent tryck efter spärren sparas');
  assert.equal(s.g.act(P(c), { type: 'buzz' }), false, 'Cilla är inte med');
  const v = s.g.view(TV).clue;
  assert.equal(v.buzz, a);
  assert.deepEqual(v.race.map((x) => x.id), [a]);
  assert.deepEqual(v.earlyIds, [b]);
  assert.deepEqual(v.late.map((x) => x.id), [b]);
  assert.equal(typeof s.g.view(P(a)).clue.myRt, 'number');
  assert.equal(s.g.view(P(c)).clue.myRt, undefined);
});

test('a saved game without the new time fields can be read', (t) => {
  const c = clocked(t);
  const [a] = c.ids;
  const openAt = opened(c);
  c.wait(100);
  c.buzz(a, { pressedAt: openAt + 90 });
  c.wait(COLLECT_MS);
  const saved = JSON.parse(json(c.S));
  delete saved.clue.late; delete saved.clue.prev;
  const g2 = createGame({ boards: BOARDS, saved, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {}, now: () => c.at() });
  const v = g2.view(TV).clue;
  assert.deepEqual([v.late, v.prev, v.race], [[], null, [{ id: a, rt: 90 }]]);
});

test('Forget played rounds only removes the marks', () => {
  const s = start();
  assert.ok(s.S.played.length);
  s.S.phase = 'lobby'; s.S.seq++;
  assert.equal(s.run(P(s.ids[0]), 'unplay'), false, 'spelare får inte');
  assert.ok(s.run(TV, 'unplay'));
  assert.deepEqual(s.S.played, []);
  assert.equal(s.S.players.length, 3, 'spelarna är kvar');
  assert.equal(s.run(TV, 'unplay'), false, 'inget att glömma');
});

// ---- The question bank, random rounds and the history ----
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { loadAll, checkBank, resolveBoards, effLevel, makeBoard, boardIds, RECENT_ROUNDS, STAT_MIN_ASKED, HARD_RATE, EASY_RATE } = require('../bank.js');
const { createHistory, loadHistory, saveHistory } = require('../history.js');
const BANK = require('./fixture-bank.js');
const ROOT = path.join(__dirname, '..');
// Randomness that can be repeated.
// The same seeded random generator the server uses with FRAGEKAMPEN_SEED.
const { seeded } = require('../game.js');
const byId = new Map(BANK.questions.map((q) => [q.id, q]));
const clone = (x) => JSON.parse(JSON.stringify(x));

test('the move to the bank: every round is exactly as before the move', () => {
  const r = loadAll(ROOT);
  assert.equal(r.error, undefined);
  assert.equal(checkBoards(r.boards), null);
  // The id is passed on to the game but didn't exist before the move.
  const strip = (b) => JSON.parse(JSON.stringify(b, (k, v) => (k === 'id' ? undefined : v)));
  assert.deepStrictEqual(strip(r.boards), require('./fixtures/boards-before.json'));
  // Omgång 1–5 and the New Year's Eve rounds come from the bank, with the right level per row. The extra round stays outside the bank.
  const bank = new Map(r.bank.questions.map((q) => [q.id, q]));
  const extra = r.boards.find((b) => /^Extra/.test(b.name));
  for (const b of r.boards.filter((x) => x !== extra)) {
    b.categories.forEach((c) => c.clues.forEach((k, i) => assert.equal(bank.get(k.id).level, i + 1, k.id)));
    assert.equal(bank.get(b.final.id).kind, 'final');
    for (const x of b.tiebreak) assert.equal(bank.get(x.id).kind, 'tiebreak');
  }
  assert.deepEqual(boardIds(extra), []);
  // More files may be added to bank/. Omgång 1–5 have 34 questions each.
  assert.equal(r.bank.questions.filter((q, i) => /^bank\/omgang\d\.js$/.test(r.bank.files[i])).length, 5 * 34);
  assert.ok(r.bank.questions.every((q) => q.src), 'varje fråga har en källa');
});

test('checkBank accepts the bank and finds errors', () => {
  assert.equal(checkBank(BANK), null);
  const bad = (fix, re) => {
    const b = clone(BANK);
    fix(b.questions, b);
    assert.match(checkBank(b), re);
  };
  bad((q) => { q[1].id = q[0].id; }, /geo-11: id finns redan/);
  bad((q) => { q[0].id = 'Stora bokstäver'; }, /id ska vara text/);
  bad((q) => { q[0].cats = ['geo', 'nope']; }, /kategorin "nope" finns inte/);
  bad((q) => { q[0].cats = []; }, /cats ska vara en lista/);
  bad((q) => { q[0].kind = 'quiz'; }, /kind ska vara/);
  bad((q) => { q[0].level = 6; }, /level ska vara 1 till 5/);
  bad((q) => { delete q[0].level; }, /level ska vara 1 till 5/);
  bad((q) => { q.find((x) => x.kind === 'final').level = 3; }, /bara vanliga frågor har level/);
  bad((q) => { q[0].tags = ['ung', 'alla']; }, /tags ska ha precis en/);
  bad((q) => { q[0].tags = ['expat']; }, /tags ska ha precis en/);
  bad((q) => { q[0].a = ''; }, /q och a ska vara text/);
  bad((q) => { q[0].accept_en = ['ok', 3]; }, /geo-11: accept_en ska vara text eller en lista/);
  bad((q) => { q[0].fact_en = ''; }, /fact_en ska vara text/);
  bad((q) => { q[0].cat = 'Rubrik'; }, /bara slutfrågor har cat/);
  bad((q) => { q[0].qq = 'stavfel'; }, /okänt fält qq/);
  bad((q) => { delete q[0].src; }, /src ska vara en kontrollerad källa/);
  bad((q) => { q[0].src = ['https://a.se', 'inte en länk']; }, /src ska vara/);
  bad((q, b) => { b.cats.geo = { sv: 'Geografi' }; }, /categories.js: kategorin "geo"/);
  // Own questions need no source.
  const own = clone(BANK);
  own.questions[0].tags = ['alla', 'egen'];
  delete own.questions[0].src;
  assert.equal(checkBank(own), null);
  // The error says which file the question comes from.
  const f = clone(BANK);
  f.files = f.questions.map(() => 'bank/test.js');
  f.questions[2].level = 0;
  assert.match(checkBank(f), /^bank\/test\.js, geo-21: level/);
});

test('rounds that point into the bank are resolved, and a wrong id gives a clear error', () => {
  const raw = [{ name: 'Test', categories: [{ name: 'G', clues: ['geo-11', 'geo-21', 'geo-31', 'geo-41', { q: 'direkt', a: 'svar' }] }], final: 'fin-3', tiebreak: ['tie-1'] }];
  const r = resolveBoards(raw, BANK);
  assert.deepEqual(r.boards[0].categories[0].clues[0], { id: 'geo-11', q: 'geo fråga 11', a: 'geo svar 11', q_en: 'geo question 11', a_en: 'geo answer 11' });
  assert.deepEqual(r.boards[0].categories[0].clues[4], { q: 'direkt', a: 'svar' });
  assert.equal(r.boards[0].final.cat, 'Egen rubrik');
  // The final question without its own heading gets the name of its first category.
  assert.equal(resolveBoards([{ ...raw[0], final: 'fin-1' }], BANK).boards[0].final.cat_en, 'Geography');
  assert.equal(checkBoards(r.boards), null);
  assert.match(resolveBoards([{ ...raw[0], final: 'fin-9' }], BANK).error, /Test, slutfrågan: id "fin-9" finns inte/);
  assert.match(resolveBoards([{ ...raw[0], tiebreak: ['geo-11'] }], BANK).error, /skiljefråga 1: "geo-11" är inte en skiljefråga/);
  const wrong = clone(raw);
  wrong[0].categories[0].clues[1] = 'fin-1';
  assert.match(resolveBoards(wrong, BANK).error, /Test, G, fråga 2: "fin-1" är inte en vanlig fråga/);
});

test('the effective level moves with the statistics, with named thresholds', () => {
  const q = { level: 3 };
  assert.equal(effLevel(q), 3);
  assert.equal(effLevel(q, { asked: STAT_MIN_ASKED - 1, correct: 0 }), 3, 'för få gånger');
  assert.equal(effLevel(q, { asked: 4, correct: Math.floor(4 * HARD_RATE) }), 4, 'sällan rätt blir svårare');
  assert.equal(effLevel(q, { asked: 10, correct: Math.ceil(10 * EASY_RATE) }), 2, 'nästan alltid rätt blir lättare');
  assert.equal(effLevel(q, { asked: 10, correct: 5 }), 3);
  assert.equal(effLevel({ level: 5 }, { asked: 3, correct: 0 }), 5, 'aldrig över 5');
  assert.equal(effLevel({ level: 1 }, { asked: 3, correct: 3 }), 1, 'aldrig under 1');
});

test('random board: six categories, levels 1 to 5, no duplicates, and the same randomness gives the same board', () => {
  const { board, missing } = makeBoard({ bank: BANK, rand: seeded(1) });
  assert.deepEqual(missing, []);
  assert.equal(board.name, 'Slumpad omgång');
  assert.equal(board.name_en, 'Random round');
  assert.equal(board.categories.length, 6);
  const ids = boardIds(board);
  assert.equal(new Set(ids).size, ids.length, 'ingen fråga två gånger, inte heller de med två kategorier');
  for (const c of board.categories) {
    assert.deepEqual(c.clues.map((id) => byId.get(id).level), [1, 2, 3, 4, 5]);
    assert.ok(c.clues.every((id) => byId.get(id).cats.includes(c.cat)));
    assert.equal(c.name, BANK.cats[c.cat].sv);
    assert.equal(c.name_en, BANK.cats[c.cat].en);
  }
  assert.equal(byId.get(board.final).kind, 'final');
  assert.equal(board.tiebreak.length, 3);
  assert.ok(board.tiebreak.every((id) => byId.get(id).kind === 'tiebreak'));
  assert.ok(!board.categories.some((c) => c.cat === 'tom'), 'en kategori utan frågor väljs aldrig');
  assert.deepEqual(makeBoard({ bank: BANK, rand: seeded(1) }), makeBoard({ bank: BANK, rand: seeded(1) }));
  assert.notDeepEqual(makeBoard({ bank: BANK, rand: seeded(1) }).board, makeBoard({ bank: BANK, rand: seeded(2) }).board);
  // The random board can be looked up and passes the same check as questions.js.
  assert.equal(checkBoards(resolveBoards([board], BANK).boards), null);
});

test('random board: chosen categories first, tag filter and a mixed audience', () => {
  const { board } = makeBoard({ bank: BANK, cats: ['djur', 'mus'], rand: seeded(3) });
  assert.deepEqual(board.categories.slice(0, 2).map((c) => c.cat), ['djur', 'mus']);
  assert.deepEqual(makeBoard({ bank: BANK, cats: ['tom'], rand: seeded(3) }).missing, ['tom']);
  const only = makeBoard({ bank: BANK, tagFilter: ['ung', 'alla'], rand: seeded(4) }).board;
  assert.ok(boardIds(only).filter((id) => byId.get(id).kind === 'clue').every((id) => !byId.get(id).tags.includes('äldre')));
  const fn = makeBoard({ bank: BANK, tagFilter: (q) => q.cats.includes('geo') || q.kind !== 'clue', rand: seeded(4) }).board;
  assert.deepEqual(fn.categories.map((c) => c.cat), ['geo']);
  // Young and older end up roughly equal, though chance decides.
  for (let s = 1; s <= 20; s++) {
    const tags = boardIds(makeBoard({ bank: BANK, rand: seeded(s) }).board).map((id) => byId.get(id)).filter((q) => q.kind === 'clue').map((q) => q.tags[0]);
    const ung = tags.filter((t) => t === 'ung').length, äldre = tags.filter((t) => t === 'äldre').length;
    assert.ok(Math.abs(ung - äldre) <= 2, `ung ${ung}, äldre ${äldre}`);
  }
});

test('random board: similar categories do not end up on the same board, unless picked by hand', () => {
  const { OVERLAP } = require('../bank.js');
  const r = loadAll(ROOT);
  for (let seed = 1; seed <= 300; seed++) {
    const cats = makeBoard({ bank: r.bank, rand: seeded(seed) }).board.categories.map((c) => c.cat);
    assert.equal(cats.length, 6, `seed ${seed}`);
    for (const g of OVERLAP) assert.ok(cats.filter((c) => g.includes(c)).length <= 1, `seed ${seed}: ${cats}`);
  }
  // Picked categories may stand together, but chance doesn't add more from the same group.
  for (let seed = 1; seed <= 50; seed++) {
    const cats = makeBoard({ bank: r.bank, cats: ['film-tv', 'svensk-film-tv', 'europa'], rand: seeded(seed) }).board.categories.map((c) => c.cat);
    assert.deepEqual(cats.slice(0, 3), ['film-tv', 'svensk-film-tv', 'europa']);
    assert.ok(!cats.slice(3).some((c) => ['geografi', 'varlden', 'stader'].includes(c)), `seed ${seed}: ${cats}`);
  }
});

test(`random board: no questions from the last ${RECENT_ROUNDS} rounds`, () => {
  const H = createHistory();
  const a = makeBoard({ bank: BANK, rand: seeded(5), history: H.data() }).board;
  H.start(boardIds(a));
  const b = makeBoard({ bank: BANK, rand: seeded(6), history: H.data() }).board;
  const aClues = new Set(a.categories.flatMap((c) => c.clues));
  assert.ok(b.categories.flatMap((c) => c.clues).every((id) => !aClues.has(id)), 'inget från förra omgången');
  assert.notEqual(b.final, a.final, 'ny slutfråga när det finns fler');
  H.start(boardIds(b));
  // 70 questions and 60 used in the two latest rounds: only what is left can be used.
  const c = makeBoard({ bank: BANK, rand: seeded(7), history: H.data() }).board;
  const recent = new Set([...aClues, ...b.categories.flatMap((x) => x.clues)]);
  assert.ok(c.categories.length >= 1 && c.categories.length < 6, `${c.categories.length} kategorier`);
  assert.ok(c.categories.flatMap((x) => x.clues).every((id) => !recent.has(id)));
  // A third round later lets the questions from the first come back.
  H.start(boardIds(c));
  const d = makeBoard({ bank: BANK, rand: seeded(8), history: H.data() }).board;
  assert.ok(d.categories.flatMap((x) => x.clues).some((id) => aClues.has(id)));
});

test('random board: a thin bank gives as many categories as it can, an empty bank gives an error', () => {
  const thin = { cats: BANK.cats, questions: BANK.questions.filter((q) => q.kind !== 'clue' || ['geo', 'mus'].includes(q.cats[0])) };
  const { board } = makeBoard({ bank: thin, rand: seeded(9) });
  assert.deepEqual(board.categories.map((c) => c.cat).sort(), ['geo', 'mus']);
  const hole = { cats: BANK.cats, questions: thin.questions.filter((q) => !(q.cats[0] === 'mus' && q.level === 4)) };
  assert.deepEqual(makeBoard({ bank: hole, rand: seeded(9) }).board.categories.map((c) => c.cat), ['geo']);
  const none = makeBoard({ bank: { cats: BANK.cats, questions: BANK.questions.filter((q) => q.kind !== 'clue') }, rand: seeded(9) });
  assert.match(none.error, /räcker inte/);
  assert.match(none.error_en, /too small/);
  assert.match(makeBoard({ bank: { cats: BANK.cats, questions: BANK.questions.filter((q) => q.kind === 'clue') }, rand: seeded(9) }).error, /slutfråga/);
  // The statistics move a question to another level. With none left at level 1, Geografi can't be included.
  const stats = { 'geo-11': { asked: 3, correct: 0 }, 'geo-12': { asked: 3, correct: 0 } };
  assert.deepEqual(makeBoard({ bank: thin, rand: seeded(9), history: { round: 0, used: {}, stats } }).board.categories.map((c) => c.cat), ['mus']);
});

// A game with the test bank and an in-memory history.
function bankGame({ saved, same, bank = BANK, history = createHistory(), rand = seeded(11) } = {}) {
  const raw = [{ name: 'Kurerad', categories: ['geo', 'mus'].map((c) => ({ name: c, clues: [1, 2, 3, 4, 5].map((l) => `${c}-${l}1`) })), final: 'fin-1', tiebreak: ['tie-1'] }];
  let n = 0;
  const g = createGame({ boards: resolveBoards(raw, bank).boards, bank, history, rand, saved, same, randInt: () => 0, newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
  const S = g.state();
  if (!saved) { g.join('Anna'); g.join('Bert'); S.host = 'h'; }
  const run = (who, type, extra) => g.act(who, { type, seq: S.seq, ...extra });
  return { g, S, run, history };
}

test('seed: the same seed gives the same numbers, random round and doubles, another seed other numbers', () => {
  const take = (r, n) => Array.from({ length: n }, r);
  assert.deepEqual(take(seeded(12345), 20), take(seeded(12345), 20));
  assert.notDeepEqual(take(seeded(12345), 20), take(seeded(12346), 20));
  assert.ok(take(seeded(0), 1000).every((x) => x >= 0 && x < 1), '0 <= x < 1');
  assert.deepEqual(take(seeded(2 ** 32 + 7), 5), take(seeded(7), 5), 'fröet räknas som ett 32-bitars heltal');
  // As in server.js: rand and randInt share the same stream.
  const play = (seed) => {
    const rand = seeded(seed);
    const s = bankGame({ rand });
    s.g.act(TV, { type: 'random', seq: s.S.seq });
    const rnd = JSON.parse(JSON.stringify(s.S.rnd));
    let n = 0;
    const g = createGame({ boards: BOARDS, bank: BANK, rand, randInt: (k) => Math.floor(rand() * k), newId: () => `p${++n}`, isOnline: () => true, onChange: () => {} });
    g.join('Anna'); g.join('Bert'); g.state().host = 'h';
    g.act(TV, { type: 'start', seq: g.state().seq });
    return { rnd, doubles: g.state().doubles, turn: g.state().turn };
  };
  assert.deepEqual(play(99), play(99));
  assert.ok(play(99).rnd && play(99).doubles.length === 2);
  assert.ok([1, 2, 3, 4, 5].some((x) => JSON.stringify(play(x)) !== JSON.stringify(play(99))), 'andra frön ger något annat');
});

test('history: curated rounds are stamped, squares are counted and a reset keeps the statistics', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = bankGame();
  const H = s.history.data();
  assert.ok(s.run(TV, 'start'));
  assert.equal(H.round, 1);
  assert.equal(H.used['geo-11'], 1);
  assert.equal(H.used['fin-1'], 1);
  assert.equal(H.used['tie-1'], 1);
  assert.equal(Object.keys(H.used).length, 12);
  const [a, b] = s.S.players.map((p) => p.id);
  // Correct answer.
  s.run(HOST, 'select', { c: 0, r: 0 }); s.run(HOST, 'open'); t.mock.timers.tick(3000);
  press(t, s.g, a); s.run(HOST, 'judge', { ok: true });
  assert.deepEqual(H.stats['geo-11'], { asked: 1, correct: 1 });
  s.run(HOST, 'next');
  // Everyone answers wrong.
  s.run(HOST, 'select', { c: 0, r: 1 }); s.run(HOST, 'open'); t.mock.timers.tick(3000);
  press(t, s.g, a); s.run(HOST, 'judge', { ok: false }); t.mock.timers.tick(3000);
  press(t, s.g, b); s.run(HOST, 'judge', { ok: false });
  assert.equal(s.S.phase, 'reveal');
  assert.deepEqual(H.stats['geo-21'], { asked: 1, correct: 0 });
  s.run(HOST, 'next');
  // Time runs out.
  s.run(HOST, 'select', { c: 0, r: 2 }); s.run(HOST, 'open'); t.mock.timers.tick(3000 + OPEN_MS);
  assert.equal(s.S.clue.result, 'timeout');
  assert.deepEqual(H.stats['geo-31'], { asked: 1, correct: 0 });
  s.run(HOST, 'next');
  // Skipped before the buttons opened doesn't count.
  s.run(HOST, 'select', { c: 0, r: 3 }); s.run(HOST, 'reveal');
  assert.equal(H.stats['geo-41'], undefined);
  s.run(HOST, 'next');
  s.run(TV, 'finish');
  s.S.phase = 'end';
  s.run(TV, 'newgame');
  assert.ok(s.run(TV, 'unplay'));
  assert.equal(H.round, 0);
  assert.deepEqual(H.used, {});
  assert.deepEqual(H.stats['geo-11'], { asked: 1, correct: 1 }, 'statistiken är kvar');
  s.run(TV, 'start');
  assert.equal(s.history.data().round, 1);
  s.S.phase = 'lobby';
  assert.ok(s.run(TV, 'wipe'));
  assert.equal(s.history.data().round, 0);
  assert.deepEqual(s.history.data().used, {});
  assert.equal(s.history.data().stats['geo-21'].asked, 1);
});

test('the history is saved in a file of its own, readable only by the owner', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-hist-')), file = path.join(dir, 'history.json');
  assert.deepEqual(loadHistory(file), { v: 1, round: 0, used: {}, stats: {} });
  const H = createHistory({ save: (x) => saveHistory(file, x) });
  H.start(['a', 'b']);
  H.record('a', true);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(loadHistory(file), { v: 1, round: 1, used: { a: 1, b: 1 }, stats: { a: { asked: 1, correct: 1 } } });
  fs.writeFileSync(file, '{ trasig');
  assert.equal(loadHistory(file).round, 0, 'en trasig fil stoppar inte spelet');
  fs.writeFileSync(file, JSON.stringify({ round: 2, used: { a: 5, b: 2 }, stats: { a: { asked: 1, correct: 4 } } }));
  assert.deepEqual(loadHistory(file), { v: 1, round: 2, used: { b: 2 }, stats: {} }, 'orimliga värden tas bort');
});

test('random round in the lobby: chosen, started, stamped and resumed after a restart', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = bankGame();
  assert.ok(s.run(HOST, 'random'));
  let v = s.g.view(TV);
  assert.equal(v.boards.length, 2);
  assert.deepEqual(v.boards[1], { name: 'Slumpad omgång', name_en: 'Random round', played: false, random: true });
  assert.equal(v.pick, 1);
  assert.equal(s.g.view(P(s.S.players[0].id)).boards, undefined, 'spelarna får ingen lista');
  const first = s.S.rnd;
  assert.equal(first.categories.length, 6);
  // A new random round replaces the previous one.
  assert.ok(s.run(TV, 'random'));
  assert.notDeepEqual(s.S.rnd, first);
  assert.equal(s.g.view(TV).boards.length, 2);
  assert.ok(s.run(TV, 'pick', { b: 0 }));
  assert.ok(s.run(TV, 'pick', { b: 1 }));
  assert.equal(s.run(TV, 'pick', { b: 2 }), false);
  assert.ok(s.run(TV, 'start'));
  const H = s.history.data();
  assert.equal(H.round, 1);
  assert.deepEqual(Object.keys(H.used).sort(), boardIds(s.S.rnd).sort());
  // Play a cell.
  assert.ok(s.run(HOST, 'select', { c: 2, r: 4 }));
  const want = byId.get(s.S.rnd.categories[2].clues[4]);
  const hv = s.g.view(HOST);
  assert.equal(hv.clue.q, want.q);
  assert.equal(hv.clue.cat, BANK.cats[s.S.rnd.categories[2].cat].sv);
  assert.equal(hv.clue.value, 500);
  const pv = s.g.view(P(s.S.players[0].id));
  assert.equal(pv.clue.q, undefined); assert.equal(pv.clue.a, undefined);
  assert.ok(!JSON.stringify(pv).includes(want.a), 'svaret läcker inte till spelaren');
  // Restart in the middle of the cell: the same board and the same question, from the bank.
  const saved = JSON.parse(JSON.stringify(s.S));
  const r = bankGame({ saved, history: s.history });
  assert.equal(r.S.phase, 'clue');
  assert.equal(r.g.view(HOST).clue.q, want.q);
  assert.deepEqual(r.g.view(TV).cats, s.g.view(TV).cats);
  assert.equal(r.g.view(TV).round, 'Slumpad omgång');
  // The final question and the tiebreaker also come from the random board.
  r.S.clue = null; r.S.phase = 'board';
  assert.ok(r.run(TV, 'finish'));
  assert.equal(r.g.view(HOST).fin.q, byId.get(r.S.rnd.final).q);
  // The played random round is marked as played, and a new random round removes the mark.
  r.S.phase = 'end';
  assert.ok(r.run(TV, 'newgame'));
  v = r.g.view(TV);
  assert.equal(v.boards[1].played, true);
  assert.equal(v.pick, 0, 'nytt spel väljer första ospelade kurerade omgången');
  assert.ok(r.run(TV, 'random'));
  assert.equal(r.g.view(TV).boards[1].played, false);
  const again = new Set(boardIds(r.S.rnd).filter((id) => byId.get(id).kind === 'clue'));
  assert.ok(saved.rnd.categories.flatMap((c) => c.clues).every((id) => !again.has(id)), 'nya rutor efter förra omgången');
  // Starting over completely removes the random round.
  assert.ok(r.run(TV, 'wipe'));
  assert.equal(r.S.rnd, null);
  assert.equal(r.g.view(TV).boards.length, 1);
});

test('random round: a thin bank gives fewer categories, running out of questions gives a message, unknown ids in a saved game disappear', () => {
  const s = bankGame({ bank: { cats: BANK.cats, questions: BANK.questions.filter((q) => q.kind !== 'clue' || ['geo', 'mus'].includes(q.cats[0])) } });
  assert.ok(s.run(TV, 'random'));
  assert.equal(s.S.rnd.categories.length, 2);
  // A saved random round with an id no longer in the bank is repaired: the cell is replaced with another at the same level in the same category.
  const saved = clone(s.S);
  const lost = saved.rnd.categories[0].clues[0];
  saved.rnd.categories[0].clues[0] = 'borta-1';
  const r = bankGame({ saved });
  const fixed = r.S.rnd.categories[0].clues[0];
  assert.notEqual(fixed, 'borta-1');
  assert.equal(byId.get(fixed).level, 1);
  assert.ok(byId.get(fixed).cats.includes(saved.rnd.categories[0].cat), `${fixed} i samma kategori`);
  assert.ok(!boardIds(r.S.rnd).filter((x) => x !== fixed).includes(fixed), 'ingen dubblett');
  assert.ok(byId.has(lost));
  assert.equal(r.g.view(TV).boards.length, 2);
  // If it can't be repaired it disappears, and the curated one is picked.
  const none = clone(s.S);
  none.rnd.categories.forEach((c) => { c.clues[4] = 'borta-5'; });
  const noTop = { cats: BANK.cats, questions: BANK.questions.filter((q) => q.kind !== 'clue' || q.level < 5) };
  const gone = createGame({ boards: BOARDS, bank: noTop, saved: none, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  assert.equal(gone.state().rnd, null);
  assert.ok(gone.state().board < BOARDS.length);
  assert.equal(gone.view(TV).boards.length, BOARDS.length);
  // The bank has only the curated round's questions. After it, everything has been used recently.
  const only = { cats: BANK.cats, questions: BANK.questions.filter((q) => /^(geo|mus)-\d1$|^fin-1$|^tie-1$/.test(q.id)) };
  const t = bankGame({ bank: only });
  t.run(TV, 'start');
  t.S.phase = 'lobby';
  assert.ok(t.run(TV, 'random'));
  assert.equal(t.S.rnd, null);
  assert.match(t.g.view(TV).notice.error, /räcker inte/);
  assert.match(t.g.view(HOST).notice.error_en, /too small/);
  assert.equal(t.g.view(P(t.S.players[0].id)).notice, undefined, 'spelarna får inget');
  assert.ok(t.run(TV, 'pick', { b: 0 }));
  assert.equal(t.g.view(TV).notice, undefined);
  // Randomising and starting only work in the lobby.
  t.run(TV, 'start');
  assert.equal(t.run(TV, 'random'), false);
});

// ---------- Phase (b): own questions and the category picker ----------
const { normalizeOwn, upsertOwn, deleteOwn, sameAnswer, loadOwn, saveOwn, MAX_OWN } = require('../egna.js');
const { catCounts, pickFilter } = require('../bank.js');
const { PICKED_NAME } = require('../game.js');
// Ids that count up, so the tests know which id a new question gets.
const ider = () => { let n = 0; return () => `egen-t${++n}`; };
const OWN_OPTS = () => ({ cats: BANK.cats, base: BANK.questions, newId: ider() });
const GOOD = { cats: ['geo'], level: 2, tag: 'ung', q: '  Vilken  färg har\u0007 himlen? ', a: 'Blå', accept: 'blått, ljusblå ,, ', fact: 'Ljuset sprids.', q_en: 'What colour is the sky?', a_en: 'Blue' };

test('own questions: a good question gets the tag egen, an id and cleaned text', () => {
  const r = normalizeOwn(GOOD, { ...OWN_OPTS(), own: [] });
  assert.equal(r.error, undefined, r.error);
  assert.deepEqual(r.question, { id: 'egen-t1', kind: 'clue', cats: ['geo'], tags: ['ung', 'egen'], level: 2, q: 'Vilken färg har himlen?', a: 'Blå',
    fact: 'Ljuset sprids.', q_en: 'What colour is the sky?', a_en: 'Blue', accept: ['blått', 'ljusblå'] });
  assert.equal(r.question.src, undefined, 'src behövs inte för egna frågor');
  assert.equal(checkBank({ cats: BANK.cats, questions: [...BANK.questions, r.question] }), null);
  // Final question: no level, but its own heading. The heading on a regular question isn't kept.
  const f = normalizeOwn({ kind: 'final', cats: ['his', 'geo'], q: 'Q', a: 'A', level: 3, cat: 'Rubrik', cat_en: 'Heading', src: 'https://example.org/a https://example.org/b' }, { ...OWN_OPTS(), own: [] }).question;
  assert.equal(f.level, undefined);
  assert.deepEqual([f.cat, f.cat_en, f.tags, f.src], ['Rubrik', 'Heading', ['alla', 'egen'], ['https://example.org/a', 'https://example.org/b']]);
  assert.equal(normalizeOwn({ cats: ['geo'], level: '4', q: 'Q', a: 'A', cat: 'X' }, { ...OWN_OPTS(), own: [] }).question.cat, undefined);
  assert.equal(normalizeOwn({ cats: ['geo'], level: '4', q: 'Q', a: 'A' }, { ...OWN_OPTS(), own: [] }).question.level, 4);
});

test('own questions: bad fields are refused with errors in both languages', () => {
  const opts = { ...OWN_OPTS(), own: [] };
  const no = (fix, re) => {
    const r = normalizeOwn(typeof fix === 'function' ? fix({ ...GOOD }) : fix, opts);
    assert.ok(r.error && r.error_en, JSON.stringify(r));
    assert.match(r.error, re);
  };
  no(null, /objekt/);
  no([GOOD], /objekt/);
  no((x) => ({ ...x, q: '   ' }), /både frågan och svaret/);
  no((x) => ({ ...x, a: undefined }), /både frågan och svaret/);
  no((x) => ({ ...x, q: 5 }), /Frågan ska vara text/);
  no((x) => ({ ...x, cats: [] }), /kategorier/);
  no((x) => ({ ...x, cats: ['finns-inte'] }), /kategorier/);
  no((x) => ({ ...x, cats: ['geo', 'geo'] }), /kategorier/);
  no((x) => ({ ...x, cats: ['geo', 'mus', 'his', 'film', 'mat', 'sport'] }), /1 till 5/);
  no((x) => ({ ...x, level: 0 }), /nivå 1 till 5/);
  no((x) => ({ ...x, level: 6 }), /nivå 1 till 5/);
  no((x) => ({ ...x, level: 2.5 }), /nivå 1 till 5/);
  no((x) => ({ ...x, kind: 'bonus' }), /vanlig fråga/);
  no((x) => ({ ...x, tag: 'barn' }), /Publiken/);
  no((x) => ({ ...x, tags: ['alla'] }), /Okänt fält: tags/);
  no((x) => ({ ...x, src: 'javascript:alert(1)' }), /Källan/);
  no((x) => ({ ...x, src: ['https://a.se', 3] }), /Källan/);
  no((x) => ({ ...x, q: 'x'.repeat(301) }), /högst 300 tecken/);
  no((x) => ({ ...x, a_en: 'x'.repeat(121) }), /engelska svaret får vara högst 120/);
  no((x) => ({ ...x, accept: Array.from({ length: 13 }, (_, i) => `svar ${i}`) }), /Högst 12 godtagna/);
  no((x) => ({ ...x, accept: { a: 1 } }), /Godtagna svar/);
  no((x) => ({ ...x, kind: 'final', cat_en: 'Only English' }), /svenska rubriken/);
  no((x) => ({ ...x, id: 'egen-finns-inte' }), /finns inte längre/);
  no((x) => ({ ...x, id: 'geo-11' }), /finns inte längre/, 'en fråga ur bank/*.js går inte att ändra');
});

test('own questions: unique ids, edit, delete, cap and a warning for the same answer', () => {
  // newId that first gives an id that already exists.
  const ids = ['geo-11', 'egen-a', 'egen-a', 'egen-b'];
  const opts = { cats: BANK.cats, base: BANK.questions, newId: () => ids.shift() };
  let r = upsertOwn([], GOOD, opts);
  assert.equal(r.question.id, 'egen-a');
  let own = r.own;
  r = upsertOwn(own, { ...GOOD, a: 'Röd' }, opts);
  assert.equal(r.question.id, 'egen-b', 'ett id som redan används ges aldrig igen');
  own = r.own;
  assert.equal(own.length, 2);
  // Edit: the same id, new fields, no new questions.
  r = upsertOwn(own, { id: 'egen-a', cats: ['mus'], level: 5, tag: 'äldre', q: 'Ny fråga', a: 'geo SVAR 11' }, opts);
  assert.equal(r.own.length, 2);
  assert.deepEqual(r.own[0], { id: 'egen-a', kind: 'clue', cats: ['mus'], tags: ['äldre', 'egen'], level: 5, q: 'Ny fråga', a: 'geo SVAR 11' });
  assert.deepEqual(r.same, ['geo-11'], 'samma svar som i banken, oavsett stora och små bokstäver');
  own = r.own;
  assert.deepEqual(sameAnswer({ id: 'x', a: 'röd' }, own), ['egen-b']);
  assert.deepEqual(sameAnswer({ id: 'egen-b', a: 'Röd' }, own), [], 'frågan själv räknas inte');
  // Delete.
  assert.match(deleteOwn(own, 'egen-zzz').error, /finns inte/);
  assert.deepEqual(deleteOwn(own, 'egen-a').own.map((q) => q.id), ['egen-b']);
  // The cap: no more new ones, but editing works.
  const full = Array.from({ length: MAX_OWN }, (_, i) => ({ id: `egen-f${i}`, kind: 'clue', cats: ['geo'], tags: ['alla', 'egen'], level: 1, q: 'q', a: `a${i}` }));
  assert.match(upsertOwn(full, GOOD, OWN_OPTS()).error, new RegExp(`högst ${MAX_OWN}`));
  assert.equal(upsertOwn(full, { ...GOOD, id: 'egen-f7' }, OWN_OPTS()).question.id, 'egen-f7');
});

test('own questions: the file is JSON readable only by the owner, and is loaded with the bank', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-egna-')), file = path.join(dir, 'egna.json');
  const opts = { cats: BANK.cats, base: BANK.questions };
  assert.deepEqual(loadOwn(file, opts), { own: [], cats: [] }, 'ingen fil, inga egna frågor');
  const own = upsertOwn([], GOOD, OWN_OPTS()).own;
  saveOwn(file, own);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(!fs.existsSync(`${file}.tmp`));
  assert.deepEqual(loadOwn(file, opts), { own, cats: [] });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { v: 2, categories: [], questions: own });
  fs.writeFileSync(file, '{ trasig');
  assert.match(loadOwn(file, opts).error, /inte giltig JSON/);
  fs.writeFileSync(file, JSON.stringify({ questions: [{ ...own[0], tags: ['alla'] }] }));
  assert.match(loadOwn(file, opts).error, /taggen egen/);
  fs.writeFileSync(file, JSON.stringify({ questions: [{ ...own[0], id: 'geo-11' }] }));
  assert.match(loadOwn(file, opts).error, /id finns redan/);
  fs.writeFileSync(file, 'module.exports = []');
  assert.match(loadOwn(file, opts).error, /JSON/, 'filen körs aldrig som kod');
  // loadAll reads own questions only when the file is given.
  saveOwn(file, [{ ...own[0], cats: ['geografi'] }]);
  const r = loadAll(ROOT, { egnaFile: file });
  assert.equal(r.error, undefined);
  assert.equal(r.own.length, 1);
  assert.equal(r.bank.questions.length, r.base.length + 1);
  assert.equal(r.bank.questions.at(-1).id, own[0].id);
  assert.equal(loadAll(ROOT).bank.questions.length, r.base.length);
});

// The test bank plus own questions: geo at all levels and mus at levels 1 to 4.
function ownBank() {
  let own = [];
  const opts = OWN_OPTS();
  for (const [c, levels] of [['geo', [1, 2, 3, 4, 5]], ['mus', [1, 2, 3, 4]]]) {
    for (const level of levels) {
      const r = upsertOwn(own, { cats: [c], level, tag: 'alla', q: `egen ${c} ${level}`, a: `eget svar ${c} ${level}` }, opts);
      assert.equal(r.error, undefined, r.error);
      own = r.own;
    }
  }
  return { cats: BANK.cats, questions: [...BANK.questions, ...own], own };
}
const cluesOf = (rnd) => rnd.categories.flatMap((c) => c.clues);

test('category picker: chosen categories in order, fill the rest and filters', () => {
  const bank = ownBank(), s = bankGame({ bank });
  // Only the picked categories, in the order they were picked. The round becomes the picked one in the lobby.
  assert.ok(s.run(TV, 'build', { cats: ['sport', 'mus', 'his'] }));
  assert.deepEqual(s.S.rnd.categories.map((c) => c.cat), ['sport', 'mus', 'his']);
  assert.equal(s.S.rnd.name, PICKED_NAME.name);
  let v = s.g.view(TV);
  assert.equal(v.pick, 1);
  assert.deepEqual(v.boards[1], { name: 'Vald omgång', name_en: 'Custom round', played: false, random: true });
  assert.deepEqual(v.cats, ['Sport', 'Musik', 'Historia']);
  for (const [i, c] of s.S.rnd.categories.entries()) c.clues.forEach((id, r) => {
    const q = bank.questions.find((x) => x.id === id);
    assert.ok(q.cats.includes(c.cat) && q.level === r + 1, `${id} i ${c.cat} nivå ${r + 1} (kategori ${i})`);
  });
  // Randomise the rest: the picked ones first, then random ones up to six.
  assert.ok(s.run(HOST, 'build', { cats: ['film'], rest: true }));
  assert.equal(s.S.rnd.categories.length, 6);
  assert.equal(s.S.rnd.categories[0].cat, 'film');
  assert.equal(new Set(s.S.rnd.categories.map((c) => c.cat)).size, 6);
  assert.ok(s.run(TV, 'build', { cats: [], rest: true }));
  assert.equal(s.S.rnd.categories.length, 6);
  // Only own questions: all cells are own. The final question comes from the bank when there is no own one.
  assert.ok(s.run(TV, 'build', { cats: ['geo'], own: true }));
  assert.ok(cluesOf(s.S.rnd).every((id) => /^egen-/.test(id)), cluesOf(s.S.rnd).join());
  assert.ok(bank.questions.some((q) => q.id === s.S.rnd.final && q.kind === 'final'));
  // With the filter and "Slumpa resten" only geo is left, since mus lacks an own 500 question.
  assert.ok(s.run(TV, 'build', { cats: [], own: true, rest: true }));
  assert.deepEqual(s.S.rnd.categories.map((c) => c.cat), ['geo']);
  // The audience filter: younger plus everyone, never older.
  assert.ok(s.run(TV, 'build', { cats: ['geo', 'his', 'film'], aud: 'ung' }));
  assert.ok(cluesOf(s.S.rnd).every((id) => !bank.questions.find((q) => q.id === id).tags.includes('äldre')));
  assert.ok(s.run(TV, 'build', { cats: ['geo'], aud: 'alla' }));
  assert.ok(cluesOf(s.S.rnd).every((id) => bank.questions.find((q) => q.id === id).tags.includes('alla')));
  // The counts for the picker: per filter and level.
  const n = Object.fromEntries(catCounts({ bank, history: s.history.data() }).map((c) => [c.id, c.n]));
  assert.deepEqual(n.geo['|1'], [1, 1, 1, 1, 1]);
  assert.deepEqual(n.mus['|1'], [1, 1, 1, 1, 0]);
  assert.deepEqual(n.tom['|0'], [0, 0, 0, 0, 0]);
  assert.deepEqual(n.geo['|0'], [3, 3, 3, 3, 3]);
  assert.ok(pickFilter({ aud: 'äldre' })({ tags: ['alla'] }) && !pickFilter({ aud: 'äldre' })({ tags: ['ung'] }) && !pickFilter({ own: true })({ tags: ['alla'] }));
  // The picked round starts like any round and is stamped in the history.
  assert.ok(s.run(TV, 'start'));
  assert.equal(s.g.view(TV).round, 'Vald omgång');
  assert.deepEqual(Object.keys(s.history.data().used).sort(), boardIds(s.S.rnd).sort());
});

test('category picker: a category that cannot be filled gives a clear message and no round', () => {
  const bank = ownBank(), s = bankGame({ bank });
  assert.ok(s.run(TV, 'build', { cats: ['geo', 'tom'] }));
  assert.equal(s.S.rnd, null);
  let v = s.g.view(TV);
  assert.equal(v.notice.error, 'Det gick inte att fylla Tom kategori (saknar 100, 200, 300, 400, 500). Välj en annan kategori eller ändra filtret.');
  assert.match(v.notice.error_en, /^Could not fill Empty category \(missing 100, 200, 300, 400, 500\)/);
  assert.equal(v.notice.missing, undefined, 'bara texten till TV:n och värden');
  assert.equal(s.g.view(P(s.S.players[0].id)).notice, undefined);
  // With the "Bara egna frågor" filter, mus lacks a 500.
  assert.ok(s.run(TV, 'build', { cats: ['mus', 'geo'], own: true }));
  assert.match(s.g.view(HOST).notice.error, /Musik \(saknar 500\)/);
  assert.deepEqual(s.S.notice.missing, [{ cat: 'mus', levels: [5] }]);
  assert.equal(s.S.rnd, null);
  // With "Slumpa resten" no round is created either, when a picked one can't be filled.
  assert.ok(s.run(TV, 'build', { cats: ['tom'], rest: true }));
  assert.equal(s.S.rnd, null);
  // A successful round removes the message.
  assert.ok(s.run(TV, 'build', { cats: ['mus'] }));
  assert.equal(s.g.view(TV).notice, undefined);
  // Invalid: too many, unknown, duplicates, wrong types, no category without "Slumpa resten", players, wrong state.
  for (const bad of [{ cats: ['geo', 'mus', 'his', 'film', 'mat', 'sport', 'djur'] }, { cats: ['nej'] }, { cats: ['geo', 'geo'] }, { cats: 'geo' },
    { cats: [] }, { cats: ['geo'], rest: 'ja' }, { cats: ['geo'], own: 1 }, { cats: ['geo'], aud: 'barn' }, { cats: [7] }]) {
    assert.equal(s.run(TV, 'build', bad), false, JSON.stringify(bad));
  }
  assert.equal(s.run(P(s.S.players[0].id), 'build', { cats: ['geo'] }), false);
  assert.ok(s.run(TV, 'start'));
  assert.equal(s.run(TV, 'build', { cats: ['geo'] }), false, 'bara i lobbyn');
});

test('a deleted own question in a saved round is replaced, and the game does not crash', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const bank = ownBank(), s = bankGame({ bank });
  // Two own 300 questions in geo, so one can replace the other.
  const extra = upsertOwn(bank.own, { cats: ['geo'], level: 3, tag: 'alla', q: 'egen geo 3b', a: 'eget svar 3b' }, OWN_OPTS()).question;
  bank.questions.push(extra);
  assert.ok(s.run(TV, 'build', { cats: ['geo'], own: true }));
  const gone = s.S.rnd.categories[0].clues[2], other = [bank.own.find((q) => q.cats[0] === 'geo' && q.level === 3).id, extra.id].find((id) => id !== gone);
  // Removed from the bank while the server runs, in the lobby.
  bank.questions.splice(bank.questions.findIndex((q) => q.id === gone), 1);
  assert.ok(s.g.bankChanged());
  assert.equal(s.S.rnd.categories[0].clues[2], other, 'ersatt med den andra egna 300-frågan i geo');
  assert.equal(s.S.board, 1, 'omgången är fortfarande vald');
  // Start, play the cell, delete another question mid-game: the cell is replaced with another 300 question, the board stays.
  assert.ok(s.run(TV, 'start'));
  assert.ok(s.run(HOST, 'select', { c: 0, r: 0 }));
  bank.questions.splice(bank.questions.findIndex((q) => q.id === other), 1);
  assert.ok(s.g.bankChanged());
  assert.equal(s.S.phase, 'clue');
  const now = s.S.rnd.categories[0].clues[2];
  assert.ok(now !== other && bank.questions.find((q) => q.id === now).level === 3, `${now} är en 300-fråga`);
  assert.equal(s.g.view(HOST).cats.length, 1);
  // Restart with a saved round where a question is missing: no crash, the question is replaced.
  const saved = clone(s.S);
  saved.rnd.categories[0].clues[4] = 'egen-borttagen';
  const r = bankGame({ saved, bank, history: s.history });
  assert.equal(r.S.phase, 'clue');
  assert.notEqual(r.S.rnd.categories[0].clues[4], 'egen-borttagen');
  assert.equal(r.g.view(HOST).clue.q, s.g.view(HOST).clue.q);
  // If the category can't be repaired mid-game, the game restarts in the lobby with the players kept.
  const lost = clone(s.S);
  lost.rnd.categories[0].clues[4] = 'egen-borttagen';
  lost.board = BOARDS.length;
  const noTop = { cats: BANK.cats, questions: bank.questions.filter((q) => q.kind !== 'clue' || q.level < 5) };
  const u = { g: createGame({ boards: BOARDS, bank: noTop, saved: lost, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} }) };
  u.S = u.g.state();
  assert.equal(u.S.phase, 'lobby');
  assert.equal(u.S.rnd, null);
  assert.equal(u.S.clue, null);
  assert.equal(u.S.board, 0);
  assert.equal(u.S.players.length, 2);
  assert.ok(u.S.players.every((p) => p.score === 0));
  assert.doesNotThrow(() => { u.g.view(TV); u.g.view(HOST); });
});

// ---------- Own categories ----------
const { catMap, normalizeCat, upsertCat, deleteCat, MAX_OWN_CATS, MAX_CAT_NAME } = require('../egna.js');
const { OWN_FILE } = require('../bank.js');
const katIds = () => { let n = 0; return () => `egen-kat-${(++n).toString(16).padStart(2, '0')}`; };
const KAT_OPTS = () => ({ base: BANK.cats, newId: katIds() });

test('own categories: names are cleaned, English is optional, duplicates of bank and own names are refused, and the cap applies', () => {
  let r = upsertCat([], { sv: '  Kategori\u0007  A\toch B ', en: 'Category A & B' }, KAT_OPTS());
  assert.equal(r.error, undefined, r.error);
  assert.deepEqual(r.category, { id: 'egen-kat-01', sv: 'Kategori A och B', en: 'Category A & B' });
  let list = r.cats;
  r = upsertCat(list, { sv: 'Kategori B', en: '  ' }, { ...KAT_OPTS(), newId: () => 'egen-kat-02' });
  assert.deepEqual(r.category, { id: 'egen-kat-02', sv: 'Kategori B' }, 'tom engelska sparas inte');
  list = r.cats;
  // In the game a category without English gets the Swedish name, and own ones are marked.
  const cats = catMap(BANK.cats, list);
  assert.deepEqual(cats['egen-kat-02'], { sv: 'Kategori B', en: 'Kategori B', own: true });
  assert.deepEqual(cats.geo, BANK.cats.geo);
  assert.equal(BANK.cats['egen-kat-02'], undefined, 'bankens kategorier ändras inte');
  const no = (input, re, l = list, opts = KAT_OPTS()) => {
    const x = upsertCat(l, input, opts);
    assert.ok(x.error && x.error_en, JSON.stringify(x));
    assert.match(x.error, re);
  };
  no({ sv: '   ' }, /Skriv ett namn/);
  no({}, /Skriv ett namn/);
  no({ sv: 5 }, /ska vara text/);
  no({ sv: 'OK', en: ['x'] }, /ska vara text/);
  no({ sv: 'x'.repeat(MAX_CAT_NAME + 1) }, /högst 40 tecken/);
  no({ sv: 'OK', en: 'x'.repeat(MAX_CAT_NAME + 1) }, /högst 40 tecken/);
  assert.equal(upsertCat([], { sv: 'å'.repeat(MAX_CAT_NAME) }, KAT_OPTS()).category.sv.length, MAX_CAT_NAME);
  // The same name as a category in the bank, in Swedish or English, regardless of case.
  no({ sv: 'GEOGRAFI' }, /redan en kategori som heter GEOGRAFI/);
  no({ sv: 'geography' }, /redan en kategori/);
  no({ sv: 'Ny', en: 'music' }, /redan en kategori som heter music/);
  // The same name as another own category.
  no({ sv: 'kategori a OCH b' }, /redan en kategori/);
  no({ sv: 'Annat', en: 'CATEGORY A & B' }, /redan en kategori/);
  no({ sv: 'kategori b' }, /redan en kategori/, list, KAT_OPTS());
  no({ id: 'egen-kat-01', sv: 'Kategori B' }, /redan en kategori/);
  // Rename: the same id, and its own old name doesn't count as a duplicate.
  r = upsertCat(list, { id: 'egen-kat-01', sv: 'kategori a och b', en: 'Category' }, KAT_OPTS());
  assert.deepEqual(r.cats.map((c) => c.id), ['egen-kat-01', 'egen-kat-02']);
  assert.deepEqual(r.cats[0], { id: 'egen-kat-01', sv: 'kategori a och b', en: 'Category' });
  // Wrong fields, unknown id, and an id that can't be created.
  no({ sv: 'X', tags: [] }, /Okänt fält: tags/);
  no(null, /objekt/);
  no({ id: 'egen-kat-ff', sv: 'X' }, /finns inte längre/);
  no({ id: 'geo', sv: 'X' }, /finns inte längre/, list, KAT_OPTS());
  no({ sv: 'X' }, /Kunde inte skapa ett id/, list, { base: BANK.cats, newId: () => 'kat-1' });
  no({ sv: 'X' }, /Kunde inte skapa ett id/, list, { base: BANK.cats, newId: () => 'egen-kat-01' });
  const ids = ['egen-kat-01', 'egen-kat-02', 'egen-kat-0a'];
  assert.equal(upsertCat(list, { sv: 'X' }, { base: BANK.cats, newId: () => ids.shift() }).category.id, 'egen-kat-0a', 'ett id som finns ges aldrig igen');
  // The cap: no more new ones, but renaming works.
  const full = Array.from({ length: MAX_OWN_CATS }, (_, i) => ({ id: `egen-kat-${i.toString(16)}a`, sv: `Kategori ${i}` }));
  no({ sv: 'En till' }, new RegExp(`högst ${MAX_OWN_CATS}`), full);
  assert.equal(upsertCat(full, { id: full[7].id, sv: 'Nytt namn' }, KAT_OPTS()).category.sv, 'Nytt namn');
});

// The test bank with an own category that has an own question at each level, and one that lacks 500.
function katBank() {
  let list = [], own = [];
  const ko = KAT_OPTS();
  list = upsertCat(list, { sv: 'Kategori A', en: 'Category A' }, ko).cats;
  list = upsertCat(list, { sv: 'Halvkategori' }, ko).cats;
  const [fam, half] = list;
  const qo = { cats: catMap(BANK.cats, list), base: BANK.questions, newId: ider() };
  for (const [c, levels] of [[fam.id, [1, 2, 3, 4, 5]], [half.id, [1, 2, 3, 4]]]) {
    for (const level of levels) {
      const r = upsertOwn(own, { cats: [c], level, tag: 'alla', q: `fråga ${c} ${level}`, a: `svar ${c} ${level}` }, qo);
      assert.equal(r.error, undefined, r.error);
      own = r.own;
    }
  }
  return { bank: { cats: qo.cats, questions: [...BANK.questions, ...own] }, list, own, fam, half, qo };
}

test('own categories: an own question may use own and bank categories, but bank/*.js may never use own ones', () => {
  const K = katBank();
  const r = upsertOwn(K.own, { cats: [K.fam.id, 'geo'], level: 3, q: 'Vilken testfråga är det här?', a: 'Testsvar tre' }, K.qo);
  assert.equal(r.error, undefined, r.error);
  assert.deepEqual(r.question.cats, [K.fam.id, 'geo']);
  // Without the own categories it isn't available to pick.
  assert.match(normalizeOwn({ cats: [K.fam.id], level: 1, q: 'Q', a: 'A' }, { ...OWN_OPTS(), own: [] }).error, /kategorier ur listan/);
  // checkBank: a question from bank/*.js with an own category is an error, even with the category in the list. From egna.json it works.
  const bankQ = { id: 'geo-99', kind: 'clue', cats: ['geo', K.fam.id], tags: ['alla'], level: 1, q: 'Q', a: 'A', src: 'https://example.org/' };
  assert.match(checkBank({ cats: K.bank.cats, questions: [bankQ], files: ['bank/ny.js'] }), /bank\/ny\.js, geo-99: "egen-kat-01" är en egen kategori/);
  assert.match(checkBank({ cats: K.bank.cats, questions: [{ ...bankQ, tags: ['alla', 'egen'] }] }), /egen kategori/, 'taggen egen räcker inte');
  assert.equal(checkBank({ cats: K.bank.cats, questions: [bankQ], files: [OWN_FILE] }), null);
  assert.match(checkBank({ cats: BANK.cats, questions: [bankQ], files: [OWN_FILE] }), /finns inte i de egna kategorierna/);
  // loadAll: a file in bank/ that uses an own category stops the server, even when the category exists in egna.json.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-kat-'));
  fs.mkdirSync(path.join(dir, 'bank'));
  fs.writeFileSync(path.join(dir, 'bank', 'categories.js'), "module.exports = { geo: { sv: 'Geografi', en: 'Geography' } };\n");
  fs.writeFileSync(path.join(dir, 'bank', 'a.js'), `module.exports = ${JSON.stringify([{ ...bankQ, cats: ['egen-kat-ab'] }])};\n`);
  fs.writeFileSync(path.join(dir, 'questions.js'), 'module.exports = [];\n');
  const egna = path.join(dir, 'egna.json');
  saveOwn(egna, [], [{ id: 'egen-kat-ab', sv: 'Kategori A' }]);
  assert.match(loadAll(dir, { egnaFile: egna }).error, /bank\/a\.js, geo-99: kategorin "egen-kat-ab" finns inte i de egna kategorierna/);
  // And bank/categories.js must not take an id reserved for own categories. A new folder, since require remembers the files.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-kat-'));
  fs.mkdirSync(path.join(dir2, 'bank'));
  fs.writeFileSync(path.join(dir2, 'bank', 'a.js'), `module.exports = ${JSON.stringify([{ ...bankQ, cats: ['geo'] }])};\n`);
  fs.writeFileSync(path.join(dir2, 'bank', 'categories.js'), "module.exports = { geo: { sv: 'Geografi', en: 'Geography' }, 'egen-kat-cd': { sv: 'X', en: 'X' } };\n");
  fs.writeFileSync(path.join(dir2, 'questions.js'), 'module.exports = [];\n');
  assert.match(loadAll(dir2, { egnaFile: egna }).error, /egen-kat-cd.*egna kategorier/);
});

test('own categories: deletion is refused while a question uses it, and a v1 file is read and saved as v2', () => {
  const K = katBank();
  let r = deleteCat(K.list, K.fam.id, K.own);
  assert.match(r.error, /används av 5 frågor\. Flytta dem till en annan kategori eller ta bort dem först/);
  assert.match(r.error_en, /used by 5 questions/);
  // Move the questions to a category in the bank: then it works.
  let own = K.own;
  for (const q of own.filter((x) => x.cats.includes(K.fam.id))) own = upsertOwn(own, { id: q.id, cats: ['geo'], level: q.level, q: q.q, a: q.a }, { ...K.qo }).own;
  r = deleteCat(K.list, K.fam.id, own.slice(0, 4));
  assert.equal(r.error, undefined);
  assert.deepEqual(r.cats.map((c) => c.id), [K.half.id]);
  assert.match(deleteCat(K.list, 'egen-kat-ff', own).error, /finns inte längre/);
  assert.match(deleteCat(K.list, K.half.id, [{ cats: [K.half.id] }]).error, /används av 1 fråga\. Flytta den/);
  // v1: only questions. Read with an empty list of categories, and then saved as v2.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-kat-')), file = path.join(dir, 'egna.json');
  const v1 = upsertOwn([], GOOD, { ...OWN_OPTS(), newId: () => 'egen-v1' }).own;
  fs.writeFileSync(file, JSON.stringify({ v: 1, questions: v1 }));
  const opts = { cats: BANK.cats, base: BANK.questions };
  assert.deepEqual(loadOwn(file, opts), { own: v1, cats: [] });
  fs.writeFileSync(file, JSON.stringify(v1));
  assert.deepEqual(loadOwn(file, opts), { own: v1, cats: [] }, 'en ren lista går också');
  saveOwn(file, [...v1, ...K.own], K.list);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { v: 2, categories: K.list, questions: [...v1, ...K.own] });
  assert.deepEqual(loadOwn(file, opts), { own: [...v1, ...K.own], cats: K.list });
  // Broken categories in the file.
  const bad = (categories, questions, re) => {
    fs.writeFileSync(file, JSON.stringify({ v: 2, categories, questions }));
    assert.match(loadOwn(file, opts).error, re);
  };
  bad({}, [], /categories ska vara en lista/);
  bad([{ id: 'kat-1', sv: 'X' }], [], /kategori nummer 1: id ska vara egen-kat-/);
  bad([{ id: 'egen-kat-01', sv: 'X' }, { id: 'egen-kat-01', sv: 'Y' }], [], /kategori nummer 2: id egen-kat-01 finns redan/);
  bad([{ id: 'egen-kat-01', sv: 'Musik' }], [], /redan en kategori som heter Musik/);
  bad([{ id: 'egen-kat-01', sv: 'X' }, { id: 'egen-kat-02', sv: 'x' }], [], /kategori nummer 2: Det finns redan/);
  bad([{ id: 'egen-kat-01', sv: '' }], [], /Skriv ett namn/);
  bad([{ id: 'egen-kat-01', sv: 'X', farg: 'röd' }], [], /Okänt fält: farg/);
  bad(Array.from({ length: MAX_OWN_CATS + 1 }, (_, i) => ({ id: `egen-kat-${i.toString(16)}a`, sv: `K${i}` })), [], /fler än 200 egna kategorier/);
  bad([], K.own, /kategorin "egen-kat-01" finns inte i de egna kategorierna/);
  // loadAll with the project's real bank: own categories in bank.cats, marked, and not in baseCats.
  saveOwn(file, K.own, K.list);
  const all = loadAll(ROOT, { egnaFile: file });
  assert.equal(all.error, undefined, all.error);
  assert.deepEqual(all.ownCats, K.list);
  assert.deepEqual(all.bank.cats[K.fam.id], { sv: 'Kategori A', en: 'Category A', own: true });
  assert.equal(all.baseCats[K.fam.id], undefined);
  assert.equal(Object.keys(all.bank.cats).length, Object.keys(all.baseCats).length + 2);
  assert.equal(loadAll(ROOT).bank.cats, loadAll(ROOT).baseCats);
});

test('own categories: the picker, own questions only, fill the rest, build and random round', () => {
  const K = katBank(), s = bankGame({ bank: K.bank });
  // The counts: own categories are marked and counted per level and filter like the others.
  const n = Object.fromEntries(catCounts({ bank: K.bank, history: s.history.data() }).map((c) => [c.id, c]));
  assert.equal(n[K.fam.id].own, true);
  assert.equal(n.geo.own, undefined);
  assert.deepEqual([n[K.fam.id].sv, n[K.fam.id].en, n[K.half.id].en], ['Kategori A', 'Category A', 'Halvkategori']);
  assert.deepEqual(n[K.fam.id].n['|0'], [1, 1, 1, 1, 1]);
  assert.deepEqual(n[K.fam.id].n['|1'], [1, 1, 1, 1, 1]);
  assert.deepEqual(n[K.half.id].n['|1'], [1, 1, 1, 1, 0]);
  assert.deepEqual(n[K.fam.id].n['ung|0'], [1, 1, 1, 1, 1], 'alla passar yngre också');
  // build with an own category and one from the bank, in order.
  assert.ok(s.run(TV, 'build', { cats: [K.fam.id, 'geo'] }));
  assert.deepEqual(s.S.rnd.categories.map((c) => [c.cat, c.name, c.name_en]), [[K.fam.id, 'Kategori A', 'Category A'], ['geo', 'Geografi', 'Geography']]);
  assert.deepEqual(s.S.rnd.categories[0].clues, K.own.filter((q) => q.cats[0] === K.fam.id).map((q) => q.id));
  assert.deepEqual(s.g.view(TV).cats_en, ['Category A', 'Geography']);
  // Only own questions with "Slumpa resten": only the own category that has all levels.
  assert.ok(s.run(TV, 'build', { cats: [], own: true, rest: true }));
  assert.deepEqual(s.S.rnd.categories.map((c) => c.cat), [K.fam.id]);
  // The one lacking 500 gives a message and no round.
  assert.ok(s.run(TV, 'build', { cats: [K.half.id] }));
  assert.match(s.g.view(TV).notice.error, /Halvkategori \(saknar 500\)/);
  assert.match(s.g.view(TV).notice.error_en, /Halvkategori \(missing 500\)/);
  // "Slumpa resten" without a filter: all six have questions at every level, never Halvkategori.
  for (let i = 0; i < 10; i++) {
    assert.ok(s.run(TV, 'build', { cats: [K.fam.id], rest: true }));
    assert.equal(s.S.rnd.categories.length, 6);
    assert.ok(!s.S.rnd.categories.some((c) => c.cat === K.half.id));
  }
  // Random round: the own category may be included, the half one never.
  let seen = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const r = makeBoard({ bank: K.bank, rand: seeded(seed) });
    assert.ok(!r.board.categories.some((c) => c.cat === K.half.id));
    const fam = r.board.categories.find((c) => c.cat === K.fam.id);
    if (fam) { seen++; assert.equal(fam.name, 'Kategori A'); fam.clues.forEach((id, lvl) => assert.equal(K.bank.questions.find((q) => q.id === id).level, lvl + 1)); }
  }
  assert.ok(seen > 0 && seen < 30, `egna kategorin kom med ${seen} av 30 gånger`);
  assert.ok(s.run(TV, 'random'));
  // The built round plays as usual.
  assert.ok(s.run(TV, 'build', { cats: [K.fam.id] }));
  assert.ok(s.run(TV, 'start'));
  assert.ok(s.run(HOST, 'select', { c: 0, r: 0 }));
  assert.equal(s.g.view(HOST).clue.q, `fråga ${K.fam.id} 1`);
  assert.equal(s.g.view(TV).clue.cat_en, 'Category A');
});

test('own categories: a saved round with a renamed or deleted category does not crash', () => {
  const K = katBank(), s = bankGame({ bank: K.bank });
  assert.ok(s.run(TV, 'build', { cats: ['geo', K.fam.id] }));
  // Rename while the server runs: the board gets the new name; without English it becomes the Swedish one.
  K.bank.cats = catMap(BANK.cats, [{ id: K.fam.id, sv: 'Släkten' }, K.half]);
  assert.ok(s.g.bankChanged());
  assert.deepEqual([s.S.rnd.categories[1].name, s.S.rnd.categories[1].name_en], ['Släkten', 'Släkten']);
  assert.ok(s.run(TV, 'start'));
  assert.deepEqual(s.g.view(TV).cats, ['Geografi', 'Släkten']);
  assert.ok(s.run(HOST, 'select', { c: 1, r: 2 }));
  // Delete the category and its questions mid-game: the cells are replaced with others at the same level, the board stays.
  K.bank.cats = catMap(BANK.cats, [K.half]);
  K.bank.questions = K.bank.questions.filter((q) => !q.cats.includes(K.fam.id));
  assert.ok(s.g.bankChanged());
  assert.equal(s.S.phase, 'clue');
  assert.equal(s.S.rnd.categories.length, 2);
  assert.equal(s.S.rnd.categories[1].name, 'Släkten', 'det gamla namnet står kvar');
  s.S.rnd.categories[1].clues.forEach((id, r) => assert.equal(K.bank.questions.find((q) => q.id === id).level, r + 1));
  assert.doesNotThrow(() => { s.g.view(TV); s.g.view(HOST); });
  // Restart with the saved game and a bank without the category.
  const r = bankGame({ saved: clone(s.S), bank: K.bank, history: s.history });
  assert.equal(r.S.phase, 'clue');
  assert.doesNotThrow(() => { r.g.view(TV); r.g.view(HOST); });
  // A saved game where the category's questions still point to a deleted id: the cell is repaired.
  const saved = clone(s.S);
  saved.rnd.categories[1].clues[0] = 'egen-borttagen';
  saved.rnd.categories[1].cat = 'egen-kat-ee';
  const u = bankGame({ saved, bank: K.bank, history: s.history });
  assert.notEqual(u.S.rnd.categories[1].clues[0], 'egen-borttagen');
  assert.doesNotThrow(() => u.g.view(HOST));
});

test('the TV can change the host in the lobby', () => {
  const s = setup();
  s.S.host = 'hostsid';
  assert.equal(s.run(HOST, 'newhost'), false, 'bara TV:n byter värd');
  assert.ok(s.run(TV, 'newhost'));
  assert.equal(s.S.host, null);
  assert.equal(s.g.view(TV).hasHost, false, 'lobbyn visar värd-QR igen');
  assert.equal(s.S.players.length, 3, 'spelarna är kvar');
});

test('a dead heat in the tiebreaker: a re-race between only the two', (t) => {
  const s = tieStart(t, [400, 400, 400, 100], { players: ['Anna', 'Bert', 'Cilla', 'Dan'] });
  const [a, b, c, d] = s.ids;
  assert.deepEqual(s.S.tie.ids, [a, b, c]);
  assert.ok(s.run(HOST, 'next'));
  assert.ok(s.run(HOST, 'open'));
  t.mock.timers.tick(3000);
  assert.equal(s.g.act(P(d), { type: 'buzz' }), false, 'Dan är inte med i skiljefrågan');
  assert.ok(s.g.act(P(a), { type: 'buzz' }));
  assert.ok(s.g.act(P(c), { type: 'buzz' }));
  t.mock.timers.tick(COLLECT_MS);
  assert.equal(s.S.phase, 'countdown');
  assert.deepEqual(s.S.clue.rerace, [a, c]);
  assert.equal(s.g.view(TV).clue.tb, true);
  t.mock.timers.tick(RERACE_MS);
  assert.equal(s.S.phase, 'open');
  assert.equal(s.g.act(P(b), { type: 'buzz' }), false, 'Bert var inte lika snabb');
  assert.ok(press(t, s.g, c));
  assert.equal(s.S.phase, 'buzzed');
  assert.equal(s.S.clue.buzz, c);
  assert.ok(s.run(HOST, 'judge', { ok: true }));
  assert.equal(s.S.tie.winner, c);
  assert.deepEqual(s.S.players.map((p) => p.score), [400, 400, 400, 100], 'skiljefrågan ändrar inga poäng');
});

// The catch-up rule in the final question
const { outOfReach, BET_FLOOR } = require('../game.js');
test("catch-up rule: who can't reach the leader even with a full bet", () => {
  const ps = (...xs) => xs.map((score, i) => ({ id: `p${i}`, score }));
  // The limit: s + max(s) == leader counts as reaching. 600 + 600 = 1200.
  assert.deepEqual(outOfReach(ps(1200, 600, 599)), ['p2']);
  // Below BET_FLOOR you may bet BET_FLOOR: 200 + 500 = 700 < 800, but 300 + 500 = 800 reaches.
  assert.equal(BET_FLOOR, 500);
  assert.deepEqual(outOfReach(ps(800, 300, 200)), ['p2']);
  // Negative scores also bet up to BET_FLOOR.
  assert.deepEqual(outOfReach(ps(400, -200, -100)), ['p1']);
  // The leader and anyone sharing the lead are never included, not even when everyone has little.
  assert.deepEqual(outOfReach(ps(5000, 5000, 100)), ['p2']);
  assert.deepEqual(outOfReach(ps(0, 0)), []);
  assert.deepEqual(outOfReach(ps(-900, -2000)), ['p1']);
  assert.deepEqual(outOfReach([]), []);
});

test('catch-up rule: double payout for a right answer, a normal loss for a wrong one, visible to all and kept after a restart', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const s = start(t, { players: ['Anna', 'Bert', 'Cilla', 'Dan'] });
  const [a, b, c, d] = s.ids;
  // Anna leads with 2000. Bert 1000 just reaches (1000 + 1000). Cilla 900 and Dan 100 don't reach.
  toFinal(s, [2000, 1000, 900, 100]);
  assert.deepEqual(s.S.fin.behind, [c, d]);
  for (const v of [s.g.view(TV), s.g.view(HOST), s.g.view(P(a)), s.g.view(P(c))]) assert.deepEqual(v.fin.behind, [c, d], `${v.role} ser vilka som får dubbelt`);
  // The limits for the bet don't change.
  assert.equal(s.g.view(P(c)).fin.max, 900);
  assert.equal(s.g.view(P(d)).fin.max, 500);
  assert.equal(s.g.act(P(d), { type: 'bet', amount: 501 }), false);
  const bet = (id, n) => assert.ok(s.g.act(P(id), { type: 'bet', amount: n }));
  bet(a, 0); bet(b, 1000); bet(c, 900); bet(d, 500);
  // Only one's own bet is visible, despite the catch-up rule.
  assert.equal(json(s.g.view(P(a))).includes('900'), true, 'Cillas poäng är offentliga');
  assert.equal(s.g.view(P(a)).fin.myBet, 0);
  assert.equal(s.g.view(TV).fin.bets, undefined);
  // The scores change during the final question (the host marks) but the list stays, also after a restart.
  s.S.players[3].score = 1900;
  let g2 = createGame({ boards: BOARDS, saved: JSON.parse(json(s.S)), randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  assert.deepEqual(g2.state().fin.behind, [c, d], 'samma lista efter omstart');
  g2.state().players[3].score = 100;
  const run = (who, type, x) => g2.act(who, { type, seq: g2.state().seq, ...x });
  assert.ok(run(HOST, 'fq'));
  for (const [id, text] of [[a, 'x'], [b, 'y'], [c, 'z'], [d, 'w']]) assert.ok(g2.act(P(id), { type: 'answer', text }));
  assert.ok(run(HOST, 'fstop'));
  for (const [id, ok] of [[a, true], [b, true], [c, false], [d, true]]) assert.ok(run(HOST, 'fjudge', { id, ok }));
  assert.ok(run(HOST, 'freveal'));
  // Restart in the middle of the reveal: the same list.
  g2 = createGame({ boards: BOARDS, saved: JSON.parse(json(g2.state())), randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  assert.deepEqual(g2.state().fin.behind, [c, d]);
  for (let i = 0; i < 4; i++) assert.ok(run(TV, 'fnext'));
  const shown = Object.fromEntries(g2.view(TV).fin.shown.map((x) => [x.id, x]));
  assert.deepEqual([shown[d].double, shown[d].gain, shown[d].after], [true, 1000, 1100], 'Dan: rätt och dubbelt');
  assert.deepEqual([shown[c].double, shown[c].gain, shown[c].after], [true, -900, 0], 'Cilla: fel kostar som vanligt');
  assert.deepEqual([shown[b].double, shown[b].gain, shown[b].after], [false, 1000, 2000], 'Bert: vanligt');
  assert.deepEqual([shown[a].double, shown[a].gain, shown[a].after], [false, 0, 2000], 'Anna: ledaren');
  // The player sees their own result with the doubled amount.
  assert.equal(g2.view(P(d)).fin.mine.gain, 1000);
  // Tied at the top after the final question: tiebreaker as usual, on the scores afterwards.
  assert.ok(run(TV, 'fnext'));
  assert.ok(run(TV, 'fnext'));
  assert.equal(g2.state().phase, 'tiebreak');
  assert.deepEqual(g2.state().tie.ids, [a, b]);
});

test('catch-up rule: a saved game without the list works it out from the scores', () => {
  const s = start(null);
  const [, , c] = s.ids;
  toFinal(s, [1500, 1000, 100]);
  const saved = JSON.parse(json(s.S));
  delete saved.fin.behind;
  const g2 = createGame({ boards: BOARDS, saved, randInt: () => 0, newId: () => 'x', isOnline: () => true, onChange: () => {} });
  assert.deepEqual(g2.state().fin.behind, [c]);
});

test('the catch-up rule is in the rules in both languages', () => {
  const last = slides(3000, 60000).find((x) => x.title === 'Slutfrågan');
  assert.ok(last.lines.some((x) => /komma ikapp/.test(x) && /dubbelt/.test(x)));
  assert.ok(last.lines_en.some((x) => /catch up/.test(x) && /double/.test(x)));
});
