'use strict';
// History and statistics for the question bank. Saved in history.json, separate from state.json.
// round = how many rounds have been started. used[id] = the latest round the question was in.
// stats[id] = { asked, correct }: how many times the cell has been played and how many times someone answered correctly.
// The statistics are calibration and are never reset. The rounds and used are reset with clear().

const empty = () => ({ v: 1, round: 0, used: {}, stats: {} });
// Keeps only what looks right, so a broken file doesn't stop the game.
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

// The interface game.js uses. save is called after every change with the whole history.
function createHistory({ data, save = () => {} } = {}) {
  const H = normalize(data);
  return {
    data: () => H,
    // A new round starts. All its questions get the round's number.
    start(ids) {
      H.round++;
      for (const id of ids) H.used[id] = H.round;
      save(H);
    },
    // A cell is done. ok = someone answered correctly.
    record(id, ok) {
      const s = H.stats[id] || (H.stats[id] = { asked: 0, correct: 0 });
      s.asked++;
      if (ok) s.correct++;
      save(H);
    },
    // Forgets played rounds, but keeps the statistics.
    clear() {
      H.round = 0;
      H.used = {};
      save(H);
    },
  };
}

// Reads and writes the file. Only the server uses these.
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
