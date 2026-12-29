# Frågekampen: handoff

README.md is for players and hosts; this file is for developers (and AI assistants) working on the code.

Read this first when picking the project up in a new chat. This file is for whoever develops the game next. The game was called Mellandagskampen until it was renamed for the public repo (2026-12-28).

Last updated: 2026-12-28, late evening (after the second real game: a picked board and a random board).
- Gameplay screenshots are in the README (`docs/screenshots/`), cropped and with metadata stripped.
- Tied buzzes now re-race, similar categories are kept apart on random boards, and questions were tuned from play (see below).
- The bank (436 questions), the picker, the editor and own categories are done.
- Renamed to Frågekampen.
- Packaged for Mac and Windows; Mac arm64 verified on a real machine, including Gatekeeper.
- The Mac download is now a real app (Fragekampen.app in a .dmg, no Terminal window) with a quit button on the TV and auto-shutdown; built and tested locally, not yet released or double-click-tested (see "The Mac app").
- A private GitHub repo with green CI, a tested release pipeline and a Homebrew formula.
- 2026-12-29: the TV lobby is tidied up (one round line with a "Byt omgång" popup, a "Skapa en egen:" row, and bottom-left "Stäng av spelet", "Byt värdmobil" and "Fler inställningar"); the README's lobby screenshot shows the new lobby (English mode).
- 2026-12-29: test tooling: a test-only seed (`FRAGEKAMPEN_SEED`, e2e's `E2E_SEED`), expected/actual and server logs on e2e failures, the e2e log as a CI artifact on failure, neutral test names (see "Tests").
- 2026-12-29: the Mac app moves itself to Applications ("Flytta till Appar"), see "Moving itself to Applications". Tested with real ditto/xattr/codesign on a locally built app; not yet by a real double-click.

## What it is
A Swedish family quiz game. The TV (the computer's browser, `http://localhost:3000/tv`) shows a category board. A host phone reads the questions and judges, and 2–8 player phones are buzzers. Everyone joins via QR codes. Zero npm dependencies, Node 22.

Start it: `NO_OPEN=1 caffeinate -d node server.js` (see README for env vars). Game state persists in `state.json`, question history in `history.json`, own questions in `bank/egna.json` (all gitignored, mode 0600).

## Target audience (this drives every question decision)
- A mixed-age group, from young adults to retirees. They are allmänbildade (think På spåret viewers), not quiz nerds, and not technical.
- Every question should be fair across the generations. The audience tags `ung`, `äldre` and `alla` help balance a board.
- The "Extra" board is for newcomers to Sweden playing together with Swedes, which is also why the UI is bilingual.

### Question rules learned from real play
- **No year or number as an answer, and no question that needs an exact year.** This was the first test-play feedback; year finals were "impossible".
- **Omgång 1 hit the right level.** Omgång 2 was too hard: 10 of 29 never answered. These failed:
  - naming the author or painter of a specific work (Munch, Backman, Carl Larsson, Tage Danielsson);
  - "name the term" questions (palindrom, akronym);
  - completing old sayings;
  - niche facts (Syrakusa, koltrast as national bird, Saltsjöbaden).
  Lesson: matching Omgång 1 "on paper" overshot. Aim at or slightly below it.
- **Targets:**
  - 100–300 answered right most of the time;
  - 400 about half the time;
  - 500 may be hard (the user is fine with that), but not obscure.
- **Writers overestimate difficulty.** Independent reviewers moved about 20–40 % of new bank questions DOWN a level, mostly 500s that gave the answer away. Write 500s genuinely harder (no giveaway hint words) and expect the review to lower some.
- **The 100s must be easy for everyone.** Avoid weird trivia (a tree's age was "weird").
- **Learned from the second game (picked and random boards):**
  - If the answer is a full name, say so in the question ("Vi vill ha båda namnen"); otherwise a half answer starts an argument.
  - Don't give hints that rule out the alternatives ("neither Zürich nor Geneva"); that made a 400 trivial.
  - Tiebreakers need real (medium) difficulty; "the sea between Europe and Africa" was too easy.
  - In a "what do these share" final, don't include the one everybody knows (Pippi gave away red hair).
  - Moved after play: Indian flag 300→400 (Wales 400→300 on Omgång 4), Ferrero Rocher 200→400, Saltsjöbaden 500→400 and Scener ur ett äktenskap 400→500 (it took Saltsjöbaden's place as the 500 on Omgång 2). Taekwondo at 400 was judged a perfect fit.
- **Finals** are answered with a word or name that is easy to type and can be reasoned out in 60 s. Each final must be a different kind from the others.
- **Every question:**
  - Swedish plus English fields;
  - at most about 20 words;
  - one clear answer, with variants in `accept`;
  - a true, fun `fact`;
  - a source URL that was actually checked, in `src` (it used to be a `// källa:` comment);
  - no answer repeated anywhere across the boards.

## Boards (status)
| Board | Questions in | Status |
|---|---|---|
| Omgång 1 | bank/omgang1.js (ids o1-01…o1-34) | played (worked well) |
| Omgång 2 | bank/omgang2.js | played (too hard, see above) |
| Omgång 3 | bank/omgang3.js | reviewed, not played. Estimate about 23–25/30 |
| Omgång 4 | bank/omgang4.js | reviewed, not played. Estimate about 25–27/30 |
| Omgång 5 | bank/omgang5.js | reviewed, not played. Estimate about 25–27/30 (city category easy) |
| Nyårsafton 1 + 2 | bank/nyar-tema.js, aret-2026.js, nyar-vanliga-1/2.js, nyar-alternativ.js | written 2026-12-29 for New Year's Eve, picked question by question by the user; not played yet. New category `aret-2026` (Året 2026); its 2026 facts were verified against fetched sources. |
| Extra: Nya i Sverige | questions-expat.js (inline, NOT in the bank) | for expats and Swedes playing together, not played |
| Slumpad omgång | generated from the bank in the lobby | played once, worked |
| Picked board ("Vald omgång") | built in the category picker | played once, worked |

`questions.js` is still the entry point. It exports the board list: Omgång 1–5 as curated boards that reference bank ids, then `require('./questions-expat.js')`. `bank.js` `loadAll()` reads the bank and questions.js and resolves the ids. Each board has:
- `name`/`name_en`;
- 1–8 (6 fits the TV) `categories`, each `{ name, name_en, clues: [5 entries] }` (100→500);
- a `final`;
- an optional `practice` question (inline only);
- an optional `tiebreak` array.

Every clue, final and tiebreak entry is either a bank id (string) or an inline question object, mixed freely. Resolved questions carry their `id` (inline ones have none).

Question text fields:
- `q`, `a`: required;
- `accept`: optional, a string or a list;
- `fact`: optional;
- `q_en`, `a_en`, `accept_en`, `fact_en`: optional;
- finals also `cat`, `cat_en`.

At startup `checkBank()` (bank.js) validates the bank, `resolveBoards()` checks that every id exists and has the right kind, and `checkBoards()` (game.js) validates the resolved boards. Any error is printed in Swedish and the server exits.

## Architecture
- **`game.js`:** all rules, pure, with no network. `createGame({ boards, now, ... })` returns `view(who)` and `act(who, msg)`.
  - **Phases:** lobby → (intro → practice) → board ⇄ clue/countdown/open/buzzed/reveal → final-bet → final-answer → final-judge → final-reveal → (tiebreak) → end.
  - **Secrecy:** `view()` gives each role (tv / host / player) only what it may see. Players never get questions or answers, and nobody sees others' bets or answers before the reveal.
  - **Buzzing:**
    - Phones sync their clocks to the server (`POST /api/time`, NTP style).
    - The server sends an absolute `openAt`, and phones send `pressedAt`.
    - The lowest reaction within a 275 ms window (`COLLECT_MS`) wins.
    - Early presses lock until `openAt` + 1000 ms.
    - Late presses are recorded for display only.
    - **Ties re-race:** if the fastest presses round to the same hundredth (`hundredths()` in game.js, `Math.round(ms / 10)`, the same rounding the TV uses via `common.js`; dom-smoke checks they agree for 0–20000 ms), nobody wins. `decide()` sets `clue.rerace` to the tied ids and calls `countdown(true)` with a 5 s countdown (`RERACE_MS`, `reraceMs` option). `field()` then only lets those ids buzz; a repeat tie repeats. Works in clues, doubles, practice and the tiebreaker, and survives restore (the host reopens; still only the tied players). The TV shows "Lika snabba!" with the tied times on the "Förra:" line; others' phones show "Inte med".
  - **Answer timer** (15 s) is display only; the host judges.
  - **Catch-up rule in the final** (2026-12-28): `outOfReach(players)` (pure, exported) lists the players with `s + max(s, BET_FLOOR) < leader`; exactly reaching the leader, a shared lead and the leader are never in it. `toFinal()` stores the list as `S.fin.behind`, so it is fixed for the whole final and survives restore (an older state without it gets it from `fin.before` or the current scores). A right answer pays `2 × bet`, a wrong one costs `bet`; bet limits are unchanged. `result()` adds `double` and `gain`. `fin.behind` is in every role's view (it follows from public scores); bets stay secret. TV: an extra rule line, "Dubbelt betalt för rätt svar: …" and a ×2 badge in final-bet, "Insats 500, dubbelt betalt: +1000" in the reveal. Player: a line on the bet form and the doubled amount in the reveal. Host: the same line and "(dubbelt)". One line in the rules slide about the final.
- **`bank.js`:** pure functions for the question bank: `loadBank`/`loadAll` (the only ones that touch files), `checkBank`, `resolveBoards`, `effLevel`, `makeBoard`, `boardIds`.
  - `OVERLAP` lists category groups that must not share a random board: film-tv/svensk-film-tv, historia/svensk-historia, mat-dryck/godis, and geografi/europa/varlden/stader. Categories the user picks are always kept; the random fill skips a category whose group is already on the board.
- **`egna.js`:** own questions and own categories (`bank/egna.json`). Pure: `normalizeOwn`, `upsertOwn`, `deleteOwn`, `sameAnswer`, `catMap`, `normalizeCat`, `upsertCat`, `deleteCat`; file: `loadOwn`, `saveOwn` (atomic tmp+rename, 0600). Caps: `MAX_OWN` 2000 questions, text lengths in `MAX`, 12 accepts, 5 sources, 5 categories per question, `MAX_OWN_CATS` 200 own categories, `MAX_CAT_NAME` 40 characters.
- **`saved.js`:** saved rounds (2026-12-28). Pure: `cleanName`, `boardOf` (id form only: 1–6 categories `{ name, name_en?, cat, clues: [5 ids] }`, `final` id, `tiebreak` ids; inline questions can't be saved), `addSaved`, `renameSaved`, `deleteSaved`, `summary` (what the TV list gets: id, name, at, category headings, newest first), `checkSaved`; file: `loadSaved`, `saveSaved` (atomic tmp+rename, 0600). File `saved-boards.json` in the data folder (`dataPaths().saved`, `SAVED_FILE` overrides, gitignored): `{ v: 1, saved: [{ id: 'sparad-<10 hex>', name, at, board }] }`. Caps: `MAX_SAVED` 200, `MAX_SAVED_NAME` 40 characters, names cleaned like own category names and unique case-insensitively. A broken file stops the server (like egna.json), so it is never overwritten by mistake; `--check` reads it too.
  - **In the game:** `game.markSaved(id, name, only)` and `game.useSaved(entry)`, called only by server.js (not reachable through `act()`). `useSaved` (lobby only) puts the board in `S.rnd` with `random: true` and `saved: id`, takes category names from the bank as they are now, runs `repairBoard` (missing ids replaced, with an `S.notice` saying so; if it can't be repaired, an error and the previous round stays). It then plays, stamps history and resumes like a random round. Saving renames the lobby's round to the saved name (in the lobby only); a name equal to a questions.js board gets " (sparad)"/" (saved)", since played rounds are tracked by name. The lobby board list has `saved: true` for it, which hides the save button.
  - **API** (localhost only, same checks as `/api/egna`: remote 127.0.0.1 + `Host: localhost:PORT`, Origin, `application/json`, 4 KB, 10/s; GET refuses cross-site `Sec-Fetch-Site`): `GET /api/sparade` → `{ saved, max, maxName, phase }`; `POST /api/sparade { name }` saves the current `S.rnd` (lobby only); `POST /api/sparade/rename { id, name }`; `POST /api/sparade/delete { id }`; `POST /api/sparade/start { id }` → `{ ok, repaired }`. Errors 400 `{ error, error_en }`.
  - **Export/import (2026-12-28):** `exportRound(entry, { own, ownCats })` gives `{ format: 'fragekampen-round', v: 1, name, board, own: { questions, categories } }`: bank questions by id only, plus the own questions the round uses (as stored in egna.json) and the own categories they or the board use. No saved id, time, history or stats. `GET /api/sparade/export?id=` (same GET checks as `/api/sparade`) sends it with `Content-Disposition: attachment` (`Frågekampen – <name>.json`, unsafe characters replaced, ASCII fallback; `exportDisposition`). `POST /api/sparade/import` (same POST checks, 256 KB `MAX_IMPORT_BYTES`, a too-big Content-Length gets 413 before reading) runs `importRound`, which is pure and changes nothing on an error: format/version (a newer `v` gets its own message), only known keys, `boardOf`, at most 41 own questions; a bank id of the wrong kind is an error; an id that is neither in the file nor the bank (or an `egen-` id not in the file, even if the importer has one with that id) counts as missing. Own categories: same name (sv or en, case-insensitive) as any existing category, bank ones included, is reused, otherwise `upsertCat` (English name dropped if only it clashes). Own questions: same kind + q + a as an existing own question is reused, otherwise `normalizeOwn` with new `egen-` ids, so every editor rule and cap applies (MAX_OWN, MAX_OWN_CATS, lengths). Missing squares go through `repairBoard`; the reply has `added`, `reused`, `newCats`, `swapped`, `dropped`, and the TV says how many were swapped. The name gets " (2)", " (3)" … if taken (`uniqueName`). The server writes egna.json first, then saved-boards.json. The import doesn't select the round.
  - **UI:** "Sparade omgångar" (in the lobby's "Skapa en egen:" row) and "Spara omgången" (on the lobby's round line, when a random or picked round is chosen and not saved yet). Both open a dialog in `<div class="modal">` in tv.html, outside `.app`, so SSE re-renders never touch it and typed text keeps focus. The list has Välj, Byt namn (inline field), Exportera (an `<a download>` to the export URL, so no script is needed for the download) and Ta bort (the two-step `confirmBtn`); under it, Importera opens a hidden `<input type=file>`, and the file is read in the browser (size and JSON checked first) and posted as JSON. Escape closes it; it closes when the game leaves the lobby.
- **`history.js`:** `createHistory({ data, save })` is the interface game.js gets (`data()`, `start(ids)`, `record(id, ok)`, `clear()`); `loadHistory`/`saveHistory` do the file (atomic tmp+rename, 0600). Tests use it in memory.
- **`createGame` extras:** `bank`, `history` and `rand` (0 ≤ x < 1) are injected. Lobby action `random` (TV or host, with `seq`) calls `makeBoard`, stores the board in id form as `S.rnd` (so state.json resumes it) and selects it. It is shown last in the lobby list with `random: true`. If the bank can't fill even one category, `S.notice` (sv+en) is shown to TV and host only.
- **`platform.js`:** pure helpers for the packaged app and both OSes: `dataPaths` (data folder and file paths incl. `log`, `FRAGEKAMPEN_HOME`/`--data-dir`, env overrides), `parseArgs` (`--check`, `--data-dir`, `--help`), `questionsSource` (the questions.js override), `pickLan` (LAN IP, macOS and Windows interface names), `openCommand` (browser), `protectedLocation` (Downloads/Desktop/Documents, `translocated`, `volume`), and for the Mac app: `appMode`, the move-to-Applications decisions (`appBundle`, `appsDirFor`, `plistBundleId`, `imageMounted`, `trashName`, `movePlan`, `BUNDLE_ID`) and texts (`moveAppDialog`, `moveRefusedDialog`, `moveFailedDialog`, `testDialogAnswer`), `dialogArgs`/`dialogAnswer` (osascript; the text goes in argv, never into AppleScript code), `isOurServer`, `shouldRotate`, `idleLimits`/`idleAction` (auto-shutdown and caffeinate). See "Packaging".
- **`macapp.js`:** the Mac app's file/network/screen side: `openLog` (append, 0600, rotated to `.1` over 1 MB), `probe`/`probeSettled` (GET `/tv` on 127.0.0.1 to see whether Frågekampen already runs on the port), `showDialog` (`/usr/bin/osascript`, `NO_DIALOG=1` skips it, `FRAGEKAMPEN_TEST_DIALOG_ANSWER` answers it without osascript), `openTv`, `moveApp` + `bundleIdAt` (the app moves itself to Applications, see "Moving itself to Applications") and `launch` (the launcher, see "The Mac app").
- **Quit (`POST /api/quit`, 2026-12-28):** localhost only like the other computer-only APIs (remote 127.0.0.1 + `Host: localhost:PORT`, Origin, `application/json`, 1 KB body, 5/s). `shutdown(reason)` in server.js saves state.json (every write is already synchronous), sets `shutdown` in every TV view (`'quit'` or `'no-activity'`), stops caffeinate, and exits 0 after 250 ms. The TV lobby has "Stäng av spelet"/"Quit the game" in the bottom-left `.resets` row (two-step `confirmBtn`, all modes); afterwards the TV shows "Spelet är avstängt. Du kan stänga fönstret." and hides the "lost contact" banner.
- **`server.js`:** HTTP and SSE, QR tokens, sessions (HttpOnly cookie, hashed), Host/Origin checks, strict CSP, rate limits. It listens only on localhost and the LAN IP.
  - **Test-only seed (2026-12-29):** `FRAGEKAMPEN_SEED=<0–4294967295>` (parsed strictly by `parseSeed` in platform.js; anything else stops the server) replaces the game's randomness with `seeded()` from game.js (mulberry32), one stream shared by `rand` (makeBoard, repairBoard, the picker, importRound's repairs) and `randInt` (doubles, who starts). It prints `Test mode: random seed N (the game's random picks are predictable; for tests only).` at startup (English only, like all test output). QR tokens, sessions and all ids stay `crypto`-random. The stream restarts with every server start. Not in README's settings table on purpose: a known seed makes the doubles predictable. `/tv`, `/tv/kategorier`, `/tv/egna` and the picker/editor API are localhost only (remote 127.0.0.1 and `Host: localhost:PORT`, same rule as the TV).
- **`public/`:**
  - `tv.js` (TV), `player.js` (host and player phones);
  - `kategorier.html`/`kategorier.js` (category picker) and `egna.html`/`egna.js` (editor), body class `desk`;
  - `common.js`: the `T` string table (sv/en), clock sync, helpers;
  - `music.js`: synthesized Web Audio tracks `hiss`, `fraga`, `vanta`, `final`. The final has a tempo rise at 30 s left, 1 tick/s for the last 15 s and bells for 5…1.
  - **Answer timer (15 s after a buzz):** the TV ticks once per second for the last 5 s, from `answerClock` in tv.js, then the time's-up sound. Music is silent while someone answers.
  - `style.css`.
- **TV lobby (2026-12-29, Backlog 8; revised the same day after user feedback that a ⚙ icon hid too much):** title; top right the language button; the QR cards and "Vilka är med?" (when the host's phone is disconnected, a hint under it: "Öppna värdsidan igen på mobilen, eller tryck Byt värdmobil."); one round line "Omgång: <name>" + "Byt omgång" (+ "Spara omgången" for an unsaved random/picked round); a quieter row "Skapa en egen:" with "Slumpa en ny omgång", the links "Välj kategorier" and "Egna frågor", and "Sparade omgångar" (opens the saved dialog); notices; the start buttons (still the focus); bottom left `.resets` with "Stäng av spelet", "Byt värdmobil" (whenever a host is registered, connected or not) and "Fler inställningar"; "Spela musik" bottom right. Two popups reuse the `.modal` (`dlg.mode` `'rounds'` and `'menu'`, `role=dialog`, `aria-modal`, an h2): **Byt omgång** = every `st.boards` entry (`aria-pressed` on the chosen one, the "spelad" mark; a click does `pick` and closes); **Fler inställningar** = "Glöm spelade omgångar" (a round played) and "Börja om helt" (two-step `confirmBtn` with `renderModal` as redraw; confirming closes the popup, then acts). These two have no inputs, so `render()` re-renders them on every SSE update; focus stays on the same button via a `data-k` key (`keep()`), the first open focuses the chosen round / first item, and closing focuses the opener again. A menu confirm survives a `seq` change while the menu is open (the usual reset is skipped), is dropped if its button disappears, and is cleared when the menu closes. Escape closes any dialog; a click outside (pointerdown and click both on the backdrop) closes rounds, menu and the saved list (not while renaming, and never the save form, so typed text isn't lost); Tab is kept inside an open dialog. The host phone's lobby (player.js) is unchanged.
- **Language** is per device (localStorage `sprak`). The TV in English shows English big and Swedish small. The host phone always shows both.

## Tests
- `node --test test/*.test.js`: unit tests for game.js, bank.js, egna.js, history.js, platform.js (incl. the Mac app helpers: app-mode detection, dmg/translocation checks, the osascript argv, the "is it ours" check, log rotation, the idle decisions), macapp.js (`test/macapp.test.js`, the log file and `moveApp` with stubbed ditto/xattr/codesign/open/hdiutil, so it runs on Linux) and saved.js (`test/saved.test.js`) (151 at last count, including export/import: round trip, reuse of questions and categories, name numbering, missing ids repaired, hostile files), including the catch-up rule (the s + max = leader boundary, BET_FLOOR, leader never, double win, normal loss, restore, the rules slide). Must pass. They include the migration test: the resolved boards must deep-equal `test/fixtures/boards-before.json`, the snapshot taken before the migration. When a curated question is deliberately changed, patch the snapshot by hand (keep its key order and 1-space indent) rather than regenerating it, so the diff shows only the change. A curated question's `level` must match its row. `test/fixture-bank.js` is a small bank for generator tests.
- `node test/tools/dom-smoke.js`: renders every phase of tv.js and player.js (the TV lobby: the round line, the Skapa en egen row with its links, the bottom-left buttons with and without a host, the disconnected-host hint, Byt värdmobil in two steps, no ⚙ and no old round row, the Byt omgång popup with only the rounds, the chosen one pressed and focused, the played mark, focus kept across a live re-render, pick closes and refocuses, Escape and click-outside (not for the save form), the Fler inställningar popup's items with and without a played round, two-step confirms that survive a new state, are forgotten when the popup closes and are dropped when their button disappears, and the popup closing when the game starts; the fake DOM has `focus()`/`activeElement` and records document key listeners; the lobby's quit button in two steps, the shut-down page, an error from the server, and the `no-activity` message;including the catch-up lines in final-bet and the doubled amount in the reveal on TV, host and player), the saved-rounds dialog (empty list, save with an error and a duplicate name, list, rename, choose, the Export link, delete in two steps, import of a file with an own question and a missing bank id, the same file again, not JSON, another format, too big, a newer version, closes on start), plus the picker and the editor (search, pick, "Slumpa resten", an unfillable build, a real build, save with the duplicate-answer warning, language switch keeping the draft, delete; own categories: the "Egen" marker and counts in the picker, "Slumpa resten" with "Bara egna frågor", a build from an own category, and the editor's category section with add, duplicate name, rename, delete refused while in use, delete), against a fake DOM, in sv and en, and flags Swedish text left in English mode.
- `node test/tools/music-sim-final.js`: simulates the final track's timing.
- **Reproducing an e2e failure (2026-12-29):** e2e picks a seed (`E2E_SEED` if set, else random), prints `e2e seed: N (rerun with E2E_SEED=N)` first, and passes it as `FRAGEKAMPEN_SEED` to every server it starts (also the app-mode and move-to-Applications ones). `E2E_SEED=N node test/tools/e2e.js` gives the same random boards, repairs, doubles and starting player (timing can still differ). Its first part (`seedRepro`, port 3998, own temp files) starts servers with seed N twice and N+1 once, rolls two random rounds on each and checks: same seed, same rounds; another seed, other rounds; new QR codes every time (crypto). It prints a fingerprint of the rounds and the main run prints `random round: <categories>`, so two runs can be compared by eye.
  - **Failure output:** `check(cond, label, detail)` takes an optional detail (a function evaluated only on failure, a value, or `{ expected, actual }`, cut to about 240 characters), and the shorthands `eq`, `status` (status code + start of the body), `accepted`/`refused` (the action's reply), `modeIs` (file modes) and `said(r)` show what came back. On any failure e2e prints, before the summary: the first failure with the TV's phase, round, seq, scores and clue at that moment; the last 40 lines of stdout/stderr of every process it started (kept per start); the last 40 lines of every app-mode log file; and the seed again after the list. Processes still running at the end are stopped. dom-smoke has `fail(msg, { expected, actual })`, and `expect()` prints the missing pattern and the page text (cut to 300 characters); only some of its checks use `fail` so far.
  - Test names are neutral (Kategori A/B, Testkategori, Testomgång, Delad omgång e2e); keep it that way in new tests.
  - **Language of the tooling:** everything CI shows is English: the console output and comments of `test/tools/*.js` (FAIL lines, labels, summaries such as `Checked 452 English views. No failures.`), the seed line and the unit test names in `test/*.test.js`. The strings the tests assert against stay as they are (Swedish UI text, the T table, `--check`'s `OK: …` line). Unit test bodies and the other files still have Swedish comments.
- `node test/tools/e2e.js`: a full game against a real server on port 3999, using a temp copy of the project (without `dist/`). It checks:
  - every SSE payload for leaks (also bank answers and bank metadata);
  - buzz fairness, the tiebreak, doubles and restarts;
  - history.json stamps, a random round (roll, start, play a clue, statistics) and a restart on it;
  - phase (b): phones and the LAN Host refused on the pages and the API, Origin/content-type/size/rate checks, create/edit/duplicate warning/delete through the API (temp `EGNA_FILE`, 0600), picker counts without question text, an unfillable build message, a board built from an own-questions category, playing an own clue, deleting an own question the running board uses, and a restart that resumes it.
  - own categories: the same refusals on `/api/egna/kategori` and `/kategori/delete` (phone, player, LAN Host, Origin, content-type), bad names, create, five questions at levels 1–5 in it, picker counts with `own: true`, build and play a clue, rename while the board runs (the TV heading follows), delete refused while in use, delete after its questions are gone, and a restart that resumes the board.

  - saved rounds (temp `SAVED_FILE`): the same refusals on `/api/sparade*` (phone, player, LAN Host, cross-site GET, Origin, content-type, size, rate), bad and duplicate names, save (0600, id form), list without question text, rename, choose, play (history stamped), choosing mid-game refused, a restart that resumes it, a hand-written entry with a missing question (repaired, with the notice), and delete.
  - export/import (`savedShare`): export refused from phone, player, LAN Host and cross-site, unknown id 404, the download headers (Content-Disposition, CSP, nosniff) and content; import refused from phone, player, LAN Host, bad/missing Origin, wrong content-type, over 256 KB (413), not JSON, another format, a `__proto__` key, a too long own question, with nothing written; then an import with an own question in an own category and a missing bank id (added, repaired, files 0600), the same file again (reused, name gets " (2)"), an export that carries the own question, and choosing the imported round.
  - the catch-up rule: `fin.behind` equals `outOfReach` of the scores and is the same for everyone, and the reveal math uses the double payout.
  - quit: `/api/quit` refused from phone, player, LAN Host, bad/missing Origin, wrong content-type, a non-object and an oversized body, GET; then (last) a real quit: another TV page gets `shutdown: 'quit'`, the server exits 0, state.json is intact and 0600.
  - app mode (`FRAGEKAMPEN_APP=1`, own ports 3993–3997 and temp data folders, `NO_DIALOG=1`): the launcher exits 0 with no output, the log (0600) in the data folder (0700) gets the start text, a second launch only "opens" the TV, quit refusals and a real quit, the next start resumes the game; auto-shutdown with short `FRAGEKAMPEN_IDLE_TV_MS` (not while a TV is connected, a reconnect cancels, then exits with the reason in the log) and `FRAGEKAMPEN_IDLE_ACTIVITY_MS` (an action resets it, the TV gets `no-activity`, exits); a port held by another program (message in the log, the server gives up) with an oversized log moved to `.1`; a broken saved-boards.json (message in both languages, exits).

  **It needs the sandbox off**, because the sandbox blocks binding ports.
- Not testable here: the real phones and the TV layout (there's no headless browser on the machine). The user tests in Brave and on phones.

## Working notes (Claude Code in this repo)
- **Git:** `git commit` needs the sandbox disabled, because writes in `.git/` are blocked. Commit messages are one line with no body (maintainer preference).
- **How the work was run:** the main chat orchestrates and audits, and subagents do the subtasks. For questions the steps are: a writer agent, then an independent reviewer or fact-checker agent, then the orchestrator spot-checks and commits. Code agents get disjoint files; questions go in separate files while code is being edited.
- **Friction:** the maintainer keeps a separate friction log outside the repo.
- **Comments:** code comments are English (translated 2026-12-29). UI strings, question content and the `// källa:` source comments in questions*.js (parsed by tools/migrate-to-bank.js) stay Swedish.

## GitHub status (2026-12-28)
- The repo is **https://github.com/DanielHallbro/fragekampen**, **PUBLIC** since 2026-12-28 (evening). CI is green as public.
- **Release `v1.0.1`** (built by CI from commit a6bdbd9, the catch-up rule, saved rounds and the top-up questions included) has build-provenance attestations; `gh attestation verify Fragekampen-mac-arm64.zip --repo DanielHallbro/fragekampen` passes and names `release.yml@refs/tags/v1.0.1`. It does **not** yet include the "move out of Downloads" tip (that came after; it ships with the next release).
- **Release `v1.1.0`** (2026-12-29): the first with the Mac app in a .dmg (self-move to Applications, quit button, idle shutdown), export/import of saved rounds, Node's license in every download and the reworded facts. v1.0.2 added the Downloads tip; v1.0.0 is marked superseded in its notes. The Homebrew formula points at the v1.1.2 tarball (sha256 72d38987…4b82089). v1.1.1 (2026-12-29) added the two New Year's Eve rounds; v1.1.2 (2026-12-29, commit 7ad7f52, attested) the tidied TV lobby.
- **Homebrew tap** is live: https://github.com/DanielHallbro/homebrew-tap (`Formula/fragekampen.rb` pointing at the v1.0.1 tarball, sha256 99e77af8…fa0a9, README, MIT LICENSE). **Verified 2026-12-28 with a real `brew install` on the user's Mac:** it needs `brew trust --formula danielhallbro/tap/fragekampen` first (newer Homebrew refuses untrusted taps), pulls Homebrew's `node` plus about 10 of Node's shared libraries, started the server and opened the browser. Side effect worth knowing: installing `node` unlinks a force-linked `node@22`, and the library upgrades during install can break an old `node@22` bottle (fix: `brew upgrade node@22 && brew link --force --overwrite node@22`).
- **Release `v1.0.0`:** the three zips plus SHA256SUMS.txt, built locally with `node tools/build.js` from commit a7f5ff0. Its SHA256SUMS.txt also lists the bare binaries, which aren't on the release (so `shasum -c` needs `--ignore-missing`). It has no attestation.
- **What has been verified:**
  - **CI** is green on GitHub, on Node 22 and current, in about 1 minute per push.
  - **The release pipeline** ran end to end on tag `v1.0.1-rc.1` in about 2.5 minutes: build, checksums, e2e against the packaged Mac app, publish. The test release and tag were then deleted, and suffixed tags now become pre-releases. Attestation was skipped, since the repo is private.
  - **The user's Mac test:** downloaded from the release, the macOS 15+ Gatekeeper flow worked (Klar → Systeminställningar → Integritet och säkerhet → Öppna ändå → double-click again → Öppna ändå), with the host phone connecting over wifi. No firewall prompt appeared on that Mac. The warning looks alarming for a security-minded project, which is why the README has an "Is this safe?" section and the verification route; Apple notarization (about 99 USD/year) was not chosen.
- **GitHub Actions minutes:** while private, macOS minutes count ×10 against the free 2,000/month (a release costs about 25). Everything is free once public.
- From the next release on, releases are built by CI (see "CI and releases"). Pushing and `gh` need the sandbox off.

### Before going public (checklist)
1. ~~Add screenshots~~ **done 2026-12-28** (lobby, board, question with reaction times, double answer, final, winner, three phones, picker, editor). Phone shots were cropped with `sips` (status bar, address bar with the LAN IP, nav bar) and all PNG metadata chunks (eXIf, iTXt) stripped. Do the same for any future screenshot.
2. ~~Flip visibility~~ **done 2026-12-28**.
3. ~~Check CI after the flip~~ **done** (green).
4. ~~Cut v1.0.1 from CI~~ **done**, attestation verified. Original note: cut **v1.0.1 from CI** (`git tag v1.0.1 && git push origin v1.0.1`), so the binaries have build-provenance attestations. Then check one: `gh attestation verify Fragekampen-mac-arm64.zip --repo DanielHallbro/fragekampen`. Consider marking v1.0.1 as the latest release and noting in v1.0.0's notes that it was built locally.
5. ~~Create the tap repo~~ **done**. Original note: create the tap repo **DanielHallbro/homebrew-tap** and add the formula with v1.0.1's url and sha256 (see "Homebrew").
6. **Still open (the user):** test the download and warning flow from the release page on a clean Mac and on Windows, and `brew tap danielhallbro/tap && brew trust --formula danielhallbro/tap/fragekampen && brew install fragekampen` (newer Homebrew refuses untrusted taps without the trust step) on a Mac.

## CI and releases
- **`.github/workflows/ci.yml`:** on push and pull request to main, on ubuntu-latest, Node 22 and `current` (the newest Node, which the Homebrew formula gets). Runs `node server.js --check`, the unit tests, dom-smoke, music-sim-final and e2e (ports bind fine there; about a minute). The e2e output is also `tee`d to `e2e-log/e2e.log` (with `pipefail`); if the job fails, a step prints the seed line as an `::error::` annotation and the log is uploaded as the artifact `e2e-log-node-<version>` (14 days, `actions/upload-artifact` pinned like in release.yml). The release workflow's e2e step does the same (artifact `e2e-log`). Token is `contents: read`.
- **`.github/workflows/release.yml`:** triggered by pushing a tag `v*`, or by hand (Actions → Release → Run workflow) with an existing tag as input.
  - **Job `build`** (macos-latest, `contents: read` only): checks the tag name, checks out the tag, Node 22, runs the tests, `node tools/build.js` with `FRAGEKAMPEN_VERSION` = the tag (all three targets; on a clean runner it downloads Node from nodejs.org and postject from npm into `dist/cache/`), `shasum -c` on SHA256SUMS.txt, mounts each dmg read-only (codesign verify, plutil, the Applications link, instructions and node-LICENSE.txt), then e2e against the binary inside the .app for the runner's architecture (`E2E_BIN=dist/mac-<arch>/Fragekampen.app/Contents/MacOS/Fragekampen`, `E2E_PHONE_ADDR=127.0.0.1`; the full game in terminal mode and the app-mode part). Uploads the dmgs, the Windows zip and SHA256SUMS.txt as the workflow artifact `release-files` (14 days).
  - **Runner capacity:** GitHub's macOS arm64 runners had capacity problems on 2026-12-28. If the job queues or fails for that reason, re-run it, or change `runs-on` to `macos-15-intel` for one release (the e2e then tests the x64 app).
  - **Job `release`** (ubuntu-latest): the only job with write permissions: `contents: write`, `id-token: write`, `attestations: write`. Downloads the artifact, checks the sums again, attests build provenance for the dmgs, the zip and SHA256SUMS.txt with `actions/attest-build-provenance`, then uses `gh` with the built-in token:
    - tag push, no release yet: `gh release create` (published, notes generated plus a short "how to verify" note);
    - tag push, a draft exists: uploads with `--clobber`; a published release exists: uploads without `--clobber`, so existing files are never replaced silently;
    - manual run: creates a **draft** release (only visible to collaborators), and never touches a release that already exists (it only leaves the files in the run's artifacts). Delete a test draft with `gh release delete vX.Y.Z` before running it again.
  - The workflow defaults to `permissions: {}`; all actions are pinned to full commit SHAs with the version in a comment. `.github/dependabot.yml` bumps them weekly.
  - **Attestations need a public repo** on the free plan. The attest step has `if: github.event.repository.visibility == 'public'`, so while the repo is private the pipeline still builds and releases, and prints a warning instead. A release built while private has no attestation; cut a new one after going public.
  - If the e2e smoke step on the macOS runner ever fails for an environment reason (e.g. no private LAN address on the runner), the release stops before anything is published. Fix or drop that step; it is the only one that needs networking on the runner.
- **How to cut a release:** make sure main is green, then `git tag vX.Y.Z && git push origin vX.Y.Z`. CI tests, builds, attests (public repo) and uploads. Afterwards update the Homebrew formula (url + sha256) in the tap. The Node version in the binaries is the latest 22.x on the runner at that time.
- **Verify a release** (also in README, "Is this safe?"): `shasum -a 256 -c --ignore-missing SHA256SUMS.txt`, and `gh attestation verify <dmg or zip> --repo DanielHallbro/fragekampen`, which shows the commit and workflow that built it.

## Homebrew
- Formula: `packaging/homebrew/fragekampen.rb`, to be copied to the tap repo DanielHallbro/homebrew-tap as `Formula/fragekampen.rb`. Steps (create the tap, update url and sha256 per release, audit/test commands, user commands) are in `packaging/homebrew/README.md`.
- It installs the source tarball for a tag into `libexec` with **no** `depends_on "node"` (since 2026-12-28; see packaging/homebrew/README.md for why). `bin/fragekampen` picks a Node >= 22 (PATH first, then Homebrew `node`/`node@*` kegs) or exits with a `brew install node` hint, sets `FRAGEKAMPEN_HOME="${FRAGEKAMPEN_HOME:-$HOME/Frågekampen}"`, runs node on server.js under `/usr/bin/caffeinate -dims` when it exists, and passes flags through. `test do` runs `fragekampen --check` and checks that it wrote nothing.
- **Data folder from source:** `FRAGEKAMPEN_HOME=<dir>` or `node server.js --data-dir <dir>` (the flag wins) puts state.json, history.json and bank/egna.json in that folder, with the same layout and 0700 creation as the packaged app's `~/Frågekampen/`, and a `questions.js` there overrides the boards. A leading `~` is expanded. `STATE_FILE`, `HISTORY_FILE` and `EGNA_FILE` still win. Without either, `node server.js` behaves as before (project folder). Limit: from source, a `questions.js` in the data folder has no fallback to the built-in `questions-expat.js` (only the packaged app has that), so a `require('./questions-expat.js')` in it needs that file next to it.
- **`--check`:** loads the bank, own questions and boards with the same validation as startup, prints `OK: N frågor i banken, …` and exits 0 (or the usual error and 1). It runs before the data folder is created and before the LAN check, so it writes nothing and needs no network. Works in the packaged app too.
- Not verified locally: `brew style`/`brew audit` (they need to install Homebrew's style gems and write to /opt/homebrew, which this task ruled out) and a real `brew install`. The wrapper was rendered from the formula and run against a copy of the source: `--check` passes and writes nothing.

## Backlog / next steps
0. **Test tooling (small, optional):** most of dom-smoke's 60-odd `console.log('!! …')` checks still print only their label; move them to `fail()` with expected/actual when they are touched. e2e checks with a long `&&` chain could be split so the failing part is named.
1. **Question bank, random boards, category picker and editor.** Spec decided, see below. Build in phases: (a) bank format + migration + generator + history (**done 2026-12-28**, see "Phase (a): as built"); (b) picker + editor pages (**done 2026-12-28**, see "Phase (b): as built"); (c) fill the bank (**done 2026-12-28**, see "Phase (c): as built"). Own categories also **done 2026-12-28**.
2. **Custom boards:** mostly covered now by the category picker, own questions and own categories.
   - Saving a picked or random board under a name is **done 2026-12-28** (`saved.js`, see Architecture). Sharing a saved round as a file (export/import) is **done 2026-12-28** too. Not yet tried between two real computers.
3. **Bank top-up (small).** Two cells are still under 3 clues: godis L5 (1) and uppfinningar L5 (2). The user hasn't decided whether to fill them.
4. **Next session:** play Omgång 3 + 4, or try random and picked boards.
   - **Seen working in real play (2026-12-28):** the reaction-time list including "för tidigt", the double splash, the tiebreak and its winner screen, the category picker, random boards.
   - **Feedback still pending:** the difficulty of Omgång 3–5, the final's 1 tick/s, the answer-timer tick-tock in the last 5 s (tv.js `answerClock`, a square-wave tone of 2500/1800 Hz; adjust if it sounds harsh), the negative bars, the editor page, and the new tie re-race on real phones.
   - **After a session:** the statistics in history.json start adjusting levels after 3 plays of a question.
5. **Packaging:** built 2026-12-28, see "Packaging" below. v1.0.0 is on GitHub Releases. CI builds and attests releases from now on ("CI and releases"), and Homebrew is an alternative route ("Homebrew"). Still open: test on Windows and an Intel Mac, and the "Before going public" checklist.
   - **Real Mac app in a .dmg: done 2026-12-28** (see "The Mac app"), with the quit button on the TV, auto-shutdown and Node's license in every download. Not yet released or tried by double-click: the user should test the dmg → Applications → Gatekeeper → firewall flow, the move-to-Applications flow (double-click in the mounted dmg → Gatekeeper → Flytta till Appar → it starts from Applications; also from Downloads, and with an older copy in Applications), a second double-click while running, the port-busy dialog, and the auto-shutdown after closing the TV tab.
6. **Catch-up rule in the final: done 2026-12-28** (double payout for a right answer when you can't reach the leader even with a full bet; see Architecture). Not yet tried in real play: whether it makes the final feel fair or too swingy.
7. **Real-device checks** still pending:
   - sync and lighting on iPhone after sleep;
   - the tie re-race ("Lika snabba!", 5 s countdown, "Inte med" on the others' phones);
   - the final's ticking, and the answer timer's last-5-seconds tick;
   - the negative bars on the end screen;
   - the picker's column alignment, fixed twice from screenshots (a fixed 19em name column); confirm it looks right.
8. **Tidy up the TV lobby: done 2026-12-29** (see "TV lobby" under Architecture): one round line with a "Byt omgång" popup, a visible "Skapa en egen:" row, and bottom left "Stäng av spelet", "Byt värdmobil" and a "Fler inställningar" popup for the two resets. A first version hid the tools behind a ⚙ icon; the user rejected that (non-technical players won't press an icon). Not yet seen on a real TV. The README screenshot was replaced with the new lobby. The original notes:
   - Seven round buttons in one row (Omgång 1–5, Extra, Slumpad omgång), and two more coming with the New Year's rounds, plus a second row of four dashed buttons (Slumpa en ny omgång, Välj kategorier, Egna frågor, Sparade omgångar). Too many equal-weight choices.
   - "Slumpad omgång" next to "Slumpa en ny omgång" is confusing.
   - Footer: three small buttons on the left (Byt värdmobil, Börja om helt, Stäng av spelet), the big start button in the middle, "Spela musik" alone on the right.
   - Ideas to discuss with the user first: one "Välj omgång" area (a list or a popup with played/unplayed marks) instead of a row of buttons; group the computer-only tools (picker, own questions, saved rounds) under one button; move the rarely used reset/host/quit buttons into a small settings menu; keep the start button and the QR codes as the clear focus.

## Question bank, random boards and editor: spec (decided with the user 2026-12-27)

### Goals
- Replayability: every question lives in a tagged bank, and boards are generated from it.
- **The curated boards (Omgång 1–5) stay**, and their questions are part of the bank.
- **"Extra: Nya i Sverige" stays a separate bonus board.** Its questions are NOT in the bank, and there is no `expat` tag.

### Bank format (single source of truth)
- **Location:** `bank/*.js`. The loader reads every file, and each file exports an array of questions.
- **Fields:**
  ```js
  { id: 'geo-014',                 // unique, stable, never reused
    kind: 'clue' | 'final' | 'tiebreak',
    cats: ['geografi', 'europa'],  // ≥1 main category id from bank/categories.js; the first is the default heading
    tags: ['alla'],                // audience: one of 'ung' | 'äldre' | 'alla'; user-made questions also get 'egen'
    level: 1..5,                   // clue difficulty (1 = 100, 5 = 500); finals/tiebreaks: omit
    q, a, accept?, fact?, q_en?, a_en?, accept_en?, fact_en?,
    src: 'https://…' }             // the checked source (was the // källa: comment)
  ```
- **`bank/categories.js`** maps a category id to its names: `{ id: { sv, en } }`.
- **Starting taxonomy** (extend as needed):
  - geografi, europa, varlden, stader, sverige
  - historia, svensk-historia
  - film-tv, svensk-film-tv, musik
  - mat-dryck, godis
  - natur-djur, vader-natur, vetenskap-kropp, uppfinningar
  - sport-spel, jul-traditioner, sprak-ord, konst-litteratur, kandisar, barndom
- **Curated boards reference ids.** Each board is `{ name, name_en, categories: [{ name, name_en, clues: [5 ids] }], final: id, tiebreak: [ids], practice? }`, and loading resolves the ids. After migration, the resolved boards must equal today's boards exactly.

### History and statistics (stored outside state.json, e.g. `history.json`, mode 0600)
- **Round counter.** A counter goes up by one each time any board, curated or random, is started. Every question used in a round is stamped with that round's number.
- **No repeats for 2 rounds.** A random board excludes questions used in the last 2 rounds; they can come back after that.
- **Statistics per question id:** `asked` and `correct` (a clue answered right by anyone counts as correct). The **effective level** is the base level adjusted from the statistics once `asked` ≥ 3: a question that is rarely answered moves up a level, and one that is almost always answered moves down. The thresholds are named constants.
- **Resets:** "Börja om helt" and "Glöm spelade omgångar" on the TV start page also clear the history (round stamps and counter). The statistics are KEPT, because they are calibration data.

### Random board ("Slumpad omgång", one click in the lobby)
1. Pick 6 categories that each have ≥1 available clue at every level 1–5. "Available" means not used in the last 2 rounds and not already on this board.
2. Take one random clue per level for each category. A question with several categories can fill any of them, but only once per board.
3. Pick a random final and 3 tiebreaks from their pools. Doubles are placed as on curated boards.
4. The game should prefer a mix of audience tags so the board stays balanced (ung, äldre, alla), but must never fail because of it.
5. The board's name is "Slumpad omgång" / "Random round". It is saved in state.json so a restart resumes it.

### Category picker (button in the lobby → a page on the TV/computer, localhost only like /tv)
- Shows all categories with how many questions are available.
- Search or scroll, then click to choose; drag and drop is optional.
- Pick up to 6 categories, with a "Slumpa resten" button that fills the remaining slots at random.
- Filter by tag, e.g. only questions marked `egen` (the user's own).
- Then "Skapa omgång" builds the board as above and returns to the lobby with it selected.

### Editor page (localhost only; can share a page with the picker)
- Add, edit or delete your own questions with these fields:
  - category (one or more);
  - level;
  - audience tag;
  - q and a;
  - accept;
  - fact;
  - the English fields (optional).
- Saved to `bank/egna.json` (written by the server, validated, never executable code). Each question gets the tag `egen`, so it can be found in the picker.
- Questions from bank/*.js are read-only in the editor; only your own questions can be edited.

### Filling the bank
- Writer agents add questions per category (aim for 10–15 or more per category per level band), and reviewer or fact-check agents follow.
- Same question rules as above (the "Question rules learned from real play" section), plus a `tags` audience value on every question and correct `cats`/`level`.

### Phase (a): as built (2026-12-28)
- **Files:** `bank/categories.js`, `bank/omgang1.js` … `bank/omgang5.js` (170 questions: 150 clues, 5 finals, 15 tiebreaks), `bank.js`, `history.js`, `tools/migrate-to-bank.js` (the one-off migration, kept for reference; it refuses to run again), `test/fixtures/boards-before.json`, `test/fixture-bank.js`. `questions-omgang3.js` … `questions-omgang5.js` are gone.
- **Ids:** migrated questions are `o<board>-<nn>` in board order (30 clues by category and row, then the final, then the tiebreaks). New questions can use any unique lowercase id (`a-z0-9-`), e.g. `geo-014`.
- **`src`:** a string when one URL was checked, a list of strings when the old comment had several ("URL och URL", 19 questions). Required for bank/*.js; questions tagged `egen` may omit it.
- **Finals** keep their `cat`/`cat_en` heading (e.g. "Almanackan"), since the board shows it. A final without `cat` gets its first category's name. Random rounds take a random final with its own heading.
- **`cats`:** the first id follows the curated heading where it fits. The mixed headings "Mat och resor" and "Historia och natur" got the part that fits each question (e.g. Pisa → `stader`, Bologna → `mat-dryck`). No category ids were added.
- **`tags`:** judged by hand for younger versus older players: 130 `alla`, 23 `äldre`, 17 `ung`.
- **History (`history.json`):** `{ v, round, used: { id: lastRound }, stats: { id: { asked, correct } } }`. `start` (any board, curated or random) bumps `round` and stamps every bank id on the board (clues, final, tiebreaks). A board clue is recorded when it reaches reveal: correct = judged right; nobody, timeout or a skip after the buttons opened = asked but not correct; a skip before opening is not counted. Practice and tiebreak questions are not counted. `wipe` and `unplay` clear `round`/`used` but keep `stats`.
- **Effective level** (`effLevel`): after `STAT_MIN_ASKED` = 3 plays, correct rate ≤ `HARD_RATE` 0.25 moves up a level, ≥ `EASY_RATE` 0.85 moves down (clamped 1–5). The generator uses it.
- **Generator** `makeBoard({ bank, cats, tagFilter, rand, history, size = 6 })` returns `{ board, missing }` or `{ error, error_en }`. `cats` are wanted categories placed first (phase (b) picker), `tagFilter` is a tag list (any match) or a predicate, `missing` lists wanted categories that couldn't be filled. It excludes questions used in the last `RECENT_ROUNDS` = 2 rounds, uses a multi-category question once per board, tries `ATTEMPTS` = 40 category orders and keeps the fullest (minimum 1 category), balances `ung`/`äldre` softly (picks the least represented, never fails because of it), and picks a final and 3 tiebreaks, preferring unused ones. Doubles are placed by `reset()` as on curated boards.
- **Not yet (at the end of phase (a)):** the picker and editor pages (phase (b), now done); filling the bank (phase (c)). With today's bank every category has at least one clue per level except `historia` (no level 2 as a main or extra category); many cells have only 1, so a second random round right after a first one is thin. See the gap table in the phase (a) report.

### Phase (b): as built (2026-12-28)
- **Files:** `egna.js` (new), `bank.js` (filters, availability, `catCounts`, `repairBoard`, `gaps`, `loadAll(dir, { egnaFile })`), `game.js` (action `build`, `bankChanged()`, repair of the saved board), `server.js` (routes below), `public/kategorier.html`, `public/kategorier.js`, `public/egna.html`, `public/egna.js`, `public/common.js` (strings, `getJson`), `public/tv.js` (lobby links), `public/style.css` (`.desk` pages), `.gitignore` (`bank/egna.json`), tests.
- **Pages** (localhost only, linked from the lobby and from each other): `/tv/kategorier` (picker), `/tv/egna` (editor). Plain scripts, no inline code, same CSP. Mouse and keyboard (Tab, Enter in the search picks the first match). The picker fits one 1080p screen, its list scrolls.
- **API** (all localhost only, JSON, same Host check; POSTs also need the right Origin and `Content-Type: application/json`):
  - `GET /api/kategorier` → `{ seq, phase, own, cats: [{ id, sv, en, n: { 'aud|own': [5 counts] } }] }`. Counts only, no question text. `aud` is `''`, `alla`, `ung` or `äldre`, `own` is 0 or 1. Recent questions (last 2 rounds) are not counted.
  - `GET /api/egna` → `{ cats, own, bank, max, curated }` (with answers; localhost only). `bank` is the read-only bank/*.js list, `curated` lists own ids used in questions.js.
  - `POST /api/egna` (create, or update with `id`) → `{ ok, question, same }`; `same` lists ids with the same answer (case-insensitive). Errors: 400 `{ error, error_en }`.
  - `POST /api/egna/delete` `{ id }` → `{ ok }`. An own id referenced by questions.js is refused.
  - Body limit 16 KB, rate limit 10/s per address (plus the global 60/s). GETs with `Sec-Fetch-Site` other than `same-origin` are refused.
- **Game action `build`** (TV or host, with `seq`, lobby only): `{ cats: [ids, ≤6, unique], aud?, own?, rest? }`. Calls `makeBoard` with `pickFilter({ aud, own })`, `size = rest ? 6 : cats.length`, name "Vald omgång" / "Custom round" (`PICKED_NAME`). It replaces `S.rnd` like `random` does, so state.json and the history work the same. If any chosen category can't be filled, no board is made and `S.notice` names the categories and the missing levels (sv+en); `/api/action` returns `{ ok, notice }` to the TV for `build` so the picker can show it. "Slumpa resten" in the page fills the slots client-side with categories that have every level under the filter; `rest: true` does the same on the server.
- **Filters:** `aud ''` = all, `alla` = only `alla`, `ung`/`äldre` = that audience plus `alla`. `own` = only `egen`. Finals and tiebreaks fall back to the whole pool when the filter has none (as in phase (a)).
- **`bank/egna.json`:** `{ v: 1, questions: [...] }` in bank format, every question tagged `egen`, ids `egen-<10 hex>`. Written atomically (tmp, chmod 0600, rename). Loaded at startup only if present (`EGNA_FILE` overrides the path); an invalid file stops the server with a Swedish message, like the bank. Never executed. Validation: `normalizeOwn` cleans text (NFC, no control characters), splits `accept` on commas and `src` on spaces, checks lengths and kinds, then runs `checkBank` on the whole bank so the server can always start with the file.
- **Live reload:** after each save the server swaps `BANK.questions` in memory (the game holds the same object) and calls `game.bankChanged()`, which re-resolves the saved board. New `bank/*.js` files are still read at startup only.
- **Board hash:** own questions are not in `boardHash`, so editing them doesn't reset a saved game. Instead `repairBoard` fixes a saved random/custom board whose ids are missing: the square gets another clue of the same effective level, preferably in the same category and not recently used; a category that can't be fixed is dropped; a missing final is replaced, missing tiebreaks dropped. If that drops a category of the board being played, the game goes back to the lobby (players kept, scores 0) because the board no longer matches. A missing id from bank/*.js is repaired the same way now (before phase (b) the board was dropped).
- **Duplicate answers:** warned live in the editor (bank + own, a/a_en against a, a_en and accept) and in the save response. Saving is still allowed.
- **Known:** the migration test now counts only `bank/omgang*.js` (phase (c) adds `bank/ny-*.js`). The e2e leak audit blanks public category headings and the final question text before looking for answers, since new bank answers ("Sverige", "Harry Potter") also appear in public headings or final questions.

### Phase (c): as built (2026-12-28)
- **New bank files:** each was written by one agent, then independently fact-checked by another before the commit.
  - `bank/ny-historia-natur.js` (`nh-`, 60): historia, svensk-historia, vader-natur, uppfinningar, vetenskap-kropp.
  - `bank/ny-kultur-mat.js` (`km-`, 77): mat-dryck, godis, jul-traditioner, sprak-ord, konst-litteratur, musik.
  - `bank/ny-varld-folk.js` (`vf-`, 97): varlden, europa, barndom, kandisar, sport-spel, natur-djur, film-tv.
  - `bank/ny-paafyllning.js` (`pf-`, 32): top-up of thin cells, mainly svensk-film-tv and the 500s.
- **Totals:** 436 questions in the bank (398 clues, 11 finals, 27 tiebreaks). Every category has ≥3 clues at every level, except godis L5 and uppfinningar L5.
- **What the fact-checkers fixed:** many unsupported fun facts were rewritten or softened ("sägs"), dead or redirecting sources were replaced, and 20–40 % of levels were lowered (see the lesson in "Question rules"). A political source (a party's motion in the Riksdag) was swapped for Wikipedia, so keep sources neutral.
- **Coverage snippet** (counts clues per category × level):
  `node -e "const fs=require('fs');const b=fs.readdirSync('bank').filter(f=>f.endsWith('.js')&&f!=='categories.js').flatMap(f=>require('./bank/'+f));for(const id of Object.keys(require('./bank/categories.js')))console.log(id,[1,2,3,4,5].map(l=>b.filter(q=>q.kind==='clue'&&q.level===l&&q.cats.includes(id)).length).join(' '))"`
- **Duplicate rule:** no `a` may repeat, case-insensitive, across bank/*.js and questions-expat.js. Accept lists may overlap (e.g. "USA", "Venus").

### Own categories: as built (2026-12-28)
- **Storage:** `bank/egna.json` is now `{ v: 2, categories: [{ id, sv, en? }], questions }`. A v1 file (`{ v: 1, questions }` or a bare list) loads with no categories and is written as v2 on the next save. Ids are `egen-kat-<10 hex>` (`OWN_CAT_ID` in bank.js). `loadOwn` returns `{ own, cats }`; `saveOwn(file, own, cats)`.
- **Validation (`normalizeCat`):** only `id`, `sv`, `en`; `sv` required, cleaned like other text (NFC, no control characters), 1–40 characters; `en` optional (empty is dropped). Neither name may equal, case-insensitively (`toLocaleLowerCase('sv')`), the sv or en name of a built-in category or of another own category. Cap 200. `loadOwn` runs the same checks on the file, and an id must not already exist.
- **In the game:** `catMap(baseCats, ownCats)` gives `bank.cats` with own entries as `{ sv, en: en || sv, own: true }`. `loadAll` returns `baseCats` (bank/categories.js, untouched) and `ownCats` too. Everything that reads `bank.cats` (picker counts, `build`, `makeBoard`, `repairBoard`) works with own categories unchanged, so "Slumpa resten" and "Slumpad omgång" can pick an own category when it can be filled at all five levels. `catCounts` adds `own: true`.
- **Bank rule:** `checkBank` allows an own category id only for questions whose `files[i]` is `bank/egna.json` (`OWN_FILE`); the `egen` tag alone is not enough. `normalizeOwn` and `loadOwn` pass `files`. `loadAll` checks bank/*.js against the built-in categories before the own file is read, and refuses a `bank/categories.js` id that looks like `egen-kat-…`.
- **Delete:** refused while any own question uses the category (bank questions can't). Chosen over "move the questions first" because it is simpler and can never leave a question without a category; the editor says so and disables the button with a hint (the server refuses anyway).
- **API** (same protections as `/api/egna`: localhost only, Host/Origin/content-type, 16 KB, 10/s): `POST /api/egna/kategori` `{ sv, en?, id? }` (create, or rename with `id`) → `{ ok, category }`; `POST /api/egna/kategori/delete` `{ id }` → `{ ok }`. Errors 400 `{ error, error_en }`. `GET /api/egna` also returns `ownCats` and `maxCats`.
- **Live reload:** `storeOwn` swaps `BANK.cats` and `BANK.questions` and calls `game.bankChanged()`, which now also renames own categories on the saved random/custom board (`renameCats`). A deleted category keeps its old heading on a saved board; its squares are repaired as before. `boardHash` uses `baseCats` (same value as before), so own categories never reset a saved game.
- **UI:** editor, top of the left column: list (name, how many questions use it, Byt namn, Ta bort in two clicks), two name fields and Lägg till / Spara namnet / Avbryt. Checkboxes for own categories get the "Egen" marker (`.ownmark`, new CSS rules; the picker's `.cat` rules are unchanged). The picker shows the marker in the list and the slots.

## Packaging (built 2026-12-28)

One double-click file per platform, made with Node's Single Executable Applications (SEA). The binaries are not in git: they go in `dist/` (gitignored) and are attached to a GitHub Release.

### Build
- `node tools/build.js [--targets mac-arm64,mac-x64,win-x64] [--no-zip]`, on a Mac with Node 22. No dependencies are added to the repo.
- Needs the network: nodejs.org (Node binaries) and registry.npmjs.org (`npx postject`). In Claude Code it ran inside the sandbox with those two hosts allowed. The release workflow runs the same script on a clean macOS runner (see "CI and releases"). npm's cache is pointed at `dist/cache/npm`, because the sandbox can't write `~/.npm`.
- Steps:
  1. validates the bank and boards (`loadAll` + `checkBoards`) and stops on errors;
  2. builds `bundle.js`: `tools/sea-runtime.js` with the source of every root `*.js` and `bank/*.js` inlined as strings (`bank/egna.json`, `state.json`, `history.json` are never included);
  3. writes the sea-config with `public/*`, `licenses/*` and `LICENSE` as SEA assets, `useSnapshot: false` and `useCodeCache: false` (so one blob works for every platform), and runs `node --experimental-sea-config`;
  4. downloads Node for each target in the **same version as the local `node`** (the blob format is tied to it), checks it against `SHASUMS256.txt` and caches it in `dist/cache/<version>/`;
  5. macOS: `codesign --remove-signature`, `npx postject@1.0.0-alpha.6 … --macho-segment-name NODE_SEA`, then ad-hoc `codesign --sign - --identifier fragekampen` and `codesign --verify`;
  6. Windows: strips node.exe's Authenticode signature in JS (zeroes the PE certificate table, which would be invalid after injection anyway), then postject. No signing;
  7. writes `dist/Fragekampen-mac-arm64`, `dist/Fragekampen-mac-x64`, `dist/Fragekampen-win-x64.exe`, a zip of each (folder `Fragekampen/` with the binary, `Instruktioner.txt` made from `docs/INSTALLATION.sv.md`, and `licenses/`), and `dist/SHA256SUMS.txt`. The sums list the zips (what goes on the release), or the bare binaries with `--no-zip`. The zips are written by a small zip writer in build.js and keep the exec bit.
- Sizes (Node 22.24.0): mac-arm64 108 MB (zip 35 MB), mac-x64 111 MB (zip 37 MB), win-x64 84 MB (zip 32 MB).
- **Since 2026-12-28 (the Mac app):** the Mac targets no longer write a bare binary or a zip (old ones in `dist/` are removed by the build). Per Mac target: `dist/mac-<arch>/Fragekampen.app` (Info.plist, `Contents/MacOS/Fragekampen` = the SEA binary, `Contents/Resources/Fragekampen.icns` and `licenses/`, `PkgInfo`), checked with `plutil -lint`, signed with `codesign --force --deep --sign -` (identifier = the bundle id) and `codesign --verify --deep --strict`; then `dist/Fragekampen-mac-<arch>.dmg` with `hdiutil create -volname Frågekampen -fs HFS+ -format UDZO` (three tries) from a folder with the app (copied with `ditto`), an `Applications` symlink, `Instruktioner.txt` and `licenses/`. Windows downloads `node-<v>-win-x64.zip` (instead of the bare node.exe) and reads node.exe and LICENSE from it with a small zip reader in build.js. Every download now has `licenses/node-LICENSE.txt` (Node's LICENSE from the same verified archive; it includes Node's third-party notices). SHA256SUMS.txt lists the two dmgs and the Windows zip (with `--no-zip`: the binaries, Mac ones as `mac-<arch>/Fragekampen.app/Contents/MacOS/Fragekampen`). On a non-Mac the default build skips the Mac targets with a message (asking for them explicitly stops the build).
- **Info.plist:** CFBundleName and CFBundleDisplayName "Frågekampen", CFBundleIdentifier `io.github.danielhallbro.fragekampen`, CFBundleExecutable `Fragekampen`, CFBundleShortVersionString/CFBundleVersion from `FRAGEKAMPEN_VERSION` (the release workflow passes the tag; `-rc.1` suffixes are dropped) or else the latest git tag, LSMinimumSystemVersion 11.0 (Node 22's minimum), LSApplicationCategoryType trivia-games, NSHighResolutionCapable, **LSUIElement true**: Node has no Cocoa event loop, so with a Dock icon macOS would show the app as "not responding" and its Quit menu wouldn't work. The app is only the TV page in the browser and is quit with the TV button.
- **Icon:** drawn pixel by pixel in build.js (a yellow buzzer on the game's dark green, rounded square), written as PNGs with zlib, turned into .icns with `iconutil`. If iconutil fails the app gets no icon (a warning, not an error).
- **Sandbox (Claude Code):** `hdiutil` ("Enheten är inte inställd") and `iconutil` ("Failed to generate ICNS") fail inside the sandbox; the build ran with the sandbox off. On this macOS `hdiutil create/attach/detach` print a deprecation warning pointing at `diskutil image`; they still work, and the runners' macOS 15 is fine. Revisit if a future macOS removes them.
- Sizes (2026-12-28, Node 22.24.0): `Fragekampen-mac-arm64.dmg` 36.1 MB, `Fragekampen-mac-x64.dmg` 38.0 MB, `Fragekampen-win-x64.zip` 32.0 MB.

### The Mac app (Fragekampen.app, 2026-12-28)
- **App mode** = `appMode()`: the SEA binary runs from `*.app/Contents/MacOS/`, or `FRAGEKAMPEN_APP=1` (`0` turns it off; e2e runs the full game against the app binary with `0`, like the terminal app). Works with `node server.js` too, which is how CI on Linux tests it.
- **Launcher and server are two processes.** macOS starts the launcher (`launch()` in macapp.js): it creates the data folder (0700), opens the log `~/Frågekampen/fragekampen.log` (0600, `LOG_FILE` overrides, rotated to `.1` over 1 MB), offers to move itself to Applications if needed (see below), probes the port (`GET /tv` with the localhost Host; our TV page = Frågekampen, any version or install route) and, if the game already runs, only opens the TV view; otherwise it spawns itself detached with `FRAGEKAMPEN_APP_CHILD=1` and the log as stdout/stderr, and exits 0. Why: Launch Services only sends a "reopen" Apple Event to an app it thinks is running, and Node can't receive it; with the launcher gone, a second double-click starts a new launcher, which finds the game and brings the TV back.
- **The server (child)** writes its start text to the log ("Frågekampen är igång (Mac-appen)", the TV URL, `Mobiler:`, the data folder, "Stäng av: knappen Stäng av spelet på TV:n"). Fatal errors go to the log and a dialog (`fatal()` → `showDialog`, stop icon, plus the log path): no wifi, port used by another program (on `EADDRINUSE` on 127.0.0.1 it first re-probes for a few seconds; if it's Frågekampen it opens the TV and exits quietly), a broken data file (the Swedish file error plus an English line). `NO_DIALOG=1` skips dialogs (tests).
- **Auto-shutdown (app mode only):** `idleAction` every second: no TV page (TV SSE stream) for `IDLE_TV_MS` = 15 min (counted from start until the first TV connects; picker/editor/saved-rounds API calls from the computer also count as a TV page, since those pages have no stream) → `shutdown('no-tv')`; no game activity (`/api/join`, `/api/action`, picker/editor/saved-rounds APIs; not `/api/time` or `/events`) for `IDLE_ACTIVITY_MS` = 3 h → `shutdown('no-activity')`, and the TV shows "Spelet stängdes av eftersom ingen har spelat på ett tag. Starta Frågekampen igen för att fortsätta." Overrides for tests: `FRAGEKAMPEN_IDLE_TV_MS`, `FRAGEKAMPEN_IDLE_ACTIVITY_MS` (positive integers). The log line says why.
- **caffeinate (app mode):** `/usr/bin/caffeinate -dimsu -w <pid>` only while a TV page is connected: started on the first TV connection, stopped 5 s (`AWAKE_GRACE_MS`) after the last one closes, so a reload doesn't flap and a forgotten app never blocks sleep. The terminal binary keeps it for the whole run, as before.

### Moving itself to Applications (macOS, 2026-12-29)
The user no longer has to drag anything (decided with the user: "option 2"; the dmg is unchanged, still plain with the Applications symlink). When the launcher runs from a disk image (`/Volumes/…`), translocated (`/AppTranslocation/`) or from ~/Downloads, ~/Desktop or ~/Documents (`protectedLocation`), it shows one dialog (sv then en) with the buttons, left to right, "Avsluta / Quit", "Fortsätt ändå / Continue anyway" and "Flytta till Appar / Move to Applications" (default, rightmost as on a Mac). Already in Applications, or not inside a `.app` (node server.js): no dialog.
- **Plan (pure, `movePlan` in platform.js):** source = the bundle from the real `execPath` (a translocated bundle is copied as is; its original place is unknown, Apple has no supported API for it). Target = `/Applications/<bundle name>` if writable, else `~/Applications` (created 0755); `FRAGEKAMPEN_APPS_DIR` (absolute) overrides for tests. Same name already there: CFBundleIdentifier (XML Info.plist, `plistBundleId`) = `io.github.danielhallbro.fragekampen` → replace; anything else (other id, binary plist, symlink, file) → refuse, untouched, a dialog, start from here. Trash the original only for Downloads/Desktop/Documents. Eject only the `/Volumes/<name>` we ran from, and only if `hdiutil info -plist` lists it as a mounted image (`imageMounted`), so an external disk is never ejected.
- **Steps (`moveApp` in macapp.js, each logged):** work folder `.fragekampen-flytt-<pid>-<ms>/` in the target folder (same disk, so the swap is a rename) → `/usr/bin/ditto` → `/usr/bin/xattr -dr com.apple.quarantine` on the copy only, then `xattr -r` must not list it (the user already approved this exact app in Gatekeeper to get here; with the flag the copy would be translocated again) → `codesign --verify --deep --strict` on the copy → swap (old ours moved into the work folder, new renamed in, old put back if that fails; the id is re-checked just before) → remove the work folder → `/usr/bin/open -n <copy>` → original to `~/.Trash` (`FRAGEKAMPEN_TRASH_DIR` for tests; unique name `Fragekampen 2.app` …; only if its id is still ours) → eject via a detached `/bin/sh` helper that retries `hdiutil detach -quiet` for 10 s after the launcher exits → the launcher exits 0 without a server. Any failure: the copy is removed, a dialog "Det gick inte att flytta appen: … Frågekampen startar härifrån i stället." (+ en), and it starts normally from where it is. The only things ever deleted are our own copy and the replaced older Frågekampen.
- **Test hooks (env):** `FRAGEKAMPEN_TEST_DIALOG_ANSWER=move|continue|quit` (no osascript at all, also for later dialogs), `FRAGEKAMPEN_TEST_OPEN_LOG=<file>` (open and the eject are only written to the file), `FRAGEKAMPEN_APPS_DIR`, `FRAGEKAMPEN_TRASH_DIR`.
- **Limits:** the usual real case (a browser-downloaded dmg) runs translocated, so the dmg can't be identified and is not ejected (the user ejects it, or it stays mounted until logout). A newer Frågekampen in Applications is replaced by whatever version is being moved. A crash mid-swap can leave a hidden `.fragekampen-flytt-*` folder in Applications. Not yet tried by a real double-click, real Gatekeeper or a real eject.
- The bare binary run from a terminal still prints the old sv+en tip (`protectedLocationTip`).

### How the bundle works
- Inside a SEA, `require` only loads built-in modules. `tools/sea-runtime.js` gives each embedded file its own `require` that resolves `./x` against a virtual folder (`/fragekampen-inbyggd`, not on disk) and runs the source with `vm.compileFunction` (the usual CommonJS wrapper). So server.js, bank.js and the rest run unchanged, with `__dirname` set to the virtual folder.
- `require('fragekampen:embedded')` gives server.js `readdir` (lists the embedded `bank/`, passed to `loadAll` as the `readdir` option) and `asset(name)` (`sea.getAsset` as a Buffer, used for `public/`).
- A path outside the virtual folder is read from disk. That is how the user's `questions.js` override loads. A relative `require` in it that has no file on disk falls back to the embedded file, so `require('./questions-expat.js')` keeps working in a copy of questions.js.

### In the packaged app (`require('node:sea').isSea()`)
- **Data folder:** `~/Frågekampen/` (macOS and Windows, `os.homedir()`), created with mode 0700, plus `bank/` for `egna.json`. `state.json`, `history.json` and `bank/egna.json` live there. `STATE_FILE`, `HISTORY_FILE`, `EGNA_FILE`, `PORT`, `HOST_IP`, `COUNTDOWN` and `NO_OPEN` still override.
- **Override:** if `~/Frågekampen/questions.js` exists it replaces the built-in boards, with a Swedish (and English) line at startup and the same validation; errors name the file. It is executed as code with full rights, so only use your own file. Changing it resets a saved game to the lobby (the board hash changes), like editing questions.js does.
- Opens the browser (`open` on macOS, `cmd /c start "" <url>` on Windows) and on macOS runs `/usr/bin/caffeinate -dimsu -w <pid>` so the screen stays awake; it exits with the server. (The Mac app runs it only while a TV page is open, see "The Mac app".)
- In terminal mode (Windows, or the binary run from a terminal) prints a Swedish and English message: the TV URL, keep this window open, close it or press Quit the game on the TV to quit, where the game is saved. The Mac app writes to its log instead. Fatal errors (no wifi, port busy, a bad questions.js) wait for Enter before exiting, so a double-clicked window doesn't vanish before the message can be read.
- `node server.js` is unchanged in dev mode, except that the LAN detection now also knows Windows interface names (prefers `en*`, then `Wi-Fi`/`WLAN`, then `Ethernet`; skips WSL/Hyper-V, VirtualBox, VMware, Bluetooth and VPN adapters).

### What happens on double-click
- **macOS (the app, since 2026-12-28):** no window; the TV view opens in the browser. Gatekeeper's first-run flow is the same as below, on the app in Applications. Firewall: the prompt names Frågekampen; until allowed, phones can't reach the LAN address. Double-clicking again while it runs reopens the TV view. Quit with the TV button (or it shuts itself down, see "The Mac app").
- **macOS (the old zip, v1.0.1 and earlier):** Finder opens Terminal, which runs the binary; the text window stays open while the game runs. Closing it asks to terminate the process. First start of a downloaded (quarantined) file: Gatekeeper blocks it. Right-click → Open works on older macOS; on macOS 15 and later the user clicks Done and then System Settings → Privacy & Security → Open Anyway. With the application firewall on, macOS asks to allow incoming connections; until it is allowed, phones can't reach the LAN address (the TV on localhost still works).
- **Windows:** a console window opens and the browser opens the TV view. SmartScreen shows "Windows protected your PC" first (More info → Run anyway), then Windows Defender Firewall asks to allow access (private networks). Closing the console window quits.

### Tests
- Unit tests for `platform.js` in `test/platform.test.js` (incl. `movePlan`: dmg, translocated, Downloads, ~/Applications fallback, replace ours, refuse others, same place, non-ASCII/NFD) and `moveApp` in `test/macapp.test.js`.
- **e2e, move to Applications (macOS only; skipped with a message elsewhere):** `moveToApplications()` builds a test bundle (the built app if `E2E_BIN` points into a `.app`, else this Node copied into a `.app`, with Homebrew's `libnode*.dylib` in `Contents/lib`, ad-hoc signed) under a fake `~/Downloads/Spel för jul ö/`, and checks: the copy is valid, signed, without quarantine; the original is in the test Trash; `open -n` recorded; no server; replace an older copy; quit and continue. **Never quarantine or break the signature of a bundle the tests run:** Gatekeeper then shows real dialogs on the user's screen (happened once on 2026-12-29; quarantine removal and the bad-signature path are only unit-tested). With the macOS firewall on, the parts that start a server from the test bundle are skipped and the test holds the port on both addresses, so a fresh binary never triggers the firewall prompt.
- `E2E_BIN=dist/mac-arm64/Fragekampen.app/Contents/MacOS/Fragekampen node test/tools/e2e.js` runs the whole e2e against the binary in the app (HOME is set to the scratch folder, `FRAGEKAMPEN_APP=0` for the full game, then the app-mode part with `FRAGEKAMPEN_APP=1`). `E2E_PHONE_ADDR=127.0.0.1` makes the phones connect over loopback with the LAN Host header, for when the firewall hasn't allowed a fresh build yet. The binary must be built from the same source as the checkout. Sandbox off (it binds ports).

### Known limits
- Not notarized or signed with a developer certificate, so the warnings above remain. That is deliberate (no paid certificates); instead releases are verifiable (checksums and CI build provenance), and Homebrew and source give a warning-free route. Every rebuild is a new binary, so the macOS firewall asks again.
- Not verifiable here (sandbox, no GUI): a real double-click, the Gatekeeper flow on the app, the osascript dialogs, the firewall prompt, the icon and name in Finder (Finder shows the file name `Fragekampen` unless macOS picks up the display name), and that a second double-click reopens the TV through Launch Services.
- The Intel Mac and Windows builds were only checked structurally on the build Mac (codesign verify, PE headers, the SEA fuse); they have not been run.
- About 85–110 MB per binary, since each holds a whole Node.
- `SHASUMS256.txt` is fetched over HTTPS but its GPG signature is not checked.
- Windows: clicking inside the console window starts QuickEdit "select" mode, which pauses console output until Escape (not checked whether it can also stall the server). Fatal-error "press Enter" waiting is also untested there.
- New `bank/*.js` files need a rebuild; the bank is fixed inside the binary. Own questions (the editor) and the override work without a rebuild.
