'use strict';
// The data folder, a custom questions.js, the network adapter and the browser, for macOS and Windows. Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { dataPaths, expandHome, parseArgs, questionsSource, pickLan, openCommand, protectedLocation, protectedLocationTip,
  appMode, idleLimits, idleAction, IDLE_TV_MS, IDLE_ACTIVITY_MS, AWAKE_GRACE_MS, moveAppDialog, dialogArgs, dialogAnswer, isOurServer, shouldRotate, LOG_MAX, MOVE_QUIT, MOVE_GO_ON,
  MOVE_DO, BUNDLE_ID, appBundle, appsDirFor, plistBundleId, imageMounted, trashName, movePlan, moveRefusedDialog, moveFailedDialog, MOVE_FAIL, testDialogAnswer, parseSeed, SEED_MAX } = require('../platform.js');

test('data folder: node server.js uses the project folder as before', () => {
  const p = dataPaths({ sea: false, home: '/Users/anna', projectDir: '/kod/fragekampen', env: {}, platform: 'darwin' });
  assert.deepEqual(p, {
    dir: '/kod/fragekampen', own: false, state: '/kod/fragekampen/state.json', history: '/kod/fragekampen/history.json',
    egna: '/kod/fragekampen/bank/egna.json', saved: '/kod/fragekampen/saved-boards.json', log: '/kod/fragekampen/fragekampen.log', override: null,
  });
});

test('data folder: the packaged app saves in ~/Frågekampen on Mac', () => {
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

test('data folder: Windows gets paths with \\', () => {
  const p = dataPaths({ sea: true, home: 'C:\\Users\\Anna', projectDir: 'C:\\fragekampen-inbyggd', env: {}, platform: 'win32' });
  assert.equal(p.dir, 'C:\\Users\\Anna\\Frågekampen');
  assert.equal(p.egna, 'C:\\Users\\Anna\\Frågekampen\\bank\\egna.json');
  assert.equal(p.override, 'C:\\Users\\Anna\\Frågekampen\\questions.js');
});

test('data folder: the environment variables win, in both modes', () => {
  const env = { STATE_FILE: '/tmp/s.json', HISTORY_FILE: '/tmp/h.json', EGNA_FILE: '/tmp/e.json', SAVED_FILE: '/tmp/sb.json' };
  for (const sea of [false, true]) {
    const p = dataPaths({ sea, home: '/Users/anna', projectDir: '/kod/fk', env, platform: 'darwin' });
    assert.equal(p.state, '/tmp/s.json');
    assert.equal(p.history, '/tmp/h.json');
    assert.equal(p.egna, '/tmp/e.json');
    assert.equal(p.saved, '/tmp/sb.json');
  }
  // Only one of them: the others follow the data folder.
  const p = dataPaths({ sea: true, home: '/Users/anna', projectDir: '/x', env: { STATE_FILE: '/tmp/s.json' }, platform: 'darwin' });
  assert.equal(p.state, '/tmp/s.json');
  assert.equal(p.history, '/Users/anna/Frågekampen/history.json');
  assert.equal(p.saved, '/Users/anna/Frågekampen/saved-boards.json');
});

test('data folder: FRAGEKAMPEN_HOME gives node server.js the same folder as the packaged app', () => {
  const sea = dataPaths({ sea: true, home: '/Users/anna', projectDir: '/fragekampen-inbyggd', env: {}, platform: 'darwin' });
  const src = dataPaths({ sea: false, home: '/Users/anna', projectDir: '/opt/homebrew/Cellar/fragekampen/1.0.1/libexec', env: { FRAGEKAMPEN_HOME: '/Users/anna/Frågekampen' }, platform: 'darwin' });
  assert.deepEqual(src, sea);
  assert.equal(src.own, true);
  assert.equal(src.override, '/Users/anna/Frågekampen/questions.js');
});

test('data folder: --data-dir wins over FRAGEKAMPEN_HOME, and ~ becomes the home folder', () => {
  const env = { FRAGEKAMPEN_HOME: '/srv/fk' };
  assert.equal(dataPaths({ sea: false, home: '/Users/anna', projectDir: '/kod/fk', env, platform: 'darwin' }).dir, '/srv/fk');
  const p = dataPaths({ sea: false, home: '/Users/anna', projectDir: '/kod/fk', env, platform: 'darwin', dataDir: '~/Spel/fk/' });
  assert.equal(p.dir, '/Users/anna/Spel/fk');
  assert.equal(p.egna, '/Users/anna/Spel/fk/bank/egna.json');
  assert.equal(dataPaths({ sea: true, home: '/Users/anna', projectDir: '/x', env: { FRAGEKAMPEN_HOME: '~' }, platform: 'darwin' }).dir, '/Users/anna');
  // An empty variable doesn't count.
  assert.equal(dataPaths({ sea: false, home: '/Users/anna', projectDir: '/kod/fk', env: { FRAGEKAMPEN_HOME: '' }, platform: 'darwin' }).own, false);
  // STATE_FILE and the others still take precedence.
  assert.equal(dataPaths({ sea: false, home: '/h', projectDir: '/p', env: { FRAGEKAMPEN_HOME: '/d', STATE_FILE: '/tmp/s.json' }, platform: 'darwin' }).state, '/tmp/s.json');
});

test('data folder: FRAGEKAMPEN_HOME on Windows', () => {
  const p = dataPaths({ sea: false, home: 'C:\\Users\\Anna', projectDir: 'C:\\fk', env: { FRAGEKAMPEN_HOME: '~\\Spel' }, platform: 'win32' });
  assert.equal(p.dir, 'C:\\Users\\Anna\\Spel');
  assert.equal(p.state, 'C:\\Users\\Anna\\Spel\\state.json');
  assert.equal(expandHome('~x', 'C:\\Users\\Anna'), '~x');
});

test('flags: --check, --data-dir and errors', () => {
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

test('questions.js: a file in the data folder wins over the built-in one', () => {
  const builtIn = '/fragekampen-inbyggd/questions.js', override = '/Users/anna/Frågekampen/questions.js';
  assert.deepEqual(questionsSource({ override, builtIn, exists: (f) => f === override }), { file: override, custom: true });
  assert.deepEqual(questionsSource({ override, builtIn, exists: () => false }), { file: builtIn, custom: false });
  // With node server.js there is no such file to look for.
  let asked = false;
  assert.deepEqual(questionsSource({ override: null, builtIn, exists: () => { asked = true; return true; } }), { file: builtIn, custom: false });
  assert.equal(asked, false);
});

const v4 = (address, internal = false) => ({ family: 'IPv4', address, internal });
test('network: Mac picks en0 and skips VPN and virtual adapters', () => {
  assert.equal(pickLan({
    lo0: [v4('127.0.0.1', true)], utun3: [v4('10.8.0.2')], bridge100: [v4('192.168.64.1')],
    en0: [{ family: 'IPv6', address: 'fe80::1', internal: false }, v4('192.168.1.23')], en5: [v4('10.0.0.5')],
  }), '192.168.1.23');
});

test('network: Windows picks Wi-Fi or Ethernet, not WSL, VirtualBox or VPN', () => {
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

test('network: only private addresses, and nothing found gives undefined', () => {
  assert.equal(pickLan({ en0: [v4('84.12.3.4')], 'Wi-Fi': [v4('169.254.10.2')] }), undefined);
  assert.equal(pickLan({}), undefined);
  assert.equal(pickLan({ Ethernet: [{ family: 4, address: '172.16.0.9', internal: false }] }), '172.16.0.9');
});

test('browser: open on Mac, start through cmd on Windows', () => {
  const url = 'http://localhost:3000/tv';
  assert.deepEqual(openCommand('darwin', url), ['open', [url], {}]);
  const [cmd, args, opts] = openCommand('win32', url);
  assert.equal(cmd, 'cmd.exe');
  assert.deepEqual(args, ['/d', '/s', '/c', `start "" "${url}"`]);
  assert.equal(opts.windowsVerbatimArguments, true);
  assert.equal(openCommand('linux', url), null);
});

test('protected folders: Downloads, Desktop and Documents on Mac', () => {
  const home = '/Users/anna';
  assert.equal(protectedLocation('/Users/anna/Downloads/Fragekampen/Fragekampen', home, 'darwin'), 'Downloads');
  assert.equal(protectedLocation('/Users/anna/Desktop/Fragekampen/Fragekampen', home, 'darwin'), 'Desktop');
  assert.equal(protectedLocation('/Users/anna/Documents/spel/Fragekampen/Fragekampen', home, 'darwin'), 'Documents');
  // APFS usually doesn't distinguish upper and lower case, and the home folder may end with /.
  assert.equal(protectedLocation('/Users/anna/downloads/Fragekampen/Fragekampen', '/Users/anna/', 'darwin'), 'Downloads');
});

test('protected folders: Applications, the home folder and similar names give null', () => {
  const home = '/Users/anna';
  assert.equal(protectedLocation('/Applications/Fragekampen/Fragekampen', home, 'darwin'), null);
  assert.equal(protectedLocation('/Users/anna/Applications/Fragekampen/Fragekampen', home, 'darwin'), null);
  assert.equal(protectedLocation('/Users/anna/Fragekampen/Fragekampen', home, 'darwin'), null);
  assert.equal(protectedLocation('/Users/anna/Downloads-gamla/Fragekampen/Fragekampen', home, 'darwin'), null);
  // Another user's Downloads isn't ours.
  assert.equal(protectedLocation('/Users/annasara/Downloads/Fragekampen/Fragekampen', home, 'darwin'), null);
  assert.equal(protectedLocation('', home, 'darwin'), null);
});

test('protected folders: App Translocation gives translocated', () => {
  const exe = '/private/var/folders/xy/abc123/T/AppTranslocation/1F2E3D4C-0000-1111-2222-333344445555/d/Fragekampen';
  assert.equal(protectedLocation(exe, '/Users/anna', 'darwin'), 'translocated');
  assert.equal(protectedLocation(exe, undefined, 'darwin'), 'translocated');
});

test('protected folders: a home folder with å, ä and ö, also in NFD', () => {
  const nfc = '/Users/Åsa Öberg'.normalize('NFC');
  const nfd = '/Users/Åsa Öberg'.normalize('NFD');
  assert.equal(protectedLocation(`${nfc}/Downloads/Fragekampen/Fragekampen`, nfc, 'darwin'), 'Downloads');
  assert.equal(protectedLocation(`${nfd}/Downloads/Fragekampen/Fragekampen`, nfc, 'darwin'), 'Downloads');
  assert.equal(protectedLocation(`${nfc}/Desktop/Fragekampen/Fragekampen`, nfd, 'darwin'), 'Desktop');
  assert.equal(protectedLocation(`${nfc}/Fragekampen/Fragekampen`, nfd, 'darwin'), null);
});

test('protected folders: Windows always gives null', () => {
  assert.equal(protectedLocation('C:\\Users\\Anna\\Downloads\\Fragekampen\\Fragekampen.exe', 'C:\\Users\\Anna', 'win32'), null);
  assert.equal(protectedLocation('C:/Users/Anna/Downloads/Fragekampen/Fragekampen.exe', 'C:/Users/Anna', 'win32'), null);
  assert.equal(protectedLocation('/Users/anna/Downloads/Fragekampen/Fragekampen', '/Users/anna', 'win32'), null);
});

test('protected folders: the advice is in Swedish first, then English', () => {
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

test('protected folders: a disk image or disk under /Volumes gives volume', () => {
  assert.equal(protectedLocation('/Volumes/Frågekampen/Fragekampen.app/Contents/MacOS/Fragekampen', '/Users/anna', 'darwin'), 'volume');
  assert.equal(protectedLocation('/volumes/USB/Fragekampen.app/Contents/MacOS/Fragekampen', '/Users/anna', 'darwin'), 'volume');
  // Translocation comes first (a quarantined app in a disk image runs from a random copy).
  assert.equal(protectedLocation('/private/var/folders/x/T/AppTranslocation/ABC/d/Fragekampen.app/Contents/MacOS/Fragekampen', '/Users/anna', 'darwin'), 'translocated');
  // In Applications: no dialog.
  assert.equal(protectedLocation('/Applications/Fragekampen.app/Contents/MacOS/Fragekampen', '/Users/anna', 'darwin'), null);
  assert.equal(protectedLocation('/Users/anna/Applications/Fragekampen.app/Contents/MacOS/Fragekampen', '/Users/anna', 'darwin'), null);
  assert.equal(protectedLocation('/Volumes/x/Fragekampen.exe', 'C:\\Users\\Anna', 'win32'), null);
  assert.match(protectedLocationTip('volume'), /skivavbilden/);
  assert.match(protectedLocationTip('volume'), /disk image/);
});

test('Mac app: app mode is recognised from the bundle, and FRAGEKAMPEN_APP overrides it', () => {
  const inApp = '/Applications/Fragekampen.app/Contents/MacOS/Fragekampen';
  assert.equal(appMode({ sea: true, execPath: inApp, env: {} }), true);
  assert.equal(appMode({ sea: true, execPath: '/Volumes/Frågekampen/Fragekampen.app/Contents/MacOS/Fragekampen', env: {} }), true);
  // The standalone file and node server.js aren't the app.
  assert.equal(appMode({ sea: true, execPath: '/Users/anna/Fragekampen/Fragekampen', env: {} }), false);
  assert.equal(appMode({ sea: false, execPath: '/opt/homebrew/bin/node', env: {} }), false);
  assert.equal(appMode({ sea: false, execPath: inApp, env: {} }), false);
  // Something else in a folder named .app doesn't count.
  assert.equal(appMode({ sea: true, execPath: '/Users/anna/x.app/Contents/MacOS/sub/Fragekampen', env: {} }), false);
  assert.equal(appMode({ sea: true, execPath: 'C:\\Fragekampen\\Fragekampen.exe', env: {} }), false);
  // The tests: 1 turns on, 0 turns off. Anything else doesn't count.
  assert.equal(appMode({ sea: false, execPath: '/usr/bin/node', env: { FRAGEKAMPEN_APP: '1' } }), true);
  assert.equal(appMode({ sea: true, execPath: inApp, env: { FRAGEKAMPEN_APP: '0' } }), false);
  assert.equal(appMode({ sea: true, execPath: inApp, env: { FRAGEKAMPEN_APP: 'nej' } }), true);
  assert.equal(appMode({ sea: false, execPath: '/usr/bin/node', env: { FRAGEKAMPEN_APP: 'ja' } }), false);
});

test('Mac app: the move-the-app dialog, Swedish first, three buttons and Move as default', () => {
  assert.equal(moveAppDialog(null), null);
  assert.equal(moveAppDialog('nej'), null);
  for (const kind of ['volume', 'translocated', 'Downloads', 'Desktop', 'Documents']) {
    const d = moveAppDialog(kind);
    assert.match(d.text, /Välj Flytta till Appar, så kopierar Frågekampen sig själv till Appar \(heter Program på äldre Mac\) och startar därifrån\./);
    assert.match(d.text, /Choose Move to Applications, and Frågekampen copies itself to Applications and starts from there\./);
    assert.match(d.text, /Sedan öppnar du Frågekampen från Appar eller Launchpad\./);
    assert.match(d.text, /After that, open Frågekampen from Applications or Launchpad\./);
    assert.ok(d.text.indexOf('Appar') < d.text.indexOf('Applications'));
    assert.deepEqual(d.buttons, [MOVE_QUIT, MOVE_GO_ON, MOVE_DO]);
    assert.equal(d.default, MOVE_DO);
  }
  assert.match(moveAppDialog('volume').text, /^Frågekampen körs direkt från skivavbilden\./);
  assert.match(moveAppDialog('translocated').text, /där den laddades ner/);
  assert.match(moveAppDialog('Downloads').text, /^Frågekampen ligger i mappen Hämtade filer\./);
  assert.match(moveAppDialog('Desktop').text, /Frågekampen is in your Desktop folder\./);
  // The Trash is only mentioned when the original is thrown away (not from a disk image).
  assert.match(moveAppDialog('Downloads').text, /Den gamla kopian läggs i papperskorgen\..*\n[\s\S]*The old copy goes in the Trash\./);
  assert.doesNotMatch(moveAppDialog('volume').text, /papperskorgen|Trash/);
  assert.doesNotMatch(moveAppDialog('translocated').text, /papperskorgen|Trash/);
  // Applications in the home folder when /Applications isn't writable.
  const plan = movePlan({ kind: 'volume', source: '/Volumes/Frågekampen/Fragekampen.app', apps: { dir: '/Users/anna/Applications', where: 'home' } });
  assert.match(moveAppDialog('volume', plan).text, /till mappen Appar i din hemmapp och startar/);
  assert.match(moveAppDialog('volume', plan).text, /to the Applications folder in your home folder and starts/);
  assert.equal(MOVE_DO, 'Flytta till Appar / Move to Applications');
});

const home = '/Users/anna';
const sysApps = appsDirFor({ systemWritable: true, home });
test('move the app: the bundle and the Applications folder', () => {
  assert.equal(appBundle('/Volumes/Frågekampen/Fragekampen.app/Contents/MacOS/Fragekampen'), '/Volumes/Frågekampen/Fragekampen.app');
  assert.equal(appBundle('/a.app/b/Fragekampen.app/Contents/MacOS/Fragekampen'), '/a.app/b/Fragekampen.app');
  assert.equal(appBundle('/opt/homebrew/bin/node'), null);
  assert.equal(appBundle('/x/Fragekampen.app/Contents/MacOS/sub/Fragekampen'), null);
  assert.equal(appBundle('relativ/Fragekampen.app/Contents/MacOS/Fragekampen'), null);
  assert.equal(appBundle(undefined), null);
  assert.deepEqual(sysApps, { dir: '/Applications', where: 'system' });
  assert.deepEqual(appsDirFor({ systemWritable: false, home }), { dir: '/Users/anna/Applications', where: 'home' });
  assert.deepEqual(appsDirFor({ override: '/tmp/x/Appar/', systemWritable: true, home }), { dir: '/tmp/x/Appar', where: 'custom' });
  // Only an absolute path counts.
  for (const bad of ['', 'relativ', '~/Appar', '/a\0b', 5]) assert.equal(appsDirFor({ override: bad, systemWritable: true, home }).where, 'system', String(bad));
  assert.equal(BUNDLE_ID, 'io.github.danielhallbro.fragekampen');
  // The same id as Info.plist in build.js.
  const build = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'tools', 'build.js'), 'utf8');
  assert.ok(build.includes(`const BUNDLE_ID = '${BUNDLE_ID}';`));
});

test('move the app: from the disk image to /Applications, nothing is thrown away, the image can be ejected', () => {
  const p = movePlan({ kind: 'volume', source: '/Volumes/Frågekampen/Fragekampen.app', apps: sysApps, idAt: () => undefined });
  assert.deepEqual(p, { kind: 'volume', source: '/Volumes/Frågekampen/Fragekampen.app', name: 'Fragekampen.app', target: '/Applications/Fragekampen.app', apps: sysApps, action: 'copy', trash: false, volume: '/Volumes/Frågekampen' });
  // An app deeper inside a disk: only the volume itself.
  assert.equal(movePlan({ kind: 'volume', source: '/Volumes/USB/spel/Fragekampen.app', apps: sysApps }).volume, '/Volumes/USB');
});

test('move the app: translocated is copied as is, the original is unknown and left alone', () => {
  const src = '/private/var/folders/ab/T/AppTranslocation/1234-ABCD/d/Fragekampen.app';
  const p = movePlan({ kind: 'translocated', source: src, apps: sysApps, idAt: () => undefined });
  assert.equal(p.source, src);
  assert.equal(p.target, '/Applications/Fragekampen.app');
  assert.equal(p.action, 'copy');
  assert.equal(p.trash, false);
  assert.equal(p.volume, null);
});

test('move the app: from Downloads, Desktop and Documents the original is thrown away afterwards', () => {
  for (const dir of ['Downloads', 'Desktop', 'Documents']) {
    const p = movePlan({ kind: dir, source: `/Users/anna/${dir}/Fragekampen.app`, apps: sysApps, idAt: () => undefined });
    assert.equal(p.trash, true, dir);
    assert.equal(p.volume, null);
    assert.equal(p.target, '/Applications/Fragekampen.app');
  }
});

test("move the app: /Applications is not writable, then the home folder's Applications", () => {
  const apps = appsDirFor({ systemWritable: false, home });
  const p = movePlan({ kind: 'Downloads', source: '/Users/anna/Downloads/Fragekampen.app', apps, idAt: () => undefined });
  assert.equal(p.target, '/Users/anna/Applications/Fragekampen.app');
  assert.equal(p.apps.where, 'home');
});

test('move the app: an older Frågekampen is replaced, another app with the same name is left alone', () => {
  const seen = [];
  const at = (id) => (t) => { seen.push(t); return id; };
  assert.equal(movePlan({ kind: 'volume', source: '/Volumes/F/Fragekampen.app', apps: sysApps, idAt: at(BUNDLE_ID) }).action, 'replace');
  assert.deepEqual(seen, ['/Applications/Fragekampen.app']);
  assert.equal(movePlan({ kind: 'volume', source: '/Volumes/F/Fragekampen.app', apps: sysApps, idAt: at('com.example.fragekampen') }).action, 'refuse');
  // Unknown id (binary plist, a file, a symlink): left alone too.
  assert.equal(movePlan({ kind: 'volume', source: '/Volumes/F/Fragekampen.app', apps: sysApps, idAt: at(null) }).action, 'refuse');
  assert.equal(movePlan({ kind: 'volume', source: '/Volumes/F/Fragekampen.app', apps: sysApps, idAt: at('') }).action, 'refuse');
  // An id that only resembles ours.
  assert.equal(movePlan({ kind: 'volume', source: '/Volumes/F/Fragekampen.app', apps: sysApps, idAt: at(`${BUNDLE_ID}.x`) }).action, 'refuse');
  const r = moveRefusedDialog(movePlan({ kind: 'volume', source: '/Volumes/F/Fragekampen.app', apps: sysApps, idAt: at(null) }));
  assert.equal(r.text, 'Det finns redan en annan app som heter Fragekampen.app i Appar (heter Program på äldre Mac). Frågekampen rör den inte och startar härifrån i stället.\n\n'
    + 'There is already a different app called Fragekampen.app in Applications. Frågekampen leaves it alone and starts from here instead.');
});

test('move the app: if it is already in Applications, no dialog is shown', () => {
  const exe = '/Applications/Fragekampen.app/Contents/MacOS/Fragekampen';
  assert.equal(protectedLocation(exe, home, 'darwin'), null);
  assert.equal(movePlan({ kind: null, source: appBundle(exe), apps: sysApps }), null);
  // The same location as the target (e.g. the test folder), also with different case and NFD.
  const apps = { dir: '/Users/anna/Downloads/Appar', where: 'custom' };
  assert.equal(movePlan({ kind: 'Downloads', source: '/Users/anna/Downloads/Appar/Fragekampen.app', apps }), null);
  assert.equal(movePlan({ kind: 'Downloads', source: '/users/anna/downloads/appar/fragekampen.app', apps }), null);
  // No app bundle (node server.js): no dialog.
  assert.equal(movePlan({ kind: 'volume', source: appBundle('/Volumes/x/node'), apps: sysApps }), null);
  assert.equal(movePlan({ kind: 'volume', source: '/Volumes/F/Fragekampen.app', apps: null }), null);
});

test('move the app: paths with å, ä, ö and spaces (NFC and NFD)', () => {
  const nfdHome = '/Users/Åsa Öberg'.normalize('NFD');
  const exe = `${nfdHome}/Desktop/Spel för jul/Frågekampen kopia.app/Contents/MacOS/Fragekampen`;
  const kind = protectedLocation(exe, '/Users/Åsa Öberg'.normalize('NFC'), 'darwin');
  assert.equal(kind, 'Desktop');
  const apps = appsDirFor({ systemWritable: false, home: nfdHome });
  const p = movePlan({ kind, source: appBundle(exe), apps, idAt: () => undefined });
  assert.equal(p.name, 'Frågekampen kopia.app');
  assert.equal(p.target, `${nfdHome}/Applications/Frågekampen kopia.app`);
  assert.equal(p.trash, true);
  assert.equal(movePlan({ kind: 'volume', source: '/Volumes/Frågekampen 1/Fragekampen.app', apps: sysApps }).volume, '/Volumes/Frågekampen 1');
  // The same location in NFC and NFD: no dialog.
  assert.equal(movePlan({ kind: 'Desktop', source: `${nfdHome}/Desktop/Fragekampen.app`, apps: { dir: `${'/Users/Åsa Öberg'.normalize('NFC')}/Desktop`, where: 'custom' } }), null);
});

test('move the app: Info.plist, hdiutil and the Trash', () => {
  const plist = `<?xml version="1.0"?>\n<plist version="1.0"><dict>\n  <key>CFBundleName</key>\n  <string>Frågekampen</string>\n  <key>CFBundleIdentifier</key>\n  <string>${BUNDLE_ID}</string>\n</dict></plist>`;
  assert.equal(plistBundleId(plist), BUNDLE_ID);
  assert.equal(plistBundleId('<key>CFBundleIdentifier</key><string>a&amp;b</string>'), 'a&b');
  assert.equal(plistBundleId('bplist00\u0000\u0001'), null);
  assert.equal(plistBundleId(''), null);
  assert.equal(plistBundleId(undefined), null);
  const info = '<plist><dict><key>images</key><array><dict><key>system-entities</key><array><dict><key>mount-point</key>\n<string>/Volumes/Fr&#229;gekampen</string></dict></array></dict></array></dict></plist>';
  assert.equal(imageMounted(info, '/Volumes/Frågekampen'), true);
  assert.equal(imageMounted(info, '/Volumes/Frågekampen'.normalize('NFD')), true);
  assert.equal(imageMounted(info, '/Volumes/USB'), false);
  assert.equal(imageMounted(info, '/Volumes/Frågekampen 1'), false);
  assert.equal(imageMounted(info, null), false);
  assert.equal(imageMounted('', '/Volumes/Frågekampen'), false);
  const taken = new Set(['Fragekampen.app', 'Fragekampen 2.app']);
  assert.equal(trashName('Fragekampen.app', (n) => taken.has(n)), 'Fragekampen 3.app');
  assert.equal(trashName('Fragekampen.app', () => false), 'Fragekampen.app');
  assert.match(trashName('Fragekampen.app', () => true), /^Fragekampen \d+\.app$/);
});

test("move the app: the error dialog in both languages, and the tests' answers", () => {
  assert.equal(moveFailedDialog('signature').text,
    'Det gick inte att flytta appen: kopian blev inte hel (signaturen stämmer inte). Frågekampen startar härifrån i stället. Du kan också dra Frågekampen till Appar själv.\n\n'
    + 'Could not move the app: the copy is not complete (its signature does not match). Frågekampen starts from here instead. You can also drag Frågekampen to Applications yourself.');
  for (const step of Object.keys(MOVE_FAIL)) {
    const t = moveFailedDialog(step).text;
    assert.match(t, /^Det gick inte att flytta appen: .+\. Frågekampen startar härifrån i stället\./);
    assert.match(t, /Could not move the app: .+\. Frågekampen starts from here instead\./);
  }
  assert.equal(moveFailedDialog('okänt').text, moveFailedDialog('copy').text);
  const d = moveAppDialog('volume');
  assert.equal(testDialogAnswer('move', d), MOVE_DO);
  assert.equal(testDialogAnswer('continue', d), MOVE_GO_ON);
  assert.equal(testDialogAnswer('quit', d), MOVE_QUIT);
  assert.equal(testDialogAnswer('annat', d), MOVE_DO);
  assert.equal(testDialogAnswer('move', { text: 'x', buttons: ['OK'] }), 'OK');
  assert.equal(testDialogAnswer('move', { text: 'x' }), 'OK');
});

test('Mac app: osascript gets the text as an argument, never as code', () => {
  const text = 'Fel i "filen" \\ end run\n" & do shell script "rm -rf ~" & "';
  const a = dialogArgs({ text, buttons: ['Nej', 'Ja'], default: 'Nej' });
  const sep = a.indexOf('--');
  assert.deepEqual(a.slice(sep + 1), [text, 'Nej', 'Ja']);
  const code = a.slice(0, sep).filter((x, i) => i % 2 === 1).join('\n');
  assert.ok(!code.includes(text) && !code.includes('rm -rf'));
  assert.match(code, /display dialog \(item 1 of argv\)/);
  assert.match(code, /buttons \{item 2 of argv, item 3 of argv\} default button \(item 2 of argv\)/);
  assert.ok(a.slice(0, sep).every((x, i) => (i % 2 === 0 ? x === '-e' : true)));
  // One button, OK as default, stop icon.
  assert.match(dialogArgs({ text: 'x', icon: 'stop' }).join(' '), /buttons \{item 2 of argv\} default button \(item 2 of argv\) with icon stop/);
  assert.equal(dialogAnswer('button returned:Fortsätt ändå / Continue anyway\n'), MOVE_GO_ON);
  assert.equal(dialogAnswer(''), null);
  assert.equal(dialogAnswer(undefined), null);
});

test('Mac app: recognises Frågekampen on the port', () => {
  const tv = '<!DOCTYPE html>\n<html lang="sv"><head><meta charset="utf-8"><title>Frågekampen</title></head><body class="tv"><script src="/common.js"></script><script src="/tv.js"></script></body></html>';
  assert.equal(isOurServer(200, tv), true);
  assert.equal(isOurServer(403, 'TV-vyn öppnas bara på datorn som kör spelet.'), false);
  assert.equal(isOurServer(200, '<title>Något annat</title>'), false);
  assert.equal(isOurServer(200, '<title>Frågekampen</title>'), false);
  assert.equal(isOurServer(404, tv), false);
  assert.equal(isOurServer(200, null), false);
  // The real TV page.
  const real = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'tv.html'), 'utf8');
  assert.equal(isOurServer(200, real), true);
});

test('Mac app: the log is moved when it gets too big', () => {
  assert.equal(LOG_MAX, 1024 * 1024);
  assert.equal(shouldRotate(NaN), false);
  assert.equal(shouldRotate(0), false);
  assert.equal(shouldRotate(LOG_MAX), false);
  assert.equal(shouldRotate(LOG_MAX + 1), true);
  assert.equal(shouldRotate(11, 10), true);
});

test("Mac app: the auto-shutdown times, and the tests' env", () => {
  assert.equal(IDLE_TV_MS, 15 * 60 * 1000);
  assert.equal(IDLE_ACTIVITY_MS, 3 * 60 * 60 * 1000);
  assert.deepEqual(idleLimits({}), { tvMs: IDLE_TV_MS, activityMs: IDLE_ACTIVITY_MS, graceMs: AWAKE_GRACE_MS });
  assert.deepEqual(idleLimits({ FRAGEKAMPEN_IDLE_TV_MS: '1500', FRAGEKAMPEN_IDLE_ACTIVITY_MS: '4000' }), { tvMs: 1500, activityMs: 4000, graceMs: AWAKE_GRACE_MS });
  for (const bad of ['0', '-5', '1e3', 'abc', '', ' 100', '1.5', '99999999999']) assert.equal(idleLimits({ FRAGEKAMPEN_IDLE_TV_MS: bad }).tvMs, IDLE_TV_MS, bad);
});

test('Mac app: shuts down 15 minutes after the last TV page closed, never with a TV connected', () => {
  const base = { tvMs: 1000, activityMs: 100000, graceMs: 100 };
  // TV connected, long since any TV closed: nothing (tvGoneAt is null then).
  assert.deepEqual(idleAction({ ...base, now: 50000, tvCount: 1, tvGoneAt: null, lastActivity: 49000 }), { awake: true, quit: null });
  // The TV just closed: caffeinate may stay a short while, then it lets go.
  assert.deepEqual(idleAction({ ...base, now: 10050, tvCount: 0, tvGoneAt: 10000, lastActivity: 10000 }), { awake: true, quit: null });
  assert.deepEqual(idleAction({ ...base, now: 10100, tvCount: 0, tvGoneAt: 10000, lastActivity: 10000 }), { awake: false, quit: null });
  assert.deepEqual(idleAction({ ...base, now: 10999, tvCount: 0, tvGoneAt: 10000, lastActivity: 10000 }), { awake: false, quit: null });
  // Exactly at the limit: off.
  assert.deepEqual(idleAction({ ...base, now: 11000, tvCount: 0, tvGoneAt: 10000, lastActivity: 10900 }), { awake: false, quit: 'no-tv' });
  // Connected again within the time: tvGoneAt becomes null, and nothing happens.
  assert.equal(idleAction({ ...base, now: 99999, tvCount: 2, tvGoneAt: null, lastActivity: 99000 }).quit, null);
  // Before the first TV page: no caffeinate, but the shutdown counts from the start.
  assert.deepEqual(idleAction({ ...base, now: 10050, tvCount: 0, tvGoneAt: 10000, lastActivity: 10000, tvEver: false }), { awake: false, quit: null });
  assert.deepEqual(idleAction({ ...base, now: 11000, tvCount: 0, tvGoneAt: 10000, lastActivity: 10000, tvEver: false }), { awake: false, quit: 'no-tv' });
  // Without tvGoneAt (unknown) nothing is shut down for a missing TV.
  assert.equal(idleAction({ ...base, now: 99999, tvCount: 0, tvGoneAt: null, lastActivity: 99000 }).quit, null);
});

test('Mac app: shuts down after three hours without play, also with the TV open', () => {
  const H = IDLE_ACTIVITY_MS;
  assert.deepEqual(idleAction({ now: H - 1, tvCount: 1, tvGoneAt: null, lastActivity: 0 }), { awake: true, quit: null });
  assert.deepEqual(idleAction({ now: H, tvCount: 1, tvGoneAt: null, lastActivity: 0 }), { awake: true, quit: 'no-activity' });
  // The default times: a TV that closed 14 minutes ago doesn't shut down.
  assert.equal(idleAction({ now: 14 * 60000, tvCount: 0, tvGoneAt: 0, lastActivity: 0 }).quit, null);
  assert.equal(idleAction({ now: 15 * 60000, tvCount: 0, tvGoneAt: 0, lastActivity: 0 }).quit, 'no-tv');
});

test('parseSeed: FRAGEKAMPEN_SEED is for tests only and must be a whole number 0-4294967295', () => {
  assert.equal(parseSeed(undefined), null);
  assert.equal(parseSeed(''), null);
  assert.deepEqual(parseSeed('0'), { seed: 0 });
  assert.deepEqual(parseSeed('12345'), { seed: 12345 });
  assert.deepEqual(parseSeed(String(SEED_MAX)), { seed: SEED_MAX });
  for (const bad of [String(SEED_MAX + 1), '-1', '1.5', ' 12', '12 ', '1e3', '0x10', 'abc', '12345678901', '١٢']) {
    const r = parseSeed(bad);
    assert.ok(r && r.error && r.error_en, bad);
    assert.match(r.error, /FRAGEKAMPEN_SEED måste vara ett heltal/);
  }
});
