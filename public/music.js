'use strict';
// Egen bakgrundsmusik som spelas direkt i webbläsaren, utan ljudfiler.
// "hiss" är lugn bossa för tavlan. "fundera" är stilla spänning för frågorna.
const hz = (n) => 440 * 2 ** ((n - 69) / 12);

// Ett taktslag är två steg. Toner anges som midinummer.
const TRACKS = {
  hiss: { step: 60 / 98 / 2, level: 0.5, chords: [
    [41, [57, 60, 64, 67]], [38, [57, 60, 64, 65]], [43, [58, 62, 65, 69]], [36, [58, 62, 64, 69]],
    [45, [55, 60, 64, 67]], [38, [57, 60, 65, 69]], [46, [57, 62, 65, 69]], [36, [58, 62, 65, 69]] ],
    // [steg, ton, längd i steg] för varje takt
    melody: [
      [[0, 72, 3], [3, 69, 1], [4, 67, 3]], [[1, 65, 1], [2, 67, 1], [3, 69, 4]], [[2, 70, 2], [4, 69, 1], [5, 65, 3]], [[0, 67, 5]],
      [[1, 72, 2], [3, 74, 1], [4, 72, 3]], [[0, 69, 2], [3, 65, 4]], [[1, 62, 1], [2, 65, 1], [3, 69, 1], [4, 70, 3]], [[0, 67, 6]] ] },
  fundera: { step: 60 / 84 / 2, level: 0.55, chords: [
    [45, [57, 60, 64, 71]], [41, [57, 60, 64, 67]], [38, [57, 62, 65, 69]], [40, [57, 59, 64, 69]] ],
    pluck: [0, 2, 3, 1, 2, 3, 1, 2] },
};

let noise = null;
function voice(ac, out, t, freq, dur, vol, kind) {
  const g = ac.createGain();
  g.connect(out);
  const osc = (type, f, amount, detune = 0) => {
    const o = ac.createOscillator(), a = ac.createGain();
    o.type = type; o.frequency.value = f; o.detune.value = detune; a.gain.value = amount;
    o.connect(a).connect(g); o.start(t); o.stop(t + dur + 0.6);
    return o;
  };
  const shape = (attack, sustain, release) => {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.setTargetAtTime(vol * sustain, t + attack, dur / 3);
    g.gain.setTargetAtTime(0, t + Math.max(dur, attack), release);
  };
  if (kind === 'keys') { osc('sine', freq, 1); osc('sine', freq * 2, 0.18); shape(0.008, 0.3, 0.09); }
  if (kind === 'bass') { osc('sine', freq, 1); osc('triangle', freq, 0.35); shape(0.015, 0.5, 0.06); }
  if (kind === 'flute') {
    const o = osc('sine', freq, 1); osc('triangle', freq, 0.2);
    const lfo = ac.createOscillator(), depth = ac.createGain();
    lfo.frequency.value = 5; depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(freq * 0.005, t + 0.5);
    lfo.connect(depth).connect(o.frequency); lfo.start(t); lfo.stop(t + dur + 0.6);
    shape(0.05, 0.75, 0.1);
  }
  if (kind === 'pluck') { osc('sine', freq, 1); osc('sine', freq * 4, 0.12); shape(0.005, 0.05, 0.08); }
  if (kind === 'pad') { osc('sine', freq, 0.7, -5); osc('triangle', freq, 0.3, 5); shape(0.5, 0.9, 0.2); }
}
function shaker(ac, out, t, vol) {
  if (!noise || noise.sampleRate !== ac.sampleRate) {
    noise = ac.createBuffer(1, Math.round(ac.sampleRate * 0.1), ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noise; f.type = 'highpass'; f.frequency.value = 6500;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  s.connect(f).connect(g).connect(out); s.start(t);
}
function playStep(ac, out, name, i, t) {
  const T = TRACKS[name], s = T.step, k = i % 8, bar = Math.floor(i / 8) % T.chords.length;
  const round = Math.floor(i / 8 / T.chords.length);
  const [root, chord] = T.chords[bar];
  if (name === 'hiss') {
    if ((bar % 2 ? [1, 4, 6] : [0, 3, 6]).includes(k)) chord.forEach((n) => voice(ac, out, t, hz(n), s * 1.6, 0.07, 'keys'));
    if (k === 0 || k === 4) voice(ac, out, t, hz(k ? root + 7 : root), s * 2.6, 0.22, 'bass');
    if (k === 3 || k === 7) voice(ac, out, t, hz(k === 3 ? root + 7 : root), s * 0.8, 0.12, 'bass');
    shaker(ac, out, t, k % 2 ? 0.018 : 0.035);
    // Melodin vilar vartannat varv, så att den inte tjatar.
    if (round % 2 === 0) for (const [at, n, len] of T.melody[bar]) if (at === k) voice(ac, out, t, hz(n), s * len, 0.13, 'flute');
  } else {
    if (k === 0) { chord.slice(0, 3).forEach((n) => voice(ac, out, t, hz(n), s * 7.5, 0.05, 'pad')); voice(ac, out, t, hz(root), s * 3, 0.2, 'bass'); }
    if (k === 4) voice(ac, out, t, hz(root), s * 2, 0.1, 'bass');
    voice(ac, out, t, hz(chord[T.pluck[k]] + 12), s * 1.2, k % 4 ? 0.06 : 0.09, 'pluck');
  }
}

function createMusic(ac) {
  let name = null, out = null, i = 0, next = 0;
  const fill = () => {
    if (!name || ac.state !== 'running') return;
    if (next < ac.currentTime) next = ac.currentTime + 0.1;
    while (next < ac.currentTime + 1.2) { playStep(ac, out, name, i++, next); next += TRACKS[name].step; }
  };
  setInterval(fill, 200);
  return (want) => {
    if (want === name) return;
    if (out) {
      const old = out;
      old.gain.cancelScheduledValues(ac.currentTime);
      old.gain.setTargetAtTime(0, ac.currentTime, 0.15);
      setTimeout(() => old.disconnect(), 1500);
    }
    name = want; out = null;
    if (!name) return;
    out = ac.createGain();
    out.gain.setValueAtTime(0, ac.currentTime);
    out.gain.setTargetAtTime(TRACKS[name].level, ac.currentTime, 0.4);
    out.connect(ac.destination);
    i = 0; next = ac.currentTime + 0.2;
    fill();
  };
}
