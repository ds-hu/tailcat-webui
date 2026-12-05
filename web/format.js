/**
 * Small pure readers and formatters for the state the server sends.
 *
 * Nothing here touches the DOM: rooms and drawers call these so the shape of
 * `GET /api/state` is understood in one place and every screen agrees on how
 * a missing field is rendered.
 */

/** The masked address length. Kept long so a hidden address reads as hidden. */
export const ADDRESS_MASK = '******************';

/**
 * @param {object | null | undefined} state - snapshot.
 * @returns {object} tailcat facts; never null.
 */
export function tailcatOf(state) {
  return state && typeof state.tailcat === 'object' && state.tailcat !== null ? state.tailcat : {};
}

/**
 * @param {object | null | undefined} state - snapshot.
 * @returns {object} installer facts; never null.
 */
export function installerOf(state) {
  return state && typeof state.installer === 'object' && state.installer !== null ? state.installer : {};
}

/**
 * @param {object | null | undefined} state - snapshot.
 * @returns {object} effective settings; never null.
 */
export function settingsOf(state) {
  return state && typeof state.settings === 'object' && state.settings !== null ? state.settings : {};
}

/**
 * @param {object | null | undefined} state - snapshot.
 * @returns {object} relay facts; never null.
 */
export function relayOf(state) {
  return state && typeof state.relay === 'object' && state.relay !== null ? state.relay : {};
}

/**
 * @param {object | null | undefined} state - snapshot.
 * @returns {object | null} pairing facts, or null before the tunnel has an address.
 */
export function pairingOf(state) {
  return state && typeof state.pairing === 'object' && state.pairing !== null ? state.pairing : null;
}

/**
 * @param {object | null | undefined} state - snapshot.
 * @returns {string} one of online/starting/restarting/stopping/stopped/error/unknown.
 */
export function phaseOf(state) {
  const phase = tailcatOf(state).phase;
  if (phase === 'online' || phase === 'starting' || phase === 'restarting' || phase === 'stopping' || phase === 'stopped' || phase === 'error') {
    return phase;
  }
  return 'unknown';
}

/**
 * @param {unknown} phase - phase code.
 * @returns {string} dictionary key for the phase word.
 */
export function phaseKey(phase) {
  switch (phase) {
    case 'online':
      return 'phaseOnline';
    case 'starting':
      return 'phaseStarting';
    case 'restarting':
      return 'phaseRestarting';
    case 'stopping':
      return 'phaseStopping';
    case 'stopped':
      return 'phaseStopped';
    case 'error':
      return 'phaseError';
    default:
      return 'phaseUnknown';
  }
}

/**
 * @param {unknown} phase - phase code.
 * @returns {'online' | 'pending' | 'error' | 'idle'} visual bucket for the status dot.
 */
export function phaseTone(phase) {
  if (phase === 'online') return 'online';
  if (phase === 'error') return 'error';
  if (phase === 'starting' || phase === 'restarting' || phase === 'stopping') return 'pending';
  return 'idle';
}

/**
 * @param {object | null | undefined} state - snapshot.
 * @returns {string[]} canonical `virtual:target` mappings.
 */
export function targetsOf(state) {
  const settings = settingsOf(state);
  return Array.isArray(settings.extraTargets) ? settings.extraTargets.filter((item) => typeof item === 'string' && item !== '') : [];
}

/**
 * @param {object | null | undefined} state - snapshot.
 * @returns {boolean} whether the tunnel has anything to serve.
 */
export function hasTargets(state) {
  if (targetsOf(state).length > 0) return true;
  const tailcat = tailcatOf(state);
  return Array.isArray(tailcat.targets) && tailcat.targets.length > 0;
}

/**
 * Split one canonical mapping. The target may itself contain a colon
 * (`localhost:8080`), so only the first colon is a separator.
 * @param {string} mapping - canonical `virtual:target`.
 * @returns {{ virtual: string, target: string }} editable row.
 */
export function parseMapping(mapping) {
  const text = typeof mapping === 'string' ? mapping : '';
  const split = text.indexOf(':');
  if (split <= 0) return { virtual: '', target: text };
  return { virtual: text.slice(0, split), target: text.slice(split + 1) };
}

/**
 * @param {string} virtual - virtual port text.
 * @param {string} target - target text.
 * @returns {string} canonical mapping.
 */
export function buildMapping(virtual, target) {
  return `${String(virtual).trim()}:${String(target).trim()}`;
}

/**
 * @param {unknown} region - `{ id, name }` from tailcat.
 * @returns {string} `name id`, or an empty string when no region is known.
 */
export function formatRegion(region) {
  if (!region || typeof region !== 'object') return '';
  const name = typeof region.name === 'string' ? region.name.trim() : '';
  const id = region.id === null || region.id === undefined ? '' : String(region.id);
  if (name !== '' && id !== '') return `${name} ${id}`;
  return name || id;
}

/**
 * @param {number | null | undefined} ms - elapsed time.
 * @param {Function} t - translator.
 * @returns {string} compact localized duration.
 */
export function formatDuration(ms, t) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 60_000) return t('durationSeconds', { n: Math.max(1, Math.round(ms / 1_000)) });
  if (ms < 3_600_000) return t('durationMinutes', { n: Math.floor(ms / 60_000) });
  if (ms < 86_400_000) {
    const hours = Math.floor(ms / 3_600_000);
    const minutes = Math.floor((ms % 3_600_000) / 60_000);
    return minutes > 0 ? t('durationHoursMinutes', { h: hours, m: minutes }) : t('durationHours', { h: hours });
  }
  return t('durationDays', { d: Math.floor(ms / 86_400_000) });
}

/**
 * @param {unknown} iso - ISO timestamp.
 * @param {'zh' | 'en'} lang - language code.
 * @returns {string} local clock time, or an em dash.
 */
export function formatClock(iso, lang) {
  if (typeof iso !== 'string' || iso === '') return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return '—';
  }
}

/**
 * @param {unknown} bytes - byte count.
 * @returns {string} compact size for install progress.
 */
export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1_024) return `${Math.round(bytes)} B`;
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

/**
 * Turn the server QR matrix into one crisp SVG path plus its quiet zone.
 * @param {unknown} matrix - `{ size, rows }` from the pairing snapshot.
 * @param {number} [quietZone] - white border in modules.
 * @returns {{ viewBox: string, path: string } | null} geometry, or null when malformed.
 */
export function qrGeometry(matrix, quietZone = 2) {
  if (!matrix || typeof matrix !== 'object') return null;
  const rows = Array.isArray(matrix.rows) ? matrix.rows : null;
  const size = Number(matrix.size);
  if (!rows || !Number.isInteger(size) || size <= 0) return null;
  const total = size + quietZone * 2;
  let path = '';
  for (let row = 0; row < rows.length; row += 1) {
    const bits = rows[row];
    if (typeof bits !== 'string') return null;
    let column = 0;
    while (column < bits.length) {
      if (bits[column] !== '1') {
        column += 1;
        continue;
      }
      const start = column;
      while (column < bits.length && bits[column] === '1') column += 1;
      path += `M${start + quietZone} ${row + quietZone}h${column - start}v1h-${column - start}z`;
    }
  }
  return { viewBox: `0 0 ${total} ${total}`, path };
}

/**
 * @param {object | null | undefined} state - snapshot.
 * @returns {string | null} the pairing address, or null.
 */
export function addressOf(state) {
  const pairing = pairingOf(state);
  if (pairing && typeof pairing.address === 'string' && pairing.address !== '') return pairing.address;
  return null;
}

/**
 * Translate an action failure for inline feedback.
 * @param {Error & { code?: string }} error - failure.
 * @param {Function} t - translator.
 * @param {string} prefixKey - message template key.
 * @returns {string} operator-facing message.
 */
export function failureText(error, t, prefixKey) {
  if (!error) return t('unknown');
  if (error.code === 'busy') return t('actionBusy');
  const message = error.code === 'network' ? t('networkError') : error.message || t('unknown');
  return t(prefixKey, { message });
}
