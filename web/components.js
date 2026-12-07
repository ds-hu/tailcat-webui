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
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.9 8.4 6.4 12 13.1 4.4"/></svg>',
  postquantum:
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M12 2.4 20.3 7.2v9.6L12 21.6 3.7 16.8V7.2Z"/><path d="M12 2.4V12l8.3 4.8M12 12 3.7 16.8" opacity=".55" stroke-width="1.1"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/></svg>',
  eye: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"><path d="M1.6 8s2.3-4.1 6.4-4.1S14.4 8 14.4 8s-2.3 4.1-6.4 4.1S1.6 8 1.6 8Z"/><circle cx="8" cy="8" r="1.9"/></svg>',
  eyeOff:
    '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M1.6 8s2.3-4.1 6.4-4.1S14.4 8 14.4 8s-2.3 4.1-6.4 4.1S1.6 8 1.6 8Z"/><circle cx="8" cy="8" r="1.9"/><path d="M2.5 2.5l11 11"/></svg>',
  copy: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35"><rect x="5.5" y="5.5" width="7.8" height="7.8" rx="1.8"/><path d="M10.5 5.5V4a1.1 1.1 0 0 0-1.1-1.1H4A1.1 1.1 0 0 0 2.9 4v5.4A1.1 1.1 0 0 0 4 10.5h1.5" stroke-linecap="round"/></svg>',
  qr: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="2.2" y="2.2" width="4.6" height="4.6" rx="0.9"/><rect x="9.2" y="2.2" width="4.6" height="4.6" rx="0.9"/><rect x="2.2" y="9.2" width="4.6" height="4.6" rx="0.9"/><path d="M9.4 9.4h1.9v1.9H9.4zM12 12h1.8v1.8H12zM9.4 12.8h1.3v1.2H9.4z" fill="currentColor" stroke="none"/></svg>',
  external:
    '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M6.2 3H3.9A1.4 1.4 0 0 0 2.5 4.4v7.7a1.4 1.4 0 0 0 1.4 1.4h7.7a1.4 1.4 0 0 0 1.4-1.4V9.8M9.3 2.2h4.5v4.5M13.8 2.2 7.6 8.4"/></svg>',
  plus: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 3.5v9M3.5 8h9"/></svg>',
  play: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="currentColor"><path d="M4.6 3.1a.6.6 0 0 1 .9-.5l7.4 4.9a.6.6 0 0 1 0 1l-7.4 4.9a.6.6 0 0 1-.9-.5V3.1Z"/></svg>',
  stop: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.45"><rect x="3.5" y="3.5" width="9" height="9" rx="1.6"/></svg>',
  restart:
    '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M13.2 7.6A5.2 5.2 0 1 1 11.7 4.2"/><path d="M13.3 2.7v2.9h-2.9"/></svg>',
  rotate:
    '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 5.4A5.1 5.1 0 0 1 12.6 4.4M12.8 10.6a5.1 5.1 0 0 1-9.4 1"/><path d="M10.4 4.7h2.6V2.1M5.6 11.3H3v2.6"/></svg>',
  roomOverview:
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"><path d="M8 1.9 9.5 6.5 14.1 8 9.5 9.5 8 14.1 6.5 9.5 1.9 8 6.5 6.5Z"/></svg>',
  roomSettings:
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/><circle cx="5.5" cy="4.5" r="1.4" fill="var(--tw-surface)"/><circle cx="10.5" cy="8" r="1.4" fill="var(--tw-surface)"/><circle cx="6.5" cy="11.5" r="1.4" fill="var(--tw-surface)"/></svg>',
  roomDiagnostics:
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M1.8 8.5h2.7l1.7-4.4 2.8 7.6 1.8-4.7 1.2 1.5h2.2"/></svg>',
  drawerTunnel:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.4" cy="8" r="2.6"/><path d="M8 8h5.5M11.6 8v2.2M13.5 8v1.6"/></svg>',
  drawerRelay:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35"><circle cx="3.2" cy="8" r="1.7"/><circle cx="12.8" cy="4.2" r="1.7"/><circle cx="12.8" cy="11.8" r="1.7"/><path d="M4.8 7.4 11.2 4.8M4.8 8.6l6.4 2.6" stroke-linecap="round"/></svg>',
  drawerAddress:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"><circle cx="8" cy="8" r="5.6"/><path d="M10.4 5.6 8.9 9.1 5.6 10.4 7.1 6.9Z"/></svg>',
  drawerAccess:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"><path d="M8 2.1 13.1 4.2v3.7c0 3-2.1 5-5.1 6-3-1-5.1-3-5.1-6V4.2Z"/><path d="M6.1 8.1 7.4 9.4 10.1 6.6" stroke-linecap="round"/></svg>',
  drawerAutomation:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"><path d="M12.8 6.4A5.1 5.1 0 0 0 3.7 5M3.2 9.6A5.1 5.1 0 0 0 12.3 11"/><path d="M13 3.7v2.8h-2.8M3 12.3V9.5h2.8" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/></svg>',
  diagFacts:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"><rect x="2.6" y="2.6" width="10.8" height="10.8" rx="2.4"/><path d="M5.4 6h5.2M5.4 8.4h5.2M5.4 10.8h3.2"/></svg>',
  diagProgram:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><rect x="2.2" y="3" width="11.6" height="10" rx="2.2"/><path d="M5.1 6.4 7.2 8 5.1 9.6M8.5 9.8h2.6"/></svg>',
  diagConnections:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 5.6h9.6M9.6 3.2 12.1 5.6 9.6 8M13.5 10.4H3.9M6.4 8 3.9 10.4 6.4 12.8"/></svg>',
  diagRefusals:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"><circle cx="8" cy="8" r="5.5"/><path d="M4.3 11.7 11.7 4.3"/></svg>',
  diagLog:
    '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M3.4 2.4h6.4l2.8 2.8v8.4H3.4Z"/><path d="M9.8 2.4v2.8h2.8M5.6 8h4.8M5.6 10.6h3.6"/></svg>',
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
 * The 3x3 Tailcat dot-matrix motif echoing the character's earring and plush.
 * Decorative only.
 * @param {number} [size] - rendered width and height in pixels.
 * @returns {Element} dot grid SVG.
 */
export function dotGrid(size = 16) {
  return fromMarkup(`<svg class="dot-grid" width="${size}" height="${size}" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
    <g fill="currentColor">
      <circle cx="3.5" cy="3.5" r="1.45" opacity=".72"/>
      <circle cx="9" cy="3.5" r="1.45"/>
      <circle cx="14.5" cy="3.5" r="1.45" opacity=".72"/>
      <circle cx="3.5" cy="9" r="1.45"/>
      <circle cx="9" cy="9" r="1.65" fill="var(--tw-accent-fill)"/>
      <circle cx="14.5" cy="9" r="1.45"/>
      <circle cx="3.5" cy="14.5" r="1.45" opacity=".72"/>
      <circle cx="9" cy="14.5" r="1.45"/>
      <circle cx="14.5" cy="14.5" r="1.45" opacity=".72"/>
    </g>
  </svg>`);
}

/**
 * A quiet four-point star paired with a companion glint. Decorative only.
 * @param {number} [size] - rendered width and height in pixels.
 * @returns {Element} star SVG.
 */
export function nightStar(size = 14) {
  return fromMarkup(`<svg class="night-star" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <path d="M8 1.5 9.4 6.6 14.5 8 9.4 9.4 8 14.5 6.6 9.4 1.5 8 6.6 6.6Z" fill="currentColor"/>
    <circle cx="13.2" cy="2.8" r="1" fill="currentColor" opacity=".65"/>
  </svg>`);
}

/**
 * Decorative constellation filigree for the pairing ticket header.
 * @returns {Element} constellation SVG.
 */
export function ticketConstellation() {
  return fromMarkup(`<svg class="ticket-constellation" width="64" height="16" viewBox="0 0 64 16" aria-hidden="true" focusable="false">
    <path d="M9.5 4.2A4.2 4.2 0 1 0 13.4 10a3.4 3.4 0 1 1-3.9-5.8Z" fill="currentColor" opacity=".78"/>
    <path d="M18 8h15" stroke="currentColor" stroke-width="0.9" stroke-dasharray="2 3" opacity=".38"/>
    <path d="M38 3.2 39 7l3.8 1-3.8 1-1 3.8-1-3.8L33.2 8 37 7Z" fill="var(--tw-accent-fill)" opacity=".88"/>
    <g fill="currentColor" opacity=".62">
      <circle cx="51" cy="4" r="1.05"/><circle cx="55" cy="4" r="1.05"/><circle cx="59" cy="4" r="1.05"/>
      <circle cx="51" cy="8" r="1.05"/><circle cx="55" cy="8" r="1.2" fill="var(--tw-accent-fill)" opacity="1"/><circle cx="59" cy="8" r="1.05"/>
      <circle cx="51" cy="12" r="1.05"/><circle cx="55" cy="12" r="1.05"/><circle cx="59" cy="12" r="1.05"/>
    </g>
  </svg>`);
}

/**
 * Low-contrast geometric lattice watermark behind the post-quantum callout.
 * @returns {Element} watermark SVG.
 */
export function pqWatermark() {
  return fromMarkup(`<svg class="pq-watermark" width="120" height="120" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
    <g fill="none" stroke="currentColor" stroke-width="1.2">
      <path d="M60 10 103 35v50L60 110 17 85V35Z"/>
      <path d="M60 28 88 44v32L60 92 32 76V44Z" opacity=".65"/>
      <path d="M60 10v100M17 35l86 50M103 35 17 85" opacity=".4"/>
    </g>
    <circle cx="60" cy="60" r="3.5" fill="currentColor"/>
  </svg>`);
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
 * The ticket's round postmark stamp: a dashed outer gold halo, the artwork
 * portrait inside a fine ring, and a rose ribbon pinned to its corner.
 * @returns {HTMLElement} seal.
 */
export function catSeal() {
  return h('span', { class: 'cat-seal', 'aria-hidden': 'true' },
    h('span', { class: 'cat-seal-ring' }),
    h('img', {
      class: 'cat-seal-img',
      src: '/assets/portrait.jpg',
      alt: '',
      width: 64,
      height: 64,
      decoding: 'async',
    }),
    ribbonBow(22));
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
 * @param {{ label: string, variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'pq', iconName?: string, onClick?: Function, disabled?: boolean, title?: string, testid?: string, busy?: boolean, children?: unknown }} options - button.
 * @returns {HTMLButtonElement} button.
 */
export function button(options) {
  const {
    label,
    variant = 'secondary',
    iconName = '',
    onClick,
    disabled = false,
    title = '',
    testid = '',
    children = null,
  } = options;
  let content = children;
  let iconEl = null;
  let labelEl = null;
  if (children === null && iconName) {
    iconEl = h('span', { class: 'btn-icon', 'aria-hidden': 'true' }, icon(iconName));
    labelEl = h('span', { class: 'btn-label' }, label);
    content = [iconEl, labelEl];
  } else if (children === null) {
    labelEl = h('span', { class: 'btn-label' }, label);
    content = labelEl;
  }
  const el = h('button', {
    type: 'button',
    class: `btn btn-${variant}`,
    disabled,
    ...(title ? { title } : {}),
    ...(testid ? { 'data-testid': testid } : {}),
  }, content);
  el.iconEl = iconEl;
  el.labelEl = labelEl;
  if (typeof onClick === 'function') el.addEventListener('click', onClick);
  return el;
}

/**
 * Update a button's visible label without clobbering its leading icon.
 * @param {HTMLButtonElement} el - button created by `button()`.
 * @param {string} text - next label.
 */
export function setButtonLabel(el, text) {
  const target = el && el.labelEl ? el.labelEl : el;
  if (target && target.textContent !== text) target.textContent = text;
}

/**
 * Swap the decorative leading icon of a button created with `iconName`.
 * @param {HTMLButtonElement} el - button created by `button()`.
 * @param {string} iconName - ICONS key.
 */
export function setButtonIcon(el, iconName) {
  if (!el || !el.iconEl || el.iconEl.dataset.icon === iconName) return;
  el.iconEl.dataset.icon = iconName;
  el.iconEl.replaceChildren(icon(iconName));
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
 * @param {{ text: string, t: Function, onResult?: Function, variant?: string, label?: string, testid?: string }} options - copy button.
 * @returns {HTMLButtonElement} copy button that reports its own result.
 */
export function copyButton({ text, t, onResult, variant = 'ghost', label = '', testid = '' }) {
  const idle = label || t('copy');
  const el = button({ label: idle, iconName: 'copy', variant, testid });
  let timer = null;
  el.addEventListener('click', async () => {
    const ok = await copyText(text);
    if (timer !== null) clearTimeout(timer);
    setButtonLabel(el, ok ? t('copied') : t('copyFailed'));
    setButtonIcon(el, ok ? 'check' : 'copy');
    el.classList.toggle('is-copied', ok);
    el.classList.toggle('is-copy-failed', !ok);
    timer = setTimeout(() => {
      timer = null;
      setButtonLabel(el, idle);
      setButtonIcon(el, 'copy');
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
 * @param {{ label: string, hint?: string, override?: string, inline?: boolean, control: Node }} options - field.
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
 * @param {string} [iconName] - optional leading decorative icon.
 * @returns {HTMLElement} small capsule.
 */
export function pill(text, tone = 'quiet', iconName = '') {
  return h('span', { class: `pill pill-${tone}` },
    iconName ? h('span', { class: 'pill-icon', 'aria-hidden': 'true' }, icon(iconName)) : null,
    h('span', null, text));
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
