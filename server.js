'use strict';
// Frågekampen: frågesport på TV med mobiler som buzzers.
// Webbserver och åtkomst. Reglerna ligger i game.js. Inga npm-beroenden. Starta med: node server.js
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { createGame, checkBoards, seeded } = require('./game.js');
const { loadAll, catCounts, boardIds } = require('./bank.js');
const { upsertOwn, deleteOwn, saveOwn, catMap, upsertCat, deleteCat, MAX_OWN, MAX_OWN_CATS } = require('./egna.js');
const { createHistory, loadHistory, saveHistory } = require('./history.js');
const { addSaved, renameSaved, deleteSaved, summary, loadSaved, saveSaved, exportRound, exportDisposition, importRound, MAX_SAVED, MAX_SAVED_NAME, MAX_IMPORT_BYTES } = require('./saved.js');
const { parseSeed, dataPaths, parseArgs, USAGE, questionsSource, pickLan, openCommand, protectedLocation, protectedLocationTip, appMode, idleLimits, idleAction } = require('./platform.js');
const { launch, showDialog, probeSettled, openTv } = require('./macapp.js');

// Den packade appen (tools/build.js) är en enda fil med Node och spelet i. Då finns sidorna och frågorna inbyggda,
// och spelet sparas i ~/Frågekampen. Med node server.js är allt som förut, i projektmappen.
const SEA = (() => { try { return require('node:sea').isSea(); } catch { return false; } })();
const EMBEDDED = SEA ? require('fragekampen:embedded') : null;
// Mac-appen (Fragekampen.app): inget textfönster. Utdata går till loggen och fel visas i en ruta. Se macapp.js.
// APP_CHILD = servern som startaren har startat (den första processen startar bara den och avslutas).
const APP = appMode({ sea: SEA, execPath: process.execPath, env: process.env });
const APP_CHILD = APP && !!process.env.FRAGEKAMPEN_APP_CHILD;
// Engelska till felen om filerna, som bara finns på svenska. Mac-appen visar dem i en ruta.
const FILE_EN = 'A file could not be read. Fix or move the file named above, then start Frågekampen again.';
let LOG_FILE = null;
// Stoppar servern med ett fel. Den packade appen startas med ett dubbelklick, och fönstret ska inte stängas
// innan man hunnit läsa felet (på Windows stängs det direkt när programmet slutar). Mac-appen visar felet i en ruta.
function fatal(msg) {
  console.error(msg);
  if (APP) {
    showDialog({ text: LOG_FILE ? `${msg}\n\nMer information / More information: ${LOG_FILE}` : msg, icon: 'stop', buttons: ['OK'] });
    process.exit(1);
  }
  if (SEA && process.stdin.isTTY) {
    console.error('\nTryck Enter för att stänga. / Press Enter to close.');
    try { fs.readSync(0, Buffer.alloc(64)); } catch { /* inget att vänta på */ }
  }
  process.exit(1);
}
// Flaggorna: --check (kontrollera frågorna och avsluta) och --data-dir <mapp>. Se platform.js.
const ARGS = parseArgs(process.argv.slice(2));
if (ARGS.error) fatal(`${ARGS.error}\n${USAGE}`);
if (ARGS.help) { console.log(USAGE); process.exit(0); }
// Datamappen: projektmappen med node server.js, ~/Frågekampen i den packade appen, eller FRAGEKAMPEN_HOME / --data-dir.
const PATHS = dataPaths({ sea: SEA, home: os.homedir(), projectDir: __dirname, env: process.env, dataDir: ARGS.dataDir });
const HOW = SEA ? 'Se instruktionerna, eller README.md på GitHub.' : 'Se README.md och HANDOFF.md för hur den ska se ut.';
const PORT = Number(process.env.PORT) || 3000;
LOG_FILE = APP ? PATHS.log : null;
// Mac-appen, första processen: startaren (macapp.js) visar rutan om appen ligger kvar i skivavbilden, öppnar TV-vyn
// om spelet redan är igång, och startar annars servern som en egen process. Resten av filen körs då inte här.
if (APP && !APP_CHILD && !ARGS.check) {
  const childArgs = SEA ? process.argv.slice(2) : [...process.execArgv, ...process.argv.slice(1)];
  launch({ paths: PATHS, port: PORT, childArgs, home: os.homedir() });
  return; // en CommonJS-fil får sluta här, också i den packade appen (tools/sea-runtime.js)
}

// De egna frågorna och kategorierna från redigeraren. JSON som servern skriver, och som aldrig körs.
const EGNA_FILE = PATHS.egna;
// Omgångarna: en questions.js i ~/Frågekampen går före de inbyggda i den packade appen. Den körs som kod.
const Q_SOURCE = questionsSource({ override: PATHS.override, builtIn: path.join(__dirname, 'questions.js'), exists: (f) => fs.existsSync(f) });
const Q_NAME = Q_SOURCE.custom ? Q_SOURCE.file : 'questions.js';
if (Q_SOURCE.custom) {
  console.log(`Använder dina egna omgångar från ${Q_SOURCE.file} i stället för de inbyggda.\n`
    + 'Filen körs som kod, så använd bara en fil som du har skrivit själv eller litar på. Ta bort eller byt namn på den för att få tillbaka de inbyggda omgångarna.\n'
    + `Using your own rounds from ${Q_SOURCE.file} instead of the built-in ones.`);
}
// Frågebanken (bank/*.js och egna frågor) och omgångarna (questions.js). Id i omgångarna slås upp i banken.
// Nya filer i bank/ läses när servern startar.
const loaded = loadAll(__dirname, { egnaFile: EGNA_FILE, questionsFile: Q_SOURCE.custom ? Q_SOURCE.file : undefined, readdir: EMBEDDED ? EMBEDDED.readdir : undefined });
if (loaded.error) fatal(`${loaded.error}\nRätta filen och starta igen. ${HOW}${APP ? `\n\n${FILE_EN}` : ''}`);
const { bank: BANK, boards: QUESTIONS, base: BASE, baseCats: BASE_CATS } = loaded;
let OWN = loaded.own, OWN_CATS = loaded.ownCats;
const problem = checkBoards(QUESTIONS);
if (problem) fatal(`Fel i ${Q_NAME}: ${problem}\nRätta filen och starta igen. ${SEA ? HOW : 'Se README.md för hur den ska se ut.'}${APP ? `\n\n${FILE_EN}` : ''}`);
// Sparade omgångar: JSON som servern skriver, och som aldrig körs. En trasig fil stoppar servern, som egna.json,
// så att den inte skrivs över av misstag.
const SAVED_FILE = PATHS.saved;
const savedLoaded = loadSaved(SAVED_FILE);
if (savedLoaded.error) fatal(`${savedLoaded.error}\nRätta eller flytta filen och starta igen.${APP ? `\n\n${FILE_EN}` : ''}`);
let SAVED = savedLoaded.list;
// --check: banken, de egna frågorna och omgångarna gick att läsa. Inget skrivs, och ingen server startas.
if (ARGS.check) {
  console.log(`OK: ${BASE.length} frågor i banken, ${OWN.length} egna, ${QUESTIONS.length} omgångar (${Q_NAME}), ${SAVED.length} sparade.`);
  process.exit(0);
}
// En egen datamapp (packade appen, FRAGEKAMPEN_HOME eller --data-dir) skapas, privat för användaren.
if (PATHS.own) {
  try {
    fs.mkdirSync(PATHS.dir, { recursive: true, mode: 0o700 });
    if (!process.env.EGNA_FILE) fs.mkdirSync(path.dirname(PATHS.egna), { recursive: true, mode: 0o700 });
  } catch (e) { fatal(`Kunde inte skapa mappen ${PATHS.dir}: ${e.message}${APP ? `\n\nCould not create the folder ${PATHS.dir}.` : ''}`); }
}

// Nedräkning i sekunder innan knapparna öppnas, 1 till 10.
const COUNTDOWN = Math.min(10, Math.max(1, Number(process.env.COUNTDOWN) || 3));
const STATE_FILE = PATHS.state;
// Vilka frågor som använts i vilken omgång, och statistiken per fråga.
const HISTORY_FILE = PATHS.history;
// Bara en privat adress används, så servern lyssnar inte på t.ex. VPN.
const LAN = process.env.HOST_IP || pickLan(os.networkInterfaces());
if (!LAN) {
  fatal(SEA || APP ? 'Hittar inget wifi. Anslut datorn till samma wifi som mobilerna och starta igen.\nNo wifi found. Connect the computer to the same wifi as the phones and start again.'
    : 'Hittar inget wifi. Anslut datorn, eller ange adressen: HOST_IP=192.168.x.x node server.js');
}
const LOCAL_HOST = `localhost:${PORT}`;
const LAN_HOST = `${LAN}:${PORT}`;
const ALLOWED_HOSTS = new Set([LOCAL_HOST, LAN_HOST]);

const rnd = (n = 16) => crypto.randomBytes(n).toString('base64url');
// Spelets slump: slumpade och valda tavlor, lagade rutor, dubbelrutorna och vem som börjar. Bara för tester gör
// FRAGEKAMPEN_SEED=<heltal> den förutsägbar, så att ett fel går att köra om. Koder, sessioner och id är alltid
// kryptografiskt slumpade (rnd och crypto ovan och nedan), med eller utan frö.
const SEED = parseSeed(process.env.FRAGEKAMPEN_SEED);
if (SEED && SEED.error) fatal(`${SEED.error}\n${SEED.error_en}`);
const gameRand = SEED ? seeded(SEED.seed) : () => crypto.randomInt(2 ** 32) / 2 ** 32;
const gameRandInt = SEED ? (n) => Math.floor(gameRand() * n) : (n) => crypto.randomInt(n);
if (SEED) console.log(`Test mode: random seed ${SEED.seed} (the game's random picks are predictable; for tests only).`);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// Banken räknas med, så att en sparad slumpad omgång bara fortsätter med samma frågor. De egna frågorna och kategorierna
// räknas inte: de ändras medan spelet kör, och en sparad omgång som saknar en egen fråga lagas i game.js.
const boardHash = sha('v4' + JSON.stringify({ boards: QUESTIONS, bank: BASE, cats: BASE_CATS }));

// Sparat läge: spelet, sessioner (hashade) och koderna i QR-länkarna.
// Har frågorna ändrats behålls spelarna och värden, men spelet börjar om i lobbyn.
let same = true;
function load() {
  try {
    const d = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    const ok = d && typeof d.sids === 'object' && typeof d.playToken === 'string' && typeof d.hostToken === 'string';
    if (ok && d.boardHash === boardHash) { console.log('Fortsätter det sparade spelet.'); return d; }
    if (ok) {
      console.log('Frågorna har ändrats. Spelet börjar om i lobbyn, men spelarna är kvar.');
      same = false;
      return { ...d, boardHash };
    }
  } catch { /* inget sparat spel */ }
  return { boardHash, game: null, sids: {}, playToken: rnd(), hostToken: rnd() };
}
const D = load();
const clients = new Set();
const HISTORY = createHistory({ data: loadHistory(HISTORY_FILE), save: (H) => saveHistory(HISTORY_FILE, H) });
const game = createGame({
  boards: QUESTIONS, randInt: gameRandInt, newId: () => rnd(9), saved: D.game, same, countdownMs: COUNTDOWN * 1000,
  bank: BANK, rand: gameRand,
  history: HISTORY,
  isOnline: (id) => [...clients].some((c) => (id === 'host' ? isHost(c.sid) : c.pid === id)),
  onChange: commit,
});
function isHost(sid) { const h = game.state().host; return !!sid && !!h && h === sid; }
if (!same) save();
function save() {
  try {
    D.game = game.state();
    fs.writeFileSync(STATE_FILE + '.tmp', JSON.stringify(D), { mode: 0o600 });
    fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch (e) { console.error('Kunde inte spara spelet:', e.message); }
}
function who(c) {
  const pid = c.sid && Object.hasOwn(D.sids, c.sid) ? D.sids[c.sid] : null;
  return { tv: c.tv, host: !c.tv && isHost(c.sid), pid: c.tv ? null : pid };
}
function push(c) {
  const w = who(c);
  c.pid = w.pid;
  const v = game.view(w);
  if (v.role === 'tv') {
    // Spelet stängs av (knappen, eller Mac-appen av sig själv): TV:n visar varför.
    if (SHUTDOWN) v.shutdown = SHUTDOWN;
    v.playLink = `http://${LAN_HOST}/j/${D.playToken}`;
    if (!v.hasHost) v.hostLink = `http://${LAN_HOST}/v/${D.hostToken}`;
  }
  c.res.write(`data: ${JSON.stringify(v)}\n\n`);
}
function broadcast() { for (const c of clients) push(c); }
function commit() { broadcast(); save(); }

// HTTP
const STATIC = {
  '/': ['player.html', 'text/html'], '/tv': ['tv.html', 'text/html'],
  '/tv/kategorier': ['kategorier.html', 'text/html'], '/tv/egna': ['egna.html', 'text/html'],
  '/kategorier.js': ['kategorier.js', 'text/javascript'], '/egna.js': ['egna.js', 'text/javascript'],
  '/player.js': ['player.js', 'text/javascript'], '/music.js': ['music.js', 'text/javascript'], '/tv.js': ['tv.js', 'text/javascript'],
  '/common.js': ['common.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'],
  '/nosleep.js': ['nosleep.js', 'text/javascript'], '/awake.js': ['awake.js', 'text/javascript'],
  '/qrcode.js': ['qrcode.js', 'text/javascript'], '/font.woff2': ['font.woff2', 'font/woff2'],
};
// Sidor som bara öppnas på datorn som kör spelet.
const TV_ONLY = new Set(['/tv', '/tv/kategorier', '/tv/egna']);
const FILES = Object.fromEntries(Object.entries(STATIC).map(([url, [f, type]]) =>
  [url, { type, body: SEA ? EMBEDDED.asset(`public/${f}`) : fs.readFileSync(path.join(__dirname, 'public', f)) }]));
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data:; media-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
};
function send(res, code, body = '', type = 'text/plain', extra = {}) {
  res.writeHead(code, { ...HEADERS, 'Content-Type': `${type}; charset=utf-8`, ...extra });
  res.end(body);
}
const json = (res, code, obj, extra) => send(res, code, JSON.stringify(obj), 'application/json', extra);
// Fel till mobilerna, på båda språken. Mobilen visar det språk den har valt.
const fail = (res, sv, en, code = 400) => json(res, code, { error: sv, error_en: en });

// Enkel gräns per adress och sekund. Rymlig nog för ivriga buzzare.
const hits = new Map();
function limited(ip, max, bucket) {
  const key = `${bucket}|${ip}`;
  const n = (hits.get(key) || 0) + 1;
  hits.set(key, n);
  return n > max;
}
setInterval(() => hits.clear(), 1000).unref();

function readJson(req, max = 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (d) => { size += d.length; if (size > max) { reject(new Error('stor')); req.destroy(); } else parts.push(d); });
    req.on('end', () => {
      try {
        const o = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('typ');
        resolve(o);
      } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}
function context(req) {
  const m = /(?:^|;\s*)sid=([\w-]{43})(?:;|$)/.exec(req.headers.cookie || '');
  // TV-vyn kan bara styras från datorn som kör spelet.
  const local = /^(::ffff:)?127\.0\.0\.1$/.test(req.socket.remoteAddress || '') && req.headers.host === LOCAL_HOST;
  return { sid: m ? sha(m[1]) : null, tv: local };
}
const sameToken = (a, b) => typeof a === 'string' && crypto.timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));
const newSession = () => {
  const sid = rnd(32);
  return { sid: sha(sid), cookie: { 'Set-Cookie': `sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=172800` } };
};
function claimHost(ctx, m, res) {
  const G = game.state();
  if (G.host || !sameToken(m.token, D.hostToken)) return fail(res, 'Koden gäller inte längre. Visa en ny på TV:n.', 'This code no longer works. Show a new one on the TV.');
  if (game.view(who({ sid: ctx.sid })).role === 'player') return fail(res, 'Den här mobilen är redan med som spelare.', 'This phone has already joined as a player.');
  const s = newSession();
  G.host = s.sid;
  D.hostToken = rnd(); // koden fungerar bara en gång
  commit();
  return json(res, 200, { ok: true }, s.cookie);
}
function joinPlayer(ctx, m, res) {
  if (!sameToken(m.token, D.playToken) || typeof m.name !== 'string') return fail(res, 'Koden gäller inte längre. Skanna QR-koden på TV:n igen.', 'This code no longer works. Scan the QR code on the TV again.');
  if (isHost(ctx.sid)) return fail(res, 'Den här mobilen är redan värd.', 'This phone is already the host.');
  const r = game.join(m.name, who({ sid: ctx.sid }).pid);
  if (r.error) return json(res, 400, r);
  let cookie = {};
  if (r.isNew) { const s = newSession(); D.sids[s.sid] = r.id; cookie = s.cookie; }
  commit();
  return json(res, 200, { ok: true }, cookie);
}

// Egna frågor och kategorier: sparas i filen, och banken i minnet byts så att väljaren och slumpade omgångar ser ändringen direkt.
function storeOwn(next, nextCats = OWN_CATS) {
  saveOwn(EGNA_FILE, next, nextCats);
  OWN = next;
  OWN_CATS = nextCats;
  BANK.cats = catMap(BASE_CATS, OWN_CATS);
  BANK.questions = [...BASE, ...OWN];
  BANK.files = [...BASE.map(() => 'bank/*.js'), ...OWN.map(() => 'bank/egna.json')];
  if (game.bankChanged()) commit();
}
// Id som omgångarna i questions.js pekar på. En egen fråga som används där får inte tas bort, för då startar inte servern.
const CURATED_IDS = new Set(QUESTIONS.flatMap(boardIds));
async function ownApi(url, req, res) {
  if (limited(req.socket.remoteAddress, 10, 'egna')) return fail(res, 'Vänta en sekund och försök igen.', 'Wait a second and try again.', 429);
  const m = await readJson(req, 16384);
  let r;
  const was = CURATED_IDS.has(m.id) && OWN.find((q) => q.id === m.id);
  if (url === '/api/egna' && was && (m.kind === undefined ? 'clue' : m.kind) !== was.kind) {
    return fail(res, 'Frågan används i questions.js, så typen kan inte ändras.', 'The question is used in questions.js, so its type cannot change.');
  }
  if (url === '/api/egna') r = upsertOwn(OWN, m, { cats: BANK.cats, base: BASE, newId: () => `egen-${crypto.randomBytes(5).toString('hex')}` });
  else if (url === '/api/egna/kategori') r = upsertCat(OWN_CATS, m, { base: BASE_CATS, newId: () => `egen-kat-${crypto.randomBytes(5).toString('hex')}` });
  else if (url === '/api/egna/kategori/delete') r = deleteCat(OWN_CATS, m.id, OWN);
  else if (CURATED_IDS.has(m.id)) return fail(res, 'Frågan används i questions.js och kan inte tas bort här.', 'The question is used in questions.js and cannot be deleted here.');
  else r = deleteOwn(OWN, m.id);
  if (r.error) return json(res, 400, r);
  try { storeOwn(r.own || OWN, r.cats || OWN_CATS); } catch (e) {
    console.error('Kunde inte spara de egna frågorna:', e.message);
    return fail(res, 'Kunde inte spara filen.', 'Could not save the file.', 500);
  }
  if (r.category) return json(res, 200, { ok: true, category: r.category });
  return json(res, 200, r.question ? { ok: true, question: r.question, same: r.same } : { ok: true });
}

// Sparade omgångar, bara från datorn som kör spelet. Spara den slumpade eller valda omgången, byt namn, ta bort, och välj en i lobbyn.
async function savedApi(url, req, res) {
  if (limited(req.socket.remoteAddress, 10, 'sparade')) return fail(res, 'Vänta en sekund och försök igen.', 'Wait a second and try again.', 429);
  const m = await readJson(req, 4096);
  const G = game.state();
  if (url === '/api/sparade/start') {
    const entry = typeof m.id === 'string' && SAVED.find((x) => x.id === m.id);
    if (!entry) return fail(res, 'Omgången finns inte längre. Öppna listan igen.', 'The round no longer exists. Open the list again.');
    const r = game.useSaved(entry);
    if (r.error) return json(res, 400, r);
    commit();
    return json(res, 200, { ok: true, repaired: r.repaired });
  }
  let r;
  if (url === '/api/sparade') {
    if (G.phase !== 'lobby') return fail(res, 'Spelet är inte i lobbyn. Avsluta omgången först.', 'The game is not in the lobby. Finish the round first.');
    if (!G.rnd) return fail(res, 'Det finns ingen slumpad eller vald omgång att spara.', 'There is no random or custom round to save.');
    r = addSaved(SAVED, { name: m.name, board: G.rnd }, { newId: () => `sparad-${crypto.randomBytes(5).toString('hex')}` });
  } else if (url === '/api/sparade/rename') r = renameSaved(SAVED, m.id, m.name);
  else r = deleteSaved(SAVED, m.id);
  if (r.error) return json(res, 400, r);
  try { saveSaved(SAVED_FILE, r.list); } catch (e) {
    console.error('Kunde inte spara omgångarna:', e.message);
    return fail(res, 'Kunde inte spara filen.', 'Could not save the file.', 500);
  }
  SAVED = r.list;
  // Den valda omgången i lobbyn får det sparade namnet, eller tappar kopplingen när den sparade tas bort.
  const changed = url === '/api/sparade' ? game.markSaved(r.entry.id, r.entry.name)
    : url === '/api/sparade/rename' ? game.markSaved(r.entry.id, r.entry.name, r.entry.id) : game.markSaved(null, null, m.id);
  if (changed) commit();
  return json(res, 200, r.entry ? { ok: true, saved: summary([r.entry])[0] } : { ok: true });
}

// Importera en exporterad omgång (saved.js): de egna frågorna läggs till, och omgången sparas. Bara från datorn som kör spelet.
async function importApi(req, res) {
  if (limited(req.socket.remoteAddress, 10, 'sparade')) return fail(res, 'Vänta en sekund och försök igen.', 'Wait a second and try again.', 429);
  const tooBig = () => fail(res, 'Filen är för stor för att vara en omgång.', 'The file is too big to be a round.', 413);
  if (Number(req.headers['content-length']) > MAX_IMPORT_BYTES) return tooBig();
  let m;
  try { m = await readJson(req, MAX_IMPORT_BYTES); } catch (e) {
    if (e.message === 'stor') return undefined; // anslutningen är redan stängd
    return fail(res, 'Filen är inte en omgång från Frågekampen.', 'The file is not a Frågekampen round.');
  }
  const r = importRound(m, {
    base: BASE, baseCats: BASE_CATS, own: OWN, ownCats: OWN_CATS, saved: SAVED, history: HISTORY.data(), rand: gameRand,
    newQid: () => `egen-${crypto.randomBytes(5).toString('hex')}`, newCatId: () => `egen-kat-${crypto.randomBytes(5).toString('hex')}`,
    newId: () => `sparad-${crypto.randomBytes(5).toString('hex')}`,
  });
  if (r.error) return json(res, 400, r);
  // Först de egna frågorna, sedan omgången som pekar på dem.
  try { if (r.own !== OWN || r.ownCats !== OWN_CATS) storeOwn(r.own, r.ownCats); } catch (e) {
    console.error('Kunde inte spara de egna frågorna:', e.message);
    return fail(res, 'Kunde inte spara filen.', 'Could not save the file.', 500);
  }
  try { saveSaved(SAVED_FILE, r.list); } catch (e) {
    console.error('Kunde inte spara omgångarna:', e.message);
    return fail(res, 'Kunde inte spara filen.', 'Could not save the file.', 500);
  }
  SAVED = r.list;
  return json(res, 200, { ok: true, saved: summary([r.entry])[0], added: r.added, reused: r.reused, newCats: r.newCats, swapped: r.swapped, dropped: r.dropped });
}

async function handle(req, res) {
  const ip = req.socket.remoteAddress;
  if (!ALLOWED_HOSTS.has(req.headers.host)) return send(res, 403, 'Fel adress');
  if (limited(ip, 60, 'all')) return send(res, 429, 'Lugn i stormen');
  const url = req.url.split('?')[0];
  const ctx = context(req);
  if (ACTIVE.has(url)) seenActivity(url, ctx.tv);

  if (req.method === 'GET') {
    if (TV_ONLY.has(url) && !ctx.tv) return send(res, 403, 'TV-vyn öppnas bara på datorn som kör spelet.\nThe TV view only opens on the computer running the game.');
    if (url === '/api/kategorier' || url === '/api/egna' || url === '/api/sparade' || url === '/api/sparade/export') return getApi(url, req, res, ctx);
    if (/^\/[jv]\/[\w-]{22}$/.test(url)) return send(res, 200, FILES['/'].body, 'text/html');
    if (Object.hasOwn(FILES, url)) return send(res, 200, FILES[url].body, FILES[url].type);
    if (url === '/events') return events(req, res, { ...ctx, tv: ctx.tv && /[?&]tv=1/.test(req.url) });
    return send(res, 404, 'Finns inte');
  }
  if (req.method !== 'POST') return send(res, 405, '');
  if (req.headers.origin !== `http://${req.headers.host}`) return send(res, 403, 'Fel ursprung');
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return send(res, 415, '');

  if (url === '/api/join') {
    if (limited(ip, 5, 'join')) return fail(res, 'Vänta en sekund och försök igen.', 'Wait a second and try again.', 429);
    const m = await readJson(req);
    return m.host === true ? claimHost(ctx, m, res) : joinPlayer(ctx, m, res);
  }
  // Klockan: mobilerna och TV:n mäter sin skillnad mot serverns klocka med flera korta fram-och-tillbaka.
  // POST, så att samma kontroll av Host, Origin och takt gäller som för allt annat. Tiden läses så sent som möjligt.
  if (url === '/api/time') {
    if (limited(ip, 20, 'time')) return json(res, 429, { ok: false });
    await readJson(req);
    return json(res, 200, { now: Date.now() });
  }
  if (url === '/api/action') {
    if (limited(ip, 25, 'act')) return json(res, 429, { ok: false });
    const m = await readJson(req);
    const w = who(ctx), ok = game.act(w, m);
    if (ok) commit();
    // Kategoriväljaren behöver veta varför omgången inte gick att skapa.
    const N = game.state().notice;
    return json(res, 200, ok && m.type === 'build' && w.tv && N ? { ok, notice: N } : { ok });
  }
  // Redigeraren, bara från datorn som kör spelet.
  if (url === '/api/egna' || url === '/api/egna/delete' || url === '/api/egna/kategori' || url === '/api/egna/kategori/delete') {
    if (!ctx.tv) return send(res, 403, 'Bara på datorn som kör spelet');
    return ownApi(url, req, res);
  }
  if (url === '/api/sparade' || url === '/api/sparade/rename' || url === '/api/sparade/delete' || url === '/api/sparade/start') {
    if (!ctx.tv) return send(res, 403, 'Bara på datorn som kör spelet');
    return savedApi(url, req, res);
  }
  if (url === '/api/sparade/import') {
    if (!ctx.tv) return send(res, 403, 'Bara på datorn som kör spelet');
    return importApi(req, res);
  }
  // Stäng av spelet från TV:n. Bara från datorn som kör spelet.
  if (url === '/api/quit') {
    if (!ctx.tv) return send(res, 403, 'Bara på datorn som kör spelet');
    if (limited(ip, 5, 'quit')) return fail(res, 'Vänta en sekund och försök igen.', 'Wait a second and try again.', 429);
    await readJson(req);
    return quit(res);
  }
  return send(res, 404, '');
}
// GET /api/kategorier: kategorierna och hur många frågor som finns att ta per nivå och filter (inga frågetexter).
// GET /api/egna: de egna frågorna och kategorierna och banken, med svar, till redigeraren.
// GET /api/sparade och /api/sparade/export?id=: listan med sparade omgångar, och en av dem som fil. Alla bara från datorn som kör spelet.
function getApi(url, req, res, ctx) {
  if (!ctx.tv) return send(res, 403, 'Bara på datorn som kör spelet');
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return send(res, 403, 'Fel ursprung');
  const G = game.state();
  if (url === '/api/kategorier') {
    return json(res, 200, { seq: G.seq, phase: G.phase, cats: catCounts({ bank: BANK, history: HISTORY.data() }), own: OWN.length });
  }
  if (url === '/api/sparade') return json(res, 200, { saved: summary(SAVED), max: MAX_SAVED, maxName: MAX_SAVED_NAME, maxImport: MAX_IMPORT_BYTES, phase: G.phase });
  // En sparad omgång som fil att ladda ned, med de egna frågor den använder. Inga andra egna frågor, ingen historik.
  if (url === '/api/sparade/export') {
    const id = new URLSearchParams(req.url.split('?')[1] || '').get('id');
    const entry = typeof id === 'string' && SAVED.find((x) => x.id === id);
    if (!entry) return fail(res, 'Omgången finns inte längre. Öppna listan igen.', 'The round no longer exists. Open the list again.', 404);
    return send(res, 200, `${JSON.stringify(exportRound(entry, { own: OWN, ownCats: OWN_CATS }), null, 1)}\n`, 'application/json', { 'Content-Disposition': exportDisposition(entry.name) });
  }
  if (url === '/api/egna') {
    return json(res, 200, { cats: BANK.cats, ownCats: OWN_CATS, maxCats: MAX_OWN_CATS, own: OWN, bank: BASE, max: MAX_OWN, curated: OWN.filter((q) => CURATED_IDS.has(q.id)).map((q) => q.id) });
  }
  return send(res, 404, 'Finns inte');
}
function events(req, res, ctx) {
  const same = [...clients].filter((c) => (ctx.tv ? c.tv : c.sid && c.sid === ctx.sid));
  if (same.length >= 3) same[0].res.end();
  if (clients.size >= 40) return send(res, 503, 'Fullt');
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
  req.socket.setNoDelay(true);
  const c = { res, tv: ctx.tv, sid: ctx.tv ? null : ctx.sid, pid: null };
  c.pid = who(c).pid;
  clients.add(c);
  if (c.tv) { tvGoneAt = null; tvEver = true; }
  res.on('close', () => {
    clients.delete(c);
    if (c.tv && ![...clients].some((x) => x.tv)) tvGoneAt = Date.now();
    broadcast();
  });
  broadcast();
}
setInterval(() => { for (const c of clients) c.res.write('event: ping\ndata: 1\n\n'); }, 8000).unref();

// Stäng av: spelet sparas (det sparas redan efter varje ändring, och alla filer skrivs direkt), TV-sidorna får veta varför,
// och efter en kort stund stängs anslutningarna och processen slutar. caffeinate stoppas (och slutar annars av sig själv, -w).
// reason: 'quit' (knappen på TV:n), 'no-tv' eller 'no-activity' (Mac-appen, se idleAction i platform.js).
const SERVERS = [];
let SHUTDOWN = null;
const LIMITS = idleLimits(process.env);
const span = (ms) => (ms >= 3600000 && ms % 3600000 === 0 ? `${ms / 3600000} timmar` : ms >= 60000 ? `${Math.round(ms / 60000)} minuter` : `${Math.round(ms / 1000)} sekunder`);
const WHY = {
  quit: 'Spelet stängdes av från TV:n.',
  'no-tv': `Spelet stängdes av eftersom ingen TV-sida har varit öppen på ${span(LIMITS.tvMs)}.`,
  'no-activity': `Spelet stängdes av eftersom ingen har spelat på ${span(LIMITS.activityMs)}.`,
};
function shutdown(reason) {
  if (SHUTDOWN) return;
  SHUTDOWN = reason;
  save();
  console.log(APP ? `${new Date().toISOString()} ${WHY[reason]}` : `\n${WHY[reason]} / The game was shut down from the TV.`);
  broadcast();
  setAwake(false);
  setTimeout(() => {
    for (const c of clients) c.res.end();
    for (const s of SERVERS) s.close();
    process.exit(0);
  }, 250);
}
function quit(res) {
  shutdown('quit');
  return json(res, 200, { ok: true });
}

// Mac-appen: av sig själv när den glömts, och caffeinate bara medan en TV-sida är öppen. Se idleAction i platform.js.
// Spelhändelser: allt som spelare, värd och TV gör, och väljaren, redigeraren och de sparade omgångarna.
// /api/time och /events räknas inte (mobilerna synkar klockan hela tiden).
const ACTIVE = new Set(['/api/join', '/api/action', '/api/kategorier', '/api/egna', '/api/egna/delete', '/api/egna/kategori', '/api/egna/kategori/delete',
  '/api/sparade', '/api/sparade/rename', '/api/sparade/delete', '/api/sparade/start', '/api/sparade/export', '/api/sparade/import']);
// Väljaren och redigeraren är egna sidor utan TV-ström, så de räknas också som en öppen TV-sida när de används.
const DESK = new Set([...ACTIVE].filter((u) => u !== '/api/join' && u !== '/api/action'));
let tvGoneAt = Date.now(), lastActivity = Date.now(), awakeProc = null, tvEver = false;
function seenActivity(url, tv) {
  lastActivity = Date.now();
  if (tv && DESK.has(url) && tvGoneAt !== null) tvGoneAt = Date.now();
}
// Skärmen ska inte somna mitt i spelet: caffeinate så länge servern kör (-w), eller i Mac-appen bara medan en TV-sida är öppen.
function setAwake(on) {
  if (process.platform !== 'darwin' || !(SEA || APP)) return;
  if (on && !awakeProc) {
    awakeProc = spawn('/usr/bin/caffeinate', ['-dimsu', '-w', String(process.pid)], { stdio: 'ignore' });
    awakeProc.on('error', () => {}).on('exit', () => { awakeProc = null; });
    awakeProc.unref();
  } else if (!on && awakeProc) { awakeProc.kill(); awakeProc = null; }
}
function idleTick() {
  const r = idleAction({ now: Date.now(), tvCount: [...clients].filter((c) => c.tv).length, tvGoneAt, lastActivity, tvEver, ...LIMITS });
  if (r.quit) return shutdown(r.quit);
  return setAwake(r.awake);
}

let portFailed = false;
function listen(addr) {
  const srv = http.createServer((req, res) => {
    handle(req, res).catch(() => { if (!res.headersSent && !res.destroyed) fail(res, 'Något blev fel.', 'Something went wrong.'); });
  });
  srv.maxConnections = 100;
  srv.headersTimeout = 10000;
  srv.requestTimeout = 15000;
  SERVERS.push(srv);
  srv.on('error', (e) => {
    if (e.code !== 'EADDRINUSE') fatal(e.message);
    if (portFailed) return;
    portFailed = true;
    // Mac-appen: är det Frågekampen som redan kör öppnas bara TV-vyn. Annars en ruta om att porten är upptagen.
    if (APP) {
      const busy = () => fatal(`Port ${PORT} används redan av ett annat program, så Frågekampen kan inte starta. Stäng det programmet, eller starta om datorn, och öppna Frågekampen igen.\n\n`
        + `Port ${PORT} is already used by another program, so Frågekampen can't start. Quit that program, or restart the computer, and open Frågekampen again.`);
      if (addr !== '127.0.0.1') return busy();
      probeSettled(PORT).then((r) => {
        if (r !== 'ours') return busy();
        console.log(`Frågekampen är redan igång. Öppnar http://${LOCAL_HOST}/tv.`);
        openTv(`http://${LOCAL_HOST}/tv`);
        return process.exit(0);
      });
      return;
    }
    fatal(SEA ? `Port ${PORT} används redan. Frågekampen är kanske redan igång i ett annat fönster: använd det, eller stäng det och starta igen.\n`
      + `Port ${PORT} is already in use. Frågekampen may already be running in another window.`
      : `Port ${PORT} används redan. Prova: PORT=3001 node server.js`);
  });
  return new Promise((ok) => { srv.listen(PORT, addr, ok); });
}
Promise.all([listen('127.0.0.1'), listen(LAN)]).then(() => {
  const url = `http://${LOCAL_HOST}/tv`;
  if (APP) {
    console.log([
      `${new Date().toISOString()} Frågekampen är igång (Mac-appen).`,
      `TV-vyn:   ${url}`,
      `Mobiler:  ${LAN_HOST}`,
      `Sparas i: ${PATHS.dir}`,
      'Stäng av: knappen Stäng av spelet på TV:n',
    ].join('\n'));
  } else if (!SEA) console.log(`\nFrågekampen är igång!\nTV-vyn:   ${url}\nMobiler:  ${LAN_HOST} (skanna QR-koden)\n${PATHS.own ? `Sparas i: ${PATHS.dir}\n` : ''}Avsluta:  Ctrl+C\n`);
  else {
    console.log([
      '', '  Frågekampen är igång!', '',
      `  TV-vyn:   ${url}   (öppnas i webbläsaren)`,
      `  Mobiler:  ${LAN_HOST}   (skanna QR-koden på TV:n, samma wifi som datorn)`, '',
      '  Låt det här fönstret vara öppet medan ni spelar.',
      '  Stäng fönstret, eller tryck på Stäng av spelet på TV:n, när ni vill sluta spela.', '',
      `  Spelet sparas i ${PATHS.dir}`, '',
      '  ---', '',
      '  Frågekampen is running!', '',
      `  TV view:  ${url}   (opens in the browser)`,
      `  Phones:   scan the QR code on the TV (same wifi as this computer)`, '',
      '  Keep this window open while you play.',
      '  Close this window, or press Quit the game on the TV, to quit.', '',
    ].join('\n'));
    // Ligger appen kvar i Hämtade filer, Skrivbord eller Dokument frågar macOS om Terminal får komma åt mappen.
    // Bara ett råd: starten stoppas inte och inget flyttas. Se protectedLocation i platform.js.
    const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
    const tip = protectedLocationTip(protectedLocation(real(process.execPath), real(os.homedir()), process.platform));
    if (tip) console.log(`${tip}\n`);
  }
  // Webbläsaren öppnas på Mac, och på Windows i den packade appen.
  const open = !process.env.NO_OPEN && (SEA || APP || process.platform === 'darwin') && openCommand(process.platform, url);
  if (open) spawn(open[0], open[1], { stdio: 'ignore', ...open[2] }).on('error', () => console.log(`Öppna ${url} i webbläsaren.`)).unref();
  // Mac-appen kollar varje sekund (eller oftare med korta testtider). Annars är skärmen vaken så länge servern kör.
  if (APP) setInterval(idleTick, Math.max(50, Math.min(1000, Math.floor(LIMITS.tvMs / 4)))).unref();
  else setAwake(true);
});
