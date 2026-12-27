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
