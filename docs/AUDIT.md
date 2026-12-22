# RattleHub Registry — Security Audit Checklist

Unofficial Rattle package registry by Its2Pawan. This checklist is filled in by
the coordinator after reviewing the finished code (`bin/cli.js`, `lib/*.js`,
`scripts/hash-package.js`, `index.json`, `package.json`) and running
`node tests/run-tests.js`. Every box starts empty on purpose: tick a box only
after checking the code or the behaviour yourself, and write the evidence
(file + line, command, or test result) next to it. An unticked box means
"not verified yet", never "probably fine".

- Auditor: ____________________
- Date: ____________________
- Commit / version audited: ____________________
- Test run result (`node tests/run-tests.js`): ____ passed, ____ failed

## 1. SSRF and download allowlist

- [ ] `--index <url>` accepts **https URLs only**; `http://`, `file://`, and
      other schemes are rejected with a clear error and a non-zero exit code.
- [ ] Package tarballs are downloaded only from the allowlisted host
      (`codeload.github.com`); any other host in `index.json` is rejected
      before a request is made.
- [ ] Redirects are either disabled or re-validated against the same
      allowlist on every hop (no redirect from an allowed host to an
      internal/metadata address such as `169.254.169.254` or `localhost`).
- [ ] URLs with embedded credentials (`https://user:pass@host/...`) are
      rejected or stripped, never sent or logged.
- [ ] Download size is capped (tarball and extracted total), so a hostile or
      broken index cannot fill the disk.
- [ ] Network requests have a timeout; a hanging server cannot hang the CLI
      forever.
- [ ] TLS certificate verification is never disabled (no
      `rejectUnauthorized: false`, no `NODE_TLS_REJECT_UNAUTHORIZED=0`).

## 2. Tar extraction safety

- [ ] Tar entries with absolute paths (`/etc/...`) are rejected.
- [ ] Tar entries with `../` path traversal (including encoded or
      backslash variants) are rejected; nothing can be written outside
      `<target>/rattle-libraries/<name>`.
- [ ] Symlink and hardlink entries are rejected (or, if allowed, their
      targets are validated to stay inside the package directory).
- [ ] Device files, FIFOs, and entries with setuid/setgid bits are not
      created; extracted file permissions are sane (no world-writable files).
- [ ] The top-level folder of a GitHub codeload tarball
      (`<repo>-<ref>/`) is stripped safely, and a tarball whose entries do
      not share that prefix cannot escape the package directory.
- [ ] Zip/tar bombs are bounded: entry count and total extracted size are
      checked while extracting, not only after.

## 3. Checksum verification and install atomicity

- [ ] The sha256 of every downloaded tarball is computed and compared
      against `index.json` **before** any file is extracted into the target.
- [ ] A checksum mismatch aborts the install with a clear error and a
      non-zero exit code.
- [ ] A checksum mismatch (or any mid-install failure) leaves **no partial
      install**: no half-extracted package directory remains in the target.
- [ ] Extraction happens in a temporary directory first and is moved into
      place only after verification succeeds.
- [ ] Installing over an existing package without `--force` fails and does
      not modify the existing files.
- [ ] `--force` replaces only that package's directory; it cannot delete
      files outside `<target>/rattle-libraries/<name>` (target path is
      validated, e.g. refusing `/`, the home directory, or the repo root).
- [ ] Package names from the index/CLI are validated against a strict
      pattern (no `/`, `..`, or leading `-`) before being used in any path.

## 4. No code execution on install

- [ ] Install never executes package code: no `postinstall` scripts, no
      `child_process` on extracted files, no `require()`/`import` of
      downloaded content, no shelling out with package-controlled strings.
- [ ] `publish` and `scripts/hash-package.js` do not execute code from the
      package being hashed/published either.
- [ ] The CLI itself has zero runtime dependencies (check `package.json`),
      or every dependency is pinned and justified here: ____________________
- [ ] No `eval`, `Function(...)`, or dynamic `require` of remote/index data
      anywhere in `bin/` or `lib/`.

## 5. Secret scan

- [ ] No tokens, passwords, API keys, or private keys are committed anywhere
      in the repo (search the tree, including `index.json`, README, docs,
      and test files).
- [ ] No `.env` file is committed, and `.gitignore` covers `.env`,
      `node_modules/`, and `rattle-libraries/`.
- [ ] Error messages and logs never print credentials, auth headers, or
      full URLs containing tokens.
- [ ] `publish` (if it talks to GitHub) takes its token only from an
      environment variable / secure prompt, never from a CLI argument
      (visible in shell history and `ps`) and never stores it on disk.
- [ ] Test fixtures contain no real secrets; the corrupted-checksum test
      uses an obviously fake hash.

## 6. Index validation

- [ ] `index.json` is schema-validated on load: every entry has a valid
      name, version, repository/tarball URL on the allowlist, and a
      64-hex-character sha256; malformed entries fail loudly instead of
      being silently skipped or trusted.
- [ ] Duplicate package names in the index are detected and rejected.
- [ ] A remote `--index` document is validated with exactly the same rules
      as the bundled `index.json` (remote data is never trusted more).
- [ ] Unknown/extra fields in index entries cannot change behaviour
      (no field is ever treated as a command, script, or local path).
- [ ] `search`/`list`/`info` treat index text as data only: no terminal
      escape injection from package names/descriptions (control characters
      are stripped before printing).

## 7. CLI behaviour and exit codes

- [ ] `--help` and `--version` exit `0`; every error path (unknown package,
      bad flag, network failure, checksum mismatch, existing install
      without `--force`) exits non-zero.
- [ ] Unknown commands and unknown flags are rejected, not ignored.
- [ ] Errors go to stderr with a human-readable reason; success output does
      not claim success for anything that did not actually happen.
- [ ] `install <galat-package>` creates nothing in the target directory.
- [ ] Default target is `./rattle-libraries`; `--target` is honoured
      exactly and reported in the output.
- [ ] The CLI works on Node 18+ with no build step and no network access
      for `list`/`search`/`info` against the bundled index.

## 8. Publish path

- [ ] `publish` validates the package (name, version, required files)
      before computing or recording anything.
- [ ] The sha256 recorded by `publish`/`scripts/hash-package.js` is computed
      over the exact tarball bytes that `install` will download (same ref,
      same archive), verified by a round-trip install.
- [ ] `publish` cannot overwrite an existing name+version entry silently;
      re-publishing requires an explicit, visible action.
- [ ] Nothing in the publish flow writes outside the repo or the chosen
      target without saying so.

## 9. Final verification

- [ ] `node --check` passes on `bin/cli.js`, every `lib/*.js`,
      `scripts/hash-package.js`, and `tests/run-tests.js`.
- [ ] `node tests/run-tests.js` passes fully, including the real GitHub
      download + checksum test and the corrupted-checksum test.
- [ ] README claims match reality: commands, flags, default target, and the
      unofficial-registry disclaimer are all accurate.
- [ ] Every box above is either ticked with evidence or listed below as a
      known gap with an owner and a fix plan.

### Known gaps / follow-ups

| # | Gap | Risk | Owner | Fix plan |
|---|-----|------|-------|----------|
| 1 |     |      |       |          |
| 2 |     |      |       |          |
| 3 |     |      |       |          |

### Sign-off

- Coordinator signature: ____________________
- Date: ____________________
- Verdict (ship / ship with gaps / do not ship): ____________________
