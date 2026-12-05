import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  createFileDeviceStore,
  normalizeDeviceKey,
  parseDeviceKeys,
} from '../src/devices.js';
import { deviceKey, withTempDir } from './helpers/fake-runtime.mjs';

const HEX = '0123456789abcdef'.repeat(4);
const LONG = `nodekey:${HEX}`;
const SHORT = `nodekey:${HEX.slice(0, 63)}`;

test('normalizeDeviceKey accepts nodekey and bare hex, and canonicalizes case', () => {
  assert.equal(normalizeDeviceKey(LONG), `nodekey:${HEX}`);
  assert.equal(normalizeDeviceKey(HEX), `nodekey:${HEX}`);
  assert.equal(normalizeDeviceKey(`  nodekey:${HEX.toUpperCase()}  `), `nodekey:${HEX}`);
});

test('normalizeDeviceKey rejects malformed keys with a 400 error', () => {
  for (const value of [SHORT, 'nodekey:xyz', '', null, 42]) {
    assert.throws(
      () => normalizeDeviceKey(value),
      (error) => error instanceof Error && error.code === 'invalid-allow-list' && error.status === 400,
    );
  }
});

test('parseDeviceKeys ignores blank lines and comments and de-duplicates', () => {
  const text = ['# client keys', '', LONG, `  ${HEX.toUpperCase()}  `, '# trailing comment'].join('\n');
  assert.deepEqual(parseDeviceKeys(text), [`nodekey:${HEX}`]);
});

test('the store starts empty at address-only mode', async () => {
  await withTempDir((dir) => {
    const store = createFileDeviceStore({ dir });
    assert.deepEqual(store.snapshot(), {
      allow: [],
      enforced: false,
      count: 0,
      file: path.join(dir, 'devices.json'),
      updatedAt: null,
      warnings: [],
    });
  });
});

test('the store persists a canonical, private, atomic allow-list', async () => {
  await withTempDir((dir) => {
    const store = createFileDeviceStore({ dir });
    const keys = store.replace([HEX, LONG, `NODEKEY:${HEX.toUpperCase()}`]);
    assert.deepEqual(keys, [`nodekey:${HEX}`]);

    const snapshot = store.snapshot();
    assert.equal(snapshot.count, 1);
    assert.equal(snapshot.enforced, true);
    assert.equal(typeof snapshot.updatedAt, 'string');

    const file = path.join(dir, 'devices.json');
    const document = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(document.version, 1);
    assert.deepEqual(document.allow, [`nodekey:${HEX}`]);
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    }
    const leftovers = fs.readdirSync(dir).filter((name) => name !== 'devices.json');
    assert.deepEqual(leftovers, [], 'the atomic write leaves no temporary file behind');

    const reloaded = createFileDeviceStore({ dir }).snapshot();
    assert.deepEqual(reloaded.allow, [`nodekey:${HEX}`]);
    assert.equal(reloaded.updatedAt, snapshot.updatedAt);
  });
});

test('the store accepts a bare array and drops comment and blank rows', async () => {
  await withTempDir((dir) => {
    fs.writeFileSync(
      path.join(dir, 'devices.json'),
      JSON.stringify(['# comment', '', LONG, `nodekey:${'b'.repeat(64)}`]),
    );
    const snapshot = createFileDeviceStore({ dir }).snapshot();
    assert.deepEqual(snapshot.allow, [LONG, `nodekey:${'b'.repeat(64)}`]);
  });
});

test('the store starts in address-only mode when the file is corrupt', async () => {
  await withTempDir((dir) => {
    fs.writeFileSync(path.join(dir, 'devices.json'), '{not json');
    const snapshot = createFileDeviceStore({ dir }).snapshot();

    assert.deepEqual(snapshot.allow, []);
    assert.equal(snapshot.enforced, false);
    assert.equal(snapshot.warnings.length, 1);
    assert.match(snapshot.warnings[0], /not valid JSON/);
  });
});

test('the store drops invalid keys but keeps the valid ones, and warns', async () => {
  await withTempDir((dir) => {
    fs.writeFileSync(path.join(dir, 'devices.json'), JSON.stringify({ allow: [LONG, 'nope', SHORT] }));
    const snapshot = createFileDeviceStore({ dir }).snapshot();

    assert.deepEqual(snapshot.allow, [LONG]);
    assert.equal(snapshot.warnings.length, 2);
    assert.match(snapshot.warnings[0], /Ignored an invalid key/);
  });
});

test('the store rejects a non-array replacement', async () => {
  await withTempDir((dir) => {
    const store = createFileDeviceStore({ dir });
    assert.throws(
      () => store.replace('not-an-array'),
      (error) => error instanceof Error && error.code === 'invalid-allow-list' && error.status === 400,
    );
    assert.throws(
      () => store.replace([deviceKey('a'), 'bad']),
      (error) => error instanceof Error && error.code === 'invalid-allow-list',
    );
    assert.deepEqual(store.snapshot().allow, [], 'an invalid replacement writes nothing');
  });
});
