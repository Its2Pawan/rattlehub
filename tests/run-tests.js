#!/usr/bin/env node
'use strict';

/**
 * RattleHub registry — end-to-end test script (zero dependencies, Node >= 18).
 *
 * Run from anywhere:
 *   node tests/run-tests.js
 *
 * What it does:
 *   - Exercises the real CLI (bin/cli.js) as a child process.
 *   - Test (g) performs a REAL network install of `rattle-json` from GitHub
 *     (codeload tarball), verifies the sha256 checksum via the CLI itself,
 *     and checks the extracted files on disk. Test (l) does the same for
 *     `rattle-lavalink`.
 *   - Test (k) checks the static website files (index.html, styles.css,
 *     app.js): they exist, app.js passes `node --check`, and index.html
 *     contains a search UI plus the unofficial disclaimer.
 *   - Test (j) checksum-mismatch: the CLI's `--index` flag is https-only by
 *     design, so a local file:// index cannot be fed through the CLI (that
 *     would fight the SSRF/allowlist rule). Instead this script requires
 *     lib/install.js directly and calls its install function with a fake
 *     index object whose sha256 has been corrupted, then expects a checksum
 *     error and a clean (no partial install) target directory.
 *
 * Exit code: 0 when every test passes, 1 when any test fails.
 * The temporary install target is /tmp/rattlehub-test-<pid> and is removed
 * on success; on failure it is kept and its path is printed for debugging.
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'cli.js');
const INDEX_PATH = path.join(ROOT, 'index.json');
const TARGET = `/tmp/rattlehub-test-${process.pid}`;
const BAD_TARGET = `/tmp/rattlehub-test-${process.pid}-badpkg`;
const CHECKSUM_TARGET = `/tmp/rattlehub-test-${process.pid}-checksum`;
const LAVALINK_TARGET = `/tmp/rattlehub-test-${process.pid}-lavalink`;

let passed = 0;
let failed = 0;
const failures = [];

function report(ok, label, detail) {
  if (ok) {
    passed += 1;
    console.log(`PASS  ${label}`);
  } else {
    failed += 1;
    failures.push(label);
    console.log(`FAIL  ${label}`);
  }
  if (detail) {
    for (const line of String(detail).split('\n')) {
      console.log(`      ${line}`);
    }
  }
}

function runCli(args, timeoutMs) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: timeoutMs || 30000,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  const stdout = result.stdout || '';
  const stderr = result.stderr || '';
  return {
    status: result.status,
    stdout,
    stderr,
    output: `${stdout}\n${stderr}`,
    error: result.error || null,
  };
}

function excerpt(text, maxLines) {
  const lines = String(text || '').trim().split('\n').filter(Boolean);
  const shown = lines.slice(0, maxLines || 12);
  if (lines.length > shown.length) shown.push(`... (${lines.length - shown.length} more lines)`);
  return shown.join('\n') || '(no output)';
}

function readIndex() {
  return JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
}

/** Normalise index.json into a list of package entries, whatever its shape. */
function indexPackages(index) {
  if (Array.isArray(index)) return index;
  if (Array.isArray(index.packages)) return index.packages;
  if (index.packages && typeof index.packages === 'object') {
    return Object.entries(index.packages).map(([name, entry]) => ({ name, ...entry }));
  }
  return [];
}

function findEntry(index, name) {
  return indexPackages(index).find((entry) => entry && entry.name === name) || null;
}

function entrySha256(entry) {
  if (!entry) return null;
  return entry.sha256 || entry.sha || entry.checksum || entry.integrity || null;
}

/**
 * Locate an installed package directory under a --target base.
 * Accepts both layouts so the test does not hard-fail on a naming choice:
 *   <target>/rattle-libraries/<name>   and   <target>/<name>
 * Returns the directory that actually contains files, or null.
 */
function installedDir(target, name) {
  const candidates = [
    path.join(target, 'rattle-libraries', name),
    path.join(target, name),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
      return candidate;
    }
  }
  return null;
}

function dirIsEmptyOrMissing(dir) {
  if (!fs.existsSync(dir)) return true;
  return fs.readdirSync(dir).length === 0;
}

function removeDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

async function main() {
  console.log('RattleHub registry — end-to-end tests');
  console.log(`CLI:    ${CLI}`);
  console.log(`Target: ${TARGET}`);
  console.log('');

  removeDir(TARGET);
  removeDir(BAD_TARGET);
  removeDir(CHECKSUM_TARGET);
  removeDir(LAVALINK_TARGET);

  // Preflight: the files under test must exist. Fail loudly, not mysteriously.
  if (!fs.existsSync(CLI)) {
    report(false, 'preflight: bin/cli.js exists', `Missing: ${CLI} — coordinator: CLI worker ka code abhi aaya nahi?`);
    return finish();
  }
  if (!fs.existsSync(INDEX_PATH)) {
    report(false, 'preflight: index.json exists', `Missing: ${INDEX_PATH}`);
    return finish();
  }

  let index = null;
  try {
    index = readIndex();
  } catch (err) {
    report(false, 'preflight: index.json is valid JSON', err.message);
    return finish();
  }

  // (a) --help: exit 0 and every command is listed.
  {
    const r = runCli(['--help']);
    const commands = ['search', 'list', 'info', 'install', 'publish'];
    const missing = commands.filter((c) => !new RegExp(`\\b${c}\\b`).test(r.output));
    report(
      r.status === 0 && missing.length === 0,
      '(a) --help exits 0 and lists search/list/info/install/publish',
      r.status !== 0
        ? `exit=${r.status}\n${excerpt(r.output)}`
        : missing.length
          ? `Missing from help output: ${missing.join(', ')}\n${excerpt(r.output)}`
          : undefined
    );
  }

  // (b) --version: exit 0 and a semver-looking string.
  {
    const r = runCli(['--version']);
    report(
      r.status === 0 && /\d+\.\d+\.\d+/.test(r.output),
      '(b) --version exits 0 and prints a version number',
      r.status === 0 && /\d+\.\d+\.\d+/.test(r.output)
        ? `version output: ${r.output.trim().split('\n')[0]}`
        : `exit=${r.status}\n${excerpt(r.output)}`
    );
  }

  // (c) list: every package from index.json is shown (15 at v0.3.0).
  {
    const packages = indexPackages(index);
    const r = runCli(['list']);
    const missing = packages
      .map((entry) => entry && entry.name)
      .filter(Boolean)
      .filter((name) => !r.output.includes(name));
    report(
      r.status === 0 && packages.length > 0 && missing.length === 0,
      '(c) list shows all packages from index.json',
      packages.length === 0
        ? 'index.json has 0 packages'

        : r.status !== 0
          ? `exit=${r.status}\n${excerpt(r.output)}`
          : missing.length
            ? `Missing from list output: ${missing.join(', ')}\n${excerpt(r.output)}`
            : `packages: ${packages.map((p) => p.name).join(', ')}`
    );
  }

  // (d) search: keyword finds the right package.
  {
    const rJson = runCli(['search', 'json']);
    report(
      rJson.status === 0 && rJson.output.includes('rattle-json'),
      '(d1) search json finds rattle-json',
      rJson.status === 0 && rJson.output.includes('rattle-json')
        ? undefined
        : `exit=${rJson.status}\n${excerpt(rJson.output)}`
    );

    const rDiscord = runCli(['search', 'discord']);
    report(
      rDiscord.status === 0 && rDiscord.output.includes('rattle-discord'),
      '(d2) search discord finds rattle-discord',
      rDiscord.status === 0 && rDiscord.output.includes('rattle-discord')
        ? undefined
        : `exit=${rDiscord.status}\n${excerpt(rDiscord.output)}`
    );
  }

  // (e) info rattle-json: install command + sha256 are shown.
  {
    const entry = findEntry(index, 'rattle-json');
    const sha = entrySha256(entry);
    const r = runCli(['info', 'rattle-json']);
    const showsInstall = /install/.test(r.output) && r.output.includes('rattle-json');
    const showsSha = sha ? r.output.includes(sha) || r.output.includes(sha.slice(0, 16)) : /[0-9a-f]{64}/i.test(r.output);
    report(
      r.status === 0 && showsInstall && showsSha,
      '(e) info rattle-json shows install command and sha256',
      r.status !== 0
        ? `exit=${r.status}\n${excerpt(r.output)}`
        : !showsInstall
          ? `No install command in info output:\n${excerpt(r.output)}`
          : !showsSha
            ? `sha256 from index.json (${sha || 'not found in entry'}) not shown in info output:\n${excerpt(r.output)}`
            : undefined
    );
  }

  // (f) info with a bogus name: non-zero exit.
  {
    const r = runCli(['info', 'rattle-does-not-exist-xyz']);
    report(
      r.status !== 0 && r.status !== null,
      '(f) info <galat-naam> exits non-zero',
      r.status !== 0 ? `exit=${r.status}` : `exit=0, output:\n${excerpt(r.output)}`
    );
  }

  // (g) Real network install: GitHub codeload tarball + sha256 verify + files.
  let installOk = false;
  {
    const r = runCli(['install', 'rattle-json', '--target', TARGET], 180000);
    const dir = installedDir(TARGET, 'rattle-json');
    const expectedFiles = ['src/lib.rs', 'BUILD.bazel', 'README.md'];
    const missingFiles = dir
      ? expectedFiles.filter((f) => !fs.existsSync(path.join(dir, f)))
      : expectedFiles;
    installOk = r.status === 0 && dir !== null && missingFiles.length === 0;
    report(
      installOk,
      '(g) install rattle-json --target <tmp> downloads from GitHub, verifies sha256, extracts files',
      installOk
        ? `installed at: ${dir}\nfiles verified: ${expectedFiles.join(', ')}`
        : [
            `exit=${r.status}${r.error ? ` spawnError=${r.error.message}` : ''}`,
            dir ? `installed dir found: ${dir}` : `no package dir under ${TARGET} (checked rattle-libraries/rattle-json and rattle-json)`,
            missingFiles.length ? `missing files: ${missingFiles.join(', ')}` : '',
            'CLI output (network/checksum wajah yahi dikhegi):',
            excerpt(r.output, 20),
          ].filter(Boolean).join('\n')
    );
  }

  // (h) Re-install: without --force it must error; with --force it must succeed.
  {
    if (!installOk) {
      report(false, '(h) re-install without --force errors, with --force succeeds',
        'Skipped as FAIL because test (g) install did not succeed — pehle (g) fix karo.');
    } else {
      const rNoForce = runCli(['install', 'rattle-json', '--target', TARGET], 60000);
      const rForce = runCli(['install', 'rattle-json', '--target', TARGET, '--force'], 180000);
      const dir = installedDir(TARGET, 'rattle-json');
      const stillThere = dir !== null && fs.existsSync(path.join(dir, 'src', 'lib.rs'));
      report(
        rNoForce.status !== 0 && rForce.status === 0 && stillThere,
        '(h) re-install without --force errors, with --force succeeds',
        `without --force: exit=${rNoForce.status} (expected non-zero)\n` +
          `with --force:    exit=${rForce.status} (expected 0), files still present: ${stillThere}\n` +
          (rNoForce.status === 0 ? `no-force output:\n${excerpt(rNoForce.output)}\n` : '') +
          (rForce.status !== 0 ? `force output:\n${excerpt(rForce.output, 20)}` : '')
      );
    }
  }

  // (i) Install a bogus package: error, and nothing is created in the target.
  {
    const r = runCli(['install', 'rattle-does-not-exist-xyz', '--target', BAD_TARGET], 60000);
    const clean = dirIsEmptyOrMissing(BAD_TARGET) ||
      (installedDir(BAD_TARGET, 'rattle-does-not-exist-xyz') === null &&
        dirIsEmptyOrMissing(path.join(BAD_TARGET, 'rattle-libraries')));
    report(
      r.status !== 0 && r.status !== null && clean,
      '(i) install <galat-package> errors and creates nothing in target',
      `exit=${r.status}, target clean: ${clean}` +
        (r.status === 0 || !clean ? `\n${excerpt(r.output)}` : '')
    );
  }

  // (j) Checksum mismatch must be rejected with no partial install.
  //     NOTE: --index is https-only by design, so a corrupted local index
  //     cannot go through the CLI without breaking the SSRF allowlist rule.
  //     This test therefore calls lib/install.js directly with a fake index
  //     object (real rattle-json entry, sha256 zeroed out).
  {
    await checksumMismatchTest(index);
  }

  // (k) Static website: files exist, app.js syntax is valid, and
  //     index.html carries a search UI plus the unofficial disclaimer.
  {
    const siteFiles = ['index.html', 'styles.css', 'app.js'];
    const missingSite = siteFiles.filter((f) => !fs.existsSync(path.join(ROOT, f)));
    report(
      missingSite.length === 0,
      '(k1) website files exist (index.html, styles.css, app.js)',
      missingSite.length ? `Missing site files: ${missingSite.join(', ')}` : undefined
    );

    const appJs = path.join(ROOT, 'app.js');
    if (fs.existsSync(appJs)) {
      const check = spawnSync(process.execPath, ['--check', appJs], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: 30000,
      });
      report(
        check.status === 0,
        '(k2) app.js passes node --check',
        check.status === 0
          ? undefined
          : `exit=${check.status}\n${excerpt(`${check.stdout || ''}\n${check.stderr || ''}`)}`
      );
    } else {
      report(false, '(k2) app.js passes node --check', `Missing: ${appJs}`);
    }

    const indexHtml = path.join(ROOT, 'index.html');
    if (fs.existsSync(indexHtml)) {
      const html = fs.readFileSync(indexHtml, 'utf8');
      const hasSearch = /search/i.test(html);
      const hasDisclaimer = /unofficial/i.test(html);
      report(
        hasSearch && hasDisclaimer,
        '(k3) index.html contains search and the unofficial disclaimer',
        hasSearch && hasDisclaimer
          ? undefined
          : `search found: ${hasSearch}, unofficial disclaimer found: ${hasDisclaimer}`
      );
    } else {
      report(false, '(k3) index.html contains search and the unofficial disclaimer',
        `Missing: ${indexHtml}`);
    }
  }

  // (l) Real network install of rattle-lavalink, mirroring test (g):
  //     GitHub codeload tarball + sha256 verify + extracted files.
  {
    const r = runCli(['install', 'rattle-lavalink', '--target', LAVALINK_TARGET], 180000);
    const dir = installedDir(LAVALINK_TARGET, 'rattle-lavalink');
    const expectedFiles = ['src/lib.rs', 'BUILD.bazel', 'README.md'];
    const missingFiles = dir
      ? expectedFiles.filter((f) => !fs.existsSync(path.join(dir, f)))
      : expectedFiles;
    const lavalinkOk = r.status === 0 && dir !== null && missingFiles.length === 0;
    report(
      lavalinkOk,
      '(l) install rattle-lavalink --target <tmp> downloads from GitHub, verifies sha256, extracts files',
      lavalinkOk
        ? `installed at: ${dir}\nfiles verified: ${expectedFiles.join(', ')}`
        : [
            `exit=${r.status}${r.error ? ` spawnError=${r.error.message}` : ''}`,
            dir ? `installed dir found: ${dir}` : `no package dir under ${LAVALINK_TARGET} (checked rattle-libraries/rattle-lavalink and rattle-lavalink)`,
            missingFiles.length ? `missing files: ${missingFiles.join(', ')}` : '',
            'CLI output (network/checksum wajah yahi dikhegi):',
            excerpt(r.output, 20),
          ].filter(Boolean).join('\n')
    );
  }

  // (m) Auto-publish: init scaffolds a package, dry-run previews the PR
  //     with no token and no network, missing token errors with
  //     instructions, duplicate name+version is rejected, and an invalid
  //     package folder fails validation. All local, no real PR.
  {
    const autoDir = `/tmp/rattlehub-test-${process.pid}-auto`;
    removeDir(autoDir);
    const pkgDir = path.join(autoDir, 'my-package');
    const init = runCli(['init', pkgDir, '--name', 'my-package']);
    const initFiles = ['rattlehub.json', 'src/lib.rs', 'BUILD.bazel', 'README.md', 'examples/basic.rs'];
    const initMissing = initFiles.filter((f) => !fs.existsSync(path.join(pkgDir, f)));
    report(
      init.status === 0 && initMissing.length === 0,
      '(m1) init scaffolds rattlehub.json + src/lib.rs + BUILD.bazel + README + example',
      init.status === 0 && initMissing.length === 0
        ? `created in ${pkgDir}: ${initFiles.join(', ')}`
        : `exit=${init.status} missing=${initMissing.join(', ')}\n${excerpt(init.output, 15)}`
    );

    // Give the scaffold a real repo/author so dry-run can build an entry.
    const manifestPath = path.join(pkgDir, 'rattlehub.json');
    if (fs.existsSync(manifestPath)) {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      m.author = 'TestAuthor';
      m.repo = 'https://github.com/TestAuthor/my-package';
      m.description = 'Test package for auto-publish dry-run';
      fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2) + '\n');
    }

    const dry = runCli(['publish', '--dry-run', '--folder', pkgDir]);
    const dryOk = dry.status === 0 &&
      /publish\/my-package-0\.1\.0/.test(dry.output) &&
      /[0-9a-f]{64}/.test(dry.output);
    report(
      dryOk,
      '(m2) publish --dry-run previews entry + branch + checksum, no token/network',
      dryOk ? excerpt(dry.output, 8) : `exit=${dry.status}\n${excerpt(dry.output, 20)}`
    );

    const noTokenEnv = { ...process.env };
    delete noTokenEnv.RATTLEHUB_TOKEN;
    delete noTokenEnv.GITHUB_TOKEN;
    const noTok = spawnSync(process.execPath, [CLI, 'publish', '--auto', '--folder', pkgDir], {
      cwd: ROOT, encoding: 'utf8', timeout: 30000, env: noTokenEnv,
    });
    const noTokOut = `${noTok.stdout || ''}\n${noTok.stderr || ''}`;
    const noTokOk = noTok.status === 1 && /RATTLEHUB_TOKEN/.test(noTokOut) &&
      /personal-access-tokens/.test(noTokOut);
    report(
      noTokOk,
      '(m3) publish --auto without token errors with PAT instructions, no PR attempted',
      noTokOk ? excerpt(noTokOut, 6) : `exit=${noTok.status}\n${excerpt(noTokOut, 20)}`
    );

    // Duplicate name+version + validation errors via lib directly.
    try {
      const { planPublish } = require(path.join(ROOT, 'lib', 'auto-publish.js'));
      const { readManifest, validatePackageFolder } = require(path.join(ROOT, 'lib', 'manifest.js'));
      const manifest = readManifest(pkgDir);
      const dupIndex = { packages: [{ name: 'my-package', version: '0.1.0' }] };
      let dupThrew = false;
      try { planPublish({ folder: pkgDir, flags: {}, index: dupIndex }); }
      catch (err) { dupThrew = /already|duplicate/i.test(err.message); }
      const badDir = path.join(autoDir, 'bad');
      fs.mkdirSync(badDir, { recursive: true });
      const validation = validatePackageFolder(badDir);
      const libOk = manifest && manifest.name === 'my-package' && dupThrew &&
        validation.ok === false && validation.errors.length >= 3;
      report(
        libOk,
        '(m4) manifest parse + duplicate name+version rejected + invalid folder validation errors',
        libOk
          ? `manifest name=${manifest.name}; duplicate rejected; validation errors=${validation.errors.length}`
          : `manifest=${JSON.stringify(manifest)} dupThrew=${dupThrew} validation=${JSON.stringify(validation)}`
      );
    } catch (err) {
      report(false, '(m4) manifest parse + duplicate + validation (lib direct)', err.stack || err.message);
    }
    removeDir(autoDir);
  }

  // (n) Interactive search (worker 6): non-TTY par sirf list, prompt
  //     kabhi nahi (spawnSync pipes = non-TTY, isliye ye tests hang
  //     bhi nahi hone chahiye); --no-install bhi sirf results;
  //     arrow/number choose fake TTY streams se unit-test hota hai.
  {
    const packages = indexPackages(index);
    const rAll = runCli(['search'], 15000);
    const missingAll = packages
      .map((entry) => entry && entry.name)
      .filter(Boolean)
      .filter((name) => !rAll.output.includes(name));
    const noPromptAll = !rAll.output.includes('Install kaun sa');
    report(
      rAll.status === 0 && missingAll.length === 0 && noPromptAll &&
        rAll.output.includes(`All ${packages.length} packages:`),
      '(n1) search (bina query, non-TTY) saare packages list karta hai, prompt nahi',
      rAll.status === 0 && missingAll.length === 0 && noPromptAll
        ? `packages listed: ${packages.length}, prompt absent: ${noPromptAll}`
        : `exit=${rAll.status} missing=${missingAll.join(', ')} promptAbsent=${noPromptAll}\n${excerpt(rAll.output, 20)}`
    );

    const jsonEntry = findEntry(index, 'rattle-json');
    const rNoInstall = runCli(['search', '--no-install', 'json'], 15000);
    const showsLine = jsonEntry &&
      rNoInstall.output.includes(`rattle-json@${jsonEntry.version}`) &&
      rNoInstall.output.includes(`${jsonEntry.tests} tests`) &&
      rNoInstall.output.includes(jsonEntry.description);
    report(
      rNoInstall.status === 0 && showsLine && !rNoInstall.output.includes('Install kaun sa'),
      '(n2) search --no-install json sirf results (naam/version/tests/description), prompt nahi',
      rNoInstall.status === 0 && showsLine
        ? excerpt(rNoInstall.output, 4)
        : `exit=${rNoInstall.status}\n${excerpt(rNoInstall.output, 10)}`
    );

    // Non-TTY bina NO_COLOR ke bhi: koi prompt, koi ANSI colour nahi.
    const pipeEnv = { ...process.env };
    delete pipeEnv.NO_COLOR;
    delete pipeEnv.FORCE_COLOR;
    const rPipe = spawnSync(process.execPath, [CLI, 'search', 'discord'], {
      cwd: ROOT, encoding: 'utf8', timeout: 15000, env: pipeEnv,
    });
    const pipeOut = `${rPipe.stdout || ''}\n${rPipe.stderr || ''}`;
    const pipeClean = rPipe.status === 0 &&
      pipeOut.includes('rattle-discord') &&
      !pipeOut.includes('Install kaun sa') &&
      !pipeOut.includes('\x1b[');
    report(
      pipeClean,
      '(n3) search discord piped (non-TTY, bina NO_COLOR) prompt/ANSI ke bina list deta hai',
      pipeClean ? excerpt(pipeOut, 5) : `exit=${rPipe.status}\n${excerpt(pipeOut, 10)}`
    );

    // Unit: mode decision + number parsing + fake-TTY arrow/number choose.
    try {
      const { PassThrough } = require('node:stream');
      const search = require(path.join(ROOT, 'lib', 'search-interactive.js'));
      const modesOk =
        search.decideMode({ input: { isTTY: true, setRawMode() {} }, output: { isTTY: true }, env: {}, resultsCount: 3 }) === 'arrow' &&
        search.decideMode({ input: { isTTY: true }, output: { isTTY: true }, env: {}, resultsCount: 3 }) === 'number' &&
        search.decideMode({ input: { isTTY: false }, output: { isTTY: false }, env: {}, resultsCount: 3 }) === 'none' &&
        search.decideMode({ input: { isTTY: true, setRawMode() {} }, output: { isTTY: true }, env: {}, noInstall: true, resultsCount: 3 }) === 'none';
      const parseOk =
        search.parseNumberChoice('2', 3).index === 1 &&
        search.parseNumberChoice('', 3).kind === 'skip' &&
        search.parseNumberChoice('q', 3).kind === 'skip' &&
        search.parseNumberChoice('99', 3).kind === 'invalid';
      report(
        modesOk && parseOk,
        '(n4) search mode decision (arrow/number/none/--no-install) + number parsing',
        `modesOk=${modesOk} parseOk=${parseOk}`
      );

      const expectedSecond = search.searchResults(index, 'discord')[1].name;
      async function fakeChoose(keys, { raw, env }) {
        const input = new PassThrough();
        input.isTTY = true;
        if (raw) input.setRawMode = (value) => { input.rawMode = value; };
        let captured = '';
        const output = { isTTY: true, columns: 100, rows: 24, write: (s) => { captured += s; } };
        const pending = search.interactiveSearch(index, 'discord', {
          input, output, env: env || {}, delayMs: 0,
        });
        await new Promise((res) => setTimeout(res, 30));
        for (const key of keys) {
          input.write(key);
          await new Promise((res) => setTimeout(res, 15));
        }
        const { chosen } = await pending;
        return { chosen: chosen && chosen.name, captured, rawModeAfter: input.rawMode };
      }

      const arrowPick = await fakeChoose(['\x1b[B', '\r'], { raw: true });
      const arrowCancel = await fakeChoose(['q'], { raw: true });
      const arrowNoColor = await fakeChoose(['\x1b[B', '\r'], { raw: true, env: { NO_COLOR: '1' } });
      const numberPick = await fakeChoose(['2\n'], { raw: false });
      const numberSkip = await fakeChoose(['\n'], { raw: false });
      const chooseOk =
        arrowPick.chosen === expectedSecond && arrowPick.rawModeAfter === false &&
        arrowCancel.chosen === null &&
        arrowNoColor.chosen === expectedSecond && !arrowNoColor.captured.includes('\x1b[36m') &&
        numberPick.chosen === expectedSecond &&
        numberPick.captured.includes('Install kaun sa? number ya Enter skip') &&
        numberSkip.chosen === null;
      report(
        chooseOk,
        '(n5) fake-TTY arrow down+Enter / q cancel / NO_COLOR bina colour / number prompt choose+skip',
        chooseOk
          ? `arrow+number dono ne ${expectedSecond} choose kiya; q/Enter-skip par kuch install nahi`
          : `arrow=${arrowPick.chosen} cancel=${arrowCancel.chosen} noColor=${arrowNoColor.chosen} number=${numberPick.chosen} skip=${numberSkip.chosen} expected=${expectedSecond}`
      );
    } catch (err) {
      report(false, '(n4/n5) interactive search unit tests', err.stack || err.message);
    }
  }

  return finish();
}

async function checksumMismatchTest(index) {
  const label = '(j) checksum mismatch (lib/install.js direct, fake index) errors, no partial install';
  const installPath = path.join(ROOT, 'lib', 'install.js');

  if (!fs.existsSync(installPath)) {
    report(false, label, `Missing: ${installPath} — install worker ka code abhi aaya nahi?`);
    return;
  }

  const realEntry = findEntry(index, 'rattle-json');
  if (!realEntry) {
    report(false, label, 'rattle-json entry index.json me nahi mila — fake index ban nahi sakta.');
    return;
  }

  // Build a fake index in the SAME shape as the real index.json, with the
  // rattle-json sha256 corrupted (all zeros — valid hex, wrong hash).
  const fakeEntry = { ...realEntry };
  const shaKey = ['sha256', 'sha', 'checksum', 'integrity'].find((k) => fakeEntry[k]) || 'sha256';
  fakeEntry[shaKey] = '0'.repeat(64);

  let fakeIndex;
  if (Array.isArray(index)) {
    fakeIndex = [fakeEntry];
  } else if (Array.isArray(index.packages)) {
    fakeIndex = { ...index, packages: [fakeEntry] };
  } else if (index.packages && typeof index.packages === 'object') {
    fakeIndex = { ...index, packages: { 'rattle-json': fakeEntry } };
  } else {
    fakeIndex = { packages: [fakeEntry] };
  }

  let mod;
  try {
    mod = require(installPath);
  } catch (err) {
    report(false, label, `require(lib/install.js) failed: ${err.message}`);
    return;
  }

  const fn =
    (mod && mod.installPackages) ||
    (mod && mod.installPackage) ||
    (mod && mod.install) ||
    (mod && mod.default && mod.default.installPackages) ||
    (mod && mod.default && mod.default.installPackage) ||
    (mod && mod.default && mod.default.install) ||
    (typeof mod === 'function' ? mod : null);

  if (typeof fn !== 'function') {
    report(false, label,
      'lib/install.js me installPackages/installPackage/install function nahi mila. ' +
      `Exports mile: ${mod ? Object.keys(mod).join(', ') || typeof mod : String(mod)}. ` +
      'Coordinator: install worker se exact export naam confirm karke is test ko update karo.');
    return;
  }

  // The exact calling convention is the install worker's choice; try the
  // plausible signatures. A checksum/hash error = PASS. A call that
  // "succeeds" AND writes files = real FAIL (checksum not verified).
  // A call that no-ops (wrong signature, nothing written) is inconclusive
  // and the next signature is tried.
  const attempts = [
    ['installPackages(fakeIndex, ["rattle-json"], { target, force })',
      () => fn(fakeIndex, ['rattle-json'], { target: CHECKSUM_TARGET, force: false })],
    ['installPackages(["rattle-json"], { index: fakeIndex, target, force })',
      () => fn(['rattle-json'], { index: fakeIndex, target: CHECKSUM_TARGET, force: false })],
    ['installPackages({ index: fakeIndex, packages: ["rattle-json"], target, force })',
      () => fn({ index: fakeIndex, packages: ['rattle-json'], target: CHECKSUM_TARGET, force: false })],
    ['installPackages("rattle-json", { index: fakeIndex, target, force })',
      () => fn('rattle-json', { index: fakeIndex, target: CHECKSUM_TARGET, force: false })],
    ['installPackages(fakeIndex, "rattle-json", target)',
      () => fn(fakeIndex, 'rattle-json', CHECKSUM_TARGET)],
  ];

  const notes = [];
  for (const [signature, call] of attempts) {
    removeDir(CHECKSUM_TARGET);
    try {
      await call();
    } catch (err) {
      const message = String((err && err.message) || err);
      if (/sha256|checksum|hash|mismatch|integrity/i.test(message)) {
        const clean = installedDir(CHECKSUM_TARGET, 'rattle-json') === null ||
          dirIsEmptyOrMissing(installedDir(CHECKSUM_TARGET, 'rattle-json'));
        report(clean, label,
          `signature: ${signature}\nchecksum error (expected): ${message}\n` +
          `partial install check — target saaf: ${clean}`);
        return;
      }
      notes.push(`${signature} -> threw (non-checksum): ${message}`);
      continue;
    }
    // No throw: did it actually install despite the bad checksum?
    const dir = installedDir(CHECKSUM_TARGET, 'rattle-json');
    if (dir && !dirIsEmptyOrMissing(dir)) {
      report(false, label,
        `signature: ${signature}\n` +
        `GALAT sha256 ke bawjud install ho gaya aur files likh gayi: ${dir}\n` +
        'Checksum verification kaam nahi kar raha — ye asal bug hai.');
      return;
    }
    notes.push(`${signature} -> returned without error, nothing written (signature shayad galat)`);
  }

  report(false, label,
    'Koi bhi signature checksum error tak nahi pahuncha. Attempts:\n' +
    notes.join('\n') +
    '\nCoordinator: lib/install.js ka asal export + signature confirm karke is test ki attempts list update karo. ' +
    '(--index https-only hai, isliye CLI se local corrupted index test karna SSRF rule se takrata hai — direct lib call hi sahi rasta hai.)');
}

function finish() {
  console.log('');
  console.log(`Summary: ${passed} passed, ${failed} failed, ${passed + failed} total`);
  if (failed > 0) {
    console.log(`Failed: ${failures.join(' | ')}`);
    console.log(`Targets kept for debugging: ${TARGET}, ${BAD_TARGET}, ${CHECKSUM_TARGET}, ${LAVALINK_TARGET}`);
    process.exitCode = 1;
  } else {
    removeDir(TARGET);
    removeDir(BAD_TARGET);
    removeDir(CHECKSUM_TARGET);
    removeDir(LAVALINK_TARGET);
    console.log('All tests passed. Temporary targets cleaned up.');
    process.exitCode = 0;
  }
}

main().catch((err) => {
  console.error(`FATAL: test script crashed: ${(err && err.stack) || err}`);
  process.exitCode = 1;
});
