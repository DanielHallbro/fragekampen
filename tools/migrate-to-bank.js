'use strict';
// Engångsflytt av Omgång 1–5 till frågebanken (bank/omgang1.js … bank/omgang5.js).
// Kördes 2026-12-28 mot de gamla filerna questions.js och questions-omgang3.js … questions-omgang5.js,
// där varje fråga stod på en egen rad med en kommentar "// källa: URL" (ibland "URL och URL").
// Skriver om questions.js så att Omgång 1–5 pekar på id i banken. Extra: Nya i Sverige ligger kvar som den är.
// Sparas för att visa hur flytten gjordes. Kör: node tools/migrate-to-bank.js  (avbryter om banken redan finns)
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const CATS = require(path.join(ROOT, 'bank/categories.js'));
const OLD = ['questions.js', 'questions-omgang3.js', 'questions-omgang4.js', 'questions-omgang5.js'];

// Kategorier och publik per fråga, bedömda för hand. Rad = "publik kategori1 kategori2 ...".
// Den första kategorin följer tavlans rubrik där rubriken passar frågan.
// Rubrikerna "Mat och resor" och "Historia och natur" är blandade, där får varje fråga den del som passar.
const META = [
  { // Omgång 1
    cats: [
      ['alla geografi europa stader', 'alla geografi varlden', 'alla geografi stader', 'alla geografi stader', 'alla geografi stader varlden'],
      ['alla sverige geografi', 'alla sverige geografi', 'äldre sverige svensk-historia', 'alla sverige geografi', 'alla sverige geografi'],
      ['alla film-tv', 'ung film-tv', 'alla film-tv', 'alla film-tv', 'ung film-tv'],
      ['alla musik', 'äldre musik', 'äldre musik', 'ung musik', 'alla musik'],
      ['alla stader europa', 'alla stader europa', 'alla mat-dryck stader', 'alla mat-dryck europa', 'alla varlden geografi'],
      ['alla vetenskap-kropp', 'alla vetenskap-kropp', 'alla svensk-historia historia', 'alla natur-djur', 'äldre svensk-historia historia'],
    ],
    final: 'alla historia sprak-ord',
    tiebreak: ['alla geografi varlden', 'alla vetenskap-kropp', 'alla konst-litteratur'],
  },
  { // Omgång 2
    cats: [
      ['alla svensk-film-tv', 'alla svensk-film-tv musik', 'äldre svensk-film-tv', 'alla svensk-film-tv konst-litteratur', 'ung svensk-film-tv'],
      ['äldre sport-spel', 'alla sport-spel sverige', 'äldre sport-spel', 'ung sport-spel', 'äldre sport-spel'],
      ['alla jul-traditioner sverige', 'alla jul-traditioner film-tv', 'alla jul-traditioner konst-litteratur', 'äldre jul-traditioner konst-litteratur', 'alla jul-traditioner historia'],
      ['alla sprak-ord', 'äldre sprak-ord', 'alla sprak-ord', 'äldre sprak-ord stader', 'alla sprak-ord'],
      ['alla konst-litteratur barndom', 'alla konst-litteratur', 'alla konst-litteratur', 'ung konst-litteratur', 'äldre konst-litteratur'],
      ['alla natur-djur sverige', 'alla natur-djur sverige', 'äldre natur-djur sverige', 'äldre natur-djur', 'alla natur-djur'],
    ],
    final: 'alla geografi sprak-ord varlden',
    tiebreak: ['alla sverige stader', 'alla sverige', 'alla konst-litteratur barndom'],
  },
  { // Omgång 3
    cats: [
      ['alla europa stader', 'alla europa geografi', 'alla europa stader', 'alla europa historia geografi', 'alla europa stader historia'],
      ['alla film-tv', 'ung film-tv barndom', 'ung film-tv', 'ung film-tv', 'äldre film-tv svensk-film-tv'],
      ['alla svensk-historia historia', 'alla svensk-historia', 'äldre svensk-historia sverige', 'alla svensk-historia', 'äldre svensk-historia historia'],
      ['alla mat-dryck jul-traditioner', 'alla mat-dryck', 'ung mat-dryck', 'alla mat-dryck', 'alla mat-dryck'],
      ['alla vetenskap-kropp', 'alla vetenskap-kropp', 'alla vetenskap-kropp', 'alla vetenskap-kropp', 'alla vetenskap-kropp'],
      ['alla kandisar', 'alla kandisar', 'ung kandisar', 'alla kandisar film-tv', 'ung kandisar musik'],
    ],
    final: 'alla geografi varlden',
    tiebreak: ['alla natur-djur', 'alla natur-djur', 'alla vetenskap-kropp'],
  },
  { // Omgång 4
    cats: [
      ['alla sverige stader', 'alla sverige', 'alla sverige stader', 'alla sverige godis stader', 'alla sverige geografi'],
      ['alla musik', 'alla musik', 'äldre musik', 'alla musik', 'äldre musik'],
      ['ung barndom', 'alla barndom', 'alla barndom', 'alla barndom konst-litteratur', 'alla barndom konst-litteratur'],
      ['alla varlden geografi', 'alla varlden geografi', 'alla varlden geografi', 'alla varlden europa', 'alla varlden geografi'],
      ['alla sport-spel', 'alla sport-spel', 'alla sport-spel', 'alla sport-spel', 'alla sport-spel'],
      ['alla natur-djur', 'alla natur-djur', 'alla natur-djur', 'alla natur-djur', 'alla natur-djur'],
    ],
    final: 'alla vetenskap-kropp',
    tiebreak: ['alla europa geografi', 'alla barndom film-tv', 'alla varlden historia'],
  },
  { // Omgång 5
    cats: [
      ['alla stader', 'alla stader europa', 'alla stader', 'alla stader europa', 'alla stader'],
      ['alla svensk-film-tv', 'ung svensk-film-tv barndom', 'ung svensk-film-tv', 'alla svensk-film-tv', 'äldre svensk-film-tv barndom'],
      ['alla godis', 'ung godis', 'alla godis', 'äldre godis', 'alla godis'],
      ['ung kandisar', 'alla kandisar musik', 'äldre kandisar sport-spel', 'alla kandisar vetenskap-kropp', 'alla kandisar vetenskap-kropp historia'],
      ['alla uppfinningar barndom', 'alla uppfinningar', 'alla uppfinningar', 'alla uppfinningar', 'alla uppfinningar'],
      ['alla vader-natur', 'alla vader-natur geografi', 'alla vader-natur', 'äldre vader-natur sprak-ord', 'alla vader-natur'],
    ],
    final: 'alla sprak-ord geografi',
    tiebreak: ['alla barndom film-tv', 'alla europa stader', 'alla vetenskap-kropp historia'],
  },
];

// Läser källorna: varje rad med "// källa:" är ett objekt, ibland med "final:" framför.
function sources(file) {
  const map = new Map();
  for (const line of fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n')) {
    const i = line.indexOf('// källa:');
    if (i < 0) continue;
    const code = line.slice(0, i).trim().replace(/^(final|practice):\s*/, '').replace(/,$/, '');
    const o = vm.runInNewContext(`(${code})`);
    const urls = line.slice(i).match(/https?:\/\/\S+/g);
    if (!urls) throw new Error(`${file}: källa utan URL: ${line.slice(i)}`);
    if (map.has(o.q)) throw new Error(`${file}: samma fråga två gånger: ${o.q}`);
    map.set(o.q, urls.length === 1 ? urls[0] : urls);
  }
  return map;
}

// Skriver en JS-text med enkla citattecken, som i resten av filerna.
const lit = (v) => (Array.isArray(v) ? `[${v.map(lit).join(', ')}]` : typeof v === 'number' ? String(v)
  : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, '\\\'')}'`);
const ORDER = ['id', 'kind', 'cats', 'tags', 'level', 'cat', 'cat_en', 'q', 'a', 'accept', 'fact', 'q_en', 'a_en', 'accept_en', 'fact_en', 'src'];
const line = (o) => {
  const extra = Object.keys(o).filter((k) => !ORDER.includes(k));
  if (extra.length) throw new Error(`okänt fält ${extra} i ${o.id}`);
  return `  { ${ORDER.filter((k) => o[k] !== undefined).map((k) => `${k}: ${lit(o[k])}`).join(', ')} },`;
};

function main() {
  if (fs.existsSync(path.join(ROOT, 'bank/omgang1.js')) && !process.argv.includes('--force')) {
    console.error('bank/omgang1.js finns redan. Flytten är redan gjord.');
    process.exit(1);
  }
  const boards = require(path.join(ROOT, 'questions.js'));
  if (typeof boards[0].final === 'string') { console.error('questions.js pekar redan på banken.'); process.exit(1); }
  const src = new Map();
  for (const f of OLD) for (const [q, u] of sources(f)) src.set(q, u);
  const curated = [];
  boards.slice(0, 5).forEach((b, bi) => {
    const M = META[bi], n = bi + 1, out = [];
    let seq = 0;
    const add = (o, kind, meta, level) => {
      const [tag, ...cats] = meta.split(' ');
      for (const c of cats) if (!CATS[c]) throw new Error(`okänd kategori ${c}`);
      if (!src.has(o.q)) throw new Error(`ingen källa för: ${o.q}`);
      const id = `o${n}-${String(++seq).padStart(2, '0')}`;
      out.push({ id, kind, cats, tags: [tag], level, ...o, src: src.get(o.q) });
      return id;
    };
    if (b.practice) throw new Error(`${b.name} har en övningsfråga. Lägg till den i META.`);
    const categories = b.categories.map((c, ci) => ({ name: c.name, name_en: c.name_en,
      clues: c.clues.map((k, r) => add(k, 'clue', M.cats[ci][r], r + 1)) }));
    const final = add(b.final, 'final', M.final);
    const tiebreak = (b.tiebreak || []).map((t, i) => add(t, 'tiebreak', M.tiebreak[i]));
    curated.push({ name: b.name, name_en: b.name_en, categories, final, tiebreak });
    fs.writeFileSync(path.join(ROOT, `bank/omgang${n}.js`), `'use strict';\n// SPOILERVARNING: frågor och svar. Från ${b.name} (flyttad hit 2026-12-28).\n`
      + '// Fälten beskrivs i HANDOFF.md. src är en URL, eller en lista när flera källor kontrollerades.\nmodule.exports = [\n'
      + `${out.map(line).join('\n')}\n];\n`);
  });
  const board = (b) => [
    `  { name: ${lit(b.name)}, name_en: ${lit(b.name_en)},`,
    '    categories: [',
    ...b.categories.map((c) => `      { name: ${lit(c.name)}, name_en: ${lit(c.name_en)}, clues: ${lit(c.clues)} },`),
    '    ],',
    `    final: ${lit(b.final)},`,
    `    tiebreak: ${lit(b.tiebreak)} },`,
  ].join('\n');
  fs.writeFileSync(path.join(ROOT, 'questions.js'), `'use strict';
// SPOILERVARNING: bara värden ska läsa frågefilerna.
// Omgångarna i spelet. Omgång 1–5 pekar på frågor i banken (bank/*.js) med deras id,
// i ordningen 100 till 500 poäng. En omgång kan också skrivas med hela frågorna direkt, som Extra: Nya i Sverige.
// Se README.md för formatet.
module.exports = [
${curated.map(board).join('\n')}
  // Extraomgången ligger i en egen fil och är inte med i banken.
  require('./questions-expat.js'),
];
`);
  console.log('Klart. Ta bort questions-omgang3.js … questions-omgang5.js, de behövs inte längre.');
}
main();
