import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeServeTarget, normalizeServeTargets, serveTargetRow } from '../src/serve-targets.js';

test('a serve mapping needs a virtual port and a single dialable target', () => {
  assert.equal(normalizeServeTarget({ virtual: '8080', target: '8081' }), '8080:localhost:8081');
  assert.equal(normalizeServeTarget({ virtual: 8080, target: '127.0.0.1:8081' }), '8080:127.0.0.1:8081');
  assert.equal(normalizeServeTarget({ virtual: '8022', target: '/run/app.sock' }), '8022:unix:/run/app.sock');
  assert.equal(normalizeServeTarget({ virtual: '8022', target: 'unix:/run/app.sock' }), '8022:unix:/run/app.sock');
  assert.equal(normalizeServeTarget('8080:127.0.0.1:8081'), '8080:127.0.0.1:8081');
  assert.equal(normalizeServeTarget('8080:/run/app.sock'), '8080:unix:/run/app.sock');
  assert.equal(normalizeServeTarget({ virtual: '8080', target: '[::1]:8081' }), '8080:[::1]:8081');
});

test('virtual ports must be whole numbers in range', () => {
  assert.throws(() => normalizeServeTarget({ virtual: 0, target: '8081' }), /1 to 65535/);
  assert.throws(() => normalizeServeTarget({ virtual: 65_536, target: '8081' }), /1 to 65535/);
  assert.throws(() => normalizeServeTarget({ virtual: '80a', target: '8081' }), /1 to 65535/);
  assert.throws(() => normalizeServeTarget({ virtual: '', target: '8081' }), /1 to 65535/);
});

test('targets reject empty, relative and oversized values', () => {
  assert.throws(() => normalizeServeTarget({ virtual: '8080', target: '' }), /cannot be empty/);
  assert.throws(() => normalizeServeTarget({ virtual: '8080', target: 'relative.sock' }), /port, host:port/);
  assert.throws(() => normalizeServeTarget({ virtual: '8080', target: 'host:0' }), /target port/);
  assert.throws(() => normalizeServeTarget({ virtual: '8080', target: `x${'y'.repeat(600)}` }), /too long/);
  assert.throws(() => normalizeServeTarget({ virtual: '8080', target: 'host\u0000:80' }), /control character/);
});

test('a mapping string without a virtual port is rejected', () => {
  assert.throws(() => normalizeServeTarget('8080'), /must contain/);
  assert.throws(() => normalizeServeTarget(null), /must be an object/);
});

test('mappings are unique and never reuse a reserved virtual port', () => {
  assert.deepEqual(normalizeServeTargets([{ virtual: '8080', target: '8081' }]), ['8080:localhost:8081']);
  assert.deepEqual(normalizeServeTargets([{ virtual: '8080', target: '8081' }], [13_080]), ['8080:localhost:8081']);
  assert.throws(
    () => normalizeServeTargets([{ virtual: '8080', target: '8081' }, { virtual: '8080', target: '8082' }]),
    /already used/,
  );
  assert.throws(
    () => normalizeServeTargets([{ virtual: '13080', target: '8081' }], [13_080]),
    /reserved/,
  );
  assert.throws(() => normalizeServeTargets(new Array(33).fill('1:2')), /At most 32/);
  assert.throws(() => normalizeServeTargets('not-an-array'), /must be an array/);
});

test('an absent list means no mappings', () => {
  assert.deepEqual(normalizeServeTargets(undefined), []);
});

test('a canonical mapping splits back into the two editable fields', () => {
  assert.deepEqual(serveTargetRow('8080:unix:/run/app.sock'), { virtual: '8080', target: 'unix:/run/app.sock' });
  assert.deepEqual(serveTargetRow('13080:127.0.0.1:8081'), { virtual: '13080', target: '127.0.0.1:8081' });
});
