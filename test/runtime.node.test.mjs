import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createNodeRuntime } from '../src/runtime/node.js';

const runtime = createNodeRuntime();

/**
 * @param {string} source - script passed to `node -e`.
 * @param {{stdout?: 'pipe' | object, stderr?: 'pipe' | object}} [stdio] - output modes.
 * @returns {object} process handle.
 */
function spawnNode(source, stdio = {}) {
  return runtime.spawn({
    argv: [process.execPath, '-e', source],
    cwd: process.cwd(),
    env: process.env,
    stdio: {
      stdin: 'ignore',
      stdout: stdio.stdout ?? { maxBytes: 64 * 1024 },
      stderr: stdio.stderr ?? { maxBytes: 64 * 1024 },
    },
    graceMs: 1_000,
  });
}

/**
 * @param {number} ms - delay.
 * @returns {Promise<void>} timer.
 */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test('resolveExecutable accepts an absolute path and rejects unknown names', async () => {
  assert.equal(await runtime.resolveExecutable(process.execPath), path.resolve(process.execPath));
  await assert.rejects(runtime.resolveExecutable('/definitely/not/here/tailcat'), /Cannot find the executable/);
  await assert.rejects(
    runtime.resolveExecutable(`tailcat-webui-no-such-command-${process.pid}`),
    /Cannot find the executable/,
  );
  await assert.rejects(runtime.resolveExecutable('   '), /empty executable name/);
});

test('collected mode keeps the exit code and both output streams', async () => {
  const handle = spawnNode('process.stdout.write("out"); process.stderr.write("err");');
  assert.equal(handle.stdout, null);
  assert.equal(handle.stderr, null);
  assert.equal(typeof handle.collected.stdout.readFrom, 'function');

  const outcome = await handle.done;
  assert.equal(outcome.exitCode, 0);
  assert.equal(handle.collected.stdout.readFrom(0).text, 'out');
  assert.equal(handle.collected.stderr.readFrom(0).text, 'err');
});

test('collected mode reports a non-zero exit code', async () => {
  const handle = spawnNode('process.exit(3)');
  const outcome = await handle.done;
  assert.equal(outcome.exitCode, 3);
});

test('collected mode caps retained bytes but counts everything', async () => {
  const handle = spawnNode('process.stdout.write("x".repeat(2000))', { stdout: { maxBytes: 100 } });
  const outcome = await handle.done;
  assert.equal(outcome.exitCode, 0);
  const read = handle.collected.stdout.readFrom(0);
  assert.equal(read.text.length, 100);
  assert.equal(read.total, 2000);
  assert.equal(handle.collected.stdout.readFrom(50).text.length, 50);
});

test('pipe mode exposes the raw streams and leaves collected empty', async () => {
  const handle = spawnNode('process.stdout.write("line one\\nline two\\n")', { stdout: 'pipe', stderr: 'pipe' });
  assert.notEqual(handle.stdout, null);
  assert.equal(handle.collected, null);

  const chunks = [];
  for await (const chunk of handle.stdout) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  assert.equal(text, 'line one\nline two\n');
  assert.equal((await handle.done).exitCode, 0);
});

test('done reports a spawn failure as an error outcome instead of throwing', async () => {
  const handle = runtime.spawn({
    argv: ['/definitely/not/here/tailcat'],
    cwd: process.cwd(),
    env: process.env,
    stdio: { stdin: 'ignore', stdout: { maxBytes: 1_000 }, stderr: { maxBytes: 1_000 } },
  });
  const outcome = await handle.done;
  assert.equal('error' in outcome, true);
  assert.equal(outcome.error instanceof Error, true);
});

test('an invalid spawn spec throws instead of failing asynchronously', () => {
  assert.throws(() => runtime.spawn({ argv: [] }), /argv\[0\]/);
  assert.throws(() => runtime.spawn({ argv: [''], stdio: {} }), /argv\[0\]/);
});

test('terminate stops a long-running process and waitForExit resolves', async () => {
  const handle = spawnNode('setInterval(() => {}, 1000)', { stdout: 'pipe', stderr: 'pipe' });
  await delay(100);
  handle.terminate();
  const outcome = await handle.waitForExit(AbortSignal.timeout(15_000));
  assert.equal('exitCode' in outcome, true);
});

test('waitForExit rejects when its abort signal fires first', async () => {
  const handle = spawnNode('setInterval(() => {}, 1000)', { stdout: 'pipe', stderr: 'pipe' });
  try {
    await delay(100);
    const controller = new AbortController();
    const waiting = handle.waitForExit(controller.signal);
    controller.abort();
    await assert.rejects(waiting, (error) => {
      assert.ok(error, 'the abort is reported as an error');
      return true;
    });
  } finally {
    handle.terminate();
    await handle.done;
  }
});
