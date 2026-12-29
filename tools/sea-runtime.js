'use strict';
// The startup code in the packaged app. tools/build.js puts it first in the package and replaces __FK_SOURCES__ with the source code
// for server.js, game.js, bank.js, egna.js, history.js, platform.js, questions*.js and bank/*.js.
// Not run with node server.js.
//
// In a Single Executable Application, require can only load Node's own modules. This file gives each built-in
// file its own require that finds the other built-in files in a fake folder (ROOT), and that can read files on
// disk for the user's own questions.js in ~/Frågekampen. The pages in public/ and the licenses are SEA assets.
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const sea = require('node:sea');
const { isBuiltin } = require('node:module');
const nativeRequire = require;

const SOURCES = __FK_SOURCES__;
// The fake folder the built-in files are in. It doesn't exist on disk.
const ROOT = path.resolve(path.sep, 'fragekampen-inbyggd');
const WRAP = ['exports', 'require', 'module', '__filename', '__dirname'];
const cache = new Map();

// The path inside ROOT with / as separator, '' for ROOT itself, or null if it is outside.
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
    // A file on disk: the user's own questions.js and what it loads.
    for (const f of [abs, `${abs}.js`]) if (isFile(f)) return load(f, () => fs.readFileSync(f, 'utf8'));
    // If a file next to the user's questions.js is missing, the built-in one is used, e.g. ./questions-expat.js.
    if (fromDisk && !path.isAbsolute(id)) {
      const k = embeddedKey(path.resolve(ROOT, id));
      if (k) return loadEmbedded(k);
    }
    const e = new Error(`Hittar inte ${id} (${abs}).`);
    e.code = 'MODULE_NOT_FOUND';
    throw e;
  };
}

// What server.js gets from require('fragekampen:embedded').
const API = {
  root: ROOT,
  // Like fs.readdirSync, but for the built-in folders (bank/).
  readdir(dir) {
    const r = inside(path.resolve(dir));
    if (r === null) return fs.readdirSync(dir);
    const prefix = r ? `${r}/` : '';
    const names = Object.keys(SOURCES).filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/')).map((k) => k.slice(prefix.length));
    if (!names.length) { const e = new Error(`Mappen ${dir} finns inte i den packade appen.`); e.code = 'ENOENT'; throw e; }
    return names.sort();
  },
  // A file from public/ or licenses/ as a Buffer.
  asset(name) { return Buffer.from(sea.getAsset(name)); },
};

loadEmbedded('server.js');
