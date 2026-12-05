import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveConfig } from '../src/config.js';
import {
  effectiveSettings,
  mergeSettings,
  normalizeSettingsPatch,
  settingsNeedRestart,
  settingsSources,
  validateEffectiveSettings,
} from '../src/settings.js';

test('untouched settings follow the deployment config', () => {
  const config = resolveConfig({
    addressMode: 'ephemeral',
    psk: false,
    fullAddress: true,
    extraTargets: ['8080:localhost:8080'],
  });
  const value = effectiveSettings(config, {});
  assert.equal(value.addressMode, 'ephemeral');
  assert.equal(value.psk, false);
  assert.equal(value.fullAddress, true);
  assert.deepEqual(value.extraTargets, ['8080:localhost:8080']);
  assert.equal(settingsSources(config, {}).addressMode, 'config');
});

test('saved overrides win field by field', () => {
  const config = resolveConfig({});
  const value = effectiveSettings(config, { addressMode: 'ephemeral', autoStart: false });
  assert.equal(value.addressMode, 'ephemeral');
  assert.equal(value.autoStart, false);
  assert.equal(value.keyName, 'tailcat-webui', 'unset fields still come from the config');
  assert.equal(value.restartBaseDelayMs, 500);
  assert.equal(settingsSources(config, { addressMode: 'ephemeral' }).addressMode, 'panel');
  assert.equal(settingsSources(config, { addressMode: 'ephemeral' }).keyName, 'config');
});

test('patches validate types, ranges and unknown keys', () => {
  assert.deepEqual(normalizeSettingsPatch({ maxRestartAttempts: 0, hybrid: true }), {
    maxRestartAttempts: 0,
    hybrid: true,
  });
  assert.throws(() => normalizeSettingsPatch({ keyName: '   ' }), /cannot be empty/);
  assert.throws(() => normalizeSettingsPatch({ restartBaseDelayMs: 99 }), /100 to 60000/);
  assert.throws(() => normalizeSettingsPatch({ restartMaxDelayMs: 999 }), /1000 to 600000/);
  assert.throws(() => normalizeSettingsPatch({ maxRestartAttempts: 101 }), /0 to 100/);
  assert.throws(() => normalizeSettingsPatch({ unknown: true }), /Unknown setting/);
  assert.throws(() => normalizeSettingsPatch({ addressMode: 'rotating' }), /stable or ephemeral/);
  assert.throws(() => normalizeSettingsPatch(null), /must be an object/);
  assert.throws(() => normalizeSettingsPatch({ extraTargets: [{ virtual: 0, target: 'x' }] }), /1 to 65535/);
});

test('null removes an override when patches merge', () => {
  assert.deepEqual(mergeSettings({ addressMode: 'ephemeral', psk: false }, { addressMode: null }), { psk: false });
});

test('relationships that cannot be checked per field are rejected', () => {
  const config = resolveConfig({});
  assert.throws(
    () => validateEffectiveSettings(effectiveSettings(config, { hybrid: true, psk: false })),
    /hybrid/,
  );
  assert.throws(
    () => validateEffectiveSettings(effectiveSettings(config, { regionMode: 'explicit', regionValue: '' })),
    /Choose a region/,
  );
  assert.throws(
    () =>
      validateEffectiveSettings(
        effectiveSettings(config, { restartBaseDelayMs: 10_000, restartMaxDelayMs: 2_000 }),
      ),
    /cannot be larger/,
  );
  assert.throws(
    () => validateEffectiveSettings(effectiveSettings(config, { extraTargets: ['8080:8081', '8080:8082'] })),
    /already used/,
  );
  assert.throws(
    () =>
      validateEffectiveSettings(
        effectiveSettings(config, { extraTargets: ['13080:127.0.0.1:3000'] }),
        [13_080],
      ),
    /reserved/,
  );
});

test('restart impact is explicit', () => {
  const before = effectiveSettings(resolveConfig({}), {});
  assert.equal(settingsNeedRestart(before, { ...before, fullAddress: true }), true);
  assert.equal(settingsNeedRestart(before, { ...before, extraTargets: ['8080:8081'] }), true);
  assert.equal(settingsNeedRestart(before, { ...before, regionMode: 'explicit', regionValue: '304' }), false);
  assert.equal(settingsNeedRestart(before, { ...before, autoStart: false }), false);
});
