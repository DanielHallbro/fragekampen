'use strict';
// The category picker, on the computer running the game: pick up to six categories, randomise the rest and create a round.
// The round is created by the game (the build action) and becomes the picked one in the lobby. The page only gets names and counts, no questions.
// Own categories (own: true) come last and are marked "Egen". They work like the others.
const app = document.querySelector('.desk .app');
const SLOTS = 6;
const AUDS = [['', 'audAny'], ['alla', 'audAlla'], ['ung', 'audUng'], ['äldre', 'audOld']];
// data = the answer from /api/kategorier. msg is a function, so the text follows along when the language changes.
let data = null, chosen = [], search = '', aud = '', own = false, msg = null, busy = false;
let listEl = null, sideEl = null, filterEl = null, searchEl = null;
const catOf = (id) => data.cats.find((c) => c.id === id);
const counts = (c) => c.n[`${aud}|${own ? 1 : 0}`];
// The points of the levels that lack questions, e.g. [200, 400].
const gapsOf = (c) => counts(c).map((n, i) => (n ? 0 : (i + 1) * 100)).filter(Boolean);
const nameOf = (c) => loc(c.sv, c.en);

function visible() {
  const q = search.trim().toLocaleLowerCase('sv');
  return data.cats.filter((c) => !q || [c.sv, c.en, c.id].some((x) => x.toLocaleLowerCase('sv').includes(q)));
}
function add(id) {
  if (chosen.includes(id)) return;
  if (chosen.length >= SLOTS) { msg = () => t('slotsFull'); renderSide(); return; }
  chosen.push(id);
  msg = null;
  renderAll();
}
function remove(id) { chosen = chosen.filter((x) => x !== id); msg = null; renderAll(); }
function moveUp(i) { [chosen[i - 1], chosen[i]] = [chosen[i], chosen[i - 1]]; renderSide(); }
// Fills the empty slots with random categories that have questions at all levels with the filter.
function rest() {
  const pool = data.cats.filter((c) => !chosen.includes(c.id) && !gapsOf(c).length).map((c) => c.id);
  if (!pool.length) { msg = () => t('noMoreCats'); renderSide(); return; }
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  chosen = [...chosen, ...pool.slice(0, SLOTS - chosen.length)];
  msg = chosen.length < SLOTS ? () => t('noMoreCats') : null;
  renderAll();
}
async function load() {
  const r = await getJson('/api/kategorier');
  if (r.error) { msg = () => loc(r.error, r.error_en); renderSide(); return false; }
  data = r;
  chosen = chosen.filter((id) => data.cats.some((c) => c.id === id));
  return true;
}
// The game creates the round. If that works, the page goes back to the lobby, where the round is picked.
async function create() {
  if (!chosen.length) { msg = () => t('pickOne'); renderSide(); return; }
  busy = true; msg = null; renderSide();
  const ok = await load();
  if (!ok || data.phase !== 'lobby') { busy = false; renderAll(); return; }
  const r = await post('/api/action', { type: 'build', seq: data.seq, cats: chosen, aud, own });
  busy = false;
  if (r.ok && !r.notice) { location.href = '/tv'; return; }
  msg = r.notice ? () => loc(r.notice.error, r.notice.error_en) : r.error ? () => loc(r.error, r.error_en) : () => t('tryAgain');
  renderAll();
}

function renderFilters() {
  filterEl.replaceChildren(
    h('div', { class: 'seg', role: 'group', 'aria-label': t('audLabel') }, h('span', null, `${t('audLabel')}:`),
      AUDS.map(([v, key]) => h('button', { class: aud === v ? 'on' : '', 'aria-pressed': String(aud === v), onclick: () => { aud = v; msg = null; renderAll(); } }, t(key)))),
    h('button', { class: `toggle${own ? ' on' : ''}`, 'aria-pressed': String(own), onclick: () => { own = !own; msg = null; renderAll(); } },
      t('onlyOwn'), data && h('small', null, ` (${data.own})`)));
}
function item(c) {
  const n = counts(c), gap = gapsOf(c), on = chosen.includes(c.id), [main, other] = both(c.sv, c.en);
  return h('li', null, h('button', { class: `cat${gap.length ? ' thin' : ''}${on ? ' on' : ''}`, 'aria-pressed': String(on),
    onclick: () => (on ? remove(c.id) : add(c.id)) },
  h('span', { class: 'cname' }, main, c.own && h('em', { class: 'ownmark' }, t('ownMark')), other && h('small', null, other)),
  h('span', { class: 'lv' }, n.map((x, i) => h('b', { class: x ? '' : 'zero', 'aria-label': `${(i + 1) * 100}: ${x}` }, String(x)))),
  h('small', { class: 'state' }, gap.length ? t('catMissing', gap.join(', ')) : `${t('catReady')}, ${t('nQuestions', n.reduce((a, b) => a + b, 0))}`)));
}
function renderList() {
  if (!data) { listEl.replaceChildren(h('li', { class: 'empty' }, t('loading'))); return; }
  const xs = visible();
  listEl.replaceChildren(...(xs.length ? xs.map(item) : [h('li', { class: 'empty' }, t('noMatch'))]));
}
function renderSide() {
  const slot = (id, i) => {
    if (!id || !data) return h('li', { class: 'slot empty' }, h('span', null, t('emptySlot')));
    const c = catOf(id), gap = gapsOf(c);
    return h('li', { class: `slot${gap.length ? ' thin' : ''}` },
      h('button', { class: 'take', 'aria-label': t('remove', nameOf(c)), onclick: () => remove(id) },
        h('span', null, nameOf(c), c.own && h('em', { class: 'ownmark' }, t('ownMark'))), gap.length > 0 && h('small', null, t('catMissing', gap.join(', '))), h('i', { 'aria-hidden': 'true' }, '×')),
      i > 0 && h('button', { class: 'up', 'aria-label': t('moveUp', nameOf(c)), onclick: () => moveUp(i) }, '▲'));
  };
  // replaceChildren doesn't remove false and null the way h() does.
  sideEl.replaceChildren(...[h('h2', null, t('yourRound')),
    h('ol', { class: 'slotlist' }, Array.from({ length: SLOTS }, (_, i) => slot(chosen[i], i))),
    h('div', { class: 'acts' },
      h('button', { class: 'alt', disabled: !data || chosen.length >= SLOTS, onclick: rest }, t('randomRest')),
      h('button', { class: 'alt', disabled: !chosen.length, onclick: () => { chosen = []; msg = null; renderAll(); } }, t('clearSlots')),
      h('button', { class: 'go', disabled: !data || !chosen.length || busy || data.phase !== 'lobby', onclick: create }, t(busy ? 'creating' : 'createRound'))),
    chosen.length > 0 && chosen.length < SLOTS && h('p', { class: 'hint' }, t('fewerCats', chosen.length)),
    data && data.phase !== 'lobby' && h('p', { class: 'notice' }, t('notLobby')),
    msg && h('p', { class: 'notice', role: 'status' }, msg())].filter(Boolean));
}
function renderAll() { renderFilters(); renderList(); renderSide(); }
// The page's frame is built once (and when the language changes), so the search box keeps focus while the list is redrawn.
function skeleton() {
  searchEl = h('input', { type: 'search', class: 'search', placeholder: t('searchCats'), 'aria-label': t('searchCats'), autocomplete: 'off',
    oninput: (e) => { search = e.target.value; renderList(); },
    onkeydown: (e) => {
      if (e.key !== 'Enter' || !data) return;
      const first = visible().find((c) => !chosen.includes(c.id));
      if (!first) return;
      add(first.id);
      search = ''; searchEl.value = ''; renderList();
    } });
  searchEl.value = search;
  filterEl = h('div', { class: 'filters' });
  listEl = h('ul', { class: 'cats' });
  sideEl = h('section', { class: 'slots' });
  app.replaceChildren(h('div', { class: 'pickpage' },
    h('header', null, h('h1', null, t('pickTitle')), h('nav', null,
      h('a', { href: '/tv' }, t('toLobby')), h('a', { href: '/tv/egna' }, t('ownTitle')), langBtn(skeleton))),
    h('div', { class: 'cols' },
      h('section', { class: 'catpane' }, searchEl, filterEl,
        h('div', { class: 'cat head', 'aria-hidden': 'true' }, h('span', { class: 'cname' }, t('levelsHead')), h('span', { class: 'lv' }, [1, 2, 3, 4, 5].map((l) => h('b', null, String(l * 100)))), h('small', { class: 'state' })),
        listEl, h('p', { class: 'hint' }, t('pickHint'))),
      sideEl)));
  renderAll();
  if (searchEl.focus) searchEl.focus();
}
skeleton();
load().then((ok) => { if (ok) renderAll(); });
