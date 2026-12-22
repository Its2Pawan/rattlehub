# RattleHub APT Repository

## One-command setup (recommended)

On Debian or Ubuntu, run:

```bash
curl -fsSL https://its2pawan.github.io/rattlehub/setup.sh | sudo bash
```

This downloads the repository signing key, adds the RattleHub APT source,
runs `apt-get update`, and installs the `rattle` package. It is safe to run
again (idempotent) and changes nothing else on your system.

> **Animated installer (0.3.1).** In an interactive terminal the setup
> script shows a spinner and step progress while each step runs; the
> underlying commands are unchanged. When output is piped or redirected
> (non-TTY, e.g. in CI logs), it prints plain log lines instead. To turn
> the animation and colours off entirely, set `NO_COLOR=1`:
>
> ```bash
> curl -fsSL https://its2pawan.github.io/rattlehub/setup.sh | sudo env NO_COLOR=1 bash
> ```
>
> If a step fails, the spinner stops and the full command output / error
> log is printed, so failures are never hidden behind the animation.
> The `rattle install` command animates the same way and honours
> `NO_COLOR=1` too.

> Prefer to read a script before running it with `sudo`? That is a good
> habit. Download it first, inspect it, then run it — or use the manual
> steps below, which do exactly the same thing.
>
> To preview what the script would do without changing your system:
>
> ```bash
> curl -fsSL https://its2pawan.github.io/rattlehub/setup.sh -o setup.sh
> RATTLEHUB_SETUP_DRY_RUN=1 bash setup.sh
> ```

Then use the CLI:

```bash
rattle list
rattle install rattle-json
```

## What this is — and what it is not

This is an **unofficial** APT repository hosted on GitHub Pages by
**Its2Pawan** (the maintainer). Please read this before installing:

- It is **not** an official Debian or Ubuntu repository, and it is not
  part of either distribution.
- It is **not affiliated with, endorsed by, or supported by Anthropic**.
- It does **not** contain the official Rattle compiler. There is no
  compiler in these packages at all.
- It only packages the unofficial **RattleHub CLI** (the `rattle`
  command, for searching and installing RattleHub registry packages) and
  the **rattle-libraries** collection of community libraries.

Rattle itself is a research preview, so its language and standard library
can change at any time. Treat every package here as experimental.

## Packages

| Package | Version | Contents |
|---|---|---|
| `rattle` | 0.3.1 | Unofficial RattleHub CLI — installs `/usr/bin/rattle`. Depends on Node.js (>= 18). **Not** the Anthropic Rattle compiler. |
| `rattle-libraries` | 0.3.0 | Community Rattle library folders (for example `rattle-json`, `rattle-http`, `rattle-websocket`), installed under `/usr/share/rattle-libraries/`. |

Both packages are architecture-independent (`Architecture: all`).

## Manual setup

If you would rather not run the setup script, do the same steps by hand:

```bash
sudo install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://its2pawan.github.io/rattlehub/apt/rattlehub-archive-keyring.gpg | sudo tee /etc/apt/keyrings/rattlehub.gpg > /dev/null
echo "deb [signed-by=/etc/apt/keyrings/rattlehub.gpg] https://its2pawan.github.io/rattlehub/apt stable main" | sudo tee /etc/apt/sources.list.d/rattlehub.list
sudo apt update
sudo apt install rattle
```

To also install the bundled library collection:

```bash
sudo apt install rattle-libraries
```

Then:

```bash
rattle list
rattle install rattle-json
```

> Note: the one-command `setup.sh` stores the same key at
> `/usr/share/keyrings/rattlehub-archive-keyring.gpg` and points
> `signed-by=` at that path instead. Either location works, as long as
> the `signed-by=` path in `rattlehub.list` matches where you saved the
> key. Do not mix the two paths in one setup.

## Verifying the signature

The repository metadata is signed, and the `signed-by=` option above
tells APT to trust **only** this key for this repository (it is not
added to APT's global trusted keyring). On every `apt update`, APT
verifies the signature on the repository metadata and the checksums of
the packages it downloads.

- If `apt update` reports a signature error (for example `NO_PUBKEY`,
  `EXPKEYSIG`, or "The following signatures were invalid"), **stop**.
  Do not work around it with `trusted=yes`, `--allow-insecure-repositories`,
  or similar flags — that removes the protection entirely. Re-download
  the key using the commands above, and if it still fails, report it to
  the maintainer instead of installing.
- You can inspect the key you downloaded at any time:

  ```bash
  gpg --show-keys /etc/apt/keyrings/rattlehub.gpg
  # or, if you used setup.sh:
  gpg --show-keys /usr/share/keyrings/rattlehub-archive-keyring.gpg
  ```

- You can check which repository a package will come from before
  installing it:

  ```bash
  apt policy rattle rattle-libraries
  ```

## Updating

Once the repository is added, normal system updates cover these
packages:

```bash
sudo apt update
sudo apt upgrade
```

## Removing / uninstalling

Remove the packages:

```bash
sudo apt remove rattle rattle-libraries
```

(`sudo apt purge rattle rattle-libraries` also removes any package
configuration files.)

Then remove the repository and its key, and refresh APT:

```bash
sudo rm -f /etc/apt/sources.list.d/rattlehub.list
sudo rm -f /etc/apt/keyrings/rattlehub.gpg
sudo rm -f /usr/share/keyrings/rattlehub-archive-keyring.gpg
sudo apt update
```

Only one of the two keyring files will exist, depending on whether you
used the manual steps or `setup.sh`; removing both paths is harmless.

## Requirements

- Debian or Ubuntu (or a derivative using APT) with `curl` and `sudo`.
- Node.js >= 18, pulled in automatically as a dependency of `rattle`.

## Maintainer

Maintained by **Its2Pawan** — <https://github.com/Its2Pawan>

Source: <https://github.com/Its2Pawan/rattlehub>
