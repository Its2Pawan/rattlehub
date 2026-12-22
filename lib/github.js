'use strict';

/**
 * Minimal GitHub REST API client for the RattleHub auto-upload flow.
 *
 * Zero dependencies; uses the global `fetch` available in Node >= 18.
 * A custom `fetchImpl` can be injected (mainly for tests).
 *
 * Security: the token is only ever sent in the Authorization header.
 * It is never logged, printed, or included in thrown errors (error
 * messages are sanitized in case a server echoes it back).
 */

const DEFAULT_API_BASE = 'https://api.github.com';
const API_VERSION = '2022-11-28';
const USER_AGENT = 'rattlehub-cli';

function encodePath(filePath) {
  return String(filePath)
    .split('/')
    .filter((segment) => segment.length > 0)
    .map(encodeURIComponent)
    .join('/');
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Create a GitHub API client.
 *
 * @param {object} options
 * @param {string} options.token GitHub token (required, never logged).
 * @param {Function} [options.fetchImpl] fetch implementation (defaults to global fetch).
 * @param {string} [options.apiBase] API base URL (defaults to https://api.github.com).
 */
function createGitHubClient(options) {
  const opts = options || {};
  const token = opts.token;
  if (typeof token !== 'string' || token.trim() === '') {
    throw new Error('GitHub token is required');
  }
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch is not available; Node >= 18 is required');
  }
  const apiBase = String(opts.apiBase || DEFAULT_API_BASE).replace(/\/+$/, '');

  function sanitize(text) {
    const str = String(text == null ? '' : text);
    // Belt and braces: never let the token leak into an error message.
    return token ? str.split(token).join('[redacted]') : str;
  }

  function apiError(status, message) {
    const err = new Error(
      sanitize(`GitHub API error ${status}${message ? `: ${message}` : ''}`)
    );
    err.status = status;
    return err;
  }

  async function parseBody(response) {
    if (response == null) return null;
    if (typeof response.text === 'function') {
      const text = await response.text();
      if (!text) return null;
      try {
        return JSON.parse(text);
      } catch (_) {
        return { message: text };
      }
    }
    if (typeof response.json === 'function') {
      try {
        return await response.json();
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  /**
   * Perform one API request. Returns the parsed JSON body (or null for
   * an empty body). When `allow404` is true, a 404 returns null instead
   * of throwing. All other non-2xx responses throw an Error carrying
   * the HTTP status and GitHub's message (never the token).
   */
  async function request(method, path, body, allow404) {
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': API_VERSION,
      'User-Agent': USER_AGENT,
    };
    const init = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetchImpl(`${apiBase}${path}`, init);
    } catch (err) {
      const wrapped = new Error(
        sanitize(`GitHub API request failed: ${err && err.message ? err.message : err}`)
      );
      wrapped.status = 0;
      throw wrapped;
    }

    const status = response.status;
    const data = await parseBody(response);

    if (status === 404 && allow404) return null;
    if (status < 200 || status >= 300) {
      const message =
        data && typeof data.message === 'string' ? data.message : '';
      throw apiError(status, message);
    }
    return data;
  }

  function repoPath(owner, repo) {
    return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  }

  const client = {
    /** GET /user -> the authenticated user object (with `login`). */
    async getAuthenticatedUser() {
      return request('GET', '/user');
    },

    /** GET /repos/{owner}/{repo} -> repo object, or null on 404. */
    async getRepo(owner, repo) {
      return request('GET', repoPath(owner, repo), undefined, true);
    },

    /** POST /repos/{owner}/{repo}/forks -> the fork object. */
    async forkRepo(owner, repo) {
      return request('POST', `${repoPath(owner, repo)}/forks`, {});
    },

    /**
     * GET /repos/{owner}/{repo}/branches/{branch}
     * -> { name, commit: { sha } }, or null on 404.
     */
    async getBranch(owner, repo, branch) {
      return request(
        'GET',
        `${repoPath(owner, repo)}/branches/${encodeURIComponent(branch)}`,
        undefined,
        true
      );
    },

    /** POST /repos/{owner}/{repo}/git/refs to create a branch at `sha`. */
    async createBranch(owner, repo, branch, sha) {
      return request('POST', `${repoPath(owner, repo)}/git/refs`, {
        ref: `refs/heads/${branch}`,
        sha,
      });
    },

    /**
     * GET /repos/{owner}/{repo}/contents/{path}?ref={ref}
     * -> { content (decoded utf8 string), sha }, or null on 404.
     */
    async getFile(owner, repo, filePath, ref) {
      let path = `${repoPath(owner, repo)}/contents/${encodePath(filePath)}`;
      if (ref) path += `?ref=${encodeURIComponent(ref)}`;
      const data = await request('GET', path, undefined, true);
      if (data === null) return null;
      const raw = typeof data.content === 'string' ? data.content : '';
      const content = Buffer.from(raw.replace(/\s+/g, ''), 'base64').toString('utf8');
      return { content, sha: data.sha };
    },

    /**
     * PUT /repos/{owner}/{repo}/contents/{path}
     * Creates the file, or updates it when `sha` (the current blob sha)
     * is provided. `content` is a utf8 string (or Buffer).
     */
    async putFile(owner, repo, filePath, putOptions) {
      const put = putOptions || {};
      const buffer = Buffer.isBuffer(put.content)
        ? put.content
        : Buffer.from(String(put.content == null ? '' : put.content), 'utf8');
      const body = {
        message: put.message,
        content: buffer.toString('base64'),
      };
      if (put.branch) body.branch = put.branch;
      if (put.sha) body.sha = put.sha;
      return request(
        'PUT',
        `${repoPath(owner, repo)}/contents/${encodePath(filePath)}`,
        body
      );
    },

    /**
     * POST /repos/{owner}/{repo}/pulls
     * `head` may be a branch name or `user:branch` for a fork.
     * Returns the PR object (including `html_url`).
     */
    async createPullRequest(owner, repo, prOptions) {
      const pr = prOptions || {};
      return request('POST', `${repoPath(owner, repo)}/pulls`, {
        title: pr.title,
        body: pr.body,
        head: pr.head,
        base: pr.base,
      });
    },

    /**
     * GET /repos/{owner}/{repo}/pulls?head=owner:branch&state=open
     * `head` may be `user:branch` or a bare branch name (the repo owner
     * is then used). Returns the first matching open PR, or null.
     */
    async findOpenPullRequest(owner, repo, head) {
      const headFilter = String(head).includes(':') ? String(head) : `${owner}:${head}`;
      const query = new URLSearchParams({ head: headFilter, state: 'open' });
      const data = await request('GET', `${repoPath(owner, repo)}/pulls?${query.toString()}`);
      if (Array.isArray(data) && data.length > 0) return data[0];
      return null;
    },
  };

  // Convenience: same helper, bound to this client.
  client.waitForFork = (owner, repo, waitOptions) =>
    waitForFork(client, owner, repo, waitOptions);

  return client;
}

/**
 * Poll `client.getRepo(owner, repo)` until the repo exists. Forking on
 * GitHub is asynchronous, so a freshly created fork can 404 for a few
 * seconds. Resolves with the repo object; throws after `retries`
 * unsuccessful attempts. `sleep` is injectable for tests.
 */
async function waitForFork(client, owner, repo, waitOptions) {
  const opts = waitOptions || {};
  const retries = opts.retries == null ? 15 : opts.retries;
  const delayMs = opts.delayMs == null ? 2000 : opts.delayMs;
  const sleep = typeof opts.sleep === 'function' ? opts.sleep : defaultSleep;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const found = await client.getRepo(owner, repo);
    if (found) return found;
    if (attempt < retries) await sleep(delayMs);
  }
  throw new Error(
    `Timed out waiting for fork ${owner}/${repo} to become available after ${retries + 1} attempts`
  );
}

module.exports = { createGitHubClient, waitForFork };
