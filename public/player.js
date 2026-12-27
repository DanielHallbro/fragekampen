'use strict';
const app = document.querySelector('.phone .app');
const [, kind, token] = /^\/([jv])\/([\w-]{22})$/.exec(location.pathname) || [];
let st = null, earlyUntil = 0, live = null;
const act = (type, extra) => post('/api/action', { type, seq: st.seq, ...extra });
const big = (label, cls, fn, off) => h('button', { class: `big ${cls || ''}`, onclick: fn, disabled: off }, label);
const byId = (id) => st.players.find((p) => p.id === id);
const TRIAL = 'Övningsfråga – poängen räknas inte';
const trial = () => st.practice && h('p', { class: 'trial' }, TRIAL);
const nameOf = (id) => (byId(id) || { name: 'Någon' }).name;
const secret = (a, accept, fact) => h('div', { class: 'secret' }, h('small', null, 'Svar, visa ingen'), a,
  accept && accept.length > 0 && h('small', { class: 'also' }, `Godta även: ${accept.join(', ')}`), fact && h('small', { class: 'also' }, fact));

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
// Ljud på mobilen får bara starta av ett tryck, så det väcks av knappen.
let ac = null;
function wakeSound() {
  try {
    if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state !== 'running') ac.resume().catch(() => {});
  } catch { ac = null; }
}
for (const type of ['pointerdown', 'touchend', 'click']) document.addEventListener(type, wakeSound, { capture: true, passive: true });
function buzz() {
  const me = byId(st.me);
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
  const me = byId(st.me), k = st.clue, p = st.phase, F = st.fin;
  const chooser = st.players.find((x) => x.turn);
  const hit = k && k.buzz ? byId(k.buzz) : null;
  let label = 'Vänta', cls = '', note = '';
  if (p === 'lobby') { label = 'Du är med'; note = 'Spelet startar snart.'; }
  if (p === 'intro') { label = 'Titta på TV:n'; note = st.intro.title; }
  if (p === 'practice') { label = 'Övning'; note = 'Snart kommer en övningsfråga. Titta på TV:n.'; }
  if (p === 'board') { if (me.turn) label = 'Du väljer'; note = me.turn ? 'Säg kategori och poäng till värden.' : `${chooser ? chooser.name : 'Någon'} väljer fråga.`; }
  if (p === 'clue') { if (Date.now() < earlyUntil) label = 'För tidigt!'; cls = 'ready'; note = 'Lyssna på frågan. Tryck när knappen lyser.'; }
  if (p === 'countdown' && !k.locked.includes(me.id)) { label = Date.now() < earlyUntil ? 'För tidigt!' : countdown(st); cls = 'ready'; note = 'Gör dig redo. Tryck när knappen lyser.'; }
  if (p === 'open' || p === 'countdown') {
    if (k.locked.includes(me.id)) { label = 'Utslagen'; note = 'Fel svar. De andra får chansen.'; } else if (p === 'open') { label = 'TRYCK!'; cls = 'live'; note = 'Snabbast får svara.'; }
  }
  if (p === 'buzzed') { const mine = hit === me; label = mine ? 'Svara!' : 'För sent'; cls = mine ? 'mine' : ''; note = mine ? 'Du var snabbast. Säg svaret högt.' : `${hit.name} var snabbast.`; }
  if (p === 'reveal') { if (hit === me && k.result === 'correct') label = 'Rätt!'; note = 'Svaret syns på TV:n.'; }
  if (p === 'final-judge') { label = 'Värden rättar'; note = F.myAnswer ? `Ditt svar: ${F.myAnswer}` : 'Du hann inte svara.'; }
  if (p === 'final-reveal') {
    const r = F.mine;
    if (r) { label = r.ok ? 'Rätt!' : 'Fel'; cls = r.ok ? 'mine' : ''; note = `${signed(r.ok ? r.bet : -r.bet)} poäng. Nu har du ${score(r.after)}.`; } else { label = 'Titta på TV:n'; note = 'Svaren visas ett i taget.'; }
  }
  if (p === 'end') {
    const r = (st.ranks || []).find((x) => x.id === me.id);
    label = r ? `Plats ${r.place}` : 'Slut'; note = 'Tack för i dag! Resultatet syns på TV:n.';
  }
  // pointerdown är snabbare än click. Click behövs bara för tangentbord.
  return h('div', { class: `play c${me.color}${p === 'intro' ? ' intro' : ''}` },
    h('header', null, h('span', null, me.name), h('b', null, score(me.score))), trial(),
    h('button', { class: `buzz ${cls}`, 'aria-disabled': cls !== 'live', onpointerdown: (e) => { e.preventDefault(); buzz(); },
      onclick: (e) => { if (e.detail === 0) buzz(); } }, label),
    h('p', { class: 'note', role: 'status' }, note));
}

// Slutfrågan. Formulären byggs en gång per läge, så att det man skriver
// och tangentbordet finns kvar när andra spelare satsar eller svarar.
function betForm() {
  const max = st.fin.max, half = Math.floor(max / 2), me = byId(st.me);
  const input = h('input', { id: 'bet', inputmode: 'numeric', pattern: '[0-9]*', maxlength: 6, autocomplete: 'off', enterkeyhint: 'done',
    value: st.fin.myBet === null ? '' : st.fin.myBet });
  const err = h('p', { class: 'err', role: 'alert' }), saved = h('p', { class: 'saved', role: 'status' }), pts = h('b');
  const quick = (label, n) => h('button', { type: 'button', onclick: () => { input.value = n; err.textContent = ''; } }, label, h('small', null, n));
  const form = h('form', { class: 'final-form', onsubmit: async (e) => {
    e.preventDefault();
    const text = input.value.replace(/\s/g, ''), n = Number(text);
    if (!/^\d+$/.test(text) || n > max) { err.textContent = `Skriv ett tal från 0 till ${max}.`; return; }
    err.textContent = '';
    input.blur();
    const r = await post('/api/action', { type: 'bet', amount: n });
    if (!r.ok) err.textContent = r.error || 'Det gick inte. Försök igen.';
  } }, h('label', { for: 'bet' }, 'Hur mycket satsar du?'), input,
    h('div', { class: 'quick' }, quick('Inget', 0), quick('Hälften', half), quick(me.score > 500 ? 'Allt' : 'Max', max)),
    h('button', { class: 'big go' }, 'Satsa'), err, saved);
  const el = h('div', { class: `play fq c${me.color}` },
    h('header', null, h('span', null, me.name), pts),
    h('h1', null, 'Slutfrågan'), h('p', { class: 'cat' }, `Kategori: ${st.fin.cat}`),
    h('p', { class: 'rules' }, `Rätt svar ger dig poängen du satsar. Fel svar tar dem. Du kan satsa från 0 till ${max}.`), form);
  const update = () => {
    pts.textContent = score(byId(st.me).score);
    const b = st.fin.myBet;
    saved.textContent = b === null ? 'Du har inte satsat än.' : `Du satsar ${b} poäng. Du kan ändra dig tills frågan visas.`;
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
    if (!input.value.trim()) { err.textContent = 'Skriv ditt svar först.'; return; }
    err.textContent = '';
    input.blur();
    const r = await post('/api/action', { type: 'answer', text: input.value });
    if (!r.ok) err.textContent = r.error || 'Det gick inte. Tiden kan vara slut.';
  } }, h('label', { for: 'answer' }, 'Ditt svar'), input, h('button', { class: 'big go' }, 'Skicka'), err, saved);
  const el = h('div', { class: `play fq c${me.color}` },
    h('header', null, h('span', null, me.name), h('span', { class: 'clock' }, countdown(st), ' sek')),
    h('h1', null, 'Slutfrågan'), h('p', { class: 'q' }, st.fin.q), form);
  const update = () => {
    const a = st.fin.myAnswer, b = st.fin.myBet;
    saved.textContent = a === null ? `Du har inte svarat än. Din insats: ${b === null ? 0 : b} poäng.`
      : `Skickat: ${a}. Du kan ändra dig tills tiden är slut.`;
    saved.classList.toggle('done', a !== null);
  };
  return { el, update };
}

function hostView() {
  const p = st.phase, k = st.clue, F = st.fin, kids = [];
  const list = (items) => h('ul', { class: 'states' }, items.map(([x, text, done]) =>
    h('li', { class: `c${x.color}${done ? ' done' : ''}` }, h('span', null, x.name), h('small', null, x.online ? text : `${text}, frånkopplad`))));
  if (p === 'lobby') {
    const n = st.players.length;
    kids.push(h('p', { class: 'note' }, 'Be alla skanna QR-koden på TV:n.'),
      h('ul', { class: 'names' }, st.players.map((x) => h('li', { class: `c${x.color}` }, x.name))),
      h('p', { class: 'note' }, 'Vilken omgång spelar ni?'),
      h('div', { class: 'pick' }, st.boards.map((b, i) => h('button', { class: i === st.pick ? 'on' : '', 'aria-pressed': String(i === st.pick),
        onclick: () => act('pick', { b: i }) }, b.name, b.played && h('small', null, 'spelad')))),
      h('div', { class: 'foot' }, n >= 2 ? [big(`Starta ${st.boards[st.pick].name} med genomgång`, 'go', () => act('start', { intro: true })),
        h('button', { class: 'wide', onclick: () => act('start') }, 'Starta utan genomgång')] : h('p', { class: 'note' }, 'Minst två spelare behövs.')));
  } else if (p === 'intro') {
    const I = st.intro, last = I.step === I.count - 1;
    kids.push(h('p', { class: 'meta' }, `Genomgång ${I.step + 1} av ${I.count}. Läs gärna högt:`), h('h1', null, I.title),
      h('ul', { class: 'slide' }, I.lines.map((x) => h('li', null, x))),
      h('div', { class: 'foot' }, big(last ? 'Till övningsfrågan' : 'Nästa', 'go', () => act('next')),
        h('button', { class: 'wide', onclick: () => act('skipintro') }, 'Hoppa över genomgången')));
  } else if (p === 'practice') {
    kids.push(trial(), h('p', { class: 'note' }, 'Nu provar ni en gång. Tryck på Övning, läs frågan högt och öppna knapparna som vanligt.'),
      h('div', { class: 'foot' }, big('Övning', 'go', () => act('select', { practice: true })),
        h('button', { class: 'wide', onclick: () => act('skippractice') }, 'Hoppa över övningen')));
  } else if (p === 'board') {
    const chooser = st.players.find((x) => x.turn);
    kids.push(st.fresh && h('p', { class: 'trial' }, 'Nu kör vi på riktigt!'), h('p', { class: `who c${chooser ? chooser.color : 0}` }, `${chooser ? chooser.name : 'Någon'} väljer`),
      h('div', { class: 'mini' }, st.cats.map((name, c) => h('div', { class: 'row' }, h('span', null, name),
        [0, 1, 2, 3, 4].map((r) => h('button', { disabled: st.used.includes(`${c},${r}`), class: byId(st.won[`${c},${r}`]) ? `won c${byId(st.won[`${c},${r}`]).color}` : null, 'aria-label': `${name} ${(r + 1) * 100}`, onclick: () => act('select', { c, r }) }, (r + 1) * 100))))),
      h('details', null, h('summary', null, 'Rätta poäng'),
        st.players.map((t) => h('div', { class: 'adj' }, h('span', null, `${t.name}: ${score(t.score)}`),
          h('button', { 'aria-label': `Minus 100 för ${t.name}`, onclick: () => act('adjust', { id: t.id, delta: -100 }) }, '−100'),
          h('button', { 'aria-label': `Plus 100 för ${t.name}`, onclick: () => act('adjust', { id: t.id, delta: 100 }) }, '+100')))),
      h('details', null, h('summary', null, 'Avsluta omgången'),
        h('p', { class: 'note' }, 'Hoppar över frågorna som är kvar och går till slutfrågan.'),
        h('button', { class: 'wide', onclick: () => act('finish') }, 'Gå till slutfrågan nu')));
  } else if (p === 'final-bet') {
    kids.push(h('h1', null, 'Slutfrågan'), h('p', { class: 'meta' }, `Kategori: ${F.cat}`),
      h('p', { class: 'note' }, 'Läs upp kategorin. Spelarna satsar på sina mobiler.'),
      list(st.players.map((x) => [x, F.betIds.includes(x.id) ? 'har satsat' : 'inte än', F.betIds.includes(x.id)])),
      h('p', { class: 'meta' }, 'Frågan, läs inte upp den än:'), h('p', { class: 'q' }, F.q), secret(F.a, F.accept, F.fact),
      h('div', { class: 'foot' }, F.ready ? big('Visa frågan', 'go', () => act('fq'))
        : [h('p', { class: 'note' }, 'Väntar på insatser...'), h('button', { class: 'wide', onclick: () => act('fq', { force: true }) }, 'Visa frågan ändå (den som inte satsat satsar 0)')]));
  } else if (p === 'final-answer') {
    kids.push(h('h1', null, 'Slutfrågan'), h('p', { class: 'meta' }, F.cat), h('p', { class: 'q' }, F.q), secret(F.a, F.accept, F.fact),
      h('p', { class: 'note' }, 'Läs frågan högt. Tid kvar: ', countdown(st), ' sek'),
      list(st.players.map((x) => [x, F.answered.includes(x.id) ? 'har svarat' : 'inte än', F.answered.includes(x.id)])),
      h('div', { class: 'foot' }, h('button', { class: 'wide', onclick: () => act('fstop') }, 'Stoppa tiden nu')));
  } else if (p === 'final-judge') {
    kids.push(h('h1', null, 'Rätta svaren'), secret(F.a, F.accept),
      h('div', { class: 'judge' }, F.answers.map((x) => {
        const pl = byId(x.id);
        return h('div', { class: `jrow c${pl.color}` }, h('p', null, h('b', null, pl.name), x.text === null ? h('i', null, 'Inget svar, räknas som fel') : x.text),
          x.text !== null && h('div', { class: 'two' },
            h('button', { class: `big bad${x.ok === false ? ' on' : ''}`, 'aria-pressed': String(x.ok === false), onclick: () => act('fjudge', { id: x.id, ok: false }) }, 'Fel'),
            h('button', { class: `big good${x.ok === true ? ' on' : ''}`, 'aria-pressed': String(x.ok === true), onclick: () => act('fjudge', { id: x.id, ok: true }) }, 'Rätt')));
      })),
      h('div', { class: 'foot' }, F.ready ? big('Visa resultatet på TV:n', 'go', () => act('freveal')) : h('p', { class: 'note' }, 'Tryck Rätt eller Fel för varje svar.')));
  } else if (p === 'final-reveal') {
    const last = F.shown[F.shown.length - 1];
    if (F.step > F.count) kids.push(h('h1', null, 'Rätt svar'), h('p', { class: 'q' }, F.a), F.fact && h('p', { class: 'note' }, F.fact));
    else if (last) kids.push(h('p', { class: `who c${byId(last.id).color}` }, nameOf(last.id)), h('p', { class: 'q' }, last.answer === null ? 'Inget svar' : last.answer),
      h('p', { class: 'meta' }, `${last.ok ? 'Rätt' : 'Fel'}, ${last.noBet ? 'satsade inget' : signed(last.ok ? last.bet : -last.bet)}. Nu ${score(last.after)} poäng.`));
    else kids.push(h('h1', null, 'Avslöjandet'), h('p', { class: 'note' }, 'Svaren visas på TV:n, från lägst poäng till högst.'));
    const label = F.step < F.count ? `Visa nästa (${F.step + 1} av ${F.count})` : F.step === F.count ? 'Visa rätt svar' : 'Visa vinnaren';
    kids.push(h('div', { class: 'foot' }, big(label, 'go', () => act('fnext'))));
  } else if (k) {
    const hit = byId(k.buzz);
    kids.push(trial(), h('p', { class: 'meta' }, `${k.cat}, ${k.value} poäng${k.double ? ' (dubbla!)' : ''}`), h('p', { class: 'q' }, k.q),
      secret(k.a, k.accept, p === 'reveal' && k.fact));
    const foot = [];
    if (p === 'clue') foot.push(h('p', { class: 'note' }, 'Läs frågan högt. Öppna sedan knapparna.'), big('Öppna knapparna', 'go', () => act('open')));
    if (p === 'countdown') foot.push(h('p', { class: 'note' }, 'Knapparna öppnas om ', countdown(st)));
    if (p === 'open') foot.push(h('p', { class: 'note' }, 'Väntar på den snabbaste...'));
    if (p === 'buzzed') foot.push(h('p', { class: `who c${hit.color}` }, `${hit.name} svarar${hit.online ? '' : ' (mobilen är frånkopplad)'}`),
      h('div', { class: 'two' }, big('Fel', 'bad', () => act('judge', { ok: false })), big('Rätt', 'good', () => act('judge', { ok: true }))));
    if (['clue', 'countdown', 'open'].includes(p)) foot.push(h('button', { class: 'wide', onclick: () => act('reveal') }, 'Hoppa över och visa svaret'));
    if (p === 'reveal' && k.practice) foot.push(h('p', { class: 'note' }, 'Övningen är klar. Poängen nollas nu.'), big('Nästa: nu kör vi på riktigt', 'go', () => act('next')));
    else if (p === 'reveal') foot.push(big('Nästa fråga', '', () => act('next')));
    kids.push(h('div', { class: 'foot' }, foot));
  } else kids.push(h('p', { class: 'note' }, 'Slut! Resultatet syns på TV:n.'),
    h('div', { class: 'foot' }, big('Nytt spel med samma spelare', 'go', () => act('newgame'))));
  // Två steg (öppna, sedan bekräfta) så att ingen råkar nolla spelet.
  kids.push(h('details', { class: 'wipe' }, h('summary', null, 'Börja om helt'),
    h('p', { class: 'note' }, 'Tar bort alla spelare och poäng och glömmer vilka omgångar som är spelade. Du är kvar som värd. Spelarna skannar QR-koden igen.'),
    h('button', { class: 'wide bad', onclick: () => act('wipe') }, 'Ja, börja om helt')));
  const sub = p === 'lobby' ? 'Väntar på spelare' : p === 'intro' ? `${st.round}, genomgång` : st.practice ? `${st.round}, övning` : p.startsWith('final') ? `${st.round}, slutfrågan` : p === 'end' ? st.round : `${st.round}, ${st.left} frågor kvar`;
  return h('div', { class: 'hosting' }, h('header', null, h('span', null, 'Du är värd', h('small', null, sub))), kids);
}
function render() {
  if (!st) return;
  if (st.role === 'guest') { live = null; if (!app.querySelector('form') || !token) app.replaceChildren(joinForm()); return; }
  if (st.role === 'player' && (st.phase === 'final-bet' || st.phase === 'final-answer')) {
    const key = `${st.phase}.${st.seq}.${st.me}`;
    if (!live || live.key !== key || !live.el.isConnected) {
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
}
const reconnect = connect('/events', (s) => {
  // Summern låter på mobilen hos den som hann först.
  const won = s.role === 'player' && s.phase === 'buzzed' && s.clue && s.clue.buzz === s.me && !(st && st.seq === s.seq);
  st = s; st.at = Date.now(); render();
  if (won && ac && ac.state === 'running') buzzSound(ac, BUZZ_HZ[byId(st.me).color], 0.8);
}, (ok) => { document.querySelector('.phone .offline').hidden = ok; });
