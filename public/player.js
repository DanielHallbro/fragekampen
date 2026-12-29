'use strict';
const app = document.querySelector('.phone .app');
const offline = document.querySelector('.phone .offline');
const [, kind, token] = /^\/([jv])\/([\w-]{22})$/.exec(location.pathname) || [];
// myEarly and myPress: which opening the phone pressed too early in, and which one it buzzed in.
// myPressAt: when the buzz was pressed, in server time.
let st = null, myEarly = '', myPress = '', myPressAt = 0, live = null, redo = false;
const act = (type, extra) => post('/api/action', { type, seq: st.seq, ...extra });
const big = (label, cls, fn, off) => h('button', { class: `big ${cls || ''}`, onclick: fn, disabled: off }, label);
const byId = (id) => st.players.find((p) => p.id === id);
const trial = () => st.practice && h('p', { class: 'trial' }, t('trial'));
const nameOf = (id) => (byId(id) || { name: t('someone') }).name;
// Switches language and rebuilds the page. What you have typed in a box is kept.
function relang() {
  const typed = [...app.querySelectorAll('input')].map((x) => x.value);
  offline.textContent = t('reconnecting');
  redo = true;
  render();
  const inputs = app.querySelectorAll('input');
  if (inputs.length === typed.length) inputs.forEach((x, i) => { x.value = typed[i]; });
}
const lang = () => langBtn(relang);
offline.textContent = t('reconnecting');
// The host always sees both languages: their own large, the other smaller below.
function secret(o, withFact) {
  const [a, aOther] = both(o.a, o.a_en);
  const sv = o.accept || [], en = o.accept_en || sv;
  const [acc, other] = LANG === 'en' ? [en, sv] : [sv, en];
  const accOther = JSON.stringify(acc) === JSON.stringify(other) ? [] : other;
  const fact = withFact && both(o.fact, o.fact_en);
  return h('div', { class: 'secret' }, h('small', null, t('secret')), a, aOther && h('small', { class: 'other' }, aOther),
    acc.length > 0 && h('small', { class: 'also' }, t('alsoAccept', acc.join(', '))),
    accOther.length > 0 && h('small', { class: 'also' }, t('alsoAcceptOther', accOther.join(', '))),
    fact && fact[0] && h('small', { class: 'also' }, fact[0]), fact && fact[1] && h('small', { class: 'also other' }, fact[1]));
}

function joinForm() {
  if (!token) return h('div', { class: 'msg' }, lang(), h('h1', null, 'Frågekampen'), h('p', null, t('scanToJoin')));
  const isHost = kind === 'v';
  const input = h('input', { id: 'name', maxlength: 14, autocomplete: 'given-name', enterkeyhint: 'go', required: true });
  const err = h('p', { class: 'err', role: 'alert' });
  const form = h('form', { class: 'msg', onsubmit: async (e) => {
    e.preventDefault();
    const r = await post('/api/join', isHost ? { token, host: true } : { token, name: input.value });
    if (r.error) { err.textContent = tx(r, 'error'); return; }
    history.replaceState(null, '', '/');
    reconnect();
  } }, lang(), h('h1', null, 'Frågekampen'), isHost ? h('p', null, t('becomeHostText')) : [h('label', { for: 'name' }, t('yourName')), input],
    err, h('button', { class: 'big' }, t(isHost ? 'becomeHost' : 'join')));
  return form;
}
// Sound on the phone may only start from a tap, so it is woken by the button.
let ac = null;
function wakeSound() {
  try {
    if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state !== 'running') ac.resume().catch(() => {});
  } catch { ac = null; }
}
for (const type of ['pointerdown', 'touchend', 'click']) document.addEventListener(type, wakeSound, { capture: true, passive: true });
const ASKS = ['clue', 'countdown', 'open'];
const openKey = (k) => `${k.at}.${k.opening}`;
// A press while the host reads the question applies to the next opening.
const earlyKey = (k) => (st.phase === 'clue' ? `${k.at}.${k.opening + 1}` : openKey(k));
// In the tiebreaker only those sharing first place may buzz.
const inTie = () => !st.tie || st.tie.ids.includes(st.me);
const tiedList = () => st.tie.ids.map(nameOf);
// After equally fast times only the equally fast may press in the retake.
const inRerace = () => !st.clue || !st.clue.rerace || st.clue.rerace.includes(st.me);
// Locked for an early press, according to the phone itself or the server: until the button has been lit for earlyMs.
function earlyLock(k, at = serverNow()) {
  if (!k.early && myEarly !== earlyKey(k)) return false;
  return st.phase === 'clue' || k.openAt === null || at < k.openAt + k.earlyMs;
}
// The press is measured in server time and compared with when the button lit up. The reaction time is sent along.
function buzz(e) {
  const k = st.clue, me = byId(st.me);
  if (!k || !ASKS.includes(st.phase) || k.locked.includes(me.id) || !inTie() || !inRerace() || myPress === openKey(k)) return;
  const at = eventTime(e);
  if (st.phase === 'clue' || k.openAt === null || at < k.openAt) {
    if (earlyLock(k, at)) return;
    myEarly = earlyKey(k);
    act('buzz', { early: true });
    render();
    return;
  }
  if (earlyLock(k, at)) return;
  const key = openKey(k);
  myPress = key;
  myPressAt = at;
  if (navigator.vibrate) navigator.vibrate(60);
  act('buzz', { pressedAt: Math.round(at), openAt: k.openAt }).then((r) => { if (!r.ok && myPress === key) { myPress = ''; render(); } });
  render();
}
// The answer time after the buzz. At 0 the page is redrawn so it says time is up.
function answerTime() {
  const done = timeLeft(st) <= 0;
  return { done, el: countdown(st, null, { zero: true, onZero: () => { if (!done) render(); } }) };
}
const dbl = (k) => k && k.double && ASKS.includes(st.phase) && h('p', { class: 'dbl' }, t('doubleFor', k.value));
function playerView() {
  const me = byId(st.me), k = st.clue, p = st.phase, F = st.fin;
  const chooser = st.players.find((x) => x.turn);
  const hit = k && k.buzz ? byId(k.buzz) : null;
  let label = t('wait'), cls = '', note = '';
  if (p === 'lobby') { label = t('youreIn'); note = t('startsSoon'); }
  if (p === 'intro') { label = t('watchTv'); note = tx(st.intro, 'title'); }
  if (p === 'practice') { label = t('practice'); note = t('practiceSoon'); }
  if (p === 'board') { if (me.turn) label = t('youPick'); note = me.turn ? t('tellHost') : t('picksQ', chooser ? chooser.name : t('someone')); }
  if (p === 'tiebreak') { label = t('tiebreak'); cls = inTie() ? 'ready' : ''; note = inTie() ? t('youreTied') : t('onlyThese', tiedList()); }
  if (ASKS.includes(p)) {
    cls = 'ready';
    if (k.locked.includes(me.id)) { label = t('out'); note = t('outNote'); cls = ''; }
    else if (lit(st) && myPress === openKey(k)) { label = t('pressed'); note = t('pressedNote'); cls = 'mine'; }
    else if (earlyLock(k)) { label = t('tooEarly'); note = t('tooEarlyNote'); }
    else if (lit(st)) { label = t('press'); cls = 'live'; note = t('fastest'); }
    else if (p === 'countdown') { label = countdown(st); note = t('getReady'); }
    else note = t('listenPress');
    // Retake: the equally fast are told, the others see that they aren't in it.
    if (k.rerace && !k.locked.includes(me.id)) {
      if (!inRerace()) { label = t('reraceOut'); cls = ''; note = t('reraceOthers', k.rerace.map(nameOf)); }
      else if (!lit(st) && !earlyLock(k)) note = t('reraceYou');
    }
  }
  if (p === 'buzzed') {
    const mine = hit === me, left = mine && answerTime();
    label = mine ? [t('answer'), left.done ? null : h('small', { class: 'left' }, left.el, t('sec'))] : t('tooLate');
    cls = mine ? 'mine' : '';
    note = mine ? (left.done ? t('timeUpHost') : t('youFirst')) : t('wasFirst', hit.name);
  }
  if (p === 'reveal') { if (hit === me && k.result === 'correct') label = t('correct'); note = t('answerOnTv'); }
  // The tiebreaker for the others: just watch.
  if (k && k.tb && !inTie() && [...ASKS, 'buzzed', 'reveal'].includes(p)) { label = t('watchTv'); cls = ''; note = t('onlyThese', tiedList()); }
  if (p === 'final-judge') { label = t('hostChecks'); note = F.myAnswer ? t('yourAnswerIs', F.myAnswer) : t('noTime'); }
  if (p === 'final-reveal') {
    const r = F.mine;
    if (r) { label = r.ok ? t('correct') : t('wrong'); cls = r.ok ? 'mine' : ''; note = t(r.double && r.ok ? 'youNowDouble' : 'youNow', signed(r.gain), score(r.after)); } else { label = t('watchTv'); note = t('oneAtATime'); }
  }
  if (p === 'end') {
    const r = (st.ranks || []).find((x) => x.id === me.id);
    label = r ? t('placeN', r.place) : t('over'); note = t('thanks');
    if (st.tie && st.tie.winner === me.id) note = `${me.name} ${t('wonTie')}! ${t('thanks')}`;
  }
  // When the buzz is settled the player sees their own reaction time, or that they pressed too early.
  const decided = k && (p === 'buzzed' || p === 'reveal');
  const myTime = decided && (k.myRt !== undefined ? t('youRt', t('react', k.myRt)) : k.early ? t('tooEarlyTag') : null);
  // pointerdown is faster than click. Click is only needed for keyboards.
  return h('div', { class: `play c${me.color}${p === 'intro' ? ' intro' : ''}` }, lang(),
    h('header', null, h('span', null, me.name), h('b', null, score(me.score))), trial(), dbl(k),
    h('button', { class: `buzz ${cls}`, 'aria-disabled': cls !== 'live', onpointerdown: (e) => { e.preventDefault(); buzz(e); },
      onclick: (e) => { if (e.detail === 0) buzz(e); } }, label),
    myTime && h('p', { class: `myrt${k.myRt === undefined ? ' early' : ''}` }, myTime),
    h('p', { class: 'note', role: 'status' }, note));
}

// The final question. The forms are built once per state, so what you type
// and the keyboard stay when other players bet or answer.
function betForm() {
  const max = st.fin.max, half = Math.floor(max / 2), me = byId(st.me);
  const input = h('input', { id: 'bet', inputmode: 'numeric', pattern: '[0-9]*', maxlength: 6, autocomplete: 'off', enterkeyhint: 'done',
    value: st.fin.myBet === null ? '' : st.fin.myBet });
  const err = h('p', { class: 'err', role: 'alert' }), saved = h('p', { class: 'saved', role: 'status' }), pts = h('b');
  const quick = (label, n) => h('button', { type: 'button', onclick: () => { input.value = n; err.textContent = ''; } }, label, h('small', null, n));
  const form = h('form', { class: 'final-form', onsubmit: async (e) => {
    e.preventDefault();
    const text = input.value.replace(/\s/g, ''), n = Number(text);
    if (!/^\d+$/.test(text) || n > max) { err.textContent = t('betRange', max); return; }
    err.textContent = '';
    input.blur();
    const r = await post('/api/action', { type: 'bet', amount: n });
    if (!r.ok) err.textContent = r.error ? tx(r, 'error') : t('tryAgain');
  } }, h('label', { for: 'bet' }, t('howMuch')), input,
    h('div', { class: 'quick' }, quick(t('nothing'), 0), quick(t('half'), half), quick(t(me.score > 500 ? 'all' : 'max'), max)),
    h('button', { class: 'big go' }, t('bet')), err, saved);
  const [cat, catOther] = both(st.fin.cat, st.fin.cat_en);
  const el = h('div', { class: `play fq c${me.color}` }, lang(),
    h('header', null, h('span', null, me.name), pts),
    h('h1', null, t('final')), h('p', { class: 'cat' }, t('category') + cat, catOther && h('small', { class: 'other' }, catOther)),
    h('p', { class: 'rules' }, t('betRules', max)),
    // The catch-up rule: only whoever is too far behind sees the line.
    (st.fin.behind || []).includes(st.me) && h('p', { class: 'dbl' }, t('doubleMe')), form);
  const update = () => {
    pts.textContent = score(byId(st.me).score);
    const b = st.fin.myBet;
    saved.textContent = b === null ? t('notBet') : t('youBet', b);
    saved.classList.toggle('done', b !== null);
  };
  return { el, update };
}
function answerForm() {
  const me = byId(st.me);
  const input = h('input', { id: 'answer', maxlength: 60, autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'send', value: st.fin.myAnswer || '' });
  const err = h('p', { class: 'err', role: 'alert' }), saved = h('p', { class: 'saved', role: 'status' });
  const form = h('form', { class: 'final-form', onsubmit: async (e) => {
    e.preventDefault();
    if (!input.value.trim()) { err.textContent = t('typeFirst'); return; }
    err.textContent = '';
    input.blur();
    const r = await post('/api/action', { type: 'answer', text: input.value });
    if (!r.ok) err.textContent = r.error ? tx(r, 'error') : t('tooLateMaybe');
  } }, h('label', { for: 'answer' }, t('yourAnswer')), input, h('button', { class: 'big go' }, t('send')), err, saved);
  const el = h('div', { class: `play fq c${me.color}` }, lang(),
    h('header', null, h('span', null, me.name), h('span', { class: 'clock' }, countdown(st), t('sec'))),
    h('h1', null, t('final')), twin('p', 'q', st.fin.q, st.fin.q_en), form);
  const update = () => {
    const a = st.fin.myAnswer, b = st.fin.myBet;
    saved.textContent = a === null ? t('notAnswered', b === null ? 0 : b) : t('sent', a);
    saved.classList.toggle('done', a !== null);
  };
  return { el, update };
}

function hostView() {
  const p = st.phase, k = st.clue, F = st.fin, kids = [];
  const list = (items) => h('ul', { class: 'states' }, items.map(([x, text, done]) =>
    h('li', { class: `c${x.color}${done ? ' done' : ''}` }, h('span', null, x.name), h('small', null, x.online ? text : t('withOff', text)))));
  const cats = st.cats ? st.cats.map((name, c) => loc(name, st.cats_en[c])) : [];
  const round = loc(st.round, st.round_en);
  if (p === 'lobby') {
    const n = st.players.length, chosen = st.boards[st.pick];
    kids.push(h('p', { class: 'note' }, t('askScan')),
      h('ul', { class: 'names' }, st.players.map((x) => h('li', { class: `c${x.color}` }, x.name))),
      h('p', { class: 'note' }, t('whichRound')),
      h('div', { class: 'pick' }, st.boards.map((b, i) => h('button', { class: i === st.pick ? 'on' : '', 'aria-pressed': String(i === st.pick),
        onclick: () => act('pick', { b: i }) }, loc(b.name, b.name_en), b.played && h('small', null, t('played')))),
        h('button', { class: 'dice', onclick: () => act('random') }, t(st.boards.some((b) => b.random) ? 'randomAgain' : 'randomRound'))),
      st.notice && h('p', { class: 'note notice' }, loc(st.notice.error, st.notice.error_en)),
      h('div', { class: 'foot' }, n >= 2 ? [big(t('startWith', loc(chosen.name, chosen.name_en)), 'go', () => act('start', { intro: true })),
        h('button', { class: 'wide', onclick: () => act('start') }, t('startWithout'))] : h('p', { class: 'note' }, t('needTwoDot'))));
  } else if (p === 'intro') {
    const I = st.intro, last = I.step === I.count - 1;
    kids.push(h('p', { class: 'meta' }, t('slideOf', I.step + 1, I.count)), h('h1', null, tx(I, 'title')),
      h('ul', { class: 'slide' }, tx(I, 'lines').map((x) => h('li', null, x))),
      h('div', { class: 'foot' }, big(t(last ? 'toPractice' : 'next'), 'go', () => act('next')),
        h('button', { class: 'wide', onclick: () => act('skipintro') }, t('skipIntro'))));
  } else if (p === 'practice') {
    kids.push(trial(), h('p', { class: 'note' }, t('tryOnce')),
      h('div', { class: 'foot' }, big(t('practice'), 'go', () => act('select', { practice: true })),
        h('button', { class: 'wide', onclick: () => act('skippractice') }, t('skipPractice'))));
  } else if (p === 'board') {
    const chooser = st.players.find((x) => x.turn);
    kids.push(st.fresh && h('p', { class: 'trial' }, t('forReal')), h('p', { class: `who c${chooser ? chooser.color : 0}` }, t('picks', chooser ? chooser.name : t('someone'))),
      h('div', { class: 'mini' }, cats.map((name, c) => h('div', { class: 'row' }, h('span', null, name),
        [0, 1, 2, 3, 4].map((r) => h('button', { disabled: st.used.includes(`${c},${r}`), class: byId(st.won[`${c},${r}`]) ? `won c${byId(st.won[`${c},${r}`]).color}` : null, 'aria-label': `${name} ${(r + 1) * 100}`, onclick: () => act('select', { c, r }) }, (r + 1) * 100))))),
      h('details', null, h('summary', null, t('fixScores')),
        st.players.map((x) => h('div', { class: 'adj' }, h('span', null, `${x.name}: ${score(x.score)}`),
          h('button', { 'aria-label': t('minus', x.name), onclick: () => act('adjust', { id: x.id, delta: -100 }) }, '−100'),
          h('button', { 'aria-label': t('plus', x.name), onclick: () => act('adjust', { id: x.id, delta: 100 }) }, '+100')))),
      h('details', null, h('summary', null, t('endRound')),
        h('p', { class: 'note' }, t('endRoundText')),
        h('button', { class: 'wide', onclick: () => act('finish') }, t('toFinalNow'))));
  } else if (p === 'tiebreak') {
    kids.push(h('h1', null, t('tiebreak')), h('ul', { class: 'names' }, st.tie.ids.map((id) => h('li', { class: `c${byId(id).color}` }, `${nameOf(id)}: ${score(byId(id).score)}`))),
      h('p', { class: 'note' }, t('tieHost')),
      h('div', { class: 'foot' }, big(t('showTieQ'), 'go', () => act('next')),
        h('button', { class: 'wide', onclick: () => act('tieshare') }, t('shareWinNow'))));
  } else if (p === 'final-bet') {
    kids.push(h('h1', null, t('final')), h('p', { class: 'meta' }, t('category') + tx(F, 'cat')),
      h('p', { class: 'note' }, t('readCat')),
      list(st.players.map((x) => [x, F.betIds.includes(x.id) ? t('hasBet') : t('notYet'), F.betIds.includes(x.id)])),
      (F.behind || []).length > 0 && h('p', { class: 'note dblpay' }, t('doublePay', F.behind.map(nameOf))),
      h('p', { class: 'meta' }, t('dontRead')), twin('p', 'q', F.q, F.q_en), secret(F, true),
      h('div', { class: 'foot' }, F.ready ? big(t('showQ'), 'go', () => act('fq'))
        : [h('p', { class: 'note' }, t('waitingBets')), h('button', { class: 'wide', onclick: () => act('fq', { force: true }) }, t('forceQ'))]));
  } else if (p === 'final-answer') {
    kids.push(h('h1', null, t('final')), h('p', { class: 'meta' }, tx(F, 'cat')), twin('p', 'q', F.q, F.q_en), secret(F, true),
      h('p', { class: 'note' }, t('readQLeft'), countdown(st), t('sec')),
      list(st.players.map((x) => [x, F.answered.includes(x.id) ? t('hasAnswered') : t('notYet'), F.answered.includes(x.id)])),
      h('div', { class: 'foot' }, h('button', { class: 'wide', onclick: () => act('fstop') }, t('stopNow'))));
  } else if (p === 'final-judge') {
    kids.push(h('h1', null, t('judgeTitle')), secret(F, false),
      h('div', { class: 'judge' }, F.answers.map((x) => {
        const pl = byId(x.id);
        return h('div', { class: `jrow c${pl.color}` }, h('p', null, h('b', null, pl.name), x.text === null ? h('i', null, t('noAnswerWrong')) : x.text),
          x.text !== null && h('div', { class: 'two' },
            h('button', { class: `big bad${x.ok === false ? ' on' : ''}`, 'aria-pressed': String(x.ok === false), onclick: () => act('fjudge', { id: x.id, ok: false }) }, t('wrong')),
            h('button', { class: `big good${x.ok === true ? ' on' : ''}`, 'aria-pressed': String(x.ok === true), onclick: () => act('fjudge', { id: x.id, ok: true }) }, t('right'))));
      })),
      h('div', { class: 'foot' }, F.ready ? big(t('showResults'), 'go', () => act('freveal')) : h('p', { class: 'note' }, t('tapEach'))));
  } else if (p === 'final-reveal') {
    const last = F.shown[F.shown.length - 1];
    if (F.step > F.count) kids.push(h('h1', null, t('rightAnswer')), twin('p', 'q', F.a, F.a_en), F.fact && twin('p', 'note', F.fact, F.fact_en));
    else if (last) kids.push(h('p', { class: `who c${byId(last.id).color}` }, nameOf(last.id)), h('p', { class: 'q' }, last.answer === null ? t('noAnswer') : last.answer),
      h('p', { class: 'meta' }, t('verdict', last.ok, last.noBet ? null : signed(last.gain) + (last.double && last.ok ? ` (${t('doubleTag')})` : ''), score(last.after))));
    else kids.push(h('h1', null, t('reveal')), h('p', { class: 'note' }, t('revealOrder')));
    const label = F.step < F.count ? t('showNext', F.step + 1, F.count) : t(F.step === F.count ? 'showRight' : 'showWinner');
    kids.push(h('div', { class: 'foot' }, big(label, 'go', () => act('fnext'))));
  } else if (k) {
    const hit = byId(k.buzz);
    kids.push(trial(), k.tb && h('p', { class: 'trial' }, t('tiebreak'), ' ', t('onlyThese', tiedList())), dbl(k),
      h('p', { class: 'meta' }, k.tb ? t('tiebreakCat') : t('hostPoints', tx(k, 'cat'), k.value, k.double)), twin('p', 'q', k.q, k.q_en),
      secret(k, p === 'reveal'));
    const foot = [];
    if (k.rerace && ASKS.includes(p)) foot.push(h('p', { class: 'note heat' }, t('reraceHost', k.rerace.map(nameOf))));
    if (p === 'clue') foot.push(h('p', { class: 'note' }, t('readThenOpen')), big(t('openButtons'), 'go', () => act('open')));
    if (p === 'countdown' && !lit(st)) foot.push(h('p', { class: 'note' }, t('opensIn'), countdown(st)));
    if (p === 'open' || (p === 'countdown' && lit(st))) foot.push(h('p', { class: 'note' }, t('waitFastest')));
    if (p === 'buzzed') {
      const left = answerTime();
      foot.push(h('p', { class: `who c${hit.color}` }, t('answering', hit.name) + (hit.online ? '' : t('phoneOff'))),
        h('p', { class: `note left${left.done ? ' up' : ''}` }, left.done ? t('timeUpYou') : [t('answerLeft'), left.el, t('sec')]),
        h('div', { class: 'two' }, big(t('wrong'), 'bad', () => act('judge', { ok: false })), big(t('right'), 'good', () => act('judge', { ok: true }))));
    }
    if (['clue', 'countdown', 'open'].includes(p)) foot.push(h('button', { class: 'wide', onclick: () => act('reveal') }, t('skipShow')));
    if (p === 'reveal' && k.practice) foot.push(h('p', { class: 'note' }, t('practiceDone')), big(t('nextForReal'), 'go', () => act('next')));
    else if (p === 'reveal' && k.tb) foot.push(big(t(st.tie.winner ? 'showWinner' : st.tie.left ? 'nextTie' : 'shareWin'), 'go', () => act('next')));
    else if (p === 'reveal') foot.push(big(t('nextQ'), '', () => act('next')));
    if (k.tb && !st.tie.winner) foot.push(h('details', null, h('summary', null, t('shareWin')), h('button', { class: 'wide', onclick: () => act('tieshare') }, t('shareWinNow'))));
    kids.push(h('div', { class: 'foot' }, foot));
  } else kids.push(h('p', { class: 'note' }, t('overTv')),
    h('div', { class: 'foot' }, big(t('sameAgain'), 'go', () => act('newgame'))));
  // Two steps (open, then confirm) so nobody resets the game by accident.
  kids.push(h('details', { class: 'wipe' }, h('summary', null, t('wipe')),
    h('p', { class: 'note' }, t('wipeText')),
    h('button', { class: 'wide bad', onclick: () => act('wipe') }, t('wipeYes'))));
  const sub = p === 'lobby' ? t('waitPlayers') : p === 'intro' ? t('subIntro', round) : st.practice ? t('subPractice', round) : p.startsWith('final') ? t('subFinal', round)
    : p === 'end' ? round : st.tie ? t('subTie', round) : t('subLeft', round, st.left);
  return h('div', { class: 'hosting' }, lang(), h('header', null, h('span', null, t('youHost'), h('small', null, sub))), kids);
}
function render() {
  if (!st) return;
  const again = redo;
  redo = false;
  if (st.role === 'guest') { live = null; if (again || !app.querySelector('form') || !token) app.replaceChildren(joinForm()); return; }
  if (st.role === 'player' && (st.phase === 'final-bet' || st.phase === 'final-answer')) {
    const key = `${st.phase}.${st.seq}.${st.me}`;
    if (again || !live || live.key !== key || !live.el.isConnected) {
      live = st.phase === 'final-bet' ? betForm() : answerForm();
      live.key = key;
      app.replaceChildren(live.el);
    }
    live.update();
    return;
  }
  live = null;
  const open = [...app.querySelectorAll('details')].map((d) => d.open);
  app.replaceChildren(st.role === 'host' ? hostView() : playerView());
  app.querySelectorAll('details').forEach((d, i) => { if (open[i]) d.open = true; });
  // The button lights up and the lock releases at the server time, without waiting for the server.
  const k = st.clue;
  if (k) wakeAt(render, k.openAt, k.openAt + k.earlyMs);
}
clock.onChange = () => { if (st && !live) render(); };
const reconnect = connect('/events', (s) => {
  // The buzzer sounds on the phone of whoever was first.
  const won = s.role === 'player' && s.phase === 'buzzed' && s.clue && s.clue.buzz === s.me && !(st && st.seq === s.seq);
  st = s; st.at = Date.now();
  // The server counted the press as early (the phone's clock was ahead). It doesn't count, so the button may be pressed again after the lock.
  const k = st.clue;
  if (k && k.early && k.openAt !== null && myPress === openKey(k) && myPressAt < k.openAt + k.earlyMs) myPress = '';
  render();
  if (won && ac && ac.state === 'running') buzzSound(ac, BUZZ_HZ[byId(st.me).color], 0.8);
}, (ok) => { offline.hidden = ok; });
