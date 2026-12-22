'use strict';

/**
 * Pure core commands for RattleHub: search / list / info.
 * Every function takes a parsed index object and returns a formatted
 * string, so they are trivially unit-testable without touching disk
 * or the network.
 *
 * Index shape:
 * {
 *   name, version, updated, unofficial, disclaimer,
 *   packages: [{
 *     name, version, description, author, repo, path, keywords[],
 *     tests, status, license, sha256,
 *     install: { npx, pip, bazel }
 *   }]
 * }
 */

function packagesOf(index) {
  if (!index || !Array.isArray(index.packages)) {
    throw new Error('Invalid registry index: "packages" must be an array.');
  }
  return index.packages;
}

function field(value) {
  if (value === undefined || value === null || value === '') return '-';
  return String(value);
}

function levenshtein(a, b) {
  const s = String(a).toLowerCase();
  const t = String(b).toLowerCase();
  if (s === t) return 0;
  if (s.length === 0) return t.length;
  if (t.length === 0) return s.length;
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    const cur = [i];
    for (let j = 1; j <= t.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1, // deletion
        cur[j - 1] + 1, // insertion
        prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1) // substitution
      );
    }
    prev = cur;
  }
  return prev[t.length];
}

/** Names close to `name`: substring/prefix matches first, then edit distance. */
function similarNames(index, name, limit = 5) {
  const needle = String(name || '').toLowerCase();
  if (!needle) return [];
  return packagesOf(index)
    .map((pkg) => {
      const candidate = String(pkg.name).toLowerCase();
      let rank;
      if (candidate.includes(needle) || needle.includes(candidate)) rank = 0;
      else if (candidate.startsWith(needle.slice(0, 4)) || needle.startsWith(candidate.slice(0, 4))) rank = 1;
      else rank = 2;
      return { name: pkg.name, rank, distance: levenshtein(needle, candidate) };
    })
    .filter((entry) => entry.rank < 2 || entry.distance <= Math.max(2, Math.floor(needle.length / 3)))
    .sort((a, b) => a.rank - b.rank || a.distance - b.distance || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((entry) => entry.name);
}

function findPackage(index, name) {
  const needle = String(name || '').toLowerCase();
  return packagesOf(index).find((pkg) => String(pkg.name).toLowerCase() === needle) || null;
}

function formatPackageLine(pkg) {
  const status = pkg.status ? ` [${pkg.status}]` : '';
  const description = pkg.description ? ` — ${pkg.description}` : '';
  return `${pkg.name}@${pkg.version}${status}${description}`;
}

/**
 * Score one package against a lower-cased query.
 * name exact (100) > name includes (80) > keyword exact (60)
 * > keyword includes (50) > description includes (30).
 */
function scorePackage(pkg, query) {
  const name = String(pkg.name || '').toLowerCase();
  if (name === query) return 100;
  if (name.includes(query)) return 80;
  const keywords = Array.isArray(pkg.keywords) ? pkg.keywords : [];
  let keywordScore = 0;
  for (const keyword of keywords) {
    const kw = String(keyword).toLowerCase();
    if (kw === query) keywordScore = Math.max(keywordScore, 60);
    else if (kw.includes(query)) keywordScore = Math.max(keywordScore, 50);
  }
  if (keywordScore > 0) return keywordScore;
  if (String(pkg.description || '').toLowerCase().includes(query)) return 30;
  return 0;
}

/** Search name/description/keywords (case-insensitive). Returns a string. */
function searchPackages(index, query) {
  const packages = packagesOf(index);
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) {
    return 'Error: search query is required. Usage: rattlehub search <query>';
  }

  const results = packages
    .map((pkg) => ({ pkg, score: scorePackage(pkg, needle) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || String(a.pkg.name).localeCompare(String(b.pkg.name)));

  if (results.length === 0) {
    const suggestions = similarNames(index, needle);
    const lines = [`No packages found for "${query}".`];
    if (suggestions.length > 0) {
      lines.push('', 'Did you mean:', ...suggestions.map((name) => `  ${name}`));
    }
    lines.push('', 'Run "rattlehub list" to see every package in the registry.');
    return lines.join('\n');
  }

  const lines = [
    `Found ${results.length} package${results.length === 1 ? '' : 's'} for "${query}":`,
    '',
  ];
  for (const { pkg } of results) {
    lines.push(formatPackageLine(pkg));
    const keywords = Array.isArray(pkg.keywords) && pkg.keywords.length > 0
      ? pkg.keywords.join(', ')
      : '-';
    lines.push(`  author: ${field(pkg.author)}  license: ${field(pkg.license)}  keywords: ${keywords}`);
  }
  return lines.join('\n');
}

/** List every package in the registry. Returns a string. */
function listPackages(index) {
  const packages = [...packagesOf(index)].sort((a, b) =>
    String(a.name).localeCompare(String(b.name))
  );
  const header = index && index.name
    ? `${index.name} — ${packages.length} package${packages.length === 1 ? '' : 's'}`
    : `${packages.length} package${packages.length === 1 ? '' : 's'}`;
  const lines = [header, ''];
  if (packages.length === 0) {
    lines.push('(no packages in this index)');
    return lines.join('\n');
  }
  for (const pkg of packages) {
    lines.push(formatPackageLine(pkg));
  }
  if (index && index.unofficial) {
    lines.push('', 'Note: this is an unofficial registry, not affiliated with the Rattle project.');
  }
  return lines.join('\n');
}

/**
 * Full detail for one package. Returns a string.
 * Unknown name => string starting with "Error: package not found"
 * plus similar-name suggestions (the CLI maps that to exit code 1).
 */
function packageInfo(index, name) {
  packagesOf(index); // validate shape early
  const requested = String(name || '').trim();
  if (!requested) {
    return 'Error: package name is required. Usage: rattlehub info <package>';
  }

  const pkg = findPackage(index, requested);
  if (!pkg) {
    const suggestions = similarNames(index, requested);
    const lines = [`Error: package not found: "${requested}".`];
    if (suggestions.length > 0) {
      lines.push('', 'Did you mean:', ...suggestions.map((suggestion) => `  ${suggestion}`));
    }
    lines.push('', 'Run "rattlehub list" to see every package in the registry.');
    return lines.join('\n');
  }

  const install = pkg.install && typeof pkg.install === 'object' ? pkg.install : {};
  const keywords = Array.isArray(pkg.keywords) && pkg.keywords.length > 0
    ? pkg.keywords.join(', ')
    : '-';
  const lines = [
    `${pkg.name}@${pkg.version}`,
    '',
    `Description: ${field(pkg.description)}`,
    `Author:      ${field(pkg.author)}`,
    `License:     ${field(pkg.license)}`,
    `Status:      ${field(pkg.status)}`,
    `Tests:       ${field(pkg.tests)}`,
    `Keywords:    ${keywords}`,
    `Repo:        ${field(pkg.repo)}`,
    `Path:        ${field(pkg.path)}`,
    `SHA256:      ${field(pkg.sha256)}`,
    '',
    'Install:',
    `  npx:   ${field(install.npx)}`,
    `  pip:   ${field(install.pip)}`,
    `  bazel: ${field(install.bazel)}`,
    '',
    `Or with RattleHub: rattlehub install ${pkg.name}`,
  ];
  return lines.join('\n');
}

module.exports = {
  searchPackages,
  listPackages,
  packageInfo,
  // Helpers, exported for the CLI (exit codes) and tests.
  findPackage,
  similarNames,
  scorePackage,
};
