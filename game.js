'use strict';
// Spelets regler, utan nätverk. Används av servern och av testerna.
const { checkText, makeBoard, resolveBoards, boardIds, repairBoard, pickFilter, gaps, AUD_FILTERS, BOARD_CATS } = require('./bank.js');
const { createHistory } = require('./history.js');
const OPEN_MS = 15000;      // tid att buzza
const ANSWER_MS = 15000;    // tid att säga svaret efter buzzen. Sedan avgör värden, inget händer av sig självt.
const FINAL_MS = 60000;     // tid att svara på slutfrågan
// Den som trycker innan knappen lyser får trycka först så här långt efter att den tänts.
// Räknas från öppningen, inte från trycket, så den som chansar förlorar mot alla som reagerar inom en sekund.
const EARLY_LOCK_MS = 1000;
// Efter första buzzen väntar servern så här länge på andra buzzar. Den med kortast reaktionstid vinner,
// även om den kom fram senare över wifi.
const COLLECT_MS = 275;
// En mobil får påstå att den tryckte högst så här mycket senare än trycket kom fram (klockorna går aldrig exakt lika).
const CLAIM_SLACK_MS = 50;
// Är de snabbaste lika snabba på hundradelen blir det omtag: bara de får trycka igen, efter en ny nedräkning så här lång.
const RERACE_MS = 5000;
// Reaktionstiden i hundradelar, avrundad precis som TV:n visar den (T.react i public/common.js gör samma sak).
// Två tider som blir samma hundradel räknas som lika snabba.
const hundredths = (ms) => Math.round(ms / 10);
// En liten slumpgenerator med frö (mulberry32), för testerna: samma frö ger samma tal i samma ordning (0 <= x < 1).
// Servern använder den bara med FRAGEKAMPEN_SEED. Den är inte säker och får aldrig användas till koder eller id.
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const MAX_PLAYERS = 8;
const MAX_CATS = 8;
const BET_FLOOR = 500;      // alla får satsa minst upp till så här mycket
const FINAL = ['final-bet', 'final-answer', 'final-judge', 'final-reveal'];
const ASKING = ['clue', 'countdown', 'open', 'buzzed', 'reveal'];
// Skiljefrågor som används när omgången inte har några egna, eller när de har tagit slut.
const TIEBREAK = [
  { q: 'Vilken färg får man om man blandar blått och gult?', a: 'Grönt', accept: 'Grön', fact: 'Blått och gult är två av grundfärgerna i målarlådan. Den tredje är rött.',
    q_en: 'What colour do you get if you mix blue and yellow?', a_en: 'Green', fact_en: 'Blue and yellow are two of the primary colours in a paint box. The third is red.' },
  { q: 'Vilken planet kallas den röda planeten?', a: 'Mars', fact: 'Den röda färgen kommer från järnoxid, alltså rost, i marken.',
    q_en: 'Which planet is known as the red planet?', a_en: 'Mars', fact_en: 'The red colour comes from iron oxide, that is rust, in the ground.' },
  { q: 'Vilket djur brukar kallas djungelns konung?', a: 'Lejonet', accept: 'Lejon', fact: 'Lejon lever egentligen mest på savannen, inte i djungeln.',
    q_en: 'Which animal is called the king of the jungle?', a_en: 'The lion', accept_en: 'Lion', fact_en: 'Lions actually live mostly on the savanna, not in the jungle.' },
];
// Namnet på en omgång som byggts i kategoriväljaren.
const PICKED_NAME = { name: 'Vald omgång', name_en: 'Custom round' };
// Kategorin som visas för en skiljefråga.
const TIE_CAT = { name: 'Skiljefråga', name_en: 'Tiebreaker' };
// Övningsfrågan som används när omgången inte har någon egen.
const PRACTICE = { cat: 'Övning', q: 'Vad heter spelet som ni spelar just nu?', a: 'Frågekampen', fact: 'Bra! Nu vet ni hur det går till.',
  cat_en: 'Practice', q_en: 'What is the name of the game you are playing right now?', a_en: 'Frågekampen', fact_en: 'Nice! Now you know how it works.' };
const has = Object.hasOwn;
// accept får vara en text eller en lista med texter.
const alts = (x) => (x === undefined ? [] : [].concat(x));
// Den engelska versionen av ett fält. Saknas den används den svenska.
const en = (o, k) => (o[`${k}_en`] !== undefined ? o[`${k}_en`] : o[k]);
// 500 blir "en halv sekund", 3000 blir "3 sekunder".
const secs = (ms) => (ms === 500 ? 'en halv sekund' : ms === 1000 ? '1 sekund' : `${String(ms / 1000).replace('.', ',')} sekunder`);
const secsEn = (ms) => (ms === 500 ? 'half a second' : ms === 1000 ? '1 second' : `${ms / 1000} seconds`);

// Genomgången före spelet, på svenska och engelska. Tiderna kommer från de riktiga inställningarna.
function slides(countdownMs, finalMs) {
  const sv = [
    { title: 'Så går det till', lines: [
      'En av er väljer en ruta på tavlan.',
      'Värden läser frågan högt.',
      'Sedan tävlar alla om att få svara först.'] },
    { title: 'Vänta tills knappen lyser', lines: [
      `När frågan är läst räknar TV:n ner från ${Math.round(countdownMs / 1000)}.`,
      `Sedan lyser knappen på alla mobiler samtidigt. Tryck så fort du kan! Du har ${secs(OPEN_MS)} på dig.`,
      'Det är din reaktionstid som räknas, inte hur snabb din mobil eller ditt wifi är.',
      'Är några exakt lika snabba, på hundradelen, får bara de trycka en gång till.',
      `Trycker du innan knappen lyser blir du låst tills den har lyst i ${secs(EARLY_LOCK_MS)}.`] },
    { title: 'Rätt eller fel', lines: [
      `Den som reagerar snabbast säger sitt svar högt och har ${secs(ANSWER_MS)} på sig.`,
      'Rätt svar ger poäng, och då väljer du nästa ruta.',
      'Fel svar kostar lika mycket. Då får de andra chansen.',
      'Två hemliga rutor ger dubbla poäng.'] },
    { title: 'Slutfrågan', lines: [
      'Sist kommer en slutfråga. Först får ni bara veta kategorin.',
      `Då satsar alla i hemlighet på mobilen, upp till alla sina poäng. Har du under ${BET_FLOOR} får du ändå satsa upp till ${BET_FLOOR}.`,
      `Sedan visas frågan och alla skriver sitt svar. Ni har ${secs(finalMs)} på er.`,
      'Rätt svar ger det du satsat, fel svar tar det. Svaren visas ett i taget, och sist ser vi vem som vann.',
      'Kan du inte komma ikapp ens med allt rätt, får du dubbelt betalt för rätt svar.'] },
  ];
  const english = [
    { title: 'How it works', lines: [
      'One of you picks a square on the board.',
      'The host reads the question out loud.',
      'Then everyone races to answer first.'] },
    { title: 'Wait for the button to light up', lines: [
      `Once the question has been read, the TV counts down from ${Math.round(countdownMs / 1000)}.`,
      `Then the button lights up on every phone at the same moment. Press it as fast as you can! You have ${secsEn(OPEN_MS)}.`,
      'Your reaction time is what counts, not how fast your phone or the wifi is.',
      'If some of you are exactly as fast, to the hundredth of a second, only they press again.',
      `Press before it lights up and you are locked out until it has been lit for ${secsEn(EARLY_LOCK_MS)}.`] },
    { title: 'Right or wrong', lines: [
      `Whoever reacts fastest says their answer out loud and has ${secsEn(ANSWER_MS)}.`,
      'A right answer wins the points, and then you pick the next square.',
      'A wrong answer costs just as much. Then the others get a chance.',
      'Two secret squares are worth double points.'] },
    { title: 'The final question', lines: [
      'Last comes a final question. At first you only get to know the category.',
      `Then everyone bets in secret on their phone, up to all their points. If you have less than ${BET_FLOOR}, you can still bet up to ${BET_FLOOR}.`,
      `Then the question appears and everyone types their answer. You have ${secsEn(finalMs)}.`,
      'A right answer wins what you bet, a wrong answer loses it. The answers are shown one at a time, and at the end we see who won.',
      "If you can't catch up even with a full bet and a right answer, a right answer pays double."] },
  ];
  return sv.map((x, i) => ({ ...x, title_en: english[i].title, lines_en: english[i].lines }));
}

// Tvättar text från mobilerna: inga styrtecken, ett mellanslag i taget, högst max tecken.
function clean(raw, max) {
  const t = String(raw).normalize('NFC').replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
  return t && [...t].length <= max ? t : null;
}

// Kontrollerar questions.js. Returnerar ett felmeddelande, eller null om allt är rätt.
function checkBoards(B) {
  const str = (x) => typeof x === 'string' && x.trim() !== '';
  // Valfria fält: accept, fact och de engelska versionerna.
  const extra = checkText;
  const nameEn = (o, at) => (o.name_en !== undefined && !str(o.name_en) ? `${at}: name_en ska vara text.` : null);
  if (!Array.isArray(B) || !B.length) return 'questions.js ska innehålla en lista med minst en omgång.';
  const names = new Set();
  for (const [i, b] of B.entries()) {
    if (!b || !str(b.name)) return `Omgång nummer ${i + 1} saknar name.`;
    if (names.has(b.name)) return `Två omgångar heter "${b.name}". Ge dem olika namn.`;
    names.add(b.name);
    if (nameEn(b, b.name)) return nameEn(b, b.name);
    if (!Array.isArray(b.categories) || b.categories.length < 1 || b.categories.length > MAX_CATS) return `${b.name}: categories ska vara en lista med 1 till ${MAX_CATS} kategorier.`;
    for (const [j, c] of b.categories.entries()) {
      if (!c || !str(c.name)) return `${b.name}, kategori nummer ${j + 1} saknar name.`;
      if (nameEn(c, `${b.name}, ${c.name}`)) return nameEn(c, `${b.name}, ${c.name}`);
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
    // Övningsfrågan får utelämnas. Då används en inbyggd.
    const o = b.practice;
    if (o !== undefined) {
      if (!o || !str(o.cat) || !str(o.q) || !str(o.a)) return `${b.name}: practice ska ha cat, q och a som text.`;
      const pe = extra(o, `${b.name}, övningsfrågan`);
      if (pe) return pe;
    }
    // Skiljefrågorna får utelämnas. Då används de inbyggda.
    if (b.tiebreak !== undefined) {
      if (!Array.isArray(b.tiebreak)) return `${b.name}: tiebreak ska vara en lista med frågor.`;
      for (const [j, x] of b.tiebreak.entries()) {
        const at = `${b.name}, skiljefråga ${j + 1}`;
        if (!x || !str(x.q) || !str(x.a)) return `${at}: q och a ska vara text.`;
        const te = extra(x, at);
        if (te) return te;
      }
    }
  }
  return null;
}

// Ikappregeln: id för dem som inte kan nå ledarens poäng ens om de satsar max och svarar rätt.
// Ledaren och den som delar ledningen är aldrig med. Exakt ikapp (s + max = ledaren) räknas som att man når.
function outOfReach(players) {
  if (!players.length) return [];
  const lead = Math.max(...players.map((p) => p.score));
  return players.filter((p) => p.score + Math.max(p.score, BET_FLOOR) < lead).map((p) => p.id);
}

// Placering med delade platser: 300, 300, 100 ger 1, 1, 3.
// Med en vinnare av skiljefrågan blir hen ensam etta och de andra med samma poäng tvåor: 1, 2, 3.
function ranking(players, tieWinner) {
  const sorted = [...players].sort((a, b) => b.score - a.score || (b.id === tieWinner) - (a.id === tieWinner));
  const top = sorted.length ? sorted[0].score : 0, won = sorted.some((p) => p.id === tieWinner && p.score === top);
  return sorted.map((p) => {
    let place = sorted.findIndex((x) => x.score === p.score) + 1;
    if (won && p.score === top) place = p.id === tieWinner ? 1 : 2;
    return { id: p.id, score: p.score, place };
  });
}

// same = false betyder att frågefilen har ändrats sedan spelet sparades.
// now är serverns klocka i millisekunder. Testerna kan styra den.
// bank är frågebanken ({ cats, questions }) som slumpade omgångar tas ur, och rand är deras slumpkälla (0 <= x < 1).
// history är gränssnittet mot historiken (history.js): data(), start(ids), record(id, ok) och clear().
function createGame({ boards, randInt, newId, isOnline, onChange, saved, same = true, countdownMs = 3000, finalMs = FINAL_MS, now = () => Date.now(),
  bank = { cats: {}, questions: [] }, history = createHistory(), rand = Math.random, reraceMs = RERACE_MS }) {
  const firstFree = (played) => Math.max(0, boards.findIndex((b) => !played.includes(b.name)));
  // intro = vilken bild i genomgången som visas, practice = övningsfrågan pågår, fresh = första rutan i riktiga spelet.
  // tie = skiljefrågan: vilka som delar förstaplatsen, hur många frågor som är använda och vem som vann.
  // rnd = den slumpade omgången, med id som i questions.js. Den står sist i listan, efter omgångarna i questions.js.
  // notice = felet när banken inte räckte till en slumpad omgång.
  let S = { seq: 1, phase: 'lobby', host: null, players: [], played: [], board: 0, used: [], won: {}, doubles: [], turn: null, clue: null, fin: null,
    intro: null, practice: false, fresh: false, tie: null, rnd: null, notice: null };
  if (saved && same) S = { ...S, ...saved };
  else if (saved) {
    // Behåll spelare och värd, men börja om i lobbyn med de nya frågorna.
    S.seq = (Number(saved.seq) || 0) + 1;
    S.host = saved.host || null;
    S.players = (saved.players || []).map((p) => ({ ...p, score: 0 }));
    S.played = (saved.played || []).filter((n) => boards.some((b) => b.name === n));
    S.board = firstFree(S.played);
    S.rnd = saved.rnd || null;
  }
  // Den slumpade omgången sparas med id och slås upp i banken. Har en fråga försvunnit (en egen fråga som tagits bort)
  // byts den mot en annan på samma nivå. Går omgången inte att laga försvinner den.
  let rndBoard = null;
  function setRnd(r) {
    S.rnd = null;
    rndBoard = null;
    const fixed = repairBoard(r, { bank, rand, history: history.data() });
    const x = fixed ? resolveBoards([fixed], bank) : { error: true };
    if (!x.error && x.boards[0] && x.boards[0].categories.length) { S.rnd = fixed; rndBoard = x.boards[0]; }
  }
  const all = () => (rndBoard ? [...boards, rndBoard] : boards);
  // Lagar den slumpade omgången. Tappade den kategorier mitt i spelet stämmer inte tavlan längre, och då börjar spelet om i lobbyn.
  // Returnerar true om något ändrades.
  function refreshRnd() {
    const before = S.rnd, active = S.board === boards.length && !!before;
    const cats = before && Array.isArray(before.categories) ? before.categories.length : 0;
    setRnd(before);
    if (S.rnd === before) return false;
    if (active && S.phase !== 'lobby' && (!S.rnd || S.rnd.categories.length !== cats)) {
      S.players.forEach((p) => { p.score = 0; });
      Object.assign(S, { used: [], won: {}, clue: null, turn: null, doubles: [], fin: null, intro: null, practice: false, fresh: false, tie: null, phase: 'lobby' });
      S.seq++;
    }
    if ((active && !S.rnd) || !all()[S.board]) S.board = firstFree(S.played);
    return true;
  }
  refreshRnd();
  if (!Number.isInteger(S.board) || !all()[S.board]) S.board = 0;
  const SLIDES = slides(countdownMs, finalMs);
  const tieList = () => [...(all()[S.board].tiebreak || []), ...TIEBREAK];
  // Sparat spel från en äldre version saknar fälten för buzzarna. Omstart mitt i en öppning börjar om från frågan.
  // Ett omtag som avbröts står kvar: värden öppnar igen och bara de som var lika snabba får trycka.
  if (S.clue) S.clue = { early: [], race: [], late: [], prev: null, opening: 0, at: 0, rerace: null, ...S.clue, cands: [], openAt: null };
  if (S.clue && !(Array.isArray(S.clue.rerace) && S.clue.rerace.length > 1 && ['clue', 'countdown', 'open'].includes(S.phase))) S.clue.rerace = null;
  if (S.clue && S.clue.tb && !(S.tie && Number.isInteger(S.clue.n) && tieList()[S.clue.n])) { S.clue = null; S.phase = 'end'; }
  if (S.phase === 'tiebreak' && !S.tie) S.phase = 'end';
  // För tidiga tryck under den avbrutna nedräkningen ska inte låsa i nästa.
  if (S.phase === 'open' || S.phase === 'countdown') { S.phase = 'clue'; if (S.clue) S.clue.early = []; }
  if ((FINAL.includes(S.phase) && !S.fin) || (['clue', 'buzzed', 'reveal'].includes(S.phase) && !S.clue)) S.phase = S.tie ? 'tiebreak' : S.practice ? 'practice' : 'board';
  if (S.phase === 'buzzed' && !S.clue.buzz) S.phase = 'clue';
  // Ett sparat spel från en äldre version saknar ikappregeln. Poängen ändras inte förrän avslöjandet, så de räknas från dem
  // (under avslöjandet från poängen före).
  if (S.fin && !Array.isArray(S.fin.behind)) {
    S.fin.behind = outOfReach(S.players.map((p) => ({ id: p.id, score: has(S.fin.before || {}, p.id) ? S.fin.before[p.id] : p.score })));
  }
  if (S.phase === 'intro' && !(S.intro && Number.isInteger(S.intro.step) && S.intro.step >= 0 && S.intro.step < SLIDES.length)) S.intro = { step: 0 };
  if (S.phase === 'practice') S.practice = true;
  // from och to är när tiden för läget började och tar slut, i serverns tid. Mobilerna räknar ner mot samma tider.
  let timer = null, collect = null, from = 0, to = 0;
  const player = (id) => S.players.find((p) => p.id === id);
  const B = () => all()[S.board];
  const total = () => B().categories.length * 5;
  const value = (k) => (k.tb ? 0 : (k.r + 1) * 100 * (k.double ? 2 : 1));
  const practiceOf = () => B().practice || PRACTICE;
  // Frågan som visas just nu, från tavlan, övningen eller skiljefrågorna.
  const clueOf = (k) => (k.practice ? practiceOf() : k.tb ? tieList()[k.n] : B().categories[k.c].clues[k.r]);
  // race är insamlingens reaktionstider, late är tryck som kom fram efter insamlingen och prev är förra öppningens tider.
  // rerace är de som var lika snabba och nu gör om det, annars null.
  const newClue = (x) => ({ c: null, r: 0, double: false, buzz: null, result: null, locked: [], early: [], cands: [], race: [], late: [], prev: null, opening: 0, at: now(), openAt: null, rerace: null, ...x });
  // De som tävlar om frågan: alla, bara de som delar förstaplatsen i skiljefrågan, eller bara de som var lika snabba i ett omtag.
  const field = (k) => (k.rerace ? k.rerace : k.tb ? S.tie.ids : S.players.map((p) => p.id));
  const tbOn = () => !!S.tie && (S.phase === 'tiebreak' || (ASKING.includes(S.phase) && !!S.clue && !!S.clue.tb));
  const maxBet = (p) => Math.max(p.score, BET_FLOOR);
  // Ikappregeln i slutfrågan: den som inte kan nå ledarens poäng ens med största insatsen och rätt svar
  // får dubbelt betalt för rätt svar. Räknas en gång, när insatserna öppnar, och gäller hela slutfrågan.
  const behindIds = (ps) => outOfReach(ps.map((p) => ({ id: p.id, score: p.score })));
  const paysDouble = (id) => !!S.fin && Array.isArray(S.fin.behind) && S.fin.behind.includes(id);
  const allBet = () => S.players.every((p) => !isOnline(p.id) || has(S.fin.bets, p.id));
  const allJudged = () => S.players.every((p) => !has(S.fin.answers, p.id) || has(S.fin.judged, p.id));
  // Statistik för frågebanken: en ruta på tavlan är klar. Rätt om någon svarade rätt.
  // En ruta som hoppas över innan knapparna har öppnats räknas inte.
  function stat(k) {
    if (k.practice || k.tb || (k.result === 'skipped' && !k.opening)) return;
    const o = clueOf(k);
    if (o && o.id) history.record(o.id, k.result === 'correct');
  }

  function arm() {
    clearTimeout(timer);
    clearTimeout(collect);
    const ms = { countdown: S.clue && S.clue.rerace ? reraceMs : countdownMs, open: OPEN_MS, buzzed: ANSWER_MS, 'final-answer': finalMs }[S.phase];
    if (!ms) return;
    const t0 = now();
    // Knapparna öppnas på en bestämd tid, och tiden att buzza räknas därifrån, även om timern slog till lite sent.
    from = S.phase === 'open' ? S.clue.openAt : t0;
    to = from + ms;
    if (S.phase === 'countdown') S.clue.openAt = to;
    // Svarstiden är bara en klocka. Värden avgör ändå.
    if (S.phase === 'buzzed') return;
    timer = setTimeout(fire, Math.max(0, to - t0));
    if (timer && timer.unref) timer.unref();
  }
  function fire() {
    if (S.phase === 'countdown') setPhase('open');
    else if (S.phase === 'open') {
      // Någon har buzzat och servern samlar in reaktionstider. decide() avgör snart.
      if (S.clue.cands.length) return;
      S.clue.result = 'timeout';
      stat(S.clue);
      setPhase('reveal');
    } else if (S.phase === 'final-answer') toJudge();
    else return;
    onChange();
  }
  function setPhase(phase) {
    // Omtaget gäller bara tills buzzen är avgjord eller frågan är slut.
    if (S.clue && !['clue', 'countdown', 'open'].includes(phase)) S.clue.rerace = null;
    S.phase = phase; S.seq++; arm();
  }
  // Efter omstart mitt i slutfrågan får spelarna en ny hel minut, och den som svarar nya 15 sekunder.
  if (S.phase === 'final-answer' || S.phase === 'buzzed') arm();
  // Nedräkning till en ny öppning. Ett fel svar öppnar igen, och då gäller nya för tidiga tryck.
  // Förra öppningens tider sparas, så att TV:n kan visa dem mindre.
  function countdown(again) {
    const k = S.clue;
    k.opening++;
    if (again) {
      k.prev = k.race.length || k.late.length || k.early.length ? { race: k.race, late: k.late, earlyIds: k.early } : null;
      k.early = [];
    }
    k.cands = [];
    k.race = [];
    k.late = [];
    setPhase('countdown');
  }
  // Reaktionstiden kan inte vara negativ, och inte längre än tiden tills trycket kom fram.
  function reaction(k, m, at) {
    const claim = Number.isFinite(m.pressedAt) ? m.pressedAt - k.openAt : at - k.openAt;
    return Math.round(Math.max(0, Math.min(claim, at - k.openAt + CLAIM_SLACK_MS)));
  }
  // Ett giltigt tryck som kom fram efter insamlingen men inom öppningen. Det sparas bara för att visas,
  // och ändrar aldrig vem som vann.
  function lateBuzz(k, me, m, at) {
    if (m.early === true || at > k.openAt + OPEN_MS || [...k.race, ...k.late].some((x) => x.id === me.id)) return false;
    const rt = reaction(k, m, at);
    if (k.early.includes(me.id) && rt < EARLY_LOCK_MS) return false;
    k.late.push({ id: me.id, rt });
    k.late.sort((a, b) => a.rt - b.rt);
    return true;
  }
  // Insamlingen är slut: kortast reaktionstid vinner. Är flera lika snabba på hundradelen (som TV:n visar tiden)
  // vinner ingen. Då blir det omtag med en ny nedräkning, och bara de lika snabba får trycka. Igen och igen tills en är snabbast.
  function decide() {
    const k = S.clue;
    if (S.phase !== 'open' || !k.cands.length) return;
    const race = [...k.cands].sort((a, b) => a.rt - b.rt);
    k.race = race.map((x) => ({ id: x.id, rt: x.rt }));
    k.cands = [];
    const tied = race.filter((x) => hundredths(x.rt) === hundredths(race[0].rt)).map((x) => x.id);
    if (tied.length > 1) {
      // Omtagets tider sparas som förra öppningen, så att TV:n visar dem för sig och inte blandar ihop dem med de nya.
      k.rerace = tied;
      countdown(true);
    } else {
      k.buzz = race[0].id;
      setPhase('buzzed');
    }
    onChange();
  }
  // m.pressedAt är när mobilen trycktes, i serverns tid enligt mobilens klocka. m.early betyder att knappen inte lyste.
  function buzz(me, m) {
    const k = S.clue;
    if (!me || !k || !['clue', 'countdown', 'open', 'buzzed'].includes(S.phase) || k.locked.includes(me.id) || !field(k).includes(me.id)) return false;
    const at = now(), early = m.early === true;
    // Trycket hörde till en tidigare öppning eller fråga (gammal vy). Det räknas inte, inte heller som för tidigt.
    if (!early && m.openAt !== undefined && m.openAt !== k.openAt) return false;
    if (S.phase === 'buzzed') return lateBuzz(k, me, m, at);
    // Timern hann inte öppna knapparna, men tiden har gått. Öppna nu. Läget har ändrats, så svaret blir true.
    let opened = false;
    if (S.phase === 'countdown' && !early && at >= k.openAt) { setPhase('open'); opened = true; }
    if (S.phase !== 'open' || early) {
      // För tidigt, enligt mobilen eller enligt servern. Låst tills knappen har lyst i EARLY_LOCK_MS.
      if (k.early.includes(me.id)) return false;
      k.early.push(me.id);
      return true;
    }
    if (at > k.openAt + OPEN_MS || k.cands.some((x) => x.id === me.id)) return opened;
    const rt = reaction(k, m, at);
    if (k.early.includes(me.id) && rt < EARLY_LOCK_MS) return opened;
    k.cands.push({ id: me.id, rt });
    if (k.cands.length === 1) {
      collect = setTimeout(decide, COLLECT_MS);
      if (collect && collect.unref) collect.unref();
    }
    return true;
  }

  function reset() {
    S.players.forEach((p) => { p.score = 0; });
    Object.assign(S, { used: [], won: {}, clue: null, turn: null, doubles: [], fin: null, intro: null, practice: false, fresh: false, tie: null });
    const pool = [];
    B().categories.forEach((_, c) => { for (let r = 2; r < 5; r++) pool.push(`${c},${r}`); });
    for (let i = 0; i < 2; i++) S.doubles.push(pool.splice(randInt(pool.length), 1)[0]);
  }
  // Från genomgången eller övningen till riktiga spelet. Övningspoängen nollas.
  function toReal() {
    S.players.forEach((p) => { p.score = 0; });
    Object.assign(S, { clue: null, intro: null, practice: false, fresh: true });
    S.turn = S.players[randInt(S.players.length)].id;
    setPhase('board');
  }
  function toFinal() {
    S.clue = null;
    S.fresh = false;
    S.fin = { bets: {}, answers: {}, judged: {}, before: {}, order: [], step: 0, behind: behindIds(S.players) };
    setPhase('final-bet');
  }
  // Den som inte svarade räknas som fel.
  function toJudge() {
    for (const p of S.players) if (!has(S.fin.answers, p.id)) S.fin.judged[p.id] = false;
    setPhase('final-judge');
  }
  function result(id) {
    const F = S.fin, ok = F.judged[id] === true, bet = has(F.bets, id) ? F.bets[id] : 0, before = F.before[id];
    const double = paysDouble(id), gain = ok ? bet * (double ? 2 : 1) : -bet;
    return { id, answer: has(F.answers, id) ? F.answers[id] : null, ok, bet, noBet: !has(F.bets, id), double, gain, before, after: before + gain };
  }
  // Nästa skiljefråga. När de är slut blir det delad seger.
  function tieClue() {
    if (S.tie.n >= tieList().length) { S.clue = null; setPhase('end'); return; }
    S.clue = newClue({ tb: true, n: S.tie.n++ });
    setPhase('clue');
  }

  // Varje roll får bara det den behöver. Spelare får varken fråga eller svar,
  // och ingen ser någon annans insats eller svar på slutfrågan före avslöjandet.
  function view(who) {
    const me = who.pid ? player(who.pid) : null;
    const role = who.tv ? 'tv' : who.host ? 'host' : me ? 'player' : 'guest';
    if (role === 'guest') return { role };
    const b = B(), p = S.phase;
    const v = {
      role, seq: S.seq, now: now(), phase: p, hasHost: !!S.host, hostOnline: !!S.host && isOnline('host'), round: b.name, round_en: en(b, 'name'),
      players: S.players.map((x) => ({ id: x.id, name: x.name, color: x.color, score: x.score, online: isOnline(x.id), turn: x.id === S.turn })),
    };
    if (role === 'player') v.me = me.id;
    else {
      v.cats = b.categories.map((c) => c.name); v.cats_en = b.categories.map((c) => en(c, 'name'));
      v.used = S.used; v.won = S.won || {}; v.left = total() - S.used.length;
      if (p === 'lobby') {
        v.pick = S.board;
        v.boards = all().map((x) => ({ name: x.name, name_en: en(x, 'name'), played: S.played.includes(x.name), ...(x.random ? { random: true } : {}), ...(x.saved ? { saved: true } : {}) }));
        if (S.notice) v.notice = { error: S.notice.error, error_en: S.notice.error_en };
      }
    }
    if (S.practice) v.practice = true;
    if (p === 'board' && S.fresh) v.fresh = true;
    // Spelarna får bara rubriken. TV:n och värden får hela texten. Båda språken, eftersom språket väljs i varje enhet.
    if (p === 'intro') {
      const x = SLIDES[S.intro.step];
      v.intro = { step: S.intro.step, count: SLIDES.length, title: x.title, title_en: x.title_en };
      if (role !== 'player') Object.assign(v.intro, { lines: x.lines, lines_en: x.lines_en });
    }
    // Tiderna är absoluta, i serverns klocka. left finns kvar för den som inte har synkat klockan.
    if (['countdown', 'open', 'buzzed', 'final-answer'].includes(p)) v.timer = { from, to, total: to - from, left: Math.max(0, to - now()) };
    if (S.tie && (tbOn() || p === 'end')) v.tie = { ids: S.tie.ids, winner: S.tie.winner, left: tieList().length - S.tie.n };
    const k = S.clue;
    if (k && !['board', 'lobby', 'end', 'tiebreak'].includes(p) && !FINAL.includes(p)) {
      // Varje text skickas på båda språken, men bara till den som får se den.
      const o = clueOf(k), c = k.practice ? { name: o.cat, name_en: en(o, 'cat') } : k.tb ? TIE_CAT : b.categories[k.c];
      v.clue = { cat: c.name, cat_en: en(c, 'name'), value: value(k), double: k.double, locked: k.locked, buzz: k.buzz, result: k.result,
        at: k.at, opening: k.opening, openAt: k.openAt, openMs: OPEN_MS, earlyMs: EARLY_LOCK_MS, race: k.race };
      if (k.practice) v.clue.practice = true;
      if (k.tb) v.clue.tb = true;
      // Vilka som gör om det efter lika snabba tider. Bara id, så alla får veta det.
      if (k.rerace) v.clue.rerace = k.rerace;
      // Bara den som tryckte för tidigt får veta det.
      if (role === 'player' && k.early.includes(me.id)) v.clue.early = true;
      // När buzzen är avgjord: alla tider och vilka som tryckte för tidigt till TV:n och värden, den egna tiden till spelaren.
      // Bara id och millisekunder, aldrig något om frågan.
      if (p === 'buzzed' || p === 'reveal') {
        if (role !== 'player') Object.assign(v.clue, { late: k.late, earlyIds: k.early, prev: k.prev });
        else {
          const mine = [...k.race, ...k.late].find((x) => x.id === me.id);
          if (mine) v.clue.myRt = mine.rt;
        }
      }
      // Under omtaget ser TV:n och värden de lika tiderna, som förra öppningen.
      if (k.rerace && role !== 'player') v.clue.prev = k.prev;
      if (role !== 'player') Object.assign(v.clue, { q: o.q, q_en: en(o, 'q') });
      if (role === 'host') Object.assign(v.clue, { a: o.a, a_en: en(o, 'a'), accept: alts(o.accept), accept_en: alts(en(o, 'accept')), fact: o.fact, fact_en: en(o, 'fact') });
      if (role === 'tv' && p === 'reveal') Object.assign(v.clue, { a: o.a, a_en: en(o, 'a'), fact: o.fact, fact_en: en(o, 'fact') });
    }
    if (FINAL.includes(p)) v.fin = finView(role, me);
    if (p === 'end') v.ranks = ranking(S.players, S.tie && S.tie.winner);
    return v;
  }
  function finView(role, me) {
    const F = S.fin, f = B().final, p = S.phase, n = F.order.length;
    // Vilka som får dubbelt betalt är offentligt: det följer av poängen som alla ser.
    const o = { cat: f.cat, cat_en: en(f, 'cat'), behind: F.behind };
    if (p !== 'final-bet' || role === 'host') Object.assign(o, { q: f.q, q_en: en(f, 'q') });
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
      Object.assign(o, { a: f.a, a_en: en(f, 'a'), accept: alts(f.accept), accept_en: alts(en(f, 'accept')), fact: f.fact, fact_en: en(f, 'fact') });
      if (p === 'final-judge') {
        o.answers = S.players.map((x) => ({ id: x.id, text: has(F.answers, x.id) ? F.answers[x.id] : null, ok: has(F.judged, x.id) ? F.judged[x.id] : null }));
        o.ready = allJudged();
      }
    }
    if (p === 'final-reveal') {
      o.step = F.step; o.count = n;
      o.shown = F.order.slice(0, F.step).map(result);
      if (F.step > n) Object.assign(o, { a: f.a, a_en: en(f, 'a'), fact: f.fact, fact_en: en(f, 'fact') });
    }
    return o;
  }

  function join(rawName, pid) {
    const name = clean(rawName, 14);
    // Felen skickas på båda språken. Mobilen visar det som passar.
    if (!name) return { error: 'Skriv ett namn på 1 till 14 tecken.', error_en: 'Enter a name of 1 to 14 characters.' };
    const old = pid ? player(pid) : null;
    if (S.players.some((p) => p !== old && p.name.toLowerCase() === name.toLowerCase())) return { error: 'Namnet är upptaget. Välj ett annat.', error_en: 'That name is taken. Pick another one.' };
    if (old) { old.name = name; return { id: old.id }; }
    if (S.players.length >= MAX_PLAYERS) return { error: 'Spelet är fullt.', error_en: 'The game is full.' };
    let color = 0;
    while (S.players.some((p) => p.color === color)) color++;
    const p = { id: newId(), name, color, score: 0 };
    S.players.push(p);
    return { id: p.id, isNew: true };
  }

  // Kategoriväljaren: en omgång med de valda kategorierna, i ordning. rest = slumpa kategorier till de tomma platserna.
  // aud och own är filtret (se pickFilter i bank.js). Går en vald kategori inte att fylla skapas ingen omgång,
  // och S.notice säger vilken och vilka nivåer som saknas.
  function build(m) {
    if (S.phase !== 'lobby' || !Array.isArray(m.cats) || m.cats.length > BOARD_CATS) return false;
    if (!m.cats.every((c) => typeof c === 'string' && has(bank.cats, c)) || new Set(m.cats).size !== m.cats.length) return false;
    if ((m.rest !== undefined && typeof m.rest !== 'boolean') || (m.own !== undefined && typeof m.own !== 'boolean')) return false;
    const aud = m.aud === undefined ? '' : m.aud;
    if (!AUD_FILTERS.includes(aud) || (!m.cats.length && !m.rest)) return false;
    const tagFilter = pickFilter({ aud, own: !!m.own }), H = history.data();
    const r = makeBoard({ bank, cats: m.cats, tagFilter, rand, history: H, size: m.rest ? BOARD_CATS : m.cats.length, name: PICKED_NAME });
    if (!r.error && r.missing.length) {
      const g = gaps({ bank, cats: r.missing, tagFilter, history: H });
      const part = (lang) => g.map((x) => {
        const name = bank.cats[x.cat][lang === 'sv' ? 'sv' : 'en'];
        if (!x.levels.length) return lang === 'sv' ? `${name} (frågorna räcker inte till alla valda)` : `${name} (not enough questions for all your picks)`;
        const pts = x.levels.map((l) => l * 100).join(', ');
        return lang === 'sv' ? `${name} (saknar ${pts})` : `${name} (missing ${pts})`;
      });
      const join = (xs, and) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}` : xs[0]);
      S.notice = { error: `Det gick inte att fylla ${join(part('sv'), 'och')}. Välj en annan kategori eller ändra filtret.`,
        error_en: `Could not fill ${join(part('en'), 'and')}. Choose another category or change the filter.`, missing: g };
      return true;
    }
    if (r.error) { S.notice = { error: r.error, error_en: r.error_en }; return true; }
    S.notice = null;
    setRnd(r.board);
    if (!rndBoard) return false;
    S.played = S.played.filter((n) => n !== rndBoard.name);
    S.board = boards.length;
    return true;
  }

  // Returnerar true om något ändrades.
  function act(who, m) {
    const k = S.clue, F = S.fin;
    const me = who.pid && !who.tv && !who.host ? player(who.pid) : null;
    if (m.type === 'buzz') return buzz(me, m);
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
        if (S.phase !== 'lobby' || !Number.isInteger(m.b) || m.b < 0 || m.b >= all().length) return false;
        S.board = m.b;
        S.notice = null;
        return true;
      case 'random': {
        // Slumpad omgång ur banken, utan frågor från de senaste omgångarna. Den blir vald i lobbyn.
        if (S.phase !== 'lobby') return false;
        const r = makeBoard({ bank, rand, history: history.data() });
        if (r.error) { S.notice = { error: r.error, error_en: r.error_en }; return true; }
        S.notice = null;
        setRnd(r.board);
        if (!rndBoard) return false;
        S.played = S.played.filter((n) => n !== rndBoard.name);
        S.board = boards.length;
        return true;
      }
      case 'build': return build(m);
      case 'start':
        if (S.phase !== 'lobby' || !S.host || S.players.length < 2) return false;
        if (m.intro !== undefined && typeof m.intro !== 'boolean') return false;
        reset();
        S.notice = null;
        if (!S.played.includes(B().name)) S.played.push(B().name);
        // Historiken: en ny omgång, och alla dess frågor stämplas med den.
        history.start(boardIds(B()));
        // Med genomgång väljs den som börjar först när riktiga spelet startar.
        if (m.intro) { S.intro = { step: 0 }; setPhase('intro'); return true; }
        S.turn = S.players[randInt(S.players.length)].id;
        setPhase('board');
        return true;
      case 'skipintro':
        // Hoppar över både genomgången och övningsfrågan.
        if (S.phase !== 'intro') return false;
        toReal();
        return true;
      case 'skippractice':
        if (!S.practice || !['practice', ...ASKING].includes(S.phase)) return false;
        toReal();
        return true;
      case 'select': {
        // Övningstavlan har bara en ruta, och den lämnar inga spår på den riktiga tavlan.
        if (S.phase === 'practice') {
          if (m.practice !== true) return false;
          S.clue = newClue({ practice: true });
          setPhase('clue');
          return true;
        }
        if (S.phase !== 'board' || !Number.isInteger(m.c) || !Number.isInteger(m.r)) return false;
        if (m.c < 0 || m.c >= B().categories.length || m.r < 0 || m.r > 4) return false;
        const key = `${m.c},${m.r}`;
        if (S.used.includes(key)) return false;
        S.used.push(key);
        S.fresh = false;
        S.clue = newClue({ c: m.c, r: m.r, double: S.doubles.includes(key) });
        setPhase('clue');
        return true;
      }
      case 'open':
        // För tidiga tryck medan värden läste frågan gäller den här öppningen.
        if (S.phase !== 'clue') return false;
        countdown(false);
        return true;
      case 'judge': {
        // TV:n får också döma, ifall värdens mobil har dött. Skiljefrågan ändrar inga poäng.
        if (S.phase !== 'buzzed' || typeof m.ok !== 'boolean') return false;
        const p = player(k.buzz);
        if (!k.tb) p.score += m.ok ? value(k) : -value(k);
        if (m.ok) {
          if (k.tb) S.tie.winner = p.id;
          else if (!k.practice) { S.won[`${k.c},${k.r}`] = p.id; S.turn = p.id; }
          k.result = 'correct';
          stat(k);
          setPhase('reveal');
          return true;
        }
        k.locked.push(p.id);
        k.buzz = null;
        if (field(k).every((id) => k.locked.includes(id))) { k.result = 'nobody'; stat(k); setPhase('reveal'); } else countdown(true);
        return true;
      }
      case 'reveal':
        if (!['clue', 'countdown', 'open', 'buzzed'].includes(S.phase)) return false;
        k.buzz = null;
        k.result = 'skipped';
        stat(k);
        setPhase('reveal');
        return true;
      case 'next':
        if (S.phase === 'intro') {
          if (S.intro.step < SLIDES.length - 1) { S.intro.step++; S.seq++; return true; }
          S.intro = null;
          S.practice = true;
          setPhase('practice');
          return true;
        }
        if (S.phase === 'tiebreak') { tieClue(); return true; }
        if (S.phase !== 'reveal') return false;
        if (k.practice) { toReal(); return true; }
        if (k.tb) {
          if (S.tie.winner) { S.clue = null; setPhase('end'); } else tieClue();
          return true;
        }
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
        if (F.step > F.order.length) {
          // Delar flera förstaplatsen blir det skiljefråga i stället för vinnare.
          const top = ranking(S.players).filter((r) => r.place === 1).map((r) => r.id);
          if (top.length > 1) { S.tie = { ids: top, n: 0, winner: null }; setPhase('tiebreak'); } else setPhase('end');
          return true;
        }
        if (F.step < F.order.length) { const r = result(F.order[F.step]), p = player(r.id); if (p) p.score = r.after; }
        F.step++;
        S.seq++;
        return true;
      case 'tieshare':
        // Värden kan när som helst under skiljefrågan bestämma att det blir delad seger.
        if (!tbOn() || S.tie.winner) return false;
        S.clue = null;
        setPhase('end');
        return true;
      case 'newgame':
        if (S.phase !== 'end') return false;
        reset();
        S.board = firstFree(S.played);
        setPhase('lobby');
        return true;
      case 'wipe':
        // Börja om helt: inga spelare, inga poäng, inga spelade omgångar. Värden blir kvar.
        // Historiken glöms också, men statistiken finns kvar.
        Object.assign(S, { players: [], played: [], board: 0, used: [], won: {}, doubles: [], turn: null, clue: null, fin: null, intro: null, practice: false, fresh: false, tie: null, notice: null });
        setRnd(null);
        history.clear();
        setPhase('lobby');
        return true;
      case 'unplay':
        // Glömmer vilka omgångar som är spelade, och historiken. Spelarna och statistiken blir kvar.
        if (S.phase !== 'lobby' || !S.played.length) return false;
        S.played = [];
        history.clear();
        return true;
      case 'kick':
        if (S.phase !== 'lobby' || typeof m.id !== 'string') return false;
        S.players = S.players.filter((p) => p.id !== m.id);
        return true;
      case 'newhost':
        if (!who.tv || !S.host || ['intro', 'practice', ...ASKING].includes(S.phase)) return false;
        S.host = null;
        return true;
      default: return false;
    }
  }
  // En egen kategori har bytt namn: den sparade omgången får det nya namnet. En borttagen kategori behåller sitt gamla namn,
  // och dess rutor lagas av repairBoard som vanligt. Returnerar true om något namn ändrades.
  function renameCats() {
    if (!S.rnd || !Array.isArray(S.rnd.categories)) return false;
    let changed = false;
    const categories = S.rnd.categories.map((c) => {
      const x = c && typeof c.cat === 'string' && has(bank.cats, c.cat) && bank.cats[c.cat].own ? bank.cats[c.cat] : null;
      if (!x || (x.sv === c.name && x.en === c.name_en)) return c;
      changed = true;
      return { ...c, name: x.sv, name_en: x.en };
    });
    if (changed) S.rnd = { ...S.rnd, categories };
    return changed;
  }
  // Frågebanken har ändrats medan servern kör (egna frågor och kategorier). Den slumpade omgången slås upp igen och lagas vid behov.
  // Returnerar true om något ändrades.
  function bankChanged() { const had = !!S.rnd, renamed = renameCats(); return refreshRnd() || renamed || had; }

  // Sparade omgångar (saved.js). Bara servern anropar dessa, för TV:n på datorn. Mobilerna når dem inte via act().
  // Namnet på en sparad omgång i lobbyn. Krockar det med en omgång i questions.js får det ett tillägg,
  // eftersom spelade omgångar hålls reda på med namnet.
  const savedName = (name) => (boards.some((b) => b.name === name || en(b, 'name') === name)
    ? { name: `${name} (sparad)`, name_en: `${name} (saved)` } : { name, name_en: name });
  // Den slumpade eller valda omgången har sparats som id, med namnet name. only: gäll bara om omgången redan är den sparade only
  // (byta namn, ta bort). id = null: den sparade togs bort, och namnet står kvar. Namnet byts bara i lobbyn, så att
  // en omgång som spelas inte byter namn mitt i. Returnerar true om något ändrades.
  function markSaved(id, name, only) {
    if (!S.rnd || (only !== undefined && S.rnd.saved !== only)) return false;
    const next = { ...S.rnd, ...(name && S.phase === 'lobby' ? savedName(name) : {}) };
    if (id === null) delete next.saved; else next.saved = id;
    setRnd(next);
    S.seq++;
    return true;
  }
  // Väljer en sparad omgång i lobbyn, som en slumpad omgång. Frågor som inte finns längre (en borttagen egen fråga)
  // byts som vanligt av repairBoard. Går den inte att laga står den förra omgången kvar.
  // Returnerar { ok, repaired } eller { error, error_en }.
  function useSaved(entry) {
    if (S.phase !== 'lobby') return { error: 'Spelet är inte i lobbyn. Avsluta omgången först.', error_en: 'The game is not in the lobby. Finish the round first.' };
    // Kategorierna får sina namn från banken som de heter nu.
    const categories = entry.board.categories.map((c) => (has(bank.cats, c.cat) ? { ...c, name: bank.cats[c.cat].sv, name_en: bank.cats[c.cat].en } : c));
    const raw = { ...savedName(entry.name), random: true, saved: entry.id, ...entry.board, categories };
    const fixed = repairBoard(raw, { bank, rand, history: history.data() });
    const x = fixed ? resolveBoards([fixed], bank) : { error: true };
    if (x.error || !x.boards[0] || !x.boards[0].categories.length) {
      return { error: 'Omgången går inte att spela längre: för många av dess frågor finns inte kvar i banken.',
        error_en: 'The round can no longer be played: too many of its questions are gone from the bank.' };
    }
    setRnd(fixed);
    if (!rndBoard) return { error: 'Omgången gick inte att välja.', error_en: 'The round could not be chosen.' };
    S.played = S.played.filter((n) => n !== rndBoard.name);
    S.board = boards.length;
    const repaired = fixed !== raw;
    S.notice = repaired ? { error: 'Några frågor i den sparade omgången finns inte längre och har bytts mot andra på samma nivå.',
      error_en: 'Some questions in the saved round no longer exist and were replaced with others at the same level.' } : null;
    S.seq++;
    return { ok: true, repaired };
  }
  return { state: () => S, view, join, act, bankChanged, markSaved, useSaved };
}
if (typeof module === 'object') module.exports = { createGame, checkBoards, ranking, outOfReach, BET_FLOOR, hundredths, OPEN_MS, FINAL_MS, ANSWER_MS, EARLY_LOCK_MS, COLLECT_MS, CLAIM_SLACK_MS, RERACE_MS, PRACTICE, TIEBREAK, PICKED_NAME, slides, seeded };
