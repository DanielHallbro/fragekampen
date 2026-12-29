'use strict';
// The Mac app (Fragekampen.app): the game without a text window. The parts that need files, the network and the screen.
// Pure helper functions (app mode, the dialog texts, the answer from the port) are in platform.js. See HANDOFF.md, "Packaging".
//
// How the app starts: macOS starts the file in Contents/MacOS/. The first process (the launcher) offers to move the app
// to Applications if it is still in the disk image or where it was downloaded (then it copies itself there, starts the copy and
// exits, see moveApp), checks whether the game is already running (then only the TV view is opened), and otherwise starts the server
// as a separate process with the log as output. Then the launcher exits at once. macOS then sees the app as closed,
// so a new double-click starts a new launcher that finds the game and opens the TV view again.
// (An app bundle that macOS thinks is running only gets a "reopen" event, and Node can't receive that.)
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { dialogArgs, dialogAnswer, isOurServer, shouldRotate, LOG_MAX, protectedLocation, moveAppDialog, MOVE_GO_ON, MOVE_DO, openCommand,
  appBundle, appsDirFor, plistBundleId, imageMounted, trashName, movePlan, moveRefusedDialog, moveFailedDialog, testDialogAnswer, BUNDLE_ID } = require('./platform.js');

// Opens the log for appending (0600). If it is larger than max it is first moved to <file>.1, which replaces an older one.
function openLog(file, max = LOG_MAX) {
  let size = NaN;
  try { size = fs.statSync(file).size; } catch { /* no log yet */ }
  if (shouldRotate(size, max)) { fs.renameSync(file, `${file}.1`); fs.chmodSync(`${file}.1`, 0o600); }
  const fd = fs.openSync(file, 'a', 0o600);
  fs.fchmodSync(fd, 0o600);
  return fd;
}

// Who answers on the port on the computer itself: 'ours' (Frågekampen), 'other' (some other program) or 'none' (nobody).
function probe(port, timeout = 1500) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/tv', headers: { Host: `localhost:${port}`, Accept: 'text/html' }, timeout }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { body += d; if (body.length > 65536) req.destroy(); });
      res.on('end', () => resolve(isOurServer(res.statusCode, body) ? 'ours' : 'other'));
      res.on('error', () => resolve('other'));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve(e && e.code === 'ECONNREFUSED' ? 'none' : 'other'));
  });
}
// Like probe, but waits a while if nobody answers yet: another Frågekampen may be starting.
async function probeSettled(port, tries = 6, wait = 400) {
  let r = 'none';
  for (let i = 0; i < tries; i++) {
    r = await probe(port);
    if (r !== 'none') return r;
    await new Promise((ok) => setTimeout(ok, wait));
  }
  return r;
}

// A dialog on the screen with osascript. Returns the button that was pressed, or null. NO_DIALOG=1 (the tests) shows no dialog.
// FRAGEKAMPEN_TEST_DIALOG_ANSWER (the tests) answers instead of the user, also without any dialog (see testDialogAnswer).
function showDialog(d, env = process.env) {
  if (env.FRAGEKAMPEN_TEST_DIALOG_ANSWER) return testDialogAnswer(env.FRAGEKAMPEN_TEST_DIALOG_ANSWER, d);
  if (env.NO_DIALOG) return null;
  const r = spawnSync('/usr/bin/osascript', dialogArgs(d), { encoding: 'utf8' });
  return r.error ? null : dialogAnswer(r.stdout);
}

// Opens the TV view in the browser, unless NO_OPEN is set.
function openTv(url, env = process.env) {
  const open = !env.NO_OPEN && openCommand(process.platform, url);
  if (open) spawn(open[0], open[1], { stdio: 'ignore', detached: true, ...open[2] }).on('error', () => {}).unref();
}

// Runs a program and waits (at most two minutes). ok = it ended with 0, out = what it printed (or the error).
function runCmd(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
  if (r.error) return { ok: false, out: r.error.message };
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}
// CFBundleIdentifier for the app bundle at p: undefined if nothing is there, null if it isn't a readable app bundle in XML
// (a file, a symlink, a binary plist). A symlink is never followed.
function bundleIdAt(p) {
  let st;
  try { st = fs.lstatSync(p); } catch (e) { return e.code === 'ENOENT' ? undefined : null; }
  if (!st.isDirectory()) return null;
  try { return plistBundleId(fs.readFileSync(path.join(p, 'Contents', 'Info.plist'), 'utf8')); } catch { return null; }
}
const writable = (dir) => { try { fs.accessSync(dir, fs.constants.W_OK); return true; } catch { return false; } };
const absEnv = (v) => (typeof v === 'string' && v.startsWith('/') && !v.includes('\0') ? v : null);

// Moves the app according to plan (movePlan in platform.js). Returns { ok: true } when the copy in Applications has started (then
// the launcher should exit without starting the server), { refused: true } (another app with the same name) or { ok: false, step }
// (the step that failed, see MOVE_FAIL). Each step is written to the log. run(cmd, args) runs a program; the tests replace it.
// The tests: FRAGEKAMPEN_TEST_OPEN_LOG = a file where open and the eject are only noted down, FRAGEKAMPEN_TRASH_DIR = the Trash.
// The only things deleted are the copy and the old Frågekampen (same id) in the work folder, and the original is put in the Trash.
function moveApp(plan, { env = process.env, log = () => {}, run = runCmd, home } = {}) {
  if (plan.action === 'refuse') { log(`Flyttar inte: ${plan.target} finns redan och är en annan app. Den rörs inte.`); return { refused: true }; }
  let work = null;
  const fail = (step, why) => {
    log(`Det gick inte att flytta appen (${step}): ${why}`);
    if (work) { try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) { log(`Kunde inte ta bort ${work}: ${e.message}`); } }
    return { ok: false, step };
  };
  try {
    fs.mkdirSync(plan.apps.dir, { recursive: true, mode: 0o755 });
    // A hidden work folder next to the target (same disk, so the swap is a rename). ny/ = the copy, gammal/ = the old app.
    work = path.join(plan.apps.dir, `.fragekampen-flytt-${process.pid}-${Date.now()}`);
    fs.mkdirSync(work, { mode: 0o700 });
    fs.mkdirSync(path.join(work, 'ny'), { mode: 0o700 });
    fs.mkdirSync(path.join(work, 'gammal'), { mode: 0o700 });
  } catch (e) { return fail('folder', e.message); }
  const fresh = path.join(work, 'ny', plan.name);
  const old = path.join(work, 'gammal', plan.name);

  // ditto copies the app bundle with signature, permissions and extended attributes, just like Finder.
  log(`Kopierar ${plan.source} till ${fresh}.`);
  let r = run('/usr/bin/ditto', [plan.source, fresh]);
  if (!r.ok) return fail('copy', r.out);
  // The quarantine flag (com.apple.quarantine) is removed from the copy, never from the original. The user has already approved
  // this very app in Gatekeeper to get here (it is running, after all), and the copy is the same signed files (that is checked
  // with codesign below). With the flag left on, macOS would run the copy from a random location again (App Translocation),
  // and then the dialog about moving the app would come back every time.
  log('Tar bort karantänmärkningen från kopian.');
  r = run('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', fresh]);
  const left = r.ok ? run('/usr/bin/xattr', ['-r', fresh]) : r;
  if (!left.ok || /com\.apple\.quarantine/.test(left.out)) return fail('quarantine', left.out || 'märkningen finns kvar');
  log('Kontrollerar kopians signatur.');
  r = run('/usr/bin/codesign', ['--verify', '--deep', '--strict', fresh]);
  if (!r.ok) return fail('signature', r.out);

  // Swap in the copy. If an older Frågekampen exists it is first moved aside, and put back if the swap fails.
  if (plan.action === 'replace') {
    if (bundleIdAt(plan.target) !== BUNDLE_ID) return fail('replace', `${plan.target} har ändrats under tiden`);
    try { fs.renameSync(plan.target, old); } catch (e) { return fail('replace', e.message); }
    try { fs.renameSync(fresh, plan.target); } catch (e) {
      try { fs.renameSync(old, plan.target); } catch (e2) {
        // The old app stays in the work folder, which is then not deleted.
        log(`Det gick inte att flytta appen (replace): ${e.message}. Den gamla appen kunde inte läggas tillbaka (${e2.message}) och ligger i ${old}.`);
        return { ok: false, step: 'replace' };
      }
      return fail('replace', e.message);
    }
    log(`Bytte ut den gamla Frågekampen i ${plan.target}.`);
  } else {
    if (bundleIdAt(plan.target) !== undefined) return fail('replace', `${plan.target} finns redan`);
    try { fs.renameSync(fresh, plan.target); } catch (e) { return fail('replace', e.message); }
  }
  try { fs.rmSync(work, { recursive: true, force: true }); } catch (e) { log(`Kunde inte ta bort ${work}: ${e.message}`); }
  work = null;
  log(`Kopian ligger i ${plan.target}.`);

  // Start the copy with Launch Services (open -n: a new instance, even if macOS thinks the app is already running).
  const openLog = absEnv(env.FRAGEKAMPEN_TEST_OPEN_LOG);
  const record = (line) => fs.appendFileSync(openLog, `${line}\n`, { mode: 0o600 });
  if (openLog) record(`/usr/bin/open -n ${plan.target}`);
  else {
    r = run('/usr/bin/open', ['-n', plan.target]);
    if (!r.ok) return fail('open', r.out);
  }
  log(`Startade kopian i ${plan.target}.`);

  // The original in Downloads, Desktop or Documents is put in the Trash. Only if it is still Frågekampen.
  if (plan.trash) {
    const trash = absEnv(env.FRAGEKAMPEN_TRASH_DIR) || (home ? path.join(home, '.Trash') : null);
    try {
      if (!trash) throw new Error('ingen papperskorg');
      if (bundleIdAt(plan.source) !== BUNDLE_ID) throw new Error('originalet är inte Frågekampen');
      const dest = path.join(trash, trashName(plan.name, (n) => { try { fs.lstatSync(path.join(trash, n)); return true; } catch { return false; } }));
      fs.renameSync(plan.source, dest);
      log(`Lade originalet i papperskorgen (${dest}).`);
    } catch (e) { log(`Kunde inte lägga originalet i papperskorgen: ${e.message}. Det ligger kvar i ${plan.source}.`); }
  }
  // The disk image is ejected when the launcher has exited (it keeps the app on the disk open until then). Only if it is exactly
  // the disk image the app ran from, according to hdiutil, never another disk. If that fails, it just stays.
  if (plan.volume) {
    const info = run('/usr/bin/hdiutil', ['info', '-plist']);
    if (info.ok && imageMounted(info.out, plan.volume)) {
      if (openLog) record(`/usr/bin/hdiutil detach -quiet ${plan.volume}`);
      else {
        try {
          spawn('/bin/sh', ['-c', 'for i in 1 2 3 4 5 6 7 8 9 10; do sleep 1; /usr/bin/hdiutil detach -quiet "$1" && exit 0; done; exit 0', 'fragekampen-mata-ut', plan.volume],
            { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
        } catch { /* the disk image may stay */ }
      }
      log(`Matar ut ${plan.volume} när startaren har slutat.`);
    } else log(`Matar inte ut ${plan.volume}: det är ingen monterad skivavbild.`);
  }
  return { ok: true };
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const stamp = () => new Date().toISOString();

// The launcher. paths = dataPaths(...), childArgs = the arguments to the server (same file, same flags).
async function launch({ paths, port, env = process.env, execPath = process.execPath, childArgs = [], home, platform = process.platform }) {
  try {
    fs.mkdirSync(paths.dir, { recursive: true, mode: 0o700 });
  } catch (e) {
    showDialog({ text: `Kunde inte skapa mappen ${paths.dir}.\n\nCould not create the folder ${paths.dir}.\n\n${e.message}`, icon: 'stop' }, env);
    process.exit(1);
  }
  let fd;
  try { fd = openLog(paths.log); } catch (e) {
    showDialog({ text: `Kunde inte skriva loggen ${paths.log}.\n\nCould not write the log ${paths.log}.\n\n${e.message}`, icon: 'stop' }, env);
    process.exit(1);
  }
  const log = (line) => { try { fs.writeSync(fd, `${line}\n`); } catch { /* the log is not more important than the game */ } };
  log(`\n--- ${stamp()} Frågekampen startas (startare ${process.pid}) ---`);

  // If the app is still in the disk image, where it was downloaded, or in Downloads, Desktop or Documents:
  // offer to move it to Applications. If it is already there (or isn't an app bundle) no dialog is shown.
  const exe = real(execPath);
  const kind = protectedLocation(exe, real(home), platform);
  const plan = kind && movePlan({
    kind,
    source: appBundle(exe),
    apps: appsDirFor({ override: env.FRAGEKAMPEN_APPS_DIR, systemWritable: writable('/Applications'), home: real(home) }),
    idAt: bundleIdAt,
  });
  if (plan) {
    log(`Appen körs från ${plan.source} (${kind}). Erbjuder att flytta den till ${plan.target} (${plan.action}).`);
    const answer = showDialog(moveAppDialog(kind, plan), env);
    log(`Svar: ${answer === null ? 'ingen ruta' : answer}.`);
    if (answer === MOVE_DO) {
      const res = moveApp(plan, { env, log, home: real(home) });
      if (res.ok) { log('Avslutar startaren: kopian i Appar startar spelet.'); process.exit(0); }
      showDialog(res.refused ? moveRefusedDialog(plan) : moveFailedDialog(res.step), env);
      log('Startar härifrån i stället.');
    } else if (answer === MOVE_GO_ON || (answer === null && env.NO_DIALOG)) {
      log('Fortsätter ändå.');
    } else { log('Avslutad från rutan om att flytta appen.'); process.exit(0); }
  }

  // If the game is already running, only the TV view is opened. Another program on the port is handled by the server (a dialog with the error).
  const url = `http://localhost:${port}/tv`;
  if (await probe(port) === 'ours') {
    log(`Frågekampen är redan igång. Öppnar ${url}.`);
    openTv(url, env);
    process.exit(0);
  }
  const child = spawn(execPath, childArgs, { detached: true, stdio: ['ignore', fd, fd], env: { ...env, FRAGEKAMPEN_APP: '1', FRAGEKAMPEN_APP_CHILD: '1' } });
  child.on('error', (e) => {
    log(`Kunde inte starta servern: ${e.message}`);
    showDialog({ text: `Frågekampen kunde inte starta.\n\nFrågekampen could not start.\n\n${e.message}`, icon: 'stop' }, env);
    process.exit(1);
  });
  child.on('spawn', () => {
    log(`Startade servern (process ${child.pid}).`);
    child.unref();
    process.exit(0);
  });
}

module.exports = { openLog, probe, probeSettled, showDialog, openTv, launch, moveApp, bundleIdAt, runCmd };
