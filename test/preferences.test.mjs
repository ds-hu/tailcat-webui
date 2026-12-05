import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createFilePreferenceStore } from '../src/preferences.js';
import { withTempDir } from './helpers/fake-runtime.mjs';

/**
 * Write a preferences document, creating the directory on the way.
 * @param {string} dir - state directory.
 * @param {unknown} document - object or raw text.
 */
function writeDocument(dir, document) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'preferences.json'),
    typeof document === 'string' ? document : JSON.stringify(document),
  );
}

test('the defaults keep the map unset and no settings overrides', async () => {
  await withTempDir((dir) => {
    const store = createFilePreferenceStore({ dir });
    assert.equal(store.snapshot().derpMapUrl, '', 'no saved override means the config or tailcat default applies');
    assert.deepEqual(store.snapshot().settings, {}, 'untouched settings keep following the config');
    assert.equal(store.snapshot().file, path.join(dir, 'preferences.json'));
    assert.deepEqual(store.snapshot().warnings, []);
    assert.equal(store.snapshot().updatedAt, null);
  });
});

test('a custom DERP map URL survives a reload and is trimmed', async () => {
  await withTempDir((dir) => {
    const store = createFilePreferenceStore({ dir });
    store.setDerpMapUrl('  https://relay.example/derpmap.json  ');

    const reopened = createFilePreferenceStore({ dir });
    assert.equal(reopened.snapshot().derpMapUrl, 'https://relay.example/derpmap.json');

    const document = JSON.parse(fs.readFileSync(reopened.file, 'utf8'));
    assert.equal(document.version, 2);
    assert.equal(document.derpMapUrl, 'https://relay.example/derpmap.json');
    assert.equal(typeof document.updatedAt, 'string');
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(reopened.file).mode & 0o777, 0o600);
    }
  });
});

test('an empty DERP map URL clears the saved override', async () => {
  await withTempDir((dir) => {
    const store = createFilePreferenceStore({ dir });
    store.setDerpMapUrl('https://relay.example/derpmap.json');
    store.setDerpMapUrl('   ');
    assert.equal(store.snapshot().derpMapUrl, '');
  });
});

test('the writer rejects a malformed URL without changing the saved value', async () => {
  await withTempDir((dir) => {
    const store = createFilePreferenceStore({ dir });
    store.setDerpMapUrl('https://relay.example/derpmap.json');

    assert.throws(
      () => store.setDerpMapUrl('file:///tmp/derpmap.json'),
      (error) => error instanceof Error && error.code === 'invalid-derp-map-url' && error.status === 400,
    );
    assert.throws(() => store.setDerpMapUrl(undefined), /must be a string/);
    assert.equal(store.snapshot().derpMapUrl, 'https://relay.example/derpmap.json');
  });
});

test('a malformed persisted DERP map URL is ignored with a warning', async () => {
  await withTempDir((dir) => {
    writeDocument(dir, { derpMapUrl: 'file:///tmp/derpmap.json' });

    const logged = [];
    const store = createFilePreferenceStore({ dir, logger: { warn: (...args) => logged.push(args.join(' ')) } });

    assert.equal(store.snapshot().derpMapUrl, '');
    assert.match(store.snapshot().warnings.join(' '), /invalid derpMapUrl/);
    assert.equal(logged.length, 1);
  });
});

test('unknown top-level keys are preserved when the store writes', async () => {
  await withTempDir((dir) => {
    writeDocument(dir, { futurePanel: { density: 'compact' }, derpMapUrl: '' });
    const store = createFilePreferenceStore({ dir });

    store.setDerpMapUrl('https://relay.example/derpmap.json');
    store.setSettings({ verbose: true });

    const document = JSON.parse(fs.readFileSync(store.file, 'utf8'));
    assert.deepEqual(document.futurePanel, { density: 'compact' });
    assert.equal(document.derpMapUrl, 'https://relay.example/derpmap.json');
    assert.equal(document.settings.verbose, true);
  });
});

test('a malformed document falls back to the defaults and warns', async () => {
  await withTempDir((dir) => {
    writeDocument(dir, '{not json');

    const logged = [];
    const store = createFilePreferenceStore({ dir, logger: { warn: (...args) => logged.push(args.join(' ')) } });

    assert.equal(store.snapshot().derpMapUrl, '');
    assert.deepEqual(store.snapshot().settings, {});
    assert.equal(store.snapshot().warnings.length, 1);
    assert.match(store.snapshot().warnings[0], /not valid JSON/);
    assert.equal(logged.length, 1);
  });
});

test('an invalid persisted setting is dropped with a warning', async () => {
  await withTempDir((dir) => {
    writeDocument(dir, { settings: { addressMode: 'rotating', hybrid: 'yes', verbose: true } });

    const logged = [];
    const store = createFilePreferenceStore({ dir, logger: { warn: (...args) => logged.push(args.join(' ')) } });

    assert.deepEqual(store.snapshot().settings, { verbose: true });
    assert.match(store.snapshot().warnings.join(' '), /invalid addressMode/);
    assert.match(store.snapshot().warnings.join(' '), /invalid hybrid/);
    assert.equal(logged.length, 1);
  });
});

test('settings persist as overrides and can be reset to the config', async () => {
  await withTempDir((dir) => {
    const store = createFilePreferenceStore({ dir });
    store.setSettings({ addressMode: 'ephemeral', fullAddress: true, extraTargets: ['8080:localhost:8080'] });

    const reopened = createFilePreferenceStore({ dir });
    assert.equal(reopened.snapshot().settings.addressMode, 'ephemeral');
    assert.equal(reopened.snapshot().settings.fullAddress, true);
    assert.deepEqual(reopened.snapshot().settings.extraTargets, ['8080:localhost:8080']);

    reopened.setSettings({ addressMode: null });
    assert.equal('addressMode' in reopened.snapshot().settings, false, 'null removes the override');
    assert.equal(reopened.snapshot().settings.fullAddress, true);
  });
});

test('the settings writer rejects an unknown key or an impossible mapping', async () => {
  await withTempDir((dir) => {
    const store = createFilePreferenceStore({ dir });

    assert.throws(() => store.setSettings({ typo: true }), /Unknown setting/);
    assert.throws(() => store.setSettings({ extraTargets: [{ virtual: 0, target: 'x' }] }), /1 to 65535/);
    assert.deepEqual(store.snapshot().settings, {});
  });
});

test('the atomic write leaves no temporary files behind', async () => {
  await withTempDir((dir) => {
    const store = createFilePreferenceStore({ dir });
    store.setSettings({ verbose: true });
    store.setDerpMapUrl('https://relay.example/derpmap.json');
    const leftovers = fs.readdirSync(dir).filter((name) => name !== 'preferences.json');
    assert.deepEqual(leftovers, []);
  });
});
