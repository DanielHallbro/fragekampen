# Mellandagskampen: handoff

Read this first when picking the project up in a new chat. README.md is the player/host guide (Swedish). This file is for whoever develops the game next.

Last updated: 2026-12-27.

## What it is
A Swedish family quiz game. The TV (the computer's browser, `http://localhost:3000/tv`) shows a category board. A host phone reads the questions and judges, and 2–8 player phones are buzzers. Everyone joins via QR codes. Zero npm dependencies, Node 22.

Start it: `NO_OPEN=1 caffeinate -d node server.js` (see README for env vars). Game state persists in `state.json`.

## Who plays (this drives every question decision)
- 5 players, usually as 2 teams: 3 are about 35 years old and 2 are 65+. They are allmänbildade (they watch På spåret), not quiz nerds, and not technical.
- Lean slightly toward the 35-year-olds, but stay fair for the 65+ players.
- Some expats sometimes play: that is the "Extra" board, and why the UI is bilingual.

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
- **The 100s must be easy for everyone.** Avoid weird trivia (a tree's age was "weird").
- **Finals** are answered with a word or name that is easy to type and can be reasoned out in 60 s. Each final must be a different kind from the others.
- **Every question:**
  - Swedish plus English fields;
  - at most about 20 words;
  - one clear answer, with variants in `accept`;
  - a true, fun `fact`;
  - a `// källa:` URL that was actually checked;
  - no answer repeated anywhere across the boards.

## Boards (status)
| Board | File | Status |
|---|---|---|
| Omgång 1 | questions.js | played (worked well) |
| Omgång 2 | questions.js | played (too hard, see above) |
| Omgång 3 | questions-omgang3.js | reviewed, not played. Estimate about 23–25/30 |
| Omgång 4 | questions-omgang4.js | reviewed, not played. Estimate about 25–27/30 |
| Omgång 5 | questions-omgang5.js | reviewed, not played. Estimate about 25–27/30 (city category easy) |
| Extra: Nya i Sverige | questions-expat.js | for expats and Swedes playing together, not played |

`questions.js` exports the array and `require`s the other files. Each board has:
- `name`/`name_en`;
- 6 `categories` × 5 clues (100→500);
- a `final`;
- an optional `practice` question;
- an optional `tiebreak` array.

Clue fields:
- `q`, `a`: required;
- `accept`: optional, a string or a list;
- `fact`: optional;
- `q_en`, `a_en`, `accept_en`, `fact_en`: optional.

`checkBoards()` in game.js validates all of it at startup.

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
  - **Answer timer** (15 s) is display only; the host judges.
- **`server.js`:** HTTP and SSE, QR tokens, sessions (HttpOnly cookie, hashed), Host/Origin checks, strict CSP, rate limits. It listens only on localhost and the LAN IP, and `/tv` is localhost only.
- **`public/`:**
  - `tv.js` (TV), `player.js` (host and player phones);
  - `common.js`: the `T` string table (sv/en), clock sync, helpers;
  - `music.js`: synthesized Web Audio tracks `hiss`, `fraga`, `vanta`, `final`. The final has a tempo rise at 30 s left, 1 tick/s for the last 15 s and bells for 5…1.
  - `style.css`.
- **Language** is per device (localStorage `sprak`). The TV in English shows English big and Swedish small. The host phone always shows both.

## Tests
- `node --test test/*.test.js`: unit tests for game.js (51 at last count). Must pass.
- `node test/tools/dom-smoke.js`: renders every phase of tv.js and player.js against a fake DOM, in sv and en, and flags Swedish text left in English mode.
- `node test/tools/music-sim-final.js`: simulates the final track's timing.
- `node test/tools/e2e.js`: a full game against a real server on port 3999, using a temp copy of the project. It checks:
  - every SSE payload for leaks;
  - buzz fairness, the tiebreak, doubles and restarts.

  **It needs the sandbox off**, because the sandbox blocks binding ports.
- Not testable here: the real phones and the TV layout (there's no headless browser on the machine). The user tests in Brave and on phones.

## Working notes (Claude Code in this repo)
- **Git:** `git commit` needs the sandbox disabled, because writes in `.git/` are blocked. Commit messages are one line with no body (user preference). Local repo only, never pushed.
- **How the work was run:** the main chat orchestrates and audits, and subagents do the subtasks. For questions the steps are: a writer agent, then an independent reviewer or fact-checker agent, then the orchestrator spot-checks and commits. Code agents get disjoint files; questions go in separate files while code is being edited.
- **Friction** goes in `/Users/daniel1337/kod/CLAUDE_SESSION_LOG.md` (in Swedish).

## Backlog / next steps
1. **Question bank, random boards, category picker and editor.** Spec decided, see below. Build in phases: (a) bank format + migration + generator + history; (b) picker + editor pages; (c) fill the bank.
2. **Custom boards.** Let people make their own board, possibly as a separate file the packaged app can read.
3. **Packaging**, decided but done LAST:
   - a Node 22 single executable, one double-click file each for Mac and Windows, built from the Mac;
   - all boards included;
   - a `questions.js` next to the file overrides the built-in boards;
   - a short Swedish instruction sheet covering the unsigned-app warning, the firewall prompt and same wifi.
4. **Maybe later:** a catch-up rule in the final when one team leads hugely. In Omgång 2 the leader couldn't lose before the final even started.
5. **Real-device checks** still pending:
   - sync and lighting on iPhone after sleep;
   - whether the reaction-time list is readable from the sofa;
   - the final's ticking;
   - the negative bars on the end screen.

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
