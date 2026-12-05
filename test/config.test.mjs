import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONFIG_DEFAULTS,
  MIN_TAILCAT_VERSION,
  configView,
  resolveConfig,
} from '../src/config.js';

test('the documented defaults describe the safe common case', () => {
  assert.equal(CONFIG_DEFAULTS.binaryPath, 'tailcat');
  assert.equal(CONFIG_DEFAULTS.keyName, 'tailcat-webui');
  assert.equal(CONFIG_DEFAULTS.addressMode, 'stable');
  assert.equal(CONFIG_DEFAULTS.derpMapUrl, '');
  assert.equal(CONFIG_DEFAULTS.regionMode, 'auto');
  assert.equal(CONFIG_DEFAULTS.regionValue, '');
  assert.equal(CONFIG_DEFAULTS.psk, true);
  assert.equal(CONFIG_DEFAULTS.hybrid, false);
  assert.equal(CONFIG_DEFAULTS.fullAddress, false);
  assert.equal(CONFIG_DEFAULTS.verbose, false);
  assert.deepEqual(CONFIG_DEFAULTS.extraTargets, []);
  assert.equal(CONFIG_DEFAULTS.autoStart, true);
  assert.equal(CONFIG_DEFAULTS.logAccess, true);
  assert.equal(CONFIG_DEFAULTS.restartEnabled, true);
  assert.equal(CONFIG_DEFAULTS.maxRestartAttempts, 10);
  assert.equal(CONFIG_DEFAULTS.restartBaseDelayMs, 500);
  assert.equal(CONFIG_DEFAULTS.restartMaxDelayMs, 30_000);
  assert.equal(MIN_TAILCAT_VERSION, '0.8.0');
  assert.equal(Object.isFrozen(CONFIG_DEFAULTS), true);
});

test('resolveConfig repairs malformed rows instead of throwing', () => {
  const config = resolveConfig({
    binaryPath: '   ',
    keyName: '',
    addressMode: 'rotating',
    derpMapUrl: 'file:///tmp/map.json',
    regionMode: 'nope',
    regionValue: '   ',
    maxRestartAttempts: 1_000,
    restartBaseDelayMs: 1,
    restartMaxDelayMs: 50,
    autoStart: 'yes',
    logAccess: 0,
    restartEnabled: null,
    extraTargets: 'not-an-array',
  });

  assert.equal(config.binaryPath, 'tailcat');
  assert.equal(config.keyName, 'tailcat-webui');
  assert.equal(config.addressMode, 'stable');
  assert.equal(config.derpMapUrl, '');
  assert.equal(config.regionMode, 'auto');
  assert.equal(config.regionValue, '');
  assert.equal(config.maxRestartAttempts, 10);
  assert.equal(config.restartBaseDelayMs, 500);
  assert.equal(config.restartMaxDelayMs, 30_000);
  assert.equal(config.autoStart, true);
  assert.equal(config.logAccess, true);
  assert.equal(config.restartEnabled, true);
  assert.deepEqual(config.extraTargets, []);
});

test('resolveConfig keeps the configured values that are valid', () => {
  const config = resolveConfig({
    binaryPath: '/opt/tailcat/bin/tailcat',
    keyName: 'custom-key',
    addressMode: 'ephemeral',
    derpMapUrl: 'https://relay.example/derp.json',
    regionMode: 'explicit',
    regionValue: '304',
    psk: false,
    fullAddress: true,
    verbose: true,
    extraTargets: ['8080:localhost:8080'],
    autoStart: false,
    logAccess: false,
    restartEnabled: false,
    maxRestartAttempts: 3,
    restartBaseDelayMs: 750,
    restartMaxDelayMs: 9_000,
  });

  assert.deepEqual(config, {
    binaryPath: '/opt/tailcat/bin/tailcat',
    keyName: 'custom-key',
    addressMode: 'ephemeral',
    derpMapUrl: 'https://relay.example/derp.json',
    regionMode: 'explicit',
    regionValue: '304',
    psk: false,
    hybrid: false,
    fullAddress: true,
    verbose: true,
    extraTargets: ['8080:localhost:8080'],
    autoStart: false,
    logAccess: false,
    restartEnabled: false,
    maxRestartAttempts: 3,
    restartBaseDelayMs: 750,
    restartMaxDelayMs: 9_000,
  });
});

test('resolveConfig drops only the mappings a reserved port blocks', () => {
  const config = resolveConfig(
    {
      extraTargets: [
        '13080:127.0.0.1:3000',
        '8080:localhost:8080',
        'not a mapping',
        '8080:localhost:8081',
        '9090:unix:/run/app.sock',
      ],
    },
    { reservedPorts: [13_080] },
  );
  assert.deepEqual(config.extraTargets, ['8080:localhost:8080', '9090:unix:/run/app.sock']);
});

test('resolveConfig keeps the restart ceiling above its base delay', () => {
  const config = resolveConfig({ restartBaseDelayMs: 10_000, restartMaxDelayMs: 2_000 });
  assert.equal(config.restartBaseDelayMs, 10_000);
  assert.equal(config.restartMaxDelayMs, 10_000);
});

test('resolveConfig falls back to auto when an explicit region has no value', () => {
  assert.equal(resolveConfig({ regionMode: 'explicit', regionValue: '' }).regionMode, 'auto');
  assert.equal(resolveConfig({ regionMode: 'hosts', regionValue: 'derp.example' }).regionMode, 'hosts');
});

test('configView never includes the DERP URL or an address', () => {
  const view = configView(
    resolveConfig({ derpMapUrl: 'https://private.example/map.json', binaryPath: '/opt/tailcat', keyName: 'key-one' }),
  );

  assert.equal(view.customDerpMap, true);
  assert.equal(view.binaryPath, '/opt/tailcat');
  assert.equal(view.keyName, 'key-one');
  assert.equal('derpMapUrl' in view, false);
  assert.equal('address' in view, false);
  assert.deepEqual(Object.keys(view).sort(), [
    'addressMode',
    'autoStart',
    'binaryPath',
    'customDerpMap',
    'keyName',
    'logAccess',
    'maxRestartAttempts',
    'restartBaseDelayMs',
    'restartEnabled',
    'restartMaxDelayMs',
  ]);
});
