<!--
Thanks for contributing to RattleHub!

RattleHub is an UNOFFICIAL, community package registry for the Rattle
language, maintained by Its2Pawan. It is not affiliated with or endorsed
by Anthropic. Your package goes live only after a maintainer reviews and
merges this pull request — there is no instant publishing.

Pick ONE section below, fill it in, and delete the other:
  A) Adding or updating a package in index.json
  B) Anything else (code, docs, website, fixes)

See CONTRIBUTING.md for the full fork workflow and docs/AUTO-PUBLISH.md
for the automated CLI route.
-->

## A) Package submission

<!-- Title format: Add rattle-<name>@<version>   (or: Update rattle-<name> to <version>) -->

| Field | Value |
|---|---|
| Package name | `rattle-` |
| Version | `` (semver, e.g. `0.1.0`) |
| Repository URL | https://github.com/ |
| Path inside repo | `` (`.` for repo root, or the subfolder holding the package) |
| Author | `` (your GitHub username) |
| License | `` (SPDX id, e.g. `MIT`) |
| Status | `tested` / `design-only` (delete one) |
| Keywords | `` (comma-separated, lowercase) |

**Description** (one line, exactly as it appears in `index.json`):

>

**What does this package do?** (2–4 sentences, plain and honest — no
marketing claims you cannot back up):

**Tests:** count = ``

How were they verified? Say exactly how they ran — for example "23 tests
run under `rustc`", "run with the Rattle compiler", or "not run yet,
design only". Do not claim a test run that did not happen. If the count
in `index.json` and the count here differ, explain why.

**Checksum:** the `sha256` in my `index.json` entry was computed with:

- [ ] `rattlehub publish` / `publish --auto` (CLI computed it)
- [ ] `node scripts/hash-package.js <package-folder>` (paste the command and folder used below)

<!-- If you hashed by hand, write the exact command here: -->

### Package checklist

- [ ] Package name follows the `rattle-<name>` convention (lowercase letters, digits, hyphens only)
- [ ] I checked `index.json` — no existing package already uses this name (for an update: this is my own package and the version is bumped; same name + same version is rejected)
- [ ] The `sha256` in my entry matches the current files in my repo at the declared `repo` + `path` (recomputed after my last change — see `docs/CHECKSUM.md`)
- [ ] My package folder has a `README.md` that says what it does and how it was tested
- [ ] My package folder has `src/lib.rs` and `BUILD.bazel` (or I explained below why not)
- [ ] The repo is public and the declared `repo` + `path` actually contains the package
- [ ] Test count and status (`tested` / `design-only`) are honest — no fake claims, no invented numbers
- [ ] Description and keywords describe only what the package really does
- [ ] I ran `node scripts/validate-index.js` and it passed (or I explained below why I could not)
- [ ] This PR changes only my own entry in `index.json` — no other packages touched, no unrelated files
- [ ] I understand RattleHub is an unofficial community registry, not affiliated with Anthropic, and my package goes live only after a maintainer merges this PR

**Anything the reviewer should know?** (limitations, known issues, why
something above is unchecked):

---

## B) Non-package change (code / docs / website / fix)

<!-- Title format: fix: ... / docs: ... / feat: ... -->

**What does this PR change, and why?**

**How did you verify it?** (commands run, tests passed — say honestly if
you could not test something)

- [ ] I ran the existing tests (`node tests/run-tests.js`) or explained why not
- [ ] No fake claims, placeholder features, or invented numbers added
- [ ] I understand RattleHub is an unofficial community registry and this goes live only after a maintainer merges this PR
