/**
 * DOM primitives shared by the three rooms.
 *
 * The page has no framework: `h` builds one element, the exporters here build
 * the controls that appear more than once, and the `sync*` helpers let polling
 * update text and attributes without touching a focused input.
 */

import { qrGeometry } from './format.js';

/**
 * The cat face from the package icon, in its original 48-unit coordinate
 * space. The eyes are separate subpaths so `fill-rule="evenodd"` cuts them out.
 */
export const CAT_FACE_PATH =
  'M32.348 13.999s3.445-8.812 1.651-11.998c-.604-1.073-8 1.998-10.723 5.442 0 0-2.586-.86-5.276-.86s-5.276.86-5.276.86C10.001 3.999 2.605.928 2.001 2.001.207 5.187 3.652 13.999 3.652 13.999c-.897 1.722-1.233 4.345-1.555 7.16-.354 3.086.35 5.546.658 6.089.35.617 2.123 2.605 4.484 4.306 3.587 2.583 8.967 3.445 10.761 3.445s7.174-.861 10.761-3.445c2.361-1.701 4.134-3.689 4.484-4.306.308-.543 1.012-3.003.659-6.089-.324-2.814-.659-5.438-1.556-7.16z';

export const CAT_EYES_PATH =
  'M14.001 20.001c0 1.105-.896 1.999-2 1.999s-2-.894-2-1.999c0-1.104.896-1.999 2-1.999s2 .896 2 1.999zm11.998 0c0 1.105-.896 1.999-2 1.999-1.105 0-2-.894-2-1.999 0-1.104.895-1.999 2-1.999s2 .896 2 1.999';

const ICONS = {
  chevron:
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>',
  sun: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="8" cy="8" r="3.1"/><path d="M8 1.4v1.4M8 13.2v1.4M1.4 8h1.4M13.2 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1"/></svg>',
  moon: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M13.4 9.6A5.6 5.6 0 0 1 6.4 2.6a5.7 5.7 0 1 0 7 7Z"/></svg>',
  system:
    '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="8" cy="8" r="5.4"/><path d="M8 2.6v10.8" /><path d="M8 2.6a5.4 5.4 0 0 1 0 10.8Z" fill="currentColor" stroke="none"/></svg>',
  trash:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.6h10M6.2 4.6V3.2h3.6v1.4M4.2 4.6l.5 8.2h6.6l.5-8.2M6.7 7v3.6M9.3 7v3.6"/></svg>',
  caution:
    '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.2 14.4 13.4H1.6Z"/><path d="M8 6.2v3.2"/><path d="M8 11.4v.4"/></svg>',
  check:
    '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.9 8.4 6.4 12 13.1 4.4"/></svg>',
  postquantum:
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M12 2.6 20.1 7.3v9.4L12 21.4 3.9 16.7V7.3Z"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/></svg>',
};

const TEMPLATE = document.createElement('template');

/**
 * Build one HTML element.
 * @param {string} tag - tag name.
 * @param {Record<string, unknown>} [props] - class/text/attrs/listeners/style/hidden.
 * @param {...unknown} children - child nodes, strings, arrays, or nothing.
 * @returns {HTMLElement} element.
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = String(value);
    else if (key === 'text') el.textContent = String(value);
    else if (key === 'style' && typeof value === 'object') {
      for (const [styleName, styleValue] of Object.entries(value)) {
        if (styleValue !== null && styleValue !== undefined) el.style[styleName] = String(styleValue);
      }
    } else if (key === 'hidden') {
      el.hidden = Boolean(value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) {
      el.setAttribute(key, '');
    } else {
      el.setAttribute(key, String(value));
    }
  }
  append(el, children);
  return el;
}

/**
 * Append children, flattening arrays and skipping empty values.
 * @param {Element} el - parent.
 * @param {unknown[]} children - child nodes or text.
 */
export function append(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === '') continue;
    if (Array.isArray(child)) append(el, child);
    else if (child instanceof Node) el.appendChild(child);
    else el.appendChild(document.createTextNode(String(child)));
  }
}

/**
 * Parse a trusted static SVG string into an element.
 * @param {string} markup - fixed markup owned by this file.
 * @returns {SVGElement} root element.
 */
export function fromMarkup(markup) {
  TEMPLATE.innerHTML = markup.trim();
  return TEMPLATE.content.firstElementChild;
}

/**
 * @param {string} name - one of the ICONS keys.
 * @returns {Element} decorative icon.
 */
export function icon(name) {
  const markup = ICONS[name];
  return markup ? fromMarkup(markup) : h('span', { 'aria-hidden': 'true' });
}


/**
 * A small bow, echoing the ribbon in the artwork. Decoration only.
 * @param {number} [size] - rendered width in pixels.
 * @returns {Element} bow.
 */
export function ribbonBow(size = 26) {
  return fromMarkup(`<svg class="ribbon-bow" width="${size}" height="${Math.round(size * 0.72)}" viewBox="0 0 32 23" aria-hidden="true" focusable="false">
    <g fill="var(--tw-ribbon)" stroke="var(--tw-ribbon-deep)" stroke-width="1.1" stroke-linejoin="round">
      <path d="M15 11C10.2 3.6 2.2 4.4 3.3 11c-1.1 6.6 6.9 7.4 11.7 0Z"/>
      <path d="M17 11c4.8-7.4 12.8-6.6 11.7 0 1.1 6.6-6.9 7.4-11.7 0Z"/>
      <path d="M15.1 13.2 12.7 20l3.3-1.7 1.2 2.8 1.2-2.8 3.3 1.7-2.4-6.8Z"/>
      <circle cx="16" cy="11" r="2.2" fill="var(--tw-ribbon-soft)" stroke-width="1"/>
    </g>
  </svg>`);
}

/**
 * The pixel-cat plush from the artwork, drawn as a sticker. `currentColor`
 * carries the head so the cat inverts with the theme; the ears and nose keep
 * the rose accent.
 * @param {number} [size] - rendered size in pixels.
 * @returns {Element} pixel cat.
 */
export function pixelCat(size = 28) {
  return fromMarkup(`<svg class="pixel-cat" width="${size}" height="${size}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true" focusable="false">
    <g fill="currentColor">
      <rect x="2" y="1" width="3" height="4"/>
      <rect x="11" y="1" width="3" height="4"/>
      <rect x="4" y="3" width="8" height="2"/>
      <rect x="3" y="4" width="10" height="7"/>
    </g>
    <g fill="var(--tw-ribbon)">
      <rect x="2" y="2" width="1" height="2"/>
      <rect x="13" y="2" width="1" height="2"/>
      <rect x="7" y="8" width="2" height="1"/>
    </g>
    <g fill="var(--tw-surface)">
      <rect x="5" y="6" width="2" height="2"/>
      <rect x="9" y="6" width="2" height="2"/>
      <rect x="4" y="11" width="8" height="3"/>
    </g>
    <g fill="currentColor">
      <rect x="5" y="6" width="1" height="1"/>
      <rect x="9" y="6" width="1" height="1"/>
      <rect x="6" y="12" width="1" height="1"/>
      <rect x="8" y="12" width="1" height="1"/>
      <rect x="7" y="13" width="1" height="1"/>
    </g>
  </svg>`);
}

/**
 * The ticket's round stamp: the artwork portrait inside the amber ring, with a
 * ribbon pinned to its corner. Decorative; the ticket text carries the facts.
 * @param {number} [size] - pixel size.
 * @returns {HTMLElement} seal.
 */
export function catSeal(size = 56) {
  return h('span', { class: 'cat-seal', 'aria-hidden': 'true', style: { width: `${size}px`, height: `${size}px` } },
    h('img', {
      class: 'cat-seal-img',
      src: '/assets/portrait.jpg',
      alt: '',
      width: size,
      height: size,
      decoding: 'async',
    }),
    ribbonBow(Math.max(18, Math.round(size * 0.42))));
}

/** Field hint ids only need to be unique inside this document. */
let fieldSequence = 0;

/** The switch knob; the track is the button itself. */
const SWITCH_KNOB = '<span class="switch-knob"></span>';

/**
 * @param {{ checked: boolean, label: string, onChange: (next: boolean) => void, disabled?: boolean, testid?: string }} options - wiring.
 * @returns {HTMLButtonElement} a real switch with `role="switch"`.
 */
export function switchControl({ checked, label, onChange, disabled = false, testid = '' }) {
  const knob = fromMarkup(SWITCH_KNOB);
  const el = h('button', {
    type: 'button',
    class: `switch${checked ? ' is-on' : ''}`,
    role: 'switch',
    'aria-checked': checked ? 'true' : 'false',
    'aria-label': label,
    disabled,
    ...(testid ? { 'data-testid': testid } : {}),
  }, knob);
  el.addEventListener('click', () => {
    if (el.disabled) return;
    onChange(el.getAttribute('aria-checked') !== 'true');
  });
  return el;
}

/**
 * @param {HTMLButtonElement} el - switch element.
 * @param {boolean} checked - next state.
 */
export function setSwitch(el, checked) {
  el.setAttribute('aria-checked', checked ? 'true' : 'false');
  el.classList.toggle('is-on', checked);
}

/**
 * @param {{ label: string, variant?: 'primary' | 'secondary' | 'ghost' | 'danger', onClick?: Function, disabled?: boolean, title?: string, testid?: string, busy?: boolean, children?: unknown }} options - button.
 * @returns {HTMLButtonElement} button.
 */
export function button(options) {
  const { label, variant = 'secondary', onClick, disabled = false, title = '', testid = '', children = null } = options;
  const el = h('button', {
    type: 'button',
    class: `btn btn-${variant}`,
    disabled,
    ...(title ? { title } : {}),
    ...(testid ? { 'data-testid': testid } : {}),
  }, children === null ? label : children);
  if (typeof onClick === 'function') el.addEventListener('click', onClick);
  return el;
}

/**
 * @param {{ label: string, onClick: Function, title?: string, testid?: string, disabled?: boolean, danger?: boolean }} options - icon button.
 * @returns {HTMLButtonElement} square ghost button carrying an icon.
 */
export function iconButton({ label, onClick, title = '', testid = '', disabled = false, danger = false }) {
  const el = h('button', {
    type: 'button',
    class: `icon-btn${danger ? ' icon-btn-danger' : ''}`,
    'aria-label': label,
    title: title || label,
    disabled,
    ...(testid ? { 'data-testid': testid } : {}),
  }, icon('trash'));
  el.addEventListener('click', onClick);
  return el;
}

/**
 * @param {string} text - button text.
 * @param {string} testid - hook.
 * @returns {HTMLButtonElement} copy button that reports its own result.
 */
export function copyButton({ text, t, onResult, variant = 'ghost', label = '', testid = '' }) {
  const idle = label || t('copy');
  const el = button({ label: idle, variant, testid });
  let timer = null;
  el.addEventListener('click', async () => {
    const ok = await copyText(text);
    if (timer !== null) clearTimeout(timer);
    el.textContent = ok ? t('copied') : t('copyFailed');
    el.classList.toggle('is-copied', ok);
    el.classList.toggle('is-copy-failed', !ok);
    timer = setTimeout(() => {
      timer = null;
      el.textContent = idle;
      el.classList.remove('is-copied', 'is-copy-failed');
    }, 1_800);
    if (typeof onResult === 'function') onResult(ok);
  });
  return el;
}

/**
 * Copy through the async clipboard API, with a selection fallback for contexts
 * that only allow copying inside a user gesture.
 * @param {string} text - payload.
 * @returns {Promise<boolean>} whether the copy succeeded.
 */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * A field row: label, hint, optional override dot, and the control.
 * @param {{ label: string, hint?: string, override?: string, descriptionId?: string, inline?: boolean, control: Node }} options - field.
 * @returns {HTMLElement} row.
 */
export function field({ label, hint = '', override = '', inline = false, control }) {
  fieldSequence += 1;
  const hintId = hint ? `field-hint-${fieldSequence}` : '';
  const labelLine = h('span', { class: 'field-name' }, label);
  let dot = null;
  if (override) {
    dot = h('span', {
      class: 'override-dot',
      role: 'img',
      'aria-label': override,
      title: override,
      hidden: true,
    });
    labelLine.prepend(dot);
  }
  const target = control && control.selectEl ? control.selectEl : control;
  if (hintId && target && typeof target.setAttribute === 'function' && !target.hasAttribute('aria-describedby')) {
    target.setAttribute('aria-describedby', hintId);
  }
  const row = h('div', { class: `field${inline ? ' field-inline' : ''}` },
    h('div', { class: 'field-label' },
      h('div', { class: 'field-label-line' }, labelLine),
      hint ? h('p', { class: 'field-hint', id: hintId }, hint) : null),
    h('div', { class: 'field-control' }, control));
  row.overrideDot = dot;
  return row;
}

/**
 * Show or hide the "overridden here" dot of one field row.
 * @param {HTMLElement} row - element returned by field().
 * @param {boolean} on - whether the field is overridden.
 */
export function setOverride(row, on) {
  if (row && row.overrideDot) {
    if (row.overrideDot.hidden === on) row.overrideDot.hidden = !on;
  }
}

/**
 * @param {{ value: string, ariaLabel: string, onInput: Function, placeholder?: string, disabled?: boolean, mono?: boolean, testid?: string, type?: string, min?: number, max?: number, step?: number, inputMode?: string }} options - input wiring.
 * @returns {HTMLInputElement} input.
 */
export function textInput(options) {
  const el = h('input', {
    class: `input${options.mono ? ' input-mono' : ''}`,
    type: options.type || 'text',
    value: options.value ?? '',
    placeholder: options.placeholder || '',
    'aria-label': options.ariaLabel,
    disabled: options.disabled === true,
    ...(options.testid ? { 'data-testid': options.testid } : {}),
    ...(options.min !== undefined ? { min: String(options.min) } : {}),
    ...(options.max !== undefined ? { max: String(options.max) } : {}),
    ...(options.step !== undefined ? { step: String(options.step) } : {}),
    ...(options.inputMode ? { inputmode: options.inputMode } : {}),
  });
  el.addEventListener('input', () => options.onInput(el.value));
  return el;
}

/**
 * @param {{ value: string, options: Array<[string, string]>, ariaLabel: string, onChange: Function, disabled?: boolean, testid?: string }} settings - select wiring.
 * @returns {HTMLElement} select wrapper (native select plus a drawn chevron).
 */
export function selectControl({ value, options, ariaLabel, onChange, disabled = false, testid = '' }) {
  const select = h('select', {
    class: 'select-input',
    'aria-label': ariaLabel,
    disabled,
    ...(testid ? { 'data-testid': testid } : {}),
  }, options.map(([optionValue, optionLabel]) => h('option', { value: optionValue }, optionLabel)));
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
  const wrapper = h('span', { class: `select${disabled ? ' is-disabled' : ''}` }, select, h('span', { class: 'select-chevron', 'aria-hidden': 'true' }));
  wrapper.selectEl = select;
  return wrapper;
}

/**
 * @param {HTMLSelectElement} select - the native element inside a selectControl wrapper.
 * @param {string} value - next value.
 */
export function setSelect(select, value) {
  if (select.value !== String(value)) select.value = String(value);
}

/**
 * @param {{ value: string, ariaLabel: string, onInput: Function, placeholder?: string, disabled?: boolean, rows?: number, testid?: string }} options - textarea wiring.
 * @returns {HTMLTextAreaElement} textarea.
 */
export function textareaControl(options) {
  const el = h('textarea', {
    class: 'textarea',
    'aria-label': options.ariaLabel,
    placeholder: options.placeholder || '',
    rows: String(options.rows || 6),
    disabled: options.disabled === true,
    ...(options.testid ? { 'data-testid': options.testid } : {}),
  });
  el.value = options.value ?? '';
  el.addEventListener('input', () => options.onInput(el.value));
  return el;
}

/**
 * @param {{ text: string, t: Function, emptyText?: string, testid?: string, mono?: boolean, ariaLabel?: string }} options - code line.
 * @returns {HTMLElement} scrollable code line with its own copy button.
 */
export function codeBlock({ text, t, emptyText = '', testid = '', ariaLabel = '', mono = true }) {
  if (!text) return h('p', { class: 'code-empty' }, emptyText);
  return h('div', { class: 'code-block', ...(ariaLabel ? { 'aria-label': ariaLabel } : {}) },
    h('code', { class: `code-text${mono ? ' is-mono' : ''}`, ...(testid ? { 'data-testid': testid } : {}) }, text),
    copyButton({ text, t }));
}

/**
 * A page-level notice strip.
 * @param {{ kind: 'ok' | 'error' | 'info', text: string, t: Function, onClose: Function }} options - notice.
 * @returns {HTMLElement} notice with status role.
 */
export function noticeBar({ kind, text, t, onClose }) {
  const iconName = kind === 'ok' ? 'check' : kind === 'error' ? 'caution' : 'postquantum';
  return h('div', { class: `notice notice-${kind}`, role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'notice-icon', 'aria-hidden': 'true' }, icon(iconName)),
    h('p', { class: 'notice-text' }, text),
    h('button', {
      type: 'button',
      class: 'notice-close',
      'aria-label': t('dismiss'),
      title: t('dismiss'),
      onclick: onClose,
    }, '×'));
}

/**
 * @param {{ tone?: 'danger' | 'warn' | 'info', title?: string, children?: unknown }} options - inline alert.
 * @returns {HTMLElement} alert box.
 */
export function alertBox({ tone = 'info', title = '', children }) {
  return h('div', { class: `alert alert-${tone}` },
    title ? h('p', { class: 'alert-title' }, title) : null,
    h('div', { class: 'alert-body' }, children));
}

/**
 * @param {string} text - pill text.
 * @param {'pq' | 'accent' | 'quiet'} [tone] - colour role.
 * @returns {HTMLElement} small capsule.
 */
export function pill(text, tone = 'quiet') {
  return h('span', { class: `pill pill-${tone}` }, text);
}

/**
 * @returns {HTMLElement} three loading skeleton lines.
 */
export function skeleton() {
  return h('div', { class: 'skeleton', 'aria-hidden': 'true' },
    h('div', { class: 'skeleton-line skeleton-title' }),
    h('div', { class: 'skeleton-line skeleton-body' }),
    h('div', { class: 'skeleton-line skeleton-body-short' }));
}

/**
 * @param {{ matrix: object, t: Function }} options - pairing QR matrix.
 * @returns {HTMLElement | null} white QR board, or null when the matrix is unusable.
 */
export function qrBoard({ matrix, t }) {
  const geometry = qrGeometry(matrix);
  if (!geometry) return null;
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', geometry.viewBox);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('qrAlt'));
  svg.setAttribute('shape-rendering', 'crispEdges');
  const board = document.createElementNS(svgNs, 'rect');
  board.setAttribute('width', '100%');
  board.setAttribute('height', '100%');
  board.setAttribute('fill', '#ffffff');
  const path = document.createElementNS(svgNs, 'path');
  path.setAttribute('d', geometry.path);
  path.setAttribute('fill', '#000000');
  svg.append(board, path);
  return h('div', { class: 'qr-board' }, svg);
}

/**
 * @param {HTMLElement} el - element.
 * @param {string} text - next text.
 */
export function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

/**
 * @param {HTMLElement} el - element.
 * @param {boolean} hidden - next visibility.
 */
export function setHidden(el, hidden) {
  if (el.hidden !== hidden) el.hidden = hidden;
}

/**
 * @param {HTMLElement} el - button or control.
 * @param {boolean} disabled - next disabled state.
 */
export function setDisabled(el, disabled) {
  if (el.disabled !== disabled) el.disabled = disabled;
}

/**
 * @param {HTMLElement} el - element.
 * @param {string} name - class name.
 * @param {boolean} on - whether to add.
 */
export function setClass(el, name, on) {
  if (el.classList.contains(name) !== on) el.classList.toggle(name, on);
}

/**
 * Update an input's value, but never while the user is typing into it.
 * @param {HTMLInputElement | HTMLTextAreaElement} input - control.
 * @param {string} value - next value.
 */
export function setValue(input, value) {
  if (input === document.activeElement) return;
  if (input.value !== String(value)) input.value = String(value);
}

/**
 * Rebuild an element's children only when the signature changed.
 * @param {HTMLElement} el - container.
 * @param {unknown} signature - comparable identity; callers pass JSON.
 * @param {() => Node[]} build - child factory.
 */
export function syncSignature(el, signature, build) {
  const key = typeof signature === 'string' ? signature : JSON.stringify(signature);
  if (el.__syncKey === key) return;
  el.__syncKey = key;
  el.replaceChildren(...build());
}

/**
 * Update the check state of a switch and its disabled flag.
 * @param {HTMLButtonElement} el - switch.
 * @param {boolean} checked - next checked.
 * @param {boolean} disabled - next disabled.
 */
export function setSwitchState(el, checked, disabled) {
  setSwitch(el, checked);
  setDisabled(el, disabled);
}
