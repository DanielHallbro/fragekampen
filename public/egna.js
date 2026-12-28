'use strict';
// Redigeraren för egna frågor och egna kategorier, på datorn som kör spelet. De sparas i bank/egna.json av servern.
// Frågorna i bank/*.js visas bara, så att man ser vad som redan finns och slipper dubbletter.
// En egen kategori kan bara tas bort när ingen fråga använder den. Då blir ingen fråga utan kategori.
const app = document.querySelector('.desk .app');
const BANK_SHOWN = 60;
const KINDS = [['clue', 'kindClue'], ['final', 'kindFinal'], ['tiebreak', 'kindTie']];
const TAGS = [['alla', 'tagAlla'], ['ung', 'tagUng'], ['äldre', 'tagOld']];
// data = svaret från /api/egna. edit = id på frågan som ändras, null för en ny. F = formulärets fält.
let data = null, edit = null, msg = null, ownSearch = '', bankSearch = '', sure = false, F = null;
let ownEl = null, bankEl = null, formEl = null, msgEl = null, catsEl = null;
// Egna kategorier: catEdit = id på den som byter namn, catDraft = det som står i namnfälten, catSure = id som väntar på andra trycket.
let catEdit = null, catDraft = { sv: '', en: '' }, catSure = null, catMsg = null;
const alts = (x) => (x === undefined || x === null ? [] : [].concat(x));
const norm = (s) => String(s).normalize('NFC').trim().toLocaleLowerCase('sv');
const catName = (id) => (data.cats[id] ? loc(data.cats[id].sv, data.cats[id].en) : id);
const uses = (id) => data.own.filter((q) => q.cats.includes(id)).length;
const tagOf = (q) => (q.tags || []).find((x) => x !== 'egen') || 'alla';
const label = (list, v) => t((list.find((x) => x[0] === v) || list[0])[1]);
// Rad under frågan i listorna: kategorier, poäng eller typ, och publik.
const meta = (q) => [q.cats.map(catName).join(', '), q.kind === 'clue' ? String(q.level * 100) : label(KINDS, q.kind), label(TAGS, tagOf(q))].join(' · ');
const matches = (q, s) => !s || [q.id, q.q, q.a, q.q_en, q.a_en, ...alts(q.accept), ...alts(q.accept_en), ...q.cats.map(catName)]
  .some((x) => typeof x === 'string' && norm(x).includes(s));

async function load() {
  const r = await getJson('/api/egna');
  if (r.error) { msg = () => loc(r.error, r.error_en); renderMsg(); return false; }
  data = r;
  return true;
}
// Fälten som de står i formuläret, i samma form som servern tar emot.
function collect() {
  const v = (k) => F[k].value;
  const kind = v('kind');
  const o = { kind, cats: Object.keys(F.cats).filter((id) => F.cats[id].checked), tag: v('tag'), q: v('q'), a: v('a'), accept: v('accept'), fact: v('fact'),
    src: v('src'), q_en: v('q_en'), a_en: v('a_en'), accept_en: v('accept_en'), fact_en: v('fact_en') };
  if (kind === 'clue') o.level = Number(v('level'));
  if (kind === 'final') Object.assign(o, { cat: v('cat'), cat_en: v('cat_en') });
  if (edit) o.id = edit;
  return o;
}
// Frågor i banken och bland de egna som har samma svar, utan hänsyn till stora och små bokstäver.
function dupes() {
  const mine = new Set([F.a.value, F.a_en.value].map(norm).filter(Boolean));
  if (!mine.size) return [];
  return [...data.bank, ...data.own].filter((x) => x.id !== edit && [x.a, x.a_en, ...alts(x.accept), ...alts(x.accept_en)].some((y) => typeof y === 'string' && mine.has(norm(y))));
}
function live() {
  if (!F) return;
  const d = dupes();
  F.warn.hidden = !d.length;
  F.warn.replaceChildren(...(d.length ? [t('sameWarn', d.slice(0, 3).map((x) => `"${loc(x.q, x.q_en)}" (${x.id})`).join('; ') + (d.length > 3 ? ' …' : ''))] : []));
  const kind = F.kind.value;
  F.levelRow.hidden = kind !== 'clue';
  F.headRow.hidden = kind !== 'final';
  F.headEnRow.hidden = kind !== 'final';
}
// Bygger formuläret för en fråga (v), eller en tom fråga. id = frågan som ändras.
function buildForm(v, id) {
  edit = id || null;
  sure = false;
  v = v || { kind: 'clue', cats: [], tags: ['alla'], level: 1 };
  F = { cats: {} };
  const text = (key, rows) => {
    const el = rows ? h('textarea', { rows, class: 'in' }) : h('input', { type: 'text', class: 'in', autocomplete: 'off' });
    el.value = alts(v[key]).join(key === 'src' ? ' ' : ', ');
    el.addEventListener('input', live);
    F[key] = el;
    return el;
  };
  const select = (key, opts, val) => {
    const el = h('select', { class: 'in', onchange: live }, opts.map(([x, txt]) => h('option', { value: x }, txt)));
    el.value = String(val);
    F[key] = el;
    return el;
  };
  const field = (txt, el, cls) => h('label', { class: `field${cls ? ` ${cls}` : ''}` }, h('span', null, txt), el);
  const boxes = Object.keys(data.cats).map((cid) => {
    const box = h('input', { type: 'checkbox', value: cid, checked: v.cats.includes(cid) });
    F.cats[cid] = box;
    return h('label', { class: `box${data.cats[cid].own ? ' own' : ''}` }, box, h('span', null, catName(cid)), data.cats[cid].own && h('small', { class: 'ownmark' }, t('ownMark')));
  });
  F.levelRow = field(t('fLevel'), select('level', [1, 2, 3, 4, 5].map((n) => [String(n), t('levelN', n)]), v.level || 1));
  F.headRow = field(t('fHead'), text('cat'));
  F.headEnRow = field(t('fHeadEn'), text('cat_en'));
  F.warn = h('p', { class: 'dupwarn', role: 'status' });
  const curated = edit && data.curated.includes(edit);
  formEl.replaceChildren(h('h2', null, t(edit ? 'editQ' : 'newQ'), edit && h('small', null, ` ${edit}`)),
    h('fieldset', { class: 'catbox' }, h('legend', null, t('fCats')), boxes),
    h('div', { class: 'row' },
      field(t('fKind'), select('kind', KINDS.map(([x, key]) => [x, t(key)]), v.kind || 'clue')),
      F.levelRow,
      field(t('audLabel'), select('tag', TAGS.map(([x, key]) => [x, t(key)]), v.tag || tagOf(v)))),
    field(t('fQ'), text('q', 2)), field(t('fA'), text('a')), F.warn, field(t('fAccept'), text('accept')), field(t('fFact'), text('fact', 2)),
    F.headRow, field(t('fSrc'), text('src')),
    h('details', { class: 'en', ...(v.q_en || v.a_en ? { open: true } : {}) }, h('summary', null, t('fEnglish')),
      field(t('fQen'), text('q_en', 2)), field(t('fAen'), text('a_en')), field(t('fAcceptEn'), text('accept_en')), field(t('fFactEn'), text('fact_en', 2)), F.headEnRow),
    h('div', { class: 'acts' },
      h('button', { class: 'go', onclick: save }, t('save')),
      edit && h('button', { class: 'alt', onclick: () => save(true) }, t('saveNew')),
      edit && !curated && h('button', { class: 'alt danger', onclick: del }, t('delQ')),
      curated && h('small', null, t('inCurated'))));
  live();
}
// asNew: spara en kopia som en ny fråga, och låt originalet vara.
async function save(asNew) {
  const body = collect();
  if (asNew === true) delete body.id;
  const r = await post('/api/egna', body);
  if (!r.ok) { msg = () => loc(r.error || T.tryAgain.sv, r.error_en || T.tryAgain.en); renderMsg(); return; }
  await load();
  const same = r.same || [];
  buildForm(data.own.find((x) => x.id === r.question.id) || r.question, r.question.id);
  msg = () => (same.length ? `${t('saved')} ${t('sameWarn', same.join(', '))}` : t('saved'));
  renderOwn(); renderBank(); renderMsg();
}
// Två tryck: först frågar knappen om du är säker.
async function del(e) {
  if (!sure) { sure = true; e.target.textContent = t('delSure'); e.target.classList.toggle('warn', true); return; }
  const r = await post('/api/egna/delete', { id: edit });
  if (!r.ok) { msg = () => loc(r.error || T.tryAgain.sv, r.error_en || T.tryAgain.en); renderMsg(); return; }
  await load();
  buildForm(null, null);
  msg = () => t('deleted');
  renderOwn(); renderMsg();
}

function qItem(q, click) {
  const kids = [h('b', null, loc(q.q, q.q_en)), h('span', null, loc(q.a, q.a_en)), h('small', null, meta(q))];
  return h('li', null, click ? h('button', { class: `qitem${q.id === edit ? ' on' : ''}`, onclick: click }, kids) : h('div', { class: 'qitem' }, kids));
}
function renderOwn() {
  if (!data) { ownEl.replaceChildren(h('p', { class: 'hint' }, t('loading'))); return; }
  const s = norm(ownSearch), xs = data.own.filter((q) => matches(q, s));
  ownEl.replaceChildren(h('h2', null, t('yourQs', data.own.length, data.max)),
    h('button', { class: 'go', onclick: () => { buildForm(null, null); msg = null; renderMsg(); renderOwn(); } }, t('newQ')),
    h('ul', { class: 'qlist' }, xs.length ? xs.map((q) => qItem(q, () => { buildForm(q, q.id); msg = null; renderMsg(); renderOwn(); }))
      : h('li', { class: 'hint' }, data.own.length ? t('noMatch') : t('noOwn'))));
}
function renderBank() {
  if (!data) { bankEl.replaceChildren(); return; }
  const s = norm(bankSearch), xs = data.bank.filter((q) => matches(q, s));
  bankEl.replaceChildren(h('p', { class: 'hint' }, t('shownOf', Math.min(BANK_SHOWN, xs.length), xs.length)),
    h('ul', { class: 'qlist' }, xs.length ? xs.slice(0, BANK_SHOWN).map((q) => qItem(q, null)) : h('li', { class: 'hint' }, t('noMatch'))));
}
function renderMsg() { if (msgEl) msgEl.replaceChildren(...(msg ? [msg()] : [])); }

// Läser om allt efter en ändrad kategori. Det som står i frågeformuläret följer med.
async function reloadCats(after) {
  const draft = F && data ? collect() : null;
  if (!(await load())) return;
  if (draft) buildForm(draft, draft.id); else buildForm(null, null);
  catMsg = after;
  renderCats(); renderOwn(); renderBank();
}
async function saveCat() {
  const body = { sv: catDraft.sv, en: catDraft.en };
  if (catEdit) body.id = catEdit;
  const r = await post('/api/egna/kategori', body);
  if (!r.ok) { catMsg = () => loc(r.error || T.tryAgain.sv, r.error_en || T.tryAgain.en); renderCats(); return; }
  catEdit = null; catDraft = { sv: '', en: '' }; catSure = null;
  await reloadCats(() => t('catSaved'));
}
// Två tryck, som för frågor. Servern vägrar ändå om någon fråga använder kategorin.
async function delCat(id) {
  if (catSure !== id) { catSure = id; catMsg = null; renderCats(); return; }
  catSure = null;
  const r = await post('/api/egna/kategori/delete', { id });
  if (!r.ok) { catMsg = () => loc(r.error || T.tryAgain.sv, r.error_en || T.tryAgain.en); renderCats(); return; }
  if (catEdit === id) { catEdit = null; catDraft = { sv: '', en: '' }; }
  await reloadCats(() => t('catDeleted'));
}
function renderCats() {
  if (!catsEl) return;
  if (!data) { catsEl.replaceChildren(); return; }
  const list = data.ownCats || [];
  const input = (key, label) => {
    const el = h('input', { type: 'text', class: 'in', autocomplete: 'off', maxlength: '40', 'aria-label': label, placeholder: label,
      oninput: (e) => { catDraft[key] = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter') saveCat(); } });
    el.value = catDraft[key];
    return el;
  };
  const row = (c) => {
    const n = uses(c.id), sureNow = catSure === c.id, [main, other] = both(c.sv, c.en);
    return h('li', { class: `owncat${c.id === catEdit ? ' on' : ''}` },
      h('span', { class: 'cname' }, main, other && h('small', null, other)),
      h('small', { class: 'uses' }, n ? t('catUses', n) : t('catUnused')),
      h('button', { class: 'alt', onclick: () => { catEdit = c.id; catDraft = { sv: c.sv, en: c.en || '' }; catSure = null; catMsg = null; renderCats(); } }, t('renameCat')),
      h('button', { class: `alt danger${sureNow ? ' warn' : ''}`, disabled: n > 0, title: n ? t('catDelHint') : null, onclick: () => delCat(c.id) }, t(sureNow ? 'delCatSure' : 'delCat')));
  };
  catsEl.replaceChildren(...[h('h2', null, t('catsTitle', list.length, data.maxCats)),
    h('ul', { class: 'catlist' }, list.length ? list.map(row) : h('li', { class: 'hint' }, t('noOwnCats'))),
    h('div', { class: 'catform' }, input('sv', t('catNameSv')), input('en', t('catNameEn')),
      h('button', { class: 'go', onclick: saveCat }, t(catEdit ? 'saveName' : 'addCat')),
      catEdit && h('button', { class: 'alt', onclick: () => { catEdit = null; catDraft = { sv: '', en: '' }; catMsg = null; renderCats(); } }, t('cancel'))),
    list.length > 0 && h('p', { class: 'hint' }, t('catDelHint')),
    catMsg && h('p', { class: 'notice', role: 'status' }, catMsg())].filter(Boolean));
}
// Ramen byggs en gång och när språket byts. Det som står i formuläret följer med.
function skeleton() {
  const draft = F && data ? collect() : null;
  const search = (val, set, after) => {
    const el = h('input', { type: 'search', class: 'search', placeholder: t('searchQs'), 'aria-label': t('searchQs'), autocomplete: 'off',
      oninput: (e) => { set(e.target.value); after(); } });
    el.value = val;
    return el;
  };
  ownEl = h('div', { class: 'ownlist' });
  bankEl = h('div', { class: 'banklist' });
  formEl = h('div', { class: 'form' });
  catsEl = h('div', { class: 'owncats' });
  msgEl = h('p', { class: 'notice', role: 'status' });
  app.replaceChildren(h('div', { class: 'editpage' },
    h('header', null, h('h1', null, t('ownTitle')), h('nav', null,
      h('a', { href: '/tv' }, t('toLobby')), h('a', { href: '/tv/kategorier' }, t('pickTitle')), langBtn(skeleton))),
    h('div', { class: 'cols3' },
      h('section', { class: 'ownpane' }, catsEl, search(ownSearch, (x) => { ownSearch = x; }, renderOwn), ownEl),
      h('section', { class: 'formpane' }, formEl, msgEl),
      h('section', { class: 'bankpane' }, h('h2', null, t('bankTitle')), search(bankSearch, (x) => { bankSearch = x; }, renderBank), bankEl))));
  if (data) buildForm(draft, draft && draft.id);
  else formEl.replaceChildren(h('p', { class: 'hint' }, t('loading')));
  renderCats(); renderOwn(); renderBank(); renderMsg();
}
skeleton();
load().then((ok) => { if (ok) skeleton(); });
