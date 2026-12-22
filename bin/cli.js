#!/usr/bin/env node
'use strict';

/**
 * rattlehub — CLI for RattleHub, an unofficial package registry
 * for the Rattle language, by Its2Pawan.
 *
 * Exit codes: 0 success, 1 runtime error, 2 usage error.
 */

const { loadIndex } = require('../lib/index-loader');
const { searchPackages, listPackages, packageInfo, findPackage } = require('../lib/commands-core');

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
  search <query>            Search packages by name, keyword or description
  list                      List every package in the registry
  info <package>            Show full details for one package
  install <package> [...]   Install one or more packages
  publish --name <name> --version <x.y.z> --description <text> --author <author> --repo <url>
                            Print a registry entry JSON for a package
  help                      Show this help
  --help, -h                Show this help
  --version, -v             Show the rattlehub version

Options:
  --index <https-url>       Use a remote index.json instead of the bundled one
                            (https only; http:// is rejected). Works with
                            search, list, info and install.
  --target <dir>            install: directory to install into
  --force                   install: overwrite existing files

Examples:
  rattlehub list
  rattlehub search json
  rattlehub info rattle-json
  rattlehub install rattle-json rattle-http
  rattlehub search discord --index https://example.com/index.json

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
      rejectUnknownFlags(args, command);
      const query = args.join(' ').trim();
      if (!query) {
        throw new UsageError('Missing search query. Usage: rattlehub search <query>');
      }
      const index = await loadIndex({ index: options.index });
      const output = searchPackages(index, query);
      console.log(output);
      return output.startsWith('Error:') ? 1 : 0;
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
      // installPackages prints its own progress/result lines; its
      // return value is not printed again (that would duplicate output).
      await installPackages(index, args, {
        target: options.target,
        force: options.force,
      });
      return 0;
    }

    case 'publish': {
      // publish defines its own flags; forward raw args (minus --index,
      // which parseArgs already extracted) to worker 4's module.
      // Interface: publishEntry(argsArray) -> string (awaited, so an
      // async implementation also works).
      let publishEntry;
      try {
        ({ publishEntry } = require('../lib/publish'));
      } catch (err) {
        if (err && err.code === 'MODULE_NOT_FOUND') {
          throw new Error('Publish is not available in this build: lib/publish.js is missing.');
        }
        throw err;
      }
      const publishArgs = rest.slice(1); // drop the "publish" command itself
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
