'use strict';
// Mac-appen (Fragekampen.app): spelet utan textfönster. Det som behöver filer, nätet och skärmen.
// Rena hjälpfunktioner (appläget, rutornas text, svaret från porten) ligger i platform.js. Se HANDOFF.md, "Packaging".
//
// Så startar appen: macOS startar filen i Contents/MacOS/. Den första processen (startaren) erbjuder att flytta appen
// till Appar om den ligger kvar i skivavbilden eller där den laddades ner (då kopierar den sig dit, startar kopian och
// slutar, se moveApp), kollar om spelet redan är igång (då öppnas bara TV-vyn), och startar annars servern
// som en egen process med loggen som utdata. Sedan avslutas startaren direkt. Då ser macOS appen som stängd,
// så att ett nytt dubbelklick startar en ny startare som hittar spelet och öppnar TV-vyn igen.
// (Ett appaket som macOS tror är igång får bara en "öppna igen"-händelse, och den kan Node inte ta emot.)
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { dialogArgs, dialogAnswer, isOurServer, shouldRotate, LOG_MAX, protectedLocation, moveAppDialog, MOVE_GO_ON, MOVE_DO, openCommand,
  appBundle, appsDirFor, plistBundleId, imageMounted, trashName, movePlan, moveRefusedDialog, moveFailedDialog, testDialogAnswer, BUNDLE_ID } = require('./platform.js');

// Öppnar loggen för tillägg (0600). Är den större än max flyttas den först till <fil>.1, som ersätter en äldre.
function openLog(file, max = LOG_MAX) {
  let size = NaN;
  try { size = fs.statSync(file).size; } catch { /* ingen logg än */ }
  if (shouldRotate(size, max)) { fs.renameSync(file, `${file}.1`); fs.chmodSync(`${file}.1`, 0o600); }
  const fd = fs.openSync(file, 'a', 0o600);
  fs.fchmodSync(fd, 0o600);
  return fd;
}

// Vem som svarar på porten på datorn själv: 'ours' (Frågekampen), 'other' (något annat program) eller 'none' (ingen).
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
// Som probe, men väntar en stund om ingen svarar än: en annan Frågekampen kan vara på väg att starta.
async function probeSettled(port, tries = 6, wait = 400) {
  let r = 'none';
  for (let i = 0; i < tries; i++) {
    r = await probe(port);
    if (r !== 'none') return r;
    await new Promise((ok) => setTimeout(ok, wait));
  }
  return r;
}

// En ruta på skärmen med osascript. Returnerar knappen som trycktes, eller null. NO_DIALOG=1 (testerna) visar ingen ruta.
// FRAGEKAMPEN_TEST_DIALOG_ANSWER (testerna) svarar i stället för användaren, också utan någon ruta (se testDialogAnswer).
function showDialog(d, env = process.env) {
  if (env.FRAGEKAMPEN_TEST_DIALOG_ANSWER) return testDialogAnswer(env.FRAGEKAMPEN_TEST_DIALOG_ANSWER, d);
  if (env.NO_DIALOG) return null;
  const r = spawnSync('/usr/bin/osascript', dialogArgs(d), { encoding: 'utf8' });
  return r.error ? null : dialogAnswer(r.stdout);
}

// Öppnar TV-vyn i webbläsaren, om inte NO_OPEN är satt.
function openTv(url, env = process.env) {
  const open = !env.NO_OPEN && openCommand(process.platform, url);
  if (open) spawn(open[0], open[1], { stdio: 'ignore', detached: true, ...open[2] }).on('error', () => {}).unref();
}

// Kör ett program och väntar (högst två minuter). ok = det slutade med 0, out = det som skrevs ut (eller felet).
function runCmd(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
  if (r.error) return { ok: false, out: r.error.message };
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}
// CFBundleIdentifier för appaketet på p: undefined om inget finns där, null om det inte är ett läsbart appaket i XML
// (en fil, en symlänk, en binär plist). En symlänk följs aldrig.
function bundleIdAt(p) {
  let st;
  try { st = fs.lstatSync(p); } catch (e) { return e.code === 'ENOENT' ? undefined : null; }
  if (!st.isDirectory()) return null;
  try { return plistBundleId(fs.readFileSync(path.join(p, 'Contents', 'Info.plist'), 'utf8')); } catch { return null; }
}
const writable = (dir) => { try { fs.accessSync(dir, fs.constants.W_OK); return true; } catch { return false; } };
const absEnv = (v) => (typeof v === 'string' && v.startsWith('/') && !v.includes('\0') ? v : null);

// Flyttar appen enligt plan (movePlan i platform.js). Returnerar { ok: true } när kopian i Appar har startats (då ska
// startaren sluta utan att starta servern), { refused: true } (en annan app med samma namn) eller { ok: false, step }
// (steget som gick fel, se MOVE_FAIL). Varje steg skrivs i loggen. run(cmd, args) kör ett program; testerna byter ut det.
// Testerna: FRAGEKAMPEN_TEST_OPEN_LOG = en fil där open och utmatningen bara skrivs upp, FRAGEKAMPEN_TRASH_DIR = papperskorgen.
// Det enda som tas bort är kopian och den gamla Frågekampen (samma id) i arbetsmappen, och originalet läggs i papperskorgen.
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
    // En dold arbetsmapp bredvid målet (samma disk, så att bytet blir en rename). ny/ = kopian, gammal/ = den gamla appen.
    work = path.join(plan.apps.dir, `.fragekampen-flytt-${process.pid}-${Date.now()}`);
    fs.mkdirSync(work, { mode: 0o700 });
    fs.mkdirSync(path.join(work, 'ny'), { mode: 0o700 });
    fs.mkdirSync(path.join(work, 'gammal'), { mode: 0o700 });
  } catch (e) { return fail('folder', e.message); }
  const fresh = path.join(work, 'ny', plan.name);
  const old = path.join(work, 'gammal', plan.name);

  // ditto kopierar appaketet med signatur, rättigheter och utökade attribut, precis som Finder.
  log(`Kopierar ${plan.source} till ${fresh}.`);
  let r = run('/usr/bin/ditto', [plan.source, fresh]);
  if (!r.ok) return fail('copy', r.out);
  // Karantänmärkningen (com.apple.quarantine) tas bort från kopian, aldrig från originalet. Användaren har redan godkänt
  // just den här appen i Gatekeeper för att komma hit (den kör ju), och kopian är samma signerade filer (det kontrolleras
  // med codesign nedan). Med märkningen kvar skulle macOS köra kopian från en slumpad plats igen (App Translocation),
  // och då skulle rutan om att flytta appen komma tillbaka varje gång.
  log('Tar bort karantänmärkningen från kopian.');
  r = run('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', fresh]);
  const left = r.ok ? run('/usr/bin/xattr', ['-r', fresh]) : r;
  if (!left.ok || /com\.apple\.quarantine/.test(left.out)) return fail('quarantine', left.out || 'märkningen finns kvar');
  log('Kontrollerar kopians signatur.');
  r = run('/usr/bin/codesign', ['--verify', '--deep', '--strict', fresh]);
  if (!r.ok) return fail('signature', r.out);

  // Byt in kopian. Finns en äldre Frågekampen flyttas den först undan, och läggs tillbaka om bytet misslyckas.
  if (plan.action === 'replace') {
    if (bundleIdAt(plan.target) !== BUNDLE_ID) return fail('replace', `${plan.target} har ändrats under tiden`);
    try { fs.renameSync(plan.target, old); } catch (e) { return fail('replace', e.message); }
    try { fs.renameSync(fresh, plan.target); } catch (e) {
      try { fs.renameSync(old, plan.target); } catch (e2) {
        // Den gamla appen ligger kvar i arbetsmappen, som då inte tas bort.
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

  // Starta kopian med Launch Services (open -n: en ny instans, också om macOS tror att appen redan är igång).
  const openLog = absEnv(env.FRAGEKAMPEN_TEST_OPEN_LOG);
  const record = (line) => fs.appendFileSync(openLog, `${line}\n`, { mode: 0o600 });
  if (openLog) record(`/usr/bin/open -n ${plan.target}`);
  else {
    r = run('/usr/bin/open', ['-n', plan.target]);
    if (!r.ok) return fail('open', r.out);
  }
  log(`Startade kopian i ${plan.target}.`);

  // Originalet i Hämtade filer, Skrivbord eller Dokument läggs i papperskorgen. Bara om det fortfarande är Frågekampen.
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
  // Skivavbilden matas ut när startaren har slutat (den håller appen på skivan öppen så länge). Bara om det är just
  // skivavbilden som appen kördes från, enligt hdiutil, aldrig en annan disk. Misslyckas det ligger den bara kvar.
  if (plan.volume) {
    const info = run('/usr/bin/hdiutil', ['info', '-plist']);
    if (info.ok && imageMounted(info.out, plan.volume)) {
      if (openLog) record(`/usr/bin/hdiutil detach -quiet ${plan.volume}`);
      else {
        try {
          spawn('/bin/sh', ['-c', 'for i in 1 2 3 4 5 6 7 8 9 10; do sleep 1; /usr/bin/hdiutil detach -quiet "$1" && exit 0; done; exit 0', 'fragekampen-mata-ut', plan.volume],
            { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
        } catch { /* skivavbilden får ligga kvar */ }
      }
      log(`Matar ut ${plan.volume} när startaren har slutat.`);
    } else log(`Matar inte ut ${plan.volume}: det är ingen monterad skivavbild.`);
  }
  return { ok: true };
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const stamp = () => new Date().toISOString();

// Startaren. paths = dataPaths(...), childArgs = argumenten till servern (samma fil, samma flaggor).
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
  const log = (line) => { try { fs.writeSync(fd, `${line}\n`); } catch { /* loggen är inte viktigare än spelet */ } };
  log(`\n--- ${stamp()} Frågekampen startas (startare ${process.pid}) ---`);

  // Ligger appen kvar i skivavbilden, där den laddades ner eller i Hämtade filer, Skrivbord eller Dokument:
  // erbjud att flytta den till Appar. Ligger den redan där (eller är inget appaket) visas ingen ruta.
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

  // Är spelet redan igång öppnas bara TV-vyn. Ett annat program på porten tar servern hand om (en ruta med felet).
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
