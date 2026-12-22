#!/usr/bin/env node
'use strict';

/**
 * rattlehub — CLI for RattleHub, an unofficial package registry
 * for the Rattle language, by Its2Pawan.
 *
 * Exit codes: 0 success, 1 runtime error, 2 usage error.
 */

const { loadIndex } = require('../lib/index-loader');
const { listPackages, packageInfo, findPackage } = require('../lib/commands-core');
const { interactiveSearch } = require('../lib/search-interactive');

let VERSION = '0.1.0';
try {
  // eslint-disable-next-line global-require
  VERSION = require('../package.json').version || VERSION;
} catch {
  // Keep the fallback version if package.json is unavailable.
}

const HELP = `rattlehub ${VERSION} — RattleHub, unofficial package registry CLI for the Rattle language, by Its2Pawan

Usage:
  rattlehub <command> [arguments] [--index <https-url>]

Commands:
  search [query] [--no-install]
                            Search packages by name, keyword or description
                            (no query = all packages). In a terminal, choose
                            with up/down + Enter to install right away
                            (q/Esc cancels); piped output never prompts
  list                      List every package in the registry
  info <package>            Show full details for one package
  install <package> [...]   Install one or more packages
  init [folder] [--force] [--name <name>]
                            Scaffold a new package (rattlehub.json, src/, ...)
  publish --name <name> --version <x.y.z> --description <text> --author <author> --repo <url>
                            Print a registry entry JSON for a package (manual)
  publish --auto [--folder <dir>] [--name <name>] [--version <x.y.z>] [...]
                            Auto-publish the package in <dir> (default "."):
                            opens a pull request. Needs RATTLEHUB_TOKEN in
                            the environment (a GitHub token).
  publish --dry-run [--folder <dir>] [...]
                            Validate and preview auto-publish without
                            opening a pull request (no token needed)
  help                      Show this help
  --help, -h                Show this help
  --version, -v             Show the rattlehub version

Options:
  --index <https-url>       Use a remote index.json instead of the bundled one
                            (https only; http:// is rejected). Works with
                            search, list, info and install.
  --no-install              search: only show results, never prompt or install
  --target <dir>            install/search: directory to install into
  --force                   install/search/init: overwrite existing files
  --folder <dir>            publish: package folder (default ".")
  --auto                    publish: auto-publish via pull request
                            (set RATTLEHUB_TOKEN in the environment)
  --dry-run                 publish: preview auto-publish, change nothing

Examples:
  rattlehub list
  rattlehub search
  rattlehub search json
  rattlehub search --no-install json
  rattlehub info rattle-json
  rattlehub install rattle-json rattle-http
  rattlehub search discord --index https://example.com/index.json
  rattlehub init my-package
  rattlehub publish --auto --folder ./my-package
  rattlehub publish --dry-run --folder ./my-package

Note: RattleHub is an unofficial, community registry. It is not
affiliated with, or endorsed by, the Rattle language project.`;

class UsageError extends Error {}

/**
 * Split argv into positional arguments and known flags.
 * Unknown --flags are a usage error (exit 2), never silently ignored.
 */
function parseArgs(argv) {
  const positional = [];
  const options = { index: undefined, target: undefined, force: false };
  const rest = []; // raw args forwarded to publish (minus --index)

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];

    const takeValue = (flag) => {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        const value = arg.slice(eq + 1);
        if (!value) throw new UsageError(`Missing value for ${flag}. Usage: rattlehub <command> ${flag} <value>`);
        return value;
      }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new UsageError(`Missing value for ${flag}. Usage: rattlehub <command> ${flag} <value>`);
      }
      i += 1;
      return next;
    };

    if (arg === '--index' || arg.startsWith('--index=')) {
      options.index = takeValue('--index');
    } else if (arg === '--target' || arg.startsWith('--target=')) {
      options.target = takeValue('--target');
      rest.push(arg);
    } else if (arg === '--force') {
      options.force = true;
      rest.push(arg);
    } else if (arg.startsWith('--')) {
      // Unknown here; publish may define its own flags, so keep them
      // in `rest` and let the command handlers decide.
      positional.push(arg);
      rest.push(arg);
    } else {
      positional.push(arg);
      rest.push(arg);
    }
  }

  return { positional, options, rest };
}

function rejectUnknownFlags(positional, command) {
  const unknown = positional.filter((arg) => arg.startsWith('--'));
  if (unknown.length > 0) {
    throw new UsageError(
      `Unknown option for "${command}": ${unknown.join(', ')}\nRun "rattlehub --help" for usage.`
    );
  }
}

/**
 * Parse a command's own flags from its raw args (rest.slice(1)).
 * parseArgs forwards unknown --flags (and --force) into `rest`, and
 * --target as a bare token without its value, so init/publish parse
 * that array themselves here. Boolean flags take no value; an unknown
 * flag or a missing value is a usage error (exit 2) naming the flag.
 */
function parseCommandFlags(args, command, valueFlags, booleanFlags) {
  const values = {};
  const booleans = new Set();
  const positional = [];

  for (let i = 0; i < args.length; i++) {
    const arg = String(args[i]);
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    if (booleanFlags.has(key)) {
      if (eq !== -1) {
        throw new UsageError(
          `--${key} takes no value. Usage: rattlehub ${command} --${key}\nRun "rattlehub --help" for usage.`
        );
      }
      booleans.add(key);
    } else if (valueFlags.has(key)) {
      let value;
      if (eq !== -1) {
        value = arg.slice(eq + 1);
      } else {
        const next = args[i + 1];
        if (next === undefined || String(next).startsWith('--')) {
          throw new UsageError(
            `Missing value for --${key}. Usage: rattlehub ${command} --${key} <value>`
          );
        }
        value = String(next);
        i += 1;
      }
      if (!value) {
        throw new UsageError(
          `Missing value for --${key}. Usage: rattlehub ${command} --${key} <value>`
        );
      }
      values[key] = value;
    } else {
      throw new UsageError(
        `Unknown option for "${command}": --${key}\nRun "rattlehub --help" for usage.`
      );
    }
  }

  return { values, booleans, positional };
}

function isMissingModule(err, request) {
  return Boolean(
    err &&
      err.code === 'MODULE_NOT_FOUND' &&
      String(err.message || '').includes(request)
  );
}

async function run(argv) {
  const { positional, options, rest } = parseArgs(argv);
  const [command, ...args] = positional;

  if (!command || command === 'help' || command === '--help' || command === '-h') {
    if (command === 'help' && args.length > 0) {
      throw new UsageError(`"help" takes no arguments.\nRun "rattlehub --help" for usage.`);
    }
    console.log(HELP);
    return 0;
  }

  if (command === '--version' || command === '-v' || command === 'version') {
    console.log(VERSION);
    return 0;
  }

  switch (command) {
    case 'search': {
      // search [query] [--no-install] [--target <dir>] [--force]
      // Bina query: saare packages. TTY par arrow-key choose karke wahi
      // se install; non-TTY / --no-install par sirf list, prompt kabhi
      // nahi (lib/search-interactive.js). --target/--force parseArgs
      // pehle hi nikaal chuka hai, isliye args me sirf query bachta hai.
      const noInstall = args.includes('--no-install');
      const queryArgs = args.filter((arg) => arg !== '--no-install');
      rejectUnknownFlags(queryArgs, command);
      const query = queryArgs.join(' ').trim();
      const index = await loadIndex({ index: options.index });
      const { chosen } = await interactiveSearch(index, query, { noInstall });
      if (!chosen) return 0; // list-only, cancel, ya koi result nahi
      // Choose hua to wahi animated install flow jo `install` use karta
      // hai (lib/install.js + lib/spinner.js), koi duplicate code nahi.
      let installPackages;
      try {
        ({ installPackages } = require('../lib/install'));
      } catch (err) {
        if (err && err.code === 'MODULE_NOT_FOUND') {
          throw new Error('Install is not available in this build: lib/install.js is missing.');
        }
        throw err;
      }
      await installPackages(index, [chosen.name], {
        target: options.target,
        force: options.force,
      });
      return 0;
    }

    case 'list': {
      rejectUnknownFlags(args, command);
      if (args.length > 0) {
        throw new UsageError(`"list" takes no arguments. Usage: rattlehub list`);
      }
      const index = await loadIndex({ index: options.index });
      console.log(listPackages(index));
      return 0;
    }

    case 'info': {
      rejectUnknownFlags(args, command);
      if (args.length !== 1) {
        throw new UsageError('Usage: rattlehub info <package>');
      }
      const index = await loadIndex({ index: options.index });
      const output = packageInfo(index, args[0]);
      if (!findPackage(index, args[0])) {
        console.error(output);
        return 1;
      }
      console.log(output);
      return 0;
    }

    case 'install': {
      rejectUnknownFlags(args, command);
      if (args.length === 0) {
        throw new UsageError('Usage: rattlehub install <package> [...] [--target <dir>] [--force]');
      }
      // Lazy require so search/list/info/help keep working even while
      // lib/install.js (worker 3) is not integrated yet.
      let installPackages;
      try {
        ({ installPackages } = require('../lib/install'));
      } catch (err) {
        if (err && err.code === 'MODULE_NOT_FOUND') {
          throw new Error('Install is not available in this build: lib/install.js is missing.');
        }
        throw err;
      }
      const index = await loadIndex({ index: options.index });
      // installPackages prints its own progress/result lines (spinner
      // on stderr when animated, plain stage lines otherwise; see
      // lib/spinner.js); its return value is not printed again (that
      // would duplicate output). Remote --index loading spinner is
      // handled inside loadIndex, so search/list/info get it too.
      await installPackages(index, args, {
        target: options.target,
        force: options.force,
      });
      return 0;
    }

    case 'init': {
      // init [folder] [--force] [--name <name>] — parse raw args
      // (rest.slice(1)) so --force, which parseArgs extracts into
      // options and also forwards into rest, is seen here.
      const initArgs = rest.slice(1); // drop the "init" command itself
      const { values, booleans, positional: initPositional } = parseCommandFlags(
        initArgs,
        command,
        new Set(['name']),
        new Set(['force'])
      );
      if (initPositional.length > 1) {
        throw new UsageError(
          `Unexpected argument: ${initPositional[1]}\nUsage: rattlehub init [folder] [--force] [--name <name>]`
        );
      }
      const folder = initPositional[0] || '.';
      // Lazy require so other commands keep working even while
      // lib/init.js is not integrated yet.
      let initPackage;
      try {
        ({ initPackage } = require('../lib/init'));
      } catch (err) {
        if (isMissingModule(err, '../lib/init')) {
          throw new Error('Init is not available in this build: lib/init.js is missing.');
        }
        throw err;
      }
      if (typeof initPackage !== 'function') {
        throw new Error('Init is not available in this build: lib/init.js does not export initPackage.');
      }
      const result = await initPackage(folder, {
        force: booleans.has('force'),
        name: values.name,
      });
      if (typeof result === 'string' && result) {
        console.log(result);
      } else if (result && typeof result === 'object') {
        if (typeof result.message === 'string' && result.message) {
          console.log(result.message);
        }
        const created = Array.isArray(result.created) ? result.created : [];
        const skipped = Array.isArray(result.skipped) ? result.skipped : [];
        console.log('Created files:');
        if (created.length > 0) {
          for (const file of created) console.log(`  ${file}`);
        } else {
          console.log('  (none)');
        }
        console.log('Skipped files:');
        if (skipped.length > 0) {
          for (const file of skipped) console.log(`  ${file}`);
        } else {
          console.log('  (none)');
        }
      }
      console.log('');
      console.log('Next steps:');
      if (folder !== '.') console.log(`  cd ${folder}`);
      console.log('  1. Edit rattlehub.json (name, version, description, author, repo).');
      console.log('  2. rattlehub publish --auto --folder .');
      return 0;
    }

    case 'publish': {
      // publish defines its own flags; parse raw args (minus --index,
      // which parseArgs already extracted). --target arrives as a bare
      // token (its value was consumed by parseArgs) and --force is
      // forwarded into rest, so both are handled by parseCommandFlags:
      // --target is unknown here, --force is a boolean flag.
      const publishArgs = rest.slice(1); // drop the "publish" command itself
      const flagNames = [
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
      const { values, booleans, positional: publishPositional } = parseCommandFlags(
        publishArgs,
        command,
        new Set([...flagNames, 'folder']),
        new Set(['auto', 'dry-run', 'force'])
      );
      if (publishPositional.length > 0) {
        throw new UsageError(
          `Unexpected argument: ${publishPositional[0]}\nRun "rattlehub --help" for usage.`
        );
      }
      const auto = booleans.has('auto');
      const dryRun = booleans.has('dry-run');

      if (auto || dryRun) {
        // Lazy require so manual publish and other commands keep
        // working even while lib/auto-publish.js is not integrated yet.
        let autoPublish;
        let tokenFromEnv;
        try {
          ({ autoPublish, tokenFromEnv } = require('../lib/auto-publish'));
        } catch (err) {
          if (isMissingModule(err, '../lib/auto-publish')) {
            throw new Error(
              'Auto-publish is not available in this build: lib/auto-publish.js is missing.'
            );
          }
          throw err;
        }
        if (typeof autoPublish !== 'function') {
          throw new Error(
            'Auto-publish is not available in this build: lib/auto-publish.js does not export autoPublish.'
          );
        }
        const flags = {};
        for (const flag of flagNames) {
          if (values[flag] !== undefined) flags[flag] = values[flag];
        }
        if (booleans.has('force')) flags.force = true;
        const result = await autoPublish({
          folder: values.folder || '.',
          flags,
          token: typeof tokenFromEnv === 'function' ? tokenFromEnv() : process.env.RATTLEHUB_TOKEN,
          dryRun: !!dryRun,
        });
        if (typeof result === 'string' && result) {
          console.log(result);
        } else if (result && typeof result === 'object') {
          const message =
            typeof result.message === 'string' && result.message ? result.message : '';
          if (message) console.log(message);
          if (result.prUrl && !message.includes(String(result.prUrl))) {
            console.log(`PR: ${result.prUrl}`);
          }
        }
        return 0;
      }

      if (booleans.has('force')) {
        throw new UsageError(
          `Unknown option for "publish": --force (only valid with --auto/--dry-run)\nRun "rattlehub --help" for usage.`
        );
      }

      // Manual fallback, unchanged: forward the raw args to
      // lib/publish.js. Interface: publishEntry(argsArray) -> string
      // (awaited, so an async implementation also works).
      let publishEntry;
      try {
        ({ publishEntry } = require('../lib/publish'));
      } catch (err) {
        if (err && err.code === 'MODULE_NOT_FOUND') {
          throw new Error('Publish is not available in this build: lib/publish.js is missing.');
        }
        throw err;
      }
      const output = await publishEntry(publishArgs);
      if (typeof output === 'string' && output) console.log(output);
      else if (output && typeof output.message === 'string' && output.message) console.log(output.message);
      return 0;
    }

    default:
      throw new UsageError(
        `Unknown command: "${command}"\nRun "rattlehub --help" for usage.`
      );
  }
}

if (require.main === module) {
  run(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      if (err instanceof UsageError) {
        console.error(`Error: ${err.message}`);
        process.exitCode = 2;
      } else {
        console.error(`Error: ${err && err.message ? err.message : String(err)}`);
        process.exitCode = 1;
      }
    });
}

module.exports = { run, parseArgs, HELP, VERSION };
