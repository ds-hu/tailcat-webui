import fs from 'node:fs';
import path from 'node:path';
import { RemoteAccessError } from './errors.js';
import { defaultStateDir } from './paths.js';
import { normalizeDerpMapUrl } from './relay.js';
import { mergeSettings, normalizeSettingsPatch } from './settings.js';

const PREFERENCE_VERSION = 2;

/**
 * Preferences: the small choices the interface owns, as opposed to the
 * deployment settings that live in config. `derpMapUrl` is an optional
 * override of the configured DERP map; `settings` holds only the settings that
 * were changed from the interface, so untouched fields keep following the
 * deployment config.
 *
 * The document is deliberately tiny and forward-compatible: unknown top-level
 * keys are preserved when the file is written, and a malformed file falls back
 * to the defaults with a warning instead of failing activation. The unknown-key
 * rule is what lets another tool keep its own state in the same file.
 * @param {{ dir?: string, logger?: { warn: (...args: any[]) => void } }} [options] - test/overrides.
 */
export function createFilePreferenceStore(options = {}) {
  const dir = options.dir ?? defaultStateDir();
  const file = path.join(dir, 'preferences.json');
  const logger = options.logger;
  /** @type {{ derpMapUrl: string, settings: Record<string, unknown> }} */
  let value = defaults();
  /** @type {Record<string, unknown>} */
  let unknown = {};
  /** @type {string[]} */
  let warnings = [];
  let updatedAt = null;

  load();

  /** @returns {{ derpMapUrl: string, settings: Record<string, unknown> }} the documented defaults. */
  function defaults() {
    return { derpMapUrl: '', settings: {} };
  }

  /** Read the durable document, tolerating absence and dropping invalid rows. */
  function load() {
    value = defaults();
    unknown = {};
    warnings = [];
    updatedAt = null;
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') return;
      warnings.push(`Could not read the preferences: ${messageOf(error)}`);
      logger?.warn(`tailcat-webui: ${warnings.at(-1)}`);
      return;
    }
    let document;
    try {
      document = JSON.parse(text);
    } catch {
      warnings.push('The preferences file is not valid JSON; using the defaults.');
      logger?.warn(`tailcat-webui: ${warnings.at(-1)}`);
      return;
    }
    if (document === null || typeof document !== 'object' || Array.isArray(document)) {
      warnings.push('The preferences file has an unknown shape; using the defaults.');
      logger?.warn(`tailcat-webui: ${warnings.at(-1)}`);
      return;
    }
    const { version: _version, updatedAt: _updatedAt, derpMapUrl, settings, ...rest } = document;
    if (typeof derpMapUrl === 'string') {
      try {
        value.derpMapUrl = normalizeDerpMapUrl(derpMapUrl);
      } catch (error) {
        warnings.push(`Ignored an invalid derpMapUrl preference: ${messageOf(error)}`);
      }
    } else if (derpMapUrl !== undefined) {
      warnings.push('Ignored a non-string derpMapUrl preference.');
    }
    if (settings !== undefined) {
      if (settings !== null && typeof settings === 'object' && !Array.isArray(settings)) {
        for (const [key, raw] of Object.entries(settings)) {
          try {
            const normalized = normalizeSettingsPatch({ [key]: raw });
            if (normalized[key] === null) continue;
            value.settings[key] = normalized[key];
          } catch (error) {
            warnings.push(`Ignored an invalid ${key} setting: ${messageOf(error)}`);
          }
        }
      } else {
        warnings.push('Ignored an invalid settings preference; using no overrides.');
      }
    }
    unknown = rest;
    updatedAt = typeof document.updatedAt === 'string' ? document.updatedAt : null;
    if (warnings.length > 0) logger?.warn(`tailcat-webui: ${warnings.join(' ')}`);
  }

  /**
   * Persist the optional DERP map URL. An empty string clears the override and
   * makes the deployment config apply. This never rotates the saved key; it
   * only changes the map the next start reads.
   * @param {unknown} mapUrl - absolute HTTP(S) URL, or an empty string.
   * @returns {ReturnType<typeof snapshot>} the persisted preferences.
   * @throws {RemoteAccessError} when the URL is invalid.
   */
  function setDerpMapUrl(mapUrl) {
    if (typeof mapUrl !== 'string') {
      throw new RemoteAccessError('invalid-derp-map-url', 'The DERP map URL must be a string.', 400);
    }
    const normalized = normalizeDerpMapUrl(mapUrl);
    if (normalized === value.derpMapUrl) return snapshot();
    return persist({ ...value, derpMapUrl: normalized });
  }

  /**
   * Persist a validated settings patch. A null value deletes the override, so
   * that field starts following the deployment config again.
   * @param {unknown} patch - settings patch.
   * @returns {ReturnType<typeof snapshot>} the persisted preferences.
   * @throws {RemoteAccessError} when the patch is invalid.
   */
  function setSettings(patch) {
    const normalized = normalizeSettingsPatch(patch);
    const next = mergeSettings(value.settings, normalized);
    if (same(next, value.settings)) return snapshot();
    return persist({ ...value, settings: next });
  }

  /**
   * @param {{ derpMapUrl: string, settings: Record<string, unknown> }} next - complete preference value.
   * @returns {ReturnType<typeof snapshot>} the persisted preferences.
   */
  function persist(next) {
    const document = {
      ...unknown,
      version: PREFERENCE_VERSION,
      ...next,
      updatedAt: new Date().toISOString(),
    };
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const temporary = path.join(dir, `.preferences.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`);
      fs.writeFileSync(temporary, `${JSON.stringify(document, null, 2)}\n`, { mode: 0o600 });
      fs.renameSync(temporary, file);
      try {
        fs.chmodSync(file, 0o600);
      } catch {
        // A filesystem without POSIX modes still stores the file.
      }
    } catch (error) {
      throw new Error(`Could not save the preferences: ${messageOf(error)}`);
    }
    value = next;
    warnings = [];
    updatedAt = document.updatedAt;
    return snapshot();
  }

  /** @returns {{ derpMapUrl: string, settings: Record<string, unknown>, file: string, updatedAt: string | null, warnings: string[] }} */
  function snapshot() {
    return {
      ...value,
      settings: { ...value.settings },
      file,
      updatedAt,
      warnings: [...warnings],
    };
  }

  return { file, setDerpMapUrl, setSettings, reload: load, snapshot };
}

/**
 * @param {unknown} error - thrown value.
 * @returns {string} readable text.
 */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * @param {unknown} a - left value.
 * @param {unknown} b - right value.
 * @returns {boolean} structural equality.
 */
function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
