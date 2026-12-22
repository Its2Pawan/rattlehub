# Publishing to RattleHub (auto-publish)

RattleHub is an **unofficial, community package registry** for the Rattle
language. It has **no server and no account system of its own** — it is
built entirely on GitHub. The registry is one `index.json` file in the
[rattle-registry](https://github.com/Its2Pawan/rattle-registry)
repository, and publishing means getting your package's entry added to
that file through a pull request.

The `rattlehub publish --auto` command automates the mechanics for you:
it forks the registry, commits your index entry, and opens the pull
request. What it cannot do is skip review — **your package goes live
only after a maintainer merges that pull request.** There is no instant
upload here, and this page will not pretend otherwise.

## How this compares to PyPI

| | PyPI | RattleHub |
|---|---|---|
| Account | PyPI account + API token | No RattleHub account; your GitHub account and a GitHub token |
| Publishing | Direct upload of package files to PyPI | `rattlehub publish --auto` forks the registry, commits an index entry, and opens a pull request automatically |
| When it goes live | In minutes, right after upload | After a maintainer reviews and merges the pull request |
| Where files live | Hosted by PyPI | In **your own GitHub repository** — the registry only indexes metadata and a checksum |
| Review | No per-release human review | A maintainer reviews every entry before it is listed |

Why it works this way:

- **No server to run or pay for.** GitHub hosts the index, the pull
  requests, and your package files.
- **Review keeps spam and malicious entries out.** A human looks at
  every new package and every update before it reaches `search`,
  `list`, and `install`.
- **The checksum ties the listing to the files.** The index records a
  SHA-256 checksum of your package folder, and `install` verifies it
  after download (see [CHECKSUM.md](CHECKSUM.md)), so what users get is
  what was reviewed.

The trade-off is speed: publishing is not instant, because a merge has
to happen first. In exchange, nobody has to trust an upload server, and
your code never leaves your own repository.

## Quick start

```bash
# 1. Scaffold a new package folder (creates rattlehub.json and the
#    required files — see "Package folder requirements" below)
rattlehub init my-package

# 2. Edit my-package/rattlehub.json and write your library code.
#    Push the package to a public GitHub repository.

# 3. Preview exactly what would be submitted. This changes nothing
#    on GitHub and needs no token.
rattlehub publish --dry-run --folder ./my-package

# 4. Set your GitHub token (see "Creating a token" below)
export RATTLEHUB_TOKEN="github_pat_your_token_here"

# 5. Fork, commit the index entry, and open the pull request
rattlehub publish --auto --folder ./my-package
```

The last command prints the pull request link. Open it to watch the
review; once a maintainer merges it, your package appears in `search`,
`list`, and `install` for everyone.

If you have not installed the CLI, every `rattlehub` command above can
be run through `npx` instead, for example:

```bash
npx -y github:Its2Pawan/rattle-registry publish --dry-run --folder ./my-package
```

## Manifest format: `rattlehub.json`

The manifest lives in your package folder and describes the index entry
the CLI will submit. `rattlehub init` creates one for you; a complete
example:

```json
{
  "name": "my-package",
  "version": "0.1.0",
  "description": "One-line summary of what the package does",
  "author": "YourGitHubUsername",
  "repo": "https://github.com/YourGitHubUsername/my-package",
  "path": ".",
  "keywords": ["example", "utility"],
  "tests": 12,
  "status": "tested",
  "license": "MIT"
}
```

| Field | Type | Meaning |
|---|---|---|
| `name` | string | Package name: lowercase letters, digits and hyphens (e.g. `rattle-json`) |
| `version` | string | Semver version, e.g. `0.1.0` |
| `description` | string | One-line summary shown by `search` and `list` |
| `author` | string | Package author (your GitHub username is a good choice) |
| `repo` | string | Public source repository, `https://github.com/<owner>/<repo>` only |
| `path` | string | Subfolder inside the repo that holds the package (`.` for the repo root) |
| `keywords` | string[] | Search keywords, lowercase |
| `tests` | number | Number of tests covering the package logic — be honest about how they were run |
| `status` | string | `tested` if there is a real implementation, `design-only` if it is an interface/design with no implementation yet |
| `license` | string | SPDX-style license id, e.g. `MIT` |

You do not add a checksum yourself: the CLI computes the `sha256` field
from the package folder when you publish (see below).

### Alternative: `package.json`

If your package already has a `package.json`, you can put the same
fields under a `"rattlehub"` key instead of a separate
`rattlehub.json`:

```json
{
  "name": "my-package",
  "version": "0.1.0",
  "rattlehub": {
    "description": "One-line summary of what the package does",
    "author": "YourGitHubUsername",
    "repo": "https://github.com/YourGitHubUsername/my-package",
    "path": ".",
    "keywords": ["example", "utility"],
    "tests": 12,
    "status": "tested",
    "license": "MIT"
  }
}
```

Use one or the other, not both — if both exist, keep them in sync or
remove one so there is a single source of truth.

## Package folder requirements

The folder you point `--folder` at must contain at least:

```
my-package/
├── rattlehub.json      (or package.json with a "rattlehub" key)
├── README.md           what the package does, and how it was tested
├── BUILD.bazel         build target for the library
└── src/
    └── lib.rs          the library source
```

- `src/lib.rs` — the library entry point.
- `BUILD.bazel` — the build file so consumers can depend on the target.
- `README.md` — describe the package honestly. If your tests ran under
  `rustc` rather than the Rattle compiler, say so here.

The folder must match what is actually in your GitHub repository at the
`repo` + `path` you declared, because that is where `install` downloads
from. When you publish, the CLI computes the folder's SHA-256 checksum
automatically and puts it in the index entry; `install` re-computes and
verifies it after download. The exact method is documented in
[CHECKSUM.md](CHECKSUM.md). If you change any file after publishing,
publish a new version — the old checksum will (correctly) stop matching.

## Creating a token

`publish --auto` acts on GitHub as you, so it needs a GitHub personal
access token. Use a **fine-grained** token scoped as narrowly as
possible:

1. Go to
   <https://github.com/settings/personal-access-tokens/new>
   (GitHub → Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token).
2. Give it a clear name, e.g. `rattlehub-publish`, and a **short
   expiry** — you can always create a new one next time you publish.
3. **Repository access:** select **Only select repositories** and pick
   your fork of `rattle-registry` (it will be
   `<your-username>/rattle-registry`).
   - If the fork does not exist yet, note the ordering problem: the CLI
     creates the fork for you during `--auto`, but a token scoped to
     specific repositories can only act on repositories that already
     exist and were selected. So either **fork
     [rattle-registry](https://github.com/Its2Pawan/rattle-registry)
     manually first**, then scope the token to that fork (recommended),
     or grant access to all repositories for this one token and revoke
     it right after publishing. The fork-first route keeps the token
     least-privilege.
4. **Permissions** (repository permissions):
   - **Contents: Read and write** — to commit the index entry to your
     fork (and, if the CLI creates the fork, to write to it).
   - **Pull requests: Read and write** — to open the pull request
     against the registry.
   - Nothing else is needed. Leave every other permission at
     "No access".
5. Generate the token and copy it. GitHub shows it only once.

### Setting the token

The CLI reads the token from the `RATTLEHUB_TOKEN` environment
variable. Set it in the same terminal session where you publish:

```bash
# bash / zsh (Linux, macOS)
export RATTLEHUB_TOKEN="github_pat_your_token_here"
```

```powershell
# PowerShell (Windows)
$env:RATTLEHUB_TOKEN = "github_pat_your_token_here"
```

Replace the placeholder with your real token — and never paste a real
token into a file, a commit, an issue, or a chat.

### Token security

- **Least scope:** one fork, two permissions, short expiry. That is all
  publishing needs.
- **Never commit or share it.** Environment variable only; check it is
  not in your shell history files, scripts, or `.env` files you push.
- **Revoke if leaked.** If the token appears anywhere it should not,
  delete it immediately at
  <https://github.com/settings/personal-access-tokens> and create a
  fresh one. Revoking does not affect packages you already published.
- **The CLI never prints or stores it.** The token is read from the
  environment, sent only to GitHub's API over HTTPS, and is not written
  to disk or shown in output. If any tool ever asks you to paste it
  somewhere else, do not.

## Duplicates and updates

- **Same name + same version is rejected.** If `my-package@0.1.0` is
  already in the index, publishing `0.1.0` again fails — versions are
  immutable, so users always get the exact files the checksum promises.
- **A new version updates the entry.** Bump `version` in your manifest
  (e.g. to `0.2.0`), push the updated package folder to your repo, and
  run `publish --auto` again. The CLI opens a pull request that updates
  your existing index entry (new version, new checksum). Like the first
  publish, the update goes live after a maintainer merges the PR.

## Manual fallback (no token)

You never *need* a token to publish. The plain `publish` command builds
and validates your index entry and prints it as JSON, without touching
GitHub:

```bash
rattlehub publish --folder ./my-package
```

Then do the rest by hand:

1. Fork [rattle-registry](https://github.com/Its2Pawan/rattle-registry).
2. Add the printed entry to the package list in `index.json` (or update
   your existing entry for a new version).
3. Open a pull request describing your package.

`--dry-run` is the same preview with an explicit "change nothing"
guarantee, and is the recommended first step before either route.

## FAQ

**How long until my package is live?**
As long as review takes. The CLI opens the pull request immediately,
but the package only appears in `search`, `list`, and `install` after
a maintainer merges it. There is no fixed timeline and no instant
listing — plan for a human to read your entry first.

**Can I publish without a token?**
Yes. `rattlehub publish --dry-run --folder ./my-package` previews your
entry with no token and no GitHub changes, and the manual fallback
above (plain `publish` + your own fork and PR) publishes without the
CLI ever seeing a token. The token is only needed for `--auto`, where
the CLI forks, commits, and opens the PR for you.

**What if a pull request for my package is already open?**
The CLI detects the existing open PR and returns its URL instead of
opening a second one. Push any fixes to that PR's branch, or close it
and re-run `--auto` if you want to start over.

**Where do my package files end up?**
In your own GitHub repository, exactly where they already are. The
registry stores only the index entry: metadata plus the SHA-256
checksum of your package folder. `install` downloads from your repo
and verifies the checksum.
