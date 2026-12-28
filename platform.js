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

// Rutan som Mac-appen visar när den körs från skivavbilden eller platsen där den laddades ner (protectedLocation
// gav 'translocated' eller 'volume'). Först svenska, sedan engelska. Knapparna: avsluta eller fortsätta ändå.
const MOVE_QUIT = 'Avsluta / Quit';
const MOVE_GO_ON = 'Fortsätt ändå / Continue anyway';
function moveAppDialog(kind) {
  if (kind !== 'translocated' && kind !== 'volume') return null;
  const where = kind === 'volume' ? ['Frågekampen körs direkt från skivavbilden.', 'Frågekampen is running straight from the disk image.']
    : ['Frågekampen körs från platsen där den laddades ner.', 'Frågekampen is running from where it was downloaded.'];
  return {
    text: [
      `${where[0]} Flytta den till Appar först:`,
      'dra Frågekampen till mappen Appar (heter Program på äldre Mac) och öppna den därifrån. Annars kan Macen fråga om lov varje gång.',
      '',
      `${where[1]} Move it to Applications first:`,
      'drag Frågekampen to the Applications folder and open it from there. Otherwise your Mac may ask for permission every time.',
    ].join('\n'),
    buttons: [MOVE_QUIT, MOVE_GO_ON],
    // Avsluta är förvalt, så att Enter inte startar spelet från fel plats.
    default: MOVE_QUIT,
  };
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

module.exports = { IDLE_TV_MS, IDLE_ACTIVITY_MS, AWAKE_GRACE_MS, idleLimits, idleAction, appMode, moveAppDialog, dialogArgs, dialogAnswer, isOurServer, shouldRotate, LOG_MAX, MOVE_QUIT, MOVE_GO_ON, dataPaths, expandHome, parseArgs, USAGE, questionsSource, pickLan, openCommand, protectedLocation, protectedLocationTip, DATA_DIR_NAME };
