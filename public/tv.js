'use strict';
const app = document.querySelector('.tv .app');
const bar = document.querySelector('.tv .bar');
let st = null, prev = null, showQr = false, confirming = null, counted = '';
const byId = (id) => st.players.find((p) => p.id === id);
const act = (type, extra) => post('/api/action', { type, seq: st.seq, ...extra });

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
  } }, !ready ? 'Slå på ljudet' : musicOn ? 'Stäng av musiken' : 'Spela musik');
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
// Riktig frågesportssummer: två lite ostämda fyrkantsvågor som "surrar",
// följt av ett klingande pling i spelarens egen ton så att man hör vem det var.
function buzzer(f) {
  if (!soundReady()) return;
  const t = ac.currentTime, out = ac.createGain(), lp = ac.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 2400;
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(0.32, t + 0.015);
  out.gain.setValueAtTime(0.32, t + 0.42);
  out.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
  lp.connect(out).connect(ac.destination);
  for (const [hz, type] of [[138, 'square'], [146, 'square'], [277, 'sawtooth']]) {
    const o = ac.createOscillator(); o.type = type; o.frequency.value = hz;
    o.connect(lp); o.start(t); o.stop(t + 0.6);
  }
  for (const [i, m] of [[0, 2], [1, 3]]) {
    const o = ac.createOscillator(), g = ac.createGain(), s = t + 0.58 + i * 0.11;
    o.type = 'sine'; o.frequency.value = f * m / 2; // grundton och kvint
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(0.28, s + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.7);
    o.connect(g).connect(ac.destination); o.start(s); o.stop(s + 0.75);
  }
}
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
  else if (b.phase === 'buzzed') { const f = [330, 392, 440, 523, 587, 659, 740, 784][b.players.find((p) => p.id === b.clue.buzz).color]; buzzer(f); }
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
    st.hostLink && qrCard('Värd', 'Bara värden skannar den här', st.hostLink, 'hostcard'),
    qrCard('Spelare', 'Skanna med mobilkameran', st.playLink, ''),
    h('section', { class: 'people' }, h('h2', null, st.players.length ? `${st.players.length} med` : 'Vilka är med?'),
      h('ul', null, st.players.map((p) => h('li', { class: `c${p.color}${p.online ? '' : ' off'}` }, h('span', null, p.name),
        lobby && h('button', { class: 'x', 'aria-label': `Ta bort ${p.name}`, onclick: () => act('kick', { id: p.id }) }, '×')))),
      h('p', null, !st.hasHost ? 'Värden är inte med än' : st.hostOnline ? 'Värden är redo' : 'Värdens mobil är frånkopplad')));
}
function lobby() {
  const ready = st.hasHost && st.players.length >= 2, chosen = st.boards[st.pick];
  return h('div', { class: 'lobby' }, h('h1', null, 'Mellandagskampen'),
    joinCards(true),
    h('div', { class: 'pick' }, st.boards.map((b, i) => h('button', { class: i === st.pick ? 'on' : '', 'aria-pressed': String(i === st.pick),
      onclick: () => act('pick', { b: i }) }, b.name, b.played && h('small', null, 'spelad')))),
    h('div', { class: 'starts' },
      h('button', { class: 'go', disabled: !ready, onclick: () => act('start', { intro: true }) }, ready ? `Starta ${chosen.name} med genomgång` : st.hasHost ? 'Minst två spelare behövs' : 'Värden behöver gå med först'),
      ready && h('button', { class: 'alt', onclick: () => act('start') }, 'Starta utan genomgång')), musicBtn());
}
// Genomgången: en bild i taget, stor text.
function intro() {
  const I = st.intro;
  return h('div', { class: 'intro' }, h('p', { class: 'meta' }, `Så spelar vi, ${I.step + 1} av ${I.count}`), h('h1', null, I.title),
    h('ul', null, I.lines.map((x) => h('li', null, x))));
}
const TRIAL = 'Övningsfråga – poängen räknas inte';
// Övningstavlan: riktiga kategorier, tomma rutor och en enda ruta med Övning i mitten.
const trialAt = () => [Math.floor((st.cats.length - 1) / 2), 2];
function practice() {
  const [pc, pr] = trialAt();
  return h('div', { class: 'boardwrap' }, h('p', { class: 'banner' }, `${TRIAL}. Välj rutan Övning.`),
    h('div', { class: 'board' }, st.cats.map((name, c) => h('div', { class: 'col' }, h('h2', null, name),
      [0, 1, 2, 3, 4].map((r) => (c === pc && r === pr
        ? h('button', { class: 'door trial', 'aria-label': 'Övningsfråga', onclick: () => act('select', { practice: true }) }, h('span', null, 'Övning'))
        : h('button', { class: 'door used', disabled: true, 'aria-hidden': 'true' })))))));
}
function board() {
  const grid = h('div', { class: 'board' }, st.cats.map((name, c) => h('div', { class: 'col' }, h('h2', null, name),
    [0, 1, 2, 3, 4].map((r) => {
      const used = st.used.includes(`${c},${r}`), w = used && byId(st.won[`${c},${r}`]);
      // Besvarade rutor får vinnarens färg och namn.
      return h('button', { class: 'door' + (used ? ' used' : '') + (w ? ` won c${w.color}` : ''), disabled: used, 'aria-label': `${name} ${(r + 1) * 100}${w ? `, ${w.name}` : ''}`,
        onclick: () => act('select', { c, r }) }, w ? h('em', null, w.name) : used ? '' : h('span', null, (r + 1) * 100));
    }))));
  // Efter genomgången syns en rad tills första rutan väljs.
  return st.fresh ? h('div', { class: 'boardwrap' }, h('p', { class: 'banner' }, 'Nu kör vi på riktigt!'), grid) : grid;
}
function clue() {
  const k = st.clue, p = st.phase;
  const hit = k.buzz ? byId(k.buzz) : null;
  const teamCls = hit && (p === 'buzzed' || p === 'reveal') ? ` hit c${hit.color}` : '';
  let status = '';
  if (p === 'clue') status = 'Lyssna på frågan. Vänta med knappen.';
  if (p === 'countdown') status = 'Gör er redo';
  if (p === 'open') status = 'Tryck nu!';
  if (p === 'buzzed') status = `${hit.name} svarar`;
  if (p === 'reveal') status = k.result === 'correct' ? `Rätt! ${k.value} poäng till ${hit.name}` : k.result === 'timeout' ? 'Tiden är ute' : 'Ingen poäng den här gången';
  if (p === 'reveal' && k.practice) status += '. Poängen nollas sedan.';
  return h('div', { class: `clue ${p}${teamCls}` },
    k.practice && h('p', { class: 'trial' }, TRIAL),
    h('p', { class: 'meta' }, `${k.cat}, ${k.value} poäng`, k.double && h('b', null, 'Dubbla poäng')),
    h('p', { class: 'q' }, k.q),
    p === 'reveal' && h('p', { class: 'a' }, k.a),
    p === 'reveal' && k.fact && h('p', { class: 'fact' }, k.fact),
    p === 'countdown' && countdown(st, tickSound),
    p === 'open' && h('div', { class: 'timer' }, h('i')),
    h('p', { class: 'status' }, status));
}

// Slutfrågan
const hostQr = () => !st.hasHost && h('div', { class: 'join small' }, qrCard('Ny värd', 'Skanna med värdens nya mobil', st.hostLink, 'hostcard'));
const ticks = (ids, yes, no) => h('ul', { class: 'ticks' }, st.players.map((p) => h('li', { class: `c${p.color}${ids.includes(p.id) ? ' done' : ''}${p.online ? '' : ' off'}` },
  h('span', null, p.name), h('small', null, ids.includes(p.id) ? yes : p.online ? no : 'frånkopplad'))));
function finalBet() {
  return h('div', { class: 'fin' }, h('h1', null, 'Slutfrågan'), h('p', { class: 'cat' }, st.fin.cat),
    h('ul', { class: 'rules' },
      h('li', null, 'Ni ser bara kategorin. Frågan kommer när alla har satsat.'),
      h('li', null, 'Satsa i hemlighet på mobilen: upp till alla dina poäng, eller upp till 500 om du har mindre.'),
      h('li', null, 'Rätt svar ger det du satsat. Fel svar tar det.')),
    ticks(st.fin.betIds, 'har satsat', 'satsar...'), hostQr());
}
function finalAnswer() {
  return h('div', { class: 'fin' }, h('p', { class: 'meta' }, `Slutfrågan: ${st.fin.cat}`), h('p', { class: 'q' }, st.fin.q),
    h('div', { class: 'clock' }, countdown(st)), h('div', { class: 'timer' }, h('i')),
    ticks(st.fin.answered, 'har svarat', 'skriver...'), hostQr());
}
function finalJudge() {
  return h('div', { class: 'fin' }, h('p', { class: 'meta' }, `Slutfrågan: ${st.fin.cat}`), h('p', { class: 'q' }, st.fin.q),
    h('p', { class: 'status' }, 'Värden rättar...'), hostQr());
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
    return h('div', { class: 'fin' }, h('p', { class: 'meta' }, `Slutfrågan: ${F.cat}`), h('p', { class: 'q' }, F.q),
      h('p', { class: 'a' }, F.a), F.fact && h('p', { class: 'fact' }, F.fact));
  }
  if (!last) {
    return h('div', { class: 'fin' }, h('p', { class: 'meta' }, `Slutfrågan: ${F.cat}`), h('p', { class: 'q' }, F.q),
      h('p', { class: 'status' }, 'Nu visar vi svaren, från lägst poäng till högst.'));
  }
  const p = byId(last.id), num = h('b', { class: 'num' });
  rollScore(num, last.before, last.after);
  return h('div', { class: 'fin' }, h('p', { class: 'meta' }, F.q),
    h('div', { class: `result c${p.color} ${last.ok ? 'ok' : 'no'}` },
      h('h2', null, p.name),
      h('p', { class: 'ans' }, last.answer === null ? 'Inget svar' : last.answer),
      h('p', { class: 'verdict' }, last.ok ? 'Rätt!' : 'Fel'),
      h('p', { class: 'bet' }, last.noBet ? 'Satsade inget' : `Insats ${last.bet}: ${signed(last.ok ? last.bet : -last.bet)}`),
      num),
    done);
}
function end() {
  const ranks = st.ranks, top = ranks.filter((r) => r.place === 1).map((r) => byId(r.id).name);
  const title = top.length > 1 ? `Delad seger: ${top.slice(0, -1).join(', ')} och ${top[top.length - 1]}!` : `${top[0]} vinner!`;
  return h('div', { class: 'final' }, h('h1', null, title),
    h('ol', null, ranks.map((r) => { const p = byId(r.id); return h('li', { class: `c${p.color}${r.place === 1 ? ' top' : ''}` },
      h('small', null, `${r.place}:${r.place <= 2 ? 'a' : 'e'}`), h('span', null, p.name), h('b', null, score(p.score))); })));
}
function controls() {
  const b = (label, fn) => h('button', { onclick: fn }, label);
  const p = st.phase, out = [];
  const swapHost = () => confirmBtn('host', 'Byt värdmobil', 'Säker? Ny QR visas', () => { showQr = true; act('newhost'); });
  if (p === 'board') {
    out.push(b(showQr ? 'Dölj QR' : 'Visa QR', () => { showQr = !showQr; render(); }), st.hasHost && swapHost());
    out.push(confirmBtn('end', 'Avsluta', 'Säker? Till slutfrågan', () => act('finish')));
  }
  if (p === 'intro') out.push(b('Hoppa över genomgången', () => act('skipintro')), b(st.intro.step < st.intro.count - 1 ? 'Nästa' : 'Till övningsfrågan', () => act('next')));
  if (p === 'practice') out.push(b('Hoppa över övningen', () => act('skippractice')));
  if (p === 'clue') out.push(b('Öppna knapparna', () => act('open')));
  // Värdens mobil är borta: då kan datorn döma.
  if (p === 'buzzed' && !st.hostOnline) out.push(b('Fel', () => act('judge', { ok: false })), b('Rätt', () => act('judge', { ok: true })));
  if (['clue', 'countdown', 'open', 'buzzed'].includes(p)) out.push(b('Visa svaret', () => act('reveal')));
  if (p === 'reveal') out.push(b(st.clue.practice ? 'Nästa: nu kör vi på riktigt' : 'Nästa', () => act('next')));
  if (p.startsWith('final') && st.hasHost && !st.hostOnline) out.push(swapHost());
  if (p === 'final-bet') out.push(st.fin.ready ? b('Visa frågan', () => act('fq')) : confirmBtn('fq', 'Visa frågan ändå', 'Säker? Saknade insatser blir 0', () => act('fq', { force: true })));
  if (p === 'final-answer') out.push(confirmBtn('stop', 'Stoppa tiden', 'Säker? Inga fler svar', () => act('fstop')));
  if (p === 'final-reveal') out.push(b(st.fin.step < st.fin.count ? 'Nästa' : st.fin.step === st.fin.count ? 'Visa rätt svar' : 'Visa vinnaren', () => act('fnext')));
  if (p === 'end') out.push(confirmBtn('new', 'Nytt spel', 'Säker? Tillbaka till start', () => act('newgame')));
  out.push(musicBtn());
  out.push(b('Helskärm', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})));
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
  bar.replaceChildren(h('div', { class: 'scores' }, st.players.map((t) => h('div', {
    class: `score c${t.color}${p === 'board' && t.turn ? ' turn' : ''}${st.clue && st.clue.locked.includes(t.id) && p !== 'reveal' ? ' out' : ''}${t.online ? '' : ' off'}` },
    h('b', null, score(t.score)), h('span', null, p === 'board' && t.turn ? `${t.name} väljer` : t.name)))), controls());
}
connect('/events?tv=1', (s) => { prev = st; st = s; st.at = Date.now(); if (prev && prev.seq !== s.seq) confirming = null; sounds(prev, s); updateMusic(); render(); },
  (ok) => { document.querySelector('.tv .offline').hidden = ok; });
