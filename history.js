'use strict';
// Historik och statistik för frågebanken. Sparas i history.json, utanför state.json.
// round = hur många omgångar som har startats. used[id] = den senaste omgången frågan var med i.
// stats[id] = { asked, correct }: hur många gånger rutan har spelats och hur många gånger någon svarade rätt.
// Statistiken är kalibrering och nollas aldrig. Omgångarna och used nollas med clear().

const empty = () => ({ v: 1, round: 0, used: {}, stats: {} });
// Tar bara med det som ser rätt ut, så att en trasig fil inte stoppar spelet.
function normalize(d) {
  const H = empty();
  if (!d || typeof d !== 'object') return H;
  if (Number.isInteger(d.round) && d.round >= 0) H.round = d.round;
  for (const [id, n] of Object.entries(d.used || {})) if (Number.isInteger(n) && n > 0 && n <= H.round) H.used[id] = n;
  for (const [id, s] of Object.entries(d.stats || {})) {
    if (s && Number.isInteger(s.asked) && Number.isInteger(s.correct) && s.asked >= 0 && s.correct >= 0 && s.correct <= s.asked) H.stats[id] = { asked: s.asked, correct: s.correct };
  }
  return H;
}

// Gränssnittet som game.js använder. save anropas efter varje ändring med hela historiken.
function createHistory({ data, save = () => {} } = {}) {
  const H = normalize(data);
  return {
    data: () => H,
    // En ny omgång startar. Alla dess frågor får omgångens nummer.
    start(ids) {
      H.round++;
      for (const id of ids) H.used[id] = H.round;
      save(H);
    },
    // En ruta är klar. ok = någon svarade rätt.
    record(id, ok) {
      const s = H.stats[id] || (H.stats[id] = { asked: 0, correct: 0 });
      s.asked++;
      if (ok) s.correct++;
      save(H);
    },
    // Glömmer spelade omgångar, men behåller statistiken.
    clear() {
      H.round = 0;
      H.used = {};
      save(H);
    },
  };
}

// Läser och skriver filen. Bara servern använder dessa.
function loadHistory(file) {
  const fs = require('node:fs');
  try { return normalize(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return empty(); }
}
function saveHistory(file, H) {
  const fs = require('node:fs');
  try {
    fs.writeFileSync(file + '.tmp', JSON.stringify(H), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  } catch (e) { console.error('Kunde inte spara historiken:', e.message); }
}

module.exports = { createHistory, loadHistory, saveHistory, normalize };
