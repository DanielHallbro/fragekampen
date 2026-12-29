'use strict';
// Var filerna ligger, vilket nätverk som används och hur webbläsaren öppnas. Rena funktioner utan filer,
// så att testerna kan prova både macOS och Windows. server.js ger dem det riktiga systemet.
const path = require('node:path');

// Mappen i hemkatalogen där den packade appen sparar spelet, historiken, de egna frågorna och en egen questions.js.
const DATA_DIR_NAME = 'Frågekampen';

// Sökvägarna för filerna. sea = körs som packad app (en enda fil). Då ligger allt i ~/Frågekampen,
// annars i projektmappen som förut. dataDir (flaggan --data-dir) eller env.FRAGEKAMPEN_HOME väljer en annan datamapp,
// i båda lägena, med samma innehåll som ~/Frågekampen. Det behövs när koden ligger i en mapp som inte går att skriva i,
// som när den installeras med Homebrew. Ett ~ först byts mot hemkatalogen.
// Miljövariablerna STATE_FILE, HISTORY_FILE, EGNA_FILE, SAVED_FILE och LOG_FILE gäller alltid före.
// own = datamappen är en egen mapp (inte projektmappen), så server.js skapar den.
// override = där en egen questions.js kan ligga (bara i en egen datamapp, annars null).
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
    // Sparade omgångar (saved.js).
    saved: env.SAVED_FILE || P.join(dir, 'saved-boards.json'),
    // Loggen från Mac-appen (Fragekampen.app), som inte har något textfönster.
    log: env.LOG_FILE || P.join(dir, 'fragekampen.log'),
    override: own ? P.join(dir, 'questions.js') : null,
  };
}
// ~ och ~/x blir hemkatalogen (på Windows också ~\x). Annat lämnas som det är.
function expandHome(p, home, P = path) {
  if (p === '~') return home;
  if (p.startsWith('~/') || (P === path.win32 && p.startsWith('~\\'))) return P.join(home, p.slice(2));
  return p;
}

// Flaggorna till node server.js (och den packade appen). argv = process.argv.slice(2).
//   --check              läs och kontrollera banken och omgångarna, och avsluta (0 = allt rätt)
//   --data-dir <mapp>    spara i den mappen, som FRAGEKAMPEN_HOME
// Returnerar { check, dataDir, help } eller { error }.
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

// Vilken questions.js som ska läsas. En fil i datamappen går före den inbyggda. exists(file) säger om filen finns.
// Returnerar { file, custom }: custom = true när användarens egen fil används.
function questionsSource({ override, builtIn, exists }) {
  if (override && exists(override)) return { file: override, custom: true };
  return { file: builtIn, custom: false };
}

// Nätverkskort som aldrig är hemmets wifi: VPN, virtuella maskiner, Docker, Bluetooth.
// macOS: utun, bridge, vmnet. Windows: "vEthernet (WSL)", "VirtualBox Host-Only Network", "VMware Network Adapter".
const SKIP_IF = /^(utun|bridge|vmnet|docker|veth|br-|tailscale|vbox|vethernet|zerotier|hamachi|npcap|loopback)|virtualbox|vmware|hyper-v|bluetooth|vpn|wireguard|openvpn|tap-windows/i;
// Kort som brukar vara wifi eller sladd, i den ordningen de föredras: en0 och en1 på Mac, Wi-Fi och Ethernet på Windows
// (också äldre svenska namn som "Trådlös nätverksanslutning").
const PREFER = [/^en\d/, /^(wi-?fi|wlan|wireless|trådlös)/i, /^(ethernet|anslutning till lokalt nätverk|local area connection)/i];
const isPrivate = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
const rank = (name) => { const i = PREFER.findIndex((r) => r.test(name)); return i < 0 ? PREFER.length : i; };

// Den privata IPv4-adress som mobilerna ska nå servern på. interfaces = os.networkInterfaces().
// Bara en adress används, så att servern inte lyssnar på t.ex. VPN.
function pickLan(interfaces) {
  const found = [];
  for (const [name, list] of Object.entries(interfaces || {})) {
    if (SKIP_IF.test(name)) continue;
    for (const i of list || []) {
      // family är 'IPv4' i Node 18 och senare, men var 4 i några versioner.
      if ((i.family === 'IPv4' || i.family === 4) && !i.internal && isPrivate(i.address)) found.push([name, i.address]);
    }
  }
  found.sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]));
  return found[0] ? found[0][1] : undefined;
}

// Kommandot som öppnar url i standardwebbläsaren. Returnerar [kommando, argument, flaggor till spawn] eller null.
// Windows: start är inbyggt i cmd. Det tomma "" är fönstrets titel, annars tas url:en för titeln.
function openCommand(platform, url) {
  if (platform === 'darwin') return ['open', [url], {}];
  if (platform === 'win32') return ['cmd.exe', ['/d', '/s', '/c', `start "" "${url}"`], { windowsVerbatimArguments: true }];
  return null;
}

// Skyddade mappar på macOS (TCC). Startas appen därifrån frågar macOS om Terminal får komma åt mappen,
// och svarar man ja får Terminal komma åt hela mappen. Det ska ingen behöva vänja sig vid.
// Mappnamnen på disken är alltid de engelska (~/Downloads, ~/Desktop, ~/Documents). Finder visar bara
// översatta namn med hjälp av en .localized-fil (på svenska Hämtade filer, Skrivbord, Dokument och Appar för Applications,
// enligt /System/Library/CoreServices/SystemFolderLocalizations/sv.lproj), så det räcker att jämföra med de engelska.
const PROTECTED_DIRS = ['Downloads', 'Desktop', 'Documents'];
// Om den packade appen ligger i en skyddad mapp. execPath och homedir ska vara riktiga sökvägar (fs.realpathSync),
// så att symlänkar inte lurar jämförelsen. Returnerar 'Downloads', 'Desktop', 'Documents', 'translocated' eller null.
// translocated: macOS App Translocation kör en karantänmärkt app från en slumpad kopia under /private/var/folders/…/AppTranslocation/.
// Det betyder att appen inte har flyttats från platsen där den laddades ner, så samma råd gäller.
// volume: appen körs från en monterad skivavbild (.dmg) eller en annan disk under /Volumes/. Ur en .dmg ska den dras till Appar först.
// Bara macOS. Windows har inga sådana frågor, så där blir det alltid null.
function protectedLocation(execPath, homedir, platform = process.platform) {
  if (platform !== 'darwin' || !execPath) return null;
  // macOS-sökvägar kan komma i NFD (å som a + ring) och APFS skiljer oftast inte på stora och små bokstäver.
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
// Det som skrivs i fönstret när protectedLocation hittar något: först svenska, sedan engelska. Starten stoppas inte.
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

// Mac-appen (Fragekampen.app): den packade filen ligger i Contents/MacOS/ i ett appaket. Då finns inget textfönster:
// det som skrivs hamnar i loggen, och fel visas i en ruta på skärmen. env.FRAGEKAMPEN_APP=1 eller 0 bestämmer i stället
// (testerna kör appläget med node server.js, och e2e kör filen i appaketet som vanlig terminalapp).
function appMode({ sea, execPath = '', env = {} }) {
  if (env.FRAGEKAMPEN_APP === '1') return true;
  if (env.FRAGEKAMPEN_APP === '0') return false;
  return !!sea && /\.app\/Contents\/MacOS\/[^/]+$/.test(execPath);
}

// Mac-appen flyttar sig själv till Appar när den startas från skivavbilden, en flyttad kopia (translocated) eller
// Hämtade filer, Skrivbord eller Dokument. Här finns bara besluten och texterna, utan filer. Det som gör något
// (kopierar, kontrollerar signaturen, byter ut, startar kopian) ligger i macapp.js, moveApp.
// Samma id som i tools/build.js (Info.plist). Bara ett appaket med det id:t får bytas ut i Appar.
const BUNDLE_ID = 'io.github.danielhallbro.fragekampen';
// macOS-sökvägar kan komma i NFD och APFS skiljer oftast inte på stora och små bokstäver.
const samePath = (a, b) => String(a).normalize('NFC').toLowerCase().replace(/\/+$/, '') === String(b).normalize('NFC').toLowerCase().replace(/\/+$/, '');

// Appaketet som den körda filen ligger i: /x/Fragekampen.app för /x/Fragekampen.app/Contents/MacOS/Fragekampen.
// null om filen inte ligger i ett appaket (node server.js, den lösa filen).
function appBundle(execPath) {
  const m = /^(\/.*[^/]\.app)\/Contents\/MacOS\/[^/]+$/.exec(String(execPath || ''));
  return m ? m[1] : null;
}
// Mappen som appen kopieras till. override = env.FRAGEKAMPEN_APPS_DIR (testerna, bara en absolut sökväg), annars
// /Applications om den går att skriva i (administratörer), annars Applications i hemmappen (skapas, 0755).
// where: 'system', 'home' eller 'custom' (bestämmer bara texten i rutan).
function appsDirFor({ override, systemWritable, home }) {
  if (typeof override === 'string' && override.startsWith('/') && !override.includes('\0')) return { dir: path.posix.resolve(override), where: 'custom' };
  if (systemWritable || !home) return { dir: '/Applications', where: 'system' };
  return { dir: path.posix.join(home, 'Applications'), where: 'home' };
}
// CFBundleIdentifier ur en Info.plist i XML (som build.js skriver). null om den inte finns, eller om filen är binär.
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
// Om volume (t.ex. /Volumes/Frågekampen) är en monterad skivavbild enligt `hdiutil info -plist`. Bara då matas den ut,
// så att en vanlig extern disk där någon har lagt appen aldrig matas ut.
function imageMounted(plistText, volume) {
  if (!volume) return false;
  for (const m of String(plistText || '').matchAll(/<key>mount-point<\/key>\s*<string>([^<]*)<\/string>/g)) {
    if (samePath(decodeXml(m[1]), volume)) return true;
  }
  return false;
}
// Ett ledigt namn i papperskorgen: Fragekampen.app, Fragekampen 2.app, Fragekampen 3.app … exists(namn) säger om det är taget.
function trashName(name, exists) {
  const base = name.replace(/\.app$/i, '');
  for (let i = 1; i <= 999; i++) {
    const n = i === 1 ? name : `${base} ${i}.app`;
    if (!exists(n)) return n;
  }
  return `${base} ${Date.now()}.app`;
}

// Vad som ska hända med appen. kind = protectedLocation(...), source = appBundle(riktig execPath),
// apps = appsDirFor(...), idAt(target) = undefined om inget finns där, annars appaketets CFBundleIdentifier (null = okänt).
// Returnerar null (ingen ruta: appen ligger redan rätt eller är inget appaket), eller
// { kind, source, name, target, apps, action, trash, volume }:
//   action 'copy' (inget med samma namn finns), 'replace' (en äldre Frågekampen finns: byts ut) eller
//   'refuse' (en annan app med samma namn: den rörs inte);
//   trash = originalet läggs i papperskorgen efteråt (bara från Hämtade filer, Skrivbord och Dokument, aldrig från en
//   skivavbild eller en translocated kopia, vars riktiga plats macOS inte säger);
//   volume = skivavbilden som appen kördes från (/Volumes/<namn>), som kan matas ut efteråt.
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

// Rutan som Mac-appen visar när den körs från fel plats. Först svenska, sedan engelska.
// Knapparna står från vänster till höger; Flytta till Appar är förvald och står längst till höger, som på Mac.
const MOVE_QUIT = 'Avsluta / Quit';
const MOVE_GO_ON = 'Fortsätt ändå / Continue anyway';
const MOVE_DO = 'Flytta till Appar / Move to Applications';
const MOVE_KINDS = ['volume', 'translocated', ...PROTECTED_DIRS];
// Mappen Appar i texterna: [svenska, engelska].
const appsName = (apps) => (apps && apps.where === 'home' ? ['mappen Appar i din hemmapp', 'the Applications folder in your home folder']
  : ['Appar (heter Program på äldre Mac)', 'Applications']);
// plan = movePlan(...) (för var kopian hamnar och om originalet slängs). Utan plan: texten för /Applications.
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
// En annan app med samma namn ligger redan i Appar: den rörs inte, och spelet startar härifrån.
function moveRefusedDialog(plan) {
  const [sv, en] = appsName(plan.apps);
  return {
    text: `Det finns redan en annan app som heter ${plan.name} i ${sv}. Frågekampen rör den inte och startar härifrån i stället.\n\n`
      + `There is already a different app called ${plan.name} in ${en}. Frågekampen leaves it alone and starts from here instead.`,
    buttons: ['OK'],
  };
}
// Det som gick fel när appen skulle flyttas (steget från moveApp i macapp.js): [svenska, engelska].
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
// Testerna svarar på rutorna med FRAGEKAMPEN_TEST_DIALOG_ANSWER (move, continue eller quit) i stället för osascript.
// Har rutan inte den knappen blir svaret den förvalda (eller OK).
function testDialogAnswer(value, d) {
  const want = { move: MOVE_DO, continue: MOVE_GO_ON, quit: MOVE_QUIT }[value];
  const buttons = (d && d.buttons) || ['OK'];
  if (want && buttons.includes(want)) return want;
  return (d && d.default) || buttons[buttons.length - 1];
}
// Argumenten till /usr/bin/osascript för en ruta med text och knappar. Texten skickas som argument (argv),
// så att citattecken och annat i den aldrig blir AppleScript-kod. Svaret på stdout är "button returned:<knappen>".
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
// Vilken knapp som trycktes, ur osascripts svar. null om rutan stängdes på annat sätt eller inte gick att visa.
function dialogAnswer(stdout) {
  const m = /button returned:(.*)/.exec(String(stdout || ''));
  return m ? m[1].trim() : null;
}
// Om det som svarar på porten är Frågekampen: TV-sidan (GET /tv från datorn själv) har spelets titel och tv.js.
// Gäller också äldre versioner och Frågekampen från Homebrew eller källkoden.
function isOurServer(status, body) {
  const s = String(body || '');
  return status === 200 && s.includes('<title>Frågekampen</title>') && s.includes('<script src="/tv.js">');
}
// Loggen får inte växa för evigt: över max byte flyttas den till <log>.1 (en gammal sparas) när appen startar.
const LOG_MAX = 1024 * 1024;
const shouldRotate = (size, max = LOG_MAX) => Number.isFinite(size) && size > max;

// Mac-appen stänger av sig själv om den glöms (bara i appläget; terminalen, Homebrew och källkoden gör som förut).
// IDLE_TV_MS: ingen TV-sida ansluten så här länge i sträck. IDLE_ACTIVITY_MS: ingen har spelat eller använt väljaren,
// redigeraren eller de sparade omgångarna så här länge, även om TV:n är öppen. AWAKE_GRACE_MS: caffeinate får vara kvar
// så här länge efter att sista TV-sidan stängts, så att en omladdning inte startar och stoppar den.
const IDLE_TV_MS = 15 * 60 * 1000;
const IDLE_ACTIVITY_MS = 3 * 60 * 60 * 1000;
const AWAKE_GRACE_MS = 5000;
// Tiderna, med FRAGEKAMPEN_IDLE_TV_MS och FRAGEKAMPEN_IDLE_ACTIVITY_MS för testerna. Annat än ett positivt heltal ger standardvärdet.
function idleLimits(env = {}) {
  const num = (v, d) => (/^[1-9]\d{0,9}$/.test(String(v || '')) ? Number(v) : d);
  return { tvMs: num(env.FRAGEKAMPEN_IDLE_TV_MS, IDLE_TV_MS), activityMs: num(env.FRAGEKAMPEN_IDLE_ACTIVITY_MS, IDLE_ACTIVITY_MS), graceMs: AWAKE_GRACE_MS };
}
// Bara för tester: FRAGEKAMPEN_SEED=<heltal 0–4294967295> gör spelets slump förutsägbar. Returnerar null om den inte
// är satt, { seed } om den är ett heltal, annars { error, error_en }. Bara siffror godtas (inga tecken, mellanslag eller decimaler).
const SEED_MAX = 4294967295;
function parseSeed(v) {
  if (v === undefined || v === '') return null;
  const ok = typeof v === 'string' && /^\d{1,10}$/.test(v) && Number(v) <= SEED_MAX;
  return ok ? { seed: Number(v) } : { error: `FRAGEKAMPEN_SEED måste vara ett heltal från 0 till ${SEED_MAX}.`, error_en: `FRAGEKAMPEN_SEED must be a whole number from 0 to ${SEED_MAX}.` };
}
// Vad appen ska göra just nu. tvCount = anslutna TV-sidor, tvGoneAt = när den sista stängdes (eller när servern startade,
// innan någon TV har anslutit; null medan en TV är ansluten), lastActivity = senaste spelhändelsen.
// tvEver = någon TV-sida har varit ansluten sedan start (innan dess körs inte caffeinate alls).
// Returnerar { awake, quit }: awake = caffeinate ska köra, quit = null, 'no-tv' eller 'no-activity'.
// Under ett spel är TV:n ansluten, så 'no-tv' kan inte hända då.
function idleAction({ now, tvCount, tvGoneAt, lastActivity, tvEver = true, tvMs = IDLE_TV_MS, activityMs = IDLE_ACTIVITY_MS, graceMs = AWAKE_GRACE_MS }) {
  const gone = tvCount === 0 && Number.isFinite(tvGoneAt) ? now - tvGoneAt : -1;
  const awake = tvCount > 0 || (tvEver && gone >= 0 && gone < graceMs);
  if (gone >= tvMs) return { awake, quit: 'no-tv' };
  if (now - lastActivity >= activityMs) return { awake, quit: 'no-activity' };
  return { awake, quit: null };
}

module.exports = { parseSeed, SEED_MAX, IDLE_TV_MS, IDLE_ACTIVITY_MS, AWAKE_GRACE_MS, idleLimits, idleAction, appMode, moveAppDialog, moveRefusedDialog, moveFailedDialog, MOVE_FAIL, testDialogAnswer,
  BUNDLE_ID, appBundle, appsDirFor, plistBundleId, imageMounted, trashName, movePlan, dialogArgs, dialogAnswer, isOurServer, shouldRotate, LOG_MAX, MOVE_QUIT, MOVE_GO_ON, MOVE_DO, dataPaths, expandHome, parseArgs, USAGE, questionsSource, pickLan, openCommand, protectedLocation, protectedLocationTip, DATA_DIR_NAME };
