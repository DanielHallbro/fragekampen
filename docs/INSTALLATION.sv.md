# Frågekampen: så kommer ni igång

Frågekampen är ett frågespel för vardagsrummet. Datorn visar spelplanen på TV:n och mobilerna är knappar.

## Det här behövs

- En dator med Mac eller Windows, kopplad till TV:n (med sladd eller skärmdelning).
- En mobil till den som läser frågorna, och en mobil till varje spelare (2 till 8).
- Datorn och alla mobiler ska vara på **samma wifi**. Ett gästnätverk fungerar ofta inte. En mobils hotspot går bra.

## 1. Ladda ner

Ladda ner filen för din dator:

- Mac med Apple-chip (M1 eller senare): **Fragekampen-mac-arm64.dmg**
- Äldre Mac med Intel: **Fragekampen-mac-x64.dmg**
- Windows: **Fragekampen-win-x64.zip**

**Mac:**

1. Öppna filen du laddade ner (den ligger i **Hämtade filer**). Ett fönster öppnas med **Frågekampen** och mappen **Appar** (heter **Program** på äldre Mac).
2. Dubbelklicka på **Frågekampen** i fönstret. Första gången varnar Macen (se "Starta första gången" nedan).
3. Sedan frågar Frågekampen om den ska flytta sig till **Appar**. Välj **Flytta till Appar**. Då kopierar den sig dit och startar därifrån.
4. Efter det öppnar du Frågekampen från **Appar** eller **Launchpad**. (Du kan också dra Frågekampen till Appar själv.)

**Windows:** högerklicka på zip-filen och välj **Extrahera alla**. Mappen Fragekampen innehåller programmet och de här instruktionerna.

## 2. Starta första gången

Programmet är inte signerat hos Apple eller Microsoft, så datorn varnar första gången. Det är väntat.

**Mac:**

1. Högerklicka på **Frågekampen** i fönstret och välj **Öppna**. Klicka på **Öppna** i rutan som kommer upp.
2. Finns det ingen knapp **Öppna** (nyare macOS): klicka på **Klar**, öppna **Systeminställningar**, välj **Integritet och säkerhet** och scrolla ner. Klicka på **Öppna ändå** vid Frågekampen och bekräfta med ditt lösenord eller Touch ID. Dubbelklicka sedan på **Frågekampen** igen och välj **Öppna ändå** i rutan som kommer upp.
3. Välj **Flytta till Appar** när Frågekampen frågar.

**Windows:**

1. Dubbelklicka på **Fragekampen.exe**.
2. Kommer rutan "Windows skyddade datorn": klicka på **Mer info** och sedan på **Kör ändå**.

Efter första gången räcker det att dubbelklicka.

## Är det säkert?

Varningen betyder bara att Apple och Microsoft inte vet vem som har gjort programmet, eftersom programmet inte är signerat med ett betalt certifikat från dem. Den betyder inte att något farligt har hittats.

Frågekampen ändrar inga inställningar. Det pratar bara med mobilerna i ert eget wifi och hämtar eller skickar ingenting på internet medan ni spelar. Förutom appen själv sparas bara mappen Frågekampen i din hemmapp. Den som vill kan kontrollera att filen är äkta: hur man gör står under "Is this safe?" i README på GitHub (github.com/DanielHallbro/fragekampen).

## 3. Brandväggen

Om datorn frågar om Frågekampen får ta emot anslutningar, svara **ja**: klicka på **Tillåt** (Mac) eller **Tillåt åtkomst** (Windows, med Privata nätverk ikryssat). Annars kan mobilerna inte nå spelet.

## 4. Spela

- Spelet öppnas i webbläsaren. Visa webbläsaren på TV:n i helskärm.
- **Mac:** inget annat fönster öppnas, och Frågekampen syns inte i Dock. Stäng av spelet med knappen **Stäng av spelet** längst ner på startsidan på TV:n.
- **Windows:** ett fönster med text öppnas också. **Låt textfönstret vara öppet** medan ni spelar. Stäng det, eller tryck på **Stäng av spelet** på TV:n, när ni vill sluta.
- Den som läser frågorna skannar den gula QR-koden på TV:n med mobilens kamera. Spelarna skannar den andra QR-koden och skriver sitt namn.
- Klicka en gång på TV-sidan för att slå på ljudet.

Om du glömmer att stänga av spelet på Macen stänger det av sig självt en kvart efter att TV-fliken stängts, eller efter tre timmar utan att någon har spelat. Spelet sparas först, så ni kan fortsätta nästa gång.

## Om något krånglar

- **Mobilerna kommer inte in:** kontrollera att alla är på samma wifi som datorn, och att du svarade ja till brandväggen.
- **Webbläsaren öppnades inte, eller du stängde TV-fliken:** Mac: öppna Frågekampen i **Appar** igen, så öppnas TV-sidan. Windows: skriv adressen som står i textfönstret (http://localhost:3000/tv) i webbläsaren på datorn.
- **"Port 3000 används redan":** ett annat program använder samma port. Stäng det, eller starta om datorn. (På Windows kan det vara Frågekampen i ett annat fönster: använd det.)
- **Spelet stängdes av misstag:** starta igen. Spelet fortsätter där ni var.

Spelet sparas i mappen **Frågekampen** i din hemmapp. Där hamnar också dina egna frågor, och på Mac en logg (fragekampen.log) som kan hjälpa om något går fel. Ta bort mappen om du vill börja helt från början.

För den som vill skriva egna omgångar: lägg en egen questions.js i mappen Frågekampen, så används den i stället för de inbyggda omgångarna. Filen körs som programkod, så använd bara en fil som du har skrivit själv eller litar på.
