# Frågekampen: så kommer ni igång

Frågekampen är ett frågespel för vardagsrummet. Datorn visar spelplanen på TV:n och mobilerna är knappar. Ni behöver inte installera något.

## Det här behövs

- En dator med Mac eller Windows, kopplad till TV:n (med sladd eller skärmdelning).
- En mobil till den som läser frågorna, och en mobil till varje spelare (2 till 8).
- Datorn och alla mobiler ska vara på **samma wifi**. Ett gästnätverk fungerar ofta inte. En mobils hotspot går bra.

## 1. Packa upp

Ladda ner zip-filen för din dator och packa upp den (dubbelklicka på Mac, högerklicka och välj **Extrahera alla** på Windows). Mappen Fragekampen innehåller programmet och de här instruktionerna.

- Mac med Apple-chip (M1 eller senare): **Fragekampen-mac-arm64.zip**
- Äldre Mac med Intel: **Fragekampen-mac-x64.zip**
- Windows: **Fragekampen-win-x64.zip**

**Mac:** Flytta mappen Fragekampen till **Appar** (heter **Program** på äldre Mac) eller till din hemmapp innan du startar. Annars frågar Macen om Terminal får tillgång till filer i mappen **Hämtade filer**. Gör den det: klicka på **Tillåt inte** och flytta mappen.

## 2. Starta första gången

Programmet är inte signerat hos Apple eller Microsoft, så datorn varnar första gången. Det är väntat.

**Mac:**

1. Öppna mappen Fragekampen där du lade den. Högerklicka på **Fragekampen** och välj **Öppna**. Klicka på **Öppna** i rutan som kommer upp.
2. Finns det ingen knapp **Öppna** (nyare macOS): klicka på **Klar**, öppna **Systeminställningar**, välj **Integritet och säkerhet** och scrolla ner. Klicka på **Öppna ändå** vid Fragekampen och bekräfta med ditt lösenord eller Touch ID. Dubbelklicka sedan på **Fragekampen** igen och välj **Öppna ändå** i rutan som kommer upp.

**Windows:**

1. Dubbelklicka på **Fragekampen.exe**.
2. Kommer rutan "Windows skyddade datorn": klicka på **Mer info** och sedan på **Kör ändå**.

Efter första gången räcker det att dubbelklicka.

## Är det säkert?

Varningen betyder bara att Apple och Microsoft inte vet vem som har gjort programmet, eftersom programmet inte är signerat med ett betalt certifikat från dem. Den betyder inte att något farligt har hittats.

Frågekampen installerar ingenting och ändrar inga inställningar. Det pratar bara med mobilerna i ert eget wifi och hämtar eller skickar ingenting på internet medan ni spelar. Det enda som sparas är mappen Frågekampen i din hemmapp. Den som vill kan kontrollera att filen är äkta: hur man gör står under "Is this safe?" i README på GitHub (github.com/DanielHallbro/fragekampen).

## 3. Brandväggen

Om datorn frågar om Frågekampen får ta emot anslutningar, svara **ja**: klicka på **Tillåt** (Mac) eller **Tillåt åtkomst** (Windows, med Privata nätverk ikryssat). Annars kan mobilerna inte nå spelet.

## 4. Spela

- Ett fönster med text öppnas (Terminal på Mac), och spelet öppnas i webbläsaren. Visa webbläsaren på TV:n i helskärm.
- **Låt textfönstret vara öppet** medan ni spelar. Stäng det när ni vill sluta.
- Den som läser frågorna skannar den gula QR-koden på TV:n med mobilens kamera. Spelarna skannar den andra QR-koden och skriver sitt namn.
- Klicka en gång på TV-sidan för att slå på ljudet.

## Om något krånglar

- **Mobilerna kommer inte in:** kontrollera att alla är på samma wifi som datorn, och att du svarade ja till brandväggen.
- **Webbläsaren öppnades inte:** skriv adressen som står i textfönstret (http://localhost:3000/tv) i webbläsaren på datorn.
- **"Port 3000 används redan":** Frågekampen är redan igång i ett annat fönster. Använd det.
- **Spelet stängdes av misstag:** starta igen. Spelet fortsätter där ni var.

Spelet sparas i mappen **Frågekampen** i din hemmapp. Där hamnar också dina egna frågor. Ta bort mappen om du vill börja helt från början.

För den som vill skriva egna omgångar: lägg en egen questions.js i mappen Frågekampen, så används den i stället för de inbyggda omgångarna. Filen körs som programkod, så använd bara en fil som du har skrivit själv eller litar på.
