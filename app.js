/* RattleHub registry — site JS (vanilla, zero dependencies).
   Data: fetch('index.json') from the same repo / GitHub Pages site.
   XSS rule: index/form data is only ever inserted via textContent /
   createElement — never as raw HTML markup.
   Every element lookup is guarded: a missing id must not crash the site. */
(function () {
  'use strict';

  var state = { packages: [], index: null, lastFocused: null };

  /* ---------- small helpers ---------- */

  function byId(id) {
    try { return document.getElementById(id); } catch (e) { return null; }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function str(value, fallback) {
    if (value === undefined || value === null || value === '') {
      return fallback === undefined ? '' : fallback;
    }
    return String(value);
  }

  function isTested(pkg) {
    return str(pkg && pkg.status).toLowerCase() === 'tested';
  }

  function installCmd(pkg, kind) {
    var install = (pkg && pkg.install) || {};
    if (install[kind]) return String(install[kind]);
    var name = str(pkg && pkg.name, 'package');
    if (kind === 'npx') return 'npx -y github:Its2Pawan/rattle-registry install ' + name;
    if (kind === 'pip') return 'pip install git+' + str(pkg && pkg.repo);
    if (kind === 'bazel') return '@rattle_libraries//' + str(pkg && pkg.path, name) + ':' + name;
    return '';
  }

  function compareVersions(a, b) {
    var pa = String(a).replace(/^v/i, '').split(/[^0-9]+/).filter(Boolean).map(Number);
    var pb = String(b).replace(/^v/i, '').split(/[^0-9]+/).filter(Boolean).map(Number);
    var len = Math.max(pa.length, pb.length);
    for (var i = 0; i < len; i++) {
      var diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }

  /* ---------- copy to clipboard (with fallback + feedback) ---------- */

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function copyText(text, button) {
    var original = button ? button.textContent : '';
    function feedback(ok) {
      if (!button) return;
      button.textContent = ok ? 'Copied' : 'Copy failed';
      button.classList.add(ok ? 'copied' : 'copy-failed');
      setTimeout(function () {
        button.textContent = original || 'Copy';
        button.classList.remove('copied');
        button.classList.remove('copy-failed');
      }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        function () { feedback(true); },
        function () { feedback(fallbackCopy(text)); }
      );
    } else {
      feedback(fallbackCopy(text));
    }
  }

  function copyButton(text, label) {
    var btn = el('button', 'copy-btn copy-button', label || 'Copy');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Copy: ' + text);
    btn.addEventListener('click', function (event) {
      event.stopPropagation();
      copyText(text, btn);
    });
    return btn;
  }

  function installRow(label, command) {
    var row = el('div', 'install-row install command-line');
    if (label) row.appendChild(el('span', 'install-label', label));
    row.appendChild(el('code', 'install-command install-cmd', command));
    row.appendChild(copyButton(command));
    return row;
  }

  /* ---------- badges / chips ---------- */

  function badges(pkg) {
    var wrap = el('div', 'badges');
    var tests = Number(pkg && pkg.tests) || 0;
    if (isTested(pkg)) {
      wrap.appendChild(el('span', 'badge badge-tested badge-green tests-badge',
        tests + (tests === 1 ? ' test' : ' tests') + ' · tested'));
    } else {
      wrap.appendChild(el('span', 'badge badge-design badge-design-only design-only-badge',
        'design-only · ' + tests + (tests === 1 ? ' test' : ' tests')));
    }
    wrap.appendChild(el('span', 'badge badge-status status', str(pkg.status, 'unknown')));
    return wrap;
  }

  function keywordChips(pkg) {
    var wrap = el('div', 'keywords chips tags');
    var keywords = Array.isArray(pkg && pkg.keywords) ? pkg.keywords : [];
    keywords.forEach(function (keyword) {
      wrap.appendChild(el('span', 'chip keyword tag', keyword));
    });
    return wrap;
  }

  /* ---------- package cards ---------- */

  function packageCard(pkg) {
    var card = el('article', 'package-card card');
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', 'View details for ' + str(pkg.name, 'package'));

    var head = el('div', 'package-head card-head card-top');
    head.appendChild(el('h3', 'package-name name', str(pkg.name, '(unnamed)')));
    head.appendChild(el('span', 'package-version version', 'v' + str(pkg.version, '0.0.0')));
    card.appendChild(head);

    card.appendChild(el('p', 'package-description description desc', str(pkg.description)));
    card.appendChild(badges(pkg));
    card.appendChild(keywordChips(pkg));

    var meta = el('p', 'package-meta meta');
    meta.appendChild(el('span', 'package-author author', 'by ' + str(pkg.author, 'unknown')));
    meta.appendChild(document.createTextNode(' · '));
    meta.appendChild(el('span', 'package-status status', str(pkg.status, 'unknown')));
    card.appendChild(meta);

    card.appendChild(installRow('', installCmd(pkg, 'npx')));

    card.addEventListener('click', function () { openDetail(pkg, card); });
    card.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openDetail(pkg, card);
      }
    });
    return card;
  }

  function gridEl() { return byId('packages-grid') || byId('packages'); }

  function setPackagesStatus(text) {
    var node = byId('packages-status');
    if (node) node.textContent = text;
  }

  function renderPackages(list) {
    var grid = gridEl();
    if (!grid) return;
    grid.textContent = '';
    setPackagesStatus(state.packages.length
      ? 'Showing ' + list.length + ' of ' + state.packages.length + ' packages from index.json.'
      : '');
    if (!list.length) {
      grid.appendChild(el('p', 'empty-state empty no-results',
        state.packages.length
          ? 'No packages match your search.'
          : 'No packages in the registry yet.'));
      return;
    }
    list.forEach(function (pkg) { grid.appendChild(packageCard(pkg)); });
  }

  /* ---------- stats (real index data only) ---------- */

  function renderStats() {
    var count = state.packages.length;
    var tests = state.packages.reduce(function (sum, pkg) {
      return sum + (Number(pkg && pkg.tests) || 0);
    }, 0);
    var maxVersion = state.packages.reduce(function (best, pkg) {
      var v = str(pkg && pkg.version);
      return v && (!best || compareVersions(v, best) > 0) ? v : best;
    }, '');
    if (!maxVersion && state.index && state.index.version !== undefined) {
      maxVersion = String(state.index.version);
    }
    var set = function (id, value) {
      var node = byId(id);
      if (node) node.textContent = value;
    };
    set('stat-packages', String(count));
    set('stat-tests', String(tests));
    set('stat-version', maxVersion || '—');
  }

  function renderError(message) {
    ['stat-packages', 'stat-tests', 'stat-version'].forEach(function (id) {
      var node = byId(id);
      if (node) node.textContent = '—';
    });
    var errorBox = byId('error') || byId('packages-error') || byId('load-error');
    if (errorBox) {
      errorBox.textContent = message;
      errorBox.hidden = false;
      errorBox.classList.remove('hidden');
    }
    setPackagesStatus(message);
    var grid = gridEl();
    if (grid) {
      grid.textContent = '';
      var box = el('div', 'error-state error form-error');
      box.setAttribute('role', 'alert');
      box.appendChild(el('p', 'error-message', message));
      box.appendChild(el('p', 'error-hint',
        'Check that index.json sits next to this page, then reload. ' +
        'Opening the page as a local file:// URL can also block the fetch — serve it over HTTP.'));
      grid.appendChild(box);
    }
  }

  /* ---------- search ---------- */

  function matches(pkg, query) {
    if (!query) return true;
    var haystack = [
      str(pkg.name), str(pkg.description), str(pkg.author), str(pkg.status),
      (Array.isArray(pkg.keywords) ? pkg.keywords.join(' ') : '')
    ].join(' ').toLowerCase();
    return query.toLowerCase().split(/\s+/).filter(Boolean).every(function (word) {
      return haystack.indexOf(word) !== -1;
    });
  }

  function wireSearch() {
    var input = byId('search');
    if (!input) return;
    input.addEventListener('input', function () {
      var query = input.value.trim();
      renderPackages(state.packages.filter(function (pkg) { return matches(pkg, query); }));
    });
  }

  /* ---------- detail modal ---------- */

  function detailRow(list, label, valueNode) {
    var row = el('div', 'detail-row');
    row.appendChild(el('dt', 'detail-label', label));
    var dd = el('dd', 'detail-value');
    if (typeof valueNode === 'string') dd.textContent = valueNode;
    else if (valueNode) dd.appendChild(valueNode);
    row.appendChild(dd);
    list.appendChild(row);
  }

  function safeLink(url) {
    if (/^https?:\/\//i.test(url)) {
      var a = el('a', 'repo-link', url);
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return a;
    }
    return el('span', 'repo-text', url || '—');
  }

  function openDetail(pkg, trigger) {
    var modal = byId('detail');
    if (!modal) return;
    state.lastFocused = trigger || document.activeElement;
    var host = byId('detail-content') || modal;
    host.textContent = '';

    var content = el('div', 'detail-content modal-content detail-panel');
    content.setAttribute('role', 'dialog');
    content.setAttribute('aria-modal', 'true');
    content.setAttribute('aria-label', str(pkg.name, 'Package') + ' details');

    var close = el('button', 'detail-close modal-close close-btn', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close details');
    close.addEventListener('click', closeDetail);
    if (!byId('detail-close')) content.appendChild(close);

    var head = el('div', 'package-head card-head');
    head.appendChild(el('h2', 'package-name name', str(pkg.name, '(unnamed)')));
    head.appendChild(el('span', 'package-version version', 'v' + str(pkg.version, '0.0.0')));
    content.appendChild(head);
    content.appendChild(el('p', 'package-description description desc', str(pkg.description)));
    content.appendChild(badges(pkg));
    content.appendChild(keywordChips(pkg));

    var list = el('dl', 'detail-list');
    detailRow(list, 'Author', str(pkg.author, 'unknown'));
    detailRow(list, 'Status', str(pkg.status, 'unknown'));
    detailRow(list, 'Tests', String(Number(pkg.tests) || 0));
    detailRow(list, 'License', str(pkg.license, '—'));
    detailRow(list, 'Repository', safeLink(str(pkg.repo)));
    detailRow(list, 'Path', str(pkg.path, '—'));
    detailRow(list, 'SHA-256', el('code', 'sha256 checksum', str(pkg.sha256, '—')));
    content.appendChild(list);

    content.appendChild(el('h3', 'install-heading', 'Install'));
    ['npx', 'pip', 'bazel'].forEach(function (kind) {
      content.appendChild(installRow(kind, installCmd(pkg, kind)));
    });

    host.appendChild(content);
    modal.hidden = false;
    modal.classList.remove('hidden');
    modal.classList.add('open');
    modal.classList.add('visible');
    modal.setAttribute('aria-hidden', 'false');
    if (modal.scrollIntoView) {
      try { modal.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* older browsers */ }
    }
    (byId('detail-close') || close).focus();
  }

  function closeDetail() {
    var modal = byId('detail');
    if (!modal) return;
    modal.classList.remove('open');
    modal.classList.remove('visible');
    modal.classList.add('hidden');
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    if (state.lastFocused && state.lastFocused.focus) state.lastFocused.focus();
  }

  function wireDetail() {
    var modal = byId('detail');
    if (!modal) return;
    if (!modal.classList.contains('open')) {
      modal.hidden = true;
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
    }
    modal.addEventListener('click', function (event) {
      if (event.target === modal) closeDetail(); /* overlay click */
    });
    var pageClose = byId('detail-close');
    if (pageClose) pageClose.addEventListener('click', closeDetail);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !modal.hidden) closeDetail();
    });
  }

  /* ---------- publish form (no backend — generates JSON for a PR) ---------- */

  function fieldValue(form, name) {
    var node = null;
    if (form && form.elements && form.elements[name]) node = form.elements[name];
    if (!node) node = byId('pub-' + name) || byId('publish-' + name) || byId('field-' + name) || byId(name);
    return node ? String(node.value || '').trim() : '';
  }

  function publishMessageBox(form) {
    var box = byId('publish-errors') || byId('publish-message') ||
      byId('publish-validation') || byId('publish-status');
    /* Guard: if 'publish-status' is a form field in some layout, never use it. */
    if (box && /^(INPUT|SELECT|TEXTAREA)$/.test(box.tagName || '')) box = null;
    if (!box && form && form.parentNode) {
      box = el('div', 'publish-message validation-message');
      box.id = 'publish-message';
      box.setAttribute('role', 'status');
      form.parentNode.insertBefore(box, form.nextSibling);
    }
    return box;
  }

  function showPublishMessages(form, errors, okText) {
    var box = publishMessageBox(form);
    if (!box) return;
    box.textContent = '';
    box.classList.toggle('error', errors.length > 0);
    box.classList.toggle('form-error', errors.length > 0);
    box.classList.toggle('success', errors.length === 0);
    box.classList.toggle('form-ok', errors.length === 0);
    if (errors.length) {
      var list = el('ul', 'validation-errors');
      errors.forEach(function (err) { list.appendChild(el('li', '', err)); });
      box.appendChild(list);
    } else if (okText) {
      box.appendChild(el('p', 'validation-ok', okText));
    }
  }

  function wirePublish() {
    var form = byId('publish-form');
    var output = byId('publish-output');
    if (!form && !output) return;

    /* Honest note: there is no backend / upload. */
    var note = byId('publish-note');
    if (note && !note.textContent.trim()) {
      note.textContent = 'No backend: this form only generates the index entry JSON. ' +
        'Nothing is uploaded — copy the JSON and open a pull request adding it to index.json.';
    } else if (!note && form &&
        !/no backend/i.test((form.parentNode && form.parentNode.textContent) || '')) {
      note = el('p', 'publish-note note',
        'No backend: this form only generates the index entry JSON. ' +
        'Nothing is uploaded — copy the JSON and open a pull request adding it to index.json.');
      note.id = 'publish-note';
      form.appendChild(note);
    }

    /* Copy button for the generated JSON (use the page's, else add one). */
    var copyBtn = byId('publish-copy') || byId('copy-publish') || byId('publish-copy-btn');
    if (!copyBtn && output && output.parentNode) {
      copyBtn = el('button', 'copy-btn copy-button publish-copy', 'Copy JSON');
      copyBtn.type = 'button';
      copyBtn.id = 'publish-copy';
      output.parentNode.insertBefore(copyBtn, output.nextSibling);
    }
    if (copyBtn) {
      copyBtn.addEventListener('click', function (event) {
        event.preventDefault();
        var text = output ? output.value : '';
        if (!text.trim()) {
          showPublishMessages(form, ['Nothing to copy yet — fill the form and generate the entry first.']);
          return;
        }
        copyText(text, copyBtn);
      });
    }

    if (!form) return;
    form.addEventListener('submit', function (event) {
      event.preventDefault();

      var name = fieldValue(form, 'name').toLowerCase();
      var version = fieldValue(form, 'version');
      var description = fieldValue(form, 'description');
      var author = fieldValue(form, 'author');
      var repo = fieldValue(form, 'repo').replace(/\.git$/, '').replace(/\/$/, '');
      var path = fieldValue(form, 'path') || name;
      var keywords = fieldValue(form, 'keywords')
        .split(/[,\s]+/).map(function (k) { return k.trim().toLowerCase(); })
        .filter(Boolean);
      var testsRaw = fieldValue(form, 'tests');
      var tests = testsRaw === '' ? 0 : Number(testsRaw);
      var status = (fieldValue(form, 'status') || 'design-only').toLowerCase();
      var license = fieldValue(form, 'license') || 'MIT';

      var errors = [];
      if (!name) errors.push('Name is required.');
      else if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
        errors.push('Name must be lowercase letters, digits and hyphens (e.g. rattle-json).');
      }
      if (!version) errors.push('Version is required.');
      else if (!/^\d+\.\d+\.\d+([-.+][0-9A-Za-z-.]+)?$/.test(version)) {
        errors.push('Version must be semver, e.g. 0.1.0.');
      }
      if (!description) errors.push('Description is required.');
      if (!author) errors.push('Author is required.');
      if (!repo) errors.push('Repo is required.');
      else if (!/^https:\/\/github\.com\/[^/\s]+\/[^/\s]+$/.test(repo)) {
        errors.push('Repo must look like https://github.com/<owner>/<repo>.');
      }
      if (!path) errors.push('Path is required (subfolder in the repo, or . for the root).');
      else if (path.indexOf('..') !== -1 || path.charAt(0) === '/') {
        errors.push('Path must be a relative folder inside the repo (no .. or leading /).');
      }
      if (!keywords.length) errors.push('Add at least one keyword (comma separated).');
      if (testsRaw !== '' && (!Number.isInteger(tests) || tests < 0)) {
        errors.push('Tests must be a whole number, 0 or more.');
      }
      if (status !== 'tested' && status !== 'design-only') {
        errors.push('Status must be "tested" or "design-only".');
      }
      if (status === 'tested' && !(tests > 0)) {
        errors.push('Status "tested" needs a test count above 0 — or use "design-only".');
      }

      if (errors.length) {
        showPublishMessages(form, errors);
        if (output) output.value = '';
        return;
      }

      var entry = {
        name: name,
        version: version,
        description: description,
        author: author,
        repo: repo,
        path: path,
        keywords: keywords,
        tests: tests,
        status: status,
        license: license,
        sha256: '',
        install: {
          npx: 'npx -y github:Its2Pawan/rattle-registry install ' + name,
          pip: 'pip install git+' + repo,
          bazel: '@rattle_libraries//' + (path === '.' ? name : path) + ':' + name
        }
      };

      if (output) output.value = JSON.stringify(entry, null, 2);
      showPublishMessages(form, [],
        'Entry generated — copy it into the "packages" array in index.json and open a pull request. ' +
        'No backend: nothing was uploaded. Before the PR, fill in "sha256" with the checksum of your ' +
        'package folder before opening the PR.');
    });
  }

  function wireStaticCopyButtons() {
    var buttons = [];
    try { buttons = document.querySelectorAll('[data-copy-target]'); } catch (e) { return; }
    Array.prototype.forEach.call(buttons, function (btn) {
      if (btn.id === 'publish-copy') return; /* handled by wirePublish */
      btn.addEventListener('click', function (event) {
        event.preventDefault();
        var target = byId(btn.getAttribute('data-copy-target'));
        var text = target ? (target.value !== undefined && target.tagName === 'TEXTAREA'
          ? target.value : target.textContent.trim()) : '';
        if (text) copyText(text, btn);
      });
    });
  }

  /* ---------- boot ---------- */

  function init() {
    wireSearch();
    wireDetail();
    wirePublish();
    wireStaticCopyButtons();

    var grid = gridEl();
    if (grid && !grid.children.length && !byId('packages-status')) {
      grid.appendChild(el('p', 'loading-state', 'Loading packages…'));
    }

    fetch('index.json')
      .then(function (response) {
        if (!response.ok) throw new Error('index.json returned HTTP ' + response.status);
        return response.json();
      })
      .then(function (data) {
        state.index = data || {};
        state.packages = Array.isArray(data && data.packages) ? data.packages : [];
        renderStats();
        var input = byId('search');
        var query = input ? input.value.trim() : '';
        renderPackages(state.packages.filter(function (pkg) { return matches(pkg, query); }));
      })
      .catch(function (error) {
        renderError('Could not load the package index (index.json). ' +
          (error && error.message ? error.message : 'Network or parse error.'));
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
