# Contributing to RattleHub

RattleHub is an **unofficial, community package registry** for the Rattle
language, maintained by [Its2Pawan](https://github.com/Its2Pawan). It is
**not affiliated with or endorsed by Anthropic**.

There is no server and no RattleHub account. The registry is one
[`index.json`](index.json) file in this repository
([Its2Pawan/rattlehub](https://github.com/Its2Pawan/rattlehub)), and your
package files stay in **your own GitHub repository** — the registry only
indexes metadata and a SHA-256 checksum.

That means contributing works the GitHub way: **fork, edit, pull request.**
And it means one honest fact up front:

> **Nothing goes live instantly.** Your package (or code change) is live
> only after a maintainer reviews and merges your pull request. Opening a
> PR is submitting for review, not publishing.

There are two ways to submit a package:

1. **CLI auto route (easiest)** — the `rattlehub` CLI forks the registry,
   commits your entry, and opens the PR for you.
2. **Manual fork route** — you fork, edit `index.json` yourself, and open
   the PR by hand. No token needed.

Both end at the same place: a pull request a maintainer merges.

---

## Route 1: CLI auto-publish (short version)

```bash
# 1. Scaffold a package folder (rattlehub.json + required files)
rattlehub init my-package

# 2. Write your code, edit my-package/rattlehub.json,
#    push the package to a public GitHub repository.

# 3. Preview exactly what would be submitted (changes nothing, no token)
rattlehub publish --dry-run --folder ./my-package

# 4. Fork + commit the index entry + open the PR automatically
export RATTLEHUB_TOKEN=<your fine-grained GitHub token>
rattlehub publish --auto --folder ./my-package
```

No CLI installed? Prefix with npx, e.g.
`npx -y github:Its2Pawan/rattlehub publish --dry-run --folder ./my-package`.

The command prints the PR link. Fill in the PR template honestly, then
wait for review — the package appears in `search`, `list`, and `install`
only after the merge.

Full details — manifest format, package folder requirements, creating a
least-privilege token, duplicates and version updates — are in
[docs/AUTO-PUBLISH.md](docs/AUTO-PUBLISH.md). Read the token section
before creating one, and never paste a real token into a file, commit,
issue, or chat.

---

## Route 2: Manual fork workflow (step by step)

### 1. Prepare your package

Your package lives in your own public GitHub repository. The package
folder must contain at least:

```
my-package/
├── rattlehub.json      (or package.json with a "rattlehub" key)
├── README.md           what the package does, and how it was tested
├── BUILD.bazel         build target for the library
└── src/
    └── lib.rs          the library source
```

- Name it **`rattle-<name>`** — lowercase letters, digits, and hyphens
  only (e.g. `rattle-json`).
- Push it to GitHub first. The registry points at your repo; if the files
  are not there, `install` has nothing to download.
- Be honest in the README: if your tests ran under `rustc` rather than
  the Rattle compiler, say so. If it is a design/interface with no
  implementation yet, its status is `design-only`, not `tested`.

### 2. Check for duplicates

Search [`index.json`](index.json) for your package name before you start.
If the name is taken by someone else, pick a different name. If it is
your own package, you are doing an update: bump the version — **same
name + same version is rejected**, because versions are immutable.

### 3. Fork and branch

1. Fork [Its2Pawan/rattlehub](https://github.com/Its2Pawan/rattlehub)
   to your own account.
2. Clone your fork and create a branch named after your package:

```bash
git clone https://github.com/<your-username>/rattlehub.git
cd rattlehub
git checkout -b add-rattle-my-package
```

### 4. Compute your checksum

The `sha256` field ties the listing to your exact files; `install`
re-computes and verifies it after download (method:
[docs/CHECKSUM.md](docs/CHECKSUM.md)). Compute it from a local copy of
your package folder **exactly as pushed to your repo**:

```bash
node scripts/hash-package.js <path-to-your-package-folder>
```

It prints one 64-character lowercase hex string. If you change any file
in the package afterwards, recompute it — the old checksum will
(correctly) stop matching. (`rattlehub publish --folder ./my-package`
also prints a complete, ready-to-paste entry with the checksum already
filled in, without touching GitHub.)

### 5. Add your entry to `index.json`

Add one object to the `packages` array. Touch **only your own entry** —
do not reformat the file or edit other packages. Entry format (same
fields as every existing entry):

```json
{
  "author": "YourGitHubUsername",
  "description": "One-line summary of what the package does",
  "install": {
    "bazel": "@rattle_libraries//rattle-my-package:rattle-my-package",
    "npx": "npx -y github:Its2Pawan/rattle-registry install rattle-my-package",
    "pip": "pip install git+https://github.com/YourGitHubUsername/my-package"
  },
  "keywords": ["example", "utility"],
  "license": "MIT",
  "name": "rattle-my-package",
  "path": ".",
  "repo": "https://github.com/YourGitHubUsername/my-package",
  "sha256": "<64-char hex from step 4>",
  "status": "tested",
  "tests": 12,
  "version": "0.1.0"
}
```

| Field | Meaning |
|---|---|
| `name` | `rattle-<name>`, lowercase letters, digits, hyphens |
| `version` | Semver, e.g. `0.1.0`. Bump it for every update |
| `description` | One honest line, shown by `search` and `list` |
| `author` | Your GitHub username |
| `repo` | Public source repo, `https://github.com/<owner>/<repo>` only |
| `path` | Subfolder inside the repo holding the package (`.` = repo root) |
| `keywords` | Search keywords, lowercase |
| `tests` | Real number of tests covering the package logic — be honest about how they ran |
| `status` | `tested` = real implementation; `design-only` = interface/design, no implementation yet |
| `license` | SPDX-style license id, e.g. `MIT` |
| `sha256` | Checksum from step 4 |
| `install` | Install commands for your package; keep them accurate or omit a method that does not apply to your repo layout |

### 6. Validate before you push

```bash
node scripts/validate-index.js
```

Fix everything it reports. A PR whose index does not validate will be
sent back, so run this locally first. Also sanity-check that `index.json`
is still valid JSON and that your diff shows only your entry.

### 7. Commit, push, open the pull request

```bash
git add index.json
git commit -m "Add rattle-my-package@0.1.0"
git push origin add-rattle-my-package
```

Then open a pull request against `Its2Pawan/rattlehub` from your branch.
GitHub will load the PR template — fill in section **A) Package
submission** completely (name, version, repo URL, description, test
count and how you verified them, license, and every checklist item) and
delete section B. An empty or copy-pasted template slows review down.

### Updating an existing package

Same flow, with two differences: bump `version` in your manifest and in
the index entry, and edit your existing entry instead of adding a new
one (new version, new `sha256`). Title the PR
`Update rattle-<name> to <version>`.

---

## Contributing code, docs, or the website

Fork, branch, change, PR — same as above, but fill in section
**B) Non-package change** of the PR template instead. Rules:

- **Keep the PR focused.** One change per PR; do not mix a package
  submission with code changes.
- **No fake anything.** No placeholder features, invented test counts,
  sample prices, or claims the code cannot back up. If something does
  not work yet, label it honestly (e.g. `design-only`) instead of
  pretending.
- **Keep the unofficial disclaimer intact.** README, website, and docs
  must keep stating that RattleHub is unofficial and not affiliated with
  Anthropic. PRs that remove or weaken that wording will not be merged.
- **Run the tests** before pushing: `node tests/run-tests.js`. If you
  changed `index.json` handling, also run
  `node scripts/validate-index.js`. Say in the PR what you ran — and say
  honestly if you could not test something.
- **Match the existing style** of the file you are editing; do not
  reformat unrelated code.
- **No secrets, ever.** Tokens and passwords never go in code, commits,
  issues, or PR descriptions. The CLI reads `RATTLEHUB_TOKEN` from the
  environment only.

---

## Review process (how it really works)

1. **You open the PR.** Nothing is live yet — not in `search`, not in
   `list`, not installable.
2. **A maintainer reviews it.** For packages that means checking: the
   name is free and follows `rattle-<name>`, the repo is public and the
   package is really at `repo` + `path`, the `sha256` matches those
   files, the README exists, and the test count / status claims look
   honest. For code: that it works, tests pass, and no fake claims were
   added.
3. **You may get change requests.** Push fixes to the same branch; the PR
   updates automatically. If your package files changed, recompute the
   `sha256` and update the entry in the same PR.
4. **Merge = live.** Only when the maintainer merges does your package
   appear in the registry for everyone. Until then, please do not
   announce it as published.
5. **Rejection is possible** — duplicate names, broken checksums,
   missing README, dishonest test claims, or spam/malicious entries will
   not be merged. The reason will be stated on the PR.

Review is done by a human maintainer, so it is not instant and there is
no guaranteed turnaround time. That is the trade-off of this design: no
upload server to trust, your code never leaves your own repository, and
every entry is looked at before it is listed.

Questions before you start? Open an issue on
[Its2Pawan/rattlehub](https://github.com/Its2Pawan/rattlehub) — asking
first is cheaper than redoing a PR.
