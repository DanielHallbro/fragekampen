'use strict';
// Runs music.js against a fake AudioContext and checks the scheduling.
const vm = require('node:vm'), fs = require('node:fs');
const src = fs.readFileSync(process.argv[2] || require('node:path').resolve(__dirname, '..', '..', 'public', 'music.js'), 'utf8');
let now = 0, intervals = [], timeouts = [];
const stats = { osc: 0, unstopped: 0, badStop: 0, nan: 0, src: 0, nodes: 0, peak: {} };
const P = (v = 0) => ({ value: v, ev: [], setValueAtTime(x, t) { chk(x, t); this.ev.push(['set', x, t]); }, linearRampToValueAtTime(x, t) { chk(x, t); this.ev.push(['lin', x, t]); },
  exponentialRampToValueAtTime(x, t) { chk(x, t); if (x <= 0) throw new Error('exp to 0'); this.ev.push(['exp', x, t]); },
  setTargetAtTime(x, t, c) { chk(x, t); if (!(c > 0)) throw new Error('bad tau ' + c); this.ev.push(['tgt', x, t, c]); }, cancelScheduledValues() {}, cancelAndHoldAtTime() {} });
function chk(x, t) { if (!Number.isFinite(x) || !Number.isFinite(t)) stats.nan++; }
const all = [];
class Node { constructor() { stats.nodes++; this.outs = []; } connect(n) { this.outs.push(n); return n; } disconnect() { this.outs = []; } }
class Osc extends Node { constructor() { super(); stats.osc++; this.frequency = P(440); this.detune = P(); all.push(this); } start(t) { this.t0 = t; } stop(t) { this.t1 = t; } }
const ac = { state: 'running', sampleRate: 48000, get currentTime() { return now; }, destination: new Node(),
  createGain: () => Object.assign(new Node(), { gain: P(1) }), createOscillator: () => new Osc(),
  createBiquadFilter: () => Object.assign(new Node(), { frequency: P(350), Q: P(1), type: '' }),
  createBuffer: (c, n, sr) => ({ sampleRate: sr, getChannelData: () => new Float32Array(n) }),
  createBufferSource: () => { stats.src++; return Object.assign(new Node(), { start() {} }); } };
const ctx = { log: [], Math, setInterval: (f) => intervals.push(f), setTimeout: (f, ms) => timeouts.push([now + ms / 1000, f]), console };
vm.createContext(ctx);
// Every tick and bell is logged with audio time, frequency and volume, and which track is playing.
const ticked = src.replace('const tick = (ac, out, t, freq, vol) => {', 'const tick = (ac, out, t, freq, vol) => { ticks.push([t, freq, vol, cur]);')
  .replace("if (kind === 'bell') {", "if (kind === 'bell') { bells.push([t, freq, cur]);");
if (ticked === src) throw new Error('could not hook in the logging');
ctx.ticks = []; ctx.bells = []; ctx.cur = null;
vm.runInContext(ticked + ';const _ps=playStep;playStep=function(ac,out,n,i,t,s,el){cur=n;if(n==="final")log.push([t,s,el,i]);return _ps(ac,out,n,i,t,s,el)};this.createMusic=createMusic;this.TRACKS=TRACKS;', ctx);
const set = ctx.createMusic(ac);
const run = (sec) => { const end = now + sec; while (now < end) { now += 0.2; intervals.forEach((f) => f()); timeouts = timeouts.filter(([t, f]) => (t <= now ? (f(), false) : true)); } };
// A fake game: quick track changes and on/off.
const seq = [['hiss', 0, 5], ['fraga', 1, 4], ['fraga', 0, 3], [null, 0, 0.2], ['fraga', 0, 0.1], ['hiss', 0, 0.05], ['vanta', 0, 6], ['final', 0, 62], ['vanta', 0, 4], ['vanta', 1, 20], [null, 0, 1], ['hiss', 0, 3]];
for (const [n, q, s] of seq) { const before = stats.osc; set(n, !!q); run(s); console.log(String(n).padEnd(6), q ? 'quiet' : '     ', s + 's', 'osc/s', ((stats.osc - before) / s).toFixed(0)); }
for (const o of all) { if (o.t1 === undefined) stats.unstopped++; else if (!(o.t1 > o.t0) || o.t1 - o.t0 > 12) stats.badStop++; }
for (const [k, T] of Object.entries(ctx.TRACKS)) console.log(k, 'step', T.step.toFixed(3), 'bar s', (T.step * T.bar).toFixed(2), 'loop s', (T.step * T.bar * T.chords.length).toFixed(1));
console.log(stats);
// The final question's timeline.
const L = ctx.log, t0 = L[0][0];
const bpm = (s) => (60 / s / 4).toFixed(1);
let prev = null;
for (const [t, s, el, i] of L) { const b = bpm(s); if (b !== prev) { console.log('el', el.toFixed(3), 'wall', (t - t0).toFixed(3), 'bpm', b, 'step', i); prev = b; } }
const f45 = L.find(([, , el]) => el >= 45); console.log('first 16th-tick step at el', f45[2].toFixed(3));
const f30 = L.find(([, , el]) => el >= 30); console.log('first fast step at el', f30[2].toFixed(3));
console.log('final steps', L.length, 'last el', L[L.length - 1][2].toFixed(2));

// The final's clock: from 45 s one tick per whole second, on whole seconds, and nothing faster.
const fin = ctx.ticks.filter((x) => x[3] === 'final').map(([t, f, v]) => [t - t0, f, v]);
const late = fin.filter(([el]) => el >= 45 - 1e-6 && el < 62);
const bad = [];
const want = Array.from({ length: 15 }, (_, i) => 45 + i);
const got = late.map(([el]) => el);
if (got.length !== want.length) bad.push(`ticks after 45 s: expected ${want.length}, got ${got.length}`);
for (const [i, el] of got.entries()) if (Math.abs(el - want[i]) > 1e-6) bad.push(`tick ${i}: expected at ${want[i]} s, got ${el.toFixed(4)} s`);
for (let i = 1; i < late.length; i++) if (late[i][1] === late[i - 1][1]) bad.push(`tick and tock do not alternate at ${got[i]} s`);
const music = fin.filter(([el]) => el < 45);
const maxMusic = Math.max(...music.map(([, , v]) => v));
if (!late.every(([, , v]) => v > maxMusic)) bad.push('the seconds clock is not louder than the ticking before it');
const finBells = ctx.bells.filter((x) => x[2] === 'final').map(([t, f]) => [t - t0, f]);
const bellEl = finBells.filter(([el]) => el >= 54).map(([el]) => el);
if (bellEl.length !== 5 || bellEl.some((el, i) => Math.abs(el - (55 + i)) > 1e-6)) bad.push(`bells: expected 5 at 55-59 s, got ${bellEl.map((x) => x.toFixed(3)).join(', ')}`);
console.log('final ticks 45-60 s at', got.map((x) => x.toFixed(3)).join(' '));
console.log('final ticks before 45 s', music.length, 'max vol', maxMusic, '| after 45 s vol', late.map(([, , v]) => v).join(','));
console.log('bells', bellEl.map((x) => x.toFixed(3)).join(' '));
// The same when the page reloads in the middle of the countdown, 47.3 s in.
{
  const before = ctx.ticks.length, t1 = now;
  set(null); run(0.4); set('final', false, 47300); run(14);
  // The track's start in audio time is the audio time when it was set minus 47.3 s.
  const re = ctx.ticks.slice(before).filter((x) => x[3] === 'final').map(([t]) => t - (t1 + 0.4 - 47.3));
  console.log('after reload at 47.3 s:', re.map((x) => x.toFixed(3)).join(' '));
  if (re.length !== 12 || re.some((x, i) => Math.abs(x - (48 + i)) > 1e-3)) bad.push(`wrong ticks after the reload: expected 12 at 48-59 s, got ${re.map((x) => x.toFixed(3)).join(', ')}`);
}
if (bad.length) { console.log('FAIL: ' + bad.join('\nFAIL: ')); process.exitCode = 1; } else console.log('final clock OK');
