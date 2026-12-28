'use strict';
// Mac-appen (Fragekampen.app): spelet utan textfönster. Det som behöver filer, nätet och skärmen.
// Rena hjälpfunktioner (appläget, rutornas text, svaret från porten) ligger i platform.js. Se HANDOFF.md, "Packaging".
//
// Så startar appen: macOS startar filen i Contents/MacOS/. Den första processen (startaren) visar rutan om appen
// ligger kvar i skivavbilden, kollar om spelet redan är igång (då öppnas bara TV-vyn), och startar annars servern
// som en egen process med loggen som utdata. Sedan avslutas startaren direkt. Då ser macOS appen som stängd,
// så att ett nytt dubbelklick startar en ny startare som hittar spelet och öppnar TV-vyn igen.
// (Ett appaket som macOS tror är igång får bara en "öppna igen"-händelse, och den kan Node inte ta emot.)
const fs = require('node:fs');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { dialogArgs, dialogAnswer, isOurServer, shouldRotate, LOG_MAX, protectedLocation, moveAppDialog, MOVE_GO_ON, openCommand } = require('./platform.js');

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
function showDialog(d, env = process.env) {
  if (env.NO_DIALOG) return null;
  const r = spawnSync('/usr/bin/osascript', dialogArgs(d), { encoding: 'utf8' });
  return r.error ? null : dialogAnswer(r.stdout);
}

// Öppnar TV-vyn i webbläsaren, om inte NO_OPEN är satt.
function openTv(url, env = process.env) {
  const open = !env.NO_OPEN && openCommand(process.platform, url);
  if (open) spawn(open[0], open[1], { stdio: 'ignore', detached: true, ...open[2] }).on('error', () => {}).unref();
}

const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const stamp = () => new Date().toISOString();

// Startaren. paths = dataPaths(...), childArgs = argumenten till servern (samma fil, samma flaggor).
async function launch({ paths, port, env = process.env, execPath = process.execPath, childArgs = [], home }) {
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

  // Ligger appen kvar i skivavbilden eller där den laddades ner: be om att den flyttas till Appar.
  const kind = protectedLocation(real(execPath), real(home), process.platform);
  const move = moveAppDialog(kind);
  if (move) {
    log(`Appen körs från ${kind === 'volume' ? 'en skivavbild eller disk' : 'platsen där den laddades ner'} (${execPath}).`);
    const answer = showDialog(move, env);
    if (!env.NO_DIALOG && answer !== MOVE_GO_ON) { log('Avslutad: appen ska flyttas till Appar först.'); process.exit(0); }
    log('Fortsätter ändå.');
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

module.exports = { openLog, probe, probeSettled, showDialog, openTv, launch };
