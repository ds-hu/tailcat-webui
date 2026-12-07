/**
 * One settings drawer: a header row that folds its body, the per-drawer state
 * that survives a language switch, a save bar, and the inline feedback line.
 *
 * The field layout and the payload shape stay in the drawer modules; this file
 * only owns the mechanics every drawer shares.
 */

import { h, button, setButtonLabel, icon, setText, setHidden, setDisabled, setClass } from './components.js';

const DRAWER_ICONS = {
  tunnel: 'drawerTunnel',
  relay: 'drawerRelay',
  address: 'drawerAddress',
  access: 'drawerAccess',
  automation: 'drawerAutomation',
};

/**
 * @param {{ t: Function, settingsUi: { drawers: Record<string, object> } }} ctx - shell context.
 * @param {{ id: string, testid: string, title: string }} options - drawer identity.
 * @returns {object} drawer shell.
 */
export function createDrawer(ctx, { id, testid, title }) {
  const t = ctx.t;
  if (!ctx.settingsUi.drawers[id]) {
    ctx.settingsUi.drawers[id] = {
      open: false,
      draft: {},
      local: {},
      dirty: new Set(),
      feedback: null,
    };
  }
  const ui = ctx.settingsUi.drawers[id];
  if (!(ui.dirty instanceof Set)) ui.dirty = new Set(ui.dirty || []);
  if (!ui.draft || typeof ui.draft !== 'object') ui.draft = {};
  if (!ui.local || typeof ui.local !== 'object') ui.local = {};

  const titleId = `drawer-title-${id}`;
  const bodyId = `drawer-body-${id}`;

  const drawerIconName = DRAWER_ICONS[id] || '';
  const overrideDot = h('span', {
    class: 'override-dot',
    role: 'img',
    'aria-label': t('overrideDot'),
    title: t('overrideDot'),
    hidden: true,
  });
  const summary = h('span', { class: 'drawer-summary' });
  const chevron = h('span', { class: 'drawer-chevron', 'aria-hidden': 'true' }, icon('chevron'));
  const header = h('button', {
    type: 'button',
    class: 'drawer-head',
    id: titleId,
    'aria-expanded': ui.open ? 'true' : 'false',
    'aria-controls': bodyId,
    'data-testid': `${testid}-toggle`,
  },
    h('span', { class: 'drawer-heading' },
      drawerIconName ? h('span', { class: 'drawer-icon', 'aria-hidden': 'true' }, icon(drawerIconName)) : null,
      h('span', { class: 'drawer-title' }, title),
      overrideDot),
    summary,
    h('span', { class: 'drawer-hair', 'aria-hidden': 'true' }),
    chevron);

  const feedback = h('div', {
    class: 'drawer-feedback',
    role: 'status',
    'aria-live': 'polite',
    hidden: true,
    'data-testid': `${testid}-feedback`,
  });
  const bodyInner = h('div', { class: 'drawer-body-inner' });
  const saveCopy = h('span', { class: 'savebar-copy' });
  const resetButton = button({ label: t('undo'), variant: 'ghost' });
  const saveButton = button({ label: t('save'), variant: 'primary', testid: `${testid}-save` });
  const savebar = h('div', { class: 'savebar' },
    saveCopy,
    h('div', { class: 'savebar-actions' }, resetButton, saveButton));
  const body = h('div', {
    class: 'drawer-body',
    id: bodyId,
    role: 'region',
    'aria-labelledby': titleId,
    hidden: !ui.open,
  }, feedback, bodyInner, savebar);

  const heading = h('h3', { class: 'drawer-heading-wrap' }, header);
  const el = h('section', { class: `drawer${ui.open ? ' is-open' : ''}`, 'data-testid': testid }, heading, body);

  let onSave = null;
  let onReset = null;

  function focusFirst() {
    const target = bodyInner.querySelector(
      'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [role="switch"]:not([disabled]), a[href]',
    );
    if (target && typeof target.focus === 'function') target.focus();
  }

  function applyOpen(next, focus = false) {
    ui.open = next === true;
    header.setAttribute('aria-expanded', ui.open ? 'true' : 'false');
    body.hidden = !ui.open;
    setClass(el, 'is-open', ui.open);
    if (ui.open && focus) {
      // Wait for the body to become visible before moving focus into it.
      requestAnimationFrame(focusFirst);
    }
  }

  header.addEventListener('click', (event) => {
    applyOpen(!ui.open, event.detail === 0);
  });

  saveButton.addEventListener('click', () => {
    if (typeof onSave === 'function') onSave();
  });
  resetButton.addEventListener('click', () => {
    if (typeof onReset === 'function') onReset();
  });

  /**
   * @param {string} text - next summary.
   * @param {boolean} overridden - whether any field is a local override.
   */
  function paintHeader(text, overridden) {
    setText(summary, text);
    setHidden(overrideDot, !overridden);
  }

  /**
   * @param {{ tone: 'ok' | 'error', text: string } | null} next - feedback state.
   */
  function paintFeedback(next) {
    if (!next) {
      setHidden(feedback, true);
      setText(feedback, '');
      feedback.className = 'drawer-feedback';
      return;
    }
    setText(feedback, next.text);
    feedback.className = `drawer-feedback drawer-feedback-${next.tone}`;
    setHidden(feedback, false);
  }

  paintFeedback(ui.feedback);

  return {
    el,
    body: bodyInner,
    header,
    saveButton,
    resetButton,
    summary,
    ui,
    titleId,
    isOpen: () => ui.open === true,

    /**
     * Re-render the header summary, the impact copy, and button states.
     * @param {{ summary: string, overridden: boolean, dirty: boolean, restart: boolean, address: boolean, busy: boolean, busyText?: string }} chrome - derived chrome state.
     */
    renderChrome(chrome) {
      paintHeader(chrome.summary, chrome.overridden === true);
      const parts = [];
      if (chrome.dirty) {
        parts.push(t('unsaved'));
        if (chrome.restart) parts.push(t('saveRestart'));
        if (chrome.address) parts.push(t('saveAddress'));
      }
      setText(saveCopy, parts.join(t('summaryJoin')));
      setClass(saveCopy, 'is-dirty', chrome.dirty === true);
      const blocked = chrome.dirty !== true || chrome.busy === true;
      setHidden(resetButton, chrome.dirty !== true);
      setDisabled(resetButton, blocked);
      setDisabled(saveButton, blocked);
      setButtonLabel(saveButton, chrome.busy ? chrome.busyText || t('saving') : t('save'));
      saveButton.setAttribute('aria-busy', chrome.busy ? 'true' : 'false');
    },

    /**
     * @param {'ok' | 'error'} tone - feedback tone.
     * @param {string} text - already translated message.
     */
    setFeedback(tone, text) {
      ui.feedback = { tone, text };
      paintFeedback(ui.feedback);
    },

    clearFeedback() {
      if (ui.feedback === null) return;
      ui.feedback = null;
      paintFeedback(null);
    },

    setOpen(next, focus = false) {
      applyOpen(next, focus);
    },

    focusFirst() {
      focusFirst();
    },

    /**
     * Move focus to a specific control inside the drawer, or to the first one.
     * @param {string} [selector] - CSS selector relative to the drawer.
     */
    focus(selector) {
      const target = selector ? el.querySelector(selector) : null;
      if (target && typeof target.focus === 'function') target.focus();
      else focusFirst();
    },

    /** @param {() => void} handler - save button action. */
    onSave(handler) {
      onSave = handler;
    },

    /** @param {() => void} handler - undo button action. */
    onReset(handler) {
      onReset = handler;
    },
  };
}

/**
 * A draft over a fixed set of settings keys, stored in the drawer UI state so
 * it survives a language switch. Dirty keys are never overwritten by polling.
 * @param {object} ui - drawer UI state created by createDrawer.
 * @param {string[]} keys - settings keys this drawer edits.
 * @returns {object} draft helpers.
 */
export function draftApi(ui, keys) {
  const api = {
    /**
     * Refresh every clean key from the snapshot.
     * @param {object | null} state - latest snapshot.
     */
    sync(state) {
      const settings = state && typeof state.settings === 'object' && state.settings !== null ? state.settings : {};
      for (const key of keys) {
        if (!ui.dirty.has(key)) ui.draft[key] = settings[key];
      }
    },

    /**
     * @param {string} key - settings key.
     * @returns {unknown} the draft value.
     */
    value(key) {
      return ui.draft[key];
    },

    /**
     * Write a draft value and mark the key dirty.
     * @param {string} key - settings key.
     * @param {unknown} value - next value.
     */
    set(key, value) {
      ui.draft[key] = value;
      ui.dirty.add(key);
    },

    /**
     * @param {string} key - settings key.
     * @returns {boolean} whether the key has unsaved changes.
     */
    isDirty(key) {
      return ui.dirty.has(key);
    },

    /** @returns {string[]} the dirty keys. */
    dirtyKeys() {
      return keys.filter((key) => ui.dirty.has(key));
    },

    /**
     * Clear the dirty flag for some keys.
     * @param {string[]} [subset] - keys to clear; defaults to all.
     */
    clear(subset) {
      for (const key of subset || keys) ui.dirty.delete(key);
    },

    /**
     * Build the settings patch from the dirty keys.
     * @param {Record<string, unknown>} [overrides] - values that win over the draft.
     * @returns {Record<string, unknown>} patch.
     */
    patch(overrides = {}) {
      const patch = {};
      for (const key of api.dirtyKeys()) patch[key] = overrides[key] !== undefined ? overrides[key] : ui.draft[key];
      return patch;
    },

    /**
     * Restore every key from a source object and drop the dirty flags.
     * @param {Record<string, unknown>} values - effective values.
     */
    reset(values) {
      for (const key of keys) {
        ui.draft[key] = values[key];
        ui.dirty.delete(key);
      }
    },
  };
  return api;
}
