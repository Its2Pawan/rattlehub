# Changelog

All notable changes to RattleHub are documented here.

## [0.3.1] - 2026-12-22

Animated installer release. CLI/setup version bumped to 0.3.1; the
fifteen registry packages stay at version 0.3.0.

### Added

- Animated installer: `setup.sh` and the CLI `install` command now show
  a spinner and progress in an interactive terminal while steps run.
- `NO_COLOR=1` disables the animation and colours; piped or redirected
  (non-TTY) output automatically falls back to plain log lines, so CI
  and log files stay readable.
- On failure the animation stops and the full command output / error log
  is printed — errors are never hidden behind the spinner.

### Changed

- Installer animation is display-only: install steps, checksum
  verification, dry-run behaviour (`RATTLEHUB_SETUP_DRY_RUN=1`) and exit
  codes are unchanged.

## [0.2.0] - 2026-12-22

Registry site and index updated to nine packages, all at version 0.2.0.

### Added

- Four new packages in `index.json` from
  [Its2Pawan/rattle-libraries](https://github.com/Its2Pawan/rattle-libraries):
  `rattle-lavalink` (Lavalink v4 client protocol logic for Discord music
  bots, 28 tests), `rattle-queue` (music queue core with loop, shuffle,
  skip and progress formatting, 29 tests), `rattle-config` (.env parser
  with typed getters and secret masking, 31 tests) and `rattle-logging`
  (leveled logger core with structured output, 30 tests), each with
  `npx`, `pip` and Bazel install entries.

### Changed

- All nine packages bumped to version 0.2.0: `rattle-json` (28 tests),
  `rattle-http` (33), `rattle-websocket` (33), `rattle-discord` (23),
  `rattle-tls` (9, status `design-only`), `rattle-lavalink` (28),
  `rattle-queue` (29), `rattle-config` (31) and `rattle-logging` (30) —
  244 tests in total.
- SHA-256 checksums recomputed for all nine package folders with
  `scripts/hash-package.js` (sorted relative paths,
  `"<relpath>\0<file-sha256>\n"` lines hashed with SHA-256; method in
  `docs/CHECKSUM.md`).
- Registry `package.json` version bumped to 0.2.0.

## [0.1.0] - 2026-12-22

First release of RattleHub, an unofficial community registry for Rattle
libraries. Not affiliated with Anthropic; Rattle is a research preview and
nothing here is verified with the Rattle compiler.

### Added

- `index.json` registry index with the first five packages, all at
  version 0.1.0 from
  [Its2Pawan/rattle-libraries](https://github.com/Its2Pawan/rattle-libraries):
  `rattle-json`, `rattle-http`, `rattle-websocket` and `rattle-discord`
  (status `tested`), plus `rattle-tls` (status `design-only`).
- CLI commands runnable via `npx -y github:Its2Pawan/rattlehub`:
  `search`, `list`, `info`, `install` and `publish`.
- Checksum verification on install (SHA-256 over the package folder,
  method in `docs/CHECKSUM.md`), GitHub-HTTPS-only repository allowlist,
  and rejection of path traversal and escaping symlinks. Install copies
  files only; no package code is executed.
- `publish` command that validates package metadata, computes the folder
  checksum, and prints an index entry plus pull-request instructions. It
  never commits or pushes on its own.
