/**
 * The shell: top bar, room rail, theme and language, polling, and notices.
 *
 * Rooms are built once per language and then updated in place on every poll, so
 * a running poll never rebuilds an input the user is typing into. The page owns
 * exactly two pieces of persistent UI state: the selected room and the draft
 * state the rooms keep in `ui`.
 */

import { createApi } from './api.js';
import { createStore } from './store.js';
import { resolveLang, translate } from './dict.js';
import {
  h,
  icon,
  dotGrid,
  nightStar,
  pixelCat,
  button,
  noticeBar,
  skeleton,
  alertBox,
} from './components.js';
import { phaseOf, phaseKey, phaseTone } from './format.js';
import { createOverviewRoom } from './room-overview.js';
import { createSettingsRoom } from './room-settings.js';
import { createDiagnosticsRoom } from './room-diagnostics.js';

const THEME_KEY = 'tailcat-webui.theme';
const LANG_KEY = 'tailcat-webui.lang';
const ROOMS = [
  { id: 'overview', titleKey: 'tabOverview', testid: 'room-overview', icon: 'roomOverview' },
  { id: 'settings', titleKey: 'tabSettings', testid: 'room-settings', icon: 'roomSettings' },
  { id: 'diagnostics', titleKey: 'tabDiagnostics', testid: 'room-diagnostics', icon: 'roomDiagnostics' },
];
const THEME_CYCLE = ['system', 'light', 'dark'];
const THEME_ICONS = { system: 'system', light: 'sun', dark: 'moon' };
const THEME_LABEL_KEYS = { system: 'themeSystem', light: 'themeLight', dark: 'themeDark' };

const api = createApi();
const store = createStore({ api, onChange: requestRender });

const shell = {
  /** Room id currently shown. */
  room: readRoomFromHash() || 'overview',
  theme: readTheme(),
  lang: readLang(),
};

const ui = {
  overviewUi: {},
  ticketUi: {},
  settingsUi: { drawers: {} },
};

const content = document.getElementById('content');
const rail = document.getElementById('room-rail');
const topbarActions = document.getElementById('topbar-actions');
const brandConstellation = document.getElementById('brand-constellation');
const railEmblem = document.getElementById('rail-emblem');

let t = makeTranslator(shell.lang);
let toastSignature = '';
let scheduled = 0;
const railButtons = new Map();
const rooms = new Map();
let loadingPanel = null;
let errorPanel = null;
let errorText = null;
let pollBanner = null;
let pollBannerText = null;
let noticeHost = null;
let statusPill = null;
let statusPillText = null;
let themeButton = null;
let langButton = null;

/* Theme ------------------------------------------------------------------ */

const darkQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

/**
 * @returns {'system' | 'light' | 'dark'} stored preference.
 */
function readTheme() {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
  } catch {
    // Storage can be blocked; the system preference still applies.
  }
  return 'system';
}

/**
 * @returns {'zh' | 'en'} stored language, or the browser language.
 */
function readLang() {
  let stored = null;
  try {
    stored = localStorage.getItem(LANG_KEY);
  } catch {
    stored = null;
  }
  return resolveLang(navigator, stored);
}

/**
 * @param {'system' | 'light' | 'dark'} preference - theme preference.
 * @returns {'light' | 'dark'} theme that should be painted.
 */
function resolvedTheme(preference) {
  if (preference === 'light' || preference === 'dark') return preference;
  return darkQuery && darkQuery.matches ? 'dark' : 'light';
}

function paintTheme() {
  const resolved = resolvedTheme(shell.theme);
  document.documentElement.setAttribute('data-theme', resolved);
  document.documentElement.setAttribute('data-theme-mode', shell.theme);
  if (themeButton) {
    const modeLabel = t(THEME_LABEL_KEYS[shell.theme]);
    themeButton.replaceChildren(icon(THEME_ICONS[shell.theme]));
    themeButton.setAttribute('aria-label', t('themeToggle'));
    themeButton.title = t('themeCurrent', { mode: modeLabel });
  }
}

function cycleTheme() {
  const index = THEME_CYCLE.indexOf(shell.theme);
  shell.theme = THEME_CYCLE[(index + 1) % THEME_CYCLE.length];
  try {
    localStorage.setItem(THEME_KEY, shell.theme);
  } catch {
    // Ignore: the choice still applies to this page.
  }
  paintTheme();
}

/* Language --------------------------------------------------------------- */

/**
 * @param {'zh' | 'en'} lang - language code.
 * @returns {Function} translator with a `lang` property.
 */
function makeTranslator(lang) {
  const translator = (key, params) => translate(lang, key, params);
  translator.lang = lang;
  return translator;
}

function paintLanguage() {
  t = makeTranslator(shell.lang);
  document.documentElement.lang = shell.lang;
  document.title = t('documentTitle');
}

function toggleLanguage() {
  const focusOnLang = document.activeElement === langButton;
  const focusInRail = rail.contains(document.activeElement);
  shell.lang = shell.lang === 'zh' ? 'en' : 'zh';
  try {
    localStorage.setItem(LANG_KEY, shell.lang);
  } catch {
    // Ignore: the choice still applies to this page.
  }
  paintLanguage();
  // A notice is stored as already-translated text, so it must not survive the
  // language switch and leave one sentence in the old language on the page.
  store.dismissNotice();
  buildShell();
  render();
  // The toggle rebuilds its own controls; keep keyboard focus where it was.
  if (focusOnLang && langButton) langButton.focus();
  else if (focusInRail) {
    const tab = railButtons.get(shell.room);
    if (tab) tab.focus();
  }
}

/* Routing ---------------------------------------------------------------- */

/**
 * @returns {string | null} a valid room id from the URL hash.
 */
function readRoomFromHash() {
  const raw = typeof location.hash === 'string' ? location.hash.replace('#', '') : '';
  return ROOMS.some((room) => room.id === raw) ? raw : null;
}

/**
 * @param {string} id - room id.
 * @param {{ updateHash?: boolean, scroll?: boolean }} [options] - routing side effects.
 */
function goRoom(id, options = {}) {
  const room = ROOMS.find((entry) => entry.id === id);
  if (!room) return;
  const changed = shell.room !== id;
  shell.room = id;
  if (changed) {
    paintRooms();
    if (options.updateHash !== false) {
      try {
        history.replaceState(null, '', `#${id}`);
      } catch {
        // A sandboxed page can refuse history writes; in-page routing still works.
      }
    }
    if (options.scroll !== false) window.scrollTo({ top: 0 });
  }
}

/**
 * @param {string} id - drawer id.
 * @param {{ focus?: boolean }} [options] - focus inside the drawer.
 */
function openDrawer(id, options = {}) {
  if (shell.room !== 'settings') goRoom('settings', { scroll: false });
  const room = rooms.get('settings');
  if (room) room.openDrawer(id, options);
}

/* Notifications ---------------------------------------------------------- */

/**
 * @param {'ok' | 'error' | 'info'} kind - tone.
 * @param {string} text - already translated text.
 */
function notify(kind, text) {
  store.setNotice(kind, text);
}

/**
 * @param {Error & { code?: string }} error - read failure.
 * @returns {string} localized message.
 */
function messageOf(error) {
  if (!error) return t('unknown');
  if (error.code === 'network') return t('networkError');
  return error.message || t('unknown');
}

/* Shell construction ----------------------------------------------------- */

/**
 * @returns {object} context shared with the rooms.
 */
function roomContext() {
  return {
    t,
    lang: shell.lang,
    state: () => store.snapshot,
    act: (action, payload) => store.act(action, payload),
    refresh: () => store.refresh(),
    busy: () => store.busy,
    notify,
    goRoom,
    openDrawer,
    overviewUi: ui.overviewUi,
    ticketUi: ui.ticketUi,
    settingsUi: ui.settingsUi,
  };
}

function buildRail() {
  railButtons.clear();
  rail.setAttribute('aria-label', t('roomNavAria'));
  const buttons = ROOMS.map((room) => {
    const buttonEl = h('button', {
      type: 'button',
      class: 'room-tab',
      role: 'tab',
      id: `tab-${room.id}`,
      'aria-controls': `room-${room.id}`,
      'aria-selected': 'false',
      'data-testid': room.testid,
      // Roving tabindex: only the selected tab is in the tab order.
      tabindex: '-1',
    },
      h('span', { class: 'room-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'room-icon', 'aria-hidden': 'true' }, icon(room.icon)),
      h('span', { class: 'room-label' }, t(room.titleKey)));
    buttonEl.addEventListener('click', () => goRoom(room.id));
    railButtons.set(room.id, buttonEl);
    return buttonEl;
  });
  rail.replaceChildren(...buttons);
}

function buildTopbar() {
  statusPill = h('span', { class: 'status-pill', 'data-testid': 'status-pill' },
    h('span', { class: 'status-dot', 'aria-hidden': 'true' }),
    h('span', { class: 'status-pill-text' }));
  statusPillText = statusPill.querySelector('.status-pill-text');

  langButton = h('button', {
    type: 'button',
    class: 'topbar-btn topbar-lang',
    'aria-label': t('langToggle'),
    title: t('langToggle'),
    'data-testid': 'lang-toggle',
  }, shell.lang === 'zh' ? 'EN' : '中');
  langButton.addEventListener('click', toggleLanguage);

  themeButton = h('button', {
    type: 'button',
    class: 'topbar-btn topbar-theme',
    'aria-label': t('themeToggle'),
    title: t('themeToggle'),
    'data-testid': 'theme-toggle',
  });
  themeButton.addEventListener('click', cycleTheme);

  topbarActions.replaceChildren(statusPill, langButton, themeButton);
  paintTheme();
}

/**
 * Build the loading, error, and notice hosts plus the three rooms.
 */
function buildContent() {
  toastSignature = '';
  for (const room of rooms.values()) {
    if (typeof room.dispose === 'function') room.dispose();
  }
  rooms.clear();
  loadingPanel = h('div', { class: 'state-panel' },
    h('span', { class: 'sr-only' }, t('loading')),
    skeleton());
  errorText = h('p', { class: 'error-text' });
  errorPanel = h('div', { class: 'state-panel', hidden: true },
    alertBox({ tone: 'danger', title: t('loadErrorTitle'), children: h('p', null, t('loadErrorBody')) }),
    errorText,
    button({ label: t('retry'), variant: 'secondary', testid: 'load-retry', onClick: () => void store.refresh() }));
  pollBannerText = h('p', { class: 'notice-text' });
  pollBanner = h('div', { class: 'notice notice-error', role: 'status', 'aria-live': 'polite', hidden: true },
    h('span', { class: 'notice-icon', 'aria-hidden': 'true' }, icon('caution')),
    pollBannerText,
    button({ label: t('retry'), variant: 'ghost', testid: 'poll-retry', onClick: () => void store.refresh() }));
  noticeHost = h('div', { class: 'notice-host', hidden: true });

  const ctx = roomContext();
  const overview = createOverviewRoom(ctx);
  const settings = createSettingsRoom(ctx);
  const diagnostics = createDiagnosticsRoom(ctx);
  rooms.set('overview', overview);
  rooms.set('settings', settings);
  rooms.set('diagnostics', diagnostics);

  content.replaceChildren(pollBanner, noticeHost, loadingPanel, errorPanel, overview.el, settings.el, diagnostics.el);
  paintRooms();
}

function buildShell() {
  if (brandConstellation) {
    brandConstellation.replaceChildren(dotGrid(15));
  }
  if (railEmblem) {
    railEmblem.replaceChildren(
      h('span', { class: 'rail-emblem-rule' }),
      h('div', { class: 'rail-emblem-badges' },
        pixelCat(22),
        nightStar(11),
        dotGrid(15)));
  }
  buildRail();
  buildTopbar();
  buildContent();
}

/**
 * Show only the selected room panel and keep the tab state in sync.
 */
function paintRooms() {
  const ready = Boolean(store.snapshot);
  for (const room of ROOMS) {
    const tab = railButtons.get(room.id);
    const selected = room.id === shell.room;
    if (tab) {
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.tabIndex = selected ? 0 : -1;
      tab.classList.toggle('is-selected', selected);
    }
    const panel = rooms.get(room.id);
    if (panel) panel.el.hidden = !selected || !ready;
  }
}

/* Rendering -------------------------------------------------------------- */

function requestRender() {
  if (scheduled !== 0) return;
  scheduled = requestAnimationFrame(() => {
    scheduled = 0;
    render();
  });
}

function renderStatusPill(state) {
  if (!statusPill) return;
  const phase = state ? phaseOf(state) : 'unknown';
  statusPill.setAttribute('data-phase', phaseTone(phase));
  if (statusPillText) statusPillText.textContent = t(phaseKey(phase));
}

function renderNotice() {
  if (!noticeHost) return;
  const notice = store.notice;
  if (!notice) {
    noticeHost.hidden = true;
    if (noticeHost.firstChild) noticeHost.replaceChildren();
    toastSignature = '';
    return;
  }
  const signature = `${notice.id}`;
  if (signature === toastSignature) {
    noticeHost.hidden = false;
    return;
  }
  toastSignature = signature;
  noticeHost.replaceChildren(noticeBar({
    kind: notice.kind,
    text: notice.text,
    t,
    onClose: () => store.dismissNotice(),
  }));
  noticeHost.hidden = false;
}

function render() {
  const state = store.snapshot;
  const error = store.error;

  renderStatusPill(state);

  if (loadingPanel) loadingPanel.hidden = Boolean(state) || Boolean(error);
  if (errorPanel) {
    const show = !state && Boolean(error);
    errorPanel.hidden = !show;
    if (show && errorText) errorText.textContent = messageOf(error);
  }
  if (pollBanner) {
    const show = Boolean(state) && Boolean(error);
    pollBanner.hidden = !show;
    if (show && pollBannerText) pollBannerText.textContent = t('pollErrorText', { message: messageOf(error) });
  }

  for (const room of rooms.values()) room.update(state);
  paintRooms();
  renderNotice();
}

/* Events ---------------------------------------------------------------- */

rail.addEventListener('keydown', (event) => {
  const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
  if (!keys.includes(event.key)) return;
  const ids = ROOMS.map((room) => room.id);
  const current = ids.indexOf(shell.room);
  let next = current;
  if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (current - 1 + ids.length) % ids.length;
  else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (current + 1) % ids.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = ids.length - 1;
  event.preventDefault();
  const id = ids[next];
  goRoom(id);
  const tab = railButtons.get(id);
  if (tab) tab.focus();
});

window.addEventListener('hashchange', () => {
  const id = readRoomFromHash();
  if (id && id !== shell.room) goRoom(id, { updateHash: false, scroll: false });
});

if (darkQuery && typeof darkQuery.addEventListener === 'function') {
  darkQuery.addEventListener('change', () => {
    if (shell.theme === 'system') paintTheme();
  });
}

/* Boot ------------------------------------------------------------------ */

paintLanguage();
buildShell();
store.start();
render();
