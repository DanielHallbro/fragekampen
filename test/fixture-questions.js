'use strict';
// Testfrågor i samma format som questions.js. Två omgångar med två kategorier var.
const cat = (name, tag) => ({ name, clues: [1, 2, 3, 4, 5].map((n) => ({ q: `${tag} fråga ${n}`, a: `${tag} svar ${n}`, ...(n === 1 ? { accept: [`${tag} alt`], fact: `${tag} fakta` } : {}) })) });
module.exports = [
  { name: 'Omgång 1', categories: [cat('Geografi', 'G1'), cat('Musik', 'M1')],
    final: { cat: 'Jul', q: 'Slutfråga ett', a: 'Slutsvar ett', accept: ['Annat svar'], fact: 'Rolig fakta' } },
  { name: 'Omgång 2', categories: [cat('Historia', 'H2'), cat('Film', 'F2')],
    final: { cat: 'Mat', q: 'Slutfråga två', a: 'Slutsvar två', accept: 'Svar två' } },
];
