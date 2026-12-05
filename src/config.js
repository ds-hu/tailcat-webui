import { normalizeDerpMapUrl } from './relay.js';
import { normalizeServeTarget } from './serve-targets.js';

/** Minimum tailcat release: Unix-socket serve targets and --log arrived in 0.8.0. */
export const MIN_TAILCAT_VERSION = '0.8.0';

/**
 * The documented defaults. The deployment config may override any field, and
 * the panel may override the subset listed in settings.js; these values are
 * what remains when neither layer supplies a valid choice.
 */
export const CONFIG_DEFAULTS = Object.freeze({
  binaryPath: 'tailcat',
  keyName: 'tailcat-webui',
  addressMode: 'stable',
  derpMapUrl: '',
  regionMode: 'auto',
  regionValue: '',
  psk: true,
  hybrid: false,
  fullAddress: false,
  verbose: false,
  extraTargets: Object.freeze([]),
  autoStart: true,
  logAccess: true,
  restartEnabled: true,
  maxRestartAttempts: 10,
  restartBaseDelayMs: 500,
  restartMaxDelayMs: 30_000,
});

const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * Turn a partially invalid config into the normalized shape the runtime reads.
 * Every field falls back on its own, so one typo cannot stop the tunnel from
 * starting; relationships are checked later, when the operator saves them.
 * @param {unknown} [input] - raw config.
 * @param {{ reservedPorts?: number[] }} [options] - virtual ports the caller keeps for itself.
 * @returns {object} resolved config.
 */
export function resolveConfig(input, { reservedPorts = [] } = {}) {
  const value = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const regionValue = text(value.regionValue, 512);
  const regionMode = ['auto', 'explicit', 'hosts'].includes(value.regionMode) ? value.regionMode : 'auto';
  const restartBaseDelayMs =
    integer(value.restartBaseDelayMs, 100, 60_000) ?? CONFIG_DEFAULTS.restartBaseDelayMs;
  const restartMaxDelayMs = Math.max(
    restartBaseDelayMs,
    integer(value.restartMaxDelayMs, 1_000, 600_000) ?? CONFIG_DEFAULTS.restartMaxDelayMs,
  );

  return {
    binaryPath: name(value.binaryPath, CONFIG_DEFAULTS.binaryPath),
    keyName: `${name(value.keyName, CONFIG_DEFAULTS.keyName).slice(0, 256)}`,
    addressMode: value.addressMode === 'ephemeral' ? 'ephemeral' : 'stable',
    derpMapUrl: derp(value.derpMapUrl),
    regionMode: regionMode !== 'auto' && regionValue === '' ? 'auto' : regionMode,
    regionValue,
    psk: value.psk !== false,
    hybrid: value.hybrid === true,
    fullAddress: value.fullAddress === true,
    verbose: value.verbose === true,
    extraTargets: extraTargets(value.extraTargets, reservedPorts),
    autoStart: value.autoStart !== false,
    logAccess: value.logAccess !== false,
    restartEnabled: value.restartEnabled !== false,
    maxRestartAttempts: integer(value.maxRestartAttempts, 0, 100) ?? CONFIG_DEFAULTS.maxRestartAttempts,
    restartBaseDelayMs,
    restartMaxDelayMs,
  };
}

/**
 * The subset of the deployment config the interface may show. No key material,
 * no resolved private paths, no address.
 * @param {ReturnType<typeof resolveConfig>} config - resolved config.
 * @returns {object} display-safe settings.
 */
export function configView(config) {
  return {
    binaryPath: config.binaryPath,
    keyName: config.keyName,
    addressMode: config.addressMode,
    autoStart: config.autoStart,
    logAccess: config.logAccess,
    restartEnabled: config.restartEnabled,
    maxRestartAttempts: config.maxRestartAttempts,
    restartBaseDelayMs: config.restartBaseDelayMs,
    restartMaxDelayMs: config.restartMaxDelayMs,
    customDerpMap: config.derpMapUrl !== '',
  };
}

/**
 * @param {unknown} value - candidate mapping list.
 * @param {number[]} reservedPorts - virtual ports the caller keeps for itself.
 * @returns {string[]} canonical mappings, dropping invalid rows one by one.
 */
function extraTargets(value, reservedPorts) {
  if (!Array.isArray(value)) return [];
  const reserved = new Set(Array.isArray(reservedPorts) ? reservedPorts.map((port) => String(port)) : []);
  const seen = new Set(reserved);
  const result = [];
  for (const item of value) {
    if (result.length >= 32) break;
    let canonical;
    try {
      canonical = normalizeServeTarget(item);
    } catch {
      continue;
    }
    const virtual = canonical.slice(0, canonical.indexOf(':'));
    if (seen.has(virtual)) continue;
    seen.add(virtual);
    result.push(canonical);
  }
  return result;
}

/**
 * @param {unknown} value - candidate DERP map URL.
 * @returns {string} validated URL, or empty for tailcat's default.
 */
function derp(value) {
  if (typeof value !== 'string' || value.trim() === '') return '';
  try {
    return normalizeDerpMapUrl(value);
  } catch {
    return '';
  }
}

/**
 * @param {unknown} value - candidate text.
 * @param {string} fallback - value used when absent or unusable.
 * @returns {string} trimmed text.
 */
function name(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (trimmed === '' || CONTROL.test(trimmed)) return fallback;
  return trimmed;
}

/**
 * @param {unknown} value - candidate text.
 * @param {number} maxLength - maximum accepted length.
 * @returns {string} trimmed, bounded text (empty when unusable).
 */
function text(value, maxLength) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed === '' || CONTROL.test(trimmed)) return '';
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed;
}

/**
 * @param {unknown} value - candidate.
 * @param {number} min - lower bound.
 * @param {number} max - upper bound.
 * @returns {number | null} normalized integer, or null when unusable.
 */
function integer(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) return null;
  return value;
}
