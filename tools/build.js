'use strict';
// Bygger Frågekampen som en enda fil per plattform med Nodes Single Executable Applications (SEA).
//   node tools/build.js [--targets mac-arm64,mac-x64,win-x64] [--no-zip]
// Körs på en Mac (codesign behövs för Mac-filerna). Hämtar Node från nodejs.org och postject från npm,
// så den behöver nätet. Inga beroenden läggs till i projektet. Allt hamnar i dist/ (som git inte tar med).
// Se HANDOFF.md, "Packaging".
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const CACHE = path.join(DIST, 'cache');
const WORK = path.join(DIST, 'build');
const VERSION = process.version; // samma Node som bygger blobben, annars kan den inte läsas
const POSTJECT = 'postject@1.0.0-alpha.6';
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const BASE = `https://nodejs.org/dist/${VERSION}`;

const TARGETS = {
  'mac-arm64': { mac: true, archive: `node-${VERSION}-darwin-arm64.tar.gz`, inner: `node-${VERSION}-darwin-arm64/bin/node`, out: 'Fragekampen-mac-arm64', exe: 'Fragekampen' },
  'mac-x64': { mac: true, archive: `node-${VERSION}-darwin-x64.tar.gz`, inner: `node-${VERSION}-darwin-x64/bin/node`, out: 'Fragekampen-mac-x64', exe: 'Fragekampen' },
  'win-x64': { win: true, archive: 'win-x64/node.exe', out: 'Fragekampen-win-x64.exe', exe: 'Fragekampen.exe' },
};

function args() {
  const a = process.argv.slice(2);
  const i = a.indexOf('--targets');
  const list = i >= 0 ? (a[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean) : Object.keys(TARGETS);
  const bad = list.filter((t) => !TARGETS[t]);
  if (bad.length || !list.length) die(`Okänt mål: ${bad.join(', ') || '(inget)'}. Välj bland ${Object.keys(TARGETS).join(', ')}.`);
  return { targets: list, zip: !a.includes('--no-zip') };
}
function die(msg) { console.error(`\nBygget stoppades: ${msg}`); process.exit(1); }
const run = (cmd, argv, opts = {}) => execFileSync(cmd, argv, { stdio: 'inherit', ...opts });
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

// 1. Källkoden. Alla .js i projektroten (server.js, game.js, bank.js, egna.js, history.js, platform.js, questions*.js)
// och bank/*.js. bank/egna.json, state.json och history.json är användarens och kommer aldrig med.
function sources() {
  const list = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.js')).sort().map((f) => (dir ? `${dir}/${f}` : f));
  const files = [...list(''), ...list('bank')];
  for (const need of ['server.js', 'questions.js', 'bank/categories.js']) if (!files.includes(need)) die(`${need} saknas.`);
  return Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]));
}
// 2. Filerna som läses med sea.getAsset: sidorna och licenserna.
function assets() {
  const out = {};
  for (const dir of ['public', 'licenses']) for (const f of fs.readdirSync(path.join(ROOT, dir)).sort()) {
    if (f.startsWith('.')) continue;
    out[`${dir}/${f}`] = path.join(ROOT, dir, f);
  }
  out.LICENSE = path.join(ROOT, 'LICENSE');
  return out;
}
// Banken och omgångarna ska gå att läsa innan de byggs in, annars startar appen inte.
function validate() {
  const { loadAll } = require(path.join(ROOT, 'bank.js'));
  const { checkBoards } = require(path.join(ROOT, 'game.js'));
  const r = loadAll(ROOT);
  if (r.error) die(r.error);
  const p = checkBoards(r.boards);
  if (p) die(`Fel i questions.js: ${p}`);
  return r;
}

// 3. Node från nodejs.org, kontrollerad mot SHASUMS256.txt, sparad i dist/cache/<version>/.
function download(url, file) {
  console.log(`Hämtar ${url}`);
  const tmp = `${file}.part`;
  run('curl', ['-fsSL', '--proto', '=https', '--retry', '2', '-o', tmp, url]);
  fs.renameSync(tmp, file);
}
function nodeBinary(t, dir) {
  const cache = path.join(CACHE, VERSION);
  fs.mkdirSync(cache, { recursive: true });
  const sums = path.join(cache, 'SHASUMS256.txt');
  if (!fs.existsSync(sums)) download(`${BASE}/SHASUMS256.txt`, sums);
  const line = fs.readFileSync(sums, 'utf8').split('\n').find((l) => l.trim().endsWith(`  ${t.archive}`));
  if (!line) die(`${t.archive} finns inte i SHASUMS256.txt för ${VERSION}.`);
  const want = line.split(/\s+/)[0];
  const file = path.join(cache, t.archive.replace('/', '-'));
  if (!fs.existsSync(file)) download(`${BASE}/${t.archive}`, file);
  const got = sha256(fs.readFileSync(file));
  if (got !== want) { fs.renameSync(file, `${file}.bad`); die(`${t.archive} har fel kontrollsumma (${got}, väntade ${want}). Filen flyttades till .bad; kör igen.`); }
  console.log(`  ${t.archive}: kontrollsumman stämmer`);
  if (t.win) return fs.readFileSync(file);
  run('tar', ['-xzf', file, '-C', dir, t.inner]);
  return fs.readFileSync(path.join(dir, t.inner));
}

// Windows: node.exe är signerat av Node.js. Signaturen gäller inte efter injiceringen, så den tas bort (som signtool remove).
// Certificate Table är datakatalog 4 i PE-huvudet. Den nollas, filen kortas och CheckSum nollas.
function stripAuthenticode(buf) {
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') die('node.exe är inte en PE-fil.');
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  const entry = opt + (magic === 0x20b ? 112 : 96) + 4 * 8;
  const off = buf.readUInt32LE(entry), size = buf.readUInt32LE(entry + 4);
  if (!off || !size) return buf;
  buf.writeUInt32LE(0, entry);
  buf.writeUInt32LE(0, entry + 4);
  buf.writeUInt32LE(0, opt + 64);
  const rest = buf.subarray(off + size);
  return off + size <= buf.length && rest.every((b) => b === 0) ? buf.subarray(0, off) : buf;
}

// Ett litet zip-program, så att bygget inte beror på något mer. Unix-rättigheter följer med (körbar Mac-fil).
function zip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const dir = e.name.endsWith('/');
    const data = dir ? Buffer.alloc(0) : e.data;
    const packed = dir ? data : zlib.deflateRawSync(data, { level: 9 });
    const crc = dir ? 0 : zlib.crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(dir ? 0 : 8, 8);
    head.writeUInt16LE(time, 10); head.writeUInt16LE(date, 12); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(name.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE((3 << 8) | 20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(dir ? 0 : 8, 10); cen.writeUInt16LE(time, 12); cen.writeUInt16LE(date, 14); cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(packed.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(name.length, 28);
    const mode = dir ? 0o40755 : e.mode || 0o100644;
    cen.writeUInt32LE(((mode << 16) | (dir ? 0x10 : 0)) >>> 0, 38); cen.writeUInt32LE(offset, 42);
    locals.push(head, name, packed);
    centrals.push(cen, name);
    offset += head.length + name.length + packed.length;
  }
  const central = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}
// Instruktionerna som vanlig text: utan # och ** från Markdown. CRLF för Windows.
function instructions(win) {
  const md = fs.readFileSync(path.join(ROOT, 'docs', 'INSTALLATION.sv.md'), 'utf8');
  const txt = md.replace(/^#+\s*/gm, '').replace(/\*\*/g, '').replace(/`/g, '');
  return Buffer.from(win ? txt.replace(/\r?\n/g, '\r\n') : txt, 'utf8');
}
function packZip(t, binary) {
  const crlf = (b) => (t.win ? Buffer.from(b.toString('utf8').replace(/\r?\n/g, '\r\n')) : b);
  const entries = [
    { name: 'Fragekampen/' },
    { name: `Fragekampen/${t.exe}`, data: binary, mode: 0o100755 },
    { name: 'Fragekampen/Instruktioner.txt', data: instructions(t.win) },
    { name: 'Fragekampen/licenses/' },
    { name: 'Fragekampen/licenses/LICENSE-Fragekampen.txt', data: crlf(fs.readFileSync(path.join(ROOT, 'LICENSE'))) },
    ...fs.readdirSync(path.join(ROOT, 'licenses')).sort().map((f) => ({ name: `Fragekampen/licenses/${f}`, data: crlf(fs.readFileSync(path.join(ROOT, 'licenses', f))) })),
  ];
  const file = path.join(DIST, `${t.out.replace(/\.exe$/, '')}.zip`);
  fs.writeFileSync(file, zip(entries));
  return file;
}

function main() {
  const { targets, zip: wantZip } = args();
  if (!/^v22\./.test(VERSION)) die(`bygg med Node 22 (nu ${VERSION}).`);
  if (targets.some((t) => TARGETS[t].mac) && process.platform !== 'darwin') die('Mac-filerna kan bara byggas på en Mac (codesign).');
  const r = validate();
  console.log(`Banken: ${r.base.length} frågor, ${r.boards.length} omgångar. Node ${VERSION}.`);

  fs.mkdirSync(WORK, { recursive: true });
  const work = fs.mkdtempSync(path.join(WORK, 'run-'));
  // Paketet: startkoden (tools/sea-runtime.js) med källkoden inlagd som text.
  const src = sources();
  const runtime = fs.readFileSync(path.join(__dirname, 'sea-runtime.js'), 'utf8');
  const MARK = 'const SOURCES = __FK_SOURCES__;';
  if (runtime.split(MARK).length !== 2) die(`tools/sea-runtime.js ska ha raden ${MARK} en gång.`);
  const bundle = runtime.replace(MARK, () => `const SOURCES = ${JSON.stringify(src)};`);
  fs.writeFileSync(path.join(work, 'bundle.js'), bundle);
  const assetMap = assets();
  const config = {
    main: path.join(work, 'bundle.js'), output: path.join(work, 'sea-prep.blob'),
    disableExperimentalSEAWarning: true,
    // Samma blobb används för alla plattformar, så ingen snapshot och ingen kodcache (de är plattformsbundna).
    useSnapshot: false, useCodeCache: false,
    assets: assetMap,
  };
  fs.writeFileSync(path.join(work, 'sea-config.json'), JSON.stringify(config, null, 1));
  console.log(`Paket: ${Object.keys(src).length} filer med kod (${mb(bundle.length)}), ${Object.keys(assetMap).length} assets.`);
  run(process.execPath, ['--experimental-sea-config', path.join(work, 'sea-config.json')]);
  const blob = path.join(work, 'sea-prep.blob');

  const built = [];
  for (const name of targets) {
    const t = TARGETS[name];
    console.log(`\n== ${name} ==`);
    const dir = fs.mkdtempSync(path.join(work, `${name}-`));
    let bin = nodeBinary(t, dir);
    if (t.win) bin = stripAuthenticode(bin);
    const out = path.join(DIST, t.out);
    try { fs.unlinkSync(out); } catch { /* fanns inte */ }
    fs.writeFileSync(out, bin, { mode: 0o755 });
    if (t.mac) run('codesign', ['--remove-signature', out]);
    run('npx', ['--yes', POSTJECT, out, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', FUSE, ...(t.mac ? ['--macho-segment-name', 'NODE_SEA'] : [])],
      // npm:s cache i dist/cache/npm, så att ~/.npm inte rörs.
      { cwd: work, env: { ...process.env, npm_config_cache: path.join(CACHE, 'npm'), npm_config_update_notifier: 'false' } });
    if (t.mac) {
      run('codesign', ['--sign', '-', '--force', '--identifier', 'fragekampen', out]);
      run('codesign', ['--verify', '--strict', out]);
    }
    fs.chmodSync(out, 0o755);
    const data = fs.readFileSync(out);
    // Med zip läggs bara zip-filerna upp på GitHub Releases, så det är dem SHA256SUMS.txt (och CI:s attestering) gäller.
    built.push(wantZip ? packZip(t, data) : out);
  }

  // Arbetsmappen behövs inte längre (Node-filerna finns kvar i dist/cache/).
  fs.rmSync(work, { recursive: true, force: true });
  // Kontrollsummor för GitHub Releases: zip-filerna, eller de lösa filerna med --no-zip.
  const sums = built.map((f) => `${sha256(fs.readFileSync(f))}  ${path.basename(f)}`).join('\n');
  fs.writeFileSync(path.join(DIST, 'SHA256SUMS.txt'), `${sums}\n`);
  console.log('\nKlart:');
  if (wantZip) for (const t of targets) console.log(`  dist/${TARGETS[t].out}  ${mb(fs.statSync(path.join(DIST, TARGETS[t].out)).size)}`);
  for (const f of built) console.log(`  dist/${path.basename(f)}  ${mb(fs.statSync(f).size)}`);
  console.log('  dist/SHA256SUMS.txt');
}

main();
