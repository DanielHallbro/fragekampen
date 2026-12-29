# Frågekampen

A family quiz for the living room. The TV shows a category board, one phone is the host (it reads the questions out and judges the answers), and 2 to 8 other phones are the buzzers. Everyone joins by scanning a QR code on the TV.

The UI is in Swedish and English, with a language toggle on every device, so one player can use English while the rest use Swedish. Most questions are Swedish and were written for a Swedish family, but they all have English versions.

## Features

- Five curated rounds plus a question bank of about 436 fact-checked questions, each with a checked source.
- Random rounds built from the bank, a category picker, and your own questions and categories in an editor.
- Fair buzzers: every phone syncs its clock to the server, so the fastest reaction wins even over slow wifi. The TV shows everyone's reaction time.
- Double-points squares, an answer timer, and a betting final with a tiebreaker.
- A catch-up rule in the final: if you can't reach the leader even with a full bet, a right answer pays double.
- Save a random or picked round and play it again later, and export it to a file to share.
- An optional rules walkthrough with a practice question that doesn't count.
- Music and sound effects synthesized in the browser (Web Audio), with no audio files.
- Nothing to install beyond Node, and no internet needed during play.

## Screenshots

![The TV lobby: QR codes for the host and the players, the chosen round and the ways to make your own](docs/screenshots/lobby.png)

*The TV lobby (in English mode): the host scans the yellow code and the players scan the other one. Pick one of the ready-made rounds with "Change round", or make your own.*

![The board mid-game: answered squares take the colour of the team that won them](docs/screenshots/board.png)

*The board mid-game. A square takes the colour of whoever won it, and the highlighted score shows whose turn it is to pick.*

<table>
<tr>
<td width="50%"><img src="docs/screenshots/question.png" alt="A question on the TV with the answer timer and each team's reaction time, one marked as too early"></td>
<td width="50%"><img src="docs/screenshots/answer.png" alt="A double-points question with the answer, a short fact and the reaction times"></td>
</tr>
<tr>
<td>Someone buzzed: the answer timer runs, and the TV shows everyone's reaction time. Press before the buzzers light up and you're locked out for the first second.</td>
<td>A double-points square after the answer is revealed, with a short fact about it.</td>
</tr>
<tr>
<td><img src="docs/screenshots/final.png" alt="The final: only the category is shown while the teams bet in secret"></td>
<td><img src="docs/screenshots/winner.png" alt="The end screen with a bar per team, decided by a tiebreaker"></td>
</tr>
<tr>
<td>The final: you only see the category, then bet in secret on your phone.</td>
<td>The end screen (in English). This game was tied and settled by a tiebreaker.</td>
</tr>
</table>

<table>
<tr>
<td width="33%"><img src="docs/screenshots/phone-host.png" alt="The host phone showing the question, the answer and a fact"></td>
<td width="33%"><img src="docs/screenshots/phone-buzzer.png" alt="A player phone with a big buzzer button"></td>
<td width="33%"><img src="docs/screenshots/phone-early.png" alt="A player phone after pressing too early"></td>
</tr>
<tr>
<td>The host phone: the question, the answer and a fact to read out.</td>
<td>A player's phone is one big buzzer.</td>
<td>Pressed too early, so the other team got there first.</td>
</tr>
</table>

![The category picker: choose six categories, with the number of unused questions per level](docs/screenshots/picker.png)

*Build your own round: pick six categories and see how many unused questions each has per level.*

![The question editor: your own categories, a form for a new question, and the built-in bank to browse](docs/screenshots/editor.png)

*My questions: add your own categories and questions, and browse the built-in bank. Your questions show up in the picker and in random rounds.*

## Download and play

Three ways to get the game: **download the app** if you just want to play, **Homebrew** if you're on a Mac and already use it (no security warning), or **run from source** if you have Node and like to see the code. Open the one you want.

<details>
<summary><b>Download the app (Mac / Windows)</b></summary>

No Node needed. Download the file for your computer from the [GitHub Releases](../../releases) page.

| Computer | File |
|---|---|
| Mac with Apple silicon (M1 or later) | `Fragekampen-mac-arm64.dmg` |
| Intel Mac (macOS 11 or later) | `Fragekampen-mac-x64.dmg` |
| Windows 10/11 (64-bit) | `Fragekampen-win-x64.zip` |

**Mac**

1. Open the `.dmg` for your Mac and double-click **Frågekampen** in the window that opens.
2. The app isn't signed by Apple, so the first start shows a warning ([why, and how to check the file](#is-this-safe)). Right-click **Frågekampen** and choose Open. On newer macOS there is no Open button: click Done, go to System Settings → Privacy & Security, click Open Anyway, then open Frågekampen again and choose Open Anyway.
3. The first time, Frågekampen offers to move itself to Applications: choose **Flytta till Appar / Move to Applications**. It copies itself there and starts from there. If you had put the app in Downloads, Desktop or Documents, that copy goes in the Trash. After that, open it from Applications or Launchpad. (Dragging it to Applications yourself also works.)
4. The TV view opens in your browser. There is no other window and no Dock icon. To quit, press **Quit the game** at the bottom of the TV's start page. Opening the app again while the game runs just brings the TV view back.
5. If you forget to quit, it shuts itself down 15 minutes after the TV tab was closed, or after 3 hours with nobody playing. The game is saved first, so you can carry on next time.

**Windows**

1. Unzip it (right-click → Extract All) and double-click **Fragekampen.exe**. The first start shows "Windows protected your PC": click "More info", then "Run anyway".
2. A text window opens and the TV view opens in the browser. Keep the window open while you play; close it, or press **Quit the game** on the TV, to quit.

**Both:** allow incoming connections when the firewall asks, or the phones can't connect. The computer and all phones must be on the same wifi.

The game, the history and your own questions are saved in a `Frågekampen` folder in your home folder (on a Mac also a log, `fragekampen.log`). A `questions.js` placed in that folder replaces the built-in rounds (it is run as code, so only use a file you wrote or trust). A printable Swedish instruction sheet is in [docs/INSTALLATION.sv.md](docs/INSTALLATION.sv.md), and it is also in each download.

</details>

<details>
<summary><b>Install with Homebrew (Mac, no warning)</b></summary>

    brew tap danielhallbro/tap
    brew trust --formula danielhallbro/tap/fragekampen
    brew install fragekampen
    fragekampen

Recent Homebrew versions only load formulas from third-party taps you have trusted. `brew trust --formula` trusts just this one formula, not everything in the tap. Homebrew installs the game from its source code on GitHub. It needs Node 22 or later and uses the one you already have (for example node@24); if you have none, `fragekampen` tells you to run `brew install node`. Your Node is never replaced. Nothing is downloaded through the browser, so macOS shows no warning. `fragekampen` starts the game, opens the TV view in the browser and keeps the screen awake. Quit with Ctrl+C. Update with `brew upgrade fragekampen`.

The game, the history and your own questions are saved in `~/Frågekampen/`, the same folder as the downloaded app uses (set `FRAGEKAMPEN_HOME` to use another one). `fragekampen --check` checks the question bank and your own questions without starting anything.

</details>

<details>
<summary><b>Run from source (any OS with Node 22)</b></summary>

You need Node 22 or later. There are no npm dependencies.

    git clone https://github.com/DanielHallbro/fragekampen.git
    cd fragekampen
    node server.js

By default the game is saved next to the code (`state.json`, `history.json`, `bank/egna.json`, all gitignored). To keep it in your home folder instead, like the app does, start it with `FRAGEKAMPEN_HOME=~/Frågekampen node server.js` or `node server.js --data-dir ~/Frågekampen`. A `questions.js` in that folder then replaces the built-in rounds.

On macOS, `caffeinate -d node server.js` keeps the screen awake during the game. The TV view opens in your browser on macOS; elsewhere open `http://localhost:3000/tv` yourself. Allow incoming connections if the firewall asks.

To build the downloadable apps yourself: `node tools/build.js` on a Mac (see HANDOFF.md, "Packaging").

</details>

Then put the browser in full screen on the TV (connect the computer by HDMI or screen sharing), and scan the QR codes with the phones: the yellow host code once, the player code on every player's phone.

## Settings

| Variable | What it does |
|---|---|
| `PORT=3001` | Use another port (default 3000). |
| `HOST_IP=192.168.x.x` | Use this LAN address, if the server picks the wrong network. |
| `COUNTDOWN=5` | Seconds of countdown before the buzzers open, 1 to 10 (default 3). |
| `FRAGEKAMPEN_HOME=~/Frågekampen` | Save everything in this folder, laid out like the app's data folder (same as `--data-dir`). |
| `STATE_FILE=/path/state.json` | Where the running game is saved. |
| `HISTORY_FILE=/path/history.json` | Where question history and statistics are saved. |
| `EGNA_FILE=/path/egna.json` | Where your own questions and categories are saved. |
| `SAVED_FILE=/path/saved-boards.json` | Where saved rounds are kept. |
| `NO_OPEN=1` | Don't open the TV view in the browser at start (macOS, and Windows in the packaged app). |

Flags: `--data-dir <folder>` (like `FRAGEKAMPEN_HOME`), `--check` (load and check the bank, your own questions and the rounds, print a summary and exit without writing anything), `--help`.

## Troubleshooting

- **The phones can't reach the game:** check that everyone is on the same wifi, and not a guest network, which often blocks traffic between devices. A phone's hotspot works too.
- **The wrong network is used:** `HOST_IP=192.168.x.x node server.js`
- **The port is busy:** `PORT=3001 node server.js`
- **The server stopped:** start it again. The game is saved in `state.json`, random rounds too. To start over completely, use the button at the bottom of the host phone, or delete the file.
- **Which questions were played, and how often they were answered right,** is kept in `history.json`. "Start over completely" and "Forget played rounds" forget which questions were played, but keep the statistics. You can delete the file.
- **The host phone died:** if someone is answering, you can press Right or Wrong on the computer. Then press Show the answer and Next, then Change host phone and scan the new code. During the final, Change host phone is available right away.
- **The server restarted during the final:** bets and answers are kept, and the answer time starts over at 60 seconds.
- **The phones go to sleep:** they try to keep the screen on while the page is open, but low power mode can stop that. Raise the auto-lock time in the phone's settings.
- **No sound:** music and sounds play from the computer. Click once on the TV page to turn sound on. The button in the bottom right turns the music off.

## How to play

1. **Lobby.** The host scans the host code (it works once), and the players scan the player code and type their names.
2. **Choose a round** on the TV or the host phone. The first unplayed round is preselected. (Button names here are from the English UI; switch with the language button.) "Random round" builds a new board from the bank, avoiding questions from the last two rounds. "Choose categories" and "My questions" open pages on the computer.
3. **Optional walkthrough.** "Start with the rules" shows the rules on four slides that the host can read aloud, then a practice question. "Start without the rules" goes straight to the board.
4. **The board.** The host picks a square and reads the question from their phone, then opens the buzzers. After a short countdown the buzzers light up at the same moment on every phone. The fastest reaction answers and has 15 seconds. Right adds the points, wrong subtracts them and the others get a chance. Pressing before the buzzer lights locks you out until it has been lit for a second. Two hidden squares are worth double.
5. **The final.** When the squares run out (or the host ends the round), the TV shows the final category. Everyone bets on their phone, from 0 up to their score (or up to 500 if they have less). The question appears, everyone types an answer within 60 seconds, and the host judges them. The TV reveals the answers from the lowest score to the highest.
6. **Winner.** If players share first place, a tiebreaker follows: only they can buzz, and the first right answer wins. "New game" goes back to the lobby for the next round.

## Your own questions

- **The editor** at `/tv/egna` (on the computer only) lets you add, edit and delete your own questions: categories, level (or final and tiebreak), audience, question, answer, other accepted answers, a fun fact and optional English. It warns when an answer already exists in the bank. At the top you can create, rename and delete your own categories. Everything is saved to `bank/egna.json`, and the questions show up right away in the category picker (`/tv/kategorier`) and in random rounds.
- **The question bank** lives in `bank/*.js`. Each file exports an array of questions like this:

  ```js
  { id: 'geo-014', kind: 'clue', cats: ['geografi'], tags: ['alla'], level: 2,
    q: 'Vilken flod rinner genom Kairo?', a: 'Nilen',
    q_en: 'Which river flows through Cairo?', a_en: 'The Nile', accept_en: 'Nile',
    fact: '…', src: 'https://…' }
  ```

  `kind` is `clue`, `final` or `tiebreak`, `cats` refers to `bank/categories.js`, and `level` is 1 to 5 (100 to 500 points).
- **Curated boards** are defined in `questions.js`. Each square is either a bank id such as `'o1-04'` or a whole inline question, mixed freely. The bank and `questions.js` contain all the answers, so don't show them to the players. Everything is validated at startup, and errors are printed.
- See [HANDOFF.md](HANDOFF.md) for the full format, the rules for writing good questions, and the architecture.

## Is this safe?

**Why the warning?** The downloadable apps are not signed with a paid Apple Developer or Microsoft code-signing certificate, so macOS (Gatekeeper) and Windows (SmartScreen) don't know who made them and say so. The warning is about unknown origin; it does not mean any malware was found. If you'd rather not click past it, use Homebrew or run from source (above): neither shows a warning.

**What the program does:**

- It runs a small web server on your computer that only listens on `localhost` and on the computer's private wifi/LAN address, so only devices on your own network can reach it.
- It makes no internet connections of its own, and the web pages it serves are locked by a Content Security Policy to talk only to that server. Nothing is downloaded or sent anywhere during play.
- It installs nothing beyond the app itself, and changes no system settings. On a Mac, if you start it from the disk image or a Downloads, Desktop or Documents folder, it offers to copy itself to Applications. If you say yes, it copies the app there with Apple's `ditto`, checks the copy's signature with `codesign`, removes macOS's "downloaded from the internet" flag from that copy only (you have already approved this exact app in Gatekeeper; without this step macOS would keep running the copy from a hidden temporary location), starts the copy and, if the original was in one of those folders, moves the original to the Trash. It never touches an app that isn't Frågekampen. The app writes only to the `Frågekampen` folder in your home folder (`~/Frågekampen/`): the saved game, the history, your own questions and, on a Mac, a small log. The browser remembers your language and music choice. Delete the folder and the app, and it's gone.
- No telemetry, analytics, accounts or ads.
- On a Mac it opens the TV view in your browser and runs Apple's `caffeinate` so the screen doesn't sleep during the game (in the app, only while a TV page is open). Messages that need your attention are shown with Apple's `osascript` dialogs.

**Check a download.** Every release has a `SHA256SUMS.txt`. Put it in the same folder as the `.dmg` or zip and run:

    # macOS / Linux
    shasum -a 256 -c --ignore-missing SHA256SUMS.txt

    # Windows (PowerShell): compare the output with the line for your zip in SHA256SUMS.txt
    Get-FileHash .\Fragekampen-win-x64.zip -Algorithm SHA256

A checksum only shows that the file matches the release. To check *where* it came from, use the [GitHub CLI](https://cli.github.com/):

    gh attestation verify Fragekampen-mac-arm64.dmg --repo DanielHallbro/fragekampen

This proves that the file was built by this repository's GitHub Actions workflow, from the public source at a specific commit (the output names the commit and the workflow), and not on someone's own computer. It works for releases built by CI, from the first one after v1.0.0; v1.0.0 itself was built locally and has checksums but no attestation.

## Security and privacy

- The server listens only on localhost and the computer's private LAN address. It makes no outside requests.
- The TV view and its controls, the category picker and the editor can only be reached from the computer itself.
- Player and host codes are random 128-bit tokens, and the host code works once. Sessions live in an HttpOnly cookie and are stored only as hashes.
- Answers are sent only to the host, and to the TV when it is time to show them. Bets and final answers are seen only by the player until the reveal.
- Host and Origin checks (against DNS rebinding and CSRF), a strict Content Security Policy, and limits on request size and rate. Reaction times reported by phones are sanity-checked.
- Traffic is plain HTTP on your own network. Someone else on the same wifi could in theory listen in, so use a network you trust.
- Game data (`state.json`, `history.json`, `bank/egna.json`) stays on your computer and is gitignored.

## Tests

    node --test test/*.test.js

These are the unit tests for the game rules, the bank, the editor, the history and the platform helpers (data folder, network, browser). More tools are in `test/tools/`:

- `node test/tools/dom-smoke.js` renders every screen against a fake DOM, in Swedish and English.
- `node test/tools/music-sim-final.js` checks the final's music timing.
- `node test/tools/e2e.js` plays a full game against a real server. It needs to bind a local port (3999). `E2E_BIN=dist/mac-arm64/Fragekampen.app/Contents/MacOS/Fragekampen` runs it against the packaged app instead.

GitHub Actions runs all four on every push and pull request to main (`.github/workflows/ci.yml`).

## Credits and licenses

The game is released under the [MIT License](LICENSE). It bundles these third-party files, with their licenses in [licenses/](licenses/):

- the Bricolage Grotesque font (SIL Open Font License 1.1);
- qrcode-generator by Kazuhiko Arase (MIT);
- NoSleep.js by Rich Tibbett (MIT).

The downloadable apps also contain Node.js; its license, with the notices for the libraries Node.js includes, is `licenses/node-LICENSE.txt` in each download.

Frågekampen is an independent hobby project. It isn't affiliated with any brand, TV show, app or game mentioned in the questions, or with any other product of a similar name.

Frågekampen was first made for "mellandagarna", the days between Christmas and New Year, and was called Mellandagskampen.
