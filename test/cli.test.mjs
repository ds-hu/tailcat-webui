import assert from 'node:assert/strict';
import test from 'node:test';
import { derivePairing } from '../src/cli.js';
import { createTailcatManager } from '../src/manager.js';
import { createScriptedRuntime, waitFor, withTempDir } from './helpers/fake-runtime.mjs';

test('the standalone ticket uses the first saved virtual port', () => {
  const pairing = derivePairing();
  assert.equal(pairing.localPort, 18_080);
  assert.equal(pairing.virtualPort(), null, 'no mapping means no command yet');

  assert.equal(derivePairing(() => []).virtualPort(), null);
  assert.equal(derivePairing(() => undefined).virtualPort(), null);
  assert.equal(
    derivePairing(() => {
      throw new Error('the settings are not readable');
    }).virtualPort(),
    null,
  );
  assert.equal(derivePairing(() => ['13080:127.0.0.1:18080']).virtualPort(), 13_080);
  assert.equal(
    derivePairing(() => ['9090:unix:/run/app.sock', '8080:localhost:8081']).virtualPort(),
    9_090,
    'the ticket is for the first mapping, in order',
  );
  assert.equal(derivePairing(() => ['not-a-mapping']).virtualPort(), null);
  assert.equal(derivePairing(() => ['0:localhost:8080']).virtualPort(), null);
  assert.equal(derivePairing(() => ['70000:localhost:8080']).virtualPort(), null);
});

test('a saved mapping produces the standalone forward command and QR', async () => {
  await withTempDir(async (dir) => {
    /** @type {any} */
    let manager = null;
    const pairing = derivePairing(() => manager?.effectiveSettings?.().extraTargets);
    const runtime = createScriptedRuntime({ address: 'tcPairingAddress01234', announce: 'new' });
    manager = createTailcatManager({
      config: { addressMode: 'ephemeral', autoStart: false, restartEnabled: false },
      stateDir: dir,
      runtime,
      serve: { targets: () => manager.effectiveSettings().extraTargets },
      pairing,
    });

    assert.equal(manager.snapshot().pairing, null, 'a stopped tunnel has no ticket');
    await assert.rejects(manager.startTunnel(), (error) => error.code === 'invalid-settings');

    await manager.saveSettings({ extraTargets: ['13080:127.0.0.1:18080'] });
    await manager.startTunnel();
    await waitFor(() => manager.snapshot().tailcat.phase === 'online');

    const online = manager.snapshot();
    assert.equal(online.pairing.port, 13_080);
    assert.equal(online.pairing.localPort, 18_080);
    assert.equal(online.pairing.command, 'tailcat forward tcPairingAddress01234 18080:13080');
    assert.equal(online.pairing.qr.rows.length, online.pairing.qr.size);
    assert.deepEqual(online.pairing.targets, ['13080:127.0.0.1:18080']);

    await manager.stopTunnel();
    assert.equal(manager.snapshot().pairing, null);
    await manager.dispose();
  });
});
