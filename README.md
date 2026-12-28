# Frågekampen

A family quiz for the living room. The TV shows a category board, one phone is the host (it reads the questions out and judges the answers), and 2 to 8 other phones are the buzzers. Everyone joins by scanning a QR code on the TV.

The UI is in Swedish and English, with a language toggle on every device, so one player can use English while the rest use Swedish. Most questions are Swedish and were written for a Swedish family, but they all have English versions.

## Features

- Five curated rounds plus a question bank of about 436 fact-checked questions, each with a checked source.
- Random rounds built from the bank, a category picker, and your own questions and categories in an editor.
- Fair buzzers: every phone syncs its clock to the server, so the fastest reaction wins even over slow wifi. The TV shows everyone's reaction time.
- Double-points squares, an answer timer, and a betting final with a tiebreaker.
- An optional rules walkthrough with a practice question that doesn't count.
- Music and sound effects synthesized in the browser (Web Audio), with no audio files.
- Nothing to install beyond Node, and no internet needed during play.

## Screenshots

<!-- TODO: add screenshots of the TV board, the host phone and a buzzer phone. -->

None yet.

## Download and play

No Node needed: download the file for your computer from the [GitHub Releases](../../releases) page.

| Computer | File |
|---|---|
| Mac with Apple silicon (M1 or later) | `Fragekampen-mac-arm64.zip` |
| Intel Mac | `Fragekampen-mac-x64.zip` |
| Windows 10/11 (64-bit) | `Fragekampen-win-x64.zip` |

1. Unzip it and double-click **Fragekampen** (Mac) or **Fragekampen.exe** (Windows). A text window opens and the TV view opens in the browser. Keep the window open while you play, and close it to quit.
2. The app isn't signed by Apple or Microsoft, so the first start shows a warning. **Mac:** right-click the file and choose Open; on newer macOS, click Done, then go to System Settings → Privacy & Security and click Open Anyway. **Windows:** click "More info", then "Run anyway".
3. Allow incoming connections when the firewall asks, or the phones can't connect.
4. The computer and all phones must be on the same wifi.

The game, the history and your own questions are saved in a `Frågekampen` folder in your home folder. A `questions.js` placed in that folder replaces the built-in rounds (it is run as code, so only use a file you wrote or trust). A printable Swedish instruction sheet is in [docs/INSTALLATION.sv.md](docs/INSTALLATION.sv.md), and it is also in each zip. To build the files yourself: `node tools/build.js` on a Mac (see HANDOFF.md, "Packaging").

## Requirements (running from source)

- Node 22 or later. There are no npm dependencies.
- A computer connected to the TV (screen sharing or HDMI) and phones on the same wifi.

## Quick start

    git clone https://github.com/DanielHallbro/fragekampen.git
    cd fragekampen
    node server.js

On macOS, `caffeinate -d node server.js` keeps the screen awake during the game. The TV view opens in your browser (macOS only; elsewhere open `http://localhost:3000/tv` yourself). Allow incoming connections if the firewall asks. Then put the browser in full screen on the TV, and scan the QR codes with the phones: the yellow host code once, the player code on every player's phone.

### Environment variables

| Variable | What it does |
|---|---|
| `PORT=3001` | Use another port (default 3000). |
| `HOST_IP=192.168.x.x` | Use this LAN address, if the server picks the wrong network. |
| `COUNTDOWN=5` | Seconds of countdown before the buzzers open, 1 to 10 (default 3). |
| `STATE_FILE=/path/state.json` | Where the running game is saved. |
| `HISTORY_FILE=/path/history.json` | Where question history and statistics are saved. |
| `EGNA_FILE=/path/egna.json` | Where your own questions and categories are saved. |
| `NO_OPEN=1` | Don't open the TV view in the browser at start (macOS, and Windows in the packaged app). |

### Troubleshooting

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
- `node test/tools/e2e.js` plays a full game against a real server. It needs to bind a local port (3999). `E2E_BIN=dist/Fragekampen-mac-arm64` runs it against the packaged app instead.

## Credits and licenses

The game is released under the [MIT License](LICENSE). It bundles these third-party files, with their licenses in [licenses/](licenses/):

- the Bricolage Grotesque font (SIL Open Font License 1.1);
- qrcode-generator by Kazuhiko Arase (MIT);
- NoSleep.js by Rich Tibbett (MIT).

Frågekampen was first made for "mellandagarna", the days between Christmas and New Year, and was called Mellandagskampen.
