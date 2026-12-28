'use strict';
// Bygger Frågekampen som en enda fil per plattform med Nodes Single Executable Applications (SEA).
//   node tools/build.js [--targets mac-arm64,mac-x64,win-x64] [--no-zip]
// Mac: en riktig app (Fragekampen.app) i en skivavbild (.dmg) att dra till Appar. Windows: en zip med Fragekampen.exe.
// Mac-filerna kan bara byggas på en Mac (codesign, hdiutil, iconutil); på andra datorer byggs bara Windows.
// Hämtar Node från nodejs.org och postject från npm, så den behöver nätet. Inga beroenden läggs till i projektet.
// Allt hamnar i dist/ (som git inte tar med). --no-zip: ingen .dmg och ingen zip, bara appen och .exe-filen.
// Versionen i appen: FRAGEKAMPEN_VERSION (t.ex. v1.2.3), annars den senaste git-taggen. Se HANDOFF.md, "Packaging".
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

// inner = Node-filen i arkivet, license = Nodes LICENSE i samma arkiv (den har också Nodes tredjepartslicenser).
// Mac: appen byggs i dist/<dir>/Fragekampen.app och packas i dist/<out>.dmg. Windows: dist/<out> och dist/Fragekampen-win-x64.zip.
const TARGETS = {
  'mac-arm64': { mac: true, archive: `node-${VERSION}-darwin-arm64.tar.gz`, inner: `node-${VERSION}-darwin-arm64/bin/node`, license: `node-${VERSION}-darwin-arm64/LICENSE`, dir: 'mac-arm64', out: 'Fragekampen-mac-arm64' },
  'mac-x64': { mac: true, archive: `node-${VERSION}-darwin-x64.tar.gz`, inner: `node-${VERSION}-darwin-x64/bin/node`, license: `node-${VERSION}-darwin-x64/LICENSE`, dir: 'mac-x64', out: 'Fragekampen-mac-x64' },
  'win-x64': { win: true, archive: `node-${VERSION}-win-x64.zip`, inner: `node-${VERSION}-win-x64/node.exe`, license: `node-${VERSION}-win-x64/LICENSE`, out: 'Fragekampen-win-x64.exe', exe: 'Fragekampen.exe' },
};
const APP_NAME = 'Fragekampen.app';
const BUNDLE_ID = 'io.github.danielhallbro.fragekampen';
// Node 22 kräver macOS 11 (Big Sur) eller senare.
const MIN_MACOS = '11.0';

function args() {
  const a = process.argv.slice(2);
  const i = a.indexOf('--targets');
  const chosen = i >= 0;
  let list = chosen ? (a[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean) : Object.keys(TARGETS);
  const bad = list.filter((t) => !TARGETS[t]);
  if (bad.length || !list.length) die(`Okänt mål: ${bad.join(', ') || '(inget)'}. Välj bland ${Object.keys(TARGETS).join(', ')}.`);
  if (process.platform !== 'darwin' && list.some((t) => TARGETS[t].mac)) {
    if (chosen) die('Mac-appen kan bara byggas på en Mac (codesign, hdiutil och iconutil).');
    list = list.filter((t) => !TARGETS[t].mac);
    console.log('Det här är ingen Mac, så Mac-appen hoppas över (den behöver codesign, hdiutil och iconutil). Bygger bara Windows.\n');
  }
  return { targets: list, zip: !a.includes('--no-zip') };
}
// Versionen i Info.plist: 1.2.3 ur FRAGEKAMPEN_VERSION (v1.2.3, v1.2.3-rc.1) eller den senaste git-taggen.
function version() {
  const pick = (v) => { const m = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})(?:[-.][0-9A-Za-z.-]+)?$/.exec(String(v).trim()); return m ? `${m[1]}.${m[2]}.${m[3]}` : null; };
  if (process.env.FRAGEKAMPEN_VERSION) return pick(process.env.FRAGEKAMPEN_VERSION) || die(`FRAGEKAMPEN_VERSION=${process.env.FRAGEKAMPEN_VERSION} är ingen version som v1.2.3.`);
  try { return pick(execFileSync('git', ['describe', '--tags', '--abbrev=0'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) || '0.0.0'; } catch { return '0.0.0'; }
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
  if (t.win) {
    const got = unzip(fs.readFileSync(file), [t.inner, t.license]);
    return { bin: got[t.inner], license: got[t.license] };
  }
  run('tar', ['-xzf', file, '-C', dir, t.inner, t.license]);
  return { bin: fs.readFileSync(path.join(dir, t.inner)), license: fs.readFileSync(path.join(dir, t.license)) };
}
// Läser några filer ur en zip (Nodes Windows-zip). Bara det vanliga formatet (ingen zip64), lagrat eller deflate.
function unzip(buf, names) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) die('Nodes zip går inte att läsa (inget slut).');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = {};
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) die('Nodes zip går inte att läsa (fel i innehållsförteckningen).');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    if (!names.includes(name)) continue;
    if (csize === 0xffffffff || size === 0xffffffff || local === 0xffffffff) die(`${name} är för stor för bygget (zip64).`);
    if (buf.readUInt32LE(local) !== 0x04034b50) die(`${name}: fel i zip-filen.`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    const data = method === 0 ? Buffer.from(raw) : method === 8 ? zlib.inflateRawSync(raw) : die(`${name}: okänd komprimering ${method}.`);
    if (data.length !== size || zlib.crc32(data) !== buf.readUInt32LE(p - (46 + nlen + xlen + clen) + 16)) die(`${name}: fel kontrollsumma i zip-filen.`);
    out[name] = data;
  }
  for (const n of names) if (!out[n]) die(`${n} saknas i Nodes zip.`);
  return out;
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
// Licenserna som följer med: spelets, typsnittets, NoSleeps, qrcode-generators och Nodes (Node är inbyggt i filen).
function licenseFiles(nodeLicense) {
  return [
    { name: 'LICENSE-Fragekampen.txt', data: fs.readFileSync(path.join(ROOT, 'LICENSE')) },
    ...fs.readdirSync(path.join(ROOT, 'licenses')).filter((f) => !f.startsWith('.')).sort().map((f) => ({ name: f, data: fs.readFileSync(path.join(ROOT, 'licenses', f)) })),
    { name: 'node-LICENSE.txt', data: nodeLicense },
  ];
}
function packZip(t, binary, nodeLicense) {
  const crlf = (b) => Buffer.from(b.toString('utf8').replace(/\r?\n/g, '\r\n'));
  const entries = [
    { name: 'Fragekampen/' },
    { name: `Fragekampen/${t.exe}`, data: binary, mode: 0o100755 },
    { name: 'Fragekampen/Instruktioner.txt', data: instructions(true) },
    { name: 'Fragekampen/licenses/' },
    ...licenseFiles(nodeLicense).map((f) => ({ name: `Fragekampen/licenses/${f.name}`, data: crlf(f.data) })),
  ];
  const file = path.join(DIST, `${t.out.replace(/\.exe$/, '')}.zip`);
  fs.writeFileSync(file, zip(entries));
  return file;
}

// ---- Mac-appen ----
const xml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function infoPlist(ver, icon) {
  const keys = {
    CFBundleDevelopmentRegion: 'sv', CFBundleInfoDictionaryVersion: '6.0', CFBundlePackageType: 'APPL',
    CFBundleName: 'Frågekampen', CFBundleDisplayName: 'Frågekampen', CFBundleIdentifier: BUNDLE_ID, CFBundleExecutable: 'Fragekampen',
    CFBundleShortVersionString: ver, CFBundleVersion: ver, LSMinimumSystemVersion: MIN_MACOS,
    LSApplicationCategoryType: 'public.app-category.trivia-games',
    ...(icon ? { CFBundleIconFile: 'Fragekampen' } : {}),
    // Node har ingen Cocoa-händelseloop. Med en ikon i Dock skulle macOS visa appen som "svarar inte".
    // Utan Dock-ikon (LSUIElement) syns appen bara som TV-vyn i webbläsaren, och stängs med knappen där.
    LSUIElement: true, NSHighResolutionCapable: true,
  };
  const body = Object.entries(keys).map(([k, v]) => `\t<key>${k}</key>\n\t${typeof v === 'boolean' ? `<${v}/>` : `<string>${xml(v)}</string>`}`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n${body}\n</dict>\n</plist>\n`;
}
// En enkel PNG (RGBA) utan program: zlib och crc32 finns i Node.
function png(w, h, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(rows, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// Ikonen: en stor gul buzzerknapp på spelets mörkgröna bakgrund (färgerna från style.css), ritad punkt för punkt.
function iconPixels(n) {
  const out = Buffer.alloc(n * n * 4), S = 3;
  const PINE = [20, 52, 44], LINE = [47, 90, 77], YELLOW = [245, 183, 49], DARK = [196, 132, 20], PAPER = [247, 238, 219];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      const u = (x + (sx + 0.5) / S) / n, v = (y + (sy + 0.5) / S) / n;
      // Rundad ruta med marginal, som macOS-ikoner.
      const m = 0.1, rad = 0.18, qx = Math.max(Math.abs(u - 0.5) - (0.5 - m - rad), 0), qy = Math.max(Math.abs(v - 0.5) - (0.5 - m - rad), 0);
      if (Math.hypot(qx, qy) > rad) continue;
      const d = Math.hypot(u - 0.5, v - 0.53);
      let c = PINE;
      if (d < 0.3) c = LINE;
      if (d < 0.26) c = DARK;
      if (Math.hypot(u - 0.5, v - 0.5) < 0.24) c = YELLOW;
      if (Math.hypot(u - 0.43, v - 0.42) < 0.06) c = PAPER;
      r += c[0]; g += c[1]; b += c[2]; a += 255;
    }
    const k = (y * n + x) * 4, cnt = a / 255 || 1;
    out[k] = r / cnt; out[k + 1] = g / cnt; out[k + 2] = b / cnt; out[k + 3] = a / (S * S);
  }
  return out;
}
// Fragekampen.icns med iconutil. Valfri: går det inte blir appen utan egen ikon.
function makeIcon(work) {
  const set = path.join(work, 'Fragekampen.iconset');
  fs.mkdirSync(set, { recursive: true });
  for (const base of [16, 32, 128, 256, 512]) {
    for (const [scale, suffix] of [[1, ''], [2, '@2x']]) {
      const n = base * scale;
      fs.writeFileSync(path.join(set, `icon_${base}x${base}${suffix}.png`), png(n, n, iconPixels(n)));
    }
  }
  const icns = path.join(work, 'Fragekampen.icns');
  try { run('iconutil', ['-c', 'icns', '-o', icns, set]); return icns; } catch (e) { console.log(`  Ingen ikon (iconutil: ${e.message}).`); return null; }
}
// Appaketet: Contents/Info.plist, Contents/MacOS/Fragekampen, Contents/Resources (ikonen och licenserna). Ad hoc-signerat.
function buildApp(t, binary, nodeLicense, ver, icon) {
  const app = path.join(DIST, t.dir, APP_NAME);
  fs.rmSync(app, { recursive: true, force: true });
  const C = path.join(app, 'Contents');
  for (const d of ['MacOS', 'Resources/licenses']) fs.mkdirSync(path.join(C, d), { recursive: true });
  fs.writeFileSync(path.join(C, 'Info.plist'), infoPlist(ver, !!icon));
  fs.writeFileSync(path.join(C, 'PkgInfo'), 'APPL????');
  fs.writeFileSync(path.join(C, 'MacOS', 'Fragekampen'), binary, { mode: 0o755 });
  if (icon) fs.copyFileSync(icon, path.join(C, 'Resources', 'Fragekampen.icns'));
  for (const f of licenseFiles(nodeLicense)) fs.writeFileSync(path.join(C, 'Resources', 'licenses', f.name), f.data);
  run('plutil', ['-lint', path.join(C, 'Info.plist')]);
  run('codesign', ['--force', '--deep', '--sign', '-', app]);
  run('codesign', ['--verify', '--deep', '--strict', app]);
  return app;
}
// Skivavbilden: appen, en genväg till Appar, instruktionerna och licenserna. Komprimerad (UDZO), skrivskyddad.
function packDmg(t, app, nodeLicense, work) {
  const stage = path.join(work, `dmg-${t.dir}`);
  fs.mkdirSync(path.join(stage, 'licenses'), { recursive: true });
  // ditto behåller signaturen och rättigheterna i appaketet.
  run('ditto', [app, path.join(stage, APP_NAME)]);
  fs.symlinkSync('/Applications', path.join(stage, 'Applications'));
  fs.writeFileSync(path.join(stage, 'Instruktioner.txt'), instructions(false));
  for (const f of licenseFiles(nodeLicense)) fs.writeFileSync(path.join(stage, 'licenses', f.name), f.data);
  const file = path.join(DIST, `${t.out}.dmg`);
  // hdiutil misslyckas ibland tillfälligt ("Resource busy"), särskilt på GitHubs maskiner. Tre försök.
  for (let i = 1; ; i++) {
    try {
      run('hdiutil', ['create', '-volname', 'Frågekampen', '-srcfolder', stage, '-fs', 'HFS+', '-format', 'UDZO', '-imagekey', 'zlib-level=9', '-ov', file]);
      break;
    } catch (e) {
      if (i === 3) die(`hdiutil kunde inte skapa ${path.basename(file)}: ${e.message}`);
      console.log(`  hdiutil misslyckades, försöker igen (${i}/3).`);
      execFileSync('sleep', ['3']);
    }
  }
  return file;
}

function main() {
  const { targets, zip: wantZip } = args();
  if (!/^v22\./.test(VERSION)) die(`bygg med Node 22 (nu ${VERSION}).`);
  const r = validate();
  const ver = version();
  console.log(`Banken: ${r.base.length} frågor, ${r.boards.length} omgångar. Node ${VERSION}. Version ${ver}.`);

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

  const built = [], shown = [];
  const icon = targets.some((n) => TARGETS[n].mac) ? makeIcon(work) : null;
  for (const name of targets) {
    const t = TARGETS[name];
    console.log(`\n== ${name} ==`);
    const dir = fs.mkdtempSync(path.join(work, `${name}-`));
    let { bin, license } = nodeBinary(t, dir);
    if (t.win) bin = stripAuthenticode(bin);
    // Mac: filen injiceras i arbetsmappen och läggs sedan i appaketet. Windows: direkt i dist/.
    const out = t.mac ? path.join(dir, 'Fragekampen') : path.join(DIST, t.out);
    try { fs.unlinkSync(out); } catch { /* fanns inte */ }
    fs.writeFileSync(out, bin, { mode: 0o755 });
    if (t.mac) run('codesign', ['--remove-signature', out]);
    run('npx', ['--yes', POSTJECT, out, 'NODE_SEA_BLOB', blob, '--sentinel-fuse', FUSE, ...(t.mac ? ['--macho-segment-name', 'NODE_SEA'] : [])],
      // npm:s cache i dist/cache/npm, så att ~/.npm inte rörs.
      { cwd: work, env: { ...process.env, npm_config_cache: path.join(CACHE, 'npm'), npm_config_update_notifier: 'false' } });
    fs.chmodSync(out, 0o755);
    const data = fs.readFileSync(out);
    if (t.mac) {
      // Äldre byggen lade en lös fil och en zip här. De ersätts av appen och skivavbilden.
      for (const old of [path.join(DIST, t.out), path.join(DIST, `${t.out}.zip`)]) fs.rmSync(old, { force: true });
      const app = buildApp(t, data, license, ver, icon);
      shown.push(path.join(app, 'Contents', 'MacOS', 'Fragekampen'));
      // Med --no-zip blir det ingen skivavbild, och då gäller kontrollsummorna filen i appen.
      built.push(wantZip ? packDmg(t, app, license, work) : path.join(app, 'Contents', 'MacOS', 'Fragekampen'));
    } else {
      shown.push(out);
      // Med zip läggs bara zip-filen (och skivavbilderna) upp på GitHub Releases, så det är dem SHA256SUMS.txt (och CI:s attestering) gäller.
      built.push(wantZip ? packZip(t, data, license) : out);
    }
  }

  // Arbetsmappen behövs inte längre (Node-filerna finns kvar i dist/cache/).
  fs.rmSync(work, { recursive: true, force: true });
  // Kontrollsummor för GitHub Releases: zip-filerna, eller de lösa filerna med --no-zip.
  const sums = built.map((f) => `${sha256(fs.readFileSync(f))}  ${path.relative(DIST, f)}`).join('\n');
  fs.writeFileSync(path.join(DIST, 'SHA256SUMS.txt'), `${sums}\n`);
  console.log('\nKlart:');
  if (wantZip) for (const f of shown) console.log(`  dist/${path.relative(DIST, f)}  ${mb(fs.statSync(f).size)}`);
  for (const f of built) console.log(`  dist/${path.relative(DIST, f)}  ${mb(fs.statSync(f).size)}`);
  console.log('  dist/SHA256SUMS.txt');
}

main();
