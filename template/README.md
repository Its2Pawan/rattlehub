# rattle-[your-name]

<!-- TEMPLATE README: this file is both the how-to for the template and the
     README skeleton for your package. Replace every [bracketed]
     placeholder, rename rattle-example / rattle_example everywhere, then
     delete this comment. Do not ship a README with brackets still in it,
     and do not add badges that claim downloads, coverage or verification
     you do not actually have. -->

[One or two sentences: what this package does, for whom, and what it
deliberately does NOT do. Example shape: "A dependency-free [thing] core
for [Rattle](https://github.com/anthropics/rattle) (the Rust-like verified
language, currently a research preview). Pure logic only: no [network /
IO / Discord] — the caller owns that and calls `[main_fn]()` when …"]

**Author:** [YourName] · **Version:** 0.1.0 · **License:** MIT

## Status — read this first

> Logic tested with rustc (plain Rust, std only); not yet
> compiled/verified with the Rattle compiler.

<!-- Keep the line above honest. Only change it when the Rattle compiler
     has actually compiled/proved this package, and say what was proved.
     RattleHub is an unofficial community registry; it is not affiliated
     with or endorsed by Anthropic, and being listed there is not
     verification either. -->

The code is written in a plain-Rust subset (std only, **zero external
crates**) so it compiles and its test suite runs with `rustc` today.
No claim is made that it has been compiled or verified by the Rattle
compiler — that step has not been done.

Some functions carry Rattle-style `requires:` / `ensures:` lines in their
doc comments. Those are documentation only: they are **not** proved by
rustc and have **not** been verified by the Rattle compiler.

If your package is only a design/interface with no real implementation
yet, set `"status": "design-only"` in `rattlehub.json` and say so here.
`"tested"` means real logic with real tests that pass — nothing less.

## Features

- [Feature 1 — name the real function/type, e.g. `slugify(text)`]
- [Feature 2]
- [Feature 3 — delete this list's placeholders; list only what exists]

> The template ships one working example module (text slugify:
> `slugify`, `slugify_or`, `is_valid_slug`, 7 inline tests) so your copy
> compiles and its tests pass before you change anything. Replace it
> with your logic, and update the `tests` count in `rattlehub.json` to
> match your real `#[test]` count.

## Make your own package from this template (fork method)

1. **Fork** the registry repo (Its2Pawan/rattle-registry) on GitHub, or
   just copy this `template/` folder into your own repository:

   ```sh
   git clone https://github.com/<you>/rattle-registry.git
   cp -r rattle-registry/template rattle-[your-name]
   cd rattle-[your-name]
   ```

   Your package files stay in **your own** public GitHub repository —
   the registry only indexes metadata plus a checksum. If the package
   lives in a subfolder of your repo, set `"path"` in `rattlehub.json`
   to that subfolder; at the repo root, keep `"path": "."`.

2. **Rename inside**: `name`/`author`/`repo`/`description`/`keywords` in
   `rattlehub.json`, `name = "rattle-example"` in `BUILD.bazel`, every
   `[bracketed]` placeholder in this README, and `rattle_example` in
   `examples/basic.rs` (hyphens become underscores:
   `rattle-mything` -> `rattle_mything`). The header comment in
   `src/lib.rs` lists the same checklist — delete it when done.

3. **Replace the logic**: swap the slugify code in `src/lib.rs` for your
   real module. Keep std-only / zero external crates, keep a
   `requires:` / `ensures:` contract in each public function's doc
   comment, and write inline `#[cfg(test)]` tests as you go. No fake
   features: if it is in the README, it works.

4. **Prove it runs** (plain rustc, no Cargo) — see Build / test below.

5. **Push** your package to your public GitHub repo, then publish (next
   section).

## Install

Once your package is listed in the RattleHub index, users install it
with the registry CLI (Node.js + git required, nothing to pre-install):

```sh
npx -y github:Its2Pawan/rattlehub install rattle-[your-name]
```

`install` downloads the package folder from its GitHub repository,
verifies it against the checksum recorded in the index (see the
registry's `docs/CHECKSUM.md`), and places it in the project. It does
not run any code from the package.

[Until your package is actually listed, do not present the command
above as working for it — say "not yet listed" plainly instead.]

You can also copy this folder into a project directly, or depend on it
by path from Bazel:

```python
# In your BUILD.bazel deps:
#   "//rattle-[your-name]:rattle-[your-name]"
```

## Publish to RattleHub (fork + pull request)

Publishing is a pull request, not an upload: your files stay in your
repo, the registry indexes metadata + checksum, and the package goes
live after a maintainer merges the PR — not instantly.

```sh
# Preview the index entry (no token needed, nothing changes on GitHub)
rattlehub publish --dry-run --folder ./rattle-[your-name]

# Fork the registry, commit the entry and open the pull request
# (prints the PR link; needs a GitHub fine-grained token in
#  RATTLEHUB_TOKEN — see the registry's docs/AUTO-PUBLISH.md)
rattlehub publish --auto --folder ./rattle-[your-name]
```

**Manual fallback (no token):** plain
`rattlehub publish --folder ./rattle-[your-name]` prints the validated
entry JSON; fork the registry repository, add the entry to the package
list in `index.json`, and open a pull request yourself.

Before publishing, check: `rattlehub.json` has your real name, author
and repo (no `your-username` placeholders left), `tests` equals your
real passing test count, and `status` is honest (`tested` only with
real logic + tests, otherwise `design-only`).

## Usage

```rust
use rattle_example::{is_valid_slug, slugify, slugify_or};
// TEMPLATE: rattle_example -> rattle_[your_name] after renaming.

assert_eq!(slugify("Hello, World!"), "hello-world");
assert_eq!(slugify_or("!!!", "My Draft"), "my-draft");
assert!(is_valid_slug("hello-world"));
```

See [`examples/basic.rs`](examples/basic.rs) for a runnable program.

## Build / test (plain rustc, no Cargo)

```sh
cd rattle-[your-name]   # or template/ before renaming
rustc --edition 2021 --test src/lib.rs -o /tmp/rattle-[your-name]-test
/tmp/rattle-[your-name]-test

# Example:
rustc --edition 2021 --crate-type rlib --crate-name rattle_[your_name] src/lib.rs -o /tmp/librattle_[your_name].rlib
rustc --edition 2021 examples/basic.rs --extern rattle_[your_name]=/tmp/librattle_[your_name].rlib -o /tmp/rattle-[your-name]-basic
/tmp/rattle-[your-name]-basic
```

## Build (Rattle / Bazel)

`BUILD.bazel` declares the library with the Rattle rule, in the same
shape as the packages in Its2Pawan/rattle-libraries:

```python
load("@rattle//bazel:rules.bzl", "rattle_library")

rattle_library(
    name = "rattle-[your-name]",
    srcs = ["src/lib.rs"],
    deps = ["@rattle//library/std"],
    visibility = ["//visibility:public"],
)
```

This Bazel target has not been built with the Rattle toolchain yet (see
Status above).

## What's inside

```
template/
  rattlehub.json     <- registry manifest (name/version/author/repo/tests/…)
  BUILD.bazel        <- rattle_library target (rename `name`)
  README.md          <- this file: how-to + package README skeleton
  .gitignore         <- rustc/Bazel build output
  src/lib.rs         <- working slugify example + contracts + 7 tests
  examples/basic.rs  <- runnable example, exact rustc commands on top
```

## Limits

- [Limit 1 — e.g. "Non-ASCII text is treated as a separator; no
  transliteration (`café` -> `caf`)."]
- [Limit 2 — what inputs are unsupported, what is not handled]
- Contracts in doc comments are not proved yet (see Status).
- [Anything a user might wrongly assume works — say plainly it doesn't.]

## License

MIT
