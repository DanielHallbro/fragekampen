'use strict';
// Test questions in the same format as questions.js. Two rounds with two categories each.
// Round 1 has English on Geografi and the final question. Musik and all of round 2 lack English, so the fallback text is tested.
const cat = (name, tag, en) => ({ name, ...(en ? { name_en: en.name } : {}), clues: [1, 2, 3, 4, 5].map((n) => ({
  q: `${tag} fråga ${n}`, a: `${tag} svar ${n}`, ...(n === 1 ? { accept: [`${tag} alt`], fact: `${tag} fakta` } : {}),
  ...(en ? { q_en: `${tag} question ${n}`, a_en: `${tag} answer ${n}`, ...(n === 1 ? { accept_en: `${tag} alt en`, fact_en: `${tag} fact` } : {}) } : {}) })) });
module.exports = [
  { name: 'Omgång 1', name_en: 'Round 1', categories: [cat('Geografi', 'G1', { name: 'Geography' }), cat('Musik', 'M1')],
    final: { cat: 'Jul', q: 'Slutfråga ett', a: 'Slutsvar ett', accept: ['Annat svar'], fact: 'Rolig fakta',
      cat_en: 'Christmas', q_en: 'Final question one', a_en: 'Final answer one', accept_en: ['Other answer'], fact_en: 'Fun fact' } },
  { name: 'Omgång 2', categories: [cat('Historia', 'H2'), cat('Film', 'F2')],
    final: { cat: 'Mat', q: 'Slutfråga två', a: 'Slutsvar två', accept: 'Svar två' } },
];
