'use strict';
// Custom background music played directly in the browser, with no audio files.
// "hiss" is calm bossa for the board.
// "fraga" is tense thinking music with a ticking clock while a question is shown.
// "final" is dramatic music for the final question's 60 seconds.
// "vanta" is quiet suspense around the final question: bets, marking and the answers.
const hz = (n) => 440 * 2 ** ((n - 69) / 12);

// step is one step in seconds and bar is the number of steps per bar. Notes are given as MIDI numbers.
// chords is [bass, chord] for each bar and melody is [step, note, length in steps] for each bar.
const TRACKS = {
  // F major, 98 beats per minute, eighth notes. Electric piano, bass, flute and shaker.
  hiss: { step: 60 / 98 / 2, bar: 8, level: 0.5, chords: [
    [41, [57, 60, 64, 67]], [38, [57, 60, 64, 65]], [43, [58, 62, 65, 69]], [36, [58, 62, 64, 69]],
    [45, [55, 60, 64, 67]], [38, [57, 60, 65, 69]], [46, [57, 62, 65, 69]], [36, [58, 62, 65, 69]] ],
    melody: [
      [[0, 72, 3], [3, 69, 1], [4, 67, 3]], [[1, 65, 1], [2, 67, 1], [3, 69, 4]], [[2, 70, 2], [4, 69, 1], [5, 65, 3]], [[0, 67, 5]],
      [[1, 72, 2], [3, 74, 1], [4, 72, 3]], [[0, 69, 2], [3, 65, 4]], [[1, 62, 1], [2, 65, 1], [3, 69, 1], [4, 70, 3]], [[0, 67, 6]] ] },
  // E minor with a Phrygian F over E, 108 beats, sixteenth notes. Clock, pulsing bass, string pad and celesta.
  fraga: { step: 60 / 108 / 4, bar: 16, level: 0.5, chords: [
    [40, [52, 55, 59, 66]], [40, [53, 57, 60, 64]], [40, [52, 57, 60, 64]], [47, [51, 54, 57, 59]] ],
    melody: [
      [[0, 71, 4], [6, 67, 2], [8, 66, 6]], [[2, 72, 4], [8, 71, 6]], [[0, 69, 4], [6, 72, 2], [8, 76, 6]], [[4, 75, 4], [10, 71, 6]] ] },
  // C minor, 132 beats, sixteenth notes. String ostinato, timpani, clock, then string pad and brass.
  // speed gives the tempo as a factor after this many seconds: from 28.5 s it rises smoothly to 160 beats at 30 s.
  final: { step: 60 / 132 / 4, bar: 16, level: 0.55,
    speed: (el) => 1 + (160 / 132 - 1) * Math.min(1, Math.max(0, (el - 28.5) / 1.5)), chords: [
    [36, [48, 51, 55, 60]], [44, [48, 51, 56, 60]], [41, [48, 53, 56, 60]], [43, [47, 50, 55, 59]] ],
    melody: [
      [[0, 67, 8], [8, 70, 4], [12, 72, 4]], [[0, 75, 12], [12, 72, 4]], [[0, 77, 6], [6, 75, 2], [8, 72, 8]], [[0, 74, 8], [8, 71, 8]] ] },
  // D minor, 66 beats, eighth notes. Soft pad, bass, heartbeat and a lone bell.
  vanta: { step: 60 / 66 / 2, bar: 8, level: 0.4, chords: [
    [38, [50, 57, 62, 65]], [46, [50, 58, 62, 65]], [43, [50, 58, 62, 67]], [45, [49, 57, 61, 64]] ] },
};

let noise = null;
function voice(ac, out, t, freq, dur, vol, kind) {
  const g = ac.createGain();
  g.connect(out);
  let into = g, end = t;
  // Each note fades out smoothly and is only stopped once it is silent, so nothing clicks.
  const shape = (attack, sustain, release) => {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.setTargetAtTime(vol * sustain, t + attack, dur / 3);
    g.gain.setTargetAtTime(0, t + Math.max(dur, attack), release);
    end = t + Math.max(dur, attack) + release * 8;
  };
  // Low-pass filter that can open during the note. Called after shape and before osc.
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
  // Strings: two hovering sawtooths behind a dark filter.
  if (kind === 'str') { shape(0.4, 0.85, 0.35); dark(750); osc('sawtooth', freq, 0.5, -7); osc('sawtooth', freq, 0.5, 7); }
  // Short string strokes for the ostinato.
  if (kind === 'saw') { shape(0.004, 0.35, 0.05); dark(1500, 600); osc('sawtooth', freq, 1); }
  // Brass that opens up during the note.
  if (kind === 'horn') { shape(0.09, 0.8, 0.15); dark(500, 1700); osc('sawtooth', freq, 0.6, -4); osc('sawtooth', freq, 0.6, 4); }
  if (kind === 'bell') { shape(0.003, 0.2, 0.4); osc('sine', freq, 1); osc('sine', freq * 4, 0.12); }
  // Timpani and heartbeat: the pitch falls quickly.
  if (kind === 'drum') {
    shape(0.005, 0.3, 0.12);
    const o = osc('sine', freq, 1); osc('triangle', freq * 2, 0.15);
    o.frequency.setValueAtTime(freq * 1.6, t); o.frequency.exponentialRampToValueAtTime(freq, t + 0.08);
  }
  if (kind === 'wood') { shape(0.001, 0.2, 0.012); osc('sine', freq, 1); osc('sine', freq * 2.3, 0.3); }
}
// Short noise burst, for shaker and clock.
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
// The clock's tick: a small wood block of noise and a short tone.
const tick = (ac, out, t, freq, vol) => { hit(ac, out, t, vol * 3, freq, 5, 0.04); voice(ac, out, t, freq, 0.01, vol, 'wood'); };

// s is the step's length right now and el is seconds since the song started (for the final question: since the clock started).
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
    // The melody rests every other round, so it doesn't nag.
    if (round % 2 === 0) tune(0.13, 'flute');
  }
  if (name === 'fraga') {
    // The clock goes tick, tock on every beat and rattles a little before the next round.
    if (k % 4 === 0) tick(ac, out, t, k % 8 ? 1500 : 2100, 0.05);
    if (bar === 3 && k >= 12 && k % 2) tick(ac, out, t, 2600, 0.02);
    // The bass pulses in eighth notes, root and octave.
    if (k % 2 === 0) voice(ac, out, t, hz(k % 4 ? root + 12 : root), s * 1.2, k % 8 ? 0.1 : 0.17, 'bass');
    if (k === 0) chord.forEach((n) => voice(ac, out, t, hz(n), s * 15, 0.03, 'str'));
    // The celesta waits one round, so the host can read the question in peace.
    if (round % 2 === 1) tune(0.07, 'bell');
  }
  if (name === 'final') {
    // The music grows over time: string pad after 7 s, brass after 14 s,
    // faster tempo and timpani on every beat at 30 s left, a real seconds clock at 15 s left.
    const fast = el >= 30, clock = el >= 45, first = (at) => el >= at && el - s < at;
    // Whole seconds of the countdown that fall within this step, and when they should sound.
    // The margin makes a second that lies exactly on the border between two steps land in exactly one of them.
    const seconds = (from, to, fn) => { for (let n = from; n < to; n++) if (el - 1e-6 <= n && n < el + s - 1e-6) fn(n, t + Math.max(0, n - el)); };
    const pat = [0, 2, 1, 2, 0, 2, 1, 3, 0, 2, 1, 2, 3, 2, 1, 2];
    voice(ac, out, t, hz(chord[pat[k]] + 12), s * 0.9, k % 4 ? 0.025 : 0.04, 'saw');
    if (k === 0 || k === 8 || (fast && k % 4 === 0) || (bar === 3 && (k === 12 || k === 14))) voice(ac, out, t, hz(root), s * 3, k ? 0.3 : 0.4, 'drum');
    if (k === 0 || k === 8) voice(ac, out, t, hz(root), s * 7, 0.16, 'bass');
    // An extra timpani stroke and a deep bass mark that the tempo has gone up.
    if (first(30)) { voice(ac, out, t, hz(root - 12), s * 8, 0.3, 'bass'); voice(ac, out, t, hz(root), s * 4, 0.45, 'drum'); }
    // The clock goes in quarter notes. In the last 15 seconds it goes like a real clock: a tick every whole second,
    // tick and tock alternately, louder than the music and in time with the seconds left.
    if (!clock && k % 4 === 0) tick(ac, out, t, k % 8 ? 1600 : 2200, 0.045);
    seconds(45, 60, (n, at) => tick(ac, out, at, n % 2 ? 1500 : 2300, 0.2));
    // In the last five seconds a bell also strikes on the same seconds, one note higher each time.
    seconds(55, 60, (n, at) => voice(ac, out, at, hz(84 + (n - 55) * 2), 0.3, 0.09, 'bell'));
    if (el >= 7 && k === 0) chord.forEach((n) => voice(ac, out, t, hz(n), s * 15, 0.025, 'str'));
    if (el >= 14) tune(0.05, 'horn');
  }
  if (name === 'vanta') {
    if (k === 0) { chord.forEach((n) => voice(ac, out, t, hz(n), s * 7.6, 0.045, 'pad')); voice(ac, out, t, hz(root), s * 8, 0.13, 'bass'); }
    // Heartbeat, thump-thump, on every beat.
    if (k % 2 === 0) { voice(ac, out, t, hz(root), 0.12, 0.16, 'drum'); voice(ac, out, t + 0.22, hz(root), 0.1, 0.1, 'drum'); }
    if (bar % 2 && k === 5) voice(ac, out, t, hz(chord[3] + 12), s * 4, 0.05, 'bell');
  }
}

function createMusic(ac) {
  // start is the audio time when the song started counting. Songs with speed change step length depending on how far they have got.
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
  // Glide smoothly to a new volume, from where the volume is right now.
  const glide = (g, to, tau) => {
    const now = ac.currentTime;
    if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(now);
    else { g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(g.gain.value, now); }
    g.gain.setTargetAtTime(to, now, tau);
  };
  setInterval(fill, 200);
  // quiet lowers the music, for example while the host reads the question.
  // elapsed is how many milliseconds of the state have already passed when the song starts, so that
  // the final question's tempo and clock line up with the real time. Without it, time counts from the song's start.
  return (want, quiet = false, elapsed = 0) => {
    const wantLevel = want ? TRACKS[want].level * (quiet ? 0.55 : 1) : 0;
    if (want === name) {
      if (out && wantLevel !== level) { level = wantLevel; glide(out, level, 0.5); }
      return;
    }
    // The old song fades out quickly. Notes already scheduled aren't heard through it.
    if (out) {
      const old = out;
      glide(old, 0, 0.1);
      setTimeout(() => old.disconnect(), 1500);
    }
    name = want; out = null; level = wantLevel;
    if (!name) return;
    // The base value is zero, so a quick switch right afterwards never jumps up to full volume.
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
