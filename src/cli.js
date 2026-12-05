import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { defaultStateDir } from './paths.js';
import { createTailcatWebui } from './server.js';

const DEFAULT_PORT = 17_890;

/** Local port the client binds when it forwards the tunnel to itself. */
const DEFAULT_LOCAL_PORT = 18_080;
const USAGE = `Usage: tailcat-webui [options]

A quiet local console for a tailcat tunnel.

Options:
  --port <number>      Local port for the console (default ${DEFAULT_PORT}).
  --binary <path>      tailcat executable name or path (default "tailcat").
  --state-dir <dir>    Directory for saved settings and devices.
  --open               Open the console in the default browser.
  --no-open            Do not open a browser (the default).
  --version            Print the version.
  --help               Print this help.`;

/**
 * Run the console until the process is interrupted.
 * @param {string[]} [argv] - command-line arguments (without the executable).
 * @param {{stdout: {write: (text: string) => unknown}, stderr: {write: (text: string) => unknown}}} [io] - output sinks.
 * @returns {Promise<number>} process exit code.
 */
export async function main(argv = process.argv.slice(2), io = { stdout: process.stdout, stderr: process.stderr }) {
  const options = parseArguments(argv);
  if (options.help) {
    io.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (options.version) {
    io.stdout.write(`tailcat-webui ${packageVersion()}\n`);
    return 0;
  }

  const logger = {
    info: (message) => io.stdout.write(`${message}\n`),
    warn: (message) => io.stderr.write(`${message}\n`),
  };

  let app = null;
  app = createTailcatWebui({
    config: { binaryPath: options.binaryPath },
    stateDir: options.stateDir,
    port: options.port,
    host: '127.0.0.1',
    logger,
    serve: { targets: () => app.manager.effectiveSettings().extraTargets },
    pairing: derivePairing(() => app?.manager?.effectiveSettings?.().extraTargets),
  });

  let url;
  try {
    url = await app.start();
  } catch (error) {
    io.stderr.write(`${errorMessage(error)}\n`);
    await app.stop().catch(() => {});
    return 1;
  }
  io.stdout.write(`${url}\n`);

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    app.stop().then(
      () => process.exit(0),
      () => process.exit(0),
    );
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  if (options.open) openBrowser(url, logger);
  return 0;
}

/**
 * The ticket a client uses once the tunnel is online. The standalone console
 * exposes the first saved port mapping, so the ticket forwards that virtual
 * port to the client's own loopback; with no saved mapping there is nothing to
 * forward yet and only the address and QR remain. The reader is deferred so the
 * app reference can be filled in after construction.
 * @param {() => string[] | undefined} readTargets - current canonical mapping list.
 * @returns {{ localPort: number, virtualPort: () => number | null }} manager pairing options.
 */
export function derivePairing(readTargets = () => []) {
  return {
    localPort: DEFAULT_LOCAL_PORT,
    virtualPort() {
      let targets;
      try {
        targets = readTargets();
      } catch {
        return null;
      }
      const first = Array.isArray(targets) ? targets[0] : null;
      if (typeof first !== 'string') return null;
      const colon = first.indexOf(':');
      if (colon <= 0) return null;
      const port = Number(first.slice(0, colon));
      return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
    },
  };
}

/**
 * @param {string[]} argv - raw arguments.
 * @returns {{port: number, binaryPath: string, stateDir: string, open: boolean, help: boolean, version: boolean}} parsed options.
 */
function parseArguments(argv) {
  const options = {
    port: DEFAULT_PORT,
    binaryPath: 'tailcat',
    stateDir: defaultStateDir(),
    open: false,
    help: false,
    version: false,
  };
  const list = Array.isArray(argv) ? argv : [];
  for (let index = 0; index < list.length; index += 1) {
    const argument = String(list[index]);
    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }
    if (argument === '--version' || argument === '-v') {
      options.version = true;
      continue;
    }
    if (argument === '--open') {
      options.open = true;
      continue;
    }
    if (argument === '--no-open') {
      options.open = false;
      continue;
    }
    if (argument === '--port' || argument.startsWith('--port=')) {
      const { value, next } = takeValue(list, index, argument, '--port');
      index = next;
      options.port = parsePort(value);
      continue;
    }
    if (argument === '--binary' || argument.startsWith('--binary=')) {
      const { value, next } = takeValue(list, index, argument, '--binary');
      index = next;
      if (value.trim() === '') throw new Error('--binary needs a non-empty value.');
      options.binaryPath = value.trim();
      continue;
    }
    if (argument === '--state-dir' || argument.startsWith('--state-dir=')) {
      const { value, next } = takeValue(list, index, argument, '--state-dir');
      index = next;
      if (value.trim() === '') throw new Error('--state-dir needs a non-empty value.');
      options.stateDir = path.resolve(value.trim());
      continue;
    }
    throw new Error(`Unknown argument "${argument}". Run tailcat-webui --help for usage.`);
  }
  return options;
}

/**
 * @param {string[]} list - arguments.
 * @param {number} index - current index.
 * @param {string} argument - current argument.
 * @param {string} name - flag name for messages.
 * @returns {{ value: string, next: number }} flag value and the index it was read from.
 */
function takeValue(list, index, argument, name) {
  const equals = argument.indexOf('=');
  if (equals !== -1) return { value: argument.slice(equals + 1), next: index };
  const value = list[index + 1];
  if (value === undefined) throw new Error(`Missing value for ${name}.`);
  return { value: String(value), next: index + 1 };
}

/**
 * @param {string} value - port text.
 * @returns {number} validated port.
 */
function parsePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('--port needs a whole number from 1 to 65535.');
  }
  return port;
}

/**
 * Open the console in the platform browser. Failure is reported but never
 * fatal: the URL is already printed and can be opened by hand.
 * @param {string} url - console URL.
 * @param {{warn: (message: string) => void}} logger - logger.
 */
function openBrowser(url, logger) {
  const command =
    process.platform === 'win32'
      ? { file: 'cmd', args: ['/c', 'start', '', url] }
      : process.platform === 'darwin'
        ? { file: 'open', args: [url] }
        : { file: 'xdg-open', args: [url] };
  try {
    const child = spawn(command.file, command.args, { stdio: 'ignore', detached: true, windowsHide: true });
    child.on('error', (error) => logger.warn(`tailcat-webui: could not open a browser: ${errorMessage(error)}`));
    child.unref();
  } catch (error) {
    logger.warn(`tailcat-webui: could not open a browser: ${errorMessage(error)}`);
  }
}

/**
 * @returns {string} package version.
 */
function packageVersion() {
  try {
    const text = fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8');
    return JSON.parse(text).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * @param {unknown} error - thrown value.
 * @returns {string} readable message.
 */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

export { USAGE };
