import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_GRACE_MS = 5_000;
const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD';
const DEFAULT_MAX_BYTES = 64 * 1024;

/**
 * The process adapter used by the standalone tools. It implements exactly the
 * contract the manager and the supervisor need, using `child_process` without
 * a shell: callers never get to inject quoting rules or shell built-ins.
 * @returns {{ resolveExecutable: (command: string, env?: NodeJS.ProcessEnv, signal?: AbortSignal) => Promise<string>, spawn: (spec: object) => object }}
 */
export function createNodeRuntime() {
  return {
    resolveExecutable(command, env = process.env, signal) {
      return resolveExecutable(command, env, signal);
    },
    spawn(spec) {
      return spawnProcess(spec);
    },
  };
}

/**
 * Resolve a command name against PATH, or validate an explicit path, without
 * executing anything. On Windows the PATHEXT spellings are tried so a bare
 * `tailcat` can find `tailcat.exe`.
 * @param {string} command - PATH name or absolute/relative path.
 * @param {NodeJS.ProcessEnv} env - environment holding PATH.
 * @param {AbortSignal} [signal] - cancellation.
 * @returns {Promise<string>} absolute executable path.
 * @throws {Error} when nothing executable is found.
 */
async function resolveExecutable(command, env = process.env, signal) {
  if (typeof command !== 'string' || command.trim() === '') {
    throw new Error('Cannot resolve an empty executable name.');
  }
  const name = command.trim();
  for (const candidate of executableCandidates(name, env)) {
    throwIfAborted(signal);
    try {
      const stats = await fsp.stat(candidate);
      if (!stats.isFile()) continue;
      if (process.platform === 'win32') return path.resolve(candidate);
      await fsp.access(candidate, fs.constants.X_OK);
      return path.resolve(candidate);
    } catch {
      // Try the next spelling.
    }
  }
  throw new Error(`Cannot find the executable "${name}".`);
}

/**
 * @param {string} name - command or path.
 * @param {NodeJS.ProcessEnv} env - environment holding PATH and PATHEXT.
 * @returns {string[]} candidate absolute paths in preference order.
 */
function executableCandidates(name, env) {
  const extensions = extensionSpellings(name, env);
  const hasSeparator = name.includes('/') || name.includes('\\');
  if (path.isAbsolute(name) || hasSeparator) {
    const base = path.isAbsolute(name) ? name : path.resolve(name);
    return extensions.map((extension) => base + extension);
  }
  const pathValue = typeof env?.PATH === 'string' ? env.PATH : typeof env?.Path === 'string' ? env.Path : '';
  const directories = pathValue.split(path.delimiter).filter((directory) => directory !== '');
  const candidates = [];
  for (const directory of directories) {
    for (const extension of extensions) candidates.push(path.join(directory, name + extension));
  }
  return candidates;
}

/**
 * @param {string} name - command name.
 * @param {NodeJS.ProcessEnv} env - environment holding PATHEXT.
 * @returns {string[]} extensions to try, with an empty extension first.
 */
function extensionSpellings(name, env) {
  if (process.platform !== 'win32') return [''];
  const configured = typeof env?.PATHEXT === 'string' ? env.PATHEXT : DEFAULT_PATHEXT;
  const extensions = configured
    .split(';')
    .map((extension) => extension.trim().toLowerCase())
    .filter((extension) => extension !== '');
  const lower = name.toLowerCase();
  if (extensions.some((extension) => lower.endsWith(extension))) return [''];
  return ['', ...extensions];
}

/**
 * Spawn one process and wrap it in the handle shape the rest of the package
 * expects. A failed spawn reports through `done` as `{ error }` instead of
 * throwing, matching the contract; only an invalid spec throws.
 * @param {object} spec - spawn specification.
 * @returns {object} process handle.
 */
function spawnProcess(spec) {
  const argv = Array.isArray(spec?.argv) ? spec.argv : [];
  if (argv.length === 0 || typeof argv[0] !== 'string' || argv[0] === '') {
    throw new Error('spawn: argv[0] must be an executable path.');
  }
  const stdoutMode = spec?.stdio?.stdout;
  const stderrMode = spec?.stdio?.stderr;
  const graceMs = Number.isFinite(spec?.graceMs) && spec.graceMs >= 0 ? spec.graceMs : DEFAULT_GRACE_MS;

  const child = spawn(argv[0], argv.slice(1), {
    cwd: spec?.cwd,
    env: spec?.env,
    stdio: ['ignore', stdoutMode === undefined ? 'ignore' : 'pipe', stderrMode === undefined ? 'ignore' : 'pipe'],
    windowsHide: true,
    signal: spec?.signal,
  });

  /** @type {Record<string, object>} */
  const collected = {};
  if (isCollectMode(stdoutMode) && child.stdout) collected.stdout = createCollector(child.stdout, stdoutMode.maxBytes);
  if (isCollectMode(stderrMode) && child.stderr) collected.stderr = createCollector(child.stderr, stderrMode.maxBytes);

  const done = new Promise((resolve) => {
    let settled = false;
    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };
    child.once('error', (error) => finish({ error }));
    child.once('close', (exitCode, signal) => finish({ exitCode, signal }));
  });

  /** Clear the escalation timer once the process is gone. */
  function clearKillTimer() {
    if (killTimer !== null) {
      clearTimeout(killTimer);
      killTimer = null;
    }
  }
  /** @type {ReturnType<typeof setTimeout> | null} */
  let killTimer = null;
  child.once('exit', clearKillTimer);

  /** Terminate politely, then escalate after the grace period. */
  function terminate() {
    if (child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === 'win32') {
      killWindows(child.pid, false);
      killTimer = setTimeout(() => killWindows(child.pid, true), graceMs);
      killTimer.unref?.();
      return;
    }
    try {
      child.kill('SIGTERM');
    } catch {
      // The process may already be gone.
    }
    killTimer = setTimeout(() => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      try {
        child.kill('SIGKILL');
      } catch {
        // The process may already be gone.
      }
    }, graceMs);
    killTimer.unref?.();
  }

  /**
   * Wait for the process to exit, aborting when the optional signal fires.
   * @param {AbortSignal} [signal] - cancellation.
   * @returns {Promise<{ exitCode: number | null }>} exit result.
   */
  function waitForExit(signal) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        callback(value);
      };
      const onAbort = () => finish(reject, abortError(signal));
      signal?.addEventListener('abort', onAbort, { once: true });
      done.then((outcome) => {
        if (outcome && 'error' in outcome) finish(reject, outcome.error);
        else finish(resolve, { exitCode: outcome?.exitCode ?? null });
      });
      if (signal?.aborted) onAbort();
    });
  }

  return {
    stdout: stdoutMode === 'pipe' ? child.stdout : null,
    stderr: stderrMode === 'pipe' ? child.stderr : null,
    collected: Object.keys(collected).length > 0 ? collected : null,
    done,
    terminate,
    waitForExit,
  };
}

/**
 * @param {unknown} mode - stdio mode from the spawn spec.
 * @returns {mode is { maxBytes: number }} whether output is collected in memory.
 */
function isCollectMode(mode) {
  return mode !== null && typeof mode === 'object' && Number.isFinite(mode.maxBytes) && mode.maxBytes >= 0;
}

/**
 * Collect output up to a byte ceiling. Beyond the ceiling the bytes are
 * counted but not stored: a runaway process must not be able to grow the
 * manager's memory, and diagnostics only need the head of the stream.
 * @param {NodeJS.ReadableStream} stream - child output.
 * @param {number} maxBytes - ceiling for retained bytes.
 * @returns {{ readFrom: (offset?: number) => { text: string, total: number } }} reader.
 */
function createCollector(stream, maxBytes) {
  const limit = Number.isFinite(maxBytes) && maxBytes >= 0 ? maxBytes : DEFAULT_MAX_BYTES;
  const chunks = [];
  let length = 0;
  let total = 0;
  stream.on('data', (chunk) => {
    total += chunk.length;
    if (length >= limit) return;
    const room = limit - length;
    const piece = chunk.length > room ? chunk.subarray(0, room) : chunk;
    chunks.push(Buffer.from(piece));
    length += piece.length;
  });
  stream.on('error', () => {
    // An output stream error is not a process failure; done reports the exit.
  });
  return {
    readFrom(offset = 0) {
      const start = Math.max(0, Math.min(Number(offset) || 0, length));
      return { text: Buffer.concat(chunks).subarray(start).toString('utf8'), total };
    },
  };
}

/**
 * Force-kill a whole process tree on Windows.
 * @param {number | undefined} pid - child pid.
 * @param {boolean} force - whether to skip a graceful request.
 */
function killWindows(pid, force) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  const args = ['/pid', String(pid), '/T'];
  if (force) args.push('/F');
  try {
    const killer = spawn('taskkill', args, { stdio: 'ignore', windowsHide: true });
    killer.on('error', () => {
      // taskkill is best effort; the caller's grace timeout is the backstop.
    });
  } catch {
    // Nothing else to try.
  }
}

/**
 * @param {AbortSignal | undefined} signal - cancellation.
 * @returns {Error} an abort-shaped error.
 */
function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

/**
 * @param {AbortSignal | undefined} signal - cancellation.
 * @throws {Error} when already aborted.
 */
function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal);
}
