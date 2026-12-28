'use strict';
// Datamappen, en egen questions.js, nätverkskortet och webbläsaren, för macOS och Windows. Kör med: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { dataPaths, expandHome, parseArgs, questionsSource, pickLan, openCommand, protectedLocation, protectedLocationTip,
  appMode, idleLimits, idleAction, IDLE_TV_MS, IDLE_ACTIVITY_MS, AWAKE_GRACE_MS, moveAppDialog, dialogArgs, dialogAnswer, isOurServer, shouldRotate, LOG_MAX, MOVE_QUIT, MOVE_GO_ON } = require('../platform.js');

test('datamappen: node server.js använder projektmappen som förut', () => {
  const p = dataPaths({ sea: false, home: '/Users/anna', projectDir: '/kod/fragekampen', env: {}, platform: 'darwin' });
  assert.deepEqual(p, {
    dir: '/kod/fragekampen', own: false, state: '/kod/fragekampen/state.json', history: '/kod/fragekampen/history.json',
    egna: '/kod/fragekampen/bank/egna.json', saved: '/kod/fragekampen/saved-boards.json', log: '/kod/fragekampen/fragekampen.log', override: null,
  });
});

test('datamappen: den packade appen sparar i ~/Frågekampen på Mac', () => {
  const p = dataPaths({ sea: true, home: '/Users/anna', projectDir: '/fragekampen-inbyggd', env: {}, platform: 'darwin' });
  assert.equal(p.dir, '/Users/anna/Frågekampen');
  assert.equal(p.own, true);
  assert.equal(p.state, '/Users/anna/Frågekampen/state.json');
  assert.equal(p.history, '/Users/anna/Frågekampen/history.json');
  assert.equal(p.egna, '/Users/anna/Frågekampen/bank/egna.json');
  assert.equal(p.saved, '/Users/anna/Frågekampen/saved-boards.json');
  assert.equal(p.override, '/Users/anna/Frågekampen/questions.js');
  assert.equal(p.log, '/Users/anna/Frågekampen/fragekampen.log');
  assert.equal(dataPaths({ sea: true, home: '/Users/anna', projectDir: '/x', env: { LOG_FILE: '/tmp/l.log' }, platform: 'darwin' }).log, '/tmp/l.log');
});

test('datamappen: Windows får sökvägar med \\', () => {
  const p = dataPaths({ sea: true, home: 'C:\\Users\\Anna', projectDir: 'C:\\fragekampen-inbyggd', env: {}, platform: 'win32' });
  assert.equal(p.dir, 'C:\\Users\\Anna\\Frågekampen');
  assert.equal(p.egna, 'C:\\Users\\Anna\\Frågekampen\\bank\\egna.json');
  assert.equal(p.override, 'C:\\Users\\Anna\\Frågekampen\\questions.js');
});

test('datamappen: miljövariablerna gäller före, i båda lägena', () => {
  const env = { STATE_FILE: '/tmp/s.json', HISTORY_FILE: '/tmp/h.json', EGNA_FILE: '/tmp/e.json', SAVED_FILE: '/tmp/sb.json' };
  for (const sea of [false, true]) {
    const p = dataPaths({ sea, home: '/Users/anna', projectDir: '/kod/fk', env, platform: 'darwin' });
    assert.equal(p.state, '/tmp/s.json');
    assert.equal(p.history, '/tmp/h.json');
    assert.equal(p.egna, '/tmp/e.json');
    assert.equal(p.saved, '/tmp/sb.json');
  }
  // Bara en av dem: de andra följer datamappen.
  const p = dataPaths({ sea: true, home: '/Users/anna', projectDir: '/x', env: { STATE_FILE: '/tmp/s.json' }, platform: 'darwin' });
  assert.equal(p.state, '/tmp/s.json');
  assert.equal(p.history, '/Users/anna/Frågekampen/history.json');
  assert.equal(p.saved, '/Users/anna/Frågekampen/saved-boards.json');
});

test('datamappen: FRAGEKAMPEN_HOME ger node server.js samma mapp som den packade appen', () => {
  const sea = dataPaths({ sea: true, home: '/Users/anna', projectDir: '/fragekampen-inbyggd', env: {}, platform: 'darwin' });
  const src = dataPaths({ sea: false, home: '/Users/anna', projectDir: '/opt/homebrew/Cellar/fragekampen/1.0.1/libexec', env: { FRAGEKAMPEN_HOME: '/Users/anna/Frågekampen' }, platform: 'darwin' });
  assert.deepEqual(src, sea);
  assert.equal(src.own, true);
  assert.equal(src.override, '/Users/anna/Frågekampen/questions.js');
});

test('datamappen: --data-dir går före FRAGEKAMPEN_HOME, och ~ blir hemkatalogen', () => {
  const env = { FRAGEKAMPEN_HOME: '/srv/fk' };
  assert.equal(dataPaths({ sea: false, home: '/Users/anna', projectDir: '/kod/fk', env, platform: 'darwin' }).dir, '/srv/fk');
  const p = dataPaths({ sea: false, home: '/Users/anna', projectDir: '/kod/fk', env, platform: 'darwin', dataDir: '~/Spel/fk/' });
  assert.equal(p.dir, '/Users/anna/Spel/fk');
  assert.equal(p.egna, '/Users/anna/Spel/fk/bank/egna.json');
  assert.equal(dataPaths({ sea: true, home: '/Users/anna', projectDir: '/x', env: { FRAGEKAMPEN_HOME: '~' }, platform: 'darwin' }).dir, '/Users/anna');
  // En tom variabel räknas inte.
  assert.equal(dataPaths({ sea: false, home: '/Users/anna', projectDir: '/kod/fk', env: { FRAGEKAMPEN_HOME: '' }, platform: 'darwin' }).own, false);
  // STATE_FILE och de andra gäller fortfarande före.
  assert.equal(dataPaths({ sea: false, home: '/h', projectDir: '/p', env: { FRAGEKAMPEN_HOME: '/d', STATE_FILE: '/tmp/s.json' }, platform: 'darwin' }).state, '/tmp/s.json');
});

test('datamappen: FRAGEKAMPEN_HOME på Windows', () => {
  const p = dataPaths({ sea: false, home: 'C:\\Users\\Anna', projectDir: 'C:\\fk', env: { FRAGEKAMPEN_HOME: '~\\Spel' }, platform: 'win32' });
  assert.equal(p.dir, 'C:\\Users\\Anna\\Spel');
  assert.equal(p.state, 'C:\\Users\\Anna\\Spel\\state.json');
  assert.equal(expandHome('~x', 'C:\\Users\\Anna'), '~x');
});

test('flaggorna: --check, --data-dir och fel', () => {
  assert.deepEqual(parseArgs([]), { check: false, dataDir: undefined, help: false });
  assert.deepEqual(parseArgs(['--check']), { check: true, dataDir: undefined, help: false });
  assert.equal(parseArgs(['--data-dir', '/srv/fk', '--check']).dataDir, '/srv/fk');
  assert.equal(parseArgs(['--data-dir=/srv/fk']).dataDir, '/srv/fk');
  assert.equal(parseArgs(['-h']).help, true);
  assert.match(parseArgs(['--data-dir']).error, /behöver en mapp/);
  assert.match(parseArgs(['--data-dir', '--check']).error, /behöver en mapp/);
  assert.match(parseArgs(['--data-dir=']).error, /behöver en mapp/);
  assert.match(parseArgs(['--port', '3001']).error, /Okänd flagga: --port/);
});

test('questions.js: en fil i datamappen går före den inbyggda', () => {
  const builtIn = '/fragekampen-inbyggd/questions.js', override = '/Users/anna/Frågekampen/questions.js';
  assert.deepEqual(questionsSource({ override, builtIn, exists: (f) => f === override }), { file: override, custom: true });
  assert.deepEqual(questionsSource({ override, builtIn, exists: () => false }), { file: builtIn, custom: false });
  // Med node server.js finns ingen sådan fil att leta efter.
  let asked = false;
  assert.deepEqual(questionsSource({ override: null, builtIn, exists: () => { asked = true; return true; } }), { file: builtIn, custom: false });
  assert.equal(asked, false);
});

const v4 = (address, internal = false) => ({ family: 'IPv4', address, internal });
test('nätverket: Mac väljer en0 och hoppar över VPN och virtuella kort', () => {
  assert.equal(pickLan({
    lo0: [v4('127.0.0.1', true)], utun3: [v4('10.8.0.2')], bridge100: [v4('192.168.64.1')],
    en0: [{ family: 'IPv6', address: 'fe80::1', internal: false }, v4('192.168.1.23')], en5: [v4('10.0.0.5')],
  }), '192.168.1.23');
});

test('nätverket: Windows väljer Wi-Fi eller Ethernet, inte WSL, VirtualBox eller VPN', () => {
  assert.equal(pickLan({
    'vEthernet (WSL)': [v4('172.20.112.1')],
    'VirtualBox Host-Only Network': [v4('192.168.56.1')],
    'VMware Network Adapter VMnet8': [v4('192.168.137.1')],
    'Anslutning för Bluetooth-nätverk': [v4('192.168.44.1')],
    'Wi-Fi': [v4('192.168.0.17')],
    'Loopback Pseudo-Interface 1': [v4('127.0.0.1', true)],
  }), '192.168.0.17');
  assert.equal(pickLan({ 'NordLynx VPN': [v4('10.5.0.2')], Ethernet: [v4('10.0.0.12')] }), '10.0.0.12');
  assert.equal(pickLan({ 'Ethernet 2': [v4('192.168.2.4')], 'Wi-Fi': [v4('192.168.2.5')] }), '192.168.2.5');
  assert.equal(pickLan({ 'Trådlös nätverksanslutning': [v4('192.168.8.3')], 'Okänt kort': [v4('192.168.9.9')] }), '192.168.8.3');
});

test('nätverket: bara privata adresser, och inget hittat ger undefined', () => {
  assert.equal(pickLan({ en0: [v4('84.12.3.4')], 'Wi-Fi': [v4('169.254.10.2')] }), undefined);
  assert.equal(pickLan({}), undefined);
  assert.equal(pickLan({ Ethernet: [{ family: 4, address: '172.16.0.9', internal: false }] }), '172.16.0.9');
});

test('webbläsaren: open på Mac, start via cmd på Windows', () => {
  const url = 'http://localhost:3000/tv';
  assert.deepEqual(openCommand('darwin', url), ['open', [url], {}]);
  const [cmd, args, opts] = openCommand('win32', url);
  assert.equal(cmd, 'cmd.exe');
  assert.deepEqual(args, ['/d', '/s', '/c', `start "" "${url}"`]);
  assert.equal(opts.windowsVerbatimArguments, true);
  assert.equal(openCommand('linux', url), null);
});

test('skyddade mappar: Hämtade filer, Skrivbord och Dokument på Mac', () => {
  const home = '/Users/anna';
  assert.equal(protectedLocation('/Users/anna/Downloads/Fragekampen/Fragekampen', home, 'darwin'), 'Downloads');
  assert.equal(protectedLocation('/Users/anna/Desktop/Fragekampen/Fragekampen', home, 'darwin'), 'Desktop');
  assert.equal(protectedLocation('/Users/anna/Documents/spel/Fragekampen/Fragekampen', home, 'darwin'), 'Documents');
  // APFS skiljer oftast inte på stora och små bokstäver, och hemmappen kan sluta med /.
  assert.equal(protectedLocation('/Users/anna/downloads/Fragekampen/Fragekampen', '/Users/anna/', 'darwin'), 'Downloads');
});

test('skyddade mappar: Program, hemmappen och liknande namn ger null', () => {
  const home = '/Users/anna';
  assert.equal(protectedLocation('/Applications/Fragekampen/Fragekampen', home, 'darwin'), null);
  assert.equal(protectedLocation('/Users/anna/Applications/Fragekampen/Fragekampen', home, 'darwin'), null);
  assert.equal(protectedLocation('/Users/anna/Fragekampen/Fragekampen', home, 'darwin'), null);
  assert.equal(protectedLocation('/Users/anna/Downloads-gamla/Fragekampen/Fragekampen', home, 'darwin'), null);
  // En annan användares Downloads är inte vår.
  assert.equal(protectedLocation('/Users/annasara/Downloads/Fragekampen/Fragekampen', home, 'darwin'), null);
  assert.equal(protectedLocation('', home, 'darwin'), null);
});

test('skyddade mappar: App Translocation ger translocated', () => {
  const exe = '/private/var/folders/xy/abc123/T/AppTranslocation/1F2E3D4C-0000-1111-2222-333344445555/d/Fragekampen';
  assert.equal(protectedLocation(exe, '/Users/anna', 'darwin'), 'translocated');
  assert.equal(protectedLocation(exe, undefined, 'darwin'), 'translocated');
});

test('skyddade mappar: hemmapp med å, ä och ö, också i NFD', () => {
  const nfc = '/Users/Åsa Öberg'.normalize('NFC');
  const nfd = '/Users/Åsa Öberg'.normalize('NFD');
  assert.equal(protectedLocation(`${nfc}/Downloads/Fragekampen/Fragekampen`, nfc, 'darwin'), 'Downloads');
  assert.equal(protectedLocation(`${nfd}/Downloads/Fragekampen/Fragekampen`, nfc, 'darwin'), 'Downloads');
  assert.equal(protectedLocation(`${nfc}/Desktop/Fragekampen/Fragekampen`, nfd, 'darwin'), 'Desktop');
  assert.equal(protectedLocation(`${nfc}/Fragekampen/Fragekampen`, nfd, 'darwin'), null);
});

test('skyddade mappar: Windows ger alltid null', () => {
  assert.equal(protectedLocation('C:\\Users\\Anna\\Downloads\\Fragekampen\\Fragekampen.exe', 'C:\\Users\\Anna', 'win32'), null);
  assert.equal(protectedLocation('C:/Users/Anna/Downloads/Fragekampen/Fragekampen.exe', 'C:/Users/Anna', 'win32'), null);
  assert.equal(protectedLocation('/Users/anna/Downloads/Fragekampen/Fragekampen', '/Users/anna', 'win32'), null);
});

test('skyddade mappar: rådet är på svenska först och sedan engelska', () => {
  assert.equal(protectedLocationTip(null), null);
  const t = protectedLocationTip('Downloads');
  assert.match(t, /Flytta mappen Fragekampen till Appar/);
  assert.match(t, /Hämtade filer/);
  assert.match(t, /Move the Fragekampen folder to Applications/);
  assert.match(t, /Downloads folder/);
  assert.ok(t.indexOf('Tips:') < t.indexOf('Tip: Move'));
  assert.match(protectedLocationTip('Desktop'), /Skrivbord/);
  assert.match(protectedLocationTip('Documents'), /Dokument/);
  assert.match(protectedLocationTip('translocated'), /där den laddades ner/);
});

test('skyddade mappar: en skivavbild eller disk under /Volumes ger volume', () => {
  assert.equal(protectedLocation('/Volumes/Frågekampen/Fragekampen.app/Contents/MacOS/Fragekampen', '/Users/anna', 'darwin'), 'volume');
  assert.equal(protectedLocation('/volumes/USB/Fragekampen.app/Contents/MacOS/Fragekampen', '/Users/anna', 'darwin'), 'volume');
  // Translocation går före (en karantänmärkt app i en skivavbild körs från en slumpad kopia).
  assert.equal(protectedLocation('/private/var/folders/x/T/AppTranslocation/ABC/d/Fragekampen.app/Contents/MacOS/Fragekampen', '/Users/anna', 'darwin'), 'translocated');
  // I Appar: ingen ruta.
  assert.equal(protectedLocation('/Applications/Fragekampen.app/Contents/MacOS/Fragekampen', '/Users/anna', 'darwin'), null);
  assert.equal(protectedLocation('/Users/anna/Applications/Fragekampen.app/Contents/MacOS/Fragekampen', '/Users/anna', 'darwin'), null);
  assert.equal(protectedLocation('/Volumes/x/Fragekampen.exe', 'C:\\Users\\Anna', 'win32'), null);
  assert.match(protectedLocationTip('volume'), /skivavbilden/);
  assert.match(protectedLocationTip('volume'), /disk image/);
});

test('Mac-appen: appläget känns igen på appaketet, och FRAGEKAMPEN_APP bestämmer i stället', () => {
  const inApp = '/Applications/Fragekampen.app/Contents/MacOS/Fragekampen';
  assert.equal(appMode({ sea: true, execPath: inApp, env: {} }), true);
  assert.equal(appMode({ sea: true, execPath: '/Volumes/Frågekampen/Fragekampen.app/Contents/MacOS/Fragekampen', env: {} }), true);
  // Den lösa filen och node server.js är inte appen.
  assert.equal(appMode({ sea: true, execPath: '/Users/anna/Fragekampen/Fragekampen', env: {} }), false);
  assert.equal(appMode({ sea: false, execPath: '/opt/homebrew/bin/node', env: {} }), false);
  assert.equal(appMode({ sea: false, execPath: inApp, env: {} }), false);
  // Något annat i en mapp som heter .app räknas inte.
  assert.equal(appMode({ sea: true, execPath: '/Users/anna/x.app/Contents/MacOS/sub/Fragekampen', env: {} }), false);
  assert.equal(appMode({ sea: true, execPath: 'C:\\Fragekampen\\Fragekampen.exe', env: {} }), false);
  // Testerna: 1 slår på, 0 slår av. Annat räknas inte.
  assert.equal(appMode({ sea: false, execPath: '/usr/bin/node', env: { FRAGEKAMPEN_APP: '1' } }), true);
  assert.equal(appMode({ sea: true, execPath: inApp, env: { FRAGEKAMPEN_APP: '0' } }), false);
  assert.equal(appMode({ sea: true, execPath: inApp, env: { FRAGEKAMPEN_APP: 'nej' } }), true);
  assert.equal(appMode({ sea: false, execPath: '/usr/bin/node', env: { FRAGEKAMPEN_APP: 'ja' } }), false);
});

test('Mac-appen: rutan om att flytta appen, svenska först', () => {
  assert.equal(moveAppDialog(null), null);
  assert.equal(moveAppDialog('Downloads'), null);
  for (const kind of ['volume', 'translocated']) {
    const d = moveAppDialog(kind);
    assert.match(d.text, /Flytta den till Appar först/);
    assert.match(d.text, /Program på äldre Mac/);
    assert.match(d.text, /Move it to Applications first/);
    assert.ok(d.text.indexOf('Appar') < d.text.indexOf('Applications'));
    assert.deepEqual(d.buttons, [MOVE_QUIT, MOVE_GO_ON]);
    assert.equal(d.default, MOVE_QUIT);
  }
  assert.match(moveAppDialog('volume').text, /skivavbilden/);
  assert.match(moveAppDialog('translocated').text, /där den laddades ner/);
});

test('Mac-appen: osascript får texten som argument, aldrig som kod', () => {
  const text = 'Fel i "filen" \\ end run\n" & do shell script "rm -rf ~" & "';
  const a = dialogArgs({ text, buttons: ['Nej', 'Ja'], default: 'Nej' });
  const sep = a.indexOf('--');
  assert.deepEqual(a.slice(sep + 1), [text, 'Nej', 'Ja']);
  const code = a.slice(0, sep).filter((x, i) => i % 2 === 1).join('\n');
  assert.ok(!code.includes(text) && !code.includes('rm -rf'));
  assert.match(code, /display dialog \(item 1 of argv\)/);
  assert.match(code, /buttons \{item 2 of argv, item 3 of argv\} default button \(item 2 of argv\)/);
  assert.ok(a.slice(0, sep).every((x, i) => (i % 2 === 0 ? x === '-e' : true)));
  // En knapp, OK förvald, stoppikon.
  assert.match(dialogArgs({ text: 'x', icon: 'stop' }).join(' '), /buttons \{item 2 of argv\} default button \(item 2 of argv\) with icon stop/);
  assert.equal(dialogAnswer('button returned:Fortsätt ändå / Continue anyway\n'), MOVE_GO_ON);
  assert.equal(dialogAnswer(''), null);
  assert.equal(dialogAnswer(undefined), null);
});

test('Mac-appen: känner igen Frågekampen på porten', () => {
  const tv = '<!DOCTYPE html>\n<html lang="sv"><head><meta charset="utf-8"><title>Frågekampen</title></head><body class="tv"><script src="/common.js"></script><script src="/tv.js"></script></body></html>';
  assert.equal(isOurServer(200, tv), true);
  assert.equal(isOurServer(403, 'TV-vyn öppnas bara på datorn som kör spelet.'), false);
  assert.equal(isOurServer(200, '<title>Något annat</title>'), false);
  assert.equal(isOurServer(200, '<title>Frågekampen</title>'), false);
  assert.equal(isOurServer(404, tv), false);
  assert.equal(isOurServer(200, null), false);
  // Den riktiga TV-sidan.
  const real = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'tv.html'), 'utf8');
  assert.equal(isOurServer(200, real), true);
});

test('Mac-appen: loggen flyttas när den blivit för stor', () => {
  assert.equal(LOG_MAX, 1024 * 1024);
  assert.equal(shouldRotate(NaN), false);
  assert.equal(shouldRotate(0), false);
  assert.equal(shouldRotate(LOG_MAX), false);
  assert.equal(shouldRotate(LOG_MAX + 1), true);
  assert.equal(shouldRotate(11, 10), true);
});

test('Mac-appen: tiderna för att stänga av sig själv, och testernas env', () => {
  assert.equal(IDLE_TV_MS, 15 * 60 * 1000);
  assert.equal(IDLE_ACTIVITY_MS, 3 * 60 * 60 * 1000);
  assert.deepEqual(idleLimits({}), { tvMs: IDLE_TV_MS, activityMs: IDLE_ACTIVITY_MS, graceMs: AWAKE_GRACE_MS });
  assert.deepEqual(idleLimits({ FRAGEKAMPEN_IDLE_TV_MS: '1500', FRAGEKAMPEN_IDLE_ACTIVITY_MS: '4000' }), { tvMs: 1500, activityMs: 4000, graceMs: AWAKE_GRACE_MS });
  for (const bad of ['0', '-5', '1e3', 'abc', '', ' 100', '1.5', '99999999999']) assert.equal(idleLimits({ FRAGEKAMPEN_IDLE_TV_MS: bad }).tvMs, IDLE_TV_MS, bad);
});

test('Mac-appen: stänger av en kvart efter att sista TV-sidan stängts, aldrig med en TV ansluten', () => {
  const base = { tvMs: 1000, activityMs: 100000, graceMs: 100 };
  // TV ansluten, länge sedan någon TV stängdes: inget (tvGoneAt är null då).
  assert.deepEqual(idleAction({ ...base, now: 50000, tvCount: 1, tvGoneAt: null, lastActivity: 49000 }), { awake: true, quit: null });
  // TV:n stängd nyss: caffeinate får vara kvar en kort stund, sedan släpper den.
  assert.deepEqual(idleAction({ ...base, now: 10050, tvCount: 0, tvGoneAt: 10000, lastActivity: 10000 }), { awake: true, quit: null });
  assert.deepEqual(idleAction({ ...base, now: 10100, tvCount: 0, tvGoneAt: 10000, lastActivity: 10000 }), { awake: false, quit: null });
  assert.deepEqual(idleAction({ ...base, now: 10999, tvCount: 0, tvGoneAt: 10000, lastActivity: 10000 }), { awake: false, quit: null });
  // Precis gränsen: av.
  assert.deepEqual(idleAction({ ...base, now: 11000, tvCount: 0, tvGoneAt: 10000, lastActivity: 10900 }), { awake: false, quit: 'no-tv' });
  // Ansluten igen inom tiden: tvGoneAt blir null, och inget händer.
  assert.equal(idleAction({ ...base, now: 99999, tvCount: 2, tvGoneAt: null, lastActivity: 99000 }).quit, null);
  // Före första TV-sidan: ingen caffeinate, men avstängningen räknas från start.
  assert.deepEqual(idleAction({ ...base, now: 10050, tvCount: 0, tvGoneAt: 10000, lastActivity: 10000, tvEver: false }), { awake: false, quit: null });
  assert.deepEqual(idleAction({ ...base, now: 11000, tvCount: 0, tvGoneAt: 10000, lastActivity: 10000, tvEver: false }), { awake: false, quit: 'no-tv' });
  // Utan tvGoneAt (okänt) stängs inget av för att TV saknas.
  assert.equal(idleAction({ ...base, now: 99999, tvCount: 0, tvGoneAt: null, lastActivity: 99000 }).quit, null);
});

test('Mac-appen: stänger av efter tre timmar utan spel, också med TV:n öppen', () => {
  const H = IDLE_ACTIVITY_MS;
  assert.deepEqual(idleAction({ now: H - 1, tvCount: 1, tvGoneAt: null, lastActivity: 0 }), { awake: true, quit: null });
  assert.deepEqual(idleAction({ now: H, tvCount: 1, tvGoneAt: null, lastActivity: 0 }), { awake: true, quit: 'no-activity' });
  // Standardtiderna: en TV som stängdes för 14 minuter sedan stänger inte av.
  assert.equal(idleAction({ now: 14 * 60000, tvCount: 0, tvGoneAt: 0, lastActivity: 0 }).quit, null);
  assert.equal(idleAction({ now: 15 * 60000, tvCount: 0, tvGoneAt: 0, lastActivity: 0 }).quit, 'no-tv');
});
