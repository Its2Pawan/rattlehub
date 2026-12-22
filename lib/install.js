'use strict';
/**
 * RattleHub registry — INSTALL command (worker 3/5).
 *
 * installPackages(index, names, { target, force })
 *
 * - Index me package dhundho; saare naam PEHLE validate hote hain,
 *   aadha install kabhi nahi hota.
 * - Download: GitHub codeload tarball (sirf https, host allowlist:
 *   github.com / codeload.github.com — SSRF guard).
 * - Extract: zero-deps. Node zlib gunzip + khud ka minimal ustar parser.
 *   Symlink/hardlink/device entries REJECT, path traversal (../) REJECT.
 * - Checksum verify (worker 1 wala method, bilkul waisa hi):
 *   package folder ke saare files recursive, sorted relative paths
 *   (.git / node_modules / __pycache__ exclude), har file ke liye
 *   "<relpath>\0<file-sha256-hex>\n", in lines ko jod kar sha256.
 *   Mismatch par temp delete, target me kuch nahi jata.
 * - Install par KOI code execute nahi hota — sirf files copy hoti hain,
 *   files ko executable bit nahi milta (0644), dirs 0755.
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { createSpinner, isAnimated, formatSuccess } = require('./spinner');

const ALLOWED_HOSTS = new Set(['github.com', 'codeload.github.com']);
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024; // 50 MB tar.gz
const MAX_EXTRACTED_BYTES = 200 * 1024 * 1024; // 200 MB gunzipped
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_ENTRIES = 20000;
const EXCLUDED_DIRS = new Set(['.git', 'node_modules', '__pycache__']);

/* ------------------------------------------------------------------ */
/* Index helpers                                                       */
/* ------------------------------------------------------------------ */

function indexPackages(index) {
  if (Array.isArray(index)) return index;
  if (index && Array.isArray(index.packages)) return index.packages;
  if (index && typeof index === 'object') {
    // { "rattle-json": { version: ..., ... }, ... } map form
    return Object.entries(index)
      .filter(([, v]) => v && typeof v === 'object')
      .map(([name, v]) => ({ name, ...v }));
  }
  throw new Error('Invalid index: expected an array or { packages: [...] }.');
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[m][n];
}

function similarNames(name, allNames) {
  const lower = name.toLowerCase();
  return allNames
    .map((n) => ({ n, d: levenshtein(lower, n.toLowerCase()) }))
    .filter(({ n, d }) =>
      d <= Math.max(2, Math.floor(name.length / 3)) ||
      n.toLowerCase().includes(lower) ||
      lower.includes(n.toLowerCase()))
    .sort((a, b) => a.d - b.d)
    .slice(0, 5)
    .map(({ n }) => n);
}

/* ------------------------------------------------------------------ */
/* SSRF guard + download                                               */
/* ------------------------------------------------------------------ */

function assertAllowedUrl(urlString) {
  let url;
  try {
    url = new URL(urlString);
  } catch {
    throw new Error(`Invalid URL: ${urlString}`);
  }
  if (url.protocol !== 'https:') {
    throw new Error(`Refusing non-https URL: ${urlString}`);
  }
  if (!ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error(
      `Refusing download from non-allowlisted host "${url.hostname}" ` +
      `(allowed: ${[...ALLOWED_HOSTS].join(', ')}).`);
  }
  if (url.username || url.password) {
    throw new Error('Refusing URL with embedded credentials.');
  }
  return url;
}

function parseRepo(repoUrl) {
  const url = assertAllowedUrl(repoUrl);
  if (url.hostname !== 'github.com') {
    throw new Error(`Package repo must be on github.com, got: ${repoUrl}`);
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length !== 2) {
    throw new Error(`Cannot parse owner/repo from repo URL: ${repoUrl}`);
  }
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/, '');
  const safe = /^[A-Za-z0-9_.-]+$/;
  if (!safe.test(owner) || !safe.test(repo) || owner.includes('..') || repo.includes('..')) {
    throw new Error(`Unsafe owner/repo in repo URL: ${repoUrl}`);
  }
  return { owner, repo };
}

async function downloadTarball(pkg) {
  const { owner, repo } = parseRepo(pkg.repo);
  const ref = pkg.ref || pkg.branch || 'main';
  if (!/^[A-Za-z0-9_.\/-]+$/.test(ref) || ref.includes('..')) {
    throw new Error(`Unsafe git ref for ${pkg.name}: ${ref}`);
  }
  let url = assertAllowedUrl(
    `https://codeload.github.com/${owner}/${repo}/tar.gz/refs/heads/${ref}`);

  for (let hop = 0; hop <= 5; hop++) {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(60_000),
      headers: { 'user-agent': 'rattle-registry-install' },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error(`Redirect without Location from ${url}`);
      // Har redirect hop dobara allowlist se guzarta hai.
      url = assertAllowedUrl(new URL(location, url).toString());
      continue;
    }
    if (!res.ok) {
      throw new Error(
        `Download failed for ${pkg.name}: HTTP ${res.status} from ${url}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_DOWNLOAD_BYTES) {
      throw new Error(`Tarball for ${pkg.name} too large (${buf.length} bytes).`);
    }
    return buf;
  }
  throw new Error(`Too many redirects downloading ${pkg.name}.`);
}

/* ------------------------------------------------------------------ */
/* Minimal ustar parser (zero-deps)                                    */
/* ------------------------------------------------------------------ */

function readString(block, offset, length) {
  const slice = block.subarray(offset, offset + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end === -1 ? length : end).toString('utf8');
}

function readOctal(block, offset, length) {
  // GNU base-256 encoding (high bit set) bhi handle karo.
  if (block[offset] & 0x80) {
    let value = block[offset] & 0x7f;
    for (let i = offset + 1; i < offset + length; i++) {
      value = value * 256 + block[i];
    }
    return value;
  }
  const text = readString(block, offset, length).trim();
  if (text === '') return 0;
  const value = parseInt(text, 8);
  if (Number.isNaN(value)) throw new Error(`Bad octal field in tar header: "${text}"`);
  return value;
}

function parsePaxRecords(data) {
  const records = {};
  let i = 0;
  while (i < data.length) {
    const space = data.indexOf(0x20, i);
    if (space === -1) break;
    const len = parseInt(data.subarray(i, space).toString('ascii'), 10);
    if (!len || i + len > data.length) break;
    const record = data.subarray(space + 1, i + len - 1).toString('utf8'); // trailing \n hatao
    const eq = record.indexOf('=');
    if (eq > 0) records[record.slice(0, eq)] = record.slice(eq + 1);
    i += len;
  }
  return records;
}

/**
 * Tar buffer parse karke entries deta hai: [{ name, type, data }]
 * type: 'file' | 'dir'. Symlink/hardlink/device/fifo REJECT.
 * Path traversal yahan bhi reject, extract par bhi (defence in depth).
 */
function parseTar(buffer) {
  const entries = [];
  let offset = 0;
  let paxPath = null;   // agle entry ke liye pax 'path' override
  let gnuLongName = null;

  while (offset + 512 <= buffer.length) {
    const block = buffer.subarray(offset, offset + 512);
    if (block.every((b) => b === 0)) break; // end-of-archive blocks

    let name = readString(block, 0, 100);
    const prefix = readString(block, 345, 155);
    if (prefix) name = `${prefix}/${name}`;
    const size = readOctal(block, 124, 12);
    const typeflag = String.fromCharCode(block[156] || 0x30);
    const dataStart = offset + 512;
    const data = buffer.subarray(dataStart, dataStart + size);
    if (data.length < size) throw new Error('Truncated tar archive.');

    if (paxPath) { name = paxPath; paxPath = null; }
    if (gnuLongName) { name = gnuLongName; gnuLongName = null; }

    switch (typeflag) {
      case '0':
      case '\0':
        assertSafeTarPath(name);
        if (size > MAX_FILE_BYTES) {
          throw new Error(`File too large in tarball: ${name} (${size} bytes)`);
        }
        entries.push({ name, type: 'file', data: Buffer.from(data) });
        break;
      case '5':
        assertSafeTarPath(name);
        entries.push({ name, type: 'dir', data: null });
        break;
      case 'x': { // pax extended header (GitHub tarballs use karte hain)
        const records = parsePaxRecords(data);
        if (records.path) paxPath = records.path;
        if (records.linkpath) {
          throw new Error('Refusing tar entry with pax linkpath (link attack guard).');
        }
        break;
      }
      case 'g': // pax global header — ignore
        break;
      case 'L': // GNU longname
        gnuLongName = data.toString('utf8').replace(/\0.*$/s, '');
        break;
      case '1':
      case '2':
        throw new Error(
          `Refusing ${typeflag === '1' ? 'hardlink' : 'symlink'} entry in tarball: ${name}`);
      default:
        throw new Error(
          `Refusing unsupported tar entry type "${typeflag}" for: ${name}`);
    }

    if (entries.length > MAX_ENTRIES) {
      throw new Error(`Tarball has too many entries (> ${MAX_ENTRIES}).`);
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return entries;
}

function assertSafeTarPath(name) {
  if (!name || name.includes('\0')) {
    throw new Error(`Unsafe empty/NUL path in tarball.`);
  }
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.includes('\\')) {
    throw new Error(`Refusing absolute/backslash path in tarball: ${name}`);
  }
  const segments = name.split('/');
  if (segments.some((s) => s === '..')) {
    throw new Error(`Refusing path traversal in tarball: ${name}`);
  }
}

/**
 * Tar entry ka package ke andar wala path, ya null agar entry package
 * path ke bahar hai. GitHub tarball ka pehla segment "<repo>-<branch>/"
 * hota hai — strip hota hai.
 */
function innerPathFor(entry, prefix) {
  const slash = entry.name.indexOf('/');
  if (slash === -1) return null; // top-level file/dir, package ke bahar
  const rel = entry.name.slice(slash + 1); // "<repo>-main/" strip
  if (!rel) return null;
  if (prefix && !rel.startsWith(prefix)) return null;
  const inner = prefix ? rel.slice(prefix.length) : rel;
  return inner || null;
}

/**
 * Tar.gz buffer se sirf package path ke andar ki files destDir me nikalo.
 * onProgress(doneFiles, totalFiles) har file likhne ke baad bulta hai
 * (progress bar ke liye; plain mode me spinner use ignore karta hai).
 * Return: nikali gayi files ki count.
 */
async function extractPackage(tarGzBuffer, packagePath, destDir, onProgress) {
  let tarBuffer;
  try {
    tarBuffer = zlib.gunzipSync(tarGzBuffer, { maxOutputLength: MAX_EXTRACTED_BYTES });
  } catch (err) {
    throw new Error(`Failed to gunzip tarball: ${err.message}`);
  }
  const entries = parseTar(tarBuffer);

  const wanted = (packagePath || '.').replace(/^\.\//, '').replace(/\/$/, '');
  const prefix = wanted === '.' || wanted === '' ? '' : `${wanted}/`;
  if (prefix && (prefix.includes('..') || prefix.startsWith('/'))) {
    throw new Error(`Unsafe package path in index: ${packagePath}`);
  }

  const totalFiles = entries.filter(
    (entry) => entry.type === 'file' && innerPathFor(entry, prefix) !== null
  ).length;
  let fileCount = 0;
  const destRoot = path.resolve(destDir);
  for (const entry of entries) {
    const inner = innerPathFor(entry, prefix);
    if (inner === null) continue;

    assertSafeTarPath(inner);
    const dest = path.resolve(destRoot, inner);
    if (dest !== destRoot && !dest.startsWith(destRoot + path.sep)) {
      throw new Error(`Refusing path traversal in tarball: ${entry.name}`);
    }

    if (entry.type === 'dir') {
      await fsp.mkdir(dest, { recursive: true, mode: 0o755 });
    } else {
      await fsp.mkdir(path.dirname(dest), { recursive: true, mode: 0o755 });
      // 0644 — executable bit jaan-bujh kar nahi diya jata.
      await fsp.writeFile(dest, entry.data, { mode: 0o644 });
      fileCount++;
      if (typeof onProgress === 'function') onProgress(fileCount, totalFiles);
    }
  }
  if (fileCount === 0) {
    throw new Error(
      `No files found under path "${packagePath}" in the downloaded tarball.`);
  }
  return fileCount;
}

/* ------------------------------------------------------------------ */
/* Checksum (worker 1 wala method — bilkul waisa hi)                   */
/* ------------------------------------------------------------------ */

async function listFilesRecursive(root) {
  const out = [];
  async function walk(dir, relBase) {
    const items = await fsp.readdir(dir, { withFileTypes: true });
    for (const item of items) {
      if (item.isDirectory() && EXCLUDED_DIRS.has(item.name)) continue;
      const rel = relBase ? `${relBase}/${item.name}` : item.name;
      if (item.isDirectory()) {
        await walk(path.join(dir, item.name), rel);
      } else if (item.isFile()) {
        out.push(rel);
      } else {
        throw new Error(`Refusing non-regular file in package: ${rel}`);
      }
    }
  }
  await walk(root, '');
  return out.sort();
}

async function computePackageHash(root, onProgress) {
  const files = await listFilesRecursive(root);
  const lines = [];
  for (const [i, rel] of files.entries()) {
    const data = await fsp.readFile(path.join(root, rel));
    const fileHash = crypto.createHash('sha256').update(data).digest('hex');
    lines.push(`${rel}\0${fileHash}\n`);
    if (typeof onProgress === 'function') onProgress(i + 1, files.length);
  }
  return {
    hash: crypto.createHash('sha256').update(lines.join(''), 'utf8').digest('hex'),
    files,
  };
}

/* ------------------------------------------------------------------ */
/* installPackages                                                     */
/* ------------------------------------------------------------------ */

async function installPackages(index, names, options = {}) {
  const target = path.resolve(options.target || './rattle-libraries');
  const force = Boolean(options.force);

  if (!Array.isArray(names) || names.length === 0) {
    throw new Error('No package names given to install.');
  }
  const packages = indexPackages(index);
  const byName = new Map(packages.map((p) => [p.name, p]));

  // 1) Saare naam PEHLE validate — aadha install nahi.
  const selected = [];
  for (const name of names) {
    if (!/^[A-Za-z0-9_.-]+$/.test(name) || name.includes('..')) {
      throw new Error(`Unsafe package name: "${name}"`);
    }
    const pkg = byName.get(name);
    if (!pkg) {
      const hints = similarNames(name, [...byName.keys()]);
      throw new Error(
        `Package not found in index: "${name}"` +
        (hints.length ? `. Did you mean: ${hints.join(', ')}?` : '.'));
    }
    if (!pkg.repo || !pkg.sha256) {
      throw new Error(`Index entry for "${name}" is missing repo/sha256.`);
    }
    selected.push(pkg);
  }

  // 2) Destination pehle check — download se pehle hi fail ho jaye.
  for (const pkg of selected) {
    const dest = path.join(target, pkg.name);
    if (fs.existsSync(dest) && !force) {
      throw new Error(
        `Already installed: ${dest} (use --force to overwrite).`);
    }
  }

  // 3) Sab download + extract + verify temp me. Ek bhi fail = kuch install nahi.
  // Spinner stderr par hai: TTY par animation, pipe/NO_COLOR par plain
  // stage lines. Stdout ki summary line dono mode me pehle jaisi hai
  // (animated mode me bas green ✓ judta hai).
  const spinner = createSpinner('', {
    stream: options.stderr || process.stderr,
    env: options.env || process.env,
  });
  const staged = [];
  try {
    for (const pkg of selected) {
      const label = `${pkg.name}@${pkg.version || 'unknown'}`;
      spinner.start(`Downloading… ${label}`);
      const tarGz = await downloadTarball(pkg);
      const tmpDir = await fsp.mkdtemp(
        path.join(os.tmpdir(), `rattle-install-${pkg.name}-`));
      staged.push({ pkg, tmpDir, fileCount: 0 });
      spinner.update(`Extracting files… ${label}`);
      const fileCount = await extractPackage(
        tarGz, pkg.path || '.', tmpDir,
        (done, total) => spinner.setProgress(done, total, `Extracting files… ${label}`));
      staged[staged.length - 1].fileCount = fileCount;

      spinner.update(`Verifying checksum… ${label}`);
      const { hash } = await computePackageHash(
        tmpDir,
        (done, total) => spinner.setProgress(done, total, `Verifying checksum… ${label}`));
      if (hash.toLowerCase() !== String(pkg.sha256).toLowerCase()) {
        throw new Error(
          `Checksum mismatch for ${pkg.name}@${pkg.version || '?'}: ` +
          `index says ${pkg.sha256}, downloaded package hashes to ${hash}. ` +
          `Nothing was installed.`);
      }
    }

    // 4) Sab verified — ab target me copy (rename staging se, atomic-ish).
    await fsp.mkdir(target, { recursive: true });
    const summaryLines = [];
    for (const { pkg, tmpDir, fileCount } of staged) {
      const dest = path.join(target, pkg.name);
      const staging = path.join(
        target, `.rattle-staging-${pkg.name}-${crypto.randomBytes(4).toString('hex')}`);
      await fsp.cp(tmpDir, staging, { recursive: true });
      if (fs.existsSync(dest)) {
        await fsp.rm(dest, { recursive: true, force: true }); // sirf --force par yahan aate hain
      }
      await fsp.rename(staging, dest);
      summaryLines.push(
        `Installed ${pkg.name}@${pkg.version || 'unknown'} ` +
        `(${fileCount} files) -> ${dest}`);
    }
    const summary = summaryLines.join('\n');
    spinner.stop();
    // Green ✓ sirf tab jab stdout asal TTY ho aur NO_COLOR na ho;
    // pipe/NO_COLOR par purani plain summary line bilkul waisi hi.
    const stdoutAnimated = isAnimated(process.stdout, options.env || process.env);
    console.log(
      summaryLines.map((line) => formatSuccess(line, stdoutAnimated)).join('\n'));
    return summary;
  } catch (err) {
    // Animated line saaf karo taaki CLI ki Error: line ghumte frame
    // ke peeche na chipke. Plain mode me ye kuch nahi chhapta.
    spinner.fail();
    throw err;
  } finally {
    for (const { tmpDir } of staged) {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

module.exports = {
  installPackages,
  // Self-test / dusre workers ke liye:
  _internal: {
    parseTar,
    extractPackage,
    computePackageHash,
    assertAllowedUrl,
    parseRepo,
    similarNames,
  },
};
