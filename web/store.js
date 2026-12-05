/**
 * Polls the local snapshot and owns every write.
 *
 * One store instance holds the polling state, the in-flight action, and the
 * page-level notice. It notifies a single listener on every change; the shell
 * decides how much DOM to update, so a 2.5s poll never rebuilds inputs.
 */

const POLL_MS = 2_500;
const NOTICE_MS = 5_000;

/**
 * @param {Error & { code?: string }} error - action failure.
 * @returns {Error} the same error.
 */
function markBusy(error) {
  const busy = new Error('busy');
  busy.code = 'busy';
  busy.cause = error;
  return busy;
}

/**
 * @param {{ api: ReturnType<import('./api.js').createApi>, onChange: () => void, intervalMs?: number }} options - wiring.
 * @returns {object} store with live fields plus start/stop/refresh/act/notice helpers.
 */
export function createStore({ api, onChange, intervalMs = POLL_MS }) {
  const pollMs = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : POLL_MS;
  const store = {
    /** @type {object | null} latest snapshot */
    snapshot: null,
    /** @type {Error | null} last read failure while a snapshot is already known */
    error: null,
    /** @type {string | null} action currently running */
    busy: null,
    /** @type {{ id: number, kind: 'ok' | 'error' | 'info', text: string } | null} page notice */
    notice: null,
    /** @type {number} when the last successful write landed */
    lastMutationAt: 0,
  };

  let disposed = false;
  let timer = null;
  let noticeTimer = null;
  let reading = false;
  let noticeId = 0;

  function emit() {
    if (!disposed) onChange();
  }

  function clearNoticeTimer() {
    if (noticeTimer !== null) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
  }

  function dismissNotice() {
    if (store.notice === null) return;
    store.notice = null;
    clearNoticeTimer();
    emit();
  }

  /**
   * Show one page-level notice; a newer notice replaces the previous one.
   * @param {'ok' | 'error' | 'info'} kind - tone.
   * @param {string} text - already translated copy.
   */
  function setNotice(kind, text) {
    noticeId += 1;
    store.notice = { id: noticeId, kind, text };
    clearNoticeTimer();
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      if (store.notice && store.notice.id === noticeId) dismissNotice();
    }, NOTICE_MS);
    emit();
  }

  /** @returns {Promise<object | null>} the new snapshot, or null on failure. */
  async function refresh() {
    if (disposed || reading) return null;
    reading = true;
    const startedAt = Date.now();
    try {
      const snapshot = await api.state();
      // A write that settled after this read started owns the newer truth.
      if (startedAt < store.lastMutationAt) return store.snapshot;
      store.snapshot = snapshot;
      store.error = null;
      emit();
      return snapshot;
    } catch (error) {
      store.error = error instanceof Error ? error : new Error(String(error));
      emit();
      return null;
    } finally {
      reading = false;
    }
  }

  /**
   * Run one write. The response is the next full snapshot, so the page updates
   * from it instead of waiting for the next poll.
   * @param {string} action - action name.
   * @param {object} [payload] - action payload.
   * @returns {Promise<{ ok: boolean, error?: Error }>} outcome.
   */
  async function act(action, payload = {}) {
    if (store.busy !== null) return { ok: false, error: markBusy() };
    store.busy = action;
    emit();
    try {
      const snapshot = await api.action(action, payload);
      store.snapshot = snapshot;
      store.lastMutationAt = Date.now();
      store.error = null;
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
    } finally {
      store.busy = null;
      emit();
    }
  }

  function schedule() {
    if (disposed) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(async () => {
      timer = null;
      if (!disposed && document.visibilityState !== 'hidden') await refresh();
      schedule();
    }, pollMs);
  }

  function onVisibility() {
    if (document.visibilityState === 'visible') {
      void refresh();
      schedule();
    }
  }

  function start() {
    if (disposed) return;
    document.addEventListener('visibilitychange', onVisibility);
    void refresh();
    schedule();
  }

  function stop() {
    disposed = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    clearNoticeTimer();
    document.removeEventListener('visibilitychange', onVisibility);
  }

  store.start = start;
  store.stop = stop;
  store.refresh = refresh;
  store.act = act;
  store.setNotice = setNotice;
  store.dismissNotice = dismissNotice;
  return store;
}
