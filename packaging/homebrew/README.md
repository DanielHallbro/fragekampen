# Homebrew tap for Frågekampen

`fragekampen.rb` is the formula. It lives here so it is versioned with the code, but Homebrew reads it from a separate tap repository, **DanielHallbro/homebrew-tap**, as `Formula/fragekampen.rb`.

What it does: downloads the source tarball for a release tag, installs the game into `libexec` (without `test/`, `tools/`, `packaging/`, `docs/`), depends on Homebrew's `node`, and writes `bin/fragekampen`. That wrapper sets `FRAGEKAMPEN_HOME` to `~/Frågekampen` (the Cellar is read-only, and that is the same folder as the downloadable app uses), keeps the screen awake with `caffeinate`, and runs `node server.js`. `brew test fragekampen` runs `fragekampen --check`, which loads and validates the bank and the rounds and exits without writing anything.

Why `node` and not `node@22`: the game runs on Node 22 or later. Versioned formulae such as `node@22` are deprecated and later disabled when that Node line reaches end of life (April 2027 for 22), which would break `brew install`. Plain `node` always exists, and CI tests the newest Node (`current`) next to 22.

## Create the tap (once)

1. Create a **public** GitHub repo named exactly `homebrew-tap` under DanielHallbro (the `homebrew-` prefix is what lets users write `brew tap danielhallbro/tap`).
2. In it, add `Formula/fragekampen.rb` (a copy of this file with the real `url` and `sha256`, see below) and a short README with the user commands.
3. Commit and push. That's all: there is no build step on Homebrew's side.

## Update the formula for each release

The tarball only exists once the tag is pushed, and the repo must be public for anonymous downloads.

1. Tag and push the release in this repo (`git tag v1.0.1 && git push origin v1.0.1`).
2. Set `url` to the new tag:

       url "https://github.com/DanielHallbro/fragekampen/archive/refs/tags/v1.0.1.tar.gz"

3. Compute the checksum of that exact tarball and put it in `sha256`:

       curl -fsSL https://github.com/DanielHallbro/fragekampen/archive/refs/tags/v1.0.1.tar.gz | shasum -a 256

   GitHub's tag tarballs are stable, so the hash stays valid. Never move a tag after the formula points at it.
4. Copy the file into the tap as `Formula/fragekampen.rb`, then check it there:

       brew audit --strict --online danielhallbro/tap/fragekampen
       brew install --build-from-source danielhallbro/tap/fragekampen
       brew test danielhallbro/tap/fragekampen

5. Commit and push the tap. Users get it with `brew update && brew upgrade fragekampen`.

Keep this copy in sync (same `url` and `sha256`) so the two don't drift.

## User commands

    brew tap danielhallbro/tap
    brew trust --formula danielhallbro/tap/fragekampen
    brew install fragekampen
    fragekampen

The TV view opens in the browser. The computer and the phones must be on the same wifi. The game, the history and own questions are in `~/Frågekampen/`. Uninstall with `brew uninstall fragekampen` (the data folder stays until you delete it).
