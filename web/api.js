/**
 * The only place that knows the local HTTP contract.
 *
 * `GET /api/state` returns the snapshot; `POST /api/action` carries one action
 * plus its payload and answers with the next snapshot. Every failure becomes an
 * `ApiError` whose `message` is what the interface shows to the user.
 */

/** The header the server requires on every write. */
const ACTION_HEADER = 'x-tailcat-webui';
const REQUEST_TIMEOUT_MS = 15_000;
const ACTION_TIMEOUT_MS = 5 * 60_000;

/** A request that failed; `code` mirrors the server error code when present. */
export class ApiError extends Error {
  /**
   * @param {string} message - operator-facing message.
   * @param {string} code - server error code, or `network`/`http`.
   * @param {number} [status] - HTTP status.
   */
  constructor(message, code = 'http', status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

/**
 * @param {Response} response - fetch response.
 * @returns {Promise<object | null>} parsed body, or null.
 */
async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * @param {object | null} data - parsed body.
 * @param {number} status - HTTP status.
 * @returns {ApiError} normalized failure.
 */
function failure(data, status) {
  const error = data && typeof data === 'object' && data.error && typeof data.error === 'object' ? data.error : null;
  const message = error && typeof error.message === 'string' && error.message !== '' ? error.message : `HTTP ${status}`;
  const code = error && typeof error.code === 'string' && error.code !== '' ? error.code : 'http';
  return new ApiError(message, code, status);
}

/**
 * @param {string} path - request path.
 * @param {RequestInit} options - fetch options.
 * @param {number} timeoutMs - abort bound.
 * @returns {Promise<object>} response body.
 */
async function requestJson(path, options, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let response;
  try {
    response = await fetch(path, controller ? { ...options, signal: controller.signal } : options);
  } catch {
    throw new ApiError('Could not reach the local service.', 'network');
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
  const data = await readJson(response);
  if (!response.ok || !data || data.ok !== true) throw failure(data, response.status);
  return data;
}

/**
 * @param {{ baseUrl?: string }} [options] - optional absolute base for tests.
 * @returns {{ state: () => Promise<object>, action: (action: string, payload?: object) => Promise<object> }} client.
 */
export function createApi(options = {}) {
  const base = typeof options.baseUrl === 'string' ? options.baseUrl.replace(/\/$/, '') : '';
  return {
    /**
     * @returns {Promise<object>} the current snapshot (plus `server`).
     */
    state() {
      return requestJson(`${base}/api/state`, {
        method: 'GET',
        headers: { accept: 'application/json' },
        cache: 'no-store',
        credentials: 'same-origin',
      }, REQUEST_TIMEOUT_MS);
    },

    /**
     * @param {string} action - one of start/stop/restart/rotate/settings/devices/derpMap/install.
     * @param {object} [payload] - action payload; merged next to `action`.
     * @returns {Promise<object>} the snapshot after the action.
     */
    action(action, payload = {}) {
      if (typeof action !== 'string' || action === '') throw new ApiError('Missing action name.', 'invalid-action');
      return requestJson(`${base}/api/action`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          [ACTION_HEADER]: '1',
        },
        cache: 'no-store',
        credentials: 'same-origin',
        body: JSON.stringify({ action, ...payload }),
      }, ACTION_TIMEOUT_MS);
    },
  };
}
