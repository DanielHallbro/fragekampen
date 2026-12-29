'use strict';
// Test bank in the same format as bank/*.js. Seven categories with two questions per level, and a few questions in two categories.
// The audience alternates ung, äldre, alla. Geografi has English, the rest lack English so the fallback text is tested.
const cats = {
  geo: { sv: 'Geografi', en: 'Geography' }, mus: { sv: 'Musik', en: 'Music' }, his: { sv: 'Historia', en: 'History' },
  film: { sv: 'Film', en: 'Film' }, mat: { sv: 'Mat', en: 'Food' }, sport: { sv: 'Sport', en: 'Sport' }, djur: { sv: 'Djur', en: 'Animals' },
  tom: { sv: 'Tom kategori', en: 'Empty category' },
};
const AUD = ['ung', 'äldre', 'alla'];
const questions = [];
let n = 0;
for (const c of ['geo', 'mus', 'his', 'film', 'mat', 'sport', 'djur']) {
  for (let level = 1; level <= 5; level++) {
    for (let v = 1; v <= 2; v++) {
      const id = `${c}-${level}${v}`, tag = AUD[n++ % 3];
      questions.push({ id, kind: 'clue', cats: c === 'mat' && v === 2 ? ['mat', 'djur'] : [c], tags: [tag], level,
        q: `${c} fråga ${level}${v}`, a: `${c} svar ${level}${v}`, ...(c === 'geo' ? { q_en: `${c} question ${level}${v}`, a_en: `${c} answer ${level}${v}` } : {}),
        src: 'https://example.org/kalla' });
    }
  }
}
for (let i = 1; i <= 3; i++) questions.push({ id: `fin-${i}`, kind: 'final', cats: ['geo'], tags: ['alla'], q: `slutfråga ${i}`, a: `slutsvar ${i}`, src: 'https://example.org/kalla' });
questions[questions.length - 1].cat = 'Egen rubrik';
for (let i = 1; i <= 4; i++) questions.push({ id: `tie-${i}`, kind: 'tiebreak', cats: ['his'], tags: ['alla'], q: `skiljefråga ${i}`, a: `skiljesvar ${i}`, src: ['https://example.org/a', 'https://example.org/b'] });
module.exports = { cats, questions };
