'use strict';
// Var filerna ligger, vilket nätverk som används och hur webbläsaren öppnas. Rena funktioner utan filer,
// så att testerna kan prova både macOS och Windows. server.js ger dem det riktiga systemet.
const path = require('node:path');

// Mappen i hemkatalogen där den packade appen sparar spelet, historiken, de egna frågorna och en egen questions.js.
const DATA_DIR_NAME = 'Frågekampen';

// Sökvägarna för filerna. sea = körs som packad app (en enda fil). Då ligger allt i ~/Frågekampen,
// annars i projektmappen som förut. Miljövariablerna STATE_FILE, HISTORY_FILE och EGNA_FILE gäller alltid före.
// override = där en egen questions.js kan ligga (bara i den packade appen, annars null).
function dataPaths({ sea, home, projectDir, env = {}, platform = process.platform }) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const dir = sea ? P.join(home, DATA_DIR_NAME) : projectDir;
  return {
    dir,
    state: env.STATE_FILE || P.join(dir, 'state.json'),
    history: env.HISTORY_FILE || P.join(dir, 'history.json'),
    egna: env.EGNA_FILE || P.join(dir, 'bank', 'egna.json'),
    override: sea ? P.join(dir, 'questions.js') : null,
  };
}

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

module.exports = { dataPaths, questionsSource, pickLan, openCommand, DATA_DIR_NAME };
