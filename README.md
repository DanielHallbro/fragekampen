# Mellandagskampen

Frågesport på TV:n med mobilerna som buzzers. 30 frågor, en värd, två till åtta spelare som tävlar var för sig.

## Starta

Kräver Node 20 eller senare. Inget behöver installeras.

    cd mellandagskampen
    caffeinate -d node server.js

`caffeinate -d` håller skärmen vaken. TV-vyn öppnas i webbläsaren. Tillåt inkommande anslutningar om macOS frågar.

## Så spelar ni

1. Skärmdela till TV:n och tryck på Helskärm.
2. Värden skannar den gula värdkoden. Den fungerar bara en gång och försvinner sedan.
3. Spelarna skannar spelarkoden och skriver sitt namn.
4. Värden väljer ruta, läser frågan från sin mobil och öppnar sedan knapparna. Då räknar TV:n och mobilerna ner från 3.
5. Snabbast får svara. Rätt ger poäng, fel ger minus och de andra får chansen.

Två rutor ger dubbla poäng. Den som trycker innan knapparna öppnas blir låst en halv sekund.

Mobilerna försöker hålla skärmen tänd så länge sidan är öppen. Lågt batteriläge kan stoppa det. Höj då autolåset i mobilens inställningar.

Musik och ljud spelas från datorn. Klicka en gång på TV-sidan för att slå på ljudet. Musiken stängs av med knappen nere till höger.

## Om något strular

- Mobilerna når inte spelet: kolla att alla är på samma wifi och inte ett gästnät, som ofta blockerar kontakt mellan enheter. Annars funkar en mobils internetdelning.
- Fel nätverk väljs: `HOST_IP=192.168.x.x node server.js`
- Längre nedräkning: `COUNTDOWN=5 caffeinate -d node server.js`
- Porten är upptagen: `PORT=3001 node server.js`
- Servern stängdes: starta igen. Spelet är sparat i `state.json`. Ta bort filen för att börja om helt.
- Värdens mobil dog: tryck Visa svaret och Nästa på datorn, sedan Byt värdmobil och skanna den nya koden.

Egna frågor lägger du in i `questions.js`. Den innehåller alla svar, så visa den inte för spelarna.

## Säkerhet

- Lyssnar bara på localhost och datorns privata wifi-adress. Inget externt anropas.
- TV-vyn och dess kontroller nås bara från datorn själv.
- 128 bitars slumpade koder för spelare och värd. Värdkoden gäller en gång. Sessionen ligger i en HttpOnly-kaka och sparas bara hashad.
- Svaret skickas bara till värden, och till TV:n när det ska visas.
- Kontroll av Host och Origin (mot DNS rebinding och CSRF), strikt CSP, begränsad storlek och takt på anrop.
- Trafiken är okrypterad HTTP. Någon annan på samma wifi kan i teorin avlyssna den, så använd ett nät du litar på.
