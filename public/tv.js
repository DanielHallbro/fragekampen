'use strict';
const app = document.querySelector('.tv .app');
const bar = document.querySelector('.tv .bar');
let st = null, prev = null, showQr = false, confirming = null;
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
function updateMusic() {
  if (!setMusic || !st) return;
  const p = st.phase;
  // Tyst när någon svarar, så att alla hör.
  setMusic(!musicOn || p === 'buzzed' ? null : ['clue', 'countdown', 'open'].includes(p) ? 'fundera' : 'hiss');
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
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * step;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + step * 2.2);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + step * 2.3);
  });
}
let ticked = '';
function tickSound(n) {
  if (ticked === `${st.seq}.${n}`) return;
  ticked = `${st.seq}.${n}`;
  tone([440], 0.1);
}
function sounds(a, b) {
  if (!a || a.seq === b.seq) return;
  if (b.phase === 'clue') tone(b.clue.double ? [523, 659, 784, 1047, 1319] : [392, 523]);
  else if (b.phase === 'buzzed') { const f = [330, 392, 440, 523, 587, 659, 740, 784][b.players.find((p) => p.id === b.clue.buzz).color]; tone([f, f], 0.12, 'square'); }
  else if (a.phase === 'buzzed' && b.phase === 'countdown') tone([196, 147], 0.2, 'sawtooth');
  else if (b.phase === 'open') tone([880], 0.12);
  else if (b.phase === 'reveal') tone(b.clue.result === 'correct' ? [523, 659, 784, 1047] : [262, 196], 0.13);
  else if (b.phase === 'final') tone([523, 659, 784, 1047, 784, 1047, 1319], 0.16);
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
  const ready = st.hasHost && st.players.length >= 2;
  return h('div', { class: 'lobby' }, h('h1', null, 'Mellandagskampen'),
    joinCards(true),
    h('button', { class: 'go', disabled: !ready, onclick: () => act('start') }, ready ? 'Starta spelet' : st.hasHost ? 'Minst två spelare behövs' : 'Värden behöver gå med först'), musicBtn());
}
function board() {
  return h('div', { class: 'board' }, st.cats.map((name, c) => h('div', { class: 'col' }, h('h2', null, name),
    [0, 1, 2, 3, 4].map((r) => {
      const used = st.used.includes(`${c},${r}`);
      return h('button', { class: 'door' + (used ? ' used' : ''), disabled: used, 'aria-label': `${name} ${(r + 1) * 100}`,
        onclick: () => act('select', { c, r }) }, used ? '' : h('span', null, (r + 1) * 100));
    }))));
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
  return h('div', { class: `clue ${p}${teamCls}` },
    h('p', { class: 'meta' }, `${k.cat}, ${k.value} poäng`, k.double && h('b', null, 'Dubbla poäng')),
    h('p', { class: 'q' }, k.q),
    p === 'reveal' && h('p', { class: 'a' }, k.a),
    p === 'countdown' && countdown(st, tickSound),
    p === 'open' && h('div', { class: 'timer' }, h('i')),
    h('p', { class: 'status' }, status));
}
function final() {
  const rank = [...st.players].sort((a, b) => b.score - a.score);
  const top = rank.filter((p) => p.score === rank[0].score);
  return h('div', { class: 'final' }, h('h1', null, top.length > 1 ? 'Oavgjort!' : `${top[0].name} vinner!`),
    h('ol', null, rank.map((p) => h('li', { class: `c${p.color}` }, h('span', null, p.name), h('b', null, score(p.score))))));
}
function controls() {
  const b = (label, fn) => h('button', { onclick: fn }, label);
  const p = st.phase, out = [];
  if (p === 'board') {
    out.push(b(showQr ? 'Dölj QR' : 'Visa QR', () => { showQr = !showQr; render(); }), st.hasHost && confirmBtn('host', 'Byt värdmobil', 'Säker? Ny QR visas', () => { showQr = true; act('newhost'); }));
    out.push(confirmBtn('end', 'Avsluta', 'Säker? Visa vinnaren', () => act('finish')));
  }
  if (p === 'clue') out.push(b('Öppna knapparna', () => act('open')));
  if (['clue', 'countdown', 'open', 'buzzed'].includes(p)) out.push(b('Visa svaret', () => act('reveal')));
  if (p === 'reveal') out.push(b('Nästa', () => act('next')));
  if (p === 'final') out.push(confirmBtn('new', 'Nytt spel', 'Säker? Poängen nollas', () => act('newgame')));
  out.push(musicBtn());
  out.push(b('Helskärm', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})));
  return h('div', { class: 'ctl' }, out);
}
function render() {
  if (!st || st.role !== 'tv') return;
  const p = st.phase;
  if (p !== 'board') showQr = false;
  app.replaceChildren(p === 'lobby' ? lobby() : p === 'final' ? final() : p === 'board' ? (showQr ? joinCards(false) : board()) : clue());
  const fill = app.querySelector('.timer i');
  if (fill) fill.animate([{ transform: `scaleX(${timeLeft(st) / st.clue.total})` }, { transform: 'scaleX(0)' }], { duration: Math.max(1, timeLeft(st)), fill: 'forwards' });
  bar.hidden = p === 'lobby';
  if (p === 'lobby') return;
  bar.replaceChildren(h('div', { class: 'scores' }, st.players.map((t) => h('div', {
    class: `score c${t.color}${p === 'board' && t.turn ? ' turn' : ''}${st.clue && st.clue.locked.includes(t.id) && p !== 'reveal' ? ' out' : ''}` },
    h('b', null, score(t.score)), h('span', null, p === 'board' && t.turn ? `${t.name} väljer` : t.name)))), controls());
}
connect('/events?tv=1', (s) => { prev = st; st = s; st.at = Date.now(); if (prev && prev.seq !== s.seq) confirming = null; sounds(prev, s); updateMusic(); render(); },
  (ok) => { document.querySelector('.tv .offline').hidden = ok; });
