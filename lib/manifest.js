'use strict';

/**
 * RattleHub package manifest reader / validator / template.
 *
 * A package folder describes itself either with a dedicated
 * `rattlehub.json` file or with fields in `package.json` (a nested
 * `"rattlehub"` object wins over top-level fields). This module reads
 * whichever is present and returns one normalized manifest object with
 * the same field names and defaults the registry index uses
 * (see index.json / lib/publish.js):
 *
 *   name, version, description, author, repo, path,
 *   keywords (array), tests (number), status, license
 *
 * Zero dependencies, Node >= 18.
 */

const fs = require('fs');
const path = require('path');

const MANIFEST_FILE = 'rattlehub.json';
const PACKAGE_FILE = 'package.json';

const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// Semver core with optional prerelease / build metadata.
const VERSION_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
const REPO_SHORTHAND_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const VALID_STATUSES = ['tested', 'design-only'];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fail(source, message) {
  throw new Error(`${source}: ${message}`);
}

/** Read + parse a JSON file, with a clear error naming the file. */
function readJsonFile(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    throw new Error(`Cannot read ${filePath}: ${err.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid JSON in ${filePath}: ${err.message}`);
  }
}

function normalizeKeywords(value, source) {
  if (value === undefined || value === null) return [];
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  if (Array.isArray(value)) {
    return value.map((item, index) => {
      if (typeof item !== 'string') {
        fail(source, `keywords[${index}] must be a string, got ${typeof item}`);
      }
      return item.trim();
    }).filter((item) => item.length > 0);
  }
  fail(source, `keywords must be an array or comma-separated string, got ${typeof value}`);
  return []; // unreachable, keeps linters quiet
}

function normalizeRepo(value, source) {
  if (value === undefined || value === null) return '';
  // package.json style: "repository": { "type": "git", "url": "..." }
  if (isPlainObject(value)) {
    if (typeof value.url !== 'string') {
      fail(source, 'repo/repository object must have a string "url"');
    }
    value = value.url;
  }
  if (typeof value !== 'string') {
    fail(source, `repo must be a string, got ${typeof value}`);
  }
  let repo = value.trim();
  if (repo.startsWith('git+')) repo = repo.slice('git+'.length);
  if (repo.endsWith('.git')) repo = repo.slice(0, -'.git'.length);
  if (REPO_SHORTHAND_PATTERN.test(repo)) {
    return `https://github.com/${repo}`;
  }
  return repo;
}

function normalizeAuthor(value, source) {
  if (value === undefined || value === null) return '';
  // package.json style: "author": { "name": "...", "email": "..." }
  if (isPlainObject(value)) {
    if (typeof value.name !== 'string') {
      fail(source, 'author object must have a string "name"');
    }
    return value.name.trim();
  }
  if (typeof value !== 'string') {
    fail(source, `author must be a string, got ${typeof value}`);
  }
  return value.trim();
}

function normalizeTests(value, source) {
  if (value === undefined || value === null) return 0;
  const num = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof num !== 'number' || !Number.isInteger(num) || num < 0) {
    fail(source, `tests must be a non-negative integer, got ${JSON.stringify(value)}`);
  }
  return num;
}

function optionalString(value, field, source, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string') {
    fail(source, `${field} must be a string, got ${typeof value}`);
  }
  return value.trim();
}

/**
 * Validate + normalize a raw manifest-shaped object.
 * `source` is a human label (file path or "manifestTemplate overrides")
 * used in error messages.
 */
function normalizeManifest(raw, source) {
  if (!isPlainObject(raw)) {
    fail(source, 'manifest must be a JSON object');
  }

  const name = raw.name;
  if (typeof name !== 'string' || name.trim() === '') {
    fail(source, 'name is required and must be a non-empty string');
  }
  if (!NAME_PATTERN.test(name.trim())) {
    fail(
      source,
      `invalid name ${JSON.stringify(name)}: use lowercase letters, digits and single hyphens (e.g. "rattle-json")`
    );
  }

  const version = raw.version;
  if (typeof version !== 'string' || version.trim() === '') {
    fail(source, 'version is required and must be a non-empty string');
  }
  if (!VERSION_PATTERN.test(version.trim())) {
    fail(
      source,
      `invalid version ${JSON.stringify(version)}: expected semver like "0.1.0"`
    );
  }

  let status = 'tested';
  if (raw.status !== undefined && raw.status !== null) {
    if (typeof raw.status !== 'string' || !VALID_STATUSES.includes(raw.status.trim())) {
      fail(
        source,
        `invalid status ${JSON.stringify(raw.status)}: expected one of ${VALID_STATUSES.join(', ')}`
      );
    }
    status = raw.status.trim();
  }

  const pkgPath = optionalString(raw.path, 'path', source, '.');

  return {
    name: name.trim(),
    version: version.trim(),
    description: optionalString(raw.description, 'description', source, ''),
    author: normalizeAuthor(raw.author, source),
    repo: normalizeRepo(raw.repo !== undefined ? raw.repo : raw.repository, source),
    path: pkgPath === '' ? '.' : pkgPath,
    keywords: normalizeKeywords(raw.keywords, source),
    tests: normalizeTests(raw.tests, source),
    status,
    license: optionalString(raw.license, 'license', source, 'MIT') || 'MIT',
  };
}

/**
 * Read the manifest for a package folder.
 *
 * Preference order:
 *   1. `rattlehub.json` in the folder.
 *   2. `package.json`: a nested `"rattlehub"` object overrides the
 *      top-level name/version/description/author/license/keywords/
 *      repository fields; without it, the top-level fields are used
 *      when the file has a name or version.
 *
 * Returns the normalized manifest, or null when neither file yields
 * one. Throws a clear Error on invalid JSON or invalid fields.
 */
function readManifest(folder) {
  if (typeof folder !== 'string' || folder === '') {
    throw new Error('readManifest(folder): folder must be a non-empty string path');
  }

  const manifestPath = path.join(folder, MANIFEST_FILE);
  if (fs.existsSync(manifestPath)) {
    return normalizeManifest(readJsonFile(manifestPath), manifestPath);
  }

  const packagePath = path.join(folder, PACKAGE_FILE);
  if (fs.existsSync(packagePath)) {
    const pkg = readJsonFile(packagePath);
    if (!isPlainObject(pkg)) {
      fail(packagePath, 'package.json must contain a JSON object');
    }
    const nested = isPlainObject(pkg.rattlehub) ? pkg.rattlehub : null;
    if (!nested && pkg.name === undefined && pkg.version === undefined) {
      return null;
    }
    const raw = {
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      author: pkg.author,
      repo: pkg.repository,
      keywords: pkg.keywords,
      license: pkg.license,
      ...(nested || {}),
    };
    return normalizeManifest(raw, packagePath);
  }

  return null;
}

/**
 * Check that a folder has the files a RattleHub package needs.
 * Returns { ok, errors, warnings } — never throws for a missing
 * folder or missing files; those come back as errors.
 */
function validatePackageFolder(folder) {
  const errors = [];
  const warnings = [];

  if (typeof folder !== 'string' || folder === '') {
    return { ok: false, errors: ['folder must be a non-empty string path'], warnings };
  }

  let stat = null;
  try {
    stat = fs.statSync(folder);
  } catch {
    stat = null;
  }
  if (!stat) {
    return { ok: false, errors: [`folder does not exist: ${folder}`], warnings };
  }
  if (!stat.isDirectory()) {
    return { ok: false, errors: [`folder is not a directory: ${folder}`], warnings };
  }

  const requiredFiles = [
    ['src/lib.rs', 'missing src/lib.rs (package source entry point)'],
    ['BUILD.bazel', 'missing BUILD.bazel (Bazel build file)'],
    ['README.md', 'missing README.md (package documentation)'],
  ];
  for (const [relative, message] of requiredFiles) {
    if (!fs.existsSync(path.join(folder, relative))) {
      errors.push(message);
    }
  }

  const examplesPath = path.join(folder, 'examples');
  let examplesIsDir = false;
  try {
    examplesIsDir = fs.statSync(examplesPath).isDirectory();
  } catch {
    examplesIsDir = false;
  }
  if (!examplesIsDir) {
    warnings.push('no examples/ directory (recommended: add examples/basic.rs)');
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * A valid, placeholder-ish manifest object suitable for writing as
 * rattlehub.json. Overrides are normalized and validated the same way
 * as readManifest, so a bad name/version/status throws immediately.
 * Status defaults to "design-only": a fresh scaffold has not had its
 * tests run yet, so claiming "tested" would be dishonest.
 */
function manifestTemplate(overrides = {}) {
  if (!isPlainObject(overrides)) {
    throw new Error('manifestTemplate(overrides): overrides must be an object');
  }
  const raw = {
    name: 'rattle-example',
    version: '0.1.0',
    description: 'A Rattle package (edit this description)',
    author: '',
    repo: '',
    path: '.',
    keywords: [],
    tests: 0,
    status: 'design-only',
    license: 'MIT',
    ...overrides,
  };
  return normalizeManifest(raw, 'manifestTemplate overrides');
}

module.exports = {
  MANIFEST_FILE,
  readManifest,
  validatePackageFolder,
  manifestTemplate,
};
