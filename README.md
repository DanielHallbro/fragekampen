# Mellandagskampen

Frågesport på TV:n med mobilerna som buzzers. Flera omgångar med 30 frågor och en slutfråga var, en värd, två till åtta spelare som tävlar var för sig.

## Starta

Kräver Node 20 eller senare. Inget behöver installeras.

    cd mellandagskampen
    caffeinate -d node server.js

`caffeinate -d` håller skärmen vaken. TV-vyn öppnas i webbläsaren. Tillåt inkommande anslutningar om macOS frågar.

## Så spelar ni

1. Skärmdela till TV:n och tryck på Helskärm.
2. Värden skannar den gula värdkoden. Den fungerar bara en gång och försvinner sedan.
3. Spelarna skannar spelarkoden och skriver sitt namn.
4. Välj omgång på TV:n eller värdens mobil. Första omgången som inte är spelad är förvald. Spelade omgångar står som "spelad". "Slumpad omgång" gör en ny tavla ur frågebanken, med frågor som inte varit med de två senaste omgångarna. Den hamnar sist i listan och blir vald. Tryck igen för en ny. "Välj kategorier" och "Egna frågor" öppnar egna sidor på datorn, se nedan.
5. Tryck "Starta med genomgång". TV:n visar reglerna på fyra bilder, och värden kan läsa dem högt från mobilen. Sedan kommer en övningsfråga där poängen inte räknas. Efter den nollas poängen och spelet börjar på riktigt. Båda delarna går att hoppa över, och "Starta utan genomgång" går direkt till tavlan.
6. Värden väljer ruta, läser frågan från sin mobil och öppnar sedan knapparna. Då räknar TV:n och mobilerna ner från 3, och knapparna tänds samtidigt överallt.
7. Snabbast reaktion får svara, och har 15 sekunder på sig. Klockan syns på TV:n, hos den som svarar och hos värden. När tiden är ute avgör värden ändå. Rätt ger poäng, fel ger minus och de andra får chansen.

Två rutor ger dubbla poäng. Tavlan visar inte vilka. När en sådan väljs visar TV:n en stor skylt, och alla mobiler visar "Dubbla poäng!" innan knapparna öppnas.

Den som trycker innan knappen lyser blir låst tills knappen har lyst i en sekund. Spärren räknas från när knappen tänds, inte från trycket, så den som chansar förlorar mot alla som reagerar inom en sekund.

### Rättvisa knappar

Varje mobil och TV:n mäter hur mycket deras klocka skiljer sig från datorns, flera gånger när de kopplar upp och sedan var 15:e sekund. Servern bestämmer en exakt tid när knapparna tänds, och alla skärmar tänds på den tiden, oavsett när meddelandet kom fram. Mobilen skickar med hur lång tid det tog från att knappen tändes till trycket. Efter första trycket väntar servern ungefär en kvarts sekund på fler tryck, och den med kortast reaktionstid vinner, även om trycket kom fram senare över wifi. När buzzen är avgjord visar TV:n allas reaktionstider, snabbast först, och vilka som tryckte för tidigt. Tryck som kom fram efter insamlingen visas också, men kan aldrig vinna. Efter ett fel svar står förra öppningens tider kvar mindre. Varje mobil visar den egna tiden.

### Skiljefrågan

Delar flera förstaplatsen efter slutfrågan blir det skiljefråga. Bara de som delar förstaplatsen får buzza, och poängen ändras inte. Första rätta svaret vinner. Svarar någon fel får de andra chansen. Får ingen rätt kommer nästa skiljefråga. När frågorna är slut blir det delad seger, och värden kan när som helst välja delad seger.

### Slutfrågan

När rutorna är slut, eller när någon trycker Avsluta, kommer slutfrågan.

1. TV:n visar kategorin. Alla satsar poäng på mobilen, från 0 upp till sina poäng. Den som har 500 eller mindre får ändå satsa upp till 500. Insatsen går att ändra tills frågan visas.
2. Värden går vidare när alla har satsat, eller trycker "Visa frågan ändå". Den som inte satsat har satsat 0.
3. Frågan visas överallt. Alla skriver sitt svar på mobilen inom 60 sekunder.
4. Värden rättar svaren på sin mobil. TV:n visar ingenting under tiden. Inget svar räknas som fel.
5. TV:n visar ett svar i taget, från lägst poäng till högst. Rätt ger insatsen, fel tar den. Sist kommer rätt svar och vinnaren.

Nytt spel går tillbaka till starten, där ni kan välja nästa omgång.

Mobilerna försöker hålla skärmen tänd så länge sidan är öppen. Lågt batteriläge kan stoppa det. Höj då autolåset i mobilens inställningar.

Musik och ljud spelas från datorn. Klicka en gång på TV-sidan för att slå på ljudet. Musiken stängs av med knappen nere till höger.

## Välj kategorier

Knappen "Välj kategorier" i lobbyn öppnar en sida på datorn (bara där, inte på mobilerna). Den visar alla kategorier och hur många frågor som finns på varje nivå, utan dem som varit med de två senaste omgångarna. En röd siffra betyder att nivån saknar frågor.

- Sök, eller klicka i listan. Enter väljer den första träffen. Upp till sex kategorier, i den ordning du väljer dem. Klicka på en plats för att ta bort den, och ▲ flyttar den uppåt.
- Filter: publik (alla frågor, passar alla, yngre och alla, äldre och alla) och "Bara egna frågor".
- "Slumpa resten" fyller de tomma platserna med kategorier som har frågor på alla nivåer.
- "Skapa omgång" gör tavlan och går tillbaka till lobbyn, där "Vald omgång" står sist och är vald. Går en kategori inte att fylla står det vilken och vilka nivåer som saknas. Färre än sex kategorier ger en mindre tavla.

## Egna frågor i redigeraren

"Egna frågor" i lobbyn öppnar redigeraren, också bara på datorn. Där skriver, ändrar och tar du bort egna frågor: kategorier, nivå (eller slutfråga och skiljefråga), publik, fråga, svar, fler godtagna svar med komma emellan, fakta och, om du vill, engelska. Finns svaret redan i banken visas en varning. Frågorna i `bank/*.js` syns i en egen lista som bara går att läsa, så att du ser vad som redan finns.

De egna frågorna sparas i `bank/egna.json`, som servern skriver och som inte är med i git. De får taggen `egen`, och syns direkt i kategoriväljaren och i slumpade omgångar. Tas en fråga bort som en sparad omgång använder byts den mot en annan fråga på samma nivå. Säkerhetskopiera filen om du vill behålla frågorna. En annan plats: `EGNA_FILE=/sökväg/egna.json node server.js`

### Egna kategorier

Överst i redigeraren, under "Egna kategorier", lägger du till egna kategorier, byter namn på dem och tar bort dem. Namnet är 1 till 40 tecken, och engelska är valfritt (utan engelska visas det svenska). Ett namn som en annan kategori redan har går inte att använda. Högst 200 egna kategorier.

De egna kategorierna syns bland kryssrutorna i frågeformuläret, märkta "Egen". En egen fråga kan ha både egna kategorier och kategorierna i banken. I kategoriväljaren står de sist, märkta "Egen", och fungerar som de andra. Har en egen kategori frågor på alla fem nivåer kan den också komma med i "Slumpa resten" och i "Slumpad omgång".

En kategori går bara att ta bort när ingen fråga använder den. Flytta frågorna till en annan kategori, eller ta bort dem, först. Byter en kategori namn medan en omgång spelas byts rubriken på TV:n direkt. Kategorierna sparas i samma fil, `bank/egna.json`.

## Svenska och engelska

TV:n och varje mobil har en egen språkknapp, "English" eller "Svenska". Den finns redan innan man har gått med, så den som inte pratar svenska kan byta direkt. Valet sparas i webbläsaren, och svenska gäller tills någon byter. Alla väljer själva, så en spelare kan ha engelska medan resten har svenska.

- TV:n på engelska visar frågan, svaret, faktan, kategorierna och omgångarnas namn på engelska, med svenskan mindre under. På svenska visar TV:n bara svenska.
- Värden ser alltid frågan, svaret, `accept` och faktan på båda språken, med sitt eget språk störst.
- Spelarnas namn och svaren de skriver översätts aldrig. Värden rättar slutfrågan för hand som vanligt.

## Om något strular

- Mobilerna når inte spelet: kolla att alla är på samma wifi och inte ett gästnät, som ofta blockerar kontakt mellan enheter. Annars funkar en mobils internetdelning.
- Fel nätverk väljs: `HOST_IP=192.168.x.x node server.js`
- Längre nedräkning: `COUNTDOWN=5 caffeinate -d node server.js`
- Porten är upptagen: `PORT=3001 node server.js`
- Servern stängdes: starta igen. Spelet är sparat i `state.json`, också en slumpad omgång. Börja om helt gör du med knappen längst ner på värdens mobil, eller genom att ta bort filen.
- Vilka frågor som har varit med, och hur ofta de besvarats rätt, sparas i `history.json`. "Börja om helt" och "Glöm spelade omgångar" glömmer vilka frågor som varit med, men inte hur ofta de besvarats rätt. Filen går att ta bort. En annan plats: `HISTORY_FILE=/sökväg/history.json node server.js`
- Värdens mobil dog: om någon just svarar kan du trycka Rätt eller Fel på datorn. Tryck sedan Visa svaret och Nästa, därefter Byt värdmobil och skanna den nya koden. Under slutfrågan finns Byt värdmobil direkt.
- Servern startade om mitt i slutfrågan: insatser och svar finns kvar, och svarstiden börjar om på 60 sekunder.

## Egna frågor

Det enklaste är redigeraren ovan. Alla frågor i Omgång 1–5 ligger i frågebanken, `bank/*.js`, och `questions.js` pekar på dem med deras id. Banken och `questions.js` innehåller alla svar, så visa dem inte för spelarna. Allt kontrolleras när servern startar, och fel skrivs ut. Hur banken ser ut står i HANDOFF.md.

En omgång kan också skrivas med hela frågorna direkt i `questions.js`, som Extra: Nya i Sverige (`questions-expat.js`). Det går att blanda: en ruta är antingen ett id ur banken, som `'o1-04'`, eller en hel fråga. Slutfrågan och skiljefrågorna likaså.

    module.exports = [
      { name: 'Omgång 1',
        categories: [
          { name: 'Geografi', clues: [
            { q: 'Frågan', a: 'Svaret', accept: ['Annat svar som godtas'], fact: 'Kul fakta som visas efteråt' },
            // fem frågor per kategori, från 100 till 500 poäng
          ] },
          // upp till åtta kategorier, sex passar TV:n bäst
        ],
        final: { cat: 'Kategori', q: 'Slutfrågan', a: 'Svaret', accept: 'Annat svar', fact: 'Kul fakta' } },
      { name: 'Omgång 2', categories: [ /* ... */ ], final: { /* ... */ } },
    ];

Varje omgång kan ha egna skiljefrågor, `tiebreak: [{ q: 'Frågan', a: 'Svaret' }, ...]`, med `accept`, `fact` och engelska fält som vanliga frågor. De används först. Utan dem, eller när de är slut, används tre inbyggda.

Varje omgång kan också ha en egen övningsfråga, `practice: { cat: 'Övning', q: 'Frågan', a: 'Svaret' }`, med `accept` och `fact` på samma sätt. Utan den används en inbyggd fråga om spelets namn.

`accept` och `fact` får utelämnas. `accept` kan vara en text eller en lista och syns bara för värden. `fact` visas på TV:n och hos värden när svaret visas. Om du ändrar filen behålls spelarna, men spelet börjar om från starten.

Engelska fält är valfria och ligger bredvid de svenska: `name_en` på omgångar och kategorier, `q_en`, `a_en`, `accept_en` och `fact_en` på frågor, och dessutom `cat_en` på `final` och `practice`. `accept_en` kan vara en text eller en lista, precis som `accept`. Saknas ett engelskt fält visas det svenska.

    { q: 'Vilken flod rinner genom Kairo?', a: 'Nilen', q_en: 'Which river flows through Cairo?', a_en: 'The Nile', accept_en: 'Nile' }

Testerna för spelreglerna körs med `node --test test/*.test.js`. Fler verktyg finns i `test/tools/`, se HANDOFF.md.

## Säkerhet

- Lyssnar bara på localhost och datorns privata wifi-adress. Inget externt anropas.
- TV-vyn och dess kontroller, kategoriväljaren och redigeraren nås bara från datorn själv.
- 128 bitars slumpade koder för spelare och värd. Värdkoden gäller en gång. Sessionen ligger i en HttpOnly-kaka och sparas bara hashad.
- Svaret skickas bara till värden, och till TV:n när det ska visas.
- Insatser och svar på slutfrågan ser bara spelaren själv, tills de visas på TV:n. Svaren ser värden när det är dags att rätta.
- Kontroll av Host och Origin (mot DNS rebinding och CSRF), strikt CSP, begränsad storlek och takt på anrop. Det gäller också klockan, `POST /api/time`, som bara svarar med serverns tid.
- Mobilens reaktionstid rimlighetskontrolleras: den kan inte vara negativ, och inte längre än tiden tills trycket kom fram.
- Trafiken är okrypterad HTTP. Någon annan på samma wifi kan i teorin avlyssna den, så använd ett nät du litar på.
