import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { errorMessage, RemoteAccessError } from './errors.js';
import { createTailcatManager } from './manager.js';

const PACKAGE_WEB_ROOT = path.resolve(fileURLToPath(new URL('../web/', import.meta.url)));
const DEFAULT_PORT = 17_890;
const DEFAULT_HOST = '127.0.0.1';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_MESSAGE_LENGTH = 2_000;
const LOOPBACK_NAMES = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const SILENT_LOGGER = Object.freeze({ info() {}, warn() {}, debug() {} });

const SECURITY_HEADERS = Object.freeze({
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'",
});

const CONTENT_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
});

/**
 * Create the standalone console: a loopback-only HTTP surface over the
 * manager, plus the static files shipped in `web/`.
 *
 * The security model is deliberately narrow. The console controls a tunnel, so
 * any page on the machine that can reach it must not be able to call it
 * cross-origin, and a remote page must not be able to reach it through DNS
 * rebinding: the Host, Origin, content type, and a custom header are all
 * checked, and the server refuses to bind anything but loopback.
 * @param {object} [options] - server options.
 * @param {unknown} [options.config] - manager config.
 * @param {string} [options.stateDir] - manager state directory.
 * @param {object} [options.logger] - logger.
 * @param {number} [options.port] - local port; 0 picks a free one.
 * @param {string} [options.host] - loopback bind address.
 * @param {string} [options.webRoot] - static root override.
 * @param {object} [options.manager] - prebuilt manager (embedding and tests).
 * @param {object} [options.serve] - manager serve options (reserved ports, ready, validate, label).
 * @param {object} [options.pairing] - manager pairing options.
 * @param {object} [options.installer] - manager installer options.
 * @param {object} [options.runtime] - process adapter for the manager.
 * @param {object} [options.preferences] - custom preference store.
 * @param {object} [options.devices] - custom allow-list store.
 * @param {string} [options.clientForwardHint] - extra command hint.
 * @returns {{ start: () => Promise<string>, stop: () => Promise<void>, url: string | null, manager: object, server: object | null }}
 */
export function createTailcatWebui(options = {}) {
  const port = normalizePort(options.port ?? DEFAULT_PORT);
  const host = normalizeHost(options.host ?? DEFAULT_HOST);
  const logger = options.logger ?? SILENT_LOGGER;
  const webRoot = options.webRoot ? path.resolve(options.webRoot) : PACKAGE_WEB_ROOT;

  let managerRef = null;
  const ownsManager = !options.manager;
  const manager =
    options.manager ??
    createTailcatManager({
      config: options.config,
      stateDir: options.stateDir,
      logger,
      runtime: options.runtime,
      preferences: options.preferences,
      devices: options.devices,
      serve:
        options.serve && typeof options.serve.targets === 'function'
          ? options.serve
          : { targets: () => (managerRef ? managerRef.effectiveSettings().extraTargets : []) },
      pairing: options.pairing,
      installer: options.installer,
      clientForwardHint: options.clientForwardHint,
    });
  managerRef = manager;

  /** @type {http.Server | null} */
  let server = null;
  let serverUrl = null;
  let actualPort = port;
  let starting = null;
  let stopping = null;

  /** @returns {string} the console URL. */
  function buildUrl() {
    return `http://${host === '::1' ? '[::1]' : host}:${actualPort}/`;
  }

  /** @returns {{ url: string | null, host: string, port: number }} facts for the API envelope. */
  function serverInfo() {
    return { url: serverUrl, host, port: actualPort };
  }

  /** @returns {object} snapshot plus the envelope fields. */
  function stateBody() {
    return { ok: true, ...manager.snapshot(), server: serverInfo() };
  }

  /**
   * @param {http.IncomingMessage} req - request.
   * @param {http.ServerResponse} res - response.
   */
  function handleRequest(req, res) {
    res.once('finish', () => {
      logger.info?.(`${req.method ?? 'GET'} ${requestPath(req)} ${res.statusCode}`);
    });
    route(req, res).catch((error) => {
      logger.warn?.(`tailcat-webui: request failed: ${errorMessage(error)}`);
      if (res.headersSent) {
        res.end();
        return;
      }
      fail(res, 500, 'internal-error', 'The request could not be completed.', wantsJson(requestPath(req)));
    });
  }

  /**
   * @param {http.IncomingMessage} req - request.
   * @param {http.ServerResponse} res - response.
   * @returns {Promise<void>}
   */
  async function route(req, res) {
    const method = String(req.method ?? 'GET').toUpperCase();
    const pathname = requestPath(req);
    if (pathname === null) {
      fail(res, 400, 'invalid-request', 'The request path is not valid.', false);
      return;
    }
    if (!hostAllowed(req.headers.host)) {
      fail(res, 421, 'bad-host', 'The request must use a loopback Host header with this server port.', wantsJson(pathname));
      return;
    }
    if (pathname === '/api/health') {
      if (method !== 'GET' && method !== 'HEAD') {
        methodNotAllowed(res, ['GET', 'HEAD'], true);
        return;
      }
      sendJson(res, 200, { ok: true, now: new Date().toISOString() }, method === 'HEAD');
      return;
    }
    if (pathname === '/api/state') {
      if (method !== 'GET' && method !== 'HEAD') {
        methodNotAllowed(res, ['GET', 'HEAD'], true);
        return;
      }
      sendJson(res, 200, stateBody(), method === 'HEAD');
      return;
    }
    if (pathname === '/api/action') {
      if (method !== 'POST') {
        methodNotAllowed(res, ['POST'], true);
        return;
      }
      await handleAction(req, res);
      return;
    }
    if (pathname.startsWith('/api/')) {
      fail(res, 404, 'not-found', 'Not found.', true);
      return;
    }
    await serveStatic(req, res, method, pathname);
  }

  /**
   * @param {http.IncomingMessage} req - request.
   * @param {http.ServerResponse} res - response.
   * @returns {Promise<void>}
   */
  async function handleAction(req, res) {
    const rejection = postRejection(req);
    if (rejection !== null) {
      fail(res, 403, 'forbidden', rejection, true);
      return;
    }
    let text;
    try {
      text = await readBody(req);
    } catch (error) {
      if (error instanceof PayloadTooLarge) {
        fail(res, 413, 'payload-too-large', 'The request body is too large.', true);
        return;
      }
      fail(res, 400, 'invalid-request', 'The request body could not be read.', true);
      return;
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      fail(res, 400, 'invalid-json', 'The request body must be valid JSON.', true);
      return;
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body) || typeof body.action !== 'string') {
      fail(res, 400, 'invalid-action', 'The request body must be an object with an action name.', true);
      return;
    }
    try {
      const snapshot = await manager.action(body.action, body);
      sendJson(res, 200, { ok: true, ...snapshot, server: serverInfo() });
    } catch (error) {
      const status = error instanceof RemoteAccessError ? error.status : 500;
      const code = error instanceof RemoteAccessError ? error.code : 'internal-error';
      const message = errorMessage(error).slice(0, MAX_MESSAGE_LENGTH);
      sendJson(res, status, { ok: false, error: { code, message } });
    }
  }

  /**
   * @param {http.IncomingMessage} req - request.
   * @returns {string | null} the reason the request is not an allowed action call.
   */
  function postRejection(req) {
    const contentType = String(req.headers['content-type'] ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (contentType !== 'application/json') {
      return 'The action endpoint requires content-type: application/json.';
    }
    const origin = req.headers.origin;
    if (origin !== undefined && String(origin) !== '' && !sameOrigin(String(origin))) {
      return 'The action request must come from the console itself.';
    }
    if (String(req.headers['x-tailcat-webui'] ?? '').trim() !== '1') {
      return 'The action request is missing the x-tailcat-webui: 1 header.';
    }
    return null;
  }

  /**
   * @param {string} origin - Origin header value.
   * @returns {boolean} whether it names this console.
   */
  function sameOrigin(origin) {
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      return false;
    }
    if (parsed.protocol !== 'http:') return false;
    const originPort = parsed.port === '' ? 80 : Number(parsed.port);
    if (originPort !== actualPort) return false;
    return isLoopbackName(parsed.hostname);
  }

  /**
   * @param {string | undefined} value - Host header value.
   * @returns {boolean} whether it names this console on loopback.
   */
  function hostAllowed(value) {
    if (typeof value !== 'string' || value.trim() === '') return false;
    const parsed = parseHostHeader(value.trim());
    if (parsed === null) return false;
    if (parsed.port !== actualPort) return false;
    return isLoopbackName(parsed.host);
  }

  /**
   * @param {object} req - request.
   * @returns {string} bounded body text.
   */
  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let length = 0;
      let tooLarge = false;
      req.on('data', (chunk) => {
        if (tooLarge) return;
        length += chunk.length;
        if (length > MAX_BODY_BYTES) {
          tooLarge = true;
          chunks.length = 0;
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (tooLarge) reject(new PayloadTooLarge());
        else resolve(Buffer.concat(chunks).toString('utf8'));
      });
      req.on('error', (error) => reject(error));
      req.on('aborted', () => reject(new Error('The request was aborted.')));
    });
  }

  /**
   * @param {http.IncomingMessage} req - request.
   * @param {http.ServerResponse} res - response.
   * @param {string} method - request method.
   * @param {string} pathname - decoded path.
   * @returns {Promise<void>}
   */
  async function serveStatic(req, res, method, pathname) {
    if (method !== 'GET' && method !== 'HEAD') {
      methodNotAllowed(res, ['GET', 'HEAD'], false);
      return;
    }
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      fail(res, 404, 'not-found', 'Not found.', false);
      return;
    }
    if (decoded.includes('\0')) {
      fail(res, 404, 'not-found', 'Not found.', false);
      return;
    }
    const file = await resolveStaticFile(decoded);
    if (file === null) {
      fail(res, 404, 'not-found', 'Not found.', false);
      return;
    }
    let data;
    try {
      data = await fsp.readFile(file);
    } catch {
      fail(res, 404, 'not-found', 'Not found.', false);
      return;
    }
    res.statusCode = 200;
    res.setHeader('content-type', contentTypeFor(file));
    res.setHeader('cache-control', 'no-store');
    applySecurityHeaders(res);
    res.setHeader('content-length', data.length);
    if (method === 'HEAD') res.end();
    else res.end(data);
  }

  /**
   * Resolve a URL path to a file inside the static root. `/assets/*` is served
   * from `web/assets/*` and also from `web/*`, so a flat or nested asset layout
   * both work. Every resolved path is checked against the root again, which is
   * the traversal guard that survives encoded separators.
   * @param {string} pathname - decoded path.
   * @returns {Promise<string | null>} absolute file path.
   */
  async function resolveStaticFile(pathname) {
    if (pathname === '/' || pathname === '/index.html') return firstFile([['index.html']]);
    if (pathname === '/icon.png') {
      return firstFile([['icon.png'], ['assets', 'icon.png'], ['icon.svg'], ['assets', 'icon.svg']]);
    }
    if (pathname === '/icon.svg') {
      return firstFile([['icon.svg'], ['assets', 'icon.svg'], ['icon.png'], ['assets', 'icon.png']]);
    }
    if (pathname.startsWith('/assets/')) {
      const segments = safeSegments(pathname.slice('/assets/'.length));
      if (segments === null) return null;
      return firstFile([['assets', ...segments], segments]);
    }
    return null;
  }

  /**
   * @param {string[][]} candidates - segment lists relative to the static root.
   * @returns {Promise<string | null>} first existing file inside the root.
   */
  async function firstFile(candidates) {
    const root = path.resolve(webRoot);
    for (const segments of candidates) {
      const resolved = path.resolve(path.join(root, ...segments));
      if (resolved !== root && !resolved.startsWith(root + path.sep)) continue;
      try {
        const stats = await fsp.stat(resolved);
        if (stats.isFile()) return resolved;
      } catch {
        // Try the next layout.
      }
    }
    return null;
  }

  /**
   * @param {string} relative - path below /assets/.
   * @returns {string[] | null} safe segments.
   */
  function safeSegments(relative) {
    const segments = [];
    for (const raw of relative.split('/')) {
      if (raw === '' || raw === '.') continue;
      if (raw === '..' || raw.includes('\\') || raw.includes('\0')) return null;
      segments.push(raw);
    }
    return segments;
  }

  /** Bind the listener, then activate the manager. */
  async function start() {
    if (server !== null) return serverUrl;
    if (starting !== null) return starting;
    starting = (async () => {
      const created = http.createServer((req, res) => {
        handleRequest(req, res);
      });
      created.on('clientError', (error, socket) => {
        if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n');
      });
      try {
        await listen(created);
      } catch (error) {
        created.close();
        throw error;
      }
      created.on('error', (error) => logger.warn?.(`tailcat-webui: server error: ${errorMessage(error)}`));
      server = created;
      const address = created.address();
      if (address !== null && typeof address === 'object') actualPort = address.port;
      serverUrl = buildUrl();
      logger.info?.(`tailcat-webui: listening on ${serverUrl}`);
      try {
        await manager.activate();
      } catch (error) {
        logger.warn?.(`tailcat-webui: activation failed: ${errorMessage(error)}`);
      }
      return serverUrl;
    })().finally(() => {
      starting = null;
    });
    return starting;
  }

  /** Close the listener and dispose the manager this console owns. */
  async function stop() {
    if (stopping !== null) return stopping;
    stopping = (async () => {
      const current = server;
      server = null;
      serverUrl = null;
      if (current !== null) await closeServer(current);
      if (ownsManager) {
        try {
          await manager.dispose();
        } catch (error) {
          logger.warn?.(`tailcat-webui: shutdown failed: ${errorMessage(error)}`);
        }
      }
    })().finally(() => {
      stopping = null;
    });
    return stopping;
  }

  /**
   * @param {http.Server} target - server to listen.
   * @returns {Promise<void>}
   */
  function listen(target) {
    return new Promise((resolve, reject) => {
      const onError = (error) => {
        target.off('listening', onListening);
        reject(listenError(error, actualPort));
      };
      const onListening = () => {
        target.off('error', onError);
        resolve();
      };
      target.once('error', onError);
      target.once('listening', onListening);
      target.listen({ host, port, exclusive: true });
    });
  }

  return {
    start,
    stop,
    get url() {
      return serverUrl;
    },
    get manager() {
      return manager;
    },
    get server() {
      return server;
    },
  };
}

/** The body-size rejection is a distinct type so the handler can answer 413. */
class PayloadTooLarge extends Error {}

/**
 * @param {http.ServerResponse} res - response.
 * @param {number} status - status code.
 * @param {object} body - JSON body.
 * @param {boolean} [headOnly] - send headers without the body.
 */
function sendJson(res, status, body, headOnly = false) {
  if (res.headersSent) return;
  const text = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  applySecurityHeaders(res);
  res.setHeader('content-length', Buffer.byteLength(text));
  if (headOnly) res.end();
  else res.end(text);
}

/**
 * @param {http.ServerResponse} res - response.
 * @param {number} status - status code.
 * @param {string} code - machine-readable reason.
 * @param {string} message - operator-facing text.
 * @param {boolean} asJson - whether the caller expects JSON.
 */
function fail(res, status, code, message, asJson) {
  if (res.headersSent) return;
  if (asJson) {
    sendJson(res, status, { ok: false, error: { code, message } });
    return;
  }
  const text = `${message}\n`;
  res.statusCode = status;
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  applySecurityHeaders(res);
  res.setHeader('content-length', Buffer.byteLength(text));
  res.end(text);
}

/**
 * @param {http.ServerResponse} res - response.
 * @param {string[]} allowed - allowed methods.
 * @param {boolean} asJson - whether the caller expects JSON.
 */
function methodNotAllowed(res, allowed, asJson) {
  res.setHeader('allow', allowed.join(', '));
  fail(res, 405, 'method-not-allowed', `Method not allowed. Use ${allowed.join(' or ')}.`, asJson);
}

/** @param {http.ServerResponse} res - response. */
function applySecurityHeaders(res) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
}

/**
 * @param {http.IncomingMessage} req - request.
 * @returns {string | null} the request path, or null when the URL is unusable.
 */
function requestPath(req) {
  try {
    return new URL(req.url ?? '/', 'http://127.0.0.1').pathname.slice(0, 512);
  } catch {
    return null;
  }
}

/**
 * @param {string} pathname - request path.
 * @returns {boolean} whether an error for this path should be JSON.
 */
function wantsJson(pathname) {
  return typeof pathname === 'string' && pathname.startsWith('/api/');
}

/**
 * @param {string} value - Host header.
 * @returns {{ host: string, port: number } | null} parsed loopback host and port.
 */
function parseHostHeader(value) {
  const text = value.toLowerCase();
  if (text.startsWith('[')) {
    const end = text.indexOf(']');
    if (end === -1) return null;
    const host = text.slice(0, end + 1);
    const rest = text.slice(end + 1);
    if (!rest.startsWith(':')) return null;
    return portPair(host, rest.slice(1));
  }
  const colon = text.lastIndexOf(':');
  if (colon <= 0) return null;
  return portPair(text.slice(0, colon), text.slice(colon + 1));
}

/**
 * @param {string} host - host text.
 * @param {string} portText - port text.
 * @returns {{ host: string, port: number } | null} parsed host and port.
 */
function portPair(host, portText) {
  if (!/^\d+$/.test(portText)) return null;
  const port = Number(portText);
  if (port < 1 || port > 65535) return null;
  return { host, port };
}

/**
 * @param {string} name - lowercase host name.
 * @returns {boolean} whether it is a loopback name.
 */
function isLoopbackName(name) {
  return LOOPBACK_NAMES.has(String(name).toLowerCase());
}

/**
 * @param {string} file - resolved file path.
 * @returns {string} content type.
 */
function contentTypeFor(file) {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * @param {number} value - candidate port.
 * @returns {number} validated port; 0 means "pick a free port".
 */
function normalizePort(value) {
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    throw new Error('The port must be a whole number from 0 to 65535.');
  }
  return value;
}

/**
 * @param {string} value - candidate bind address.
 * @returns {string} loopback address.
 */
function normalizeHost(value) {
  const host = String(value ?? '').trim();
  if (host !== '127.0.0.1' && host !== '::1') {
    throw new Error('The console only binds loopback addresses (127.0.0.1 or ::1).');
  }
  return host;
}

/**
 * @param {unknown} error - listen failure.
 * @param {number} port - requested port.
 * @returns {Error} operator-facing error.
 */
function listenError(error, port) {
  const code = error instanceof Error && typeof error.code === 'string' ? error.code : '';
  if (code === 'EADDRINUSE') {
    return new Error(`Port ${port} is already in use. Stop the other process or start with --port <number>.`);
  }
  if (code === 'EACCES') {
    return new Error(`Permission denied while binding port ${port}. Use a port above 1023.`);
  }
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * @param {http.Server} target - server to close.
 * @returns {Promise<void>}
 */
function closeServer(target) {
  return new Promise((resolve) => {
    target.close(() => resolve());
    target.closeAllConnections?.();
  });
}
