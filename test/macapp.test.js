'use strict';
// The Mac app (macapp.js): the log, and that the app moves itself to Applications (moveApp). Run with: node --test test/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openLog } = require('../macapp.js');

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fk-logg-'));

test('the log: created with 0600 and appended to', () => {
  const file = path.join(dir(), 'fragekampen.log');
  let fd = openLog(file);
  fs.writeSync(fd, 'ett\n'); fs.closeSync(fd);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fd = openLog(file);
  fs.writeSync(fd, 'två\n'); fs.closeSync(fd);
  assert.equal(fs.readFileSync(file, 'utf8'), 'ett\ntvå\n');
  assert.equal(fs.existsSync(`${file}.1`), false);
});

test('the log: a too big log is moved to .1, and an older .1 is replaced', () => {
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

test('the log: an old file with other permissions becomes 0600', () => {
  const file = path.join(dir(), 'fragekampen.log');
  fs.writeFileSync(file, 'hej\n', { mode: 0o644 });
  fs.chmodSync(file, 0o644);
  fs.closeSync(openLog(file));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(file, 'utf8'), 'hej\n');
});

// Move the app to Applications (moveApp). The programs (ditto, xattr, codesign, open, hdiutil) are replaced with a fake version,
// so the tests run on every computer. The real move with a built app is tested in test/tools/e2e.js (only on Mac).
const { moveApp, bundleIdAt } = require('../macapp.js');
const { movePlan, appsDirFor, BUNDLE_ID } = require('../platform.js');

const plistFor = (id) => `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string></dict></plist>\n`;
function fakeApp(dir, id = BUNDLE_ID, extra = 'spelet') {
  fs.mkdirSync(path.join(dir, 'Contents', 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Contents', 'Info.plist'), plistFor(id));
  fs.writeFileSync(path.join(dir, 'Contents', 'MacOS', 'Fragekampen'), extra);
  return dir;
}
// The fake programs. opts.fail = the program that fails, opts.quarantineLeft = xattr finds the flag still there.
function fakeRun(opts = {}) {
  const calls = [];
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    const name = path.basename(cmd);
    if (opts.fail === name) return { ok: false, out: `${name} gick fel` };
    if (name === 'ditto') { fs.cpSync(args[0], args[1], { recursive: true }); return { ok: true, out: '' }; }
    if (name === 'xattr' && args[0] === '-r') return { ok: true, out: opts.quarantineLeft ? `${args[1]}: com.apple.quarantine` : `${args[1]}: com.apple.provenance` };
    if (name === 'hdiutil') return { ok: true, out: `<key>mount-point</key><string>${opts.mounted || '/Volumes/Ingen'}</string>` };
    return { ok: true, out: '' };
  };
  return { run, calls };
}
function setup(kindDir = 'Downloads', { name = 'Fragekampen.app' } = {}) {
  const root = dir();
  const home = path.join(root, 'hem');
  const source = fakeApp(path.join(home, kindDir, 'spel', name));
  const apps = appsDirFor({ override: path.join(root, 'Appar'), home });
  const trash = path.join(root, 'Papperskorg');
  fs.mkdirSync(trash);
  const lines = [];
  const env = { FRAGEKAMPEN_TRASH_DIR: trash };
  return { root, home, source, apps, trash, env, lines, log: (l) => lines.push(l) };
}
const leftovers = (appsDir) => fs.readdirSync(appsDir).filter((n) => n.startsWith('.fragekampen-flytt-'));

test('move the app: from Downloads the app is copied, the copy is started and the original goes to the Trash', () => {
  const s = setup('Downloads');
  const plan = movePlan({ kind: 'Downloads', source: s.source, apps: s.apps, idAt: bundleIdAt });
  assert.equal(plan.action, 'copy');
  const f = fakeRun();
  assert.deepEqual(moveApp(plan, { env: s.env, log: s.log, run: f.run, home: s.home }), { ok: true });
  assert.equal(bundleIdAt(plan.target), BUNDLE_ID);
  assert.equal(fs.existsSync(s.source), false);
  assert.equal(bundleIdAt(path.join(s.trash, 'Fragekampen.app')), BUNDLE_ID);
  assert.deepEqual(leftovers(s.apps.dir), []);
  const names = f.calls.map((c) => path.basename(c[0]));
  assert.deepEqual(names, ['ditto', 'xattr', 'xattr', 'codesign', 'open']);
  // The flag is only removed from the copy, and the signature is checked on the copy before it is swapped in.
  assert.deepEqual(f.calls[1].slice(1, 3), ['-dr', 'com.apple.quarantine']);
  assert.ok(!f.calls[1][3].startsWith(s.source));
  assert.deepEqual(f.calls[3].slice(1, 4), ['--verify', '--deep', '--strict']);
  assert.deepEqual(f.calls[4], ['/usr/bin/open', '-n', plan.target]);
  assert.ok(s.lines.some((l) => /Lade originalet i papperskorgen/.test(l)));
  // The Trash already has a Fragekampen.app: the next one gets a name of its own.
  const s2 = setup('Desktop');
  fakeApp(path.join(s2.trash, 'Fragekampen.app'), 'annan');
  const p2 = movePlan({ kind: 'Desktop', source: s2.source, apps: s2.apps, idAt: bundleIdAt });
  assert.deepEqual(moveApp(p2, { env: s2.env, log: s2.log, run: fakeRun().run, home: s2.home }), { ok: true });
  assert.equal(bundleIdAt(path.join(s2.trash, 'Fragekampen.app')), 'annan');
  assert.equal(bundleIdAt(path.join(s2.trash, 'Fragekampen 2.app')), BUNDLE_ID);
});

test('move the app: an older Frågekampen in Applications is replaced, with nothing left over', () => {
  const s = setup('Downloads');
  const old = fakeApp(path.join(s.apps.dir, 'Fragekampen.app'), BUNDLE_ID, 'gammal');
  fs.writeFileSync(path.join(old, 'Contents', 'gammal.txt'), 'x');
  const plan = movePlan({ kind: 'Downloads', source: s.source, apps: s.apps, idAt: bundleIdAt });
  assert.equal(plan.action, 'replace');
  assert.deepEqual(moveApp(plan, { env: s.env, log: s.log, run: fakeRun().run, home: s.home }), { ok: true });
  assert.equal(fs.readFileSync(path.join(plan.target, 'Contents', 'MacOS', 'Fragekampen'), 'utf8'), 'spelet');
  assert.equal(fs.existsSync(path.join(plan.target, 'Contents', 'gammal.txt')), false);
  assert.deepEqual(leftovers(s.apps.dir), []);
});

test('move the app: another app with the same name is left alone, and nothing runs', () => {
  const s = setup('Downloads');
  fakeApp(path.join(s.apps.dir, 'Fragekampen.app'), 'com.example.annan', 'annan');
  const plan = movePlan({ kind: 'Downloads', source: s.source, apps: s.apps, idAt: bundleIdAt });
  assert.equal(plan.action, 'refuse');
  const f = fakeRun();
  assert.deepEqual(moveApp(plan, { env: s.env, log: s.log, run: f.run, home: s.home }), { refused: true });
  assert.deepEqual(f.calls, []);
  assert.equal(fs.readFileSync(path.join(plan.target, 'Contents', 'MacOS', 'Fragekampen'), 'utf8'), 'annan');
  assert.equal(bundleIdAt(s.source), BUNDLE_ID);
  // A symlink with the same name doesn't count as ours.
  const s2 = setup('Downloads');
  fs.mkdirSync(s2.apps.dir, { recursive: true });
  fs.symlinkSync(path.dirname(s2.source), path.join(s2.apps.dir, 'Fragekampen.app'));
  assert.equal(bundleIdAt(path.join(s2.apps.dir, 'Fragekampen.app')), null);
  assert.equal(movePlan({ kind: 'Downloads', source: s2.source, apps: s2.apps, idAt: bundleIdAt }).action, 'refuse');
});

test('move the app: if a step fails only the copy is removed, and everything else stays', () => {
  for (const [opts, step] of [[{ fail: 'ditto' }, 'copy'], [{ fail: 'codesign' }, 'signature'], [{ quarantineLeft: true }, 'quarantine'], [{ fail: 'xattr' }, 'quarantine']]) {
    const s = setup('Downloads');
    const old = fakeApp(path.join(s.apps.dir, 'Fragekampen.app'), BUNDLE_ID, 'gammal');
    const plan = movePlan({ kind: 'Downloads', source: s.source, apps: s.apps, idAt: bundleIdAt });
    const f = fakeRun(opts);
    assert.deepEqual(moveApp(plan, { env: s.env, log: s.log, run: f.run, home: s.home }), { ok: false, step }, step);
    assert.equal(fs.readFileSync(path.join(old, 'Contents', 'MacOS', 'Fragekampen'), 'utf8'), 'gammal', step);
    assert.equal(bundleIdAt(s.source), BUNDLE_ID, step);
    assert.deepEqual(fs.readdirSync(s.trash), [], step);
    assert.deepEqual(leftovers(s.apps.dir), [], step);
    assert.ok(!f.calls.some((c) => c[0] === '/usr/bin/open'), step);
    assert.ok(s.lines.some((l) => l.startsWith(`Det gick inte att flytta appen (${step})`)), step);
  }
});

test('move the app: if the copy cannot start, the original stays', () => {
  const s = setup('Documents');
  const plan = movePlan({ kind: 'Documents', source: s.source, apps: s.apps, idAt: bundleIdAt });
  assert.deepEqual(moveApp(plan, { env: s.env, log: s.log, run: fakeRun({ fail: 'open' }).run, home: s.home }), { ok: false, step: 'open' });
  assert.equal(bundleIdAt(s.source), BUNDLE_ID);
  assert.equal(bundleIdAt(plan.target), BUNDLE_ID);
  assert.deepEqual(fs.readdirSync(s.trash), []);
});

test('move the app: if the app in Applications changes meanwhile, it is left alone', () => {
  const s = setup('Downloads');
  fakeApp(path.join(s.apps.dir, 'Fragekampen.app'), BUNDLE_ID, 'gammal');
  const plan = movePlan({ kind: 'Downloads', source: s.source, apps: s.apps, idAt: bundleIdAt });
  fs.writeFileSync(path.join(plan.target, 'Contents', 'Info.plist'), plistFor('com.example.annan'));
  assert.deepEqual(moveApp(plan, { env: s.env, log: s.log, run: fakeRun().run, home: s.home }), { ok: false, step: 'replace' });
  assert.equal(bundleIdAt(plan.target), 'com.example.annan');
  assert.deepEqual(leftovers(s.apps.dir), []);
  // Something appeared where the copy was to go.
  const s2 = setup('Downloads');
  const p2 = movePlan({ kind: 'Downloads', source: s2.source, apps: s2.apps, idAt: bundleIdAt });
  fakeApp(p2.target, 'com.example.ny');
  assert.deepEqual(moveApp(p2, { env: s2.env, log: s2.log, run: fakeRun().run, home: s2.home }), { ok: false, step: 'replace' });
  assert.equal(bundleIdAt(p2.target), 'com.example.ny');
});

test('move the app: the disk image is only ejected if the app ran from it, and the original is never thrown away', () => {
  const root = dir();
  const vol = path.join(root, 'Volumes', 'Frågekampen');
  const source = fakeApp(path.join(vol, 'Fragekampen.app'));
  const apps = appsDirFor({ override: path.join(root, 'Appar') });
  const openLog = path.join(root, 'open.log');
  // movePlan derives the volume from /Volumes/<name>; here it is pointed at the test folder.
  const plan = { ...movePlan({ kind: 'volume', source, apps, idAt: bundleIdAt }), volume: vol };
  assert.equal(plan.trash, false);
  const f = fakeRun({ mounted: vol.normalize('NFD') });
  assert.deepEqual(moveApp(plan, { env: { FRAGEKAMPEN_TEST_OPEN_LOG: openLog }, run: f.run, home: root }), { ok: true });
  assert.equal(fs.readFileSync(openLog, 'utf8'), `/usr/bin/open -n ${plan.target}\n/usr/bin/hdiutil detach -quiet ${vol}\n`);
  assert.equal((fs.statSync(openLog).mode & 0o777), 0o600);
  assert.ok(!f.calls.some((c) => c[0] === '/usr/bin/open'));
  assert.equal(bundleIdAt(source), BUNDLE_ID);
  // Another disk (not a disk image according to hdiutil) isn't ejected.
  fs.rmSync(path.join(apps.dir, 'Fragekampen.app'), { recursive: true });
  fs.writeFileSync(openLog, '');
  assert.deepEqual(moveApp(plan, { env: { FRAGEKAMPEN_TEST_OPEN_LOG: openLog }, run: fakeRun({ mounted: '/Volumes/Annan' }).run, home: root }), { ok: true });
  assert.equal(fs.readFileSync(openLog, 'utf8'), `/usr/bin/open -n ${plan.target}\n`);
});

test('move the app: the original is not thrown away if it is not Frågekampen', () => {
  const s = setup('Downloads');
  const plan = movePlan({ kind: 'Downloads', source: s.source, apps: s.apps, idAt: bundleIdAt });
  const f = fakeRun();
  const run = (cmd, args) => { const r = f.run(cmd, args); if (path.basename(cmd) === 'open') fs.writeFileSync(path.join(s.source, 'Contents', 'Info.plist'), plistFor('com.example.annan')); return r; };
  assert.deepEqual(moveApp(plan, { env: s.env, log: s.log, run, home: s.home }), { ok: true });
  assert.ok(fs.existsSync(s.source));
  assert.deepEqual(fs.readdirSync(s.trash), []);
  assert.ok(s.lines.some((l) => /Kunde inte lägga originalet i papperskorgen: originalet är inte Frågekampen/.test(l)));
});
