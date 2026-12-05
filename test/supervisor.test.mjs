import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { resolveConfig } from '../src/config.js';
import { tailcatKeyPath } from '../src/paths.js';
import { TailcatSupervisor } from '../src/supervisor.js';
import {
  createCollectedHandle,
  createFakeRuntime,
  createScriptedRuntime,
  deviceKey,
  waitFor,
  withTempUserConfigDir,
} from './helpers/fake-runtime.mjs';

const PEER = deviceKey('a');
const SECOND = deviceKey('b');

/**
 * @param {object} [options] - supervisor inputs.
 * @returns {TailcatSupervisor} supervisor wired to scripted collaborators.
 */
function makeSupervisor(options = {}) {
  const config = resolveConfig({ addressMode: 'ephemeral', ...(options.config ?? {}) });
  return new TailcatSupervisor({
    config,
    runtime: options.runtime ?? createFakeRuntime(),
    devices: options.devices ?? { snapshot: () => ({ allow: [] }) },
    targets: () => options.targets ?? ['13080:127.0.0.1:18080'],
    installer: options.installer,
    logger: { info() {}, warn() {}, debug() {} },
  });
}

/**
 * @param {string} peer - peer field.
 * @param {string} [via] - connection path.
 * @returns {string} one open line.
 */
function openLine(peer, via = 'direct:172.18.0.1:44806') {
  return `2026/12/05 00:00:00 [conn] open peer=${peer} proto=tcp port=13080 service=forward via=${via}`;
}

/**
 * @param {object} [options] - close-line fields.
 * @returns {string} one close line.
 */
function closeLine(options = {}) {
  const peer = options.peer ?? PEER;
  const via = options.via === undefined ? '' : ` via=${options.via}`;
  return `2026/12/05 00:00:01 [conn] close peer=${peer} proto=tcp port=13080 service=forward duration=1s${via}`;
}

test('start resolves the binary, then reports the parsed address and version', async () => {
  const runtime = createScriptedRuntime();
  const supervisor = makeSupervisor({ runtime });

  await supervisor.start();
  await waitFor(() => supervisor.snapshot().phase === 'online');
  await waitFor(() => supervisor.snapshot().binary.version === 'v0.8.0');

  const snapshot = supervisor.snapshot();
  assert.equal(snapshot.desired, true);
  assert.equal(snapshot.address, 'tcFakeAddress0123456789');
  assert.equal(snapshot.keyMode, 'ephemeral');
  assert.equal(snapshot.binary.resolved, '/fake/tailcat');
  assert.equal(snapshot.targets[0], '13080:127.0.0.1:18080');
  assert.equal(snapshot.restarts, 0);
  assert.equal(snapshot.nextRestartAt, null);
  await supervisor.dispose();
});

test('the JSON listen line is also accepted as the address source', async () => {
  const runtime = createScriptedRuntime({ announce: 'stdout', address: 'tcJsonAddress123456' });
  const supervisor = makeSupervisor({ runtime });
  await supervisor.start();
  await waitFor(() => supervisor.snapshot().phase === 'online');
  assert.equal(supervisor.snapshot().address, 'tcJsonAddress123456');
  await supervisor.dispose();
});

test('a saved key reports its key mode and the bootstrap region', async () => {
  await withTempUserConfigDir(async () => {
    const keyFile = tailcatKeyPath('tailcat-webui');
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, '{"private":true}\n', { mode: 0o600 });

    const runtime = createScriptedRuntime({ announce: 'saved', address: 'tcSavedAddress123456' });
    const supervisor = makeSupervisor({ runtime, config: { addressMode: 'stable' } });
    await supervisor.start();
    await waitFor(() => supervisor.snapshot().phase === 'online');
    supervisor.onStderr(supervisor.generation, '2026/12/05 00:00:00 # Selected bootstrap relay region 304, Tokyo');

    const snapshot = supervisor.snapshot();
    assert.equal(snapshot.keyMode, 'saved');
    assert.equal(snapshot.address, 'tcSavedAddress123456');
    assert.deepEqual(snapshot.region, { id: 304, name: 'Tokyo' });
    assert.equal(runtime.state.genkeys.length, 0, 'an existing saved key is reused');
    await supervisor.dispose();
  });
});

test('starting without a serve target fails with a readable settings error', async () => {
  const supervisor = makeSupervisor({ targets: [] });
  await assert.rejects(supervisor.start(), (error) => {
    assert.equal(error.code, 'invalid-settings');
    assert.equal(error.status, 400);
    assert.match(error.message, /no serve target/i);
    return true;
  });
  assert.equal(supervisor.snapshot().phase, 'error');
});

test('a missing binary and an old binary produce the documented errors', async () => {
  const missingRuntime = createFakeRuntime({
    resolveExecutable: async () => {
      throw new Error('not found');
    },
  });
  const missing = makeSupervisor({ runtime: missingRuntime, config: { binaryPath: '/opt/tailcat' } });
  await assert.rejects(missing.start(), (error) => {
    assert.equal(error.code, 'tailcat-not-found');
    return true;
  });

  const installer = {
    binaryPath: '/managed/tailcat',
    hasInstalled: () => false,
    system: { status: 'found', compatible: false, version: 'v0.7.0', path: '/usr/bin/tailcat' },
  };
  const old = makeSupervisor({ runtime: createFakeRuntime(), installer });
  await assert.rejects(old.start(), (error) => {
    assert.equal(error.code, 'tailcat-version-too-old');
    return true;
  });
});

test('stop terminates the child and forgets the address', async () => {
  const runtime = createScriptedRuntime();
  const supervisor = makeSupervisor({ runtime });
  await supervisor.start();
  await waitFor(() => supervisor.snapshot().phase === 'online');
  const [handle] = runtime.state.handles;

  await supervisor.stop();
  const snapshot = supervisor.snapshot();
  assert.equal(snapshot.phase, 'stopped');
  assert.equal(snapshot.desired, false);
  assert.equal(snapshot.address, null);
  assert.equal(handle.terminated, 1);
  await supervisor.dispose();
});

test('an unexpected exit retries with exponential backoff and then gives up', async () => {
  const runtime = createScriptedRuntime({ failServe: () => true });
  const config = {
    addressMode: 'ephemeral',
    restartEnabled: true,
    maxRestartAttempts: 2,
    restartBaseDelayMs: 100,
    restartMaxDelayMs: 100,
  };
  const supervisor = makeSupervisor({ runtime, config });

  await supervisor.start();
  await waitFor(() => {
    const snapshot = supervisor.snapshot();
    return snapshot.restarts === 2 && snapshot.phase === 'error';
  });

  const snapshot = supervisor.snapshot();
  assert.equal(snapshot.desired, true);
  assert.equal(snapshot.lastExit.code, 1);
  assert.match(snapshot.lastError, /exited with code 1/);
  assert.equal(snapshot.nextRestartAt, null);
  assert.equal(runtime.state.serves.length, 3);
  await supervisor.dispose();
});

test('access records pair an open with its close and keep the path', async () => {
  const supervisor = makeSupervisor();
  supervisor.generation = 1;
  supervisor.onStderr(1, openLine(PEER));
  supervisor.onStderr(1, closeLine());

  const [entry] = supervisor.snapshot().recent;
  assert.equal(entry.kind, 'connection');
  assert.equal(entry.peer, 'nodekey:aaaaaaaa…aaaa');
  assert.equal(entry.via, 'direct:172.18.0.1:44806');
  assert.equal(entry.durationMs, 1_000);
});

test('an unpaired close reports no path, and tailcat’s sentinel is reported as null', async () => {
  const supervisor = makeSupervisor();
  supervisor.generation = 1;
  supervisor.onStderr(1, closeLine());
  assert.equal(supervisor.snapshot().recent[0].via, null);

  // An open is pending until its close arrives; the sentinel peer and path
  // become null instead of leaking tailcat's placeholders into the console.
  supervisor.onStderr(1, '2026/12/05 00:00:00 [conn] open peer=unknown proto=tcp port=13080 service=forward via=unknown');
  supervisor.onStderr(1, closeLine({ peer: 'unknown' }));
  const paired = supervisor.snapshot().recent[0];
  assert.equal(paired.via, null);
  assert.equal(paired.peer, null);
});

test('a close that carries its own path wins over the open it paired with', async () => {
  const supervisor = makeSupervisor();
  supervisor.generation = 1;
  supervisor.onStderr(1, openLine(PEER, 'derp:sfo'));
  supervisor.onStderr(1, closeLine({ via: 'direct:10.0.0.9:4099' }));
  assert.equal(supervisor.snapshot().recent[0].via, 'direct:10.0.0.9:4099');
});

test('refusals are counted and surfaced', async () => {
  const supervisor = makeSupervisor();
  supervisor.generation = 1;
  supervisor.onStderr(1, `2026/12/05 00:00:00 [peer] refused key=${SECOND} reason=not-in-allow`);
  supervisor.onStderr(1, '2026/12/05 00:00:01 [conn] refused proto=tcp port=9999 service=forward');

  const snapshot = supervisor.snapshot();
  assert.equal(snapshot.refusals, 1);
  assert.equal(snapshot.recent[0].kind, 'refused');
  assert.equal(snapshot.recent[0].reason, 'port-not-served');
  assert.equal(snapshot.recent[1].reason, 'not-in-allow');
});

test('rotate restores the previous saved key when key generation fails', async () => {
  await withTempUserConfigDir(async () => {
    const keyFile = tailcatKeyPath('tailcat-webui');
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, 'OLDKEY', { mode: 0o600 });

    const runtime = createFakeRuntime({
      resolveExecutable: async () => '/fake/tailcat',
      spawn: (spec) => {
        const argv = spec.argv;
        if (argv.includes('version')) return createCollectedHandle({ stdout: 'tailcat version v0.8.0\n' });
        if (argv.includes('genkey')) return createCollectedHandle({ exitCode: 1, stderr: 'genkey failed' });
        throw new Error(`fake runtime: unexpected spawn ${argv.join(' ')}`);
      },
    });
    const supervisor = makeSupervisor({ runtime, config: { addressMode: 'stable' } });

    await assert.rejects(supervisor.rotate(), (error) => {
      assert.equal(error.code, 'tailcat-command-failed');
      return true;
    });
    assert.equal(fs.readFileSync(keyFile, 'utf8'), 'OLDKEY');
    assert.equal(supervisor.snapshot().phase, 'error');
    await supervisor.dispose();
  });
});

test('rotate generates a new key and restarts online', async () => {
  await withTempUserConfigDir(async () => {
    const keyFile = tailcatKeyPath('tailcat-webui');
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, 'OLDKEY', { mode: 0o600 });

    const runtime = createScriptedRuntime({ announce: 'saved', address: 'tcRotatedAddress1234' });
    const supervisor = makeSupervisor({ runtime, config: { addressMode: 'stable' } });

    await supervisor.rotate();
    const snapshot = supervisor.snapshot();
    assert.equal(snapshot.phase, 'online');
    assert.equal(snapshot.address, 'tcRotatedAddress1234');
    assert.equal(runtime.state.genkeys.length, 1);
    await supervisor.dispose();
  });
});

test('dispose is idempotent and leaves the tunnel stopped', async () => {
  const runtime = createScriptedRuntime();
  const supervisor = makeSupervisor({ runtime });
  await supervisor.start();
  await waitFor(() => supervisor.snapshot().phase === 'online');

  await supervisor.dispose();
  await supervisor.dispose();
  assert.equal(supervisor.snapshot().phase, 'stopped');
  assert.equal(supervisor.snapshot().address, null);
});
