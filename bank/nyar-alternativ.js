'use strict';
// SPOILER WARNING: questions and answers. Questions chosen for the New Year's Eve rounds (2026-12-29), after the user's review.
// They are in Nyårsafton 1 and 2 in questions.js and are part of the bank like other questions.
// The fields are described in HANDOFF.md. src is the URL that was checked.
module.exports = [
  // New Year's in Sweden, 300 and 400
  { id: 'alt-02', kind: 'clue', cats: ['jul-traditioner', 'sverige'], tags: ['alla'], level: 3,
    q: "Vilka fyrverkeripjäser blev förbjudna att sälja till allmänheten i Sverige 2003?", a: "Smällare", accept: "Smällarna, Kinapuffar, Kinapuff, Kinesiska smällare, Puffar, Ryssar",
    fact: "Huvudskälet var att knallen kan ge hörselskador. Förbudet skulle egentligen ha börjat gälla redan 2001, men fyrverkeriföretagen överklagade.",
    q_en: "Which fireworks were banned from sale to the public in Sweden in 2003?", a_en: "Firecrackers", accept_en: "Firecracker, Bangers, Smällare, Chinese firecrackers",
    fact_en: "The main reason was that the bang can damage hearing. The ban was meant to start back in 2001, but fireworks companies appealed.",
    src: 'https://sv.wikipedia.org/wiki/Sm%C3%A4llare' },
  { id: 'alt-03', kind: 'clue', cats: ['jul-traditioner', 'sverige', 'svensk-historia'], tags: ['alla'], level: 4,
    q: "Vilken organisation gick Sverige med i på en nyårsdag, efter ett knappt ja i en folkomröstning?", a: "EU", accept: "Europeiska unionen, Europeiska Unionen, EU:s, Den europeiska unionen",
    fact: "Finland och Österrike gick med samma dag. Norge röstade också om saken samma höst, men sa nej.",
    q_en: "Which organisation did Sweden join on a New Year's Day, after a narrow yes in a referendum?", a_en: "The EU", accept_en: "EU, European Union, The European Union",
    fact_en: "Finland and Austria joined on the same day. Norway also voted that autumn, but said no.",
    src: 'https://en.wikipedia.org/wiki/1995_enlargement_of_the_European_Union' },
  // History, 300
  { id: 'alt-09', kind: 'clue', cats: ['historia'], tags: ['alla'], level: 3,
    q: "Vad kallas perioden av spänning mellan öst och väst, som ofta sägs ha tagit slut när Berlinmuren föll?", a: "Kalla kriget", accept: "Det kalla kriget, Kalla kriget, Kallt krig",
    fact: "Namnet syftar på att konflikten aldrig blev het: supermakterna drabbade aldrig samman i direkta strider. USA:s rymdförsvarsplan kallades Stjärnornas krig.",
    q_en: "What is the period of tension between East and West called, often said to have ended when the Berlin Wall fell?", a_en: "The Cold War", accept_en: "Cold War, Kalla kriget",
    fact_en: "The name refers to the conflict never turning hot: the superpowers never fought each other directly. The US space defence plan was nicknamed Star Wars.",
    src: 'https://sv.wikipedia.org/wiki/Kalla_kriget' },
  // Final question, Nyårsafton 1
  { id: 'alt-13', kind: 'final', cats: ['mat-dryck', 'jul-traditioner'], tags: ['alla'], cat: 'Bubbel', cat_en: 'Bubbly',
    q: "Vilken fransk munk sägs felaktigt ha uppfunnit champagnen och har gett namn åt ett lyxmärke?", a: "Dom Pérignon", accept: "Dom Perignon, Pérignon, Perignon, Pierre Pérignon, Pierre Perignon, Dom Perrignon",
    fact: "Han försökte tvärtom hindra vinet från att börja bubbla i flaskan, eftersom flaskorna då kunde explodera. Citatet \"jag dricker stjärnor\" kommer troligen från en reklam långt efter hans död.",
    q_en: "Which French monk is wrongly said to have invented champagne and gave his name to a luxury brand?", a_en: "Dom Pérignon", accept_en: "Dom Perignon, Pérignon, Perignon, Pierre Pérignon, Pierre Perignon",
    fact_en: "He actually tried to stop the wine from starting to fizz in the bottle, since the bottles could then explode. The quote \"I am tasting the stars\" probably comes from an advert long after his death.",
    src: 'https://en.wikipedia.org/wiki/Dom_P%C3%A9rignon_(monk)' },

  // Final question, Nyårsafton 2
  { id: 'alt-14', kind: 'final', cats: ['vetenskap-kropp', 'vader-natur'], tags: ['alla'], cat: 'Vinternatten', cat_en: 'The winter night',
    q: "Vilken stjärna står nästan stilla på natthimlen medan de andra vrider sig runt den, och visar var norr ligger?", a: "Polstjärnan", accept: "Polstjärna, Nordstjärnan, Polaris, Polarstjärnan",
    fact: "Den är bara den 48:e ljusstarkaste stjärnan på himlen. Den har varit en svensk kunglig symbol sedan 1600-talet, bland annat i Nordstjärneorden.",
    q_en: "Which star stands almost still in the night sky while the others turn around it, and shows where north is?", a_en: "The North Star", accept_en: "North Star, Polaris, Pole Star, Polstjärnan",
    fact_en: "It is only the 48th brightest star in the sky. It has been a Swedish royal symbol since the 1600s, through the Order of the Polar Star.",
    src: 'https://sv.wikipedia.org/wiki/Polstj%C3%A4rnan' },
  // Famous people, 500
  { id: 'alt-17', kind: 'clue', cats: ['kandisar', 'svensk-historia'], tags: ['alla'], level: 5,
    q: "Jag byggde ett världsimperium av tändstickor. Efter min död i Paris kraschade allt. Vem är jag? Båda namnen.", a: "Ivar Kreuger", accept: "Ivar Krüger, Ivar Kroger, Ivar Kröger",
    fact: "Som mest hade hans koncern omkring 250 fabriker i 43 länder. Filmen Citizen Kane sägs delvis vara inspirerad av hans liv.",
    q_en: "I built a world empire on matches. After my death in Paris it all collapsed. Who am I? Full name.", a_en: "Ivar Kreuger", accept_en: "Ivar Krüger, Ivar Kroger",
    fact_en: "At its peak his group had about 250 factories in 43 countries. The film Citizen Kane is said to be partly inspired by his life.",
    src: 'https://sv.wikipedia.org/wiki/Ivar_Kreuger' },
  // Sweden, 100
  { id: 'alt-20', kind: 'clue', cats: ['sverige'], tags: ['alla'], level: 1,
    q: "Vilket rödmålat trädjur från Dalarna har blivit en symbol för hela Sverige?", a: "Dalahäst", accept: "Dalahästen, Dalahästar, Dalahast, Trähäst",
    fact: "En jättelik dalahäst stod vid Sveriges paviljong på världsutställningen i New York 1939. I november 2026 fick den EU:s skydd, så äkta dalahästar måste göras i Dalarna.",
    q_en: "Which red-painted wooden animal from Dalarna has become a symbol of all of Sweden?", a_en: "The Dala horse", accept_en: "Dala horse, Dalahäst, Dalecarlian horse, Wooden horse",
    fact_en: "A giant Dala horse stood by Sweden's pavilion at the 1939 New York World's Fair. In November 2026 it got EU protection, so genuine Dala horses must be made in Dalarna.",
    src: 'https://sv.wikipedia.org/wiki/Dalah%C3%A4st' },
  // Geography, 200
  { id: 'alt-22', kind: 'clue', cats: ['geografi', 'europa'], tags: ['alla'], level: 2,
    q: "I vilken bergskedja ligger både Mont Blanc och Matterhorn?", a: "Alperna", accept: "Alpen, Alps, Alpernas",
    fact: "Åtta länder har del av Alperna. Liechtenstein är det enda som ligger helt och hållet i bergskedjan.",
    q_en: "In which mountain range are both Mont Blanc and the Matterhorn?", a_en: "The Alps", accept_en: "Alps, Alperna",
    fact_en: "Eight countries have a share of the Alps. Liechtenstein is the only one that lies entirely within the range.",
    src: 'https://sv.wikipedia.org/wiki/Alperna' },
  // The year 2026, 400
  { id: 'alt-25', kind: 'clue', cats: ['aret-2026', 'natur-djur'], tags: ['alla'], level: 4,
    q: "Babyapan Punch i en japansk djurpark blev världskänd 2026 när han klamrade sig fast vid ett gosedjur. Vilket företag kom gosedjuret från?", a: "IKEA", accept: "Ikea, Ikeas, Ikéa",
    fact: "Gosedjuret var orangutangen Djungelskog, som han fått av skötarna sedan mamman stött bort honom. Punch dog i december, bara drygt ett år gammal.",
    q_en: "Baby monkey Punch at a Japanese zoo went viral in 2026 clinging to a soft toy. Which company made the toy?", a_en: "IKEA", accept_en: "Ikea",
    fact_en: "The toy was the Djungelskog orangutan, which keepers gave him after his mother rejected him. Punch died in December, only just over a year old.",
    src: ['https://en.wikipedia.org/wiki/Punch_(monkey)', 'https://www.femina.se/kultur/26-handelser-vi-tar-med-oss-fran-2026/11760184'] },
];
