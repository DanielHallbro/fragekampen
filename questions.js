'use strict';
// SPOILERVARNING: bara värden ska läsa den här filen.
// Två omgångar. Varje kategori har fem frågor, i ordningen 100 till 500 poäng.
// q = frågan, a = svaret, accept = (bara värden ser) andra svar som godkänns, fact = kul fakta som visas på TV:n efter svaret.
module.exports = [
  { name: 'Omgång 1',
    categories: [
      { name: 'Geografi och huvudstäder', clues: [
        { q: 'Vad heter Finlands huvudstad på svenska?', a: 'Helsingfors', accept: 'Helsinki', fact: 'Helsingfors blev huvudstad 1812. Innan dess var det Åbo.' }, // källa: https://historia.hel.fi/en/kaannekohdat/1800-luku/1812-capital-city
        { q: 'Vilken flod rinner genom Kairo?', a: 'Nilen', fact: 'Strax norr om Kairo breder Nilen ut sig i ett stort delta mot Medelhavet.' }, // källa: https://en.wikipedia.org/wiki/Nile
        { q: 'Vilken stad är Turkiets huvudstad?', a: 'Ankara', fact: 'Ankara blev huvudstad 1923, samma år som republiken utropades. Innan dess styrdes riket från Istanbul.' }, // källa: https://en.wikipedia.org/wiki/Ankara
        { q: 'Vilken stad är Australiens huvudstad?', a: 'Canberra', fact: 'Parlamentet satt i Melbourne ända tills det flyttade till Canberra 1927.' }, // källa: https://nca.gov.au/education/canberras-history/canberra-seat-government
        { q: 'Vilken sydamerikansk huvudstad byggdes från grunden mitt i inlandet och ersatte Rio de Janeiro?', a: 'Brasília', accept: 'Brasilia', fact: 'Staden invigdes 1960. Arkitekten Oscar Niemeyer ritade de flesta av dess offentliga byggnader.' }, // källa: https://en.wikipedia.org/wiki/Construction_of_Bras%C3%ADlia
      ] },
      { name: 'Sverige', clues: [
        { q: 'Vilken är Sveriges största sjö?', a: 'Vänern', fact: 'Vänern är Europas tredje största sjö, efter Ladoga och Onega i Ryssland.' }, // källa: https://www.smhi.se/kunskapsbanken/hydrologi/de-stora-sjoarna/fakta-om-vanern
        { q: 'Vad heter Sveriges högsta berg?', a: 'Kebnekaise', fact: 'Sydtoppen är täckt av en glaciär, så dess höjd varierar från år till år.' }, // källa: https://www.svt.se/nyheter/vetenskap/har-ar-sveriges-hogsta-punkt-just-nu
        { q: 'Vad kallades dagen då Sverige bytte från vänstertrafik till högertrafik?', a: 'Dagen H', accept: 'H-dagen, Dag H', fact: 'Bytet skedde klockan fem på morgonen söndagen den 3 september 1967.' }, // källa: https://sv.wikipedia.org/wiki/Dagen_H
        { q: 'Vilket är Sveriges största landskap till ytan?', a: 'Lappland', fact: 'Lappland är nästan 110 000 kvadratkilometer, ungefär en fjärdedel av hela Sverige.' }, // källa: https://sv.wikipedia.org/wiki/Lappland,_Sverige
        { q: 'Vilket är Sveriges minsta landskap till ytan?', a: 'Öland', fact: 'Öland är 1 342 kvadratkilometer, inte ens hälften av näst minsta landskapet Blekinge.' }, // källa: https://sv.wikipedia.org/wiki/Sveriges_landskap
      ] },
      { name: 'Svenska filmtitlar', clues: [
        { q: 'Vad heter Steven Spielbergs film "Jaws" på svenska?', a: 'Hajen', fact: 'Filmen från 1975 brukar räknas som den allra första storfilmen av "blockbuster"-typ.' }, // källa: https://www.moviezine.se/nyheter/hajen-firar-35-arsjubileum
        { q: 'Vad heter filmen "Home Alone" på svenska?', a: 'Ensam hemma', fact: 'Familjens hus ligger i Winnetka, en villaförort till Chicago.' }, // källa: https://sv.wikipedia.org/wiki/Ensam_hemma
        { q: 'Vad heter Marilyn Monroe-filmen "Some Like It Hot" på svenska?', a: 'I hetaste laget', fact: 'Billy Wilder spelade in den i svartvitt 1959, trots att färgfilm då var på modet.' }, // källa: https://sv.wikipedia.org/wiki/I_hetaste_laget
        { q: 'Vad heter filmen "The Shawshank Redemption" på svenska?', a: 'Nyckeln till frihet', fact: 'Filmen bygger på en kortroman av Stephen King.' }, // källa: https://sv.wikipedia.org/wiki/Nyckeln_till_frihet
        { q: 'Vad heter Mel Brooks westernkomedi "Blazing Saddles" på svenska?', a: 'Det våras för sheriffen', fact: 'Filmstjärnan Hedy Lamarr stämde filmbolaget, eftersom skurken hette Hedley Lamarr.' }, // källa: https://sv.wikipedia.org/wiki/Det_v%C3%A5ras_f%C3%B6r_sheriffen
      ] },
      { name: 'Musik', clues: [
        { q: 'Vilken svensk popgrupp bestod av Agnetha, Björn, Benny och Anni-Frid?', a: 'ABBA', fact: 'Gruppnamnet bildades av första bokstaven i medlemmarnas förnamn.' }, // källa: https://sv.wikipedia.org/wiki/ABBA
        { q: 'Med vilken låt om ett par gyllene skor vann bröderna Herrey Eurovision?', a: 'Diggi-loo diggi-ley', accept: 'Diggi loo diggi ley, Diggi-loo', fact: 'Segern 1984 i Luxemburg var Sveriges andra, tio år efter ABBA.' }, // källa: https://sv.wikipedia.org/wiki/Diggi-loo_diggi-ley och https://en.wikipedia.org/wiki/Eurovision_Song_Contest_1984
        { q: 'Vem skrev "Calle Schewens vals"?', a: 'Evert Taube', accept: 'Taube', fact: 'Visan skrevs 1931 som inträdesprov till Pelarorden, vid ett möte på Håtö i Roslagen.' }, // källa: https://sv.wikipedia.org/wiki/Calle_Schewens_vals
        { q: 'Vilken vissångare, född i Nederländerna, sjöng om Fredrik Åkare och Cecilia Lind?', a: 'Cornelis Vreeswijk', accept: 'Cornelis', fact: 'Som ung lärde han sig svenska bland annat genom att läsa serietidningen Fantomen.' }, // källa: https://sv.wikipedia.org/wiki/Cornelis_Vreeswijk
        { q: 'Vem skrev "Nothing Compares 2 U", som blev en världshit med Sinéad O\'Connor?', a: 'Prince', fact: 'Han skrev den 1985 för sitt sidoprojekt The Family. O\'Connors version kom 1990.' }, // källa: https://sv.wikipedia.org/wiki/Nothing_Compares_2_U
      ] },
      { name: 'Mat och resor', clues: [
        { q: 'I vilken italiensk stad står det berömda lutande tornet?', a: 'Pisa', fact: 'Bygget av klocktornet började 1173 och tog nästan 200 år.' }, // källa: https://sv.wikipedia.org/wiki/Lutande_tornet_i_Pisa
        { q: 'I vilken stad ligger Gaudís kyrka Sagrada Família?', a: 'Barcelona', fact: 'Grundstenen lades 1882, och Antoni Gaudí tog över bygget året därpå.' }, // källa: https://sv.wikipedia.org/wiki/Sagrada_Fam%C3%ADlia
        { q: 'Vilken italiensk stad har gett namn åt köttfärssåsen vi äter till spagetti?', a: 'Bologna', fact: 'I Bologna serveras ragùn traditionellt till tagliatelle, inte till spagetti.' }, // källa: https://en.wikipedia.org/wiki/Bolognese_sauce
        { q: 'Från vilken ö kommer grillosten halloumi?', a: 'Cypern', fact: 'Halloumi smälter först vid cirka 135 grader, därför går den att grilla.' }, // källa: https://sv.wikipedia.org/wiki/Halloumi
        { q: 'I vilket land ligger klippstaden Petra?', a: 'Jordanien', fact: 'Nabatéerna högg ut staden i klipporna, och Indiana Jones red dit i en film 1989.' }, // källa: https://sv.wikipedia.org/wiki/Petra_(stad)
      ] },
      { name: 'Historia och natur', clues: [
        { q: 'Vilken planet ligger närmast solen?', a: 'Merkurius', fact: 'Ett år på Merkurius varar bara 88 jorddygn.' }, // källa: https://sv.wikipedia.org/wiki/Merkurius
        { q: 'Vilket grundämne har den kemiska beteckningen Fe?', a: 'Järn', fact: 'Latinets namn är ferrum. Jordens kärna består till stor del av järn och nickel.' }, // källa: https://sv.wikipedia.org/wiki/J%C3%A4rn
        { q: 'Vilken svensk drottning abdikerade, blev katolik och flyttade till Rom?', a: 'Drottning Kristina', accept: 'Kristina', fact: 'Hon ligger begravd i Peterskyrkan i Vatikanen, bland påvar.' }, // källa: https://sv.wikipedia.org/wiki/Drottning_Kristina
        { q: 'Vilket havsdjur har tre hjärtan och blått blod?', a: 'Bläckfisk', accept: 'Åttaarmad bläckfisk, Octopus', fact: 'Två av hjärtana pumpar blodet genom gälarna, det tredje runt resten av kroppen.' }, // källa: https://www.sciencefocus.com/nature/why-does-an-octopus-have-more-than-one-heart
        { q: 'I freden i vilken dansk stad fick Sverige Skåne, Halland, Blekinge och Bohuslän?', a: 'Roskilde', fact: 'Freden slöts 1658. Innan dess hade Karl X Gustav lett sin armé över de frusna Bälten.' }, // källa: https://sv.wikipedia.org/wiki/Freden_i_Roskilde
      ] },
    ],
    final: { cat: 'Almanackan', q: 'Vilken månad har fått sitt namn efter en romersk gud med två ansikten, ett bakåt och ett framåt?', a: 'Januari', accept: 'Jan, January', fact: 'Janus var gud för allt som börjar, och ett ansikte såg in i det förflutna, det andra in i framtiden.' }, // källa: https://en.wikipedia.org/wiki/Janus och https://sv.wikipedia.org/wiki/Januari
  },
  { name: 'Omgång 2',
    categories: [
      { name: 'Svensk TV och nöje', clues: [
        { q: 'I vilket SVT-program gissar man resmål medan man ser film från ett tåg?', a: 'På spåret', fact: 'Premiären var 1987. Idén kom från ett gammalt BBC-klipp om en tågresa London–Brighton.' }, // källa: https://sv.wikipedia.org/wiki/P%C3%A5_sp%C3%A5ret
        { q: 'Vilket sommarprogram sänds från Sollidenscenen i Stockholm?', a: 'Allsång på Skansen', accept: 'Allsången', fact: 'Allsången startade redan 1935, men sändes i TV först 1979.' }, // källa: https://sv.wikipedia.org/wiki/Alls%C3%A5ng_p%C3%A5_Skansen
        { q: 'Vem regisserade "Sällskapsresan" från 1980 och spelade själv huvudrollen?', a: 'Lasse Åberg', accept: 'Åberg', fact: 'Resan gick till den påhittade orten Nueva Estocolmo på Gran Canaria.' }, // källa: https://sv.wikipedia.org/wiki/S%C3%A4llskapsresan
        { q: 'Vilken film från 1982 handlar om teaterfamiljen Ekdahl i Uppsala?', a: 'Fanny och Alexander', fact: 'Ingmar Bergmans film vann fyra Oscar, bland annat för bästa utländska film.' }, // källa: https://sv.wikipedia.org/wiki/Fanny_och_Alexander
        { q: 'Vem ledde SVT:s "Här är ditt liv" på 1980-talet?', a: 'Lasse Holmqvist', accept: 'Holmqvist', fact: 'I ett avsnitt 1982 bytte de roller: Jan Guillou ledde och Holmqvist var hedersgäst.' }, // källa: https://sv.wikipedia.org/wiki/H%C3%A4r_%C3%A4r_ditt_liv
      ] },
      { name: 'Sport', clues: [
        { q: 'Vilken svensk tennisspelare vann Wimbledon fem år i rad, 1976–1980?', a: 'Björn Borg', accept: 'Borg', fact: 'Han vann dessutom Franska öppna sex gånger.' }, // källa: https://sv.wikipedia.org/wiki/Bj%C3%B6rn_Borg
        { q: 'På vilken ort går Vasaloppets målgång?', a: 'Mora', fact: 'Blåbärssoppa har serverats vid kontrollerna längs de nio milen sedan 1958.' }, // källa: https://sv.wikipedia.org/wiki/Vasaloppet
        { q: 'Vilket land vann när herrarnas fotbolls-VM spelades i Sverige?', a: 'Brasilien', fact: 'Finalen på Råsunda slutade 5–2 mot Sverige, och 17-årige Pelé gjorde mål.' }, // källa: https://sv.wikipedia.org/wiki/V%C3%A4rldsm%C3%A4sterskapet_i_fotboll_1958
        { q: 'Vilken svensk boxare slog Floyd Patterson och blev världsmästare i tungvikt?', a: 'Ingemar Johansson', accept: 'Ingo', fact: 'Matchen gick mitt i natten svensk tid, men över tre miljoner svenskar lyssnade på radio.' }, // källa: https://sv.wikipedia.org/wiki/Ingemar_Johansson
        { q: 'I vilken italiensk fotbollsklubb spelade den svenska trion Gre-No-Li?', a: 'AC Milan', accept: 'Milan', fact: 'Gunnar Gren, Gunnar Nordahl och Nils Liedholm hade först tagit OS-guld i London 1948.' }, // källa: https://sv.wikipedia.org/wiki/Gre-No-Li
      ] },
      { name: 'Jul och traditioner', clues: [
        { q: 'I vilken stad står den stora halmbocken som ofta blir nedbränd?', a: 'Gävle', fact: 'Den första bocken restes den 1 december 1966.' }, // källa: https://sv.wikipedia.org/wiki/G%C3%A4vlebocken
        { q: 'Vad heter tjuren som luktar på blommor i Kalle Ankas julafton?', a: 'Ferdinand', accept: 'Tjuren Ferdinand', fact: 'När SVT tog bort honom 1982 blev protesterna så stora att han sändes direkt efteråt.' }, // källa: https://sv.wikipedia.org/wiki/Kalle_Anka_och_hans_v%C3%A4nner_%C3%B6nskar_God_Jul
        { q: 'Vad heter dagen den 13 januari, då julen dansas ut?', a: 'Tjugondag Knut', accept: 'Tjugondedag Knut, Knut, Knutsdagen', fact: 'Dagen är uppkallad efter den danske hertigen Knut Lavard, som mördades 1131.' }, // källa: https://sv.wikipedia.org/wiki/Tjugondag_knut
        { q: 'Vem skrev sagan om Karl-Bertil Jonssons julafton?', a: 'Tage Danielsson', accept: 'Tage', fact: 'Sagan kom först i boken "Sagor för barn över 18 år" från 1964.' }, // källa: https://sv.wikipedia.org/wiki/Karl-Bertil_Jonssons_julafton
        { q: 'Vem skrev dikten "Tomten", som börjar "Midvinternattens köld är hård"?', a: 'Viktor Rydberg', accept: 'Rydberg', fact: 'Han lär ha skrivit ner alla elva verserna på en väns rygg i Slottsskogen.' }, // källa: https://sv.wikipedia.org/wiki/Tomten_(dikt)
      ] },
      { name: 'Ord och uttryck', clues: [
        { q: 'Fortsätt ordspråket: "Borta bra, men hemma …"', a: 'bäst', fact: 'På engelska säger man i stället "There\'s no place like home".' }, // källa: https://en.wikiquote.org/wiki/Swedish_proverbs
        { q: 'Fortsätt ordspråket: "Man ska inte sälja skinnet förrän björnen är …"', a: 'skjuten', fact: 'Norrmännen säger nästan exakt samma sak: "selge skinnet før bjørnen er skutt".' }, // källa: https://en.wiktionary.org/wiki/don%27t_count_your_chickens_before_they%27re_hatched
        { q: 'Vad går katten kring, när någon undviker att komma till saken?', a: 'Het gröt', accept: 'Gröt, varm gröt', fact: 'Danskarna säger nästan likadant: "gå som katten om den varme grød".' }, // källa: https://www.omniglot.com/bloggle/?p=18236
        { q: 'Vad kallas ett ord som "kajak", som blir likadant baklänges?', a: 'Palindrom', fact: 'Ett av de längsta är finskans saippuakivikauppias, som betyder täljstenshandlare.' }, // källa: https://sv.wikipedia.org/wiki/Palindrom
        { q: 'Vilken stad ska man se "och sedan dö", enligt ett gammalt talesätt?', a: 'Neapel', accept: 'Napoli', fact: 'På italienska heter det "Vedi Napoli e poi muori". Goethe gjorde uttrycket känt i ett brev från Neapel 1787.' }, // källa: https://en.wiktionary.org/wiki/see_Naples_and_die
      ] },
      { name: 'Konst och litteratur', clues: [
        { q: 'Vem skrev böckerna om Pippi Långstrump?', a: 'Astrid Lindgren', accept: 'Lindgren', fact: 'Hästen fick namnet Lilla Gubben när Inger Nilsson klappade den under TV-inspelningen.' }, // källa: https://sv.wikipedia.org/wiki/Pippi_L%C3%A5ngstrump
        { q: 'Vem målade Mona Lisa?', a: 'Leonardo da Vinci', accept: 'Leonardo, da Vinci', fact: 'Tavlan stals från Louvren 1911 och var borta i över två år.' }, // källa: https://sv.wikipedia.org/wiki/Mona_Lisa
        { q: 'Vilken norsk konstnär målade "Skriet"?', a: 'Edvard Munch', accept: 'Munch', fact: 'I ett hörn står det: "Kan kun være malet af en gal Mand". Länge trodde man att en besökare skrev det, men 2021 slog Nasjonalmuseet fast att det var Munch själv.' }, // källa: https://nasjonalmuseet.no/en/stories/explore-the-collection/munch-malet-av-gal-mann-engelsk
        { q: 'Vem skrev romanen "Utvandrarna" om Karl Oskar och Kristina?', a: 'Vilhelm Moberg', accept: 'Moberg', fact: 'Emigranterna kommer från Ljuder socken i Småland och bosätter sig i Minnesota.' }, // källa: https://sv.wikipedia.org/wiki/Utvandrarserien
        { q: 'Vilken svensk konstnär målade "Midvinterblot", som Nationalmuseum först refuserade?', a: 'Carl Larsson', accept: 'Larsson', fact: 'Tavlan såldes utomlands, men museet köpte tillbaka den 1997 för 14,6 miljoner kronor.' }, // källa: https://sv.wikipedia.org/wiki/Midvinterblot_(m%C3%A5lning)
      ] },
      { name: 'Djur och natur', clues: [
        { q: 'Vilket djur kallas ibland "skogens konung", eftersom tjurens horn liknar en krona?', a: 'Älg', accept: 'Älgen, Älgtjur', fact: 'Älgen är världens största hjortdjur. Tjuren fäller hornen varje vinter och får nya på våren.' }, // källa: https://sv.wikipedia.org/wiki/%C3%84lg och https://en.wikipedia.org/wiki/Moose
        { q: 'Vad heter rätten som låter alla röra sig fritt i naturen och plocka bär och svamp?', a: 'Allemansrätten', accept: 'Allemansrätt', fact: 'Sedan 1994 står allemansrätten i grundlagen, i regeringsformen.' }, // källa: https://sv.wikipedia.org/wiki/Allemansr%C3%A4tten
        { q: 'Vilken liten skogsblomma med rosa klockor är uppkallad efter Carl von Linné?', a: 'Linnea', accept: 'Linnaea, Linnea borealis', fact: 'Linnea är Smålands landskapsblomma, och Linné hade den i sitt adelsvapen.' }, // källa: https://sv.wikipedia.org/wiki/Linnea_(v%C3%A4xt)
        { q: 'Vilket fjällrovdjur kallades förr filfras och har ett latinskt namn som betyder frossare?', a: 'Järv', accept: 'Järven, Fjällfras, Filfras', fact: 'Den amerikanska delstaten Michigan har smeknamnet "the Wolverine State", alltså Järvstaten.' }, // källa: https://sv.wikipedia.org/wiki/J%C3%A4rv
        { q: 'Vilken sångfågel röstades fram till Sveriges nationalfågel, både 1962 och 2015?', a: 'Koltrast', accept: 'Koltrasten', fact: 'Sångens skönhet avgjorde. Hanen är helsvart med gul näbb, honan är brun.' }, // källa: https://www.sverigesradio.se/artikel/6248463
      ] },
    ],
    final: { cat: 'Namnens ursprung', q: 'Vilket sydamerikanskt land har fått sitt namn efter det latinska ordet för silver?', a: 'Argentina', accept: 'Argentinien', fact: 'Namnet kommer från latinets argentum och hänger ihop med Río de la Plata, Silverfloden.' }, // källa: https://sv.wikipedia.org/wiki/Argentina
  },
];
