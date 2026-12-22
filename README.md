# RattleHub

![Status](https://img.shields.io/badge/status-unofficial%20community%20registry-orange)
![Version](https://img.shields.io/badge/version-0.3.1-blue)
![License](https://img.shields.io/badge/license-MIT-green)
![Author](https://img.shields.io/badge/author-Its2Pawan-purple)

A small, unofficial package registry for the
[Rattle](https://github.com/anthropics/rattle) language — think of it as a
tiny PyPI/npm-style index, but for Rattle libraries. Packages are listed in
one plain `index.json` file, and a small CLI lets you search, inspect and
install them straight from GitHub. No account, no server to run: the index
is the registry.

> **Unofficial, not affiliated with Anthropic — please read.** RattleHub
> is a community project by
> [Its2Pawan](https://github.com/Its2Pawan). It is **not affiliated with,
> endorsed by, or supported by Anthropic**. Rattle itself is a research
> preview, so its language and standard library can change at any time.
> Nothing here has been compiled or verified with the Rattle compiler —
> the listed libraries are written in a plain-Rust subset and their logic
> is tested with `rustc`. Treat every package as experimental.

## Quick start

You need Node.js (for `npx`) and git. Nothing needs to be installed first —
run the CLI directly from GitHub:

```bash
# See everything in the registry
npx -y github:Its2Pawan/rattlehub list

# Search by name, description or keyword
npx -y github:Its2Pawan/rattlehub search json

# Show details for one package
npx -y github:Its2Pawan/rattlehub info rattle-json

# Install a package into the current project
npx -y github:Its2Pawan/rattlehub install rattle-json
```

`install` downloads the package folder from its GitHub repository, checks
it against the checksum recorded in the index, and places it in your
project. It does not run any code from the package.

> **Animated installer (0.3.1).** In an interactive terminal, `install`
> (and the APT `setup.sh` in [docs/APT.md](docs/APT.md)) shows a spinner
> and progress while it works. The animation is display-only: when output
> is piped or redirected (non-TTY), plain log lines are printed instead,
> and setting `NO_COLOR=1` turns the animation and colours off entirely,
> e.g. `NO_COLOR=1 npx -y github:Its2Pawan/rattlehub install rattle-json`.
> If a step fails, the full error log is printed either way.

## Commands

| Command | What it does |
|---|---|
| `search [query] [--no-install]` | Search names/descriptions/keywords (no query = all packages); in a terminal, pick with ↑/↓ + Enter to install right away (q/Esc cancels). Piped output and `--no-install` only list results, never prompt |
| `list` | List every package in the index |
| `info <name>` | Show version, author, repo, tests, status and checksum |
| `install <name>` | Download and checksum-verify a package into your project |
| `publish [options]` | Build an index entry for a new package (see below) |

## Packages

All fifteen packages currently live in
[Its2Pawan/rattle-libraries](https://github.com/Its2Pawan/rattle-libraries),
all at version 0.3.0. "Tests" is the number of `rustc` tests for the
library logic — again, **not** Rattle-compiler verification. Together
the fifteen packages carry 362 tests.

New package banana hai? [PACKAGE-GUIDE](https://github.com/Its2Pawan/rattle-libraries/blob/main/docs/PACKAGE-GUIDE.md)
padho — folder layout, tests, honest status labelling aur publishing,
sab step by step.

| Package | Description | Tests | Status |
|---|---|---:|---|
| `rattle-json` | Dependency-free JSON parser and serializer | 28 | tested |
| `rattle-http` | HTTP/1.1 request builder, response parser and URL toolkit (pure bytes logic, no sockets) | 33 | tested |
| `rattle-websocket` | WebSocket (RFC 6455) handshake, framing and message reassembly (no TLS) | 33 | tested |
| `rattle-discord` | Discord protocol logic: gateway payloads and REST request building (does not connect by itself) | 23 | tested |
| `rattle-lavalink` | Lavalink v4 client protocol logic for Discord music bots | 28 | tested |
| `rattle-queue` | Music queue core with loop, shuffle, skip and progress formatting | 29 | tested |
| `rattle-config` | .env parser with typed getters and secret masking | 31 | tested |
| `rattle-logging` | Leveled logger core with structured output | 30 | tested |
| `rattle-sha256` | SHA-256 hash (FIPS 180-4), streaming + hex | 12 | tested |
| `rattle-uuid` | UUID v4 generate, parse, validate | 15 | tested |
| `rattle-cache` | LRU cache with per-entry TTL and stats | 18 | tested |
| `rattle-retry` | Retry policy: exponential backoff, jitter, deadline | 24 | tested |
| `rattle-redis` | Redis RESP2 protocol encoder + parser | 26 | tested |
| `rattle-discord-commands` | Discord slash command + interaction payload builders | 23 | tested |
| `rattle-tls` | TLS interface and design only — **no TLS is implemented**, do not use for real connections | 9 | design-only |

## Website

This repository also contains a small static website for browsing the
registry: `index.html`, `styles.css` and `app.js`. It reads its package
data straight from `index.json`, so the site and the CLI always show the
same packages — there is no separate database to keep in sync. You can
search the packages and copy the install command for each one.

The site is live at <https://its2pawan.github.io/rattlehub/>
(GitHub Pages, deployed from this repository). You can also run it
locally by serving this folder with any static file server, for
example:

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

The website carries the same unofficial disclaimer as this README:
RattleHub is a community project and is not affiliated with, endorsed
by, or supported by Anthropic.

## Index format

The registry is the `index.json` file in this repository. Each package is
one entry with these fields:

| Field | Type | Meaning |
|---|---|---|
| `name` | string | Package name, lowercase letters/digits/hyphens (e.g. `rattle-json`) |
| `version` | string | Semver version, e.g. `0.1.0` |
| `description` | string | One-line summary shown by `search` and `list` |
| `author` | string | Package author |
| `repo` | string | Source repository, `https://github.com/<owner>/<repo>` only |
| `path` | string | Subfolder inside the repo that holds the package (`.` for the root) |
| `keywords` | string[] | Search keywords, lowercase |
| `tests` | number | Number of tests covering the package logic |
| `status` | string | `tested` or `design-only` |
| `license` | string | SPDX-style license id, e.g. `MIT` |
| `sha256` | string | SHA-256 checksum of the package folder (see `docs/CHECKSUM.md`) |
| `install` | object | Install hints, e.g. the `npx` install command for this package |

Example entry:

```json
{
  "name": "rattle-json",
  "version": "0.1.0",
  "description": "Dependency-free JSON parser and serializer for Rattle",
  "author": "Its2Pawan",
  "repo": "https://github.com/Its2Pawan/rattle-libraries",
  "path": "rattle-json",
  "keywords": ["json", "parser", "serializer"],
  "tests": 28,
  "status": "tested",
  "license": "MIT",
  "sha256": "<sha256-hex>",
  "install": {
    "npx": "npx -y github:Its2Pawan/rattlehub install rattle-json"
  }
}
```

## Publish your own package (fork method)

Publishing is a pull request, not an upload: your package files stay in
your own GitHub repository, the registry only indexes metadata plus a
checksum, and the package goes live after a maintainer merges the PR —
not instantly. Start from the [`template/`](template/) folder in this
repository — copy it, rename it to your package name, and edit
`rattlehub.json` inside it. Then pick either path:

**Path A — browser fork (no CLI, no token):**

1. Fork [Its2Pawan/rattlehub](https://github.com/Its2Pawan/rattlehub)
   on GitHub.
2. In your fork, add your package's entry to the package list in
   `index.json` (fields and an example are in
   [Index format](#index-format) above).
3. Open a pull request from your fork to `Its2Pawan/rattlehub`.

Step-by-step guide: [docs/FORK-PUBLISH.md](docs/FORK-PUBLISH.md).

**Path B — CLI (automates the fork, commit and PR):**

```bash
# Scaffold a package folder, then edit rattlehub.json and push the
# package to a public GitHub repository
rattle init my-package

# Preview the index entry (no token needed, nothing changes on GitHub)
rattle publish --dry-run --folder ./my-package

# Fork the registry, commit the entry and open the pull request
# (prints the PR link)
rattle publish --auto --folder ./my-package
```

`rattle` is the APT-installed command; without it, the same commands
run as `rattlehub …` or `npx -y github:Its2Pawan/rattlehub …`.
`--auto` needs a GitHub fine-grained token in the `RATTLEHUB_TOKEN`
environment variable, scoped to your `rattlehub` fork with Contents
and Pull requests read/write. Full walkthrough — token setup, manifest
format, package requirements, duplicates/updates and FAQ — in
[docs/AUTO-PUBLISH.md](docs/AUTO-PUBLISH.md).

**Rules, in one line:** name it `rattle-<name>`, include the correct
SHA-256 checksum, report your test count honestly (say if tests ran
under `rustc`, not the Rattle compiler; use `"status": "design-only"`
for a design with no real implementation), and remember RattleHub is
unofficial.

## Security

- **Checksum verification.** Every entry carries a SHA-256 checksum of the
  package folder (method documented in `docs/CHECKSUM.md`). `install`
  recomputes it after download and refuses the package if it does not
  match, so what you get is what was reviewed into the index.
- **GitHub HTTPS allowlist.** Index entries may only point at
  `https://github.com/<owner>/<repo>` URLs. Other hosts, plain HTTP, and
  URLs with embedded credentials are rejected.
- **No code execution on install.** Installing only copies files into your
  project. No build scripts, install hooks or package code are run.
- **Path safety.** Package paths must stay inside the repository and the
  install directory. Absolute paths, `..` traversal and symlinks that
  escape the package folder are rejected.

That said, a checksum only proves the files match the index — it does not
prove the code is safe or correct. Read what you install, especially while
Rattle is a research preview.

## Author

Made by **Its2Pawan**:

- GitHub: [github.com/Its2Pawan](https://github.com/Its2Pawan)
- HQ: [its2pawan.github.io/its2pawan-hq](https://its2pawan.github.io/its2pawan-hq/)
- Website: [its2pawan.us.ci](https://its2pawan.us.ci)
- Sponsor: [github.com/sponsors/ALLAY-XD-20](https://github.com/sponsors/ALLAY-XD-20)

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Its2Pawan.
