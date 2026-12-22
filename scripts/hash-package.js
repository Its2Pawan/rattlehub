#!/usr/bin/env node
'use strict';
/**
 * RattleHub package checksum (zero dependencies).
 *
 * Usage: node scripts/hash-package.js <folder>
 * Prints a single 64-char lowercase hex sha256 to stdout.
 *
 * Method:
 *   1. Walk <folder> recursively, collecting every regular file.
 *   2. Skip directories named .git, node_modules, or __pycache__
 *      (at any depth).
 *   3. For each file, compute the sha256 of its raw bytes.
 *   4. Build one line per file: "<relative/path>\0<file-sha256-hex>\n"
 *      where the relative path uses forward slashes (POSIX style)
 *      and is relative to <folder>.
 *   5. Sort the lines by relative path (plain string sort).
 *   6. The package checksum is the sha256 of the concatenated
 *      lines, encoded as UTF-8.
 *
 * The result is deterministic: same file tree and contents always
 * produce the same hash, regardless of filesystem order, mtimes,
 * or permissions. An empty folder hashes the empty string.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const EXCLUDED_DIRS = new Set(['.git', 'node_modules', '__pycache__']);

function collectFiles(root, dir, out) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      collectFiles(root, full, out);
    } else if (entry.isFile()) {
      const rel = path.relative(root, full).split(path.sep).join('/');
      out.push({ rel, full });
    }
    // Symlinks and other special files are ignored.
  }
}

function hashPackage(folder) {
  const root = path.resolve(folder);
  const stat = fs.statSync(root);
  if (!stat.isDirectory()) {
    throw new Error(`not a directory: ${folder}`);
  }
  const files = [];
  collectFiles(root, root, files);
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  const lines = files.map(({ rel, full }) => {
    const fileHash = crypto
      .createHash('sha256')
      .update(fs.readFileSync(full))
      .digest('hex');
    return `${rel}\0${fileHash}\n`;
  });

  return crypto
    .createHash('sha256')
    .update(lines.join(''), 'utf8')
    .digest('hex');
}

if (require.main === module) {
  const folder = process.argv[2];
  if (!folder) {
    console.error('Usage: node scripts/hash-package.js <folder>');
    process.exit(1);
  }
  try {
    console.log(hashPackage(folder));
  } catch (err) {
    console.error(`hash-package: ${err.message}`);
    process.exit(1);
  }
}

module.exports = { hashPackage };
