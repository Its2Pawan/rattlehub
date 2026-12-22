'use strict';

/**
 * RattleHub auto-publish orchestration.
 *
 * Turns a local package folder (plus optional flag overrides) into a pull
 * request against Its2Pawan/rattle-registry that adds/updates one entry in
 * index.json:
 *
 *   plan -> auth -> fork (or reuse) -> read upstream index.json ->
 *   re-plan against the real index (duplicate check) -> branch on the fork ->
 *   commit merged index.json -> open PR (or return the already-open one).
 *
 * Safety rules:
 *   - The GitHub token is never logged, never included in returned messages,
 *     and is scrubbed out of wrapped error messages.
 *   - dryRun needs no token and makes no API calls at all.
 *   - Nothing here merges anything; a human reviews the PR.
 *
 * Sibling modules (written in parallel; required lazily so this file loads
 * and dry-runs even before they land, and so tests can stub them):
 *   ./manifest  readManifest(folder) -> normalized object | null
 *               validatePackageFolder(folder) -> { ok, errors, warnings }
 *   ./github    createGitHubClient({ token, fetchImpl }) -> client with
 *                 getAuthenticatedUser()            -> { login, ... }
 *                 getRepo(owner, repo)              -> repo | null/404
 *                 forkRepo(owner, repo)             -> fork repo
 *                 getBranch(owner, repo, branch)    -> { commit: { sha } }
 *                 createBranch(owner, repo, branch, sha)
 *                 getFile(owner, repo, path, ref)   -> { content, sha, encoding? }
 *                 putFile(owner, repo, path, { message, content, branch, sha? })
 *                   (content is the raw file text; the client base64-encodes)
 *                 createPullRequest(owner, repo, { title, body, head, base })
 *                 findOpenPullRequest(owner, repo, head) -> PR | null
 *               waitForFork(client, owner, repo, opts)
 *   ./publish   buildEntry(flagsObject) -> entry, computeChecksum(folder)
 *
 * If ./github's real signatures differ, only the small adapter calls inside
 * autoPublish() need adjusting — everything else is pure.
 */

const { buildEntry, computeChecksum } = require('./publish');

const REGISTRY = { owner: 'Its2Pawan', repo: 'rattle-registry' };
const BASE_BRANCH = 'main';

// Fields buildEntry understands; manifest/flags are filtered to these so a
// stray manifest key can never break entry building.
const ENTRY_FIELDS = [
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
  'checksum',
  'sha256',
];

// Tolerated aliases in a normalized manifest, mapped to entry fields.
const FIELD_ALIASES = { repository: 'repo', testCount: 'tests' };

function optionalRequire(name) {
  try {
    // eslint-disable-next-line global-require
    return require(name);
  } catch (err) {
    // Only "the sibling file itself is not there yet" is optional; a broken
    // sibling (its own missing dependency, syntax error) must surface.
    if (err && err.code === 'MODULE_NOT_FOUND' && String(err.message).includes(`'${name}'`)) {
      return null;
    }
    throw err;
  }
}

function loadManifest() {
  return optionalRequire('./manifest');
}

function loadGitHub() {
  return optionalRequire('./github');
}

function isPresent(value) {
  return value !== undefined && value !== null && String(value).trim() !== '';
}

function pickEntryFields(source) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const [key, value] of Object.entries(source)) {
    const field = FIELD_ALIASES[key] || key;
    if (ENTRY_FIELDS.includes(field) && isPresent(value)) out[field] = value;
  }
  return out;
}

/**
 * Plan one publish without touching the network.
 *
 * @param {{folder?: string, flags?: object, index?: object}} args
 *   folder: local package folder (manifest read + validated, checksum
 *           computed from it). flags override manifest values.
 *   index:  registry index object for the duplicate/update check (optional;
 *           autoPublish re-plans against the live upstream index).
 * @returns {{entry, branch, prTitle, prBody, isUpdate, existing, warnings}}
 * @throws on validation errors, invalid entry fields, or an exact duplicate
 *         (same name + same version already in the index).
 */
function planPublish({ folder, flags = {}, index } = {}) {
  const warnings = [];
  let merged = {};

  if (folder) {
    const manifest = loadManifest();
    if (manifest) {
      if (typeof manifest.validatePackageFolder === 'function') {
        const result = manifest.validatePackageFolder(folder) || {};
        if (Array.isArray(result.warnings)) warnings.push(...result.warnings);
        if (!result.ok) {
          const errors = Array.isArray(result.errors) && result.errors.length
            ? result.errors
            : ['package folder validation failed'];
          const err = new Error(
            `Package folder ${folder} is not publishable:\n` +
              errors.map((e) => `  - ${e}`).join('\n')
          );
          err.code = 'EVALIDATION';
          err.errors = errors;
          throw err;
        }
      }
      if (typeof manifest.readManifest === 'function') {
        merged = { ...merged, ...pickEntryFields(manifest.readManifest(folder)) };
      }
    }
    // No manifest module yet: flags alone must describe the package. The
    // checksum below is still computed from the folder, so the entry stays
    // honest about the exact bytes being published.
  }

  merged = { ...merged, ...pickEntryFields(flags) };

  if (folder) {
    // The folder on disk is the truth; a stale manifest/flag checksum loses.
    merged.checksum = computeChecksum(folder);
    delete merged.sha256;
  }

  const entry = buildEntry(merged);

  const packages = index && Array.isArray(index.packages) ? index.packages : [];
  const existing = packages.find((p) => p && p.name === entry.name) || null;
  if (existing && existing.version === entry.version) {
    const err = new Error(
      `Duplicate: ${entry.name} v${entry.version} is already in the registry index. ` +
        'Bump the version to publish an update, or pick a different package name.'
    );
    err.code = 'EDUPLICATE';
    throw err;
  }
  const isUpdate = Boolean(existing);

  const branch = `publish/${entry.name}-${entry.version}`;
  const prTitle = isUpdate
    ? `Update ${entry.name} to v${entry.version}`
    : `Publish ${entry.name} v${entry.version}`;

  const statusLine =
    entry.status === 'design-only'
      ? 'design-only (not yet tested — listed honestly as such)'
      : entry.status;
  const prBody = [
    `## ${prTitle}`,
    '',
    entry.description,
    '',
    `- **Package:** \`${entry.name}\` v${entry.version}${isUpdate ? ` (updates v${existing.version})` : ''}`,
    `- **Author:** ${entry.author}`,
    `- **Repo:** ${entry.repo}${entry.path && entry.path !== '.' ? ` (path: \`${entry.path}\`)` : ''}`,
    `- **License:** ${entry.license}`,
    `- **Status:** ${statusLine}`,
    `- **Tests:** ${entry.tests}`,
    `- **SHA-256:** ${entry.sha256 ? `\`${entry.sha256}\`` : 'not computed — must be filled in before merging (see docs/CHECKSUM.md)'}`,
    ...(entry.keywords && entry.keywords.length
      ? [`- **Keywords:** ${entry.keywords.join(', ')}`]
      : []),
    '',
    'This pull request was opened automatically by `rattlehub auto-publish`: ' +
      'the entry was generated from the package manifest/flags' +
      (folder ? ' and the checksum was computed from the local package folder' : '') +
      '. Please review the entry (and verify the checksum against the published ' +
      'folder) before merging — nothing is listed until this PR is merged.',
    '',
  ].join('\n');

  return { entry, branch, prTitle, prBody, isUpdate, existing, warnings };
}

/**
 * Return a NEW index object with `entry` inserted, or replacing the existing
 * same-name entry. Packages are sorted by name. The `updated` field is set
 * to today (ISO date) only if the index already has one; the index `version`
 * field is never touched. The input index is not mutated.
 */
function mergeEntryIntoIndex(index, entry, today = new Date().toISOString().slice(0, 10)) {
  const next = JSON.parse(JSON.stringify(index && typeof index === 'object' ? index : {}));
  if (!Array.isArray(next.packages)) next.packages = [];
  const at = next.packages.findIndex((p) => p && p.name === entry.name);
  if (at === -1) next.packages.push(JSON.parse(JSON.stringify(entry)));
  else next.packages[at] = JSON.parse(JSON.stringify(entry));
  next.packages.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (Object.prototype.hasOwnProperty.call(next, 'updated')) next.updated = today;
  return next;
}

/** Token from the environment: RATTLEHUB_TOKEN wins over GITHUB_TOKEN. */
function tokenFromEnv(env = process.env) {
  const source = env || {};
  for (const key of ['RATTLEHUB_TOKEN', 'GITHUB_TOKEN']) {
    if (isPresent(source[key])) return String(source[key]).trim();
  }
  return null;
}

function noTokenError(plan) {
  const name = plan && plan.entry ? plan.entry.name : '<name>';
  const version = plan && plan.entry ? plan.entry.version : '<x.y.z>';
  const err = new Error(
    [
      'No GitHub token available, so auto-publish cannot open a pull request.',
      '',
      'To enable it:',
      '  1. Create a fine-grained personal access token at',
      '     https://github.com/settings/personal-access-tokens/new',
      `  2. Give it access to your fork of ${REGISTRY.owner}/${REGISTRY.repo} with`,
      '     permissions: Contents (read/write) and Pull requests (read/write).',
      '  3. Set it in your environment (never paste it into chat, code, or a PR):',
      '       export RATTLEHUB_TOKEN=<your-token>',
      '  4. Re-run the auto-publish command.',
      '',
      'Never share the token with anyone; anyone holding it can write to your fork.',
      '',
      'Manual fallback (no token needed): run',
      `  rattlehub publish --name ${name} --version ${version} --description <text> \\`,
      '    --author <you> --repo https://github.com/<you>/<repo> --folder <package-folder>',
      'then add the printed entry to index.json in your fork and open the PR yourself.',
    ].join('\n')
  );
  err.code = 'ENOTOKEN';
  return err;
}

function isNotFound(err) {
  if (!err) return false;
  if (err.status === 404 || err.statusCode === 404) return true;
  return /\b404\b|not found/i.test(String(err.message || err));
}

function scrub(text, token) {
  const s = String(text);
  return token ? s.split(token).join('[redacted]') : s;
}

function branchSha(branchObj) {
  if (!branchObj || typeof branchObj !== 'object') return null;
  return (
    (branchObj.commit && branchObj.commit.sha) ||
    (branchObj.object && branchObj.object.sha) ||
    branchObj.sha ||
    null
  );
}

function decodeFileContent(file) {
  if (!file) return null;
  if (typeof file === 'string') return file;
  if (typeof file.content !== 'string') return null;
  if (file.encoding === 'base64' || (!file.content.trimStart().startsWith('{') && /^[A-Za-z0-9+/=\s]+$/.test(file.content))) {
    return Buffer.from(file.content.replace(/\s/g, ''), 'base64').toString('utf8');
  }
  return file.content;
}

// index.json in the repo uses sorted keys; writing the same way keeps the
// PR diff to just the new/changed entry.
function stringifySorted(value) {
  if (Array.isArray(value)) return value.map(stringifySorted);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = stringifySorted(value[key]);
    return out;
  }
  return value;
}

/**
 * Publish (or dry-run) one package.
 *
 * @param {{folder?: string, flags?: object, token?: string, dryRun?: boolean,
 *          fetchImpl?: Function, index?: object, log?: Function}} args
 * @returns {Promise<{dryRun, entry, branch, prTitle, prBody, isUpdate,
 *          existing, prUrl?, fork?, message}>}
 */
async function autoPublish({ folder, flags = {}, token, dryRun = false, fetchImpl, index, log } = {}) {
  const say = typeof log === 'function' ? log : () => {};
  const plan = planPublish({ folder, flags, index });

  if (dryRun) {
    const message = [
      `Dry run — no token needed, no API calls made, nothing was pushed.`,
      '',
      'Entry that would be added to index.json:',
      JSON.stringify(plan.entry, null, 2),
      '',
      `Branch:  ${plan.branch} (on your fork of ${REGISTRY.owner}/${REGISTRY.repo})`,
      `PR:      ${plan.prTitle}  ->  ${REGISTRY.owner}/${REGISTRY.repo}:${BASE_BRANCH}`,
      '',
      'PR body:',
      plan.prBody,
      'Steps that would run with a token:',
      '  1. Authenticate with RATTLEHUB_TOKEN and read your GitHub login.',
      `  2. Reuse your fork of ${REGISTRY.owner}/${REGISTRY.repo}, or fork it and wait for it to be ready.`,
      `  3. Read the live upstream index.json and re-check for duplicates${plan.isUpdate ? ` (this is an update of v${plan.existing.version})` : ''}.`,
      `  4. Create branch ${plan.branch} from your fork's ${BASE_BRANCH} (or reuse it if it exists).`,
      '  5. Commit the merged index.json (packages sorted by name) to that branch.',
      '  6. Open the pull request — or return the URL of the already-open one for this branch.',
      '',
      'Re-run without --dry-run and with RATTLEHUB_TOKEN set to actually open the PR.',
    ].join('\n');
    say(message);
    return { dryRun: true, ...plan, message };
  }

  const authToken = isPresent(token) ? String(token).trim() : tokenFromEnv();
  if (!authToken) throw noTokenError(plan);

  // Every network step is wrapped: errors name the step, and the token is
  // scrubbed out even if a lower layer echoes it back.
  async function step(name, fn) {
    try {
      return await fn();
    } catch (err) {
      const wrapped = new Error(
        `auto-publish failed at step "${name}": ${scrub((err && err.message) || err, authToken)}`
      );
      wrapped.code = (err && err.code) || 'EAUTOPUBLISH';
      wrapped.step = name;
      wrapped.cause = err;
      throw wrapped;
    }
  }

  const github = loadGitHub();
  if (!github || typeof github.createGitHubClient !== 'function') {
    throw new Error(
      'auto-publish failed at step "load GitHub client": lib/github.js is missing or ' +
        'does not export createGitHubClient({ token, fetchImpl }).'
    );
  }
  const client = github.createGitHubClient({ token: authToken, fetchImpl });

  const user = await step('authenticate', () => client.getAuthenticatedUser());
  const login = user && (user.login || user.username);
  if (!login) {
    throw new Error('auto-publish failed at step "authenticate": GitHub did not return a login for this token.');
  }
  say(`Authenticated as ${login}.`);

  // Fork: reuse <login>/rattle-registry if it exists (for the registry owner
  // that is the upstream repo itself), otherwise fork and wait.
  let forkRepoObj = null;
  try {
    forkRepoObj = await client.getRepo(login, REGISTRY.repo);
  } catch (err) {
    if (!isNotFound(err)) {
      throw new Error(
        `auto-publish failed at step "check for existing fork": ${scrub(err.message || err, authToken)}`
      );
    }
  }
  if (!forkRepoObj) {
    await step('fork registry', () => client.forkRepo(REGISTRY.owner, REGISTRY.repo));
    if (typeof github.waitForFork === 'function') {
      forkRepoObj = await step('wait for fork', () =>
        github.waitForFork(client, login, REGISTRY.repo, {})
      );
    }
    say(`Fork ready: ${login}/${REGISTRY.repo}.`);
  } else if (login !== REGISTRY.owner && forkRepoObj.fork === false) {
    throw new Error(
      `auto-publish failed at step "check for existing fork": ${login}/${REGISTRY.repo} ` +
        `already exists but is not a fork of ${REGISTRY.owner}/${REGISTRY.repo}, so a pull ` +
        'request cannot be opened from it. Rename or delete that repository, then re-run.'
    );
  }
  const fork = `${login}/${REGISTRY.repo}`;

  // Real duplicate check against the live upstream index.
  const upstreamFile = await step('read upstream index.json', () =>
    client.getFile(REGISTRY.owner, REGISTRY.repo, 'index.json', BASE_BRANCH)
  );
  let upstreamIndex;
  try {
    const raw = decodeFileContent(upstreamFile);
    if (raw === null) throw new Error('index.json not found on upstream main');
    upstreamIndex = JSON.parse(raw);
    if (!upstreamIndex || !Array.isArray(upstreamIndex.packages)) {
      throw new Error('upstream index.json has no "packages" array');
    }
  } catch (err) {
    // Never continue with a guessed/empty index: the merged file we commit
    // would wipe every existing package from the registry.
    throw new Error(
      `auto-publish failed at step "parse upstream index.json": ${scrub(err.message, authToken)}`
    );
  }
  const realPlan = planPublish({ folder, flags, index: upstreamIndex });

  // Branch on the fork: reuse if a previous run already created it.
  let branchExists = false;
  try {
    // Real client returns null on 404; stubs may throw — handle both.
    branchExists = Boolean(await client.getBranch(login, REGISTRY.repo, realPlan.branch));
  } catch (err) {
    if (!isNotFound(err)) {
      throw new Error(
        `auto-publish failed at step "check publish branch": ${scrub(err.message || err, authToken)}`
      );
    }
  }
  if (branchExists) {
    say(`Reusing existing branch ${realPlan.branch} on ${fork}.`);
  } else {
    const mainBranch = await step(`read fork ${BASE_BRANCH} branch`, () =>
      client.getBranch(login, REGISTRY.repo, BASE_BRANCH)
    );
    const sha = branchSha(mainBranch);
    if (!sha) {
      throw new Error(
        `auto-publish failed at step "read fork ${BASE_BRANCH} branch": no commit SHA returned for ${fork}@${BASE_BRANCH}.`
      );
    }
    await step('create publish branch', () =>
      client.createBranch(login, REGISTRY.repo, realPlan.branch, sha)
    );
    say(`Created branch ${realPlan.branch} on ${fork}.`);
  }

  // Commit merged index.json; include the file SHA from the publish branch
  // when the file already exists there (required by the GitHub contents API
  // for updates).
  let existingSha;
  try {
    const current = await client.getFile(login, REGISTRY.repo, 'index.json', realPlan.branch);
    if (current && current.sha) existingSha = current.sha;
  } catch (err) {
    if (!isNotFound(err)) {
      throw new Error(
        `auto-publish failed at step "read index.json on publish branch": ${scrub(err.message || err, authToken)}`
      );
    }
  }
  const merged = mergeEntryIntoIndex(upstreamIndex, realPlan.entry);
  const content = `${JSON.stringify(stringifySorted(merged), null, 2)}\n`;
  await step('commit index.json to publish branch', () =>
    client.putFile(login, REGISTRY.repo, 'index.json', {
      message: realPlan.prTitle,
      content,
      branch: realPlan.branch,
      ...(existingSha ? { sha: existingSha } : {}),
    })
  );
  say(`Committed merged index.json to ${fork}@${realPlan.branch}.`);

  const head = `${login}:${realPlan.branch}`;
  if (typeof client.findOpenPullRequest === 'function') {
    const open = await step('check for existing pull request', () =>
      client.findOpenPullRequest(REGISTRY.owner, REGISTRY.repo, head)
    );
    const existingPr = Array.isArray(open) ? open[0] : open;
    if (existingPr) {
      const prUrl = existingPr.html_url || existingPr.url || null;
      const message =
        `A pull request for ${head} is already open${prUrl ? `: ${prUrl}` : ''}. ` +
        'The branch was updated with the latest entry; no duplicate PR was created.';
      say(message);
      return { dryRun: false, ...realPlan, prUrl, fork, message };
    }
  }

  const pr = await step('create pull request', () =>
    client.createPullRequest(REGISTRY.owner, REGISTRY.repo, {
      title: realPlan.prTitle,
      body: realPlan.prBody,
      head,
      base: BASE_BRANCH,
    })
  );
  const prUrl = (pr && (pr.html_url || pr.url)) || null;
  const message =
    `${realPlan.isUpdate ? 'Update' : 'Publish'} PR opened for ${realPlan.entry.name} ` +
    `v${realPlan.entry.version}${prUrl ? `: ${prUrl}` : ''}. ` +
    'It is only listed after the PR is reviewed and merged.';
  say(message);
  return { dryRun: false, ...realPlan, prUrl, fork, message };
}

module.exports = { REGISTRY, planPublish, mergeEntryIntoIndex, autoPublish, tokenFromEnv };
