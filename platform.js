'use strict';
// Where the files are, which network is used and how the browser is opened. Pure functions with no files,
// so the tests can try both macOS and Windows. server.js gives them the real system.
const path = require('node:path');

// The folder in the home directory where the packaged app saves the game, the history, the own questions and a custom questions.js.
const DATA_DIR_NAME = 'Frågekampen';

// The paths for the files. sea = running as a packaged app (a single file). Then everything is in ~/Frågekampen,
// otherwise in the project folder as before. dataDir (the --data-dir flag) or env.FRAGEKAMPEN_HOME picks another data folder,
// in both modes, with the same contents as ~/Frågekampen. This is needed when the code is in a folder that can't be written to,
// as when it is installed with Homebrew. A leading ~ is replaced with the home directory.
// The environment variables STATE_FILE, HISTORY_FILE, EGNA_FILE, SAVED_FILE and LOG_FILE always take precedence.
// own = the data folder is a separate folder (not the project folder), so server.js creates it.
// override = where a custom questions.js may be (only in a separate data folder, otherwise null).
function dataPaths({ sea, home, projectDir, env = {}, platform = process.platform, dataDir }) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const chosen = dataDir || env.FRAGEKAMPEN_HOME;
  const own = sea || !!chosen;
  const dir = chosen ? P.resolve(expandHome(chosen, home, P)) : sea ? P.join(home, DATA_DIR_NAME) : projectDir;
  return {
    dir,
    own,
    state: env.STATE_FILE || P.join(dir, 'state.json'),
    history: env.HISTORY_FILE || P.join(dir, 'history.json'),
    egna: env.EGNA_FILE || P.join(dir, 'bank', 'egna.json'),
    // Saved rounds (saved.js).
    saved: env.SAVED_FILE || P.join(dir, 'saved-boards.json'),
    // The log from the Mac app (Fragekampen.app), which has no text window.
    log: env.LOG_FILE || P.join(dir, 'fragekampen.log'),
    override: own ? P.join(dir, 'questions.js') : null,
  };
}
// ~ and ~/x become the home directory (on Windows also ~\x). Anything else is left as it is.
function expandHome(p, home, P = path) {
  if (p === '~') return home;
  if (p.startsWith('~/') || (P === path.win32 && p.startsWith('~\\'))) return P.join(home, p.slice(2));
  return p;
}

// The flags for node server.js (and the packaged app). argv = process.argv.slice(2).
//   --check              read and check the bank and the rounds, and exit (0 = all fine)
//   --data-dir <folder>  save in that folder, like FRAGEKAMPEN_HOME
// Returns { check, dataDir, help } or { error }.
function parseArgs(argv = []) {
  const out = { check: false, dataDir: undefined, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') out.check = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--data-dir' || a.startsWith('--data-dir=')) {
      const v = a === '--data-dir' ? argv[++i] : a.slice('--data-dir='.length);
      if (!v || v.startsWith('--')) return { error: '--data-dir behöver en mapp, t.ex. --data-dir ~/Frågekampen' };
      out.dataDir = v;
    } else return { error: `Okänd flagga: ${a}. Prova --help.` };
  }
  return out;
}
const USAGE = [
  'node server.js [--data-dir <mapp>] [--check]',
  '  --data-dir <mapp>  spara spelet, historiken och de egna frågorna i mappen (som FRAGEKAMPEN_HOME)',
  '  --check            kontrollera frågebanken och omgångarna, och avsluta',
  'Se README.md för miljövariablerna (PORT, HOST_IP, COUNTDOWN, NO_OPEN m.fl.).',
].join('\n');

// Which questions.js to read. A file in the data folder takes precedence over the built-in one. exists(file) says whether the file exists.
// Returns { file, custom }: custom = true when the user's own file is used.
function questionsSource({ override, builtIn, exists }) {
  if (override && exists(override)) return { file: override, custom: true };
  return { file: builtIn, custom: false };
}

// Network adapters that are never the home wifi: VPN, virtual machines, Docker, Bluetooth.
// macOS: utun, bridge, vmnet. Windows: "vEthernet (WSL)", "VirtualBox Host-Only Network", "VMware Network Adapter".
const SKIP_IF = /^(utun|bridge|vmnet|docker|veth|br-|tailscale|vbox|vethernet|zerotier|hamachi|npcap|loopback)|virtualbox|vmware|hyper-v|bluetooth|vpn|wireguard|openvpn|tap-windows/i;
// Adapters that are usually wifi or cable, in order of preference: en0 and en1 on Mac, Wi-Fi and Ethernet on Windows
// (also older Swedish names like "Trådlös nätverksanslutning").
const PREFER = [/^en\d/, /^(wi-?fi|wlan|wireless|trådlös)/i, /^(ethernet|anslutning till lokalt nätverk|local area connection)/i];
const isPrivate = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
const rank = (name) => { const i = PREFER.findIndex((r) => r.test(name)); return i < 0 ? PREFER.length : i; };

// The private IPv4 address the phones should reach the server on. interfaces = os.networkInterfaces().
// Only one address is used, so the server doesn't listen on e.g. a VPN.
function pickLan(interfaces) {
  const found = [];
  for (const [name, list] of Object.entries(interfaces || {})) {
    if (SKIP_IF.test(name)) continue;
    for (const i of list || []) {
      // family is 'IPv4' in Node 18 and later, but was 4 in some versions.
      if ((i.family === 'IPv4' || i.family === 4) && !i.internal && isPrivate(i.address)) found.push([name, i.address]);
    }
  }
  found.sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]));
  return found[0] ? found[0][1] : undefined;
}

// The command that opens url in the default browser. Returns [command, arguments, options for spawn] or null.
// Windows: start is built into cmd. The empty "" is the window title, otherwise the url is taken as the title.
function openCommand(platform, url) {
  if (platform === 'darwin') return ['open', [url], {}];
  if (platform === 'win32') return ['cmd.exe', ['/d', '/s', '/c', `start "" "${url}"`], { windowsVerbatimArguments: true }];
  return null;
}

// Protected folders on macOS (TCC). If the app is started from there, macOS asks whether Terminal may access the folder,
// and answering yes gives Terminal access to the whole folder. Nobody should have to get used to that.
// The folder names on disk are always the English ones (~/Downloads, ~/Desktop, ~/Documents). Finder only shows
// translated names with the help of a .localized file (in Swedish Hämtade filer, Skrivbord, Dokument and Appar for Applications,
// according to /System/Library/CoreServices/SystemFolderLocalizations/sv.lproj), so comparing with the English ones is enough.
const PROTECTED_DIRS = ['Downloads', 'Desktop', 'Documents'];
// Whether the packaged app is in a protected folder. execPath and homedir must be real paths (fs.realpathSync),
// so symlinks don't fool the comparison. Returns 'Downloads', 'Desktop', 'Documents', 'translocated' or null.
// translocated: macOS App Translocation runs a quarantined app from a random copy under /private/var/folders/…/AppTranslocation/.
// That means the app hasn't been moved from where it was downloaded, so the same advice applies.
// volume: the app runs from a mounted disk image (.dmg) or another disk under /Volumes/. From a .dmg it should be dragged to Applications first.
// macOS only. Windows has no such prompts, so there it is always null.
function protectedLocation(execPath, homedir, platform = process.platform) {
  if (platform !== 'darwin' || !execPath) return null;
  // macOS paths may come in NFD (å as a + ring) and APFS usually doesn't distinguish upper and lower case.
  const norm = (p) => p.normalize('NFC').toLowerCase().replace(/\/+$/, '');
  const exe = norm(execPath);
  if (exe.includes('/apptranslocation/')) return 'translocated';
  if (exe.startsWith('/volumes/')) return 'volume';
  if (!homedir) return null;
  const home = norm(homedir);
  for (const dir of PROTECTED_DIRS) {
    if (exe.startsWith(`${home}/${dir.toLowerCase()}/`)) return dir;
  }
  return null;
}
// What is written in the window when protectedLocation finds something: first Swedish, then English. The start isn't stopped.
const SV_DIR = { Downloads: 'Hämtade filer', Desktop: 'Skrivbord', Documents: 'Dokument' };
function protectedLocationTip(kind) {
  if (!kind) return null;
  const sv = SV_DIR[kind] ? `Då behöver Terminal inte komma åt mappen ${SV_DIR[kind]}.`
    : kind === 'volume' ? 'Då fungerar den även när skivavbilden eller disken inte är ansluten.' : 'Då behöver Terminal inte komma åt mappen där den laddades ner.';
  const en = PROTECTED_DIRS.includes(kind) ? `Then Terminal doesn't need access to your ${kind} folder.`
    : kind === 'volume' ? 'Then it also works when the disk image or disk is not connected.' : "Then Terminal doesn't need access to the folder it was downloaded to.";
  return [
    '  Tips: Flytta mappen Fragekampen till Appar (Program på äldre Mac) och starta den därifrån.',
    `  ${sv}`,
    '  Tip: Move the Fragekampen folder to Applications and start it from there.',
    `  ${en}`,
  ].join('\n');
}

// The Mac app (Fragekampen.app): the packaged file is in Contents/MacOS/ in an app bundle. Then there is no text window:
// output goes to the log, and errors are shown in a dialog on the screen. env.FRAGEKAMPEN_APP=1 or 0 decides instead
// (the tests run app mode with node server.js, and e2e runs the file in the app bundle as a regular terminal app).
function appMode({ sea, execPath = '', env = {} }) {
  if (env.FRAGEKAMPEN_APP === '1') return true;
  if (env.FRAGEKAMPEN_APP === '0') return false;
  return !!sea && /\.app\/Contents\/MacOS\/[^/]+$/.test(execPath);
}

// The Mac app moves itself to Applications when started from the disk image, a moved copy (translocated) or
// Downloads, Desktop or Documents. Only the decisions and the texts are here, with no files. The part that does something
// (copies, checks the signature, replaces, starts the copy) is in macapp.js, moveApp.
// The same id as in tools/build.js (Info.plist). Only an app bundle with that id may be replaced in Applications.
const BUNDLE_ID = 'io.github.danielhallbro.fragekampen';
// macOS paths may come in NFD and APFS usually doesn't distinguish upper and lower case.
const samePath = (a, b) => String(a).normalize('NFC').toLowerCase().replace(/\/+$/, '') === String(b).normalize('NFC').toLowerCase().replace(/\/+$/, '');

// The app bundle the running file is in: /x/Fragekampen.app for /x/Fragekampen.app/Contents/MacOS/Fragekampen.
// null if the file isn't in an app bundle (node server.js, the standalone file).
function appBundle(execPath) {
  const m = /^(\/.*[^/]\.app)\/Contents\/MacOS\/[^/]+$/.exec(String(execPath || ''));
  return m ? m[1] : null;
}
// The folder the app is copied to. override = env.FRAGEKAMPEN_APPS_DIR (the tests, only an absolute path), otherwise
// /Applications if it is writable (administrators), otherwise Applications in the home folder (created, 0755).
// where: 'system', 'home' or 'custom' (only decides the text in the dialog).
function appsDirFor({ override, systemWritable, home }) {
  if (typeof override === 'string' && override.startsWith('/') && !override.includes('\0')) return { dir: path.posix.resolve(override), where: 'custom' };
  if (systemWritable || !home) return { dir: '/Applications', where: 'system' };
  return { dir: path.posix.join(home, 'Applications'), where: 'home' };
}
// CFBundleIdentifier from an Info.plist in XML (as build.js writes it). null if it is missing, or if the file is binary.
function plistBundleId(text) {
  const m = /<key>\s*CFBundleIdentifier\s*<\/key>\s*<string>([^<]*)<\/string>/.exec(String(text || ''));
  return m ? decodeXml(m[1]).trim() : null;
}
function decodeXml(s) {
  return s.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[0-9a-f]{1,6});/gi, (all, e) => {
    const k = e.toLowerCase();
    if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); return n <= 0x10ffff ? String.fromCodePoint(n) : all; }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[k];
  });
}
// Whether volume (e.g. /Volumes/Frågekampen) is a mounted disk image according to `hdiutil info -plist`. Only then is it ejected,
// so a regular external disk where someone has put the app is never ejected.
function imageMounted(plistText, volume) {
  if (!volume) return false;
  for (const m of String(plistText || '').matchAll(/<key>mount-point<\/key>\s*<string>([^<]*)<\/string>/g)) {
    if (samePath(decodeXml(m[1]), volume)) return true;
  }
  return false;
}
// A free name in the Trash: Fragekampen.app, Fragekampen 2.app, Fragekampen 3.app … exists(name) says whether it is taken.
function trashName(name, exists) {
  const base = name.replace(/\.app$/i, '');
  for (let i = 1; i <= 999; i++) {
    const n = i === 1 ? name : `${base} ${i}.app`;
    if (!exists(n)) return n;
  }
  return `${base} ${Date.now()}.app`;
}

// What should happen with the app. kind = protectedLocation(...), source = appBundle(real execPath),
// apps = appsDirFor(...), idAt(target) = undefined if nothing is there, otherwise the app bundle's CFBundleIdentifier (null = unknown).
// Returns null (no dialog: the app is already in the right place or isn't an app bundle), or
// { kind, source, name, target, apps, action, trash, volume }:
//   action 'copy' (nothing with the same name exists), 'replace' (an older Frågekampen exists: it is replaced) or
//   'refuse' (another app with the same name: it is left alone);
//   trash = the original is put in the Trash afterwards (only from Downloads, Desktop and Documents, never from a
//   disk image or a translocated copy, whose real location macOS doesn't tell);
//   volume = the disk image the app ran from (/Volumes/<name>), which can be ejected afterwards.
function movePlan({ kind, source, apps, idAt, ourId = BUNDLE_ID }) {
  if (!kind || !source || !apps || !apps.dir) return null;
  const name = path.posix.basename(source);
  const target = path.posix.join(apps.dir, name);
  if (samePath(target, source)) return null;
  const id = idAt ? idAt(target) : undefined;
  const action = id === undefined ? 'copy' : id === ourId ? 'replace' : 'refuse';
  const vol = kind === 'volume' ? /^(\/Volumes\/[^/]+)\//i.exec(source) : null;
  return { kind, source, name, target, apps, action, trash: PROTECTED_DIRS.includes(kind), volume: vol ? vol[1] : null };
}

// The dialog the Mac app shows when it runs from the wrong place. First Swedish, then English.
// The buttons go from left to right; "Flytta till Appar" is the default and is rightmost, as on the Mac.
const MOVE_QUIT = 'Avsluta / Quit';
const MOVE_GO_ON = 'Fortsätt ändå / Continue anyway';
const MOVE_DO = 'Flytta till Appar / Move to Applications';
const MOVE_KINDS = ['volume', 'translocated', ...PROTECTED_DIRS];
// The Applications folder in the texts: [Swedish, English].
const appsName = (apps) => (apps && apps.where === 'home' ? ['mappen Appar i din hemmapp', 'the Applications folder in your home folder']
  : ['Appar (heter Program på äldre Mac)', 'Applications']);
// plan = movePlan(...) (for where the copy ends up and whether the original is thrown away). Without plan: the text for /Applications.
function moveAppDialog(kind, plan = null) {
  if (!MOVE_KINDS.includes(kind)) return null;
  const where = kind === 'volume' ? ['Frågekampen körs direkt från skivavbilden.', 'Frågekampen is running straight from the disk image.']
    : kind === 'translocated' ? ['Frågekampen körs från platsen där den laddades ner.', 'Frågekampen is running from where it was downloaded.']
      : [`Frågekampen ligger i mappen ${SV_DIR[kind]}.`, `Frågekampen is in your ${kind} folder.`];
  const [sv, en] = appsName(plan && plan.apps);
  const trash = plan ? plan.trash : PROTECTED_DIRS.includes(kind);
  return {
    text: [
      `${where[0]} Välj Flytta till Appar, så kopierar Frågekampen sig själv till ${sv} och startar därifrån.${trash ? ' Den gamla kopian läggs i papperskorgen.' : ''}`,
      'Sedan öppnar du Frågekampen från Appar eller Launchpad.',
      '',
      `${where[1]} Choose Move to Applications, and Frågekampen copies itself to ${en} and starts from there.${trash ? ' The old copy goes in the Trash.' : ''}`,
      'After that, open Frågekampen from Applications or Launchpad.',
    ].join('\n'),
    buttons: [MOVE_QUIT, MOVE_GO_ON, MOVE_DO],
    default: MOVE_DO,
  };
}
// Another app with the same name is already in Applications: it is left alone, and the game starts from here.
function moveRefusedDialog(plan) {
  const [sv, en] = appsName(plan.apps);
  return {
    text: `Det finns redan en annan app som heter ${plan.name} i ${sv}. Frågekampen rör den inte och startar härifrån i stället.\n\n`
      + `There is already a different app called ${plan.name} in ${en}. Frågekampen leaves it alone and starts from here instead.`,
    buttons: ['OK'],
  };
}
// What went wrong when the app was to be moved (the step from moveApp in macapp.js): [Swedish, English].
const MOVE_FAIL = {
  folder: ['mappen Appar gick inte att skriva i', 'the Applications folder could not be written to'],
  copy: ['kopieringen misslyckades', 'copying failed'],
  quarantine: ['macOS karantänmärkning gick inte att ta bort från kopian', "macOS's quarantine flag could not be removed from the copy"],
  signature: ['kopian blev inte hel (signaturen stämmer inte)', 'the copy is not complete (its signature does not match)'],
  replace: ['den gamla Frågekampen i Appar gick inte att byta ut', 'the old Frågekampen in Applications could not be replaced'],
  open: ['kopian i Appar gick inte att starta', 'the copy in Applications could not be started'],
};
function moveFailedDialog(step) {
  const [sv, en] = MOVE_FAIL[step] || MOVE_FAIL.copy;
  return {
    text: `Det gick inte att flytta appen: ${sv}. Frågekampen startar härifrån i stället. Du kan också dra Frågekampen till Appar själv.\n\n`
      + `Could not move the app: ${en}. Frågekampen starts from here instead. You can also drag Frågekampen to Applications yourself.`,
    buttons: ['OK'],
  };
}
// The tests answer the dialogs with FRAGEKAMPEN_TEST_DIALOG_ANSWER (move, continue or quit) instead of osascript.
// If the dialog doesn't have that button, the answer is the default one (or OK).
function testDialogAnswer(value, d) {
  const want = { move: MOVE_DO, continue: MOVE_GO_ON, quit: MOVE_QUIT }[value];
  const buttons = (d && d.buttons) || ['OK'];
  if (want && buttons.includes(want)) return want;
  return (d && d.default) || buttons[buttons.length - 1];
}
// The arguments to /usr/bin/osascript for a dialog with text and buttons. The text is passed as an argument (argv),
// so quotes and anything else in it never become AppleScript code. The answer on stdout is "button returned:<the button>".
function dialogArgs({ text, buttons = ['OK'], default: def = buttons[buttons.length - 1], icon = 'caution' }) {
  const list = buttons.map((_, i) => `item ${i + 2} of argv`).join(', ');
  return [
    '-e', 'on run argv',
    '-e', 'activate',
    '-e', `display dialog (item 1 of argv) with title "Frågekampen" buttons {${list}} default button (item ${buttons.indexOf(def) + 2} of argv) with icon ${icon === 'stop' ? 'stop' : 'caution'}`,
    '-e', 'end run',
    '--', text, ...buttons,
  ];
}
// Which button was pressed, from osascript's answer. null if the dialog was closed some other way or couldn't be shown.
function dialogAnswer(stdout) {
  const m = /button returned:(.*)/.exec(String(stdout || ''));
  return m ? m[1].trim() : null;
}
// Whether what answers on the port is Frågekampen: the TV page (GET /tv from the computer itself) has the game's title and tv.js.
// Also true for older versions and Frågekampen from Homebrew or the source code.
function isOurServer(status, body) {
  const s = String(body || '');
  return status === 200 && s.includes('<title>Frågekampen</title>') && s.includes('<script src="/tv.js">');
}
// The log must not grow forever: over max bytes it is moved to <log>.1 (one old copy is kept) when the app starts.
const LOG_MAX = 1024 * 1024;
const shouldRotate = (size, max = LOG_MAX) => Number.isFinite(size) && size > max;

// The Mac app shuts itself down if it is forgotten (only in app mode; the terminal, Homebrew and the source code behave as before).
// IDLE_TV_MS: no TV page connected for this long in a row. IDLE_ACTIVITY_MS: nobody has played or used the picker,
// the editor or the saved rounds for this long, even if the TV is open. AWAKE_GRACE_MS: caffeinate may stay on
// this long after the last TV page closed, so a reload doesn't start and stop it.
const IDLE_TV_MS = 15 * 60 * 1000;
const IDLE_ACTIVITY_MS = 3 * 60 * 60 * 1000;
const AWAKE_GRACE_MS = 5000;
// The times, with FRAGEKAMPEN_IDLE_TV_MS and FRAGEKAMPEN_IDLE_ACTIVITY_MS for the tests. Anything but a positive integer gives the default.
function idleLimits(env = {}) {
  const num = (v, d) => (/^[1-9]\d{0,9}$/.test(String(v || '')) ? Number(v) : d);
  return { tvMs: num(env.FRAGEKAMPEN_IDLE_TV_MS, IDLE_TV_MS), activityMs: num(env.FRAGEKAMPEN_IDLE_ACTIVITY_MS, IDLE_ACTIVITY_MS), graceMs: AWAKE_GRACE_MS };
}
// Only for tests: FRAGEKAMPEN_SEED=<integer 0–4294967295> makes the game's randomness predictable. Returns null if it isn't
// set, { seed } if it is an integer, otherwise { error, error_en }. Only digits are accepted (no signs, spaces or decimals).
const SEED_MAX = 4294967295;
function parseSeed(v) {
  if (v === undefined || v === '') return null;
  const ok = typeof v === 'string' && /^\d{1,10}$/.test(v) && Number(v) <= SEED_MAX;
  return ok ? { seed: Number(v) } : { error: `FRAGEKAMPEN_SEED måste vara ett heltal från 0 till ${SEED_MAX}.`, error_en: `FRAGEKAMPEN_SEED must be a whole number from 0 to ${SEED_MAX}.` };
}
// What the app should do right now. tvCount = connected TV pages, tvGoneAt = when the last one closed (or when the server started,
// before any TV has connected; null while a TV is connected), lastActivity = the latest game event.
// tvEver = some TV page has been connected since the start (before that caffeinate doesn't run at all).
// Returns { awake, quit }: awake = caffeinate should run, quit = null, 'no-tv' or 'no-activity'.
// During a game the TV is connected, so 'no-tv' can't happen then.
function idleAction({ now, tvCount, tvGoneAt, lastActivity, tvEver = true, tvMs = IDLE_TV_MS, activityMs = IDLE_ACTIVITY_MS, graceMs = AWAKE_GRACE_MS }) {
  const gone = tvCount === 0 && Number.isFinite(tvGoneAt) ? now - tvGoneAt : -1;
  const awake = tvCount > 0 || (tvEver && gone >= 0 && gone < graceMs);
  if (gone >= tvMs) return { awake, quit: 'no-tv' };
  if (now - lastActivity >= activityMs) return { awake, quit: 'no-activity' };
  return { awake, quit: null };
}

module.exports = { parseSeed, SEED_MAX, IDLE_TV_MS, IDLE_ACTIVITY_MS, AWAKE_GRACE_MS, idleLimits, idleAction, appMode, moveAppDialog, moveRefusedDialog, moveFailedDialog, MOVE_FAIL, testDialogAnswer,
  BUNDLE_ID, appBundle, appsDirFor, plistBundleId, imageMounted, trashName, movePlan, dialogArgs, dialogAnswer, isOurServer, shouldRotate, LOG_MAX, MOVE_QUIT, MOVE_GO_ON, MOVE_DO, dataPaths, expandHome, parseArgs, USAGE, questionsSource, pickLan, openCommand, protectedLocation, protectedLocationTip, DATA_DIR_NAME };
