'use strict';
const app = document.querySelector('.phone .app');
const [, kind, token] = /^\/([jv])\/([\w-]{22})$/.exec(location.pathname) || [];
let st = null, earlyUntil = 0;
const act = (type, extra) => post('/api/action', { type, seq: st.seq, ...extra });
const big = (label, cls, fn) => h('button', { class: `big ${cls || ''}`, onclick: fn }, label);

function joinForm() {
  if (!token) return h('div', { class: 'msg' }, h('h1', null, 'Mellandagskampen'), h('p', null, 'Skanna QR-koden på TV:n för att gå med.'));
  const isHost = kind === 'v';
  const input = h('input', { id: 'name', maxlength: 14, autocomplete: 'given-name', enterkeyhint: 'go', required: true });
  const err = h('p', { class: 'err', role: 'alert' });
  const form = h('form', { class: 'msg', onsubmit: async (e) => {
    e.preventDefault();
    const r = await post('/api/join', isHost ? { token, host: true } : { token, name: input.value });
    if (r.error) { err.textContent = r.error; return; }
    history.replaceState(null, '', '/');
    reconnect();
  } }, h('h1', null, 'Mellandagskampen'), isHost ? h('p', null, 'Du blir värd. Svaren visas bara på den här mobilen.') : [h('label', { for: 'name' }, 'Vad heter du?'), input],
    err, h('button', { class: 'big' }, isHost ? 'Bli värd' : 'Gå med'));
  return form;
}
function buzz() {
  const me = st.players.find((p) => p.id === st.me);
  if (st.phase === 'clue' || (st.phase === 'countdown' && !st.clue.locked.includes(me.id))) {
    earlyUntil = Date.now() + 500;
    setTimeout(render, 510);
    act('buzz'); render(); return;
  }
  if (st.phase !== 'open' || Date.now() < earlyUntil) return;
  if (navigator.vibrate) navigator.vibrate(60);
  act('buzz');
}
function playerView() {
  const me = st.players.find((p) => p.id === st.me), k = st.clue, p = st.phase;
  const chooser = st.players.find((x) => x.turn);
  const hit = k && k.buzz ? st.players.find((x) => x.id === k.buzz) : null;
  let label = 'Vänta', cls = '', note = '';
  if (p === 'lobby') { label = 'Du är med'; note = 'Spelet startar snart.'; }
  if (p === 'board') { if (me.turn) label = 'Du väljer'; note = me.turn ? 'Säg kategori och poäng till värden.' : `${chooser ? chooser.name : 'Någon'} väljer fråga.`; }
  if (p === 'clue') { if (Date.now() < earlyUntil) label = 'För tidigt!'; cls = 'ready'; note = 'Lyssna på frågan. Tryck när knappen lyser.'; }
  if (p === 'countdown' && !k.locked.includes(me.id)) { label = Date.now() < earlyUntil ? 'För tidigt!' : countdown(st); cls = 'ready'; note = 'Gör dig redo. Tryck när knappen lyser.'; }
  if (p === 'open' || p === 'countdown') {
    if (k.locked.includes(me.id)) { label = 'Utslagen'; note = 'Fel svar. De andra får chansen.'; } else if (p === 'open') { label = 'TRYCK!'; cls = 'live'; note = 'Snabbast får svara.'; }
  }
  if (p === 'buzzed') { const mine = hit === me; label = mine ? 'Svara!' : 'För sent'; cls = mine ? 'mine' : ''; note = mine ? 'Du var snabbast.' : `${hit.name} var snabbast.`; }
  if (p === 'reveal') { if (hit === me && k.result === 'correct') label = 'Rätt!'; note = 'Svaret syns på TV:n.'; }
  if (p === 'final') { label = 'Slut'; note = 'Resultatet syns på TV:n.'; }
  // pointerdown är snabbare än click. Click behövs bara för tangentbord.
  return h('div', { class: `play c${me.color}` },
    h('header', null, h('span', null, me.name), h('b', null, score(me.score))),
    h('button', { class: `buzz ${cls}`, 'aria-disabled': cls !== 'live', onpointerdown: (e) => { e.preventDefault(); buzz(); },
      onclick: (e) => { if (e.detail === 0) buzz(); } }, label),
    h('p', { class: 'note', role: 'status' }, note));
}
function hostView() {
  const p = st.phase, k = st.clue, kids = [];
  if (p === 'lobby') {
    const n = st.players.length;
    kids.push(h('p', { class: 'note' }, 'Be alla skanna QR-koden på TV:n.'),
      h('ul', { class: 'names' }, st.players.map((x) => h('li', { class: `c${x.color}` }, x.name))),
      h('div', { class: 'foot' }, n >= 2 ? big('Starta spelet', 'go', () => act('start')) : h('p', { class: 'note' }, 'Minst två spelare behövs.')));
  } else if (p === 'board') {
    const chooser = st.players.find((x) => x.turn);
    kids.push(h('p', { class: `who c${chooser ? chooser.color : 0}` }, `${chooser ? chooser.name : 'Någon'} väljer`),
      h('div', { class: 'mini' }, st.cats.map((name, c) => h('div', { class: 'row' }, h('span', null, name),
        [0, 1, 2, 3, 4].map((r) => h('button', { disabled: st.used.includes(`${c},${r}`), 'aria-label': `${name} ${(r + 1) * 100}`, onclick: () => act('select', { c, r }) }, (r + 1) * 100))))),
      h('details', null, h('summary', null, 'Rätta poäng'),
        st.players.map((t) => h('div', { class: 'adj' }, h('span', null, `${t.name}: ${score(t.score)}`),
          h('button', { 'aria-label': `Minus 100 för ${t.name}`, onclick: () => act('adjust', { id: t.id, delta: -100 }) }, '\u2212100'),
          h('button', { 'aria-label': `Plus 100 för ${t.name}`, onclick: () => act('adjust', { id: t.id, delta: 100 }) }, '+100')))));
  } else if (k) {
    kids.push(h('p', { class: 'meta' }, `${k.cat}, ${k.value} poäng${k.double ? ' (dubbla!)' : ''}`), h('p', { class: 'q' }, k.q),
      h('p', { class: 'secret' }, h('small', null, 'Svar, visa ingen'), k.a));
    const foot = [];
    if (p === 'clue') foot.push(h('p', { class: 'note' }, 'Läs frågan högt. Öppna sedan knapparna.'), big('Öppna knapparna', 'go', () => act('open')));
    if (p === 'countdown') foot.push(h('p', { class: 'note' }, 'Knapparna öppnas om ', countdown(st)));
    if (p === 'open') foot.push(h('p', { class: 'note' }, 'Väntar på den snabbaste...'));
    const hit = st.players.find((x) => x.id === k.buzz);
    if (p === 'buzzed') foot.push(h('p', { class: `who c${hit.color}` }, `${hit.name} svarar`),
      h('div', { class: 'two' }, big('Fel', 'bad', () => act('judge', { ok: false })), big('Rätt', 'good', () => act('judge', { ok: true }))));
    if (['clue', 'countdown', 'open'].includes(p)) foot.push(h('button', { class: 'wide', onclick: () => act('reveal') }, 'Hoppa över och visa svaret'));
    if (p === 'reveal') foot.push(big('Nästa fråga', '', () => act('next')));
    kids.push(h('div', { class: 'foot' }, foot));
  } else kids.push(h('p', { class: 'note' }, 'Slut! Resultatet syns på TV:n.'));
  return h('div', { class: 'hosting' }, h('header', null, h('span', null, 'Du är värd', h('small', null, `${st.left} frågor kvar`))), kids);
}
function render() {
  if (!st) return;
  if (st.role === 'guest') { if (!app.querySelector('form') || !token) app.replaceChildren(joinForm()); return; }
  const wasOpen = app.querySelector('details') && app.querySelector('details').open;
  app.replaceChildren(st.role === 'host' ? hostView() : playerView());
  if (wasOpen && app.querySelector('details')) app.querySelector('details').open = true;
}
const reconnect = connect('/events', (s) => {
  st = s; st.at = Date.now(); render();
}, (ok) => { document.querySelector('.phone .offline').hidden = ok; });
