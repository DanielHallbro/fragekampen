'use strict';
// SPOILERVARNING: bara värden ska läsa frågefilerna.
// Omgångarna i spelet. Omgång 1–5 pekar på frågor i banken (bank/*.js) med deras id,
// i ordningen 100 till 500 poäng. En omgång kan också skrivas med hela frågorna direkt, som Extra: Nya i Sverige.
// Se README.md för formatet.
module.exports = [
  { name: 'Omgång 1', name_en: 'Round 1',
    categories: [
      { name: 'Geografi och huvudstäder', name_en: 'Geography & capitals', clues: ['o1-01', 'o1-02', 'o1-03', 'o1-04', 'o1-05'] },
      { name: 'Sverige', name_en: 'Sweden', clues: ['o1-06', 'o1-07', 'o1-08', 'o1-09', 'o1-10'] },
      { name: 'Svenska filmtitlar', name_en: 'Swedish film titles', clues: ['o1-11', 'o1-12', 'o1-13', 'o1-14', 'o1-15'] },
      { name: 'Musik', name_en: 'Music', clues: ['o1-16', 'o1-17', 'o1-18', 'o1-19', 'o1-20'] },
      { name: 'Mat och resor', name_en: 'Food & travel', clues: ['o1-21', 'o1-22', 'o1-23', 'o1-24', 'o1-25'] },
      { name: 'Historia och natur', name_en: 'History & nature', clues: ['o1-26', 'o1-27', 'o1-28', 'o1-29', 'o1-30'] },
    ],
    final: 'o1-31',
    tiebreak: ['o1-32', 'o1-33', 'o1-34'] },
  { name: 'Omgång 2', name_en: 'Round 2',
    categories: [
      { name: 'Svensk TV och nöje', name_en: 'Swedish TV & entertainment', clues: ['o2-01', 'o2-02', 'o2-03', 'o2-04', 'o2-05'] },
      { name: 'Sport', name_en: 'Sport', clues: ['o2-06', 'o2-07', 'o2-08', 'o2-09', 'o2-10'] },
      { name: 'Jul och traditioner', name_en: 'Christmas & traditions', clues: ['o2-11', 'o2-12', 'o2-13', 'o2-14', 'o2-15'] },
      { name: 'Ord och uttryck', name_en: 'Swedish sayings', clues: ['o2-16', 'o2-17', 'o2-18', 'o2-19', 'o2-20'] },
      { name: 'Konst och litteratur', name_en: 'Art & literature', clues: ['o2-21', 'o2-22', 'o2-23', 'o2-24', 'o2-25'] },
      { name: 'Djur och natur', name_en: 'Animals & nature', clues: ['o2-26', 'o2-27', 'o2-28', 'o2-29', 'o2-30'] },
    ],
    final: 'o2-31',
    tiebreak: ['o2-32', 'o2-33', 'o2-34'] },
  { name: 'Omgång 3', name_en: 'Round 3',
    categories: [
      { name: 'Europa', name_en: 'Europe', clues: ['o3-01', 'o3-02', 'o3-03', 'o3-04', 'o3-05'] },
      { name: 'Film och TV-serier', name_en: 'Film & TV series', clues: ['o3-06', 'o3-07', 'o3-08', 'o3-09', 'o3-10'] },
      { name: 'Svensk historia', name_en: 'Swedish history', clues: ['o3-11', 'o3-12', 'o3-13', 'o3-14', 'o3-15'] },
      { name: 'Mat och dryck', name_en: 'Food & drink', clues: ['o3-16', 'o3-17', 'o3-18', 'o3-19', 'o3-20'] },
      { name: 'Kroppen och vetenskap', name_en: 'The body & science', clues: ['o3-21', 'o3-22', 'o3-23', 'o3-24', 'o3-25'] },
      { name: 'Kändisar och kungligheter', name_en: 'Celebrities & royals', clues: ['o3-26', 'o3-27', 'o3-28', 'o3-29', 'o3-30'] },
    ],
    final: 'o3-31',
    tiebreak: ['o3-32', 'o3-33', 'o3-34'] },
  { name: 'Omgång 4', name_en: 'Round 4',
    categories: [
      { name: 'Sverige runt', name_en: 'Around Sweden', clues: ['o4-01', 'o4-02', 'o4-03', 'o4-04', 'o4-05'] },
      { name: 'Musik genom tiderna', name_en: 'Music through the ages', clues: ['o4-06', 'o4-07', 'o4-08', 'o4-09', 'o4-10'] },
      { name: 'Barndomens hjältar', name_en: 'Childhood heroes', clues: ['o4-11', 'o4-12', 'o4-13', 'o4-14', 'o4-15'] },
      { name: 'Länder och flaggor', name_en: 'Countries & flags', clues: ['o4-16', 'o4-17', 'o4-18', 'o4-19', 'o4-20'] },
      { name: 'Sport och spel', name_en: 'Sport & games', clues: ['o4-21', 'o4-22', 'o4-23', 'o4-24', 'o4-25'] },
      { name: 'Djurens värld', name_en: 'Animal kingdom', clues: ['o4-26', 'o4-27', 'o4-28', 'o4-29', 'o4-30'] },
    ],
    final: 'o4-31',
    tiebreak: ['o4-32', 'o4-33', 'o4-34'] },
  { name: 'Omgång 5', name_en: 'Round 5',
    categories: [
      { name: 'Städer i världen', name_en: 'Cities of the world', clues: ['o5-01', 'o5-02', 'o5-03', 'o5-04', 'o5-05'] },
      { name: 'Svensk film och TV', name_en: 'Swedish film & TV', clues: ['o5-06', 'o5-07', 'o5-08', 'o5-09', 'o5-10'] },
      { name: 'Godis och snacks', name_en: 'Sweets & snacks', clues: ['o5-11', 'o5-12', 'o5-13', 'o5-14', 'o5-15'] },
      { name: 'Vem är jag?', name_en: 'Who am I?', clues: ['o5-16', 'o5-17', 'o5-18', 'o5-19', 'o5-20'] },
      { name: 'Vardagens uppfinningar', name_en: 'Everyday inventions', clues: ['o5-21', 'o5-22', 'o5-23', 'o5-24', 'o5-25'] },
      { name: 'Väder och natur', name_en: 'Weather & nature', clues: ['o5-26', 'o5-27', 'o5-28', 'o5-29', 'o5-30'] },
    ],
    final: 'o5-31',
    tiebreak: ['o5-32', 'o5-33', 'o5-34'] },
  // Extraomgången ligger i en egen fil och är inte med i banken.
  require('./questions-expat.js'),
];
