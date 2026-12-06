import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { RemoteAccessError } from '../src/errors.js';
import { createTailcatWebui } from '../src/server.js';
import { withTempDir } from './helpers/fake-runtime.mjs';

/**
 * A manager stand-in: the HTTP layer must not care how the tunnel is managed.
 */
function createFakeManager() {
  const calls = { activate: 0, dispose: 0, actions: [] };
  const state = {
    now: '2026-12-05T00:00:00.000Z',
    config: { binaryPath: 'tailcat' },
    tailcat: { phase: 'stopped', address: null },
  };
  return {
    calls,
    snapshot: () => ({ ...state }),
    activate: async () => {
      calls.activate += 1;
      return state;
    },
    dispose: async () => {
      calls.dispose += 1;
    },
    action: async (action, payload) => {
      calls.actions.push({ action, payload });
      if (action === 'unknown') throw new RemoteAccessError('unknown-action', 'Unknown action "unknown".', 400);
      if (action === 'broken') throw new Error('the tunnel broke');
      return { ...state, action };
    },
  };
}

/**
 * Build a throwaway static root with the layouts the console may ship.
 * @param {string} dir - parent directory.
 * @returns {string} static root.
 */
function createWebRoot(dir) {
  const root = path.join(dir, 'web');
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>console</title>');
  fs.writeFileSync(path.join(root, 'assets', 'app.js'), 'console.log("app");');
  fs.writeFileSync(path.join(root, 'assets', 'style.css'), 'body{color:#000}');
  fs.writeFileSync(path.join(root, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  fs.writeFileSync(
    path.join(root, 'icon.png'),
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  );
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'do not serve');
  return root;
}

/**
 * @param {number} port - bound port.
 * @param {{method?: string, path?: string, headers?: object, body?: string, setHost?: boolean}} [options] - request facts.
 * @returns {Promise<{status: number, headers: object, body: string}>} response.
 */
function request(port, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: options.method ?? 'GET',
        path: options.path ?? '/',
        headers: options.headers ?? {},
        setHost: options.setHost !== false,
        agent: false,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
        );
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

/**
 * @param {object} [options] - server options.
 * @returns {Promise<{app: object, port: number, manager: object}>} started console.
 */
async function startServer(options = {}) {
  const manager = options.manager ?? createFakeManager();
  const app = createTailcatWebui({ manager, port: 0, webRoot: options.webRoot, logger: options.logger });
  await app.start();
  const address = app.server.address();
  return { app, port: address.port, manager };
}

test('start reports the URL and activates the manager once', async () => {
  await withTempDir(async (dir) => {
    const { app, port, manager } = await startServer({ webRoot: createWebRoot(dir) });
    assert.equal(app.url, `http://127.0.0.1:${port}/`);
    assert.equal(manager.calls.activate, 1);

    const response = await request(port, { path: '/api/state' });
    assert.equal(response.status, 200);
    const body = JSON.parse(response.body);
    assert.equal(body.ok, true);
    assert.equal(body.tailcat.phase, 'stopped');
    assert.deepEqual(body.server, { url: app.url, host: '127.0.0.1', port });

    await app.stop();
    assert.equal(app.url, null);
    assert.equal(manager.calls.dispose, 0, 'an injected manager keeps its own lifecycle');
  });
});

test('health and state answer with JSON and the security headers', async () => {
  await withTempDir(async (dir) => {
    const { app, port } = await startServer({ webRoot: createWebRoot(dir) });

    const health = await request(port, { path: '/api/health' });
    assert.equal(health.status, 200);
    assert.equal(JSON.parse(health.body).ok, true);

    const state = await request(port, { path: '/api/state' });
    assert.match(state.headers['content-type'], /application\/json/);
    assert.equal(state.headers['cache-control'], 'no-store');
    assert.equal(state.headers['x-content-type-options'], 'nosniff');
    assert.equal(state.headers['referrer-policy'], 'no-referrer');
    assert.match(state.headers['content-security-policy'], /default-src 'self'/);
    assert.equal('access-control-allow-origin' in state.headers, false);
    assert.deepEqual(
      Object.keys(state.headers).filter((name) => name.startsWith('set-')),
      [],
      'the console never writes a response header that stores client state',
    );
    await app.stop();
  });
});

test('the Host header must name this loopback console', async () => {
  await withTempDir(async (dir) => {
    const { app, port } = await startServer({ webRoot: createWebRoot(dir) });

    assert.equal((await request(port, { headers: { host: `127.0.0.1:${port}` } })).status, 200);
    assert.equal((await request(port, { headers: { host: `localhost:${port}` } })).status, 200);
    assert.equal((await request(port, { headers: { host: `[::1]:${port}` } })).status, 200);
    assert.equal((await request(port, { headers: { host: `evil.example:${port}` } })).status, 421);
    assert.equal((await request(port, { headers: { host: `127.0.0.1:${port + 1}` } })).status, 421);
    assert.equal((await request(port, { headers: { host: '127.0.0.1' } })).status, 421);
    // HTTP/1.1 without Host is refused by Node's parser before the route runs.
    assert.equal((await request(port, { setHost: false })).status, 400);
    await app.stop();
  });
});

test('the action endpoint requires JSON, a same-origin caller, and the custom header', async () => {
  await withTempDir(async (dir) => {
    const { app, port, manager } = await startServer({ webRoot: createWebRoot(dir) });
    const pathWithAction = '/api/action';
    const body = JSON.stringify({ action: 'start' });
    const good = {
      'content-type': 'application/json',
      'x-tailcat-webui': '1',
    };

    const accepted = await request(port, { method: 'POST', path: pathWithAction, headers: good, body });
    assert.equal(accepted.status, 200);
    assert.equal(JSON.parse(accepted.body).ok, true);
    assert.equal(manager.calls.actions.length, 1);
    assert.equal(manager.calls.actions[0].action, 'start');
    assert.equal(manager.calls.actions[0].payload.action, 'start');

    assert.equal(
      (await request(port, { method: 'POST', path: pathWithAction, headers: { 'content-type': 'text/plain', 'x-tailcat-webui': '1' }, body })).status,
      403,
    );
    assert.equal(
      (await request(port, { method: 'POST', path: pathWithAction, headers: { 'content-type': 'application/json' }, body })).status,
      403,
    );
    assert.equal(
      (await request(port, {
        method: 'POST',
        path: pathWithAction,
        headers: { ...good, origin: 'http://evil.example' },
        body,
      })).status,
      403,
    );
    assert.equal(
      (await request(port, {
        method: 'POST',
        path: pathWithAction,
        headers: { ...good, origin: 'https://127.0.0.1:443' },
        body,
      })).status,
      403,
    );
    assert.equal(
      (await request(port, {
        method: 'POST',
        path: pathWithAction,
        headers: { ...good, origin: `http://127.0.0.1:${port}` },
        body,
      })).status,
      200,
    );
    await app.stop();
  });
});

test('the action endpoint maps body and manager failures to status codes', async () => {
  await withTempDir(async (dir) => {
    const { app, port } = await startServer({ webRoot: createWebRoot(dir) });
    const headers = { 'content-type': 'application/json; charset=utf-8', 'x-tailcat-webui': '1' };

    const invalid = await request(port, { method: 'POST', path: '/api/action', headers, body: 'not json' });
    assert.equal(invalid.status, 400);
    assert.equal(JSON.parse(invalid.body).error.code, 'invalid-json');

    const noAction = await request(port, { method: 'POST', path: '/api/action', headers, body: '{"value":1}' });
    assert.equal(noAction.status, 400);

    const unknown = await request(port, {
      method: 'POST',
      path: '/api/action',
      headers,
      body: JSON.stringify({ action: 'unknown' }),
    });
    assert.equal(unknown.status, 400);
    assert.equal(JSON.parse(unknown.body).error.code, 'unknown-action');

    const broken = await request(port, {
      method: 'POST',
      path: '/api/action',
      headers,
      body: JSON.stringify({ action: 'broken' }),
    });
    assert.equal(broken.status, 500);
    assert.equal(JSON.parse(broken.body).error.code, 'internal-error');

    const large = await request(port, {
      method: 'POST',
      path: '/api/action',
      headers,
      body: JSON.stringify({ action: 'start', padding: 'x'.repeat(70 * 1024) }),
    });
    assert.equal(large.status, 413);
    assert.equal(JSON.parse(large.body).error.code, 'payload-too-large');

    const wrongMethod = await request(port, { method: 'GET', path: '/api/action' });
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.allow, 'POST');
    await app.stop();
  });
});

test('static files are served with the right types and no directory escapes', async () => {
  await withTempDir(async (dir) => {
    const webRoot = createWebRoot(dir);
    const { app, port } = await startServer({ webRoot });

    const index = await request(port, { path: '/' });
    assert.equal(index.status, 200);
    assert.match(index.headers['content-type'], /text\/html/);
    assert.equal(index.headers['cache-control'], 'no-store');
    assert.match(index.body, /console/);

    assert.equal((await request(port, { path: '/index.html' })).status, 200);

    const script = await request(port, { path: '/assets/app.js' });
    assert.equal(script.status, 200);
    assert.match(script.headers['content-type'], /text\/javascript/);
    assert.match(script.body, /console\.log/);

    const style = await request(port, { path: '/assets/style.css' });
    assert.equal(style.status, 200);
    assert.match(style.headers['content-type'], /text\/css/);

    const icon = await request(port, { path: '/icon.svg' });
    assert.equal(icon.status, 200);
    assert.equal(icon.headers['content-type'], 'image/svg+xml');

    const pngIcon = await request(port, { path: '/icon.png' });
    assert.equal(pngIcon.status, 200);
    assert.equal(pngIcon.headers['content-type'], 'image/png');

    assert.equal((await request(port, { path: '/missing.txt' })).status, 404);
    assert.equal((await request(port, { path: '/assets/../secret.txt' })).status, 404);
    assert.equal((await request(port, { path: '/assets/%2e%2e/secret.txt' })).status, 404);
    assert.equal((await request(port, { path: '/assets/..%2f..%2fsecret.txt' })).status, 404);
    assert.equal((await request(port, { path: '/assets/%2e%2e%2f%2e%2e%2fetc%2fpasswd' })).status, 404);
    await app.stop();
  });
});

test('HEAD carries headers but no body, and other methods are refused', async () => {
  await withTempDir(async (dir) => {
    const { app, port } = await startServer({ webRoot: createWebRoot(dir) });

    const head = await new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, method: 'HEAD', path: '/', agent: false },
        (res) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(head.status, 200);
    assert.match(head.headers['content-type'], /text\/html/);
    assert.equal(head.body.length, 0);

    const refused = await request(port, { method: 'POST', path: '/' });
    assert.equal(refused.status, 405);
    assert.equal(refused.headers.allow, 'GET, HEAD');
    await app.stop();
  });
});

test('the console refuses to bind a non-loopback host or an occupied port', async () => {
  const manager = createFakeManager();
  assert.throws(() => createTailcatWebui({ manager, host: '0.0.0.0' }), /loopback/);
  assert.throws(() => createTailcatWebui({ manager, host: '10.0.0.1' }), /loopback/);

  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const port = blocker.address().port;
  const app = createTailcatWebui({ manager, port, host: '127.0.0.1' });
  await assert.rejects(app.start(), /already in use/);
  await app.stop();
  await new Promise((resolve) => blocker.close(resolve));
});

test('request logging carries only method, path, and status', async () => {
  await withTempDir(async (dir) => {
    const lines = [];
    const logger = { info: (message) => lines.push(message), warn: (message) => lines.push(`warn ${message}`) };
    const { app, port } = await startServer({ webRoot: createWebRoot(dir), logger });

    await request(port, { path: '/api/state' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(lines.includes('GET /api/state 200'), true);
    assert.equal(lines.some((line) => line.includes('?')), false);
    await app.stop();
  });
});
