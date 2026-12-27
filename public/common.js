'use strict';
// All text sätts med textContent, så namn kan aldrig bli HTML.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'disabled') el.disabled = true;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
async function post(url, body) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await r.json();
  } catch { return { error: 'Ingen kontakt med spelet. Kolla wifi.' }; }
}
function connect(url, onState, onLink) {
  let es, last = 0;
  const open = () => {
    if (es) es.close();
    last = Date.now();
    es = new EventSource(url);
    es.onmessage = (e) => { last = Date.now(); onLink(true); onState(JSON.parse(e.data)); };
    es.addEventListener('ping', () => { last = Date.now(); onLink(true); });
    es.onerror = () => onLink(false);
  };
  open();
  // Mobiler tappar kontakten när skärmen släcks. Koppla upp direkt igen.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) open(); });
  setInterval(() => { if (!document.hidden && Date.now() - last > 12000) { onLink(false); open(); } }, 3000);
  return open;
}
const score = (n) => String(n).replace('-', '\u2212');
// Med plustecken, för vinster och förluster: +300, −300.
const signed = (n) => (n > 0 ? '+' : '') + score(n);
// Tid kvar, räknat från när läget kom. Klockorna i mobilerna behöver inte gå lika.
const timeLeft = (st) => (st.timer ? Math.max(0, st.timer.left - (Date.now() - st.at)) : 0);
function countdown(st, onTick) {
  const el = h('span', { class: 'count' });
  const tick = () => {
    const ms = timeLeft(st), n = Math.max(1, Math.ceil(ms / 1000));
    el.textContent = n;
    if (onTick) onTick(n);
    if (n > 1) setTimeout(() => { if (el.isConnected) tick(); }, ms - (n - 1) * 1000 + 5);
  };
  tick();
  return el;
}

// Varje spelarfärg har en egen ton i summern.
const BUZZ_HZ = [330, 392, 440, 523, 587, 659, 740, 784];
// Riktig frågesportssummer: två lite ostämda fyrkantsvågor som "surrar",
// följt av ett klingande pling i spelarens egen ton så att man hör vem det var.
function buzzSound(ac, f, vol = 1) {
  const t = ac.currentTime, out = ac.createGain(), lp = ac.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 2400;
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(0.32 * vol, t + 0.015);
  out.gain.setValueAtTime(0.32 * vol, t + 0.42);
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
    g.gain.exponentialRampToValueAtTime(0.28 * vol, s + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.7);
    o.connect(g).connect(ac.destination); o.start(s); o.stop(s + 0.75);
  }
}
