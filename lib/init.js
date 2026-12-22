'use strict';

/**
 * RattleHub package scaffolding (`init`).
 *
 * Creates the minimal file set a publishable Rattle package needs:
 * rattlehub.json, src/lib.rs, BUILD.bazel, README.md and
 * examples/basic.rs. Existing files are never overwritten unless
 * options.force is set. Zero dependencies, Node >= 18.
 */

const fs = require('fs');
const path = require('path');

const { MANIFEST_FILE, manifestTemplate } = require('./manifest');

function libRsTemplate(name) {
  return [
    `//! ${name} — a Rattle package.`,
    '//!',
    '//! Replace this example with your real library code, and keep the',
    '//! tests below (or add your own) so the package stays verifiable.',
    '',
    '/// Example function: adds two numbers.',
    'pub fn add(a: i64, b: i64) -> i64 {',
    '    a + b',
    '}',
    '',
    '#[cfg(test)]',
    'mod tests {',
    '    use super::*;',
    '',
    '    #[test]',
    '    fn add_works() {',
    '        assert_eq!(add(2, 3), 5);',
    '        assert_eq!(add(-1, 1), 0);',
    '    }',
    '}',
    '',
  ].join('\n');
}

function buildBazelTemplate(name) {
  return [
    'load("@rattle//bazel:rules.bzl", "rattle_library")',
    '',
    'rattle_library(',
    `    name = "${name}",`,
    '    srcs = ["src/lib.rs"],',
    ')',
    '',
  ].join('\n');
}

function readmeTemplate(manifest) {
  const lines = [
    `# ${manifest.name}`,
    '',
    manifest.description || 'A Rattle package.',
    '',
    '## Status',
    '',
    'Fresh scaffold created by `rattlehub init`. The manifest status is',
    '`design-only` until the tests in `src/lib.rs` have actually been run;',
    'flip `status` to `tested` in `rattlehub.json` only after they pass,',
    'and set `tests` to the real test count.',
    '',
    '## Usage',
    '',
    'See `examples/basic.rs` for a runnable example.',
    '',
    '## License',
    '',
    manifest.license,
    '',
  ];
  return lines.join('\n');
}

function exampleTemplate(name) {
  // Crate names use underscores where package names use hyphens.
  const crateName = name.replace(/-/g, '_');
  return [
    `//! Basic example for ${name}.`,
    '',
    `use ${crateName}::add;`,
    '',
    'fn main() {',
    '    let result = add(2, 3);',
    '    println!("2 + 3 = {}", result);',
    '}',
    '',
  ].join('\n');
}

/**
 * Scaffold a new RattleHub package in `folder`.
 *
 * options: manifest fields (name, version, description, author, repo,
 * path, keywords, tests, status, license) passed to manifestTemplate,
 * plus `force` to overwrite existing files.
 *
 * Returns { created: [...], skipped: [...] } with paths relative to
 * the folder. Directories are created as needed.
 */
function initPackage(folder, options = {}) {
  if (typeof folder !== 'string' || folder === '') {
    throw new Error('initPackage(folder, options): folder must be a non-empty string path');
  }
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new Error('initPackage(folder, options): options must be an object');
  }

  const { force = false, ...manifestOverrides } = options;
  const manifest = manifestTemplate(manifestOverrides);

  const files = [
    [MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`],
    [path.join('src', 'lib.rs'), libRsTemplate(manifest.name)],
    ['BUILD.bazel', buildBazelTemplate(manifest.name)],
    ['README.md', readmeTemplate(manifest)],
    [path.join('examples', 'basic.rs'), exampleTemplate(manifest.name)],
  ];

  const created = [];
  const skipped = [];

  for (const [relative, content] of files) {
    const target = path.join(folder, relative);
    const displayPath = relative.split(path.sep).join('/');
    if (fs.existsSync(target) && !force) {
      skipped.push(displayPath);
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
    created.push(displayPath);
  }

  return { created, skipped };
}

module.exports = { initPackage };
