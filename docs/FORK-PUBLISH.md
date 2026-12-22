# Publishing to RattleHub by Fork + Pull Request

RattleHub is an **unofficial, community package registry** for the Rattle
language. It is **not affiliated with, endorsed by, or supported by
Anthropic**.

There is no upload server and no RattleHub account. The registry is a
single `index.json` file in
[Its2Pawan/rattlehub](https://github.com/Its2Pawan/rattlehub), and the
website at <https://its2pawan.github.io/rattlehub/> and the CLI both read
that same file. Your package code stays in **your own public GitHub
repository** — the registry only stores metadata plus a SHA-256 checksum.

Publishing therefore means: **fork the registry, add one entry for your
package to `index.json`, and open a pull request (PR).** Your package goes
live only after a maintainer reviews and merges that PR. There are two
ways to do it:

| | Path A: Browser only | Path B: CLI auto |
|---|---|---|
| Token needed | No | Yes (GitHub token) |
| Tools | Just a web browser + GitHub account | Node.js CLI |
| Fork / branch / PR | You click through them yourself | `publish --auto` does them for you |
| Best for | First package, beginners | Repeat publishing, updates |

Both paths end at the same place: a PR against `Its2Pawan/rattlehub`.
Before either path, prepare your package (see
[Your package in your own repository](#your-package-in-your-own-repository)).

---

## Path A — Browser only (no token, no CLI)

You need: a GitHub account, and your package already pushed to a public
GitHub repository of your own.

### Step 1: Fork the registry

1. Open <https://github.com/Its2Pawan/rattlehub> in your browser and sign
   in to GitHub.
2. Click **Fork** (top-right of the page).
3. Keep the default name (`rattlehub`) and click **Create fork**.

You now have your own copy at `https://github.com/<your-username>/rattlehub`.
Editing your fork cannot break the real registry — nothing goes live until
your PR is merged.

### Step 2: Open `index.json` in your fork

1. In your fork, click the `index.json` file.
2. Click the **pencil icon** (Edit this file) at the top-right of the file
   view.

You will see the registry file. Its shape is:

```json
{
  "disclaimer": "Unofficial package registry for the Rattle language. Not affiliated with Anthropic.",
  "name": "rattlehub",
  "packages": [
    { "name": "rattle-json", "version": "0.3.0" }
  ],
  "unofficial": true,
  "updated": "2026-12-22",
  "version": "0.3.0"
}
```

(Entry abbreviated above — real entries carry every field shown in
Step 3.) All packages live inside the `"packages"` list. You will add **one new
entry** to that list. Do not edit or delete anyone else's entry, and do
not change the fields outside `"packages"`.

### Step 3: Add your package entry

Scroll to the end of the `"packages"` list. After the last entry's closing
`}`, add a comma, then paste your entry. Entries use exactly this format
(keys are alphabetical, as in every existing entry):

```json
    {
      "author": "YourGitHubUsername",
      "description": "One-line summary of what the package does",
      "install": {
        "bazel": "@rattle_hello//rattle-hello:rattle-hello",
        "npx": "npx -y github:Its2Pawan/rattlehub install rattle-hello",
        "pip": "pip install git+https://github.com/YourGitHubUsername/rattle-hello"
      },
      "keywords": [
        "hello",
        "example"
      ],
      "license": "MIT",
      "name": "rattle-hello",
      "path": ".",
      "repo": "https://github.com/YourGitHubUsername/rattle-hello",
      "sha256": "<64-lowercase-hex-characters>",
      "status": "tested",
      "tests": 12,
      "version": "0.1.0"
    }
```

Replace every value with your package's real values:

| Field | What to put |
|---|---|
| `author` | Your GitHub username |
| `description` | One honest line, shown by `search`/`list` and on the website |
| `install.bazel` | Your Bazel target, if you provide one |
| `install.npx` | `npx -y github:Its2Pawan/rattlehub install <your-package-name>` |
| `install.pip` | `pip install git+https://github.com/<you>/<your-repo>`, if applicable |
| `keywords` | Lowercase search keywords |
| `license` | SPDX-style license id, e.g. `MIT` (must match your repo's license) |
| `name` | Package name, `rattle-<name>` form, lowercase letters/digits/hyphens |
| `path` | Folder inside your repo holding the package (`.` if it is the repo root) |
| `repo` | `https://github.com/<owner>/<repo>` — GitHub HTTPS URLs only |
| `sha256` | Checksum of your package folder — see [Rules](#rules) and [CHECKSUM.md](CHECKSUM.md) |
| `status` | `tested` for a real implementation, `design-only` for an interface/design with no implementation yet |
| `tests` | The real number of tests — never inflate this |
| `version` | Semver, e.g. `0.1.0` |

Beginner traps to double-check before committing:

- **Commas.** Every entry except the last one in `"packages"` ends with
  `},`. If you added your entry at the end, the previous entry needs a
  comma after its `}`, and yours must not have a trailing comma before
  the closing `]`.
- **Quotes.** JSON strings use double quotes (`"`), never single quotes.
- **Valid JSON.** One missing comma or quote makes the whole registry
  unreadable, and the PR will be sent back. If unsure, paste the file
  into any JSON validator before committing.

### Step 4: Commit in your fork

1. Scroll down to **Commit changes**.
2. Write a short message, e.g. `Add rattle-hello 0.1.0`.
3. Choose **Commit directly to the `main` branch** of your fork (or create
   a new branch if you prefer) and click **Commit changes**.

### Step 5: Open the pull request

1. Go to your fork's main page. GitHub usually shows a banner:
   *"This branch is 1 commit ahead of Its2Pawan:main"* with a
   **Contribute** / **Open pull request** button. Click it.
   (If there is no banner: **Pull requests** tab → **New pull request** →
   base repository `Its2Pawan/rattlehub`, compare with your fork.)
2. Title it clearly, e.g. `Add rattle-hello 0.1.0`.
3. In the description, briefly say: what the package does, where the code
   lives (`repo` + `path`), how it was tested (for example "12 tests run
   with `rustc`" — say so plainly if you did not use the Rattle compiler),
   and its license.
4. Click **Create pull request**.

### Step 6: Review and going live

A maintainer reviews the entry: name, repo, checksum, honest
tests/status, license. They may ask for changes — push fixes by editing
the same file in your fork again; the PR updates automatically.

Once the PR is **merged**, your package is live with no further steps:
it appears on the website (<https://its2pawan.github.io/rattlehub/>) and
in the CLI (`search`, `list`, `info`, `install`), because both read the
same `index.json` you just updated.

---

## Path B — CLI auto (`publish --auto`)

If you would rather not click through the fork/edit/PR steps, the CLI
does them for you: it forks the registry, creates a branch, commits your
index entry, and opens the pull request. Review still applies — the
package goes live only after a maintainer merges the PR.

```bash
# 1. Scaffold a new package folder
rattlehub init rattle-my-package

# 2. Write your code, edit rattle-my-package/rattlehub.json,
#    and push the package to a public GitHub repository.

# 3. Preview the exact index entry that would be submitted.
#    No token needed, nothing changes on GitHub.
rattlehub publish --dry-run --folder ./rattle-my-package

# 4. Fork + branch + commit + pull request, automatically.
#    Needs a GitHub token — see AUTO-PUBLISH.md (linked below).
rattlehub publish --auto --folder ./rattle-my-package
```

The last command prints the pull request link. Open it to follow the
review; after the merge, the package is live on the site and in the CLI,
exactly as in Path A.

Token setup (fine-grained token, `RATTLEHUB_TOKEN`, least-privilege
permissions, security rules) is documented in
[AUTO-PUBLISH.md](AUTO-PUBLISH.md) — follow that page; it is the single
source of truth for tokens, and this guide deliberately does not repeat
it. Never paste a real token into a file, a commit, an issue, or a chat.

No CLI installed? Run it through `npx` instead, for example:

```bash
npx -y github:Its2Pawan/rattlehub publish --dry-run --folder ./rattle-my-package
```

---

## Your package in your own repository

Whichever path you choose, the package itself lives in your repository,
in this layout:

```
rattle-my-package/
├── rattlehub.json      package manifest (metadata for the index entry)
├── README.md           what it does, and honestly how it was tested
├── BUILD.bazel         Bazel build target for the library
├── LICENSE             your license text (e.g. MIT)
├── src/
│   └── lib.rs          library source entry point (with its tests)
└── examples/
    └── basic.rs        a small runnable example (recommended)
```

- **Start from the template.** `rattlehub init rattle-my-package`
  generates exactly this layout (the scaffold is the template — if your
  checkout or template repository provides a `template/` folder, copying
  it gives the same starting point). A fresh scaffold is
  `"status": "design-only"` with `"tests": 0` on purpose: only claim
  `tested` after the tests have actually run.
- **`rattlehub.json`** describes your package. The CLI turns it into the
  index entry (adding the `sha256` checksum and `install` hints itself):

  ```json
  {
    "name": "rattle-my-package",
    "version": "0.1.0",
    "description": "One-line summary of what the package does",
    "author": "YourGitHubUsername",
    "repo": "https://github.com/YourGitHubUsername/rattle-my-package",
    "path": ".",
    "keywords": ["example", "utility"],
    "tests": 12,
    "status": "tested",
    "license": "MIT"
  }
  ```

  Field rules: `name` is lowercase letters, digits and single hyphens;
  `version` is semver; `repo` is a public
  `https://github.com/<owner>/<repo>` URL; `path` is the subfolder inside
  the repo that holds the package (`.` for the repo root — use a subfolder
  like `"rattle-my-package"` if one repo hosts several packages);
  `status` is `tested` or `design-only`; `tests` is the real test count.
  (Alternative: the same fields under a `"rattlehub"` key in
  `package.json` — use one source of truth, not both. See
  [AUTO-PUBLISH.md](AUTO-PUBLISH.md).)
- **`src/lib.rs`** is the library entry point. Keep the tests with the
  code so the package stays verifiable.
- **`BUILD.bazel`** declares the build target so consumers can depend on
  it, e.g. a `rattle_library` rule named after your package with
  `srcs = ["src/lib.rs"]`.
- **`README.md`** says what the package does and how it was tested. If
  the tests ran under `rustc` rather than the Rattle compiler, say so
  here — that is normal for this registry, hiding it is not.
- **Push before you publish.** The folder in your repo at `repo` + `path`
  must match the folder you checksum/publish from, because `install`
  downloads from your repo and verifies the checksum against the index.

---

## Rules

1. **Name it `rattle-<name>`.** Lowercase letters, digits and single
   hyphens only (e.g. `rattle-json`). Search the registry first — the
   website and `rattlehub search <name>` show what is already taken.
2. **No duplicates.** A name already in the index belongs to its existing
   package, and the same name + same version can never be published
   twice: published versions are immutable, so users always get the exact
   files the checksum promises. Updates need a new version (see FAQ).
3. **Checksum is mandatory.** Every entry carries a `sha256` of the
   package folder (64 lowercase hex characters), computed by the method
   in [CHECKSUM.md](CHECKSUM.md). With Path B the CLI computes it for
   you; with Path A compute it yourself (`node scripts/hash-package.js
   <package-folder>` in a registry checkout) and paste the result.
   `install` re-computes and refuses the package if it does not match —
   so if you change any file after publishing, publish a new version.
4. **Unofficial means unofficial.** RattleHub is a community registry, not
   affiliated with Anthropic. Do not name or describe your package in a
   way that claims official status or endorsement.
5. **No fake test claims.** `tests` is the number of tests that really
   exist and really ran, and `status` is `design-only` until there is a
   real, tested implementation. If tests ran under `rustc` instead of
   the Rattle compiler, state that in your README and PR description.
6. **License required.** Include a `LICENSE` file in your repository and
   put its SPDX-style id (e.g. `MIT`) in the entry. Only publish code you
   have the right to publish under that license.

---

## FAQ

**Why was my pull request rejected / sent back for changes?**
The usual reasons: invalid JSON (missing comma/quote) in `index.json`;
a duplicate name, or the same name + version as an existing entry; a name
that is not `rattle-<name>` form or contains uppercase/underscores; a
`repo` that is not a public `https://github.com/<owner>/<repo>` URL; a
`sha256` that does not match the package folder in your repo; missing
`src/lib.rs`, `BUILD.bazel` or `README.md`; inflated `tests` or a
`tested` status with no real implementation; or no license. Fix the
issue, push/edit again on the same PR, and reply in the PR thread —
there is no need to open a second PR.

**How do I update my package to a new version?**
Bump `version` in `rattlehub.json` (e.g. `0.1.0` → `0.2.0`), update
`tests`/`status` if they changed, and push the updated package folder to
your repository. Then either run `rattlehub publish --auto` again (it
opens a PR updating your existing entry with the new version and new
checksum), or, in the browser, fork/edit `index.json` again — this time
updating **your own existing entry** (new `version`, new `sha256`, any
changed fields) instead of adding a second one. Never edit a published
version's files in place without a version bump: the checksum will stop
matching and installs will (correctly) fail.

**What if the name I want is already taken?**
Pick a different `rattle-<name>` — add a distinguishing word (for
example `rattle-json-lite` instead of `rattle-json`) and use it
consistently in the folder name, `rattlehub.json`, and the index entry.
Do not submit an entry that reuses someone else's name, and do not
impersonate an existing package or author; that is grounds for rejection.
If you believe a name is squatted or infringes your project, open an
issue on the registry repository instead of a competing PR.

**How long until my package is live?**
As long as review takes. Both paths only open the pull request; the
package appears on the website and in the CLI after a maintainer merges
it. There is no instant listing.

**Do I need a token for Path A?**
No. Path A is plain GitHub in your browser — fork, edit, PR. A token is
only needed for `publish --auto`, where the CLI acts on GitHub as you;
see [AUTO-PUBLISH.md](AUTO-PUBLISH.md).

**Where do my package files end up?**
In your own GitHub repository, exactly where they already are. The
registry stores only the index entry: metadata plus the SHA-256 checksum
of your package folder. `install` downloads from your repo and verifies
the checksum before placing files in the user's project.
