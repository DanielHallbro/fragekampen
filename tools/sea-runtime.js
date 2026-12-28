'use strict';
// Startkoden i den packade appen. tools/build.js lägger den först i paketet och byter __FK_SOURCES__ mot källkoden
// för server.js, game.js, bank.js, egna.js, history.js, platform.js, questions*.js och bank/*.js.
// Körs inte med node server.js.
//
// I en Single Executable Application kan require bara läsa Nodes egna moduler. Den här filen ger varje inbyggd
// fil ett eget require som hittar de andra inbyggda filerna i en låtsasmapp (ROOT), och som kan läsa filer på
// disken för användarens egen questions.js i ~/Frågekampen. Sidorna i public/ och licenserna är SEA-assets.
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const sea = require('node:sea');
const { isBuiltin } = require('node:module');
const nativeRequire = require;

const SOURCES = __FK_SOURCES__;
// Låtsasmappen som de inbyggda filerna ligger i. Den finns inte på disken.
const ROOT = path.resolve(path.sep, 'fragekampen-inbyggd');
const WRAP = ['exports', 'require', 'module', '__filename', '__dirname'];
const cache = new Map();

// Sökvägen inuti ROOT med / som avgränsare, '' för ROOT själv, eller null om den ligger utanför.
function inside(abs) {
  const r = path.relative(ROOT, abs);
  if (r === '') return '';
  return r.startsWith('..') || path.isAbsolute(r) ? null : r.split(path.sep).join('/');
}
function embeddedKey(abs) {
  const r = inside(abs);
  if (!r) return null;
  if (Object.hasOwn(SOURCES, r)) return r;
  if (Object.hasOwn(SOURCES, `${r}.js`)) return `${r}.js`;
  return null;
}
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };

function load(file, read) {
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {}, id: file, filename: file, loaded: false };
  cache.set(file, module);
  try {
    const code = read();
    if (file.endsWith('.json')) module.exports = JSON.parse(code);
    else vm.compileFunction(code, WRAP, { filename: file }).call(module.exports, module.exports, makeRequire(file), module, file, path.dirname(file));
  } catch (e) { cache.delete(file); throw e; }
  module.loaded = true;
  return module.exports;
}
const loadEmbedded = (key) => load(path.join(ROOT, ...key.split('/')), () => SOURCES[key]);

function makeRequire(from) {
  const dir = path.dirname(from), fromDisk = inside(from) === null;
  return function require(id) {
    if (id === 'fragekampen:embedded') return API;
    if (typeof id !== 'string') throw new TypeError('require: id ska vara text.');
    if (isBuiltin(id)) return nativeRequire(id);
    if (!/^\.\.?([/\\]|$)/.test(id) && !path.isAbsolute(id)) {
      const e = new Error(`Modulen "${id}" finns inte i den packade appen. Bara Nodes egna moduler och filer med ./ går att läsa.`);
      e.code = 'MODULE_NOT_FOUND';
      throw e;
    }
    const abs = path.resolve(dir, id);
    const key = embeddedKey(abs);
    if (key) return loadEmbedded(key);
    // En fil på disken: användarens egen questions.js och det den läser.
    for (const f of [abs, `${abs}.js`]) if (isFile(f)) return load(f, () => fs.readFileSync(f, 'utf8'));
    // Saknas en fil bredvid användarens questions.js tas den inbyggda, t.ex. ./questions-expat.js.
    if (fromDisk && !path.isAbsolute(id)) {
      const k = embeddedKey(path.resolve(ROOT, id));
      if (k) return loadEmbedded(k);
    }
    const e = new Error(`Hittar inte ${id} (${abs}).`);
    e.code = 'MODULE_NOT_FOUND';
    throw e;
  };
}

// Det som server.js får av require('fragekampen:embedded').
const API = {
  root: ROOT,
  // Som fs.readdirSync, men för de inbyggda mapparna (bank/).
  readdir(dir) {
    const r = inside(path.resolve(dir));
    if (r === null) return fs.readdirSync(dir);
    const prefix = r ? `${r}/` : '';
    const names = Object.keys(SOURCES).filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/')).map((k) => k.slice(prefix.length));
    if (!names.length) { const e = new Error(`Mappen ${dir} finns inte i den packade appen.`); e.code = 'ENOENT'; throw e; }
    return names.sort();
  },
  // En fil från public/ eller licenses/ som Buffer.
  asset(name) { return Buffer.from(sea.getAsset(name)); },
};

loadEmbedded('server.js');
