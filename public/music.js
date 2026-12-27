'use strict';
// Egen bakgrundsmusik som spelas direkt i webbläsaren, utan ljudfiler.
// "hiss" är lugn bossa för tavlan.
// "fraga" är spänd tänkarmusik med tickande klocka medan en fråga visas.
// "final" är dramatisk musik för slutfrågans 60 sekunder.
// "vanta" är stilla spänning kring slutfrågan: insatser, rättning och svaren.
const hz = (n) => 440 * 2 ** ((n - 69) / 12);

// step är ett steg i sekunder och bar är antal steg per takt. Toner anges som midinummer.
// chords är [bas, ackord] för varje takt och melody är [steg, ton, längd i steg] för varje takt.
const TRACKS = {
  // F-dur, 98 slag i minuten, åttondelar. Elpiano, bas, flöjt och shaker.
  hiss: { step: 60 / 98 / 2, bar: 8, level: 0.5, chords: [
    [41, [57, 60, 64, 67]], [38, [57, 60, 64, 65]], [43, [58, 62, 65, 69]], [36, [58, 62, 64, 69]],
    [45, [55, 60, 64, 67]], [38, [57, 60, 65, 69]], [46, [57, 62, 65, 69]], [36, [58, 62, 65, 69]] ],
    melody: [
      [[0, 72, 3], [3, 69, 1], [4, 67, 3]], [[1, 65, 1], [2, 67, 1], [3, 69, 4]], [[2, 70, 2], [4, 69, 1], [5, 65, 3]], [[0, 67, 5]],
      [[1, 72, 2], [3, 74, 1], [4, 72, 3]], [[0, 69, 2], [3, 65, 4]], [[1, 62, 1], [2, 65, 1], [3, 69, 1], [4, 70, 3]], [[0, 67, 6]] ] },
  // E-moll med frygisk F över E, 108 slag, sextondelar. Klocka, pulserande bas, stråkmatta och celesta.
  fraga: { step: 60 / 108 / 4, bar: 16, level: 0.5, chords: [
    [40, [52, 55, 59, 66]], [40, [53, 57, 60, 64]], [40, [52, 57, 60, 64]], [47, [51, 54, 57, 59]] ],
    melody: [
      [[0, 71, 4], [6, 67, 2], [8, 66, 6]], [[2, 72, 4], [8, 71, 6]], [[0, 69, 4], [6, 72, 2], [8, 76, 6]], [[4, 75, 4], [10, 71, 6]] ] },
  // C-moll, 132 slag, sextondelar. Stråkostinato, pukor, klocka, sedan stråkmatta och mässing.
  // speed ger tempot som faktor efter så många sekunder: från 28,5 s ökar det mjukt till 160 slag vid 30 s.
  final: { step: 60 / 132 / 4, bar: 16, level: 0.55,
    speed: (el) => 1 + (160 / 132 - 1) * Math.min(1, Math.max(0, (el - 28.5) / 1.5)), chords: [
    [36, [48, 51, 55, 60]], [44, [48, 51, 56, 60]], [41, [48, 53, 56, 60]], [43, [47, 50, 55, 59]] ],
    melody: [
      [[0, 67, 8], [8, 70, 4], [12, 72, 4]], [[0, 75, 12], [12, 72, 4]], [[0, 77, 6], [6, 75, 2], [8, 72, 8]], [[0, 74, 8], [8, 71, 8]] ] },
  // D-moll, 66 slag, åttondelar. Mjuk matta, bas, hjärtslag och en ensam klocka.
  vanta: { step: 60 / 66 / 2, bar: 8, level: 0.4, chords: [
    [38, [50, 57, 62, 65]], [46, [50, 58, 62, 65]], [43, [50, 58, 62, 67]], [45, [49, 57, 61, 64]] ] },
};

let noise = null;
function voice(ac, out, t, freq, dur, vol, kind) {
  const g = ac.createGain();
  g.connect(out);
  let into = g, end = t;
  // Varje ton tonar ut mjukt och stängs av först när den är tyst, så att inget klickar.
  const shape = (attack, sustain, release) => {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.setTargetAtTime(vol * sustain, t + attack, dur / 3);
    g.gain.setTargetAtTime(0, t + Math.max(dur, attack), release);
    end = t + Math.max(dur, attack) + release * 8;
  };
  // Lågpassfilter som kan öppnas under tonen. Anropas efter shape och före osc.
  const dark = (from, to = from) => {
    const f = ac.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(from, t);
    if (to !== from) f.frequency.linearRampToValueAtTime(to, t + Math.max(dur, 0.05));
    f.connect(g); into = f;
  };
  const osc = (type, f, amount, detune = 0) => {
    const o = ac.createOscillator(), a = ac.createGain();
    o.type = type; o.frequency.value = f; o.detune.value = detune; a.gain.value = amount;
    o.connect(a).connect(into); o.start(t); o.stop(end);
    return o;
  };
  if (kind === 'keys') { shape(0.008, 0.3, 0.09); osc('sine', freq, 1); osc('sine', freq * 2, 0.18); }
  if (kind === 'bass') { shape(0.015, 0.5, 0.06); osc('sine', freq, 1); osc('triangle', freq, 0.35); }
  if (kind === 'flute') {
    shape(0.05, 0.75, 0.1);
    const o = osc('sine', freq, 1); osc('triangle', freq, 0.2);
    const lfo = ac.createOscillator(), depth = ac.createGain();
    lfo.frequency.value = 5; depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(freq * 0.005, t + 0.5);
    lfo.connect(depth).connect(o.frequency); lfo.start(t); lfo.stop(end);
  }
  if (kind === 'pad') { shape(0.6, 0.9, 0.3); osc('sine', freq, 0.7, -5); osc('triangle', freq, 0.3, 5); }
  // Stråkar: två svävande sågtänder bakom ett mörkt filter.
  if (kind === 'str') { shape(0.4, 0.85, 0.35); dark(750); osc('sawtooth', freq, 0.5, -7); osc('sawtooth', freq, 0.5, 7); }
  // Korta stråkslag för ostinatot.
  if (kind === 'saw') { shape(0.004, 0.35, 0.05); dark(1500, 600); osc('sawtooth', freq, 1); }
  // Mässing som öppnar sig under tonen.
  if (kind === 'horn') { shape(0.09, 0.8, 0.15); dark(500, 1700); osc('sawtooth', freq, 0.6, -4); osc('sawtooth', freq, 0.6, 4); }
  if (kind === 'bell') { shape(0.003, 0.2, 0.4); osc('sine', freq, 1); osc('sine', freq * 4, 0.12); }
  // Puka och hjärtslag: tonen faller snabbt i höjd.
  if (kind === 'drum') {
    shape(0.005, 0.3, 0.12);
    const o = osc('sine', freq, 1); osc('triangle', freq * 2, 0.15);
    o.frequency.setValueAtTime(freq * 1.6, t); o.frequency.exponentialRampToValueAtTime(freq, t + 0.08);
  }
  if (kind === 'wood') { shape(0.001, 0.2, 0.012); osc('sine', freq, 1); osc('sine', freq * 2.3, 0.3); }
}
// Kort brusslag, till shaker och klocka.
function hit(ac, out, t, vol, freq, q, len, type = 'bandpass') {
  if (!noise || noise.sampleRate !== ac.sampleRate) {
    noise = ac.createBuffer(1, Math.round(ac.sampleRate * 0.1), ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f).connect(g).connect(out); s.start(t);
}
// Klockans tick: en liten träkloss av brus och en kort ton.
const tick = (ac, out, t, freq, vol) => { hit(ac, out, t, vol * 3, freq, 5, 0.04); voice(ac, out, t, freq, 0.01, vol, 'wood'); };

// s är stegets längd just nu och el är sekunder sedan låten började (för slutfrågan: sedan klockan startade).
function playStep(ac, out, name, i, t, s, el) {
  const T = TRACKS[name], k = i % T.bar, bar = Math.floor(i / T.bar) % T.chords.length;
  const round = Math.floor(i / T.bar / T.chords.length);
  const [root, chord] = T.chords[bar];
  const tune = (vol, kind) => { for (const [at, n, len] of T.melody[bar]) if (at === k) voice(ac, out, t, hz(n), s * len, vol, kind); };
  if (name === 'hiss') {
    if ((bar % 2 ? [1, 4, 6] : [0, 3, 6]).includes(k)) chord.forEach((n) => voice(ac, out, t, hz(n), s * 1.6, 0.07, 'keys'));
    if (k === 0 || k === 4) voice(ac, out, t, hz(k ? root + 7 : root), s * 2.6, 0.22, 'bass');
    if (k === 3 || k === 7) voice(ac, out, t, hz(k === 3 ? root + 7 : root), s * 0.8, 0.12, 'bass');
    hit(ac, out, t, k % 2 ? 0.018 : 0.035, 6500, 0.7, 0.07, 'highpass');
    // Melodin vilar vartannat varv, så att den inte tjatar.
    if (round % 2 === 0) tune(0.13, 'flute');
  }
  if (name === 'fraga') {
    // Klockan går tick, tack på varje taktslag och skramlar lite inför nästa varv.
    if (k % 4 === 0) tick(ac, out, t, k % 8 ? 1500 : 2100, 0.05);
    if (bar === 3 && k >= 12 && k % 2) tick(ac, out, t, 2600, 0.02);
    // Basen pulserar i åttondelar, grundton och oktav.
    if (k % 2 === 0) voice(ac, out, t, hz(k % 4 ? root + 12 : root), s * 1.2, k % 8 ? 0.1 : 0.17, 'bass');
    if (k === 0) chord.forEach((n) => voice(ac, out, t, hz(n), s * 15, 0.03, 'str'));
    // Celestan väntar ett varv, så att värden får läsa frågan i fred.
    if (round % 2 === 1) tune(0.07, 'bell');
  }
  if (name === 'final') {
    // Musiken växer med tiden: stråkmatta efter 7 s, mässing efter 14 s,
    // högre tempo och pukor på varje taktslag vid 30 s kvar, en riktig sekundklocka vid 15 s kvar.
    const fast = el >= 30, clock = el >= 45, first = (at) => el >= at && el - s < at;
    // Hela sekunder av nedräkningen som infaller under det här steget, och när de ska låta.
    // Marginalen gör att en sekund som ligger precis på gränsen mellan två steg hamnar i exakt ett av dem.
    const seconds = (from, to, fn) => { for (let n = from; n < to; n++) if (el - 1e-6 <= n && n < el + s - 1e-6) fn(n, t + Math.max(0, n - el)); };
    const pat = [0, 2, 1, 2, 0, 2, 1, 3, 0, 2, 1, 2, 3, 2, 1, 2];
    voice(ac, out, t, hz(chord[pat[k]] + 12), s * 0.9, k % 4 ? 0.025 : 0.04, 'saw');
    if (k === 0 || k === 8 || (fast && k % 4 === 0) || (bar === 3 && (k === 12 || k === 14))) voice(ac, out, t, hz(root), s * 3, k ? 0.3 : 0.4, 'drum');
    if (k === 0 || k === 8) voice(ac, out, t, hz(root), s * 7, 0.16, 'bass');
    // Ett extra pukslag och en djup bas markerar att tempot har gått upp.
    if (first(30)) { voice(ac, out, t, hz(root - 12), s * 8, 0.3, 'bass'); voice(ac, out, t, hz(root), s * 4, 0.45, 'drum'); }
    // Klockan går i fjärdedelar. De sista 15 sekunderna går den som en riktig klocka: ett tick varje hel sekund,
    // tick och tack om vartannat, starkare än musiken och i takt med sekunderna som är kvar.
    if (!clock && k % 4 === 0) tick(ac, out, t, k % 8 ? 1600 : 2200, 0.045);
    seconds(45, 60, (n, at) => tick(ac, out, at, n % 2 ? 1500 : 2300, 0.2));
    // De sista fem sekunderna slår också en klocka på samma sekunder, en ton högre för varje gång.
    seconds(55, 60, (n, at) => voice(ac, out, at, hz(84 + (n - 55) * 2), 0.3, 0.09, 'bell'));
    if (el >= 7 && k === 0) chord.forEach((n) => voice(ac, out, t, hz(n), s * 15, 0.025, 'str'));
    if (el >= 14) tune(0.05, 'horn');
  }
  if (name === 'vanta') {
    if (k === 0) { chord.forEach((n) => voice(ac, out, t, hz(n), s * 7.6, 0.045, 'pad')); voice(ac, out, t, hz(root), s * 8, 0.13, 'bass'); }
    // Hjärtslag, dunk-dunk, på varje taktslag.
    if (k % 2 === 0) { voice(ac, out, t, hz(root), 0.12, 0.16, 'drum'); voice(ac, out, t + 0.22, hz(root), 0.1, 0.1, 'drum'); }
    if (bar % 2 && k === 5) voice(ac, out, t, hz(chord[3] + 12), s * 4, 0.05, 'bell');
  }
}

function createMusic(ac) {
  // start är ljudtiden då låten började räknas. Låtar med speed byter steglängd efter hur långt de har kommit.
  let name = null, out = null, level = 0, i = 0, next = 0, start = 0;
  const fill = () => {
    if (!name || ac.state !== 'running') return;
    if (next < ac.currentTime) next = ac.currentTime + 0.1;
    const T = TRACKS[name];
    while (next < ac.currentTime + 1.2) {
      const el = next - start, s = T.speed ? T.step / T.speed(el) : T.step;
      playStep(ac, out, name, i++, next, s, el);
      next += s;
    }
  };
  // Glid mjukt till en ny volym, från där volymen är just nu.
  const glide = (g, to, tau) => {
    const now = ac.currentTime;
    if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(now);
    else { g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(g.gain.value, now); }
    g.gain.setTargetAtTime(to, now, tau);
  };
  setInterval(fill, 200);
  // quiet sänker musiken, till exempel medan värden läser frågan.
  // elapsed är hur många millisekunder av läget som redan har gått när låten startar, så att
  // slutfrågans tempo och klocka hamnar rätt mot den riktiga tiden. Utan den räknas tiden från låtens start.
  return (want, quiet = false, elapsed = 0) => {
    const wantLevel = want ? TRACKS[want].level * (quiet ? 0.55 : 1) : 0;
    if (want === name) {
      if (out && wantLevel !== level) { level = wantLevel; glide(out, level, 0.5); }
      return;
    }
    // Den gamla låten tonar ut snabbt. Toner som redan är planerade hörs inte genom den.
    if (out) {
      const old = out;
      glide(old, 0, 0.1);
      setTimeout(() => old.disconnect(), 1500);
    }
    name = want; out = null; level = wantLevel;
    if (!name) return;
    // Grundvärdet är noll, så att ett snabbt byte direkt efteråt aldrig hoppar upp till full volym.
    out = ac.createGain();
    out.gain.value = 0;
    out.gain.setTargetAtTime(level, ac.currentTime, 0.35);
    out.connect(ac.destination);
    i = 0; next = ac.currentTime + 0.15;
    const late = Number.isFinite(elapsed) && elapsed > 0 ? Math.min(elapsed, 600000) / 1000 : 0;
    start = late ? ac.currentTime - late : next;
    fill();
  };
}
