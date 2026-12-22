'use strict';
/**
 * RattleHub registry — interactive `search` (worker 6).
 *
 * Behaviour (exact):
 *   search <query>              results list, phir wahi se choose + install
 *   search                      saare packages list + choose/install
 *   search --no-install <query> sirf results, prompt bilkul nahi
 *
 * Choose karne ka tareeka (PromptPari):
 *   - stdin+stdout TTY aur raw mode available  -> arrow keys (up/down,
 *     Enter select, q/Esc/Ctrl-C cancel), list in-place redraw hoti hai
 *   - TTY hai par raw mode nahi / TERM=dumb    -> number prompt fallback:
 *     "Install kaun sa? number ya Enter skip: "
 *   - non-TTY (pipe/script/test) ya --no-install -> sirf list print,
 *     prompt KABHI nahi, process input ka wait nahi karta
 *
 * NO_COLOR / FORCE_COLOR=0 / TERM=dumb (lib/spinner.js ka isAnimated):
 * koi colour nahi, koi staggered animation nahi. Arrow selection phir
 * bhi kaam karta hai (bina rang ke), kyunki woh colour nahi, cursor
 * movement hai. Animated list = TTY par lines ek-ek karke reveal.
 *
 * Ye module sirf CHOOSE karke deta hai; asal install bin/cli.js
 * lib/install.js ke installPackages se karta hai (wahi animated flow).
 */

const { scorePackage, similarNames } = require('./commands-core');
const { isAnimated } = require('./spinner');

const NUMBER_PROMPT = 'Install kaun sa? number ya Enter skip: ';
const ARROW_HINT = '↑/↓ choose · Enter install · q/Esc cancel';

/* ------------------------------------------------------------------ */
/* Results (ListLata)                                                  */
/* ------------------------------------------------------------------ */

function packagesOf(index) {
  if (!index || !Array.isArray(index.packages)) {
    throw new Error('Invalid registry index: "packages" must be an array.');
  }
  return index.packages;
}

/**
 * Query ke results package objects me (string nahi).
 * Bina query: saare packages, naam ke order me.
 * Query ke saath: commands-core wala scoring (name > keyword > description).
 */
function searchResults(index, query) {
  const packages = packagesOf(index);
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) {
    return [...packages].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }
  return packages
    .map((pkg) => ({ pkg, score: scorePackage(pkg, needle) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || String(a.pkg.name).localeCompare(String(b.pkg.name)))
    .map((entry) => entry.pkg);
}

/** Ek line: "rattle-json@0.3.0 · 28 tests — Full JSON parser + serializer" */
function formatResultLine(pkg) {
  const parts = [`${pkg.name}@${pkg.version}`];
  if (pkg.tests !== undefined && pkg.tests !== null && pkg.tests !== '') {
    parts.push(`${pkg.tests} tests`);
  }
  let line = parts.join(' · ');
  const description = String(pkg.description || '').replace(/\s+/g, ' ').trim();
  if (description) line += ` — ${description}`;
  return line;
}

function headerLine(results, query) {
  const q = String(query || '').trim();
  if (!q) return `All ${results.length} package${results.length === 1 ? '' : 's'}:`;
  return `Found ${results.length} package${results.length === 1 ? '' : 's'} for "${q}":`;
}

function truncate(line, width) {
  if (!width || width < 8 || line.length <= width) return line;
  return `${line.slice(0, width - 1)}…`;
}

/* ------------------------------------------------------------------ */
/* Mode decision (PromptPari)                                          */
/* ------------------------------------------------------------------ */

/**
 * 'arrow' | 'number' | 'none'
 * Non-TTY par hamesha 'none' — script/test kabhi prompt par atke nahi.
 */
function decideMode({ input, output, env = process.env, noInstall = false, resultsCount = 0 } = {}) {
  if (noInstall || resultsCount === 0) return 'none';
  const tty = Boolean(input && input.isTTY && output && output.isTTY);
  if (!tty) return 'none';
  const rawCapable = typeof input.setRawMode === 'function' && env.TERM !== 'dumb';
  return rawCapable ? 'arrow' : 'number';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------------------------ */
/* Arrow-key selection (ArrowArjun + CancelChotu)                      */
/* ------------------------------------------------------------------ */

/**
 * Raw-mode selector. Resolve: chosen package, ya null (q/Esc/Ctrl-C/EOF).
 * List in-place redraw hoti hai; terminal chhota ho to window scroll
 * hoti hai. Khatm hone par raw mode + cursor hamesha restore.
 */
function chooseWithArrows(results, options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const env = options.env || process.env;
  const animated = isAnimated(output, env);
  const delayMs = options.delayMs !== undefined ? options.delayMs : animated ? 30 : 0;
  const width = output.columns ? Math.max(20, output.columns - 1) : 0;
  const rows = output.rows || 0;
  // Header (2 lines) + hint (1) + margin chhod kar window size.
  const windowSize = rows > 0
    ? Math.max(3, Math.min(results.length, rows - 5))
    : results.length;

  let selected = 0;
  let windowStart = 0;
  let renderedLines = 0;
  let settled = false;

  const CYAN = '\x1b[36m';
  const BOLD = '\x1b[1m';
  const RESET = '\x1b[0m';
  const DIM = '\x1b[2m';

  function renderLines() {
    if (selected < windowStart) windowStart = selected;
    if (selected >= windowStart + windowSize) windowStart = selected - windowSize + 1;
    const lines = [];
    for (let i = windowStart; i < Math.min(results.length, windowStart + windowSize); i++) {
      const text = truncate(formatResultLine(results[i]), width - 2);
      if (i === selected) {
        lines.push(animated ? `${CYAN}❯${RESET} ${BOLD}${text}${RESET}` : `❯ ${text}`);
      } else {
        lines.push(`  ${text}`);
      }
    }
    const position = results.length > windowSize ? ` (${selected + 1}/${results.length})` : '';
    const hint = truncate(`${ARROW_HINT}${position}`, width);
    lines.push(animated ? `${DIM}${hint}${RESET}` : hint);
    return lines;
  }

  return new Promise((resolve) => {
    function cleanup() {
      input.removeListener('data', onData);
      input.removeListener('end', onEnd);
      input.removeListener('close', onEnd);
      try {
        if (typeof input.setRawMode === 'function') input.setRawMode(false);
      } catch { /* terminal pehle hi band ho sakta hai */ }
      try { output.write('\x1b[?25h'); } catch { /* ignore */ } // cursor wapas
      if (typeof input.pause === 'function') input.pause();
    }

    function finish(pkg) {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        output.write(pkg
          ? `\nSelected: ${pkg.name}@${pkg.version}\n`
          : '\nCancelled. Nothing installed.\n');
      } catch { /* ignore */ }
      resolve(pkg);
    }

    function redraw() {
      const lines = renderLines();
      let chunk = '';
      if (renderedLines > 0) chunk += `\x1b[${renderedLines - 1}A`;
      lines.forEach((line, i) => {
        chunk += `\r\x1b[K${line}`;
        if (i < lines.length - 1) chunk += '\n';
      });
      renderedLines = lines.length;
      output.write(chunk);
    }

    function move(delta) {
      selected = (selected + delta + results.length) % results.length; // wrap
      redraw();
    }

    function onEnd() {
      finish(null);
    }

    function onData(chunk) {
      const text = String(chunk);
      let i = 0;
      while (i < text.length && !settled) {
        const ch = text[i];
        if (ch === '\x1b') {
          const seq = text.slice(i, i + 3);
          if (seq === '\x1b[A' || seq === '\x1bOA') { move(-1); i += 3; continue; }
          if (seq === '\x1b[B' || seq === '\x1bOB') { move(1); i += 3; continue; }
          // Akela Esc (ya koi aur escape) = cancel. Arrow keys terminal
          // ek hi chunk me bhejta hai, isliye ye pehchan safe hai.
          finish(null);
          return;
        }
        if (ch === '\x03') { finish(null); return; } // Ctrl-C (raw mode me SIGINT nahi aata)
        if (ch === '\r' || ch === '\n') { finish(results[selected]); return; }
        if (ch === 'q' || ch === 'Q') { finish(null); return; }
        if (ch === 'k') { move(-1); i += 1; continue; }
        if (ch === 'j') { move(1); i += 1; continue; }
        i += 1; // baaki keys ignore
      }
    }

    (async () => {
      try {
        if (typeof input.setEncoding === 'function') input.setEncoding('utf8');
        if (typeof input.setRawMode === 'function') input.setRawMode(true);
        if (typeof input.resume === 'function') input.resume();
        output.write('\x1b[?25l'); // cursor chhupao jab tak choose ho raha hai

        // Animated reveal: lines ek-ek karke (sirf animated TTY par;
        // NO_COLOR/dumb/pipe par delayMs 0, sab ek saath).
        const lines = renderLines();
        for (let i = 0; i < lines.length; i++) {
          output.write(`\r\x1b[K${lines[i]}`);
          if (i < lines.length - 1) {
            output.write('\n');
            if (delayMs > 0) await sleep(delayMs);
          }
        }
        renderedLines = lines.length;
        if (!settled) {
          input.on('data', onData);
          input.on('end', onEnd);
          input.on('close', onEnd);
        }
      } catch {
        finish(null);
      }
    })();
  });
}

/* ------------------------------------------------------------------ */
/* Number fallback (NumberNani + CancelChotu)                          */
/* ------------------------------------------------------------------ */

/** Ek input line ka matlab: {kind:'choose',index} | {kind:'skip'} | {kind:'invalid'} */
function parseNumberChoice(line, count) {
  const text = String(line || '').trim();
  if (text === '' || text === 'q' || text === 'Q' || text.startsWith('\x1b')) {
    return { kind: 'skip' };
  }
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    if (n >= 1 && n <= count) return { kind: 'choose', index: n - 1 };
  }
  return { kind: 'invalid' };
}

/**
 * Number prompt loop. Resolve: chosen package ya null
 * (Enter/q/Esc/EOF = skip, galat number = dobara prompt).
 */
function chooseWithNumber(results, options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;

  return new Promise((resolve) => {
    let buffer = '';
    let ended = false;
    let settled = false;
    const queuedLines = [];
    let waiter = null;

    function cleanup() {
      input.removeListener('data', onData);
      input.removeListener('end', onEnd);
      input.removeListener('close', onEnd);
      if (typeof input.pause === 'function') input.pause();
    }

    function finish(pkg) {
      if (settled) return;
      settled = true;
      cleanup();
      if (pkg) {
        try { output.write(`Selected: ${pkg.name}@${pkg.version}\n`); } catch { /* ignore */ }
      }
      resolve(pkg);
    }

    function deliver() {
      if (waiter && (queuedLines.length > 0 || ended)) {
        const next = waiter;
        waiter = null;
        next(queuedLines.length > 0 ? queuedLines.shift() : null); // null = EOF
      }
    }

    function onData(chunk) {
      buffer += String(chunk);
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        queuedLines.push(buffer.slice(0, newline).replace(/\r$/, ''));
        buffer = buffer.slice(newline + 1);
      }
      deliver();
    }

    function onEnd() {
      if (buffer.length > 0) {
        queuedLines.push(buffer.replace(/\r$/, ''));
        buffer = '';
      }
      ended = true;
      deliver();
    }

    function nextLine() {
      return new Promise((res) => {
        waiter = res;
        deliver();
      });
    }

    (async () => {
      try {
        if (typeof input.setEncoding === 'function') input.setEncoding('utf8');
        if (typeof input.resume === 'function') input.resume();
        input.on('data', onData);
        input.on('end', onEnd);
        input.on('close', onEnd);

        for (;;) {
          output.write(NUMBER_PROMPT);
          const line = await nextLine();
          if (line === null) { finish(null); return; } // EOF = skip
          const choice = parseNumberChoice(line, results.length);
          if (choice.kind === 'choose') { finish(results[choice.index]); return; }
          if (choice.kind === 'skip') { finish(null); return; }
          output.write(`Galat number — 1 se ${results.length} tak choose karo, ya Enter skip.\n`);
        }
      } catch {
        finish(null);
      }
    })();
  });
}

/* ------------------------------------------------------------------ */
/* Orchestration                                                       */
/* ------------------------------------------------------------------ */

/**
 * Results print karo aur (mode ke hisaab se) choose karwao.
 * Return: { results, chosen } — chosen package ya null.
 * Install caller karta hai (lib/install.js ka animated flow reuse).
 */
async function interactiveSearch(index, query, options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const env = options.env || process.env;
  const noInstall = Boolean(options.noInstall);
  const results = searchResults(index, query);
  const q = String(query || '').trim();

  if (results.length === 0) {
    const lines = [`No packages found for "${q}".`];
    const suggestions = similarNames(index, q);
    if (suggestions.length > 0) {
      lines.push('', 'Did you mean:', ...suggestions.map((name) => `  ${name}`));
    }
    lines.push('', 'Run "rattlehub list" to see every package in the registry.');
    output.write(`${lines.join('\n')}\n`);
    return { results, chosen: null };
  }

  const mode = decideMode({ input, output, env, noInstall, resultsCount: results.length });
  const animated = isAnimated(output, env);
  const delayMs = options.delayMs !== undefined ? options.delayMs : animated ? 30 : 0;

  output.write(`${headerLine(results, q)}\n\n`);

  if (mode === 'arrow') {
    // Selector khud animated reveal + redraw sambhalta hai.
    const chosen = await chooseWithArrows(results, { input, output, env, delayMs });
    return { results, chosen };
  }

  // Numbered list (number fallback + plain/non-TTY/--no-install).
  const numberWidth = String(results.length).length;
  for (let i = 0; i < results.length; i++) {
    const num = String(i + 1).padStart(numberWidth, ' ');
    output.write(`${num}. ${formatResultLine(results[i])}\n`);
    if (delayMs > 0 && i < results.length - 1) await sleep(delayMs);
  }

  if (mode === 'number') {
    output.write('\n');
    const chosen = await chooseWithNumber(results, { input, output });
    return { results, chosen };
  }

  return { results, chosen: null }; // 'none': sirf list, prompt kabhi nahi
}

module.exports = {
  searchResults,
  formatResultLine,
  headerLine,
  decideMode,
  parseNumberChoice,
  chooseWithArrows,
  chooseWithNumber,
  interactiveSearch,
  NUMBER_PROMPT,
  ARROW_HINT,
};
