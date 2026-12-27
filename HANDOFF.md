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
1. **Question bank with tags and random boards.** Under discussion, see below.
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

## Question bank with tags: design notes (draft, not decided)
Idea: every question gets tags, so boards can be generated at random from a bank for replayability.

Open questions to settle with the user before building:
- Do the curated boards (Omgång 1–5, Extra) stay alongside a new "Slumpad omgång", or does everything move into the bank?
- How is a random board built? Automatically, by picking 6 categories that each have enough questions at each level, or by the host choosing categories in a builder page on the TV or computer?
- Repeats across sessions: should the game remember played questions (a history file) and avoid them?
- Tags: one main category per question (it becomes the board heading) plus extra tags such as era, audience (young/old/all) or `expat`?
- Difficulty: store a level of 1–5 instead of a fixed point value, starting from today's position (100 = level 1), and maybe adjust it from play statistics (how often it is answered right)?
- Finals and tiebreaks: separate pools in the bank?
- Adding your own questions: edit a file, or an editor page in the browser? This overlaps with backlog item 2.
