'use strict';
// Spelets regler, utan nätverk. Används av servern och av testerna.
const OPEN_MS = 15000;      // tid att buzza
const FINAL_MS = 60000;     // tid att svara på slutfrågan
const EARLY_LOCK_MS = 500;  // straff för den som trycker för tidigt
const MAX_PLAYERS = 8;
const MAX_CATS = 8;
const BET_FLOOR = 500;      // alla får satsa minst upp till så här mycket
const FINAL = ['final-bet', 'final-answer', 'final-judge', 'final-reveal'];
const has = Object.hasOwn;
// accept får vara en text eller en lista med texter.
const alts = (x) => (x === undefined ? [] : [].concat(x));

// Tvättar text från mobilerna: inga styrtecken, ett mellanslag i taget, högst max tecken.
function clean(raw, max) {
  const t = String(raw).normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
  return t && [...t].length <= max ? t : null;
}

// Kontrollerar questions.js. Returnerar ett felmeddelande, eller null om allt är rätt.
function checkBoards(B) {
  const str = (x) => typeof x === 'string' && x.trim() !== '';
  const extra = (o, at) => (o.accept !== undefined && !alts(o.accept).every(str) ? `${at}: accept ska vara text eller en lista med text.`
    : o.fact !== undefined && !str(o.fact) ? `${at}: fact ska vara text.` : null);
  if (!Array.isArray(B) || !B.length) return 'questions.js ska innehålla en lista med minst en omgång.';
  const names = new Set();
  for (const [i, b] of B.entries()) {
    if (!b || !str(b.name)) return `Omgång nummer ${i + 1} saknar name.`;
    if (names.has(b.name)) return `Två omgångar heter "${b.name}". Ge dem olika namn.`;
    names.add(b.name);
    if (!Array.isArray(b.categories) || b.categories.length < 1 || b.categories.length > MAX_CATS) return `${b.name}: categories ska vara en lista med 1 till ${MAX_CATS} kategorier.`;
    for (const [j, c] of b.categories.entries()) {
      if (!c || !str(c.name)) return `${b.name}, kategori nummer ${j + 1} saknar name.`;
      if (!Array.isArray(c.clues) || c.clues.length !== 5) return `${b.name}, ${c.name}: ska ha exakt 5 frågor.`;
      for (const [r, k] of c.clues.entries()) {
        const at = `${b.name}, ${c.name}, fråga ${r + 1}`;
        if (!k || !str(k.q) || !str(k.a)) return `${at}: q och a ska vara text.`;
        const e = extra(k, at);
        if (e) return e;
      }
    }
    const f = b.final;
    if (!f || !str(f.cat) || !str(f.q) || !str(f.a)) return `${b.name}: final ska ha cat, q och a som text.`;
    const e = extra(f, `${b.name}, slutfrågan`);
    if (e) return e;
  }
  return null;
}

// Placering med delade platser: 300, 300, 100 ger 1, 1, 3.
function ranking(players) {
  const sorted = [...players].sort((a, b) => b.score - a.score);
  return sorted.map((p) => ({ id: p.id, score: p.score, place: sorted.findIndex((x) => x.score === p.score) + 1 }));
}

// same = false betyder att frågefilen har ändrats sedan spelet sparades.
function createGame({ boards, randInt, newId, isOnline, onChange, saved, same = true, countdownMs = 3000, finalMs = FINAL_MS }) {
  const firstFree = (played) => Math.max(0, boards.findIndex((b) => !played.includes(b.name)));
  let S = { seq: 1, phase: 'lobby', host: null, players: [], played: [], board: 0, used: [], won: {}, doubles: [], turn: null, clue: null, fin: null };
  if (saved && same) S = { ...S, ...saved };
  else if (saved) {
    // Behåll spelare och värd, men börja om i lobbyn med de nya frågorna.
    S.seq = (Number(saved.seq) || 0) + 1;
    S.host = saved.host || null;
    S.players = (saved.players || []).map((p) => ({ ...p, score: 0 }));
    S.played = (saved.played || []).filter((n) => boards.some((b) => b.name === n));
    S.board = firstFree(S.played);
  }
  if (!Number.isInteger(S.board) || !boards[S.board]) S.board = 0;
  if (S.phase === 'open' || S.phase === 'countdown') S.phase = 'clue';
  if ((FINAL.includes(S.phase) && !S.fin) || (['clue', 'buzzed', 'reveal'].includes(S.phase) && !S.clue)) S.phase = 'board';
  let timer = null, deadline = 0;
  const early = new Map();
  const player = (id) => S.players.find((p) => p.id === id);
  const B = () => boards[S.board];
  const total = () => B().categories.length * 5;
  const value = (k) => (k.r + 1) * 100 * (k.double ? 2 : 1);
  const maxBet = (p) => Math.max(p.score, BET_FLOOR);
  const allBet = () => S.players.every((p) => !isOnline(p.id) || has(S.fin.bets, p.id));
  const allJudged = () => S.players.every((p) => !has(S.fin.answers, p.id) || has(S.fin.judged, p.id));

  function arm() {
    clearTimeout(timer);
    const ms = { countdown: countdownMs, open: OPEN_MS, 'final-answer': finalMs }[S.phase];
    if (!ms) return;
    deadline = Date.now() + ms;
    timer = setTimeout(() => {
      if (S.phase === 'countdown') setPhase('open');
      else if (S.phase === 'open') { S.clue.result = 'timeout'; setPhase('reveal'); } else toJudge();
      onChange();
    }, ms);
    if (timer && timer.unref) timer.unref();
  }
  function setPhase(phase) { S.phase = phase; S.seq++; arm(); }
  // Efter omstart mitt i slutfrågan får spelarna en ny hel minut.
  if (S.phase === 'final-answer') arm();

  function reset() {
    S.players.forEach((p) => { p.score = 0; });
    Object.assign(S, { used: [], won: {}, clue: null, turn: null, doubles: [], fin: null });
    const pool = [];
    B().categories.forEach((_, c) => { for (let r = 2; r < 5; r++) pool.push(`${c},${r}`); });
    for (let i = 0; i < 2; i++) S.doubles.push(pool.splice(randInt(pool.length), 1)[0]);
  }
  function toFinal() {
    S.clue = null;
    S.fin = { bets: {}, answers: {}, judged: {}, before: {}, order: [], step: 0 };
    setPhase('final-bet');
  }
  // Den som inte svarade räknas som fel.
  function toJudge() {
    for (const p of S.players) if (!has(S.fin.answers, p.id)) S.fin.judged[p.id] = false;
    setPhase('final-judge');
  }
  function result(id) {
    const F = S.fin, ok = F.judged[id] === true, bet = has(F.bets, id) ? F.bets[id] : 0, before = F.before[id];
    return { id, answer: has(F.answers, id) ? F.answers[id] : null, ok, bet, noBet: !has(F.bets, id), before, after: before + (ok ? bet : -bet) };
  }

  // Varje roll får bara det den behöver. Spelare får varken fråga eller svar,
  // och ingen ser någon annans insats eller svar på slutfrågan före avslöjandet.
  function view(who) {
    const me = who.pid ? player(who.pid) : null;
    const role = who.tv ? 'tv' : who.host ? 'host' : me ? 'player' : 'guest';
    if (role === 'guest') return { role };
    const b = B(), p = S.phase;
    const v = {
      role, seq: S.seq, phase: p, hasHost: !!S.host, hostOnline: !!S.host && isOnline('host'), round: b.name,
      players: S.players.map((x) => ({ id: x.id, name: x.name, color: x.color, score: x.score, online: isOnline(x.id), turn: x.id === S.turn })),
    };
    if (role === 'player') v.me = me.id;
    else {
      v.cats = b.categories.map((c) => c.name); v.used = S.used; v.won = S.won || {}; v.left = total() - S.used.length;
      if (p === 'lobby') { v.pick = S.board; v.boards = boards.map((x) => ({ name: x.name, played: S.played.includes(x.name) })); }
    }
    if (p === 'countdown' || p === 'open' || p === 'final-answer') {
      v.timer = { left: Math.max(0, deadline - Date.now()), total: p === 'open' ? OPEN_MS : p === 'countdown' ? countdownMs : finalMs };
    }
    const k = S.clue;
    if (k && !['board', 'lobby', 'end'].includes(p) && !FINAL.includes(p)) {
      v.clue = { cat: b.categories[k.c].name, value: value(k), double: k.double, locked: k.locked, buzz: k.buzz, result: k.result };
      const { q, a, accept, fact } = b.categories[k.c].clues[k.r];
      if (role !== 'player') v.clue.q = q;
      if (role === 'host') Object.assign(v.clue, { a, accept: alts(accept), fact });
      if (role === 'tv' && p === 'reveal') Object.assign(v.clue, { a, fact });
    }
    if (FINAL.includes(p)) v.fin = finView(role, me);
    if (p === 'end') v.ranks = ranking(S.players);
    return v;
  }
  function finView(role, me) {
    const F = S.fin, f = B().final, p = S.phase, n = F.order.length;
    const o = { cat: f.cat };
    if (p !== 'final-bet' || role === 'host') o.q = f.q;
    if (role === 'player') {
      o.max = maxBet(me);
      o.myBet = has(F.bets, me.id) ? F.bets[me.id] : null;
      o.myAnswer = has(F.answers, me.id) ? F.answers[me.id] : null;
      if (p === 'final-reveal' && F.order.slice(0, F.step).includes(me.id)) o.mine = result(me.id);
      return o;
    }
    // Bara vem som har satsat eller svarat, aldrig vad.
    if (p === 'final-bet') { o.betIds = S.players.filter((x) => has(F.bets, x.id)).map((x) => x.id); o.ready = allBet(); }
    if (p === 'final-answer') o.answered = S.players.filter((x) => has(F.answers, x.id)).map((x) => x.id);
    if (role === 'host') {
      Object.assign(o, { a: f.a, accept: alts(f.accept), fact: f.fact });
      if (p === 'final-judge') {
        o.answers = S.players.map((x) => ({ id: x.id, text: has(F.answers, x.id) ? F.answers[x.id] : null, ok: has(F.judged, x.id) ? F.judged[x.id] : null }));
        o.ready = allJudged();
      }
    }
    if (p === 'final-reveal') {
      o.step = F.step; o.count = n;
      o.shown = F.order.slice(0, F.step).map(result);
      if (F.step > n) Object.assign(o, { a: f.a, fact: f.fact });
    }
    return o;
  }

  function join(rawName, pid) {
    const name = clean(rawName, 14);
    if (!name) return { error: 'Skriv ett namn på 1 till 14 tecken.' };
    const old = pid ? player(pid) : null;
    if (S.players.some((p) => p !== old && p.name.toLowerCase() === name.toLowerCase())) return { error: 'Namnet är upptaget. Välj ett annat.' };
    if (old) { old.name = name; return { id: old.id }; }
    if (S.players.length >= MAX_PLAYERS) return { error: 'Spelet är fullt.' };
    let color = 0;
    while (S.players.some((p) => p.color === color)) color++;
    const p = { id: newId(), name, color, score: 0 };
    S.players.push(p);
    return { id: p.id, isNew: true };
  }

  // Returnerar true om något ändrades.
  function act(who, m) {
    const k = S.clue, F = S.fin;
    const me = who.pid && !who.tv && !who.host ? player(who.pid) : null;
    if (m.type === 'buzz') {
      if (!me) return false;
      if (S.phase === 'clue' || S.phase === 'countdown') { early.set(me.id, Date.now()); return false; }
      if (S.phase !== 'open' || k.locked.includes(me.id)) return false;
      if (Date.now() - (early.get(me.id) || 0) < EARLY_LOCK_MS) return false;
      k.buzz = me.id;
      setPhase('buzzed');
      return true;
    }
    // Insats och svar kan ändras hela läget ut, så de behöver inget seq.
    if (m.type === 'bet') {
      if (!me || S.phase !== 'final-bet' || !Number.isInteger(m.amount) || m.amount < 0 || m.amount > maxBet(me)) return false;
      F.bets[me.id] = m.amount;
      return true;
    }
    if (m.type === 'answer') {
      if (!me || S.phase !== 'final-answer' || typeof m.text !== 'string') return false;
      const text = clean(m.text, 60);
      if (!text) return false;
      F.answers[me.id] = text;
      return true;
    }
    // Skyddar mot dubbeltryck: knappen måste höra till det läge som gäller nu.
    if (!(who.tv || who.host) || m.seq !== S.seq) return false;
    switch (m.type) {
      case 'pick':
        if (S.phase !== 'lobby' || !Number.isInteger(m.b) || m.b < 0 || m.b >= boards.length) return false;
        S.board = m.b;
        return true;
      case 'start':
        if (S.phase !== 'lobby' || !S.host || S.players.length < 2) return false;
        reset();
        if (!S.played.includes(B().name)) S.played.push(B().name);
        S.turn = S.players[randInt(S.players.length)].id;
        setPhase('board');
        return true;
      case 'select': {
        if (S.phase !== 'board' || !Number.isInteger(m.c) || !Number.isInteger(m.r)) return false;
        if (m.c < 0 || m.c >= B().categories.length || m.r < 0 || m.r > 4) return false;
        const key = `${m.c},${m.r}`;
        if (S.used.includes(key)) return false;
        S.used.push(key);
        early.clear();
        S.clue = { c: m.c, r: m.r, double: S.doubles.includes(key), buzz: null, result: null, locked: [] };
        setPhase('clue');
        return true;
      }
      case 'open':
        if (S.phase !== 'clue') return false;
        setPhase('countdown');
        return true;
      case 'judge': {
        // TV:n får också döma, ifall värdens mobil har dött.
        if (S.phase !== 'buzzed' || typeof m.ok !== 'boolean') return false;
        const p = player(k.buzz);
        p.score += m.ok ? value(k) : -value(k);
        if (m.ok) { S.won[`${k.c},${k.r}`] = p.id; S.turn = p.id; k.result = 'correct'; setPhase('reveal'); return true; }
        k.locked.push(p.id);
        k.buzz = null;
        if (S.players.every((x) => k.locked.includes(x.id))) { k.result = 'nobody'; setPhase('reveal'); } else setPhase('countdown');
        return true;
      }
      case 'reveal':
        if (!['clue', 'countdown', 'open', 'buzzed'].includes(S.phase)) return false;
        k.buzz = null;
        k.result = 'skipped';
        setPhase('reveal');
        return true;
      case 'next':
        if (S.phase !== 'reveal') return false;
        if (S.used.length >= total()) toFinal();
        else { S.clue = null; setPhase('board'); }
        return true;
      case 'adjust': {
        const p = typeof m.id === 'string' && player(m.id);
        if (S.phase !== 'board' || !p || ![100, -100].includes(m.delta)) return false;
        p.score += m.delta;
        return true;
      }
      case 'finish':
        if (S.phase !== 'board') return false;
        toFinal();
        return true;
      case 'fq':
        if (S.phase !== 'final-bet' || !(allBet() || m.force === true)) return false;
        setPhase('final-answer');
        return true;
      case 'fstop':
        if (S.phase !== 'final-answer') return false;
        toJudge();
        return true;
      case 'fjudge': {
        // Bara värden ser svaren, så bara värden rättar.
        const p = typeof m.id === 'string' && player(m.id);
        if (!who.host || S.phase !== 'final-judge' || !p || !has(F.answers, p.id) || typeof m.ok !== 'boolean') return false;
        F.judged[p.id] = m.ok;
        return true;
      }
      case 'freveal':
        if (S.phase !== 'final-judge' || !allJudged()) return false;
        // Lägst poäng först. Lika poäng visas i den ordning de gick med.
        F.order = [...S.players].sort((a, b) => a.score - b.score).map((p) => p.id);
        for (const p of S.players) F.before[p.id] = p.score;
        F.step = 0;
        setPhase('final-reveal');
        return true;
      case 'fnext':
        if (S.phase !== 'final-reveal') return false;
        if (F.step > F.order.length) { setPhase('end'); return true; }
        if (F.step < F.order.length) { const r = result(F.order[F.step]), p = player(r.id); if (p) p.score = r.after; }
        F.step++;
        S.seq++;
        return true;
      case 'newgame':
        if (S.phase !== 'end') return false;
        reset();
        S.board = firstFree(S.played);
        setPhase('lobby');
        return true;
      case 'wipe':
        // Börja om helt: inga spelare, inga poäng, inga spelade omgångar. Värden blir kvar.
        Object.assign(S, { players: [], played: [], board: 0, used: [], won: {}, doubles: [], turn: null, clue: null, fin: null });
        early.clear();
        setPhase('lobby');
        return true;
      case 'kick':
        if (S.phase !== 'lobby' || typeof m.id !== 'string') return false;
        S.players = S.players.filter((p) => p.id !== m.id);
        return true;
      case 'newhost':
        if (!who.tv || !S.host || ['clue', 'countdown', 'open', 'buzzed', 'reveal'].includes(S.phase)) return false;
        S.host = null;
        return true;
      default: return false;
    }
  }
  return { state: () => S, view, join, act };
}
if (typeof module === 'object') module.exports = { createGame, checkBoards, ranking, OPEN_MS, FINAL_MS };
