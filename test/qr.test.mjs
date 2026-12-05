import assert from 'node:assert/strict';
import test from 'node:test';
import { qrMatrix } from '../src/qr.js';

const ADDRESS = `tc${'A1b2C3d4E5f6G7h8'.repeat(9)}`;

test('qrMatrix encodes a tailcat-sized address deterministically', () => {
  const first = qrMatrix(ADDRESS);
  const second = qrMatrix(ADDRESS);

  assert.equal(first.version >= 1 && first.version <= 20, true);
  assert.equal(first.size, 17 + first.version * 4);
  assert.equal(first.size, first.rows.length);
  assert.equal(first.rows.every((row) => row.length === first.size), true);
  assert.equal(first.rows.every((row) => /^[01]+$/.test(row)), true);
  assert.deepEqual(first.rows, second.rows);
});

test('qrMatrix keeps the three finder patterns in the expected corners', () => {
  const matrix = qrMatrix('tcABC');
  const { rows, size } = matrix;

  for (const [row, column] of [
    [0, 0],
    [0, size - 7],
    [size - 7, 0],
  ]) {
    assert.equal(rows[row].slice(column, column + 7), '1111111');
    assert.equal(rows[row + 1].slice(column, column + 7), '1000001');
    assert.equal(rows[row + 2].slice(column, column + 7), '1011101');
    assert.equal(rows[row + 5].slice(column, column + 7), '1000001');
    assert.equal(rows[row + 6].slice(column, column + 7), '1111111');
  }
});

test('qrMatrix works at the smallest version and rejects impossible input', () => {
  const small = qrMatrix('tcABC', { maxVersion: 1 });
  assert.equal(small.version, 1);
  assert.equal(small.size, 21);

  assert.throws(() => qrMatrix(''), /non-empty string/);
  assert.throws(() => qrMatrix('   '), /non-empty string/);
  assert.throws(() => qrMatrix('x'.repeat(5_000), { maxVersion: 20 }), /does not fit/);
  assert.throws(() => qrMatrix('x'.repeat(200), { maxVersion: 1 }), /does not fit/);
});

test('qrMatrix respects a larger error-correction level', () => {
  const matrix = qrMatrix('tcABC', { errorCorrection: 'H', maxVersion: 10 });
  assert.equal(matrix.size, matrix.rows.length);
  assert.equal(matrix.version >= 1, true);
});
