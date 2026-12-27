'use strict';
// Spelets regler, utan nätverk. Används både av servern och av förhandsvisningen.
const OPEN_MS = 15000;      // tid att buzza
const EARLY_LOCK_MS = 500;  // straff för den som trycker för tidigt
const MAX_PLAYERS = 8;

function createGame({ questions, randInt, newId, isOnline, onChange, saved, countdownMs = 3000 }) {
  const total = questions.length * 5;
  let S = saved || { seq: 1, phase: 'lobby', host: null, players: [], used: [], doubles: [], turn: null, clue: null };
  if (S.phase === 'open' || S.phase === 'countdown') S.phase = 'clue';
  let timer = null, deadline = 0;
  const early = new Map();
  const player = (id) => S.players.find((p) => p.id === id);
  const value = (k) => (k.r + 1) * 100 * (k.double ? 2 : 1);

  function setPhase(phase) {
    clearTimeout(timer);
    S.phase = phase;
    S.seq++;
    if (phase === 'countdown') {
      deadline = Date.now() + countdownMs;
      timer = setTimeout(() => { setPhase('open'); onChange(); }, countdownMs);
    }
    if (phase === 'open') {
      deadline = Date.now() + OPEN_MS;
      timer = setTimeout(() => { S.clue.result = 'timeout'; setPhase('reveal'); onChange(); }, OPEN_MS);
    }
  }
  function reset() {
    S.players.forEach((p) => { p.score = 0; });
    Object.assign(S, { used: [], clue: null, turn: null, doubles: [] });
    const pool = [];
    questions.forEach((_, c) => { for (let r = 2; r < 5; r++) pool.push(`${c},${r}`); });
    for (let i = 0; i < 2; i++) S.doubles.push(pool.splice(randInt(pool.length), 1)[0]);
  }

  // Varje roll får bara det den behöver. Spelare får varken fråga eller svar.
  function view(who) {
    const me = who.pid ? player(who.pid) : null;
    const role = who.tv ? 'tv' : who.host ? 'host' : me ? 'player' : 'guest';
    if (role === 'guest') return { role };
    const v = {
      role, seq: S.seq, phase: S.phase, hasHost: !!S.host, hostOnline: !!S.host && isOnline('host'),
      players: S.players.map((p) => ({ id: p.id, name: p.name, color: p.color, score: p.score, online: isOnline(p.id), turn: p.id === S.turn })),
    };
    if (role === 'player') v.me = me.id;
    else { v.cats = questions.map((q) => q.name); v.used = S.used; v.left = total - S.used.length; }
    const k = S.clue;
    if (k && S.phase !== 'board') {
      v.clue = { cat: questions[k.c].name, value: value(k), double: k.double, locked: k.locked, buzz: k.buzz,
        result: k.result, left: S.phase === 'open' || S.phase === 'countdown' ? Math.max(0, deadline - Date.now()) : 0, total: OPEN_MS };
      const { q, a } = questions[k.c].clues[k.r];
      if (role !== 'player') v.clue.q = q;
      if (role === 'host' || (role === 'tv' && S.phase === 'reveal')) v.clue.a = a;
    }
    return v;
  }

  function join(rawName, pid) {
    const name = String(rawName).normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
    if (!name || [...name].length > 14) return { error: 'Skriv ett namn på 1 till 14 tecken.' };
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
    const k = S.clue;
    if (m.type === 'buzz') {
      const me = who.pid ? player(who.pid) : null;
      if (!me) return false;
      if (S.phase === 'clue' || S.phase === 'countdown') { early.set(me.id, Date.now()); return false; }
      if (S.phase !== 'open' || k.locked.includes(me.id)) return false;
      if (Date.now() - (early.get(me.id) || 0) < EARLY_LOCK_MS) return false;
      k.buzz = me.id;
      setPhase('buzzed');
      return true;
    }
    // Skyddar mot dubbeltryck: knappen måste höra till det läge som gäller nu.
    if (!(who.tv || who.host) || m.seq !== S.seq) return false;
    switch (m.type) {
      case 'start':
        if (S.phase !== 'lobby' || !S.host || S.players.length < 2) return false;
        reset();
        S.turn = S.players[randInt(S.players.length)].id;
        setPhase('board');
        return true;
      case 'select': {
        if (S.phase !== 'board' || !Number.isInteger(m.c) || !Number.isInteger(m.r)) return false;
        if (m.c < 0 || m.c >= questions.length || m.r < 0 || m.r > 4) return false;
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
        if (!who.host || S.phase !== 'buzzed' || typeof m.ok !== 'boolean') return false;
        const p = player(k.buzz);
        p.score += m.ok ? value(k) : -value(k);
        if (m.ok) { S.turn = p.id; k.result = 'correct'; setPhase('reveal'); return true; }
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
        S.clue = null;
        setPhase(S.used.length >= total ? 'final' : 'board');
        return true;
      case 'adjust': {
        const p = typeof m.id === 'string' && player(m.id);
        if (S.phase !== 'board' || !p || ![100, -100].includes(m.delta)) return false;
        p.score += m.delta;
        return true;
      }
      case 'finish':
        if (S.phase !== 'board') return false;
        setPhase('final');
        return true;
      case 'newgame':
        if (S.phase !== 'final') return false;
        reset();
        setPhase('lobby');
        return true;
      case 'kick':
        if (S.phase !== 'lobby' || typeof m.id !== 'string') return false;
        S.players = S.players.filter((p) => p.id !== m.id);
        return true;
      case 'newhost':
        if (!who.tv || !S.host || !['lobby', 'board'].includes(S.phase)) return false;
        S.host = null;
        return true;
      default: return false;
    }
  }
  return { state: () => S, view, join, act };
}
if (typeof module === 'object') module.exports = { createGame };
