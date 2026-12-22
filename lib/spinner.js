'use strict';
/**
 * RattleHub registry — terminal spinner + progress bar (zero deps).
 *
 * Animated mode sirf tab, jab stream asal TTY ho aur NO_COLOR set na ho.
 * Pipe / redirect / NO_COLOR / FORCE_COLOR=0 / TERM=dumb par animation
 * bilkul band: stage text ek plain line ban kar aata hai (stderr par),
 * koi ANSI escape, koi \r, koi timer nahi — tests jo output pipe karte
 * hain, unka stdout bilkul pehle jaisa rehta hai.
 *
 * Spinner hamesha stderr par likhta hai taaki stdout (search/list/info
 * ka asal output, install ki summary line) kabhi pollute na ho.
 */

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const RESET = '\x1b[0m';
const CLEAR_LINE = '\r\x1b[K';

/**
 * Kya is stream par animation chal sakti hai?
 * NO_COLOR ki maujudgi hi kaafi hai (value chahe khaali ho) —
 * https://no-color.org ka yahi rule hai.
 */
function isAnimated(stream = process.stderr, env = process.env) {
  return Boolean(
    stream &&
      stream.isTTY &&
      !('NO_COLOR' in env) &&
      env.FORCE_COLOR !== '0' &&
      env.TERM !== 'dumb'
  );
}

/** "[██████░░░░] 60%" — done/total ko clamp karke. */
function formatProgressBar(done, total, width = 20) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const safeDone = Math.min(Math.max(0, Number(done) || 0), safeTotal || 0);
  const ratio = safeTotal === 0 ? 1 : safeDone / safeTotal;
  const filled = Math.round(ratio * width);
  const bar = '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled));
  return `[${bar}] ${Math.round(ratio * 100)}%`;
}

/**
 * Success line: animated mode me green ✓ ke saath, plain mode me
 * text bilkul waisa hi jaisa diya gaya (purani output string same).
 */
function formatSuccess(text, animated) {
  return animated ? `${GREEN}✓${RESET} ${text}` : text;
}

/**
 * Ek spinner banao.
 *
 *   const spinner = createSpinner('Downloading…');
 *   spinner.start();              // animated: ghumta frame; plain: ek line
 *   spinner.update('Verifying…'); // animated: text badlo; plain: nayi line
 *   spinner.setProgress(3, 10, 'Extracting files…'); // sirf animated bar
 *   spinner.stop();               // animated: line saaf; plain: kuch nahi
 *   spinner.succeed('Done');      // animated: green ✓; plain: plain line
 *   spinner.fail();               // animated: line saaf (error CLI chhapta hai)
 *
 * Saare methods idempotent hain aur kabhi throw nahi karte — UI ki
 * wajah se asal kaam (download/install) kabhi fail nahi hona chahiye.
 */
function createSpinner(initialText = '', options = {}) {
  const stream = options.stream || process.stderr;
  const env = options.env || process.env;
  const animated = options.animated !== undefined
    ? Boolean(options.animated)
    : isAnimated(stream, env);
  const intervalMs = options.intervalMs || 80;

  let text = String(initialText || '');
  let frame = 0;
  let timer = null;
  let running = false;
  let lastPlainText = null;

  function write(chunk) {
    try {
      stream.write(chunk);
    } catch {
      // Broken pipe waghera par spinner chup rahe, kaam chalta rahe.
    }
  }

  function render() {
    let label = text;
    const columns = stream.columns;
    if (columns && label.length > columns - 4) {
      label = `${label.slice(0, Math.max(0, columns - 5))}…`;
    }
    write(`${CLEAR_LINE}${FRAMES[frame % FRAMES.length]} ${label}`);
    frame += 1;
  }

  function printPlain(line) {
    if (!line || line === lastPlainText) return;
    lastPlainText = line;
    write(`${line}\n`);
  }

  function clearAnimated() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (running) write(CLEAR_LINE);
    running = false;
  }

  return {
    animated,

    start(nextText) {
      if (nextText !== undefined) text = String(nextText);
      if (!animated) {
        printPlain(text);
        running = true;
        return;
      }
      if (running) {
        render();
        return;
      }
      running = true;
      render();
      timer = setInterval(render, intervalMs);
      // Spinner process ko zinda na rakhe — kaam khatm, process khatm.
      if (typeof timer.unref === 'function') timer.unref();
    },

    update(nextText) {
      text = String(nextText);
      if (!animated) {
        printPlain(text);
        return;
      }
      if (running) render();
    },

    /** Files progress bar — plain mode me spam nahi, bilkul chup. */
    setProgress(done, total, label) {
      if (!animated) return;
      const prefix = label || text;
      text = `${prefix} ${formatProgressBar(done, total)} ${done}/${total} files`;
      if (running) render();
    },

    stop() {
      if (animated) clearAnimated();
      else running = false;
    },

    succeed(successText) {
      const line = successText === undefined ? text : String(successText);
      if (animated) {
        clearAnimated();
        write(`${GREEN}✓${RESET} ${line}\n`);
      } else {
        running = false;
        printPlain(line);
      }
    },

    fail(failText) {
      if (animated) {
        clearAnimated();
        if (failText) write(`${RED}✗${RESET} ${failText}\n`);
      } else {
        running = false;
        // Plain mode me error ki asal line CLI chhapta hai; yahan
        // duplicate line nahi. Sirf diya gaya text ho to wahi chhape.
        if (failText) printPlain(String(failText));
      }
    },
  };
}

module.exports = { createSpinner, isAnimated, formatProgressBar, formatSuccess };
