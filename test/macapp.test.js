'use strict';
// Mac-appens logg (macapp.js): skapas 0600, växer med tillägg och flyttas till .1 när den blivit för stor. Kör med: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openLog } = require('../macapp.js');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fk-logg-'));

test('loggen: skapas med 0600 och fylls på', () => {
  const file = path.join(dir(), 'fragekampen.log');
  let fd = openLog(file);
  fs.writeSync(fd, 'ett\n'); fs.closeSync(fd);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fd = openLog(file);
  fs.writeSync(fd, 'två\n'); fs.closeSync(fd);
  assert.equal(fs.readFileSync(file, 'utf8'), 'ett\ntvå\n');
  assert.equal(fs.existsSync(`${file}.1`), false);
});

test('loggen: en för stor logg flyttas till .1, och en äldre .1 ersätts', () => {
  const file = path.join(dir(), 'fragekampen.log');
  fs.writeFileSync(`${file}.1`, 'gammal');
  fs.writeFileSync(file, 'x'.repeat(200), { mode: 0o644 });
  const fd = openLog(file, 100);
  fs.writeSync(fd, 'ny\n'); fs.closeSync(fd);
  assert.equal(fs.readFileSync(file, 'utf8'), 'ny\n');
  assert.equal(fs.readFileSync(`${file}.1`, 'utf8'), 'x'.repeat(200));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(`${file}.1`).mode & 0o777, 0o600);
});

test('loggen: en gammal fil med andra rättigheter blir 0600', () => {
  const file = path.join(dir(), 'fragekampen.log');
  fs.writeFileSync(file, 'hej\n', { mode: 0o644 });
  fs.chmodSync(file, 0o644);
  fs.closeSync(openLog(file));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(file, 'utf8'), 'hej\n');
});
