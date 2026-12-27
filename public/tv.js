'use strict';
const app = document.querySelector('.tv .app');
const bar = document.querySelector('.tv .bar');
let st = null, prev = null, showQr = false, confirming = null, counted = '';
const byId = (id) => st.players.find((p) => p.id === id);
const act = (type, extra) => post('/api/action', { type, seq: st.seq, ...extra });
const offline = document.querySelector('.tv .offline');
// TV:n på svenska visar bara svenskan. På engelska visas svenskan mindre under, om den skiljer sig.
const tw = (tag, cls, sv, en) => twin(tag, cls, sv, en, true);
const lang = () => langBtn(() => { offline.textContent = t('lostTv'); render(); });
offline.textContent = t('lostTv');

// Ljud
let ac = null, setMusic = null, musicOn = true;
try { musicOn = localStorage.getItem('musik') !== 'av'; } catch { /* utan minne går det också bra */ }
const soundReady = () => !!ac && ac.state === 'running';
// Webbläsaren släpper bara fram ljud efter ett tryck på sidan.
function wakeSound() {
  if (!ac) {
    ac = new AudioContext();
    setMusic = createMusic(ac);
    ac.addEventListener('statechange', () => {
      updateMusic();
      // Byt bara ljudknappen, och efter en stund, så att ett pågående klick inte tappas.
      setTimeout(() => { const el = document.querySelector('.tv .music'); if (el) el.replaceWith(musicBtn()); }, 300);
    });
  }
  if (ac.state !== 'running') ac.resume().catch(() => {});
}
for (const type of ['pointerdown', 'click', 'keydown']) document.addEventListener(type, wakeSound);
// Vilken låt som hör till vilket läge. Allt annat får "hiss".
// Genomgången och övningstavlan har tavlans musik, övningsfrågan har frågemusiken.
const MUSIC = { intro: 'hiss', practice: 'hiss', clue: 'fraga', countdown: 'fraga', open: 'fraga',
  'final-bet': 'vanta', 'final-answer': 'final', 'final-judge': 'vanta', 'final-reveal': 'vanta' };
function updateMusic() {
  if (!setMusic || !st) return;
  const p = st.phase;
  // Tyst när någon svarar, så att alla hör. Lägre medan värden läser frågan och när svaren visas.
  setMusic(!musicOn || p === 'buzzed' ? null : MUSIC[p] || 'hiss', p === 'clue' || p === 'final-reveal');
}
function musicBtn() {
  const ready = soundReady();
  return h('button', { class: 'music', onclick: () => {
    if (!ready) { wakeSound(); return; }
    musicOn = !musicOn;
    try { localStorage.setItem('musik', musicOn ? 'på' : 'av'); } catch { /* se ovan */ }
    updateMusic(); render();
  } }, t(!ready ? 'soundOn' : musicOn ? 'musicOff' : 'musicOn'));
}
function tone(freqs, step = 0.1, type = 'triangle') {
  if (!soundReady()) return;
  freqs.forEach((f, i) => {
    if (!f) return; // 0 är en paus
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * step;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + step * 2.2);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + step * 2.3);
  });
}
function buzzer(f) { if (soundReady()) buzzSound(ac, f); }
let ticked = '';
function tickSound(n) {
  if (ticked === `${st.seq}.${n}`) return;
  ticked = `${st.seq}.${n}`;
  tone([440], 0.1);
}
const RIGHT = [523, 659, 784, 1047], WRONG = [262, 196];
function sounds(a, b) {
  if (!a || a.seq === b.seq) return;
  if (b.phase === 'clue') tone(b.clue.double ? [523, 659, 784, 1047, 1319] : [392, 523]);
  else if (b.phase === 'buzzed') { buzzer(BUZZ_HZ[b.players.find((p) => p.id === b.clue.buzz).color]); }
  else if (a.phase === 'buzzed' && b.phase === 'countdown') tone([196, 147], 0.2, 'sawtooth');
  else if (b.phase === 'open' || b.phase === 'final-answer') tone([880], 0.12);
  else if (b.phase === 'reveal') tone(b.clue.result === 'correct' ? RIGHT : WRONG, 0.13);
  else if (b.phase === 'final-bet') tone([392, 494, 587, 784], 0.18);
  else if (b.phase === 'final-judge') tone([660, 440], 0.15);
  else if (b.phase === 'final-reveal' && a.phase === 'final-reveal') {
    const r = b.fin.shown[b.fin.step - 1];
    tone(b.fin.step > b.fin.count ? [392, 523, 659] : r && r.ok ? RIGHT : WRONG, 0.13);
  } else if (b.phase === 'end') {
    // Liten fanfar
    tone([392, 392, 392, 523, 0, 659, 523, 659, 784, 784, 1047], 0.14, 'square');
    setTimeout(() => tone([523, 659, 784, 1047, 1319], 0.12), 1900);
  }
}

function qrSvg(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), NS = 'http://www.w3.org/2000/svg';
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', `0 0 ${n + 8} ${n + 8}`); s.setAttribute('shape-rendering', 'crispEdges');
  p.setAttribute('d', d); s.append(p);
  return s;
}
function confirmBtn(id, label, sure, fn) {
  const on = confirming === id;
  return h('button', { class: on ? 'warn' : '', onclick: () => {
    if (on) { confirming = null; fn(); return; }
    confirming = id; render();
    setTimeout(() => { if (confirming === id) { confirming = null; render(); } }, 4000);
  } }, on ? sure : label);
}

const qrCard = (title, text, link, cls) => h('section', { class: `card ${cls}` }, h('h2', null, title), h('div', { class: 'qr' }, qrSvg(link)), h('p', null, text));
function joinCards(lobby) {
  return h('div', { class: 'join' },
    st.hostLink && qrCard(t('hostCard'), t('hostCardText'), st.hostLink, 'hostcard'),
    qrCard(t('playerCard'), t('playerCardText'), st.playLink, ''),
    h('section', { class: 'people' }, h('h2', null, st.players.length ? t('nJoined', st.players.length) : t('whoIsIn')),
      h('ul', null, st.players.map((p) => h('li', { class: `c${p.color}${p.online ? '' : ' off'}` }, h('span', null, p.name),
        lobby && h('button', { class: 'x', 'aria-label': t('remove', p.name), onclick: () => act('kick', { id: p.id }) }, '×')))),
      h('p', null, t(!st.hasHost ? 'noHost' : st.hostOnline ? 'hostReady' : 'hostOff'))));
}
function lobby() {
  const ready = st.hasHost && st.players.length >= 2, chosen = st.boards[st.pick];
  // Omgångens namn: engelska stort och svenska under, när TV:n har engelska.
  const named = (b) => both(b.name, b.name_en, true);
  return h('div', { class: 'lobby' }, h('h1', null, 'Mellandagskampen'),
    joinCards(true),
    h('div', { class: 'pick' }, st.boards.map((b, i) => h('button', { class: i === st.pick ? 'on' : '', 'aria-pressed': String(i === st.pick),
      onclick: () => act('pick', { b: i }) }, named(b)[0], named(b)[1] && h('small', { class: 'other' }, named(b)[1]), b.played && h('small', null, t('played'))))),
    h('div', { class: 'starts' },
      h('button', { class: 'go', disabled: !ready, onclick: () => act('start', { intro: true }) }, ready ? t('startWith', loc(chosen.name, chosen.name_en)) : st.hasHost ? t('needTwo') : t('needHost')),
      ready && h('button', { class: 'alt', onclick: () => act('start') }, t('startWithout'))), musicBtn(), lang());
}
// Genomgången: en bild i taget, stor text.
function intro() {
  const I = st.intro;
  return h('div', { class: 'intro' }, h('p', { class: 'meta' }, t('howWePlay', I.step + 1, I.count)), h('h1', null, tx(I, 'title')),
    h('ul', null, tx(I, 'lines').map((x) => h('li', null, x))));
}
// Övningstavlan: riktiga kategorier, tomma rutor och en enda ruta med Övning i mitten.
const trialAt = () => [Math.floor((st.cats.length - 1) / 2), 2];
function practice() {
  const [pc, pr] = trialAt();
  return h('div', { class: 'boardwrap' }, h('p', { class: 'banner' }, `${t('trial')}. ${t('pickPractice')}`),
    h('div', { class: 'board' }, st.cats.map((name, c) => h('div', { class: 'col' }, tw('h2', null, name, st.cats_en[c]),
      [0, 1, 2, 3, 4].map((r) => (c === pc && r === pr
        ? h('button', { class: 'door trial', 'aria-label': t('practiceQ'), onclick: () => act('select', { practice: true }) }, h('span', null, t('practice')))
        : h('button', { class: 'door used', disabled: true, 'aria-hidden': 'true' })))))));
}
function board() {
  const grid = h('div', { class: 'board' }, st.cats.map((name, c) => h('div', { class: 'col' }, tw('h2', null, name, st.cats_en[c]),
    [0, 1, 2, 3, 4].map((r) => {
      const used = st.used.includes(`${c},${r}`), w = used && byId(st.won[`${c},${r}`]);
      // Besvarade rutor får vinnarens färg och namn.
      return h('button', { class: 'door' + (used ? ' used' : '') + (w ? ` won c${w.color}` : ''), disabled: used, 'aria-label': `${loc(name, st.cats_en[c])} ${(r + 1) * 100}${w ? `, ${w.name}` : ''}`,
        onclick: () => act('select', { c, r }) }, w ? h('em', null, w.name) : used ? '' : h('span', null, (r + 1) * 100));
    }))));
  // Efter genomgången syns en rad tills första rutan väljs.
  return st.fresh ? h('div', { class: 'boardwrap' }, h('p', { class: 'banner' }, t('forReal')), grid) : grid;
}
function clue() {
  const k = st.clue, p = st.phase;
  const hit = k.buzz ? byId(k.buzz) : null;
  const teamCls = hit && (p === 'buzzed' || p === 'reveal') ? ` hit c${hit.color}` : '';
  let status = '';
  if (p === 'clue') status = t('listen');
  if (p === 'countdown') status = t('getReadyAll');
  if (p === 'open') status = t('pressNow');
  if (p === 'buzzed') status = t('answering', hit.name);
  if (p === 'reveal') status = k.result === 'correct' ? t('rightTo', k.value, hit.name) : k.result === 'timeout' ? t('timeUp') : t('noPoints');
  if (p === 'reveal' && k.practice) status += t('resetAfter');
  return h('div', { class: `clue ${p}${teamCls}` },
    k.practice && h('p', { class: 'trial' }, t('trial')),
    h('p', { class: 'meta' }, t('points', tx(k, 'cat'), k.value), k.double && h('b', null, t('double'))),
    tw('p', 'q', k.q, k.q_en),
    p === 'reveal' && tw('p', 'a', k.a, k.a_en),
    p === 'reveal' && k.fact && tw('p', 'fact', k.fact, k.fact_en),
    p === 'countdown' && countdown(st, tickSound),
    p === 'open' && h('div', { class: 'timer' }, h('i')),
    h('p', { class: 'status' }, status));
}

// Slutfrågan
const hostQr = () => !st.hasHost && h('div', { class: 'join small' }, qrCard(t('newHost'), t('newHostText'), st.hostLink, 'hostcard'));
const ticks = (ids, yes, no) => h('ul', { class: 'ticks' }, st.players.map((p) => h('li', { class: `c${p.color}${ids.includes(p.id) ? ' done' : ''}${p.online ? '' : ' off'}` },
  h('span', null, p.name), h('small', null, ids.includes(p.id) ? yes : p.online ? no : t('offline')))));
function finalBet() {
  return h('div', { class: 'fin' }, h('h1', null, t('final')), tw('p', 'cat', st.fin.cat, st.fin.cat_en),
    h('ul', { class: 'rules' }, h('li', null, t('finRule1')), h('li', null, t('finRule2')), h('li', null, t('finRule3'))),
    ticks(st.fin.betIds, t('hasBet'), t('betting')), hostQr());
}
// Rubriken och frågan, som de flesta lägen i slutfrågan börjar med.
const finHead = (F) => [h('p', { class: 'meta' }, t('finalCat', tx(F, 'cat'))), tw('p', 'q', F.q, F.q_en)];
function finalAnswer() {
  return h('div', { class: 'fin' }, finHead(st.fin),
    h('div', { class: 'clock' }, countdown(st)), h('div', { class: 'timer' }, h('i')),
    ticks(st.fin.answered, t('hasAnswered'), t('typing')), hostQr());
}
function finalJudge() {
  return h('div', { class: 'fin' }, finHead(st.fin), h('p', { class: 'status' }, t('hostJudging')), hostQr());
}
// Poängen räknas upp eller ner, men bara första gången steget visas.
function rollScore(el, from, to) {
  const key = `${st.seq}`;
  if (counted === key || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { el.textContent = score(to); return; }
  counted = key;
  const t0 = performance.now(), ms = 1400;
  const step = (t) => {
    const x = Math.min(1, (t - t0) / ms), e = 1 - (1 - x) ** 3;
    el.textContent = score(Math.round(from + (to - from) * e));
    if (x < 1 && el.isConnected) requestAnimationFrame(step);
  };
  el.textContent = score(from);
  setTimeout(() => requestAnimationFrame(step), 700);
}
function finalReveal() {
  const F = st.fin, last = F.shown[F.shown.length - 1];
  const done = h('ul', { class: 'ticks' }, F.shown.map((r) => { const p = byId(r.id); return h('li', { class: `c${p.color} done` }, h('span', null, p.name), h('small', null, score(r.after))); }));
  if (F.step > F.count) {
    return h('div', { class: 'fin' }, finHead(F), tw('p', 'a', F.a, F.a_en), F.fact && tw('p', 'fact', F.fact, F.fact_en));
  }
  if (!last) return h('div', { class: 'fin' }, finHead(F), h('p', { class: 'status' }, t('nowReveal')));
  const p = byId(last.id), num = h('b', { class: 'num' });
  rollScore(num, last.before, last.after);
  return h('div', { class: 'fin' }, h('p', { class: 'meta' }, tx(F, 'q')),
    h('div', { class: `result c${p.color} ${last.ok ? 'ok' : 'no'}` },
      h('h2', null, p.name),
      h('p', { class: 'ans' }, last.answer === null ? t('noAnswer') : last.answer),
      h('p', { class: 'verdict' }, last.ok ? t('correct') : t('wrong')),
      h('p', { class: 'bet' }, last.noBet ? t('noBet') : t('betWas', last.bet, signed(last.ok ? last.bet : -last.bet))),
      num),
    done);
}
function end() {
  const ranks = st.ranks, top = ranks.filter((r) => r.place === 1).map((r) => byId(r.id).name);
  const title = top.length > 1 ? t('sharedWin', top) : t('wins', top[0]);
  return h('div', { class: 'final' }, h('h1', null, title),
    h('ol', null, ranks.map((r) => { const p = byId(r.id); return h('li', { class: `c${p.color}${r.place === 1 ? ' top' : ''}` },
      h('small', null, t('place', r.place)), h('span', null, p.name), h('b', null, score(p.score))); })));
}
function controls() {
  const b = (label, fn) => h('button', { onclick: fn }, label);
  const p = st.phase, out = [];
  const swapHost = () => confirmBtn('host', t('swapHost'), t('swapHostSure'), () => { showQr = true; act('newhost'); });
  if (p === 'board') {
    out.push(b(t(showQr ? 'hideQr' : 'showQr'), () => { showQr = !showQr; render(); }), st.hasHost && swapHost());
    out.push(confirmBtn('end', t('end'), t('endSure'), () => act('finish')));
  }
  if (p === 'intro') out.push(b(t('skipIntro'), () => act('skipintro')), b(t(st.intro.step < st.intro.count - 1 ? 'next' : 'toPractice'), () => act('next')));
  if (p === 'practice') out.push(b(t('skipPractice'), () => act('skippractice')));
  if (p === 'clue') out.push(b(t('openButtons'), () => act('open')));
  // Värdens mobil är borta: då kan datorn döma.
  if (p === 'buzzed' && !st.hostOnline) out.push(b(t('wrong'), () => act('judge', { ok: false })), b(t('right'), () => act('judge', { ok: true })));
  if (['clue', 'countdown', 'open', 'buzzed'].includes(p)) out.push(b(t('showA'), () => act('reveal')));
  if (p === 'reveal') out.push(b(t(st.clue.practice ? 'nextForReal' : 'next'), () => act('next')));
  if (p.startsWith('final') && st.hasHost && !st.hostOnline) out.push(swapHost());
  if (p === 'final-bet') out.push(st.fin.ready ? b(t('showQ'), () => act('fq')) : confirmBtn('fq', t('showQAnyway'), t('showQSure'), () => act('fq', { force: true })));
  if (p === 'final-answer') out.push(confirmBtn('stop', t('stop'), t('stopSure'), () => act('fstop')));
  if (p === 'final-reveal') out.push(b(t(st.fin.step < st.fin.count ? 'next' : st.fin.step === st.fin.count ? 'showRight' : 'showWinner'), () => act('fnext')));
  if (p === 'end') out.push(confirmBtn('new', t('newGame'), t('newGameSure'), () => act('newgame')));
  out.push(lang(), musicBtn());
  out.push(b(t('fullscreen'), () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})));
  return h('div', { class: 'ctl' }, out);
}
const VIEWS = { lobby, end, intro, practice, 'final-bet': finalBet, 'final-answer': finalAnswer, 'final-judge': finalJudge, 'final-reveal': finalReveal,
  board: () => (showQr ? joinCards(false) : board()) };
function render() {
  if (!st || st.role !== 'tv') return;
  const p = st.phase;
  if (p !== 'board') showQr = false;
  app.replaceChildren((VIEWS[p] || clue)());
  const fill = app.querySelector('.timer i');
  if (fill) fill.animate([{ transform: `scaleX(${timeLeft(st) / st.timer.total})` }, { transform: 'scaleX(0)' }], { duration: Math.max(1, timeLeft(st)), fill: 'forwards' });
  bar.hidden = p === 'lobby';
  if (p === 'lobby') return;
  bar.replaceChildren(h('div', { class: 'scores' }, st.players.map((x) => h('div', {
    class: `score c${x.color}${p === 'board' && x.turn ? ' turn' : ''}${st.clue && st.clue.locked.includes(x.id) && p !== 'reveal' ? ' out' : ''}${x.online ? '' : ' off'}` },
    h('b', null, score(x.score)), h('span', null, p === 'board' && x.turn ? t('picks', x.name) : x.name)))), controls());
}
connect('/events?tv=1', (s) => { prev = st; st = s; st.at = Date.now(); if (prev && prev.seq !== s.seq) confirming = null; sounds(prev, s); updateMusic(); render(); },
  (ok) => { offline.hidden = ok; });
