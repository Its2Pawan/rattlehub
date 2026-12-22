'use strict';

const fs = require('fs/promises');
const path = require('path');
const { createSpinner } = require('./spinner');

const DEFAULT_INDEX_PATH = path.join(__dirname, '..', 'index.json');

/**
 * Basic validation of a parsed registry index.
 * Throws a clear Error when the shape is wrong.
 */
function validateIndex(data, source) {
  const where = source ? ` (${source})` : '';
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`Invalid registry index${where}: expected a JSON object.`);
  }
  if (!Array.isArray(data.packages)) {
    throw new Error(`Invalid registry index${where}: "packages" must be an array.`);
  }
  for (const [i, pkg] of data.packages.entries()) {
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
      throw new Error(`Invalid registry index${where}: packages[${i}] must be an object.`);
    }
    if (typeof pkg.name !== 'string' || pkg.name.trim() === '') {
      throw new Error(`Invalid registry index${where}: packages[${i}].name must be a non-empty string.`);
    }
    if (typeof pkg.version !== 'string' || pkg.version.trim() === '') {
      throw new Error(`Invalid registry index${where}: packages[${i}].version must be a non-empty string.`);
    }
  }
  return data;
}

function parseIndexJson(text, source) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid registry index (${source}): JSON parse failed: ${err.message}`);
  }
  return validateIndex(data, source);
}

/**
 * Load the registry index.
 *
 * @param {object} [options]
 * @param {string} [options.index]     HTTPS URL of a remote index.json (--index <url>).
 * @param {string} [options.indexUrl]  Alias for options.index.
 * @param {string} [options.url]       Alias for options.index.
 * @param {string} [options.indexPath] Local file path override (mainly for tests).
 * @returns {Promise<object>} Parsed, validated index object.
 *
 * Zero dependencies: uses Node >= 18 global fetch for remote indexes.
 * Only https:// URLs are allowed; http:// (and anything else) is rejected
 * with a clear error so a registry index is never fetched in plaintext.
 */
async function loadIndex(options = {}) {
  const remoteUrl = options.index || options.indexUrl || options.url;

  if (remoteUrl) {
    let parsed;
    try {
      parsed = new URL(remoteUrl);
    } catch {
      throw new Error(`Invalid --index URL: "${remoteUrl}" is not a valid URL. Use an https:// URL.`);
    }
    if (parsed.protocol === 'http:') {
      throw new Error(
        `Refusing to fetch registry index over http:// (${remoteUrl}). ` +
        'Only https:// index URLs are allowed.'
      );
    }
    if (parsed.protocol !== 'https:') {
      throw new Error(
        `Refusing to fetch registry index over "${parsed.protocol}" (${remoteUrl}). ` +
        'Only https:// index URLs are allowed.'
      );
    }

    // Remote fetch ke time chhota loading spinner (search/list/info/
    // install sab yahi se guzarte hain). Stderr par hai: TTY par
    // animation, pipe/NO_COLOR par ek plain line; stdout ka asal
    // output dono mode me bilkul pehle jaisa. Bundled local index
    // par spinner nahi — wo turant padha jata hai.
    const spinner = createSpinner('Loading registry index…', {
      stream: options.stderr || process.stderr,
      env: options.env || process.env,
    });
    spinner.start();
    try {
      let response;
      try {
        response = await fetch(remoteUrl, {
          headers: { accept: 'application/json' },
          redirect: 'follow',
        });
      } catch (err) {
        throw new Error(`Failed to fetch registry index from ${remoteUrl}: ${err.message}`);
      }
      if (!response.ok) {
        throw new Error(
          `Failed to fetch registry index from ${remoteUrl}: HTTP ${response.status} ${response.statusText || ''}`.trim()
        );
      }
      const text = await response.text();
      const index = parseIndexJson(text, remoteUrl);
      spinner.stop();
      return index;
    } catch (err) {
      spinner.fail();
      throw err;
    }
  }

  const localPath = options.indexPath || DEFAULT_INDEX_PATH;
  let text;
  try {
    text = await fs.readFile(localPath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new Error(
        `Registry index not found at ${localPath}. ` +
        'Reinstall rattle-registry, or pass --index <https-url> to use a remote index.'
      );
    }
    throw new Error(`Failed to read registry index at ${localPath}: ${err.message}`);
  }
  return parseIndexJson(text, localPath);
}

module.exports = { loadIndex, validateIndex, DEFAULT_INDEX_PATH };
