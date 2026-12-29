'use strict';
// Frågekampen: a quiz on the TV with phones as buzzers.
// Web server and access. The rules are in game.js. No npm dependencies. Start with: node server.js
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

// The packaged app (tools/build.js) is a single file with Node and the game inside. Then the pages and questions are built in,
// and the game is saved in ~/Frågekampen. With node server.js everything is as before, in the project folder.
const SEA = (() => { try { return require('node:sea').isSea(); } catch { return false; } })();
const EMBEDDED = SEA ? require('fragekampen:embedded') : null;
// The Mac app (Fragekampen.app): no text window. Output goes to the log and errors are shown in a dialog. See macapp.js.
// APP_CHILD = the server the launcher has started (the first process only starts it and exits).
const APP = appMode({ sea: SEA, execPath: process.execPath, env: process.env });
const APP_CHILD = APP && !!process.env.FRAGEKAMPEN_APP_CHILD;
// English for the file errors, which exist only in Swedish. The Mac app shows them in a dialog.
const FILE_EN = 'A file could not be read. Fix or move the file named above, then start Frågekampen again.';
let LOG_FILE = null;
// Stops the server with an error. The packaged app is started with a double-click, and the window must not close
// before the error has been read (on Windows it closes as soon as the program ends). The Mac app shows the error in a dialog.
function fatal(msg) {
  console.error(msg);
  if (APP) {
    showDialog({ text: LOG_FILE ? `${msg}\n\nMer information / More information: ${LOG_FILE}` : msg, icon: 'stop', buttons: ['OK'] });
    process.exit(1);
  }
  if (SEA && process.stdin.isTTY) {
    console.error('\nTryck Enter för att stänga. / Press Enter to close.');
    try { fs.readSync(0, Buffer.alloc(64)); } catch { /* nothing to wait for */ }
  }
  process.exit(1);
}
// The flags: --check (check the questions and exit) and --data-dir <folder>. See platform.js.
const ARGS = parseArgs(process.argv.slice(2));
if (ARGS.error) fatal(`${ARGS.error}\n${USAGE}`);
if (ARGS.help) { console.log(USAGE); process.exit(0); }
// The data folder: the project folder with node server.js, ~/Frågekampen in the packaged app, or FRAGEKAMPEN_HOME / --data-dir.
const PATHS = dataPaths({ sea: SEA, home: os.homedir(), projectDir: __dirname, env: process.env, dataDir: ARGS.dataDir });
const HOW = SEA ? 'Se instruktionerna, eller README.md på GitHub.' : 'Se README.md och HANDOFF.md för hur den ska se ut.';
const PORT = Number(process.env.PORT) || 3000;
LOG_FILE = APP ? PATHS.log : null;
// Mac app, first process: the launcher (macapp.js) shows the dialog if the app is still in the disk image, opens the TV view
// if the game is already running, and otherwise starts the server as a separate process. The rest of the file then doesn't run here.
if (APP && !APP_CHILD && !ARGS.check) {
  const childArgs = SEA ? process.argv.slice(2) : [...process.execArgv, ...process.argv.slice(1)];
  launch({ paths: PATHS, port: PORT, childArgs, home: os.homedir() });
  return; // a CommonJS file may end here, also in the packaged app (tools/sea-runtime.js)
}

// The own questions and categories from the editor. JSON that the server writes, and that is never run.
const EGNA_FILE = PATHS.egna;
// The rounds: a questions.js in ~/Frågekampen takes precedence over the built-in ones in the packaged app. It is run as code.
const Q_SOURCE = questionsSource({ override: PATHS.override, builtIn: path.join(__dirname, 'questions.js'), exists: (f) => fs.existsSync(f) });
const Q_NAME = Q_SOURCE.custom ? Q_SOURCE.file : 'questions.js';
if (Q_SOURCE.custom) {
  console.log(`Använder dina egna omgångar från ${Q_SOURCE.file} i stället för de inbyggda.\n`
    + 'Filen körs som kod, så använd bara en fil som du har skrivit själv eller litar på. Ta bort eller byt namn på den för att få tillbaka de inbyggda omgångarna.\n'
    + `Using your own rounds from ${Q_SOURCE.file} instead of the built-in ones.`);
}
// The question bank (bank/*.js and own questions) and the rounds (questions.js). Ids in the rounds are looked up in the bank.
// New files in bank/ are read when the server starts.
const loaded = loadAll(__dirname, { egnaFile: EGNA_FILE, questionsFile: Q_SOURCE.custom ? Q_SOURCE.file : undefined, readdir: EMBEDDED ? EMBEDDED.readdir : undefined });
if (loaded.error) fatal(`${loaded.error}\nRätta filen och starta igen. ${HOW}${APP ? `\n\n${FILE_EN}` : ''}`);
const { bank: BANK, boards: QUESTIONS, base: BASE, baseCats: BASE_CATS } = loaded;
let OWN = loaded.own, OWN_CATS = loaded.ownCats;
const problem = checkBoards(QUESTIONS);
if (problem) fatal(`Fel i ${Q_NAME}: ${problem}\nRätta filen och starta igen. ${SEA ? HOW : 'Se README.md för hur den ska se ut.'}${APP ? `\n\n${FILE_EN}` : ''}`);
// Saved rounds: JSON that the server writes, and that is never run. A broken file stops the server, like egna.json,
// so that it isn't overwritten by mistake.
const SAVED_FILE = PATHS.saved;
const savedLoaded = loadSaved(SAVED_FILE);
if (savedLoaded.error) fatal(`${savedLoaded.error}\nRätta eller flytta filen och starta igen.${APP ? `\n\n${FILE_EN}` : ''}`);
let SAVED = savedLoaded.list;
// --check: the bank, the own questions and the rounds could be read. Nothing is written, and no server is started.
if (ARGS.check) {
  console.log(`OK: ${BASE.length} frågor i banken, ${OWN.length} egna, ${QUESTIONS.length} omgångar (${Q_NAME}), ${SAVED.length} sparade.`);
  process.exit(0);
}
// A separate data folder (packaged app, FRAGEKAMPEN_HOME or --data-dir) is created, private to the user.
if (PATHS.own) {
  try {
    fs.mkdirSync(PATHS.dir, { recursive: true, mode: 0o700 });
    if (!process.env.EGNA_FILE) fs.mkdirSync(path.dirname(PATHS.egna), { recursive: true, mode: 0o700 });
  } catch (e) { fatal(`Kunde inte skapa mappen ${PATHS.dir}: ${e.message}${APP ? `\n\nCould not create the folder ${PATHS.dir}.` : ''}`); }
}

// Countdown in seconds before the buttons open, 1 to 10.
const COUNTDOWN = Math.min(10, Math.max(1, Number(process.env.COUNTDOWN) || 3));
const STATE_FILE = PATHS.state;
// Which questions were used in which round, and the statistics per question.
const HISTORY_FILE = PATHS.history;
// Only a private address is used, so the server doesn't listen on e.g. a VPN.
const LAN = process.env.HOST_IP || pickLan(os.networkInterfaces());
if (!LAN) {
  fatal(SEA || APP ? 'Hittar inget wifi. Anslut datorn till samma wifi som mobilerna och starta igen.\nNo wifi found. Connect the computer to the same wifi as the phones and start again.'
    : 'Hittar inget wifi. Anslut datorn, eller ange adressen: HOST_IP=192.168.x.x node server.js');
}
const LOCAL_HOST = `localhost:${PORT}`;
const LAN_HOST = `${LAN}:${PORT}`;
const ALLOWED_HOSTS = new Set([LOCAL_HOST, LAN_HOST]);

const rnd = (n = 16) => crypto.randomBytes(n).toString('base64url');
// The game's randomness: random and picked boards, repaired cells, the double cells and who starts. Only for tests does
// FRAGEKAMPEN_SEED=<integer> make it predictable, so a failure can be rerun. Codes, sessions and ids are always
// cryptographically random (rnd and crypto above and below), with or without a seed.
const SEED = parseSeed(process.env.FRAGEKAMPEN_SEED);
if (SEED && SEED.error) fatal(`${SEED.error}\n${SEED.error_en}`);
const gameRand = SEED ? seeded(SEED.seed) : () => crypto.randomInt(2 ** 32) / 2 ** 32;
const gameRandInt = SEED ? (n) => Math.floor(gameRand() * n) : (n) => crypto.randomInt(n);
if (SEED) console.log(`Test mode: random seed ${SEED.seed} (the game's random picks are predictable; for tests only).`);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// The bank is included, so a saved random round only continues with the same questions. The own questions and categories
// are not: they change while the game runs, and a saved round missing an own question is repaired in game.js.
const boardHash = sha('v4' + JSON.stringify({ boards: QUESTIONS, bank: BASE, cats: BASE_CATS }));

// Saved state: the game, sessions (hashed) and the codes in the QR links.
// If the questions have changed, the players and the host are kept, but the game restarts in the lobby.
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
  } catch { /* no saved game */ }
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
    // The game is shut down (the button, or the Mac app on its own): the TV shows why.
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
// Pages that only open on the computer running the game.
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
// Errors for the phones, in both languages. The phone shows the language it has chosen.
const fail = (res, sv, en, code = 400) => json(res, code, { error: sv, error_en: en });

// Simple limit per address and second. Generous enough for eager buzzers.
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
  // The TV view can only be controlled from the computer running the game.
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
  D.hostToken = rnd(); // the code works only once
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

// Own questions and categories: saved to the file, and the bank in memory is swapped so the picker and random rounds see the change at once.
function storeOwn(next, nextCats = OWN_CATS) {
  saveOwn(EGNA_FILE, next, nextCats);
  OWN = next;
  OWN_CATS = nextCats;
  BANK.cats = catMap(BASE_CATS, OWN_CATS);
  BANK.questions = [...BASE, ...OWN];
  BANK.files = [...BASE.map(() => 'bank/*.js'), ...OWN.map(() => 'bank/egna.json')];
  if (game.bankChanged()) commit();
}
// Ids that the rounds in questions.js point to. An own question used there must not be deleted, or the server won't start.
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

// Saved rounds, only from the computer running the game. Save the random or picked round, rename, delete, and pick one in the lobby.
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
  // The picked round in the lobby gets the saved name, or loses the link when the saved one is deleted.
  const changed = url === '/api/sparade' ? game.markSaved(r.entry.id, r.entry.name)
    : url === '/api/sparade/rename' ? game.markSaved(r.entry.id, r.entry.name, r.entry.id) : game.markSaved(null, null, m.id);
  if (changed) commit();
  return json(res, 200, r.entry ? { ok: true, saved: summary([r.entry])[0] } : { ok: true });
}

// Import an exported round (saved.js): the own questions are added, and the round is saved. Only from the computer running the game.
async function importApi(req, res) {
  if (limited(req.socket.remoteAddress, 10, 'sparade')) return fail(res, 'Vänta en sekund och försök igen.', 'Wait a second and try again.', 429);
  const tooBig = () => fail(res, 'Filen är för stor för att vara en omgång.', 'The file is too big to be a round.', 413);
  if (Number(req.headers['content-length']) > MAX_IMPORT_BYTES) return tooBig();
  let m;
  try { m = await readJson(req, MAX_IMPORT_BYTES); } catch (e) {
    if (e.message === 'stor') return undefined; // the connection is already closed
    return fail(res, 'Filen är inte en omgång från Frågekampen.', 'The file is not a Frågekampen round.');
  }
  const r = importRound(m, {
    base: BASE, baseCats: BASE_CATS, own: OWN, ownCats: OWN_CATS, saved: SAVED, history: HISTORY.data(), rand: gameRand,
    newQid: () => `egen-${crypto.randomBytes(5).toString('hex')}`, newCatId: () => `egen-kat-${crypto.randomBytes(5).toString('hex')}`,
    newId: () => `sparad-${crypto.randomBytes(5).toString('hex')}`,
  });
  if (r.error) return json(res, 400, r);
  // First the own questions, then the round that points to them.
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
  // The clock: the phones and the TV measure their offset from the server's clock with several short round trips.
  // POST, so the same checks of Host, Origin and rate apply as for everything else. The time is read as late as possible.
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
    // The category picker needs to know why the round could not be created.
    const N = game.state().notice;
    return json(res, 200, ok && m.type === 'build' && w.tv && N ? { ok, notice: N } : { ok });
  }
  // The editor, only from the computer running the game.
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
  // Shut down the game from the TV. Only from the computer running the game.
  if (url === '/api/quit') {
    if (!ctx.tv) return send(res, 403, 'Bara på datorn som kör spelet');
    if (limited(ip, 5, 'quit')) return fail(res, 'Vänta en sekund och försök igen.', 'Wait a second and try again.', 429);
    await readJson(req);
    return quit(res);
  }
  return send(res, 404, '');
}
// GET /api/kategorier: the categories and how many questions are available per level and filter (no question texts).
// GET /api/egna: the own questions and categories and the bank, with answers, for the editor.
// GET /api/sparade and /api/sparade/export?id=: the list of saved rounds, and one of them as a file. All only from the computer running the game.
function getApi(url, req, res, ctx) {
  if (!ctx.tv) return send(res, 403, 'Bara på datorn som kör spelet');
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return send(res, 403, 'Fel ursprung');
  const G = game.state();
  if (url === '/api/kategorier') {
    return json(res, 200, { seq: G.seq, phase: G.phase, cats: catCounts({ bank: BANK, history: HISTORY.data() }), own: OWN.length });
  }
  if (url === '/api/sparade') return json(res, 200, { saved: summary(SAVED), max: MAX_SAVED, maxName: MAX_SAVED_NAME, maxImport: MAX_IMPORT_BYTES, phase: G.phase });
  // A saved round as a file to download, with the own questions it uses. No other own questions, no history.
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

// Shut down: the game is saved (it is already saved after every change, and all files are written at once), the TV pages are told why,
// and after a short while the connections are closed and the process ends. caffeinate is stopped (and otherwise ends on its own, -w).
// reason: 'quit' (the button on the TV), 'no-tv' or 'no-activity' (the Mac app, see idleAction in platform.js).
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

// Mac app: on its own when it has been forgotten, and caffeinate only while a TV page is open. See idleAction in platform.js.
// Game events: everything players, host and TV do, and the picker, the editor and the saved rounds.
// /api/time and /events don't count (the phones sync the clock all the time).
const ACTIVE = new Set(['/api/join', '/api/action', '/api/kategorier', '/api/egna', '/api/egna/delete', '/api/egna/kategori', '/api/egna/kategori/delete',
  '/api/sparade', '/api/sparade/rename', '/api/sparade/delete', '/api/sparade/start', '/api/sparade/export', '/api/sparade/import']);
// The picker and the editor are separate pages without a TV stream, so they also count as an open TV page when used.
const DESK = new Set([...ACTIVE].filter((u) => u !== '/api/join' && u !== '/api/action'));
let tvGoneAt = Date.now(), lastActivity = Date.now(), awakeProc = null, tvEver = false;
function seenActivity(url, tv) {
  lastActivity = Date.now();
  if (tv && DESK.has(url) && tvGoneAt !== null) tvGoneAt = Date.now();
}
// The screen must not fall asleep mid-game: caffeinate as long as the server runs (-w), or in the Mac app only while a TV page is open.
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
    // Mac app: if it's Frågekampen already running, only the TV view is opened. Otherwise a dialog saying the port is busy.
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
    // If the app is still in Downloads, Desktop or Documents, macOS asks whether Terminal may access the folder.
    // Only advice: the start isn't stopped and nothing is moved. See protectedLocation in platform.js.
    const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
    const tip = protectedLocationTip(protectedLocation(real(process.execPath), real(os.homedir()), process.platform));
    if (tip) console.log(`${tip}\n`);
  }
  // The browser is opened on the Mac, and on Windows in the packaged app.
  const open = !process.env.NO_OPEN && (SEA || APP || process.platform === 'darwin') && openCommand(process.platform, url);
  if (open) spawn(open[0], open[1], { stdio: 'ignore', ...open[2] }).on('error', () => console.log(`Öppna ${url} i webbläsaren.`)).unref();
  // The Mac app checks every second (or more often with short test times). Otherwise the screen stays awake as long as the server runs.
  if (APP) setInterval(idleTick, Math.max(50, Math.min(1000, Math.floor(LIMITS.tvMs / 4)))).unref();
  else setAwake(true);
});
