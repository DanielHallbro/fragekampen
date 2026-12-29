'use strict';
const app = document.querySelector('.tv .app');
const bar = document.querySelector('.tv .bar');
let st = null, prev = null, showQr = false, confirming = null, counted = '';
// stopped: the game is shut down, with the button (true or 'quit') or by the Mac app itself ('no-activity'). quitErr: the error if the button failed.
let stopped = false, quitErr = '';
const byId = (id) => st.players.find((p) => p.id === id);
const act = (type, extra) => post('/api/action', { type, seq: st.seq, ...extra });
const offline = document.querySelector('.tv .offline');
// The TV in Swedish shows only Swedish. In English, Swedish is shown smaller below, if it differs.
const tw = (tag, cls, sv, en) => twin(tag, cls, sv, en, true);
const lang = () => langBtn(() => { offline.textContent = t('lostTv'); render(); renderModal(); });
// Shut down the game: the server saves and exits. Then the TV shows that the window can be closed, instead of that the connection was lost.
async function quitGame() {
  quitErr = '';
  const r = await post('/api/quit', {});
  if (r && r.ok) { stopped = true; offline.hidden = true; } else quitErr = loc(r.error, r.error_en);
  render();
}
function stoppedView() {
  if (stopped === 'no-activity') return h('div', { class: 'stopped' }, h('h1', null, 'Frågekampen'), h('p', null, t('quitIdle')));
  return h('div', { class: 'stopped' }, h('h1', null, 'Frågekampen'), h('p', null, t('quitDone')), h('p', { class: 'meta' }, t('quitAgain')));
}
offline.textContent = t('lostTv');

// Sound
let ac = null, setMusic = null, musicOn = true;
try { musicOn = localStorage.getItem('musik') !== 'av'; } catch { /* without storage it works too */ }
const soundReady = () => !!ac && ac.state === 'running';
// The browser only lets sound through after a tap on the page.
function wakeSound() {
  if (!ac) {
    ac = new AudioContext();
    setMusic = createMusic(ac);
    ac.addEventListener('statechange', () => {
      updateMusic();
      // Swap only the sound button, and after a while, so an ongoing click isn't lost.
      setTimeout(() => { const el = document.querySelector('.tv .music'); if (el) el.replaceWith(musicBtn()); }, 300);
    });
  }
  if (ac.state !== 'running') ac.resume().catch(() => {});
}
for (const type of ['pointerdown', 'click', 'keydown']) document.addEventListener(type, wakeSound);
// Which song belongs to which state. Everything else gets "hiss".
// The walkthrough and the practice board have the board's music, the practice question has the question music.
const MUSIC = { intro: 'hiss', practice: 'hiss', clue: 'fraga', countdown: 'fraga', open: 'fraga', tiebreak: 'vanta',
  'final-bet': 'vanta', 'final-answer': 'final', 'final-judge': 'vanta', 'final-reveal': 'vanta' };
function updateMusic() {
  if (!setMusic || !st) return;
  const p = st.phase;
  // Silent when someone answers, so everyone hears. Lower while the host reads the question and when the answers are shown.
  // The final question's music follows the real time left, even if the page is reloaded midway.
  setMusic(!musicOn || p === 'buzzed' ? null : MUSIC[p] || 'hiss', p === 'clue' || p === 'final-reveal', st.timer && st.timer.from ? serverNow() - st.timer.from : 0);
}
function musicBtn() {
  const ready = soundReady();
  return h('button', { class: 'music', onclick: () => {
    if (!ready) { wakeSound(); return; }
    musicOn = !musicOn;
    try { localStorage.setItem('musik', musicOn ? 'på' : 'av'); } catch { /* see above */ }
    updateMusic(); render();
  } }, t(!ready ? 'soundOn' : musicOn ? 'musicOff' : 'musicOn'));
}
function tone(freqs, step = 0.1, type = 'triangle') {
  if (!soundReady()) return;
  freqs.forEach((f, i) => {
    if (!f) return; // 0 is a rest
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
// Sounds tied to a server time (the buttons light up, the answer time runs out) play once per occasion.
const played = new Set();
function once(key, fn) { if (!played.has(key)) { played.add(key); fn(); } }
// Fanfare for double points: drum roll, rising fanfare and a chord.
function doubleFanfare() {
  tone([196, 196, 196, 196, 196, 196, 196, 196], 0.045, 'square');
  setTimeout(() => tone([392, 523, 659, 784, 0, 659, 784, 1047], 0.11, 'square'), 380);
  setTimeout(() => { tone([1047], 0.5); tone([1319], 0.5); tone([1568], 0.5); }, 1300);
}
function sounds(a, b) {
  if (!a || a.seq === b.seq) return;
  if (b.phase === 'clue' && b.clue.double && a.phase !== 'clue') doubleFanfare();
  else if (b.phase === 'clue') tone([392, 523]);
  else if (b.phase === 'tiebreak') tone([392, 0, 392, 523, 0, 523, 659, 784], 0.12, 'square');
  else if (b.phase === 'buzzed') { buzzer(BUZZ_HZ[b.players.find((p) => p.id === b.clue.buzz).color]); }
  else if (a.phase === 'buzzed' && b.phase === 'countdown') tone([196, 147], 0.2, 'sawtooth');
  // Equally fast: the same little signal as the tiebreaker, then the countdown runs as usual.
  else if (b.phase === 'countdown' && b.clue.rerace) tone([392, 0, 392, 523, 0, 523, 659, 784], 0.12, 'square');
  else if (b.phase === 'final-answer') tone([880], 0.12);
  else if (b.phase === 'reveal') tone(b.clue.result === 'correct' ? RIGHT : WRONG, 0.13);
  else if (b.phase === 'final-bet') tone([392, 494, 587, 784], 0.18);
  else if (b.phase === 'final-judge') tone([660, 440], 0.15);
  else if (b.phase === 'final-reveal' && a.phase === 'final-reveal') {
    const r = b.fin.shown[b.fin.step - 1];
    tone(b.fin.step > b.fin.count ? [392, 523, 659] : r && r.ok ? RIGHT : WRONG, 0.13);
  } else if (b.phase === 'end') {
    // Small fanfare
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
// redraw: what is redrawn when the button changes text (the lobby or the saved rounds box).
function confirmBtn(id, label, sure, fn, redraw = render) {
  const on = confirming === id;
  return h('button', { class: on ? 'warn' : '', onclick: () => {
    if (on) { confirming = null; fn(); return; }
    confirming = id; redraw();
    setTimeout(() => { if (confirming === id) { confirming = null; redraw(); } }, 4000);
  } }, on ? sure : label);
}

// The boxes on top of the lobby: "Byt omgång", "Fler inställningar" and saved rounds. They are outside app, so they aren't redrawn
// by mistake when the server sends a new state and what you type stays. dlg = null (closed), { mode: 'rounds' },
// { mode: 'menu' }, { mode: 'save', name, err } or { mode: 'list', items, max, maxName, err, msg, edit, editName }.
// The list is fetched from /api/sparade (only on the computer). "Byt omgång" and the settings have no fields, so they are redrawn with every
// new state (see render), and focus stays on the same button.
const modal = document.querySelector('.tv .modal');
let dlg = null, dlgFrom = null, keyed = new Map();
const LIVE = ['rounds', 'menu'];
// The confirmations in the settings. They stay when the server sends a new state, but not when the box is closed.
const MENU_CONFIRMS = ['unplay', 'wipe'];
function closeDlg() {
  if (dlg && dlg.mode === 'menu' && MENU_CONFIRMS.includes(confirming)) confirming = null;
  dlg = null; renderModal();
  // Back to the button that opened the box, if it is still in the lobby.
  const back = dlgFrom && (document.querySelector(`.tv .lobby .${dlgFrom}`) || document.querySelector('.tv .lobby .change'));
  dlgFrom = null;
  if (back && back.focus) back.focus();
}
function openDlg(mode, from) { dlg = { mode, fresh: true }; dlgFrom = from; renderModal(); }
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && dlg) closeDlg();
  // Tab stays inside the box.
  else if (e.key === 'Tab' && dlg && modal.querySelectorAll) {
    const els = [...modal.querySelectorAll('button:not([disabled]), a[href], input:not([type=file])')];
    if (!els.length) return;
    const i = els.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); els[els.length - 1].focus(); } else if (!e.shiftKey && (i === -1 || i === els.length - 1)) { e.preventDefault(); els[0].focus(); }
  }
});
// A click outside the box closes it, except when you are typing something (save, rename). Both press and release must be outside.
let downOutside = false;
modal.addEventListener('pointerdown', (e) => { downOutside = e.target === modal; });
modal.addEventListener('click', (e) => {
  const out = downOutside && e.target === modal;
  downOutside = false;
  if (out && dlg && (LIVE.includes(dlg.mode) || (dlg.mode === 'list' && !dlg.edit))) closeDlg();
});
function openSave() { dlg = { mode: 'save', name: '', err: '' }; dlgFrom = 'save'; renderModal(); }
// Opened from "Byt omgång". dlgFrom stays, so "Byt omgång" gets focus when the list is closed.
async function openSaved(msg = '') {
  dlg = { mode: 'list', items: null, err: '', msg, edit: null, editName: '' };
  renderModal();
  const r = await getJson('/api/sparade');
  if (!dlg || dlg.mode !== 'list') return;
  if (r.error) dlg.err = loc(r.error, r.error_en);
  else Object.assign(dlg, { items: r.saved, max: r.max, maxName: r.maxName, maxImport: r.maxImport });
  renderModal();
}
// A request from the box. The error is shown in the box, in the device's language. Returns the answer, or null on error.
async function savedCall(url, body) {
  const r = await post(url, body);
  if (!dlg) return null;
  if (r.error || !r.ok) { dlg.err = r.error ? loc(r.error, r.error_en) : t('tryAgain'); dlg.msg = ''; renderModal(); return null; }
  return r;
}
const nameInput = (id, value, set) => h('input', { id, value, maxlength: 40, autocomplete: 'off', enterkeyhint: 'done',
  oninput: (e) => { set(e.target.value); } });
function saveForm() {
  const input = nameInput('savename', dlg.name, (v) => { dlg.name = v; });
  const el = h('form', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('saveRound'), onsubmit: async (e) => {
    e.preventDefault();
    if (await savedCall('/api/sparade', { name: dlg.name })) closeDlg();
  } }, h('h2', null, t('saveRound')), h('p', null, t('saveRoundText')),
  h('label', { for: 'savename' }, t('roundName')), input,
  dlg.err && h('p', { class: 'notice', role: 'alert' }, dlg.err),
  h('div', { class: 'row' }, h('button', { class: 'go' }, t('save')), h('button', { type: 'button', class: 'alt', onclick: closeDlg }, t('cancel'))));
  return { el, input };
}
function savedList() {
  const D = dlg, items = D.items;
  const day = (ms) => new Date(ms).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'sv-SE');
  const row = (x) => {
    if (D.edit === x.id) {
      return h('li', { class: 'saved on' }, h('form', { class: 'rename', onsubmit: async (e) => {
        e.preventDefault();
        if (await savedCall('/api/sparade/rename', { id: x.id, name: D.editName })) openSaved(t('renamedRound'));
      } }, h('label', { for: 'rename' }, t('newName')), nameInput('rename', D.editName, (v) => { D.editName = v; }),
      h('button', { class: 'go' }, t('saveName')), h('button', { type: 'button', class: 'alt', onclick: () => { D.edit = null; D.err = ''; renderModal(); } }, t('cancel'))));
    }
    return h('li', { class: 'saved' },
      h('div', { class: 'sname' }, h('b', null, x.name), h('small', null, `${x.cats.map((c) => loc(c.name, c.name_en)).join(', ')} · ${t('savedOn', day(x.at))}`)),
      h('button', { class: 'go', onclick: async () => { if (await savedCall('/api/sparade/start', { id: x.id })) closeDlg(); } }, t('chooseSaved')),
      h('button', { class: 'alt', onclick: () => { Object.assign(D, { edit: x.id, editName: x.name, err: '', msg: '' }); renderModal(); } }, t('renameCat')),
      // Export: the server sends the file as a download, so the page stays.
      h('a', { class: 'btn alt', href: `/api/sparade/export?id=${encodeURIComponent(x.id)}`, download: true }, t('exportRound')),
      confirmBtn(`del.${x.id}`, t('delCat'), t('delCatSure'), async () => { if (await savedCall('/api/sparade/delete', { id: x.id })) openSaved(t('deletedRound')); }, renderModal));
  };
  // Import: the file is read here and sent as JSON to the server, which checks everything.
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: (e) => importFile(e.target) });
  return h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('savedRounds') },
    h('h2', null, items ? t('savedTitle', items.length, D.max) : t('savedRounds')),
    !items && !D.err && h('p', null, t('loading')),
    items && !items.length && h('p', null, t('noSaved')),
    items && items.length > 0 && h('ul', { class: 'savedlist' }, items.map(row)),
    D.msg && h('p', { class: 'ok', role: 'status' }, D.msg),
    D.err && h('p', { class: 'notice', role: 'alert' }, D.err),
    items && h('p', null, t('shareHint')),
    h('div', { class: 'row' }, items && file, items && h('button', { type: 'button', class: 'alt', onclick: () => file.click() }, t('importRound')),
      h('button', { type: 'button', class: 'alt', onclick: closeDlg }, t('close'))));
}
async function importFile(input) {
  const f = input.files && input.files[0];
  input.value = '';
  if (!f || !dlg) return;
  const fault = (msg) => { if (!dlg) return; dlg.err = msg; dlg.msg = ''; renderModal(); };
  if (f.size > (dlg.maxImport || 262144)) return fault(t('importTooBig'));
  let data;
  try { data = JSON.parse(await f.text()); } catch { return fault(t('importNotRound')); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fault(t('importNotRound'));
  const r = await savedCall('/api/sparade/import', data);
  if (!r) return undefined;
  const msg = [t('imported', r.saved.name), r.added > 0 && t('importedOwn', r.added), r.swapped > 0 && t('importedSwapped', r.swapped), r.dropped > 0 && t('importedDropped', r.dropped)];
  return openSaved(msg.filter(Boolean).join(' '));
}
// A button in "Byt omgång" or "Fler inställningar", with a key so focus can stay when the box is redrawn.
function keep(key, el) { el.setAttribute('data-k', key); keyed.set(key, el); return el; }
// The round's name: English large and Swedish below, when the TV is set to English.
const named = (b) => both(b.name, b.name_en, true);
function roundsDlg() {
  return h('div', { class: 'dialog rounds', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('changeRound') },
    h('h2', null, t('changeRound')),
    h('div', { class: 'roundlist' }, st.boards.map((b, i) => keep(`b${i}`, h('button', { type: 'button', class: i === st.pick ? 'on' : '', 'aria-pressed': String(i === st.pick),
      onclick: () => { act('pick', { b: i }); closeDlg(); } }, named(b)[0], named(b)[1] && h('small', { class: 'other' }, named(b)[1]), b.played && h('small', null, t('played')))))),
    h('div', { class: 'row' }, keep('close', h('button', { type: 'button', class: 'alt', onclick: closeDlg }, t('close')))));
}
// "Fler inställningar": rarely used resets, each with a two-step confirmation. The box closes once you have confirmed.
function menuDlg() {
  const done = (fn) => () => { closeDlg(); fn(); };
  const items = [
    st.boards.some((b) => b.played) && keep('unplay', confirmBtn('unplay', t('unplay'), t('unplaySure'), done(() => act('unplay')), renderModal)),
    keep('wipe', confirmBtn('wipe', t('wipe'), t('wipeSure'), done(() => act('wipe')), renderModal)),
  ].filter(Boolean);
  // A confirmation whose button disappeared (the rounds were forgotten from the host's phone) no longer applies.
  if (MENU_CONFIRMS.includes(confirming) && !keyed.has(confirming)) confirming = null;
  return h('div', { class: 'dialog menu', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('moreSettings') },
    h('h2', null, t('moreSettings')), h('div', { class: 'items' }, items),
    h('div', { class: 'row' }, keep('close', h('button', { type: 'button', class: 'alt', onclick: closeDlg }, t('close')))));
}
function renderModal() {
  modal.hidden = !dlg;
  if (!dlg) { modal.replaceChildren(); keyed = new Map(); return; }
  if (LIVE.includes(dlg.mode)) {
    if (!st) return;
    // The same button has focus after the redraw. The first time: the picked round, or the first button.
    const a = document.activeElement, had = a && a.getAttribute && a.getAttribute('data-k');
    keyed = new Map();
    modal.replaceChildren(dlg.mode === 'rounds' ? roundsDlg() : menuDlg());
    const to = dlg.fresh ? keyed.get(`b${st.pick}`) || [...keyed.values()][0] : had && keyed.get(had);
    dlg.fresh = false;
    if (to && to.focus) to.focus();
  } else if (dlg.mode === 'save') {
    const f = saveForm();
    modal.replaceChildren(f.el);
    if (f.input.focus) f.input.focus();
  } else {
    modal.replaceChildren(savedList());
    const input = dlg.edit && modal.querySelector('input');
    if (input && input.focus) input.focus();
  }
}

const qrCard = (title, text, link, cls) => h('section', { class: `card ${cls}` }, h('h2', null, title), h('div', { class: 'qr' }, qrSvg(link)), h('p', null, text));
function joinCards(lobby) {
  return h('div', { class: 'join' },
    st.hostLink && qrCard(t('hostCard'), t('hostCardText'), st.hostLink, 'hostcard'),
    qrCard(t('playerCard'), t('playerCardText'), st.playLink, ''),
    h('section', { class: 'people' }, h('h2', null, st.players.length ? t('nJoined', st.players.length) : t('whoIsIn')),
      h('ul', null, st.players.map((p) => h('li', { class: `c${p.color}${p.online ? '' : ' off'}` }, h('span', null, p.name),
        lobby && h('button', { class: 'x', 'aria-label': t('remove', p.name), onclick: () => act('kick', { id: p.id }) }, '×')))),
      h('p', null, t(!st.hasHost ? 'noHost' : st.hostOnline ? 'hostReady' : 'hostOff')),
      // The host's phone is gone: this is how the host comes back.
      st.hasHost && !st.hostOnline && h('p', { class: 'hint' }, t('hostOffHint'))));
}
function lobby() {
  const ready = st.hasHost && st.players.length >= 2, chosen = st.boards[st.pick], [main, other] = named(chosen);
  return h('div', { class: 'lobby' }, h('h1', null, 'Frågekampen'),
    h('div', { class: 'topright' }, lang()),
    joinCards(true),
    // A row with the picked round. All rounds are in the "Byt omgång" box.
    h('div', { class: 'roundline' },
      h('p', null, h('span', { class: 'label' }, t('roundNow')), ' ', h('b', null, main), other && h('small', { class: 'other' }, other)),
      h('button', { type: 'button', class: 'change', 'aria-haspopup': 'dialog', onclick: () => openDlg('rounds', 'change') }, t('changeRound')),
      // A random or picked round that is picked and not already saved can be saved.
      chosen.random && !chosen.saved && h('button', { type: 'button', class: 'save', onclick: openSave }, t('saveRound'))),
    // "Skapa en egen": smaller buttons below the round. The category picker and the editor are separate pages on the computer.
    h('div', { class: 'makeown' }, h('span', { class: 'label' }, t('makeOwn')),
      h('button', { type: 'button', class: 'random', onclick: () => act('random') }, t('randomAgain')),
      h('a', { class: 'btn', href: '/tv/kategorier' }, t('pickTitle')),
      h('a', { class: 'btn', href: '/tv/egna' }, t('ownTitle')),
      h('button', { type: 'button', class: 'savedbtn', 'aria-haspopup': 'dialog', onclick: () => { dlgFrom = 'savedbtn'; openSaved(); } }, t('savedRounds'))),
    st.notice && h('p', { class: 'notice' }, loc(st.notice.error, st.notice.error_en)),
    quitErr && h('p', { class: 'notice' }, quitErr),
    h('div', { class: 'starts' },
      h('button', { class: 'go', disabled: !ready, onclick: () => act('start', { intro: true }) }, ready ? t('startWith', loc(chosen.name, chosen.name_en)) : st.hasHost ? t('needTwo') : t('needHost')),
      ready && h('button', { class: 'alt', onclick: () => act('start') }, t('startWithout'))),
    // Bottom left: shut down and change host phone (two steps), and the rest of the settings in a box.
    h('div', { class: 'resets' },
      // Shuts down the server (saves first). The Mac app has no window to close, so this is how you quit.
      confirmBtn('quit', t('quitGame'), t('quitSure'), quitGame),
      // Change host between games: the old host phone is released and a new host QR is shown in the lobby.
      st.hasHost && confirmBtn('host', t('swapHost'), t('swapHostSure'), () => act('newhost')),
      h('button', { type: 'button', class: 'more', 'aria-haspopup': 'dialog', onclick: () => openDlg('menu', 'more') }, t('moreSettings'))),
    musicBtn());
}
// The walkthrough: one slide at a time, large text.
function intro() {
  const I = st.intro;
  return h('div', { class: 'intro' }, h('p', { class: 'meta' }, t('howWePlay', I.step + 1, I.count)), h('h1', null, tx(I, 'title')),
    h('ul', null, tx(I, 'lines').map((x) => h('li', null, x))));
}
// The practice board: real categories, empty cells and a single cell with "Övning" in the middle.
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
      // Answered cells get the winner's colour and name.
      return h('button', { class: 'door' + (used ? ' used' : '') + (w ? ` won c${w.color}` : ''), disabled: used, 'aria-label': `${loc(name, st.cats_en[c])} ${(r + 1) * 100}${w ? `, ${w.name}` : ''}`,
        onclick: () => act('select', { c, r }) }, w ? h('em', null, w.name) : used ? '' : h('span', null, (r + 1) * 100));
    }))));
  // After the walkthrough a line is shown until the first cell is picked.
  return st.fresh ? h('div', { class: 'boardwrap' }, h('p', { class: 'banner' }, t('forReal')), grid) : grid;
}
// How long the TV shows the big sign when a double-points cell is picked.
const SPLASH_MS = 2500;
// The visible state: the buttons light up at the server time, even if the server hasn't said so yet.
const shown = () => (st.phase === 'countdown' && lit(st) ? 'open' : st.phase);
const names = (ids) => ids.map((id) => byId(id).name);
// Those sharing first place, in their colours.
const tiedNames = () => h('ul', { class: 'tied' }, st.tie.ids.map((id) => { const x = byId(id); return h('li', { class: `c${x.color}` }, x.name); }));
function splash(k) {
  return h('div', { class: 'splash' }, h('p', { class: 'big' }, t('doubleSplash')), h('p', { class: 'val' }, t('pointsN', k.value)));
}
// Everyone who pressed in an opening: the collection fastest first, then those who arrived after the collection,
// last those who pressed too early. That way everyone sees why someone won. Each row is [player, time or null, class, badges].
function pressRows(o) {
  const race = o.race || [], late = o.late || [], early = o.earlyIds || [], best = race.length ? race[0].rt : null;
  const tags = (x, more) => [...more, early.includes(x.id) && t('earlyFirst')].filter(Boolean);
  const rows = [
    ...race.map((x, i) => [x, i ? '' : ' win', tags(x, [i === 0 && t('fastestTag')])]),
    ...late.map((x) => [x, ' slow', tags(x, [best !== null && x.rt < best && t('arrivedLate')])]),
    ...early.filter((id) => ![...race, ...late].some((x) => x.id === id)).map((id) => [{ id }, ' early', [t('tooEarlyTag')]]),
  ];
  return rows.filter(([x]) => byId(x.id));
}
function presses(k) {
  const rows = pressRows(k);
  const before = k.prev ? pressRows(k.prev) : [];
  if (!rows.length && !before.length) return null;
  return h('div', { class: 'presses' },
    rows.length > 0 && h('ol', { class: 'race', 'aria-label': t('reactions') }, rows.map(([x, cls, marks]) => {
      const p = byId(x.id);
      return h('li', { class: `c${p.color}${cls}` }, h('span', null, p.name), x.rt !== undefined && h('b', null, t('react', x.rt)),
        marks.map((m) => h('small', null, m)));
    })),
    // The previous opening, smaller, after a wrong answer.
    before.length > 0 && h('p', { class: 'prev' }, `${t('prevOpening')}: `,
      before.map(([x]) => `${byId(x.id).name} ${x.rt !== undefined ? t('react', x.rt) : t('tooEarlyTag')}`).join(' · ')));
}
// Equally fast: who is redoing it. The times that were equal are shown below, as the previous opening.
function rerace(ids) {
  const xs = ids.map(byId).filter(Boolean);
  return h('div', { class: 'rerace' }, h('p', { class: 'heat' }, t('deadHeat')),
    h('ul', { class: 'tied' }, xs.map((x) => h('li', { class: `c${x.color}` }, x.name))),
    h('p', null, t('reraceTv', xs.map((x) => x.name))));
}
function answerClock(hit) {
  const done = timeLeft(st) <= 0, key = `${st.clue.at}.${st.clue.opening}`;
  // The last five seconds: a clock that ticks (tick, tock) once per second, as in the final question.
  const tickTock = (n) => { if (!done && n >= 1 && n <= 5) once(`tk.${key}.${n}`, () => tone([n % 2 ? 2500 : 1800], 0.03, 'square')); };
  const left = countdown(st, tickTock, { zero: true, onZero: () => { if (done) return; once(`up.${key}`, () => tone([220, 0, 220, 0, 165], 0.18, 'square')); render(); } });
  return h('div', { class: `answer c${hit.color}${done ? ' up' : ''}` }, h('span', { class: 'who' }, hit.name),
    done ? h('span', { class: 'upnote' }, t('timeUpHost')) : left);
}
function clue() {
  const k = st.clue, p = shown();
  const hit = k.buzz ? byId(k.buzz) : null;
  if (k.double && p === 'clue' && serverNow() < k.at + SPLASH_MS) return splash(k);
  const teamCls = hit && (p === 'buzzed' || p === 'reveal') ? ` hit c${hit.color}` : '';
  const rr = k.rerace && ['clue', 'countdown', 'open'].includes(p) ? k.rerace : null;
  let status = '';
  if (p === 'clue') status = t('listen');
  if (p === 'countdown') status = t('getReadyAll');
  if (p === 'open') status = t('pressNow');
  if (p === 'reveal' && k.tb) status = k.result === 'correct' ? t('tieRight', hit.name) : t(st.tie.left ? 'tieAgain' : 'tieNoneLeft');
  else if (p === 'reveal') status = k.result === 'correct' ? t('rightTo', k.value, hit.name) : k.result === 'timeout' ? t('timeUp') : t('noPoints');
  if (p === 'reveal' && k.practice) status += t('resetAfter');
  // The tiebreaker has the heading and the names instead of category and points.
  const meta = !k.tb && h('p', { class: 'meta' }, t('points', tx(k, 'cat'), k.value));
  return h('div', { class: `clue ${p}${teamCls}${k.tb ? ' tb' : ''}` },
    k.practice && h('p', { class: 'trial' }, t('trial')),
    k.double && h('p', { class: 'dbl' }, t('doubleFor', k.value)),
    k.tb && h('div', { class: 'tiehead' }, h('p', null, t('tiebreak')), tiedNames()),
    meta,
    tw('p', 'q', k.q, k.q_en),
    p === 'reveal' && tw('p', 'a', k.a, k.a_en),
    p === 'reveal' && k.fact && tw('p', 'fact', k.fact, k.fact_en),
    rr && rerace(rr),
    p === 'countdown' && countdown(st, tickSound),
    p === 'open' && h('div', { class: 'timer', 'data-to': k.openAt + k.openMs, 'data-total': k.openMs }, h('i')),
    p === 'buzzed' && answerClock(hit),
    (p === 'buzzed' || p === 'reveal' || rr) && presses(k),
    status && h('p', { class: 'status' }, status));
}
// The tiebreaker: who shares first place.
function tiebreak() {
  const top = byId(st.tie.ids[0]);
  return h('div', { class: 'fin tie' }, h('h1', null, t('tiebreak')), tiedNames(),
    h('p', { class: 'cat' }, t('tiedOn', names(st.tie.ids), score(top.score))), h('p', { class: 'rules' }, t('tieRule')));
}

// The final question
const hostQr = () => !st.hasHost && h('div', { class: 'join small' }, qrCard(t('newHost'), t('newHostText'), st.hostLink, 'hostcard'));
// dbl: those paid double get a ×2 badge by their name.
const ticks = (ids, yes, no, dbl = []) => h('ul', { class: 'ticks' }, st.players.map((p) => h('li', { class: `c${p.color}${ids.includes(p.id) ? ' done' : ''}${p.online ? '' : ' off'}` },
  h('span', null, p.name, dbl.includes(p.id) && h('em', { class: 'x2', title: t('doubleTag') }, '×2')), h('small', null, ids.includes(p.id) ? yes : p.online ? no : t('offline')))));
// Who gets paid double for a correct answer in the final question (the catch-up rule).
const behindLine = () => {
  const xs = (st.fin.behind || []).map(byId).filter(Boolean);
  return xs.length > 0 && h('p', { class: 'dblpay' }, t('doublePay', xs.map((x) => x.name)));
};
function finalBet() {
  return h('div', { class: 'fin' }, h('h1', null, t('final')), tw('p', 'cat', st.fin.cat, st.fin.cat_en),
    h('ul', { class: 'rules' }, h('li', null, t('finRule1')), h('li', null, t('finRule2')), h('li', null, t('finRule3')), h('li', null, t('finRule4'))),
    behindLine(), ticks(st.fin.betIds, t('hasBet'), t('betting'), st.fin.behind), hostQr());
}
// The heading and the question, which most states of the final question start with.
const finHead = (F) => [h('p', { class: 'meta' }, t('finalCat', tx(F, 'cat'))), tw('p', 'q', F.q, F.q_en)];
function finalAnswer() {
  return h('div', { class: 'fin' }, finHead(st.fin),
    h('div', { class: 'clock' }, countdown(st)), h('div', { class: 'timer', 'data-to': st.timer.to, 'data-total': st.timer.total }, h('i')),
    ticks(st.fin.answered, t('hasAnswered'), t('typing')), hostQr());
}
function finalJudge() {
  return h('div', { class: 'fin' }, finHead(st.fin), h('p', { class: 'status' }, t('hostJudging')), hostQr());
}
// The scores count up or down, but only the first time the step is shown.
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
      h('p', { class: 'bet' }, last.noBet ? t('noBet') : last.double && last.ok ? t('betWasDouble', last.bet, signed(last.gain)) : t('betWas', last.bet, signed(last.gain))),
      num),
    done);
}
function end() {
  const ranks = st.ranks, top = ranks.filter((r) => r.place === 1).map((r) => byId(r.id).name);
  const title = top.length > 1 ? t('sharedWin', top) : t('wins', top[0]);
  const won = st.tie && st.tie.winner;
  return h('div', { class: 'final' }, h('h1', null, title, won && h('small', { class: 'tiewon' }, t('wonTie'))), chart(ranks));
}
// SVG, so the heights become attributes and not inline style.
function svg(tag, props, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props || {})) if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
// The final standings as bars from a zero line: plus grows upward, minus sinks downward, with the score at the end of the bar.
// The name is on the other side of the zero line. Whoever is lowest below zero gets a sad face.
function chart(ranks) {
  const W = 180, BAR = 112, H = 640, rows = ranks.map((r) => ({ ...r, p: byId(r.id) })).filter((r) => r.p);
  const pts = rows.map((r) => r.p.score), hi = Math.max(0, ...pts), lo = Math.max(0, ...pts.map((x) => -x));
  // Room above for the score and below for the score and the face.
  const top = 80, bottom = lo ? 140 : 80, unit = hi + lo ? (H - top - bottom) / (hi + lo) : 0;
  const y0 = hi + lo ? top + hi * unit : H - bottom;
  const worst = lo ? Math.min(...pts) : null;
  // Long names are squeezed so they don't run into the neighbouring column.
  const fit = (s) => (s.length > 8 ? { textLength: W - 14, lengthAdjust: 'spacingAndGlyphs' } : {});
  const cols = rows.map(({ p, place }, i) => {
    const s = p.score, up = s >= 0, cx = i * W + W / 2, len = s ? Math.max(10, Math.abs(s) * unit) : 0, end = up ? y0 - len : y0 + len;
    return svg('g', { class: `c${p.color}${place === 1 ? ' top' : ''}${up ? '' : ' neg'}` },
      svg('rect', { class: up ? 'up' : 'down', x: cx - BAR / 2, y: up ? end : y0, width: BAR, height: len, rx: 8 }),
      svg('text', { class: 'pts', x: cx, y: up ? end - 16 : end + 48 }, score(s)),
      s === worst && svg('text', { class: 'ouch', x: cx, y: end + 110 }, '😢'),
      svg('text', { class: 'name', x: cx, y: up ? y0 + 42 : y0 - 46, ...fit(p.name) }, p.name),
      svg('text', { class: 'place', x: cx, y: up ? y0 + 72 : y0 - 16 }, t('place', place)));
  });
  return svg('svg', { class: 'chart', viewBox: `0 0 ${rows.length * W} ${H}`, role: 'img',
    'aria-label': rows.map(({ p, place }) => `${t('place', place)} ${p.name} ${score(p.score)}`).join(', ') },
  svg('line', { class: 'zero', x1: 0, x2: rows.length * W, y1: y0, y2: y0 }), cols);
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
  if (p === 'tiebreak') out.push(b(t('showTieQ'), () => act('next')));
  if (p === 'clue') out.push(b(t('openButtons'), () => act('open')));
  // The host's phone is gone: then the computer can judge.
  if (p === 'buzzed' && !st.hostOnline) out.push(b(t('wrong'), () => act('judge', { ok: false })), b(t('right'), () => act('judge', { ok: true })));
  if (['clue', 'countdown', 'open', 'buzzed'].includes(p)) out.push(b(t('showA'), () => act('reveal')));
  if (p === 'reveal' && st.clue.tb) out.push(b(t(st.tie.winner ? 'showWinner' : st.tie.left ? 'nextTie' : 'shareWin'), () => act('next')));
  else if (p === 'reveal') out.push(b(t(st.clue.practice ? 'nextForReal' : 'next'), () => act('next')));
  if (st.tie && !st.tie.winner && p !== 'end') out.push(confirmBtn('share', t('shareWin'), t('shareWinSure'), () => act('tieshare')));
  if (p.startsWith('final') && st.hasHost && !st.hostOnline) out.push(swapHost());
  if (p === 'final-bet') out.push(st.fin.ready ? b(t('showQ'), () => act('fq')) : confirmBtn('fq', t('showQAnyway'), t('showQSure'), () => act('fq', { force: true })));
  if (p === 'final-answer') out.push(confirmBtn('stop', t('stop'), t('stopSure'), () => act('fstop')));
  if (p === 'final-reveal') out.push(b(t(st.fin.step < st.fin.count ? 'next' : st.fin.step === st.fin.count ? 'showRight' : 'showWinner'), () => act('fnext')));
  if (p === 'end') out.push(confirmBtn('new', t('newGame'), t('newGameSure'), () => act('newgame')));
  out.push(lang(), musicBtn());
  out.push(b(t('fullscreen'), () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})));
  return h('div', { class: 'ctl' }, out);
}
const VIEWS = { lobby, end, intro, practice, tiebreak, 'final-bet': finalBet, 'final-answer': finalAnswer, 'final-judge': finalJudge, 'final-reveal': finalReveal,
  board: () => (showQr ? joinCards(false) : board()) };
function render() {
  if (stopped) { if (dlg) closeDlg(); bar.hidden = true; app.replaceChildren(stoppedView()); return; }
  if (!st || st.role !== 'tv') return;
  const p = st.phase;
  if (p !== 'board') showQr = false;
  // The boxes belong to the lobby. "Byt omgång" and the settings follow the new state.
  if (p !== 'lobby' && dlg) closeDlg();
  app.replaceChildren((VIEWS[p] || clue)());
  if (dlg && LIVE.includes(dlg.mode)) renderModal();
  // The timeline is counted against the server's time, so it runs the same on all screens.
  const line = app.querySelector('.timer');
  if (line) {
    const total = Number(line.getAttribute('data-total')), left = Math.max(0, Number(line.getAttribute('data-to')) - serverNow());
    line.querySelector('i').animate([{ transform: `scaleX(${Math.min(1, left / total)})` }, { transform: 'scaleX(0)' }], { duration: Math.max(1, left), fill: 'forwards' });
  }
  // The sound when the buttons light up plays at the server time, not when the message arrives.
  const k = st.clue;
  if (k && shown() === 'open' && prev) once(`open.${k.at}.${k.opening}`, () => tone([880], 0.12));
  // Redraw when the buttons light up and when the double-points sign should go away.
  wakeAt(render, k && k.openAt, k && k.double && st.phase === 'clue' && k.at + SPLASH_MS);
  bar.hidden = p === 'lobby';
  if (p === 'lobby') return;
  // During the tiebreaker those not sharing first place are dimmed.
  // During a retake those who weren't equally fast are dimmed too.
  const out = (x) => (st.clue && st.clue.locked.includes(x.id) && p !== 'reveal') || (st.tie && p !== 'end' && !st.tie.ids.includes(x.id))
    || (st.clue && st.clue.rerace && !st.clue.rerace.includes(x.id));
  bar.replaceChildren(h('div', { class: 'scores' }, st.players.map((x) => h('div', {
    class: `score c${x.color}${p === 'board' && x.turn ? ' turn' : ''}${out(x) ? ' out' : ''}${x.online ? '' : ' off'}` },
    h('b', null, score(x.score)), h('span', null, p === 'board' && x.turn ? t('picks', x.name) : x.name)))), controls());
}
clock.onChange = render;
connect('/events?tv=1', (s) => { if (s.shutdown && !stopped) { stopped = s.shutdown; offline.hidden = true; } prev = st; st = s; st.at = Date.now(); if (prev && prev.seq !== s.seq && !(dlg && dlg.mode === 'menu' && MENU_CONFIRMS.includes(confirming))) confirming = null; sounds(prev, s); updateMusic(); render(); },
  (ok) => { offline.hidden = ok || stopped; });
