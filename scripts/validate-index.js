'use strict';

/**
 * RattleHub index.json validator (zero dependencies, Node >= 18).
 *
 * Contributors fork the registry and add a package entry to index.json
 * via pull request. This script is the gate: it checks every entry so a
 * malformed one cannot merge. It runs in CI on every PR
 * (.github/workflows/validate.yml) and can be run locally before pushing:
 *
 *   node scripts/validate-index.js [path-to-index.json]
 *
 * The path argument is optional and defaults to ./index.json (falling
 * back to the index.json next to this script's parent folder, so it also
 * works when invoked from another directory).
 *
 * Exit code 0 = valid (prints a summary). Exit code 1 = invalid (prints
 * every problem found, one per line, naming the entry and field).
 *
 * Field set and formats mirror the real index.json entries and
 * lib/manifest.js: name, version, description, author, repo, path,
 * keywords, tests, status, license, sha256, install.
 * sha256 format: 64 lowercase hex chars (see docs/CHECKSUM.md).
 */

const fs = require('fs');
const path = require('path');

// rattle-<lowercase-hyphen>: starts with "rattle-", then lowercase
// letters/digits in single-hyphen-separated groups (e.g. rattle-json,
// rattle-discord-commands). No leading/trailing/double hyphens.
const NAME_PATTERN = /^rattle-[a-z0-9]+(-[a-z0-9]+)*$/;
// Semver core with optional prerelease / build metadata (same pattern
// lib/manifest.js uses).
const VERSION_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
// 64 lowercase hex characters (docs/CHECKSUM.md).
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
// https://github.com/<owner>/<repo> with optional trailing slash.
const REPO_PATTERN = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/;
// Same allowed values as lib/manifest.js VALID_STATUSES.
const VALID_STATUSES = ['tested', 'design-only'];

// Every field a real index.json entry carries.
const REQUIRED_FIELDS = [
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
  'sha256',
  'install',
];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function validateEntry(entry, index, errors, seenNames) {
  const label =
    isPlainObject(entry) && isNonEmptyString(entry.name)
      ? `packages[${index}] (${entry.name})`
      : `packages[${index}]`;

  if (!isPlainObject(entry)) {
    errors.push(`${label}: entry must be a JSON object`);
    return;
  }

  for (const field of REQUIRED_FIELDS) {
    if (entry[field] === undefined || entry[field] === null) {
      errors.push(`${label}: missing required field "${field}"`);
    }
  }

  // name: format + duplicates.
  if (entry.name !== undefined && entry.name !== null) {
    if (!isNonEmptyString(entry.name)) {
      errors.push(`${label}: "name" must be a non-empty string`);
    } else if (!NAME_PATTERN.test(entry.name)) {
      errors.push(
        `${label}: invalid name ${JSON.stringify(entry.name)}: ` +
          'expected "rattle-" followed by lowercase letters, digits and ' +
          'single hyphens (e.g. "rattle-json")'
      );
    } else if (seenNames.has(entry.name)) {
      errors.push(
        `${label}: duplicate package name ${JSON.stringify(entry.name)} ` +
          `(first seen at packages[${seenNames.get(entry.name)}])`
      );
    } else {
      seenNames.set(entry.name, index);
    }
  }

  // version: semver.
  if (entry.version !== undefined && entry.version !== null) {
    if (!isNonEmptyString(entry.version) || !VERSION_PATTERN.test(entry.version)) {
      errors.push(
        `${label}: invalid version ${JSON.stringify(entry.version)}: ` +
          'expected semver like "0.1.0"'
      );
    }
  }

  // description: non-empty.
  if (entry.description !== undefined && entry.description !== null) {
    if (!isNonEmptyString(entry.description)) {
      errors.push(`${label}: "description" must be a non-empty string`);
    }
  }

  // author / path / license: non-empty strings.
  for (const field of ['author', 'path', 'license']) {
    if (entry[field] !== undefined && entry[field] !== null) {
      if (!isNonEmptyString(entry[field])) {
        errors.push(`${label}: "${field}" must be a non-empty string`);
      }
    }
  }

  // repo: https GitHub URL.
  if (entry.repo !== undefined && entry.repo !== null) {
    if (!isNonEmptyString(entry.repo) || !REPO_PATTERN.test(entry.repo.trim())) {
      errors.push(
        `${label}: invalid repo ${JSON.stringify(entry.repo)}: ` +
          'expected an https GitHub URL like ' +
          '"https://github.com/<owner>/<repo>"'
      );
    }
  }

  // keywords: array of non-empty strings.
  if (entry.keywords !== undefined && entry.keywords !== null) {
    if (!Array.isArray(entry.keywords)) {
      errors.push(`${label}: "keywords" must be an array of strings`);
    } else {
      entry.keywords.forEach((keyword, i) => {
        if (!isNonEmptyString(keyword)) {
          errors.push(`${label}: keywords[${i}] must be a non-empty string`);
        }
      });
    }
  }

  // tests: number >= 0 (integer count).
  if (entry.tests !== undefined && entry.tests !== null) {
    if (
      typeof entry.tests !== 'number' ||
      !Number.isInteger(entry.tests) ||
      entry.tests < 0
    ) {
      errors.push(
        `${label}: "tests" must be a number >= 0, got ${JSON.stringify(entry.tests)}`
      );
    }
  }

  // status: allowed values only.
  if (entry.status !== undefined && entry.status !== null) {
    if (!VALID_STATUSES.includes(entry.status)) {
      errors.push(
        `${label}: invalid status ${JSON.stringify(entry.status)}: ` +
          `expected one of ${VALID_STATUSES.join(', ')}`
      );
    }
  }

  // sha256: 64 lowercase hex chars.
  if (entry.sha256 !== undefined && entry.sha256 !== null) {
    if (!isNonEmptyString(entry.sha256) || !SHA256_PATTERN.test(entry.sha256)) {
      errors.push(
        `${label}: invalid sha256 ${JSON.stringify(entry.sha256)}: ` +
          'expected 64 lowercase hex characters (see docs/CHECKSUM.md; ' +
          'generate with: node scripts/hash-package.js <package-folder>)'
      );
    }
  }

  // install: object with at least one non-empty string command
  // (real entries carry bazel / npx / pip).
  if (entry.install !== undefined && entry.install !== null) {
    if (!isPlainObject(entry.install)) {
      errors.push(
        `${label}: "install" must be an object of install commands ` +
          '(e.g. { "npx": "npx -y github:<owner>/rattle-registry install <name>" })'
      );
    } else {
      const keys = Object.keys(entry.install);
      if (keys.length === 0) {
        errors.push(`${label}: "install" must contain at least one install command`);
      }
      for (const key of keys) {
        if (!isNonEmptyString(entry.install[key])) {
          errors.push(`${label}: install.${key} must be a non-empty string`);
        }
      }
    }
  }
}

function main(argv) {
  let indexPath = argv[2];
  if (!indexPath) {
    indexPath = path.resolve(process.cwd(), 'index.json');
    if (!fs.existsSync(indexPath)) {
      indexPath = path.resolve(__dirname, '..', 'index.json');
    }
  } else {
    indexPath = path.resolve(process.cwd(), indexPath);
  }

  let text;
  try {
    text = fs.readFileSync(indexPath, 'utf8');
  } catch (err) {
    console.error(`validate-index: cannot read ${indexPath}: ${err.message}`);
    process.exit(1);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    console.error(`validate-index: ${indexPath} is not valid JSON: ${err.message}`);
    process.exit(1);
  }

  const errors = [];

  if (!isPlainObject(data)) {
    errors.push('index root must be a JSON object with a "packages" array');
  } else if (!Array.isArray(data.packages)) {
    errors.push('"packages" must be an array of package entries');
  } else {
    const seenNames = new Map();
    data.packages.forEach((entry, index) =>
      validateEntry(entry, index, errors, seenNames)
    );
  }

  if (errors.length > 0) {
    console.error(`validate-index: FAILED for ${indexPath}`);
    for (const error of errors) {
      console.error(`  - ${error}`);
    }
    console.error(
      `validate-index: ${errors.length} problem(s) found. ` +
        'Fix the entry above and re-run: node scripts/validate-index.js'
    );
    process.exit(1);
  }

  const packages = data.packages;
  const byStatus = {};
  let totalTests = 0;
  for (const entry of packages) {
    byStatus[entry.status] = (byStatus[entry.status] || 0) + 1;
    totalTests += entry.tests;
  }
  const statusSummary = Object.entries(byStatus)
    .map(([status, count]) => `${count} ${status}`)
    .join(', ');
  console.log(
    `validate-index: OK — ${packages.length} package(s) valid ` +
      `(${statusSummary}; ${totalTests} tests total) in ${indexPath}`
  );
  process.exit(0);
}

if (require.main === module) {
  main(process.argv);
}

module.exports = { validateEntry, REQUIRED_FIELDS, VALID_STATUSES };
