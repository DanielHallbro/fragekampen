'use strict';
// Datamappen, en egen questions.js, nätverkskortet och webbläsaren, för macOS och Windows. Kör med: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { dataPaths, questionsSource, pickLan, openCommand } = require('../platform.js');

test('datamappen: node server.js använder projektmappen som förut', () => {
  const p = dataPaths({ sea: false, home: '/Users/anna', projectDir: '/kod/fragekampen', env: {}, platform: 'darwin' });
  assert.deepEqual(p, {
    dir: '/kod/fragekampen', state: '/kod/fragekampen/state.json', history: '/kod/fragekampen/history.json',
    egna: '/kod/fragekampen/bank/egna.json', override: null,
  });
});

test('datamappen: den packade appen sparar i ~/Frågekampen på Mac', () => {
  const p = dataPaths({ sea: true, home: '/Users/anna', projectDir: '/fragekampen-inbyggd', env: {}, platform: 'darwin' });
  assert.equal(p.dir, '/Users/anna/Frågekampen');
  assert.equal(p.state, '/Users/anna/Frågekampen/state.json');
  assert.equal(p.history, '/Users/anna/Frågekampen/history.json');
  assert.equal(p.egna, '/Users/anna/Frågekampen/bank/egna.json');
  assert.equal(p.override, '/Users/anna/Frågekampen/questions.js');
});

test('datamappen: Windows får sökvägar med \\', () => {
  const p = dataPaths({ sea: true, home: 'C:\\Users\\Anna', projectDir: 'C:\\fragekampen-inbyggd', env: {}, platform: 'win32' });
  assert.equal(p.dir, 'C:\\Users\\Anna\\Frågekampen');
  assert.equal(p.egna, 'C:\\Users\\Anna\\Frågekampen\\bank\\egna.json');
  assert.equal(p.override, 'C:\\Users\\Anna\\Frågekampen\\questions.js');
});

test('datamappen: miljövariablerna gäller före, i båda lägena', () => {
  const env = { STATE_FILE: '/tmp/s.json', HISTORY_FILE: '/tmp/h.json', EGNA_FILE: '/tmp/e.json' };
  for (const sea of [false, true]) {
    const p = dataPaths({ sea, home: '/Users/anna', projectDir: '/kod/fk', env, platform: 'darwin' });
    assert.equal(p.state, '/tmp/s.json');
    assert.equal(p.history, '/tmp/h.json');
    assert.equal(p.egna, '/tmp/e.json');
  }
  // Bara en av dem: de andra följer datamappen.
  const p = dataPaths({ sea: true, home: '/Users/anna', projectDir: '/x', env: { STATE_FILE: '/tmp/s.json' }, platform: 'darwin' });
  assert.equal(p.state, '/tmp/s.json');
  assert.equal(p.history, '/Users/anna/Frågekampen/history.json');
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
