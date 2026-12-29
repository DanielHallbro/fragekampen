'use strict';
// All text is set with textContent, so names can never become HTML.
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
// Language. Each device chooses for itself and remembers the choice. Swedish if nothing is chosen.
let LANG = 'sv';
try { if (localStorage.getItem('sprak') === 'en') LANG = 'en'; } catch { /* without storage it is Swedish */ }
function setLang(lang) {
  LANG = lang;
  try { localStorage.setItem('sprak', lang); } catch { /* the choice still applies until the page is reloaded */ }
  document.documentElement.lang = lang;
}
document.documentElement.lang = LANG;
// Ordinals: 1:a, 2:a, 3:e and 1st, 2nd, 3rd, 4th, 11th.
const ordSv = (n) => `${n}:${n % 10 === 1 || n % 10 === 2 ? (n % 100 === 11 || n % 100 === 12 ? 'e' : 'a') : 'e'}`;
const ordEn = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
// "Anna, Bert och Cilla"
const listSv = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} och ${xs[xs.length - 1]}` : xs[0]);
const listEn = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);
// The reaction time in hundredths. The same rounding as hundredths in game.js, which decides when two are equally fast.
// If one changes, the other must change the same way (dom-smoke checks that they match).
const hundredths = (ms) => Math.round(ms / 10);
const rtText = (ms) => (hundredths(ms) / 100).toFixed(2);

// All text in the interface, in Swedish and English. Texts with numbers or names are functions.
const T = {
  lang: { sv: 'English', en: 'Svenska' },
  langLabel: { sv: 'Change language to English', en: 'Byt språk till svenska' },
  noContact: { sv: 'Ingen kontakt med spelet. Kolla wifi.', en: "Can't reach the game. Check the wifi." },
  reconnecting: { sv: 'Kopplar upp igen...', en: 'Reconnecting...' },
  lostTv: { sv: 'Tappade kontakten med spelet', en: 'Lost contact with the game' },
  someone: { sv: 'Någon', en: 'Someone' },
  played: { sv: 'spelad', en: 'played' },
  // Random round from the question bank. The name of the round itself comes from the server.
  randomRound: { sv: 'Slumpad omgång', en: 'Random round' },
  randomAgain: { sv: 'Slumpa en ny omgång', en: 'Make a new random round' },
  // The lobby on the TV: the round row, the "Byt omgång" box, the "Skapa en egen" row and "Fler inställningar"
  roundNow: { sv: 'Omgång:', en: 'Round:' },
  changeRound: { sv: 'Byt omgång', en: 'Change round' },
  makeOwn: { sv: 'Skapa en egen:', en: 'Make your own:' },
  moreSettings: { sv: 'Fler inställningar', en: 'More settings' },
  offline: { sv: 'frånkopplad', en: 'disconnected' },
  next: { sv: 'Nästa', en: 'Next' },
  right: { sv: 'Rätt', en: 'Right' },
  wrong: { sv: 'Fel', en: 'Wrong' },
  correct: { sv: 'Rätt!', en: 'Correct!' },
  noAnswer: { sv: 'Inget svar', en: 'No answer' },
  practice: { sv: 'Övning', en: 'Practice' },
  practiceQ: { sv: 'Övningsfråga', en: 'Practice question' },
  trial: { sv: 'Övningsfråga – poängen räknas inte', en: "Practice question – points don't count" },
  forReal: { sv: 'Nu kör vi på riktigt!', en: "Now it's for real!" },
  nextForReal: { sv: 'Nästa: nu kör vi på riktigt', en: "Next: now it's for real" },
  final: { sv: 'Slutfrågan', en: 'The final question' },
  finalCat: { sv: (c) => `Slutfrågan: ${c}`, en: (c) => `Final question: ${c}` },
  category: { sv: 'Kategori: ', en: 'Category: ' },
  points: { sv: (c, v) => `${c}, ${v} poäng`, en: (c, v) => `${c}, ${v} points` },
  picks: { sv: (n) => `${n} väljer`, en: (n) => `${n} picks` },
  answering: { sv: (n) => `${n} svarar`, en: (n) => `${n} is answering` },
  hasBet: { sv: 'har satsat', en: 'has bet' },
  hasAnswered: { sv: 'har svarat', en: 'has answered' },
  startWith: { sv: (n) => `Starta ${n} med genomgång`, en: (n) => `Start ${n} with the rules` },
  startWithout: { sv: 'Starta utan genomgång', en: 'Start without the rules' },
  skipIntro: { sv: 'Hoppa över genomgången', en: 'Skip the rules' },
  toPractice: { sv: 'Till övningsfrågan', en: 'To the practice question' },
  skipPractice: { sv: 'Hoppa över övningen', en: 'Skip the practice' },
  openButtons: { sv: 'Öppna knapparna', en: 'Open the buttons' },
  showQ: { sv: 'Visa frågan', en: 'Show the question' },
  showRight: { sv: 'Visa rätt svar', en: 'Show the right answer' },
  showWinner: { sv: 'Visa vinnaren', en: 'Show the winner' },
  revealOrder: { sv: 'Svaren visas på TV:n, från lägst poäng till högst.', en: 'The answers are shown on the TV, from lowest score to highest.' },
  watchTv: { sv: 'Titta på TV:n', en: 'Watch the TV' },
  // TV
  soundOn: { sv: 'Slå på ljudet', en: 'Turn on sound' },
  musicOff: { sv: 'Stäng av musiken', en: 'Turn off music' },
  musicOn: { sv: 'Spela musik', en: 'Play music' },
  hostCard: { sv: 'Värd', en: 'Host' },
  hostCardText: { sv: 'Bara värden skannar den här', en: 'Only the host scans this one' },
  playerCard: { sv: 'Spelare', en: 'Players' },
  playerCardText: { sv: 'Skanna med mobilkameran', en: 'Scan with your phone camera' },
  nJoined: { sv: (n) => `${n} med`, en: (n) => `${n} joined` },
  whoIsIn: { sv: 'Vilka är med?', en: "Who's playing?" },
  remove: { sv: (n) => `Ta bort ${n}`, en: (n) => `Remove ${n}` },
  noHost: { sv: 'Värden är inte med än', en: "The host hasn't joined yet" },
  hostReady: { sv: 'Värden är redo', en: 'The host is ready' },
  hostOff: { sv: 'Värdens mobil är frånkopplad', en: "The host's phone is disconnected" },
  hostOffHint: { sv: 'Öppna värdsidan igen på mobilen, eller tryck Byt värdmobil.', en: 'Open the host page on the phone again, or press Change host phone.' },
  needTwo: { sv: 'Minst två spelare behövs', en: 'At least two players are needed' },
  needHost: { sv: 'Värden behöver gå med först', en: 'The host needs to join first' },
  howWePlay: { sv: (a, b) => `Så spelar vi, ${a} av ${b}`, en: (a, b) => `How to play, ${a} of ${b}` },
  pickPractice: { sv: 'Välj rutan Övning.', en: 'Pick the Practice square.' },
  listen: { sv: 'Lyssna på frågan. Vänta med knappen.', en: 'Listen to the question. Hold off on the button.' },
  getReadyAll: { sv: 'Gör er redo', en: 'Get ready' },
  pressNow: { sv: 'Tryck nu!', en: 'Buzz now!' },
  rightTo: { sv: (v, n) => `Rätt! ${v} poäng till ${n}`, en: (v, n) => `Correct! ${v} points to ${n}` },
  timeUp: { sv: 'Tiden är ute', en: "Time's up" },
  noPoints: { sv: 'Ingen poäng den här gången', en: 'No points this time' },
  resetAfter: { sv: '. Poängen nollas sedan.', en: '. The points will be reset afterwards.' },
  double: { sv: 'Dubbla poäng', en: 'Double points' },
  doubleSplash: { sv: 'DUBBLA POÄNG!', en: 'DOUBLE POINTS!' },
  doubleFor: { sv: (v) => `Dubbla poäng! ${v} poäng`, en: (v) => `Double points! ${v} points` },
  pointsN: { sv: (v) => `${v} poäng`, en: (v) => `${v} points` },
  timeUpHost: { sv: 'Tiden är ute – värden avgör', en: "Time's up – host decides" },
  timeUpYou: { sv: 'Tiden är ute. Du avgör: rätt eller fel?', en: "Time's up. You decide: right or wrong?" },
  answerLeft: { sv: 'Tid att svara: ', en: 'Time to answer: ' },
  react: { sv: (ms) => `${rtText(ms).replace('.', ',')} s`, en: (ms) => `${rtText(ms)} s` },
  reactions: { sv: 'Reaktionstid', en: 'Reaction time' },
  fastestTag: { sv: 'Snabbast', en: 'Fastest' },
  tooEarlyTag: { sv: 'För tidigt', en: 'Too early' },
  earlyFirst: { sv: 'för tidigt först', en: 'too early first' },
  arrivedLate: { sv: 'kom fram för sent', en: 'arrived too late' },
  prevOpening: { sv: 'Förra', en: 'Previous' },
  // Retake when the fastest were equally fast to the hundredth.
  deadHeat: { sv: 'Lika snabba!', en: 'Dead heat!' },
  reraceTv: { sv: (xs) => `${listSv(xs)} var exakt lika snabba. Bara de trycker en gång till.`, en: (xs) => `${listEn(xs)} were exactly as fast. Only they press again.` },
  reraceHost: { sv: (xs) => `Lika snabba: ${listSv(xs)}. Bara de trycker igen.`, en: (xs) => `Dead heat: ${listEn(xs)}. Only they press again.` },
  reraceYou: { sv: 'Lika snabba! Ni gör om det. Tryck när knappen lyser.', en: 'Dead heat! Go again. Press when the button lights up.' },
  reraceOut: { sv: 'Inte med', en: 'Sitting out' },
  reraceOthers: { sv: (xs) => `Lika snabba! Bara ${listSv(xs)} trycker nu.`, en: (xs) => `Dead heat! Only ${listEn(xs)} press now.` },
  youRt: { sv: (x) => `Du: ${x}`, en: (x) => `You: ${x}` },
  tiebreak: { sv: 'Skiljefråga!', en: 'Tiebreaker!' },
  tiebreakCat: { sv: 'Skiljefråga', en: 'Tiebreaker' },
  tiedOn: { sv: (xs, s) => `${listSv(xs)} har lika många poäng: ${s}`, en: (xs, s) => `${listEn(xs)} are tied on ${s} points` },
  tieRule: { sv: 'Första rätta svaret vinner. Poängen ändras inte.', en: 'The first right answer wins. The scores stay the same.' },
  onlyThese: { sv: (xs) => `Bara ${listSv(xs)} tävlar nu`, en: (xs) => `Only ${listEn(xs)} are playing now` },
  youreTied: { sv: 'Du är med i skiljefrågan. Vänta på frågan.', en: "You're in the tiebreaker. Wait for the question." },
  tieRight: { sv: (n) => `Rätt! ${n} vinner skiljefrågan`, en: (n) => `Correct! ${n} wins the tiebreaker` },
  tieAgain: { sv: 'Ingen fick rätt. En ny skiljefråga kommer.', en: 'Nobody got it. Another tiebreaker is coming.' },
  tieNoneLeft: { sv: 'Inga fler skiljefrågor. Det blir delad seger.', en: 'No more tiebreakers. It ends as a shared win.' },
  wonTie: { sv: 'vann skiljefrågan', en: 'won the tiebreaker' },
  nextTie: { sv: 'Nästa skiljefråga', en: 'Next tiebreaker' },
  showTieQ: { sv: 'Visa skiljefrågan', en: 'Show the tiebreaker' },
  shareWin: { sv: 'Delad seger', en: 'Shared win' },
  shareWinSure: { sv: 'Säker? Alla i toppen delar segern', en: 'Sure? Everyone at the top shares the win' },
  shareWinNow: { sv: 'Avsluta med delad seger', en: 'End with a shared win' },
  tieHost: { sv: 'Lika poäng i toppen. Visa skiljefrågan och läs den högt. Bara de som delar förstaplatsen får buzza.',
    en: 'A tie at the top. Show the tiebreaker and read it out loud. Only the players sharing first place can buzz.' },
  newHost: { sv: 'Ny värd', en: 'New host' },
  newHostText: { sv: 'Skanna med värdens nya mobil', en: "Scan with the host's new phone" },
  finRule1: { sv: 'Ni ser bara kategorin. Frågan kommer när alla har satsat.', en: 'You only see the category. The question comes once everyone has bet.' },
  finRule2: { sv: 'Satsa i hemlighet på mobilen: upp till alla dina poäng, eller upp till 500 om du har mindre.', en: 'Bet in secret on your phone: up to all your points, or up to 500 if you have less.' },
  finRule3: { sv: 'Rätt svar ger det du satsat. Fel svar tar det.', en: 'A right answer wins what you bet. A wrong answer loses it.' },
  // The catch-up rule: whoever can't reach the leader even with everything right gets paid double for a correct answer.
  finRule4: { sv: 'Kan du inte komma ikapp ens med allt rätt, får du dubbelt betalt för rätt svar.', en: "If you can't catch up even with a full bet, a right answer pays double." },
  doublePay: { sv: (xs) => `Dubbelt betalt för rätt svar: ${listSv(xs)}`, en: (xs) => `Double payout for a right answer: ${listEn(xs)}` },
  doubleMe: { sv: 'Du ligger långt efter: rätt svar ger dubbelt!', en: "You're far behind: a right answer pays double!" },
  doubleTag: { sv: 'dubbelt', en: 'double' },
  betWasDouble: { sv: (b, d) => `Insats ${b}, dubbelt betalt: ${d}`, en: (b, d) => `Bet ${b}, double payout: ${d}` },
  betting: { sv: 'satsar...', en: 'betting...' },
  typing: { sv: 'skriver...', en: 'typing...' },
  hostJudging: { sv: 'Värden rättar...', en: 'The host is checking the answers...' },
  nowReveal: { sv: 'Nu visar vi svaren, från lägst poäng till högst.', en: "Now let's see the answers, from lowest score to highest." },
  noBet: { sv: 'Satsade inget', en: 'No bet' },
  betWas: { sv: (b, d) => `Insats ${b}: ${d}`, en: (b, d) => `Bet ${b}: ${d}` },
  sharedWin: { sv: (xs) => `Delad seger: ${listSv(xs)}!`, en: (xs) => `Shared win: ${listEn(xs)}!` },
  wins: { sv: (n) => `${n} vinner!`, en: (n) => `${n} wins!` },
  place: { sv: ordSv, en: ordEn },
  swapHost: { sv: 'Byt värdmobil', en: 'Change host phone' },
  swapHostSure: { sv: 'Säker? Ny QR visas', en: 'Sure? A new QR code appears' },
  hideQr: { sv: 'Dölj QR', en: 'Hide QR' },
  showQr: { sv: 'Visa QR', en: 'Show QR' },
  end: { sv: 'Avsluta', en: 'End round' },
  endSure: { sv: 'Säker? Till slutfrågan', en: 'Sure? To the final question' },
  showA: { sv: 'Visa svaret', en: 'Show the answer' },
  showQAnyway: { sv: 'Visa frågan ändå', en: 'Show the question anyway' },
  showQSure: { sv: 'Säker? Saknade insatser blir 0', en: 'Sure? Missing bets count as 0' },
  stop: { sv: 'Stoppa tiden', en: 'Stop the clock' },
  stopSure: { sv: 'Säker? Inga fler svar', en: 'Sure? No more answers' },
  newGame: { sv: 'Nytt spel', en: 'New game' },
  newGameSure: { sv: 'Säker? Tillbaka till start', en: 'Sure? Back to the start' },
  fullscreen: { sv: 'Helskärm', en: 'Full screen' },
  // The phone
  secret: { sv: 'Svar, visa ingen', en: "Answer, don't show anyone" },
  alsoAccept: { sv: (xs) => `Godta även: ${xs}`, en: (xs) => `Also accept: ${xs}` },
  alsoAcceptOther: { sv: (xs) => `Godta även, på engelska: ${xs}`, en: (xs) => `Also accept, in Swedish: ${xs}` },
  scanToJoin: { sv: 'Skanna QR-koden på TV:n för att gå med.', en: 'Scan the QR code on the TV to join.' },
  becomeHostText: { sv: 'Du blir värd. Svaren visas bara på den här mobilen.', en: "You'll be the host. The answers only show on this phone." },
  yourName: { sv: 'Vad heter du?', en: "What's your name?" },
  becomeHost: { sv: 'Bli värd', en: 'Become host' },
  join: { sv: 'Gå med', en: 'Join' },
  wait: { sv: 'Vänta', en: 'Wait' },
  youreIn: { sv: 'Du är med', en: "You're in" },
  startsSoon: { sv: 'Spelet startar snart.', en: 'The game starts soon.' },
  practiceSoon: { sv: 'Snart kommer en övningsfråga. Titta på TV:n.', en: 'A practice question is coming up. Watch the TV.' },
  youPick: { sv: 'Du väljer', en: 'Your pick' },
  tellHost: { sv: 'Säg kategori och poäng till värden.', en: 'Tell the host a category and points.' },
  picksQ: { sv: (n) => `${n} väljer fråga.`, en: (n) => `${n} picks a question.` },
  tooEarly: { sv: 'För tidigt!', en: 'Too early!' },
  tooEarlyNote: { sv: 'Du tryckte innan knappen lyste. Vänta en stund.', en: 'You pressed before the button lit up. Wait a moment.' },
  pressed: { sv: 'Tryckt!', en: 'Buzzed!' },
  pressedNote: { sv: 'Snabbast reaktion vinner. Titta på TV:n.', en: 'The fastest reaction wins. Watch the TV.' },
  listenPress: { sv: 'Lyssna på frågan. Tryck när knappen lyser.', en: 'Listen to the question. Press when the button lights up.' },
  getReady: { sv: 'Gör dig redo. Tryck när knappen lyser.', en: 'Get ready. Press when the button lights up.' },
  out: { sv: 'Utslagen', en: 'Out' },
  outNote: { sv: 'Fel svar. De andra får chansen.', en: 'Wrong answer. The others get a chance.' },
  press: { sv: 'TRYCK!', en: 'BUZZ!' },
  fastest: { sv: 'Snabbast får svara.', en: 'Fastest gets to answer.' },
  answer: { sv: 'Svara!', en: 'Answer!' },
  tooLate: { sv: 'För sent', en: 'Too late' },
  youFirst: { sv: 'Du var snabbast. Säg svaret högt.', en: 'You were fastest. Say your answer out loud.' },
  wasFirst: { sv: (n) => `${n} var snabbast.`, en: (n) => `${n} was fastest.` },
  answerOnTv: { sv: 'Svaret syns på TV:n.', en: 'The answer is on the TV.' },
  hostChecks: { sv: 'Värden rättar', en: 'The host is checking' },
  yourAnswerIs: { sv: (a) => `Ditt svar: ${a}`, en: (a) => `Your answer: ${a}` },
  noTime: { sv: 'Du hann inte svara.', en: "You didn't answer in time." },
  youNow: { sv: (d, s) => `${d} poäng. Nu har du ${s}.`, en: (d, s) => `${d} points. You now have ${s}.` },
  youNowDouble: { sv: (d, s) => `${d} poäng, dubbelt betalt! Nu har du ${s}.`, en: (d, s) => `${d} points, double payout! You now have ${s}.` },
  oneAtATime: { sv: 'Svaren visas ett i taget.', en: 'The answers are shown one at a time.' },
  placeN: { sv: (n) => `Plats ${n}`, en: (n) => `${ordEn(n)} place` },
  over: { sv: 'Slut', en: 'Game over' },
  thanks: { sv: 'Tack för i dag! Resultatet syns på TV:n.', en: 'Thanks for playing! The results are on the TV.' },
  betRange: { sv: (m) => `Skriv ett tal från 0 till ${m}.`, en: (m) => `Enter a number from 0 to ${m}.` },
  tryAgain: { sv: 'Det gick inte. Försök igen.', en: "That didn't work. Try again." },
  howMuch: { sv: 'Hur mycket satsar du?', en: 'How much do you bet?' },
  nothing: { sv: 'Inget', en: 'Nothing' },
  half: { sv: 'Hälften', en: 'Half' },
  all: { sv: 'Allt', en: 'All' },
  max: { sv: 'Max', en: 'Max' },
  bet: { sv: 'Satsa', en: 'Bet' },
  betRules: { sv: (m) => `Rätt svar ger dig poängen du satsar. Fel svar tar dem. Du kan satsa från 0 till ${m}.`,
    en: (m) => `A right answer wins you the points you bet. A wrong answer loses them. You can bet from 0 to ${m}.` },
  notBet: { sv: 'Du har inte satsat än.', en: "You haven't bet yet." },
  youBet: { sv: (b) => `Du satsar ${b} poäng. Du kan ändra dig tills frågan visas.`, en: (b) => `You're betting ${b} points. You can change it until the question is shown.` },
  typeFirst: { sv: 'Skriv ditt svar först.', en: 'Type your answer first.' },
  tooLateMaybe: { sv: 'Det gick inte. Tiden kan vara slut.', en: "That didn't work. Time may be up." },
  yourAnswer: { sv: 'Ditt svar', en: 'Your answer' },
  send: { sv: 'Skicka', en: 'Send' },
  sec: { sv: ' sek', en: ' sec' },
  notAnswered: { sv: (b) => `Du har inte svarat än. Din insats: ${b} poäng.`, en: (b) => `You haven't answered yet. Your bet: ${b} points.` },
  sent: { sv: (a) => `Skickat: ${a}. Du kan ändra dig tills tiden är slut.`, en: (a) => `Sent: ${a}. You can change it until time runs out.` },
  // The host
  withOff: { sv: (x) => `${x}, frånkopplad`, en: (x) => `${x}, disconnected` },
  askScan: { sv: 'Be alla skanna QR-koden på TV:n.', en: 'Ask everyone to scan the QR code on the TV.' },
  whichRound: { sv: 'Vilken omgång spelar ni?', en: 'Which round are you playing?' },
  needTwoDot: { sv: 'Minst två spelare behövs.', en: 'At least two players are needed.' },
  slideOf: { sv: (a, b) => `Genomgång ${a} av ${b}. Läs gärna högt:`, en: (a, b) => `Rules ${a} of ${b}. Feel free to read them out loud:` },
  tryOnce: { sv: 'Nu provar ni en gång. Tryck på Övning, läs frågan högt och öppna knapparna som vanligt.',
    en: 'Now you try it once. Tap Practice, read the question out loud and open the buttons as usual.' },
  fixScores: { sv: 'Rätta poäng', en: 'Fix scores' },
  minus: { sv: (n) => `Minus 100 för ${n}`, en: (n) => `Minus 100 for ${n}` },
  plus: { sv: (n) => `Plus 100 för ${n}`, en: (n) => `Plus 100 for ${n}` },
  endRound: { sv: 'Avsluta omgången', en: 'End the round' },
  endRoundText: { sv: 'Hoppar över frågorna som är kvar och går till slutfrågan.', en: 'Skips the remaining questions and goes to the final question.' },
  toFinalNow: { sv: 'Gå till slutfrågan nu', en: 'Go to the final question now' },
  readCat: { sv: 'Läs upp kategorin. Spelarna satsar på sina mobiler.', en: 'Read out the category. The players bet on their phones.' },
  notYet: { sv: 'inte än', en: 'not yet' },
  dontRead: { sv: 'Frågan, läs inte upp den än:', en: "The question, don't read it out yet:" },
  waitingBets: { sv: 'Väntar på insatser...', en: 'Waiting for bets...' },
  forceQ: { sv: 'Visa frågan ändå (den som inte satsat satsar 0)', en: "Show the question anyway (anyone who hasn't bet bets 0)" },
  readQLeft: { sv: 'Läs frågan högt. Tid kvar: ', en: 'Read the question out loud. Time left: ' },
  stopNow: { sv: 'Stoppa tiden nu', en: 'Stop the clock now' },
  judgeTitle: { sv: 'Rätta svaren', en: 'Check the answers' },
  noAnswerWrong: { sv: 'Inget svar, räknas som fel', en: 'No answer, counts as wrong' },
  showResults: { sv: 'Visa resultatet på TV:n', en: 'Show the results on the TV' },
  tapEach: { sv: 'Tryck Rätt eller Fel för varje svar.', en: 'Tap Right or Wrong for each answer.' },
  rightAnswer: { sv: 'Rätt svar', en: 'The right answer' },
  verdict: { sv: (ok, d, s) => `${ok ? 'Rätt' : 'Fel'}, ${d === null ? 'satsade inget' : d}. Nu ${s} poäng.`,
    en: (ok, d, s) => `${ok ? 'Right' : 'Wrong'}, ${d === null ? 'no bet' : d}. Now ${s} points.` },
  reveal: { sv: 'Avslöjandet', en: 'The reveal' },
  showNext: { sv: (a, b) => `Visa nästa (${a} av ${b})`, en: (a, b) => `Show next (${a} of ${b})` },
  hostPoints: { sv: (c, v, d) => `${c}, ${v} poäng${d ? ' (dubbla!)' : ''}`, en: (c, v, d) => `${c}, ${v} points${d ? ' (double!)' : ''}` },
  readThenOpen: { sv: 'Läs frågan högt. Öppna sedan knapparna.', en: 'Read the question out loud. Then open the buttons.' },
  opensIn: { sv: 'Knapparna öppnas om ', en: 'The buttons open in ' },
  waitFastest: { sv: 'Väntar på den snabbaste...', en: 'Waiting for the fastest...' },
  phoneOff: { sv: ' (mobilen är frånkopplad)', en: ' (their phone is disconnected)' },
  skipShow: { sv: 'Hoppa över och visa svaret', en: 'Skip and show the answer' },
  practiceDone: { sv: 'Övningen är klar. Poängen nollas nu.', en: 'Practice is over. The points are reset now.' },
  nextQ: { sv: 'Nästa fråga', en: 'Next question' },
  overTv: { sv: 'Slut! Resultatet syns på TV:n.', en: 'Game over! The results are on the TV.' },
  sameAgain: { sv: 'Nytt spel med samma spelare', en: 'New game with the same players' },
  wipe: { sv: 'Börja om helt', en: 'Start over completely' },
  unplay: { sv: 'Glöm spelade omgångar', en: 'Forget played rounds' },
  unplaySure: { sv: 'Säker? Alla omgångar blir ospelade', en: 'Sure? All rounds become unplayed' },
  wipeSure: { sv: 'Säker? Alla spelare och poäng försvinner', en: 'Sure? All players and scores are removed' },
  wipeText: { sv: 'Tar bort alla spelare och poäng och glömmer vilka omgångar som är spelade. Du är kvar som värd. Spelarna skannar QR-koden igen.',
    en: 'Removes all players and scores and forgets which rounds have been played. You stay on as host. The players scan the QR code again.' },
  wipeYes: { sv: 'Ja, börja om helt', en: 'Yes, start over completely' },
  quitGame: { sv: 'Stäng av spelet', en: 'Quit the game' },
  quitSure: { sv: 'Säker? Spelet sparas och stängs av', en: 'Sure? The game is saved and shut down' },
  quitDone: { sv: 'Spelet är avstängt. Du kan stänga fönstret.', en: 'The game is shut down. You can close this window.' },
  quitIdle: { sv: 'Spelet stängdes av eftersom ingen har spelat på ett tag. Starta Frågekampen igen för att fortsätta.',
    en: 'The game was shut down because nobody has played for a while. Start Frågekampen again to continue.' },
  quitAgain: { sv: 'Allt är sparat. Öppna Frågekampen igen när ni vill fortsätta där ni var.', en: 'Everything is saved. Open Frågekampen again when you want to carry on where you left off.' },
  waitPlayers: { sv: 'Väntar på spelare', en: 'Waiting for players' },
  subIntro: { sv: (r) => `${r}, genomgång`, en: (r) => `${r}, rules` },
  subPractice: { sv: (r) => `${r}, övning`, en: (r) => `${r}, practice` },
  subFinal: { sv: (r) => `${r}, slutfrågan`, en: (r) => `${r}, final question` },
  subTie: { sv: (r) => `${r}, skiljefråga`, en: (r) => `${r}, tiebreaker` },
  subLeft: { sv: (r, n) => `${r}, ${n} frågor kvar`, en: (r, n) => `${r}, ${n} questions left` },
  youHost: { sv: 'Du är värd', en: "You're the host" },
  // The category picker and the editor, on the computer
  pickTitle: { sv: 'Välj kategorier', en: 'Choose categories' },
  ownTitle: { sv: 'Egna frågor', en: 'My questions' },
  toLobby: { sv: 'Tillbaka till lobbyn', en: 'Back to the lobby' },
  loading: { sv: 'Laddar...', en: 'Loading...' },
  noMatch: { sv: 'Inget matchar.', en: 'Nothing matches.' },
  searchCats: { sv: 'Sök kategori', en: 'Search categories' },
  audLabel: { sv: 'Publik', en: 'Audience' },
  audAny: { sv: 'Alla frågor', en: 'All questions' },
  audAlla: { sv: 'Passar alla', en: 'Suits everyone' },
  audUng: { sv: 'Yngre och alla', en: 'Younger and everyone' },
  audOld: { sv: 'Äldre och alla', en: 'Older and everyone' },
  onlyOwn: { sv: 'Bara egna frågor', en: 'Only my own questions' },
  levelsHead: { sv: 'Frågor per nivå som inte varit med de två senaste omgångarna', en: 'Questions per level not used in the last two rounds' },
  catReady: { sv: 'Alla nivåer finns', en: 'Every level covered' },
  catMissing: { sv: (pts) => `Saknar ${pts}`, en: (pts) => `Missing ${pts}` },
  nQuestions: { sv: (n) => `${n} frågor`, en: (n) => `${n} questions` },
  pickHint: { sv: 'Klicka på en kategori för att lägga till den. Enter väljer den första träffen.', en: 'Click a category to add it. Enter picks the first match.' },
  yourRound: { sv: 'Din omgång', en: 'Your round' },
  emptySlot: { sv: 'Tom plats', en: 'Empty slot' },
  moveUp: { sv: (n) => `Flytta upp ${n}`, en: (n) => `Move ${n} up` },
  randomRest: { sv: 'Slumpa resten', en: 'Random for the rest' },
  clearSlots: { sv: 'Töm', en: 'Clear' },
  createRound: { sv: 'Skapa omgång', en: 'Create round' },
  noMoreCats: { sv: 'Inga fler kategorier har frågor på alla nivåer med det här filtret.', en: 'No more categories have questions at every level with this filter.' },
  pickOne: { sv: 'Välj minst en kategori.', en: 'Choose at least one category.' },
  fewerCats: { sv: (n) => `${n} av 6 kategorier. Tomma platser blir inte med på tavlan.`, en: (n) => `${n} of 6 categories. Empty slots are left off the board.` },
  slotsFull: { sv: 'Alla sex platser är fyllda. Klicka på en plats för att ta bort den.', en: 'All six slots are full. Click a slot to remove it.' },
  notLobby: { sv: 'Spelet är inte i lobbyn. Avsluta omgången först.', en: 'The game is not in the lobby. Finish the round first.' },
  creating: { sv: 'Skapar omgången...', en: 'Creating the round...' },
  newQ: { sv: 'Ny fråga', en: 'New question' },
  editQ: { sv: 'Ändra fråga', en: 'Edit question' },
  yourQs: { sv: (n, m) => `Dina frågor (${n} av högst ${m})`, en: (n, m) => `Your questions (${n} of at most ${m})` },
  noOwn: { sv: 'Inga egna frågor än.', en: 'No questions of your own yet.' },
  searchQs: { sv: 'Sök fråga eller svar', en: 'Search question or answer' },
  bankTitle: { sv: 'Frågor i banken (kan inte ändras här)', en: 'Questions in the bank (read only)' },
  shownOf: { sv: (a, b) => `Visar ${a} av ${b}`, en: (a, b) => `Showing ${a} of ${b}` },
  fCats: { sv: 'Kategorier (en eller flera)', en: 'Categories (one or more)' },
  fKind: { sv: 'Typ', en: 'Type' },
  kindClue: { sv: 'Vanlig fråga', en: 'Normal question' },
  kindFinal: { sv: 'Slutfråga', en: 'Final question' },
  kindTie: { sv: 'Skiljefråga', en: 'Tiebreaker' },
  fLevel: { sv: 'Nivå', en: 'Level' },
  levelN: { sv: (n) => `${n} (${n * 100} poäng)`, en: (n) => `${n} (${n * 100} points)` },
  tagAlla: { sv: 'Alla', en: 'Everyone' },
  tagUng: { sv: 'Yngre', en: 'Younger' },
  tagOld: { sv: 'Äldre', en: 'Older' },
  fQ: { sv: 'Fråga', en: 'Question' },
  fA: { sv: 'Svar', en: 'Answer' },
  fAccept: { sv: 'Godta också (komma emellan)', en: 'Also accept (separated by commas)' },
  fFact: { sv: 'Fakta som visas efteråt', en: 'Fact shown afterwards' },
  fSrc: { sv: 'Källa (valfri, en adress)', en: 'Source (optional, an address)' },
  fHead: { sv: 'Rubrik på TV:n (valfri)', en: 'Heading on the TV (optional)' },
  fEnglish: { sv: 'Engelska (valfritt)', en: 'English (optional)' },
  fQen: { sv: 'Fråga på engelska', en: 'Question in English' },
  fAen: { sv: 'Svar på engelska', en: 'Answer in English' },
  fAcceptEn: { sv: 'Godta också på engelska', en: 'Also accept in English' },
  fFactEn: { sv: 'Fakta på engelska', en: 'Fact in English' },
  fHeadEn: { sv: 'Rubrik på engelska', en: 'Heading in English' },
  save: { sv: 'Spara', en: 'Save' },
  saveNew: { sv: 'Spara som ny', en: 'Save as new' },
  delQ: { sv: 'Ta bort frågan', en: 'Delete the question' },
  delSure: { sv: 'Säker? Den försvinner', en: 'Sure? It will be gone' },
  saved: { sv: 'Sparat.', en: 'Saved.' },
  deleted: { sv: 'Borttagen.', en: 'Deleted.' },
  sameWarn: { sv: (xs) => `Svaret finns redan i banken: ${xs}`, en: (xs) => `The answer already exists in the bank: ${xs}` },
  inCurated: { sv: 'Används i questions.js och kan inte tas bort här.', en: 'Used in questions.js, so it cannot be deleted here.' },
  // Own categories, in the editor and the picker
  ownMark: { sv: 'Egen', en: 'Own' },
  catsTitle: { sv: (n, m) => `Egna kategorier (${n} av högst ${m})`, en: (n, m) => `My categories (${n} of at most ${m})` },
  noOwnCats: { sv: 'Inga egna kategorier än. Lägg till en här, så kan dina frågor använda den.', en: 'No categories of your own yet. Add one here and your questions can use it.' },
  catNameSv: { sv: 'Namn på kategorin', en: 'Category name' },
  catNameEn: { sv: 'Namn på engelska (valfritt)', en: 'Name in English (optional)' },
  addCat: { sv: 'Lägg till kategori', en: 'Add category' },
  renameCat: { sv: 'Byt namn', en: 'Rename' },
  saveName: { sv: 'Spara namnet', en: 'Save the name' },
  cancel: { sv: 'Avbryt', en: 'Cancel' },
  delCat: { sv: 'Ta bort', en: 'Delete' },
  delCatSure: { sv: 'Säker?', en: 'Sure?' },
  catUses: { sv: (n) => (n === 1 ? '1 fråga' : `${n} frågor`), en: (n) => (n === 1 ? '1 question' : `${n} questions`) },
  catUnused: { sv: 'Inga frågor än', en: 'No questions yet' },
  catDelHint: { sv: 'En kategori kan bara tas bort när ingen fråga använder den. Flytta frågorna till en annan kategori, eller ta bort dem, först.',
    en: 'A category can only be deleted when no question uses it. Move its questions to another category, or delete them, first.' },
  catSaved: { sv: 'Kategorin är sparad.', en: 'The category is saved.' },
  catDeleted: { sv: 'Kategorin är borttagen.', en: 'The category is deleted.' },
  // Saved rounds, in the lobby on the TV
  savedRounds: { sv: 'Sparade omgångar', en: 'Saved rounds' },
  saveRound: { sv: 'Spara omgången', en: 'Save round' },
  saveRoundText: { sv: 'Spara den valda omgången, så kan ni spela samma frågor igen en annan gång.', en: 'Save the chosen round so you can play the same questions again another time.' },
  roundName: { sv: 'Namn på omgången', en: 'Name of the round' },
  newName: { sv: 'Nytt namn', en: 'New name' },
  savedTitle: { sv: (n, m) => `Sparade omgångar (${n} av högst ${m})`, en: (n, m) => `Saved rounds (${n} of at most ${m})` },
  noSaved: { sv: 'Inga sparade omgångar än. Slumpa eller välj en omgång, och tryck på Spara omgången.', en: 'No saved rounds yet. Make a random or custom round and press Save round.' },
  savedOn: { sv: (d) => `sparad ${d}`, en: (d) => `saved ${d}` },
  chooseSaved: { sv: 'Välj', en: 'Choose' },
  renamedRound: { sv: 'Namnet är bytt.', en: 'The name is changed.' },
  deletedRound: { sv: 'Omgången är borttagen.', en: 'The round is deleted.' },
  // Share a saved round as a file
  exportRound: { sv: 'Exportera', en: 'Export' },
  importRound: { sv: 'Importera', en: 'Import' },
  shareHint: { sv: 'Exportera sparar omgången som en fil som du kan skicka till någon annan. Importera läser in en sådan fil.',
    en: 'Export saves the round as a file you can send to someone else. Import reads in such a file.' },
  importTooBig: { sv: 'Filen är för stor för att vara en omgång.', en: 'The file is too big to be a round.' },
  importNotRound: { sv: 'Filen är inte en omgång från Frågekampen.', en: 'The file is not a Frågekampen round.' },
  imported: { sv: (name) => `Omgången ${name} är importerad.`, en: (name) => `The round ${name} is imported.` },
  importedOwn: { sv: (n) => (n === 1 ? 'En egen fråga lades till.' : `${n} egna frågor lades till.`),
    en: (n) => (n === 1 ? 'One question of your own was added.' : `${n} questions of your own were added.`) },
  importedSwapped: { sv: (n) => (n === 1 ? 'En fråga fanns inte i din version av spelet och byttes mot en annan på samma nivå.' : `${n} frågor fanns inte i din version av spelet och byttes mot andra på samma nivå.`),
    en: (n) => (n === 1 ? 'One question was not in your version of the game and was replaced with another at the same level.' : `${n} questions were not in your version of the game and were replaced with others at the same level.`) },
  importedDropped: { sv: (n) => (n === 1 ? 'En kategori gick inte att fylla och togs bort.' : `${n} kategorier gick inte att fylla och togs bort.`),
    en: (n) => (n === 1 ? 'One category could not be filled and was removed.' : `${n} categories could not be filled and were removed.`) },
  close: { sv: 'Stäng', en: 'Close' },
};
// Text in the device's language. If an English text is missing, the Swedish one is used.
function t(key, ...args) {
  const x = T[key][LANG] !== undefined ? T[key][LANG] : T[key].sv;
  return typeof x === 'function' ? x(...args) : x;
}
// Content from the server comes as x and x_en. English is used if the device is set to English.
const loc = (sv, en) => (LANG === 'en' && en !== undefined && en !== null ? en : sv);
const tx = (o, key) => loc(o[key], o[`${key}_en`]);
// The main text and the other version, if they differ. solo: only Swedish when the device is set to Swedish (the TV).
function both(sv, en, solo) {
  if (en === undefined || en === null) en = sv;
  if (LANG === 'en') return [en, en === sv ? null : sv];
  return [sv, solo || en === sv ? null : en];
}
// An element with the main text large and the other version smaller below.
function twin(tag, cls, sv, en, solo) {
  const [main, other] = both(sv, en, solo);
  return h(tag, { class: cls }, main, other && h('small', { class: 'other' }, other));
}
// The language button. It shows the language you switch to, in that language.
function langBtn(after) {
  return h('button', { type: 'button', class: 'lang', lang: LANG === 'en' ? 'sv' : 'en', 'aria-label': t('langLabel'),
    onclick: () => { setLang(LANG === 'en' ? 'sv' : 'en'); after(); } }, t('lang'));
}
async function post(url, body) {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await r.json();
  } catch { return { error: T.noContact.sv, error_en: T.noContact.en }; }
}
// GET to the server. Returns the answer, or an error in both languages.
async function getJson(url) {
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!r.ok) return { error: T.noContact.sv, error_en: T.noContact.en };
    return await r.json();
  } catch { return { error: T.noContact.sv, error_en: T.noContact.en }; }
}
// The server's clock. Each device measures its offset from the server like NTP does: asks for the time several times
// and trusts the answer with the shortest round trip, since it has the least delay that could skew it.
// All times from the server are absolute, so buttons and countdowns switch at the same moment on all screens,
// no matter when the message arrived.
const SYNC_EVERY = 15000;    // a new measurement this often
const SYNC_KEEP = 120000;    // old measurements are forgotten, since clocks drift apart a little
const localNow = () => (typeof performance === 'object' && performance.timeOrigin ? performance.timeOrigin + performance.now() : Date.now());
const clock = { offset: 0, samples: [], onChange: null };
const serverNow = () => localNow() + clock.offset;
// A press in server time. The event's own timestamp is more exact than when the code got to run.
// A timestamp in the future or more than 300 ms back comes from another clock (older Safari), and isn't used.
function eventTime(e) {
  const n = localNow(), at = e && typeof performance === 'object' && performance.timeOrigin && e.timeStamp > 0 ? performance.timeOrigin + e.timeStamp : n;
  return (at <= n + 5 && n - at < 300 ? at : n) + clock.offset;
}
// gen is incremented when the measurements start over. A measurement in progress when the screen went dark is thrown away,
// since the phone's clock may have stopped in the middle of it.
let syncGen = 0, syncing = false;
async function timeSample(gen) {
  const t0 = localNow();
  try {
    const opts = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store' };
    if (typeof AbortSignal === 'function' && typeof AbortSignal.timeout === 'function') opts.signal = AbortSignal.timeout(3000);
    const r = await fetch('/api/time', opts);
    const { now } = await r.json();
    const t1 = localNow();
    if (Number.isFinite(now) && gen === syncGen) clock.samples.push({ rtt: t1 - t0, offset: now - (t0 + t1) / 2, at: t1 });
  } catch { /* the next measurement gets to try again */ }
}
function resyncClock() { syncGen++; syncing = false; clock.samples = []; syncClock(6); }
async function syncClock(n) {
  if (syncing) return;
  syncing = true;
  const gen = syncGen;
  for (let i = 0; i < n; i++) { await timeSample(gen); if (gen !== syncGen) return; }
  syncing = false;
  const t = localNow();
  clock.samples = clock.samples.filter((x) => t - x.at < SYNC_KEEP).slice(-20);
  if (!clock.samples.length) return;
  const best = clock.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
  const moved = Math.abs(best.offset - clock.offset);
  clock.offset = best.offset;
  if (moved > 15 && clock.onChange) clock.onChange();
}
function connect(url, onState, onLink) {
  let es, last = 0;
  const open = () => {
    if (es) es.close();
    last = Date.now();
    es = new EventSource(url);
    es.onmessage = (e) => {
      last = Date.now(); onLink(true);
      const v = JSON.parse(e.data);
      // Rough guess until the first real measurement is done.
      if (!clock.samples.length && Number.isFinite(v.now)) clock.offset = v.now - localNow();
      onState(v);
    };
    es.addEventListener('ping', () => { last = Date.now(); onLink(true); });
    es.onerror = () => onLink(false);
  };
  open();
  syncClock(6);
  // Phones lose the connection when the screen goes dark, and the clock may have stopped. Reconnect and measure again at once.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { open(); resyncClock(); } });
  setInterval(() => { if (!document.hidden && Date.now() - last > 12000) { onLink(false); open(); } }, 3000);
  setInterval(() => { if (!document.hidden) syncClock(2); }, SYNC_EVERY);
  return open;
}
// Redraws when the server's clock reaches the nearest of the times. One wait at a time per page.
let wakeTimer = null;
function wakeAt(fn, ...times) {
  clearTimeout(wakeTimer);
  const t = serverNow(), next = Math.min(...times.filter((x) => Number.isFinite(x) && x > t));
  if (Number.isFinite(next)) wakeTimer = setTimeout(fn, next - t + 5);
}
// The buttons light up when the server's clock has reached openAt, even if the server hasn't yet sent that they opened.
const lit = (st) => !!st.clue && (st.phase === 'open' || (st.phase === 'countdown' && st.clue.openAt !== null && serverNow() >= st.clue.openAt));
const score = (n) => String(n).replace('-', '\u2212');
// With a plus sign, for wins and losses: +300, −300.
const signed = (n) => (n > 0 ? '+' : '') + score(n);
// Time left until a server time. Without a server time, what was left when the state arrived is used.
const timeLeft = (st) => (!st.timer ? 0 : Number.isFinite(st.timer.to) ? Math.max(0, st.timer.to - serverNow()) : Math.max(0, st.timer.left - (Date.now() - st.at)));
// Seconds left. zero: count down to 0 and run onZero there, otherwise stop at 1.
function countdown(st, onTick, opts = {}) {
  const el = h('span', { class: 'count' }), min = opts.zero ? 0 : 1;
  const tick = () => {
    const ms = timeLeft(st), n = Math.max(min, Math.ceil(ms / 1000));
    el.textContent = n;
    if (onTick) onTick(n);
    if (n > min) setTimeout(() => { if (el.isConnected) tick(); }, ms - (n - 1) * 1000 + 5);
    else if (opts.onZero && ms <= 0) opts.onZero();
  };
  tick();
  return el;
}

// Each player colour has its own tone in the buzzer.
const BUZZ_HZ = [330, 392, 440, 523, 587, 659, 740, 784];
// A real quiz-show buzzer: two slightly detuned square waves that "buzz",
// followed by a ringing ping in the player's own tone so you can hear who it was.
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
    o.type = 'sine'; o.frequency.value = f * m / 2; // root and fifth
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(0.28 * vol, s + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.7);
    o.connect(g).connect(ac.destination); o.start(s); o.stop(s + 0.75);
  }
}
