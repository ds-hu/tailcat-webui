// Shared fakes for the offline test suite: no real processes are started, no
// network is used, and every file-backed store lives in a temporary directory.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

/**
 * A runtime whose executable resolution and spawns are scripted by the test.
 * Spawn specs and handles are recorded so a test can assert what the caller
 * asked for.
 * @param {{resolveExecutable?: Function, spawn?: Function}} [handlers] - overrides.
 */
export function createFakeRuntime(handlers = {}) {
  const runtime = {
    resolves: [],
    spawns: [],
    resolveExecutable: async (command, env, signal) => {
      runtime.resolves.push(command);
      if (typeof handlers.resolveExecutable === 'function') {
        return handlers.resolveExecutable(command, env, signal);
      }
      return command;
    },
    spawn: (spec) => {
      runtime.spawns.push(spec);
      if (typeof handlers.spawn === 'function') return handlers.spawn(spec, runtime);
      throw new Error(`fake runtime: unexpected spawn ${Array.isArray(spec?.argv) ? spec.argv.join(' ') : ''}`);
    },
  };
  return runtime;
}

/**
 * A process handle backed by PassThrough streams. `terminate()` resolves the
 * process with exit code 0, which is what a cooperative child does.
 * @param {{argv?: string[]}} [options] - handle facts.
 */
export function createFakeHandle(options = {}) {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const collected = { stdout: '', stderr: '' };
  let settle = null;
  let settled = false;
  const done = new Promise((resolve) => {
    settle = resolve;
  });
  const handle = {
    argv: options.argv ?? [],
    stdout,
    stderr,
    collected: {
      stdout: { readFrom: () => ({ text: collected.stdout, total: collected.stdout.length }) },
      stderr: { readFrom: () => ({ text: collected.stderr, total: collected.stderr.length }) },
    },
    done,
    terminated: 0,
    terminate() {
      handle.terminated += 1;
      handle.exit({ exitCode: 0, signal: 'SIGTERM' });
    },
    waitForExit() {
      return done.then((outcome) => {
        if (outcome && 'error' in outcome) throw outcome.error;
        return { exitCode: outcome?.exitCode ?? null };
      });
    },
    writeStdout(text) {
      collected.stdout += `${text}\n`;
      stdout.write(`${text}\n`);
    },
    writeStderr(text) {
      collected.stderr += `${text}\n`;
      stderr.write(`${text}\n`);
    },
    exit(outcome) {
      if (settled) return;
      settled = true;
      settle(outcome);
      stdout.end();
      stderr.end();
    },
  };
  return handle;
}

/**
 * A handle used for commands the runtime runs to completion (version probes,
 * key generation, archive extraction). It settles on the next microtask so the
 * caller can await `done` immediately.
 * @param {{stdout?: string, stderr?: string, exitCode?: number, error?: Error, beforeFinish?: Function}} [options] - scripted outcome.
 */
export function createCollectedHandle(options = {}) {
  const stdout = options.stdout ?? '';
  const stderr = options.stderr ?? '';
  const exitCode = options.exitCode ?? 0;
  const error = options.error ?? null;
  let settled = false;
  let settle = null;
  const done = new Promise((resolve) => {
    settle = resolve;
  });
  queueMicrotask(() => {
    if (settled) return;
    settled = true;
    if (typeof options.beforeFinish === 'function') {
      try {
        options.beforeFinish();
      } catch (thrown) {
        settle({ error: thrown instanceof Error ? thrown : new Error(String(thrown)) });
        return;
      }
    }
    settle(error === null ? { exitCode } : { error });
  });
  return {
    stdout: null,
    stderr: null,
    collected: {
      stdout: { readFrom: () => ({ text: stdout, total: stdout.length }) },
      stderr: { readFrom: () => ({ text: stderr, total: stderr.length }) },
    },
    done,
    terminate() {},
    waitForExit() {
      return done.then((outcome) => ({ exitCode: outcome?.exitCode ?? null }));
    },
  };
}

/**
 * A runtime that behaves like a working tailcat: `version` and `genkey` finish
 * immediately, `serve` stays alive and announces an address on stderr. A test
 * can switch `state.address`, make selected serve processes fail through
 * `failServe`, or run a side effect on key generation.
 * @param {object} [options] - scripted behavior.
 * @param {string} [options.address] - announced tunnel address.
 * @param {string} [options.version] - reported tailcat version.
 * @param {string | ((command: string) => string)} [options.binaryPath] - resolved tailcat path.
 * @param {'new' | 'saved' | 'stdout' | 'none'} [options.announce] - how the address is reported.
 * @param {(argv: string[], state: object) => boolean | {exitCode: number, signal?: string | null}} [options.failServe] - whether a serve process exits at once.
 * @param {(argv: string[], state: object) => void} [options.onGenkey] - side effect before genkey finishes.
 */
export function createScriptedRuntime(options = {}) {
  const state = {
    address: options.address ?? 'tcFakeAddress0123456789',
    version: options.version ?? 'v0.8.0',
    serves: [],
    handles: [],
    genkeys: [],
  };
  const announce = options.announce ?? 'new';
  const runtime = createFakeRuntime({
    resolveExecutable: async (command) => {
      if (typeof options.resolve === 'function') return options.resolve(command);
      if (command === 'tailcat') {
        return typeof options.binaryPath === 'function' ? options.binaryPath(command) : options.binaryPath ?? '/fake/tailcat';
      }
      return command;
    },
    spawn: (spec) => {
      const argv = Array.isArray(spec?.argv) ? spec.argv : [];
      if (argv.includes('version')) {
        return createCollectedHandle({ stdout: `tailcat version ${state.version}\n` });
      }
      if (argv.includes('genkey')) {
        state.genkeys.push(argv);
        return createCollectedHandle({
          beforeFinish: () => {
            if (typeof options.onGenkey === 'function') options.onGenkey(argv, state);
          },
        });
      }
      const handle = createFakeHandle({ argv });
      state.handles.push(handle);
      if (argv.includes('serve')) {
        state.serves.push({ argv, handle });
        const fail = typeof options.failServe === 'function' ? options.failServe(argv, state) : false;
        setImmediate(() => {
          if (fail) {
            handle.exit(typeof fail === 'object' ? fail : { exitCode: 1, signal: null });
            return;
          }
          if (announce === 'none') return;
          if (announce === 'stdout') {
            handle.writeStdout(JSON.stringify({ listenAddr: state.address }));
            return;
          }
          if (announce === 'saved') {
            handle.writeStderr(`2026/12/05 00:00:00 # 🐈 Server listening with saved key "tailcat-webui": ${state.address}`);
            return;
          }
          handle.writeStderr(`2026/12/05 00:00:00 # 🐈 Server listening with new address: ${state.address}`);
        });
      }
      return handle;
    },
  });
  runtime.state = state;
  return runtime;
}

/**
 * Poll a condition without depending on a timer-heavy test.
 * @param {() => boolean | Promise<boolean>} predicate - condition.
 * @param {{timeout?: number, interval?: number}} [options] - bounds.
 * @returns {Promise<void>}
 */
export async function waitFor(predicate, options = {}) {
  const timeout = options.timeout ?? 3_000;
  const interval = options.interval ?? 20;
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() > deadline) throw new Error('waitFor: condition was not met in time');
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

/**
 * Run a test body in a throwaway directory.
 * @param {(dir: string) => unknown} body - test body.
 * @returns {Promise<unknown>} body result.
 */
export async function withTempDir(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tailcat-webui-test-'));
  try {
    return await body(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Run a test body with the platform user-config root redirected to a temporary
 * directory, so saved-key paths never touch the real home directory. The
 * variables are restored even when the body throws.
 * @param {(dir: string) => unknown} body - test body.
 * @returns {Promise<unknown>} body result.
 */
export async function withTempUserConfigDir(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tailcat-webui-home-'));
  const names = ['XDG_CONFIG_HOME', 'APPDATA', 'HOME'];
  const previous = {};
  for (const name of names) previous[name] = process.env[name];
  if (process.platform === 'win32') process.env.APPDATA = dir;
  else if (process.platform === 'darwin') process.env.HOME = dir;
  else process.env.XDG_CONFIG_HOME = dir;
  try {
    return await body(dir);
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Place a dummy node public key.
 * @param {string} nibble - repeated hex character.
 * @returns {string} canonical key.
 */
export function deviceKey(nibble = 'a') {
  return `nodekey:${nibble.repeat(64)}`;
}
