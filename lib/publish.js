'use strict';

/**
 * RattleHub publish helper.
 *
 * Builds one registry index entry from command-line style arguments and
 * prints it together with pull-request instructions. It never commits,
 * pushes, or opens a PR by itself — a human reviews and submits the entry.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const USAGE = [
  'Usage:',
  '  publish --name <name> --version <x.y.z> --description <text>',
  '          --author <author> --repo <https://github.com/owner/repo>',
  '          [--path <subdir>] [--keywords <a,b,c>] [--tests <count>]',
  '          [--status tested|design-only] [--license <license>]',
  '          [--folder <local-folder>] [--checksum <sha256-hex>]',
  '',
  'Required: --name, --version, --description, --author, --repo',
  'Defaults: --path "."  --keywords ""  --tests 0',
  '          --status tested  --license MIT',
  '',
  'With --folder, the checksum is computed from that local folder',
  '(see docs/CHECKSUM.md). Without it, pass --checksum or fill the',
  'checksum in before opening the pull request.',
  '',
  'Example:',
  '  publish --name rattle-json --version 0.1.0 \\',
  '    --description "JSON parser and serializer for Rattle" \\',
  '    --author Its2Pawan \\',
  '    --repo https://github.com/Its2Pawan/rattle-libraries \\',
  '    --path rattle-json --keywords json,parser \\',
  '    --tests 28 --status tested --license MIT \\',
  '    --folder ./rattle-json',
].join('\n');

const KNOWN_FLAGS = new Set([
  'name',
  'version',
  'description',
  'author',
  'repo',
  'path',
  'keywords',
  'tests',
  'status',
  'license',
  'folder',
  'checksum',
  'sha256',
]);

const EXCLUDED_DIRS = new Set(['.git', 'node_modules', '__pycache__']);

function usageError(message) {
  const err = new Error(`${message}\n\n${USAGE}`);
  err.code = 'EPUBLISHUSAGE';
  return err;
}

/**
 * Accept either CLI-style args (['--name', 'x', '--version=0.1.0']) or a
 * plain object ({ name: 'x', version: '0.1.0' }) and return a plain object.
 */
function parseArgs(args) {
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    const out = {};
    for (const [key, value] of Object.entries(args)) {
      if (!KNOWN_FLAGS.has(key)) {
        throw usageError(`Unknown option: ${key}`);
      }
      out[key] = value;
    }
    return out;
  }

  if (!Array.isArray(args)) {
    throw usageError('publish expects an array of --flag value arguments.');
  }

  const out = {};
  for (let i = 0; i < args.length; i += 1) {
    const token = String(args[i]);
    if (!token.startsWith('--')) {
      throw usageError(`Unexpected argument: ${token}`);
    }
    const eq = token.indexOf('=');
    const key = eq === -1 ? token.slice(2) : token.slice(2, eq);
    if (!KNOWN_FLAGS.has(key)) {
      throw usageError(`Unknown option: --${key}`);
    }
    let value;
    if (eq !== -1) {
      value = token.slice(eq + 1);
    } else {
      if (i + 1 >= args.length || String(args[i + 1]).startsWith('--')) {
        throw usageError(`Missing value for --${key}`);
      }
      value = String(args[i + 1]);
      i += 1;
    }
    if (value === '') {
      throw usageError(`Empty value for --${key}`);
    }
    out[key] = value;
  }
  return out;
}

function requireField(opts, key) {
  const value = opts[key];
  if (value === undefined || value === null || String(value).trim() === '') {
    throw usageError(`Missing required option: --${key}`);
  }
  return String(value).trim();
}

/**
 * Directory checksum, exactly as documented in docs/CHECKSUM.md:
 * for every file, sorted by POSIX-style relative path, feed the line
 * "<relpath>\0<file-sha256-hex>\n" into one SHA-256 and return its hex.
 * .git, node_modules and __pycache__ are excluded. Symlinks are not
 * followed.
 */
function computeChecksum(folder) {
  const root = path.resolve(String(folder));
  let stat;
  try {
    stat = fs.statSync(root);
  } catch {
    throw usageError(`--folder does not exist: ${folder}`);
  }
  if (!stat.isDirectory()) {
    throw usageError(`--folder is not a directory: ${folder}`);
  }

  const relPaths = [];
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRS.has(entry.name)) walk(full);
      } else if (entry.isFile()) {
        relPaths.push(path.relative(root, full).split(path.sep).join('/'));
      }
    }
  };
  walk(root);
  relPaths.sort();

  const hash = crypto.createHash('sha256');
  for (const rel of relPaths) {
    const fileHash = crypto
      .createHash('sha256')
      .update(fs.readFileSync(path.join(root, ...rel.split('/'))))
      .digest('hex');
    hash.update(`${rel}\0${fileHash}\n`, 'utf8');
  }
  return hash.digest('hex');
}

function validateAndBuild(opts) {
  const name = requireField(opts, 'name');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) {
    throw usageError(
      `Invalid --name "${name}": use lowercase letters, digits and single hyphens (e.g. rattle-json).`
    );
  }

  const version = requireField(opts, 'version');
  if (
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(
      version
    )
  ) {
    throw usageError(
      `Invalid --version "${version}": use semver like 0.1.0 or 1.2.3-beta.1.`
    );
  }

  const description = requireField(opts, 'description');
  const author = requireField(opts, 'author');

  const repo = requireField(opts, 'repo').replace(/\.git$/, '').replace(/\/+$/, '');
  if (!/^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/[A-Za-z0-9._-]+$/.test(repo)) {
    throw usageError(
      `Invalid --repo "${repo}": only https://github.com/<owner>/<repo> URLs are allowed.`
    );
  }

  const entryPath =
    opts.path === undefined || String(opts.path).trim() === ''
      ? '.'
      : String(opts.path).trim();
  if (
    entryPath.startsWith('/') ||
    entryPath.includes('\\') ||
    entryPath.split('/').includes('..')
  ) {
    throw usageError(
      `Invalid --path "${entryPath}": use a relative subfolder inside the repo (no "..", no absolute paths).`
    );
  }

  let keywords = [];
  if (opts.keywords !== undefined && String(opts.keywords).trim() !== '') {
    const raw = Array.isArray(opts.keywords)
      ? opts.keywords
      : String(opts.keywords).split(',');
    keywords = [...new Set(raw.map((k) => String(k).trim().toLowerCase()).filter(Boolean))];
    for (const keyword of keywords) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(keyword)) {
        throw usageError(
          `Invalid keyword "${keyword}": use lowercase letters, digits and hyphens, comma-separated.`
        );
      }
    }
  }

  let tests = 0;
  if (opts.tests !== undefined && String(opts.tests).trim() !== '') {
    if (!/^\d+$/.test(String(opts.tests).trim())) {
      throw usageError(`Invalid --tests "${opts.tests}": use a whole number, e.g. 28.`);
    }
    tests = Number.parseInt(String(opts.tests).trim(), 10);
  }

  const status =
    opts.status === undefined || String(opts.status).trim() === ''
      ? 'tested'
      : String(opts.status).trim();
  if (status !== 'tested' && status !== 'design-only') {
    throw usageError(`Invalid --status "${status}": use "tested" or "design-only".`);
  }

  const license =
    opts.license === undefined || String(opts.license).trim() === ''
      ? 'MIT'
      : String(opts.license).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9.+-]*$/.test(license)) {
    throw usageError(`Invalid --license "${license}": use an SPDX-style id like MIT or Apache-2.0.`);
  }

  let checksum = null;
  const givenChecksum = opts.checksum !== undefined ? opts.checksum : opts.sha256;
  if (opts.folder !== undefined && String(opts.folder).trim() !== '') {
    checksum = computeChecksum(opts.folder);
  } else if (givenChecksum !== undefined && String(givenChecksum).trim() !== '') {
    checksum = String(givenChecksum).trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(checksum)) {
      throw usageError('Invalid --checksum: use a 64-character lowercase SHA-256 hex string.');
    }
  }

  return {
    name,
    version,
    description,
    author,
    repo,
    path: entryPath,
    keywords,
    tests,
    status,
    license,
    sha256: checksum,
    install: {
      npx: `npx -y github:Its2Pawan/rattle-registry install ${name}`,
    },
  };
}

/** Build (and validate) one index entry object from publish arguments. */
function buildEntry(args) {
  return validateAndBuild(parseArgs(args));
}

function prInstructions(entry) {
  const lines = [
    'Next steps (this command does not commit or push anything):',
    '',
    '  1. Fork https://github.com/Its2Pawan/rattle-registry on GitHub.',
    '  2. In your fork, add the entry above to the "packages" list in',
    '     index.json (keep the JSON valid and the list sorted by name).',
  ];
  if (!entry.sha256) {
    lines.push(
      '  3. Fill in "sha256" first: run publish again with',
      '     --folder <local copy of the package> so it is computed for you,',
      '     or compute it as described in docs/CHECKSUM.md.'
    );
  } else {
    lines.push(
      '  3. Double-check the checksum matches the published folder',
      '     (method: docs/CHECKSUM.md).'
    );
  }
  lines.push(
    '  4. Commit that one change and open a pull request against',
    '     Its2Pawan/rattle-registry describing the package.',
    '',
    'The entry is only listed after the pull request is reviewed and merged.'
  );
  return lines.join('\n');
}

/**
 * Validate publish arguments and return printable output: the pretty JSON
 * entry ready to paste into index.json, followed by PR instructions.
 * Throws an Error with usage text on invalid arguments.
 */
function publishEntry(args) {
  const entry = buildEntry(args);
  return [
    'Add this entry to index.json:',
    '',
    JSON.stringify(entry, null, 2),
    '',
    prInstructions(entry),
    '',
  ].join('\n');
}

module.exports = { publishEntry, buildEntry, computeChecksum, USAGE };
module.exports.default = publishEntry;
