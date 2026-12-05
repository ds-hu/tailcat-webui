import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { RemoteAccessError } from '../src/errors.js';
import { createTailcatManager } from '../src/manager.js';
import {
  createFakeRuntime,
  createScriptedRuntime,
  deviceKey,
  waitFor,
  withTempDir,
} from './helpers/fake-runtime.mjs';

const ADDRESS = 'tcFixtureAddress012345';
const SECOND_ADDRESS = 'tcSecondAddress01234';
const HEX = '0123456789abcdef'.repeat(4);
const DEVICE = `nodekey:${HEX}`;

/**
 * @param {string} dir - state directory.
 * @param {object} [options] - fixture overrides.
 * @returns {{manager: object, runtime: object, targets: string[]}} manager plus fakes.
 */
function createFixture(dir, options = {}) {
  const runtime =
    options.runtime ??
    createScriptedRuntime({
      address: options.address ?? ADDRESS,
      failServe: options.failServe,
      announce: options.announce,
      onGenkey: options.onGenkey,
    });
  const targets = options.targets ?? ['13080:127.0.0.1:18080'];
  const manager = createTailcatManager({
    config: {
      addressMode: 'ephemeral',
      autoStart: false,
      restartEnabled: false,
      ...(options.config ?? {}),
    },
    stateDir: dir,
    runtime,
    serve: options.serve ?? { targets: () => targets },
    pairing: options.pairing ?? { virtualPort: () => 13_080, localPort: 18_080 },
    installer: options.installer,
    logger: options.logger,
  });
  return { manager, runtime, targets };
}

/**
 * @param {object} manager - manager under test.
 * @returns {Promise<void>} resolves once the tunnel is online.
 */
async function startOnline(manager) {
  await manager.startTunnel();
  await waitFor(() => manager.snapshot().tailcat.phase === 'online');
}

/**
 * @param {string} code - expected error code.
 * @param {number} [status] - expected HTTP status.
 * @returns {(error: any) => true} assertion callback.
 */
function rejectsWith(code, status) {
  return (error) => {
    assert.equal(error.code, code);
    if (status !== undefined) assert.equal(error.status, status);
    return true;
  };
}

/**
 * @param {string} dir - state directory.
 * @returns {string} path of the managed binary.
 */
function managedBinaryPath(dir) {
  return path.join(dir, 'bin', process.platform === 'win32' ? 'tailcat.exe' : 'tailcat');
}

/**
 * @param {string} dir - state directory.
 * @param {string} [version] - reported managed version.
 */
function installFakeManagedBinary(dir, version = 'v0.8.0') {
  const binary = managedBinaryPath(dir);
  fs.mkdirSync(path.dirname(binary), { recursive: true });
  fs.writeFileSync(binary, '#!/bin/sh\necho tailcat version\n', { mode: 0o755 });
  fs.writeFileSync(
    path.join(path.dirname(binary), 'tailcat.json'),
    JSON.stringify({ version, source: 'upstream', installedAt: '2026-12-05T00:00:00.000Z' }),
  );
}

test('the snapshot has exactly the documented sections', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir);
    const snapshot = manager.snapshot();

    assert.deepEqual(Object.keys(snapshot).sort(), [
      'config',
      'devices',
      'installer',
      'now',
      'pairing',
      'preferences',
      'relay',
      'settings',
      'tailcat',
      'warnings',
    ]);
    assert.equal(typeof snapshot.now, 'string');
    assert.equal(snapshot.tailcat.phase, 'stopped');
    assert.equal(snapshot.tailcat.address, null);
    assert.equal(snapshot.pairing, null);
    assert.equal(snapshot.settings.addressMode, 'ephemeral');
    assert.equal(snapshot.settings.sources.addressMode, 'config');
    assert.equal(snapshot.relay.source, 'default');
    assert.equal(snapshot.devices.count, 0);
    assert.equal(snapshot.preferences.derpMapUrl, '');
    assert.equal(snapshot.installer.installed, false);
    assert.deepEqual(snapshot.warnings, []);
    await manager.dispose();
  });
});

test('start and stop move the tunnel through online and stopped', async () => {
  await withTempDir(async (dir) => {
    const { manager, runtime } = createFixture(dir);
    await startOnline(manager);

    const online = manager.snapshot();
    assert.equal(online.tailcat.address, ADDRESS);
    assert.equal(online.pairing.address, ADDRESS);
    assert.equal(online.pairing.port, 13_080);
    assert.equal(online.pairing.localPort, 18_080);
    assert.equal(online.pairing.command, `tailcat forward ${ADDRESS} 18080:13080`);
    assert.equal(online.pairing.qr.size, online.pairing.qr.rows.length);
    assert.deepEqual(online.pairing.targets, ['13080:127.0.0.1:18080']);
    assert.deepEqual(online.tailcat.targets, ['13080:127.0.0.1:18080']);
    assert.equal(runtime.state.serves.length, 1);

    await manager.stopTunnel();
    const stopped = manager.snapshot();
    assert.equal(stopped.tailcat.phase, 'stopped');
    assert.equal(stopped.tailcat.address, null);
    assert.equal(stopped.pairing, null);
    await manager.dispose();
  });
});

test('starting with no serve target fails readably while activate stays quiet', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir, { targets: [] });
    await assert.rejects(manager.startTunnel(), rejectsWith('invalid-settings', 400));
    assert.match(manager.snapshot().tailcat.lastError, /no serve target/i);

    const activation = await manager.activate();
    assert.equal(activation.tailcat.phase, 'error');
    await manager.dispose();
  });
});

test('activate does not throw when the automatic start cannot find a binary', async () => {
  await withTempDir(async (dir) => {
    const runtime = createFakeRuntime({
      resolveExecutable: async () => {
        throw new Error('not found');
      },
    });
    const { manager } = createFixture(dir, {
      runtime,
      config: { autoStart: true, binaryPath: '/missing/tailcat' },
    });

    const snapshot = await manager.activate();
    assert.equal(snapshot.tailcat.phase, 'error');
    assert.match(snapshot.tailcat.lastError, /Cannot find the tailcat executable/);
    await manager.dispose();
  });
});

test('saved settings persist as overrides while the tunnel is stopped', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir);
    const saved = await manager.saveSettings({ fullAddress: true, maxRestartAttempts: 3 });
    assert.equal(saved.settings.fullAddress, true);
    assert.equal(saved.settings.maxRestartAttempts, 3);
    assert.equal(saved.settings.sources.fullAddress, 'panel');
    assert.equal(saved.settings.sources.keyName, 'config');
    assert.equal(saved.tailcat.phase, 'stopped');

    const document = JSON.parse(fs.readFileSync(path.join(dir, 'preferences.json'), 'utf8'));
    assert.equal(document.settings.fullAddress, true);

    const reset = await manager.saveSettings({ fullAddress: null });
    assert.equal(reset.settings.fullAddress, false);
    assert.equal('fullAddress' in reset.preferences.settings, false);
    await manager.dispose();
  });
});

test('invalid settings are rejected before they are saved', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir);
    await assert.rejects(manager.saveSettings({ unknown: true }), rejectsWith('invalid-settings', 400));
    await assert.rejects(manager.saveSettings({ hybrid: true, psk: false }), rejectsWith('invalid-settings', 400));
    await assert.rejects(
      manager.saveSettings({ restartBaseDelayMs: 10_000, restartMaxDelayMs: 2_000 }),
      rejectsWith('invalid-settings', 400),
    );
    assert.deepEqual(manager.snapshot().preferences.settings, {});
    await manager.dispose();
  });
});

test('a host validation hook can reject a save with its own error', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir, {
      serve: {
        targets: () => ['13080:127.0.0.1:18080'],
        validate: (settings) => {
          if (settings.fullAddress) {
            throw new RemoteAccessError('invalid-settings', 'blocked by the host hook', 400);
          }
        },
      },
    });
    await assert.rejects(manager.saveSettings({ fullAddress: true }), /blocked by the host hook/);
    assert.deepEqual(manager.snapshot().preferences.settings, {});
    await manager.dispose();
  });
});

test('a restart field change restarts a running tunnel', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir);
    await startOnline(manager);

    const saved = await manager.saveSettings({ fullAddress: true, verbose: true });
    assert.equal(saved.settings.fullAddress, true);
    assert.equal(saved.settings.verbose, true);
    assert.equal(saved.tailcat.phase, 'online');
    await manager.dispose();
  });
});

test('settings that cannot come online are rolled back and the old tunnel restarts', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir, {
      failServe: (argv) => argv.includes('--verbose'),
    });
    await startOnline(manager);

    await assert.rejects(manager.saveSettings({ verbose: true }), rejectsWith('settings-start-failed', 502));
    const snapshot = manager.snapshot();
    assert.equal(snapshot.settings.verbose, false);
    assert.equal('verbose' in snapshot.preferences.settings, false);
    assert.equal(snapshot.tailcat.phase, 'online');
    await manager.dispose();
  });
});

test('the allow-list is saved, restarts the tunnel, and rejects invalid keys', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir);
    await startOnline(manager);

    const saved = await manager.saveDevices([HEX, `NODEKEY:${HEX.toUpperCase()}`]);
    assert.deepEqual(saved.devices.allow, [DEVICE]);
    assert.equal(saved.devices.enforced, true);
    assert.equal(saved.devices.count, 1);
    await waitFor(() => manager.snapshot().tailcat.phase === 'online');
    assert.equal(manager.snapshot().tailcat.phase, 'online');

    await assert.rejects(manager.saveDevices(['not-a-key']), rejectsWith('invalid-allow-list', 400));
    assert.deepEqual(manager.snapshot().devices.allow, [DEVICE]);
    await manager.dispose();
  });
});

test('an unapplied DERP map is rolled back and the previous map restarts', async () => {
  await withTempDir(async (dir) => {
    const broken = 'https://broken.example/map.json';
    const { manager } = createFixture(dir, {
      failServe: (argv) => argv.includes(`--derpmap-url=${broken}`),
    });
    await startOnline(manager);

    await assert.rejects(manager.saveDerpMapUrl(broken), rejectsWith('derp-map-start-failed', 502));
    const snapshot = manager.snapshot();
    assert.equal(snapshot.preferences.derpMapUrl, '');
    assert.equal(snapshot.relay.source, 'default');
    assert.equal(snapshot.tailcat.phase, 'online');
    await manager.dispose();
  });
});

test('a DERP map saved while stopped stays saved without a restart', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir);
    const saved = await manager.saveDerpMapUrl('https://relay.example/derpmap.json');
    assert.equal(saved.preferences.derpMapUrl, 'https://relay.example/derpmap.json');
    assert.equal(saved.relay.source, 'panel');
    assert.equal(saved.relay.clientEnv, 'TAILCAT_DERPMAP_URL=https://relay.example/derpmap.json');
    assert.equal(saved.tailcat.phase, 'stopped');

    await assert.rejects(manager.saveDerpMapUrl('file:///tmp/map.json'), rejectsWith('invalid-derp-map-url', 400));
    await manager.dispose();
  });
});

test('rotation replaces the address and refuses a region on an ephemeral key', async () => {
  await withTempDir(async (dir) => {
    const { manager, runtime } = createFixture(dir);
    await startOnline(manager);

    await assert.rejects(
      manager.rotateAddress({ regionMode: 'explicit', regionValue: '304' }),
      rejectsWith('invalid-settings', 400),
    );

    runtime.state.address = SECOND_ADDRESS;
    const rotated = await manager.rotateAddress();
    assert.equal(rotated.tailcat.address, SECOND_ADDRESS);
    assert.equal(rotated.pairing.address, SECOND_ADDRESS);
    assert.equal(rotated.tailcat.phase, 'online');
    await manager.dispose();
  });
});

test('install tailcat keeps the previous desired state and uses the managed copy', async () => {
  await withTempDir(async (dir) => {
    installFakeManagedBinary(dir);
    const { manager } = createFixture(dir);
    await startOnline(manager);
    assert.equal(manager.snapshot().tailcat.binary.source, 'managed');

    const installed = await manager.installTailcat();
    assert.equal(installed.installer.installed, true);
    assert.equal(installed.installer.installedVersion, 'v0.8.0');
    await waitFor(() => manager.snapshot().tailcat.phase === 'online');
    await manager.dispose();
  });
});

test('install tailcat refuses a configured binary path', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir, { config: { binaryPath: '/usr/bin/tailcat' } });
    await assert.rejects(manager.installTailcat(), rejectsWith('tailcat-binary-overridden', 409));
    await manager.dispose();
  });
});

test('actions dispatch by name and unknown names are rejected', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir);
    const started = await manager.action('start');
    assert.equal(started.ok, undefined);
    await waitFor(() => manager.snapshot().tailcat.phase === 'online');

    const stopped = await manager.action('stop');
    assert.equal(stopped.tailcat.phase, 'stopped');
    await assert.rejects(manager.action('nope'), rejectsWith('unknown-action', 400));
    await manager.dispose();
  });
});

test('file warnings are aggregated into the snapshot', async () => {
  await withTempDir(async (dir) => {
    fs.writeFileSync(path.join(dir, 'preferences.json'), '{broken');
    fs.writeFileSync(path.join(dir, 'devices.json'), '{broken');
    const { manager } = createFixture(dir);
    const snapshot = manager.snapshot();
    assert.equal(snapshot.warnings.length >= 2, true);
    assert.match(snapshot.warnings.join(' '), /preferences/);
    assert.match(snapshot.warnings.join(' '), /allow-list/);
    await manager.dispose();
  });
});

test('dispose stops the tunnel and rejects later operations', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir);
    await startOnline(manager);
    await manager.dispose();
    await manager.dispose();

    assert.equal(manager.snapshot().tailcat.phase, 'stopped');
    await assert.rejects(manager.startTunnel(), rejectsWith('disposed', 503));
  });
});

test('the standalone target source is the saved mapping list', async () => {
  await withTempDir(async (dir) => {
    const { manager } = createFixture(dir);
    await manager.saveSettings({ extraTargets: ['8080:localhost:8080'] });
    assert.deepEqual(manager.effectiveSettings().extraTargets, ['8080:localhost:8080']);
    await manager.dispose();
  });
});
