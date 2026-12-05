/**
 * Helpers for the screenshot workflow.
 *
 * The console is a normal local web page, so the page helpers only rely on the
 * stable `data-testid` hooks the interface ships for exactly this purpose. The
 * API helpers are used to put the tunnel in a demonstrative state first; the
 * screenshots then show the same UI an operator would see.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

/** The masked address the ticket shows by default (18 stars). */
export const MASK = '******************';

/** One complete, valid mapping: virtual port 13080 → a local dev server. */
export const DEMO_MAPPING = '13080:localhost:3000';

/** The device key the demo allow-list contains (a syntactically valid nodekey). */
export const DEMO_DEVICE_KEY =
  'nodekey:4f2a9c7e1b8d3650a4c9e2f7b1d8a6350c4e9f2a7b5d8c1e4f6a9b2c5d7e8f01';

/**
 * @param {number} ms - delay.
 * @returns {Promise<void>} resolved after the delay.
 */
export function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * @param {string} baseUrl - console URL.
 * @returns {{ state: () => Promise<object>, action: (action: string, payload?: object) => Promise<object> }} API client.
 */
export function createApi(baseUrl) {
  const base = String(baseUrl).replace(/\/+$/, '');

  /**
   * @param {Response} response - fetch response.
   * @returns {Promise<object>} parsed JSON body.
   */
  async function readJson(response) {
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`The console returned a non-JSON response (HTTP ${response.status}).`);
    }
  }

  return {
    async state() {
      const response = await fetch(`${base}/api/state`);
      const body = await readJson(response);
      if (!response.ok || body.ok !== true) {
        throw new Error(`GET /api/state failed (HTTP ${response.status}).`);
      }
      return body;
    },

    async action(action, payload = {}) {
      const response = await fetch(`${base}/api/action`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-tailcat-webui': '1',
        },
        body: JSON.stringify({ action, ...payload }),
      });
      const body = await readJson(response);
      if (!response.ok || body.ok !== true) {
        const detail = body && body.error
          ? `${body.error.code}: ${body.error.message}`
          : `HTTP ${response.status}`;
        throw new Error(`The ${action} action failed (${detail}).`);
      }
      return body;
    },
  };
}

/**
 * Put the tunnel in the state the screenshots describe: one mapping, one
 * allowed device, and a running tunnel. Uses the console API, not the stub.
 * @param {{ state: Function, action: Function }} api - client.
 * @returns {Promise<object>} online state.
 */
export async function seedDemo(api) {
  let state = await api.state();
  const targets = Array.isArray(state.settings?.extraTargets) ? state.settings.extraTargets : [];
  if (!targets.includes(DEMO_MAPPING)) {
    state = await api.action('settings', { settings: { extraTargets: [DEMO_MAPPING] } });
  }

  const allow = Array.isArray(state.devices?.allow) ? state.devices.allow : [];
  if (!allow.includes(DEMO_DEVICE_KEY)) {
    state = await api.action('devices', { allow: [DEMO_DEVICE_KEY] });
  }

  if (state.tailcat?.phase !== 'online') {
    state = await api.action('start');
  }

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    state = await api.state();
    if (state.tailcat?.phase === 'online' && state.pairing?.address) break;
    await delay(250);
  }
  if (state.tailcat?.phase !== 'online' || !state.pairing?.address) {
    const detail = state.tailcat?.lastError || 'the tunnel did not report an address';
    throw new Error(`Could not bring the demo tunnel online: ${detail}`);
  }
  const command = state.pairing && typeof state.pairing.command === 'string' ? state.pairing.command : '';
  if (command === '') {
    // A saved mapping is what the ticket derives its forward command from. If
    // this is empty the screenshot would silently document the wrong ticket.
    throw new Error('The seeded tunnel has a mapping but pairing.command is empty; the ticket would show no command.');
  }
  return state;
}

/**
 * Open the console in a fresh browser context with deterministic theme and
 * language preferences.
 * @param {{ browser: import('playwright').Browser, url: string, viewport: {width: number, height: number}, theme?: 'light' | 'dark', lang?: 'zh' | 'en', deviceScaleFactor?: number, expectAddress?: boolean }} options - page setup.
 * @returns {Promise<{ context: object, page: import('playwright').Page, errors: string[] }>} page.
 */
export async function openPage({
  browser,
  url,
  viewport,
  theme = 'light',
  lang = 'zh',
  deviceScaleFactor = 1,
  expectAddress = true,
}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor,
    locale: lang === 'zh' ? 'zh-CN' : 'en-US',
    colorScheme: theme,
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'no-preference',
  });
  await context.addInitScript(({ storedTheme, storedLang }) => {
    try {
      localStorage.setItem('tailcat-webui.theme', storedTheme);
      localStorage.setItem('tailcat-webui.lang', storedLang);
    } catch {
      // Storage can be blocked; the page then follows its own defaults.
    }
  }, { storedTheme: theme, storedLang: lang });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitForReady(page, lang, { expectAddress });
  return { context, page, errors };
}

/**
 * Wait until the shell, the room tabs, the status word, and (optionally) the
 * masked ticket address are all rendered.
 * @param {import('playwright').Page} page - page.
 * @param {'zh' | 'en'} [lang] - expected document language.
 * @param {{ expectAddress?: boolean }} [options] - whether a live address is expected.
 * @returns {Promise<void>} resolved when ready.
 */
export async function waitForReady(page, lang = 'zh', { expectAddress = true } = {}) {
  await page.waitForSelector('[data-testid="ticket"]', { state: 'visible', timeout: 20_000 });
  await page.waitForSelector('[data-testid="theme-toggle"]', { state: 'visible', timeout: 20_000 });
  await page.waitForSelector('[data-testid="lang-toggle"]', { state: 'visible', timeout: 20_000 });
  await page.waitForFunction(
    () => document.querySelectorAll('#room-rail [role="tab"]').length === 3,
    null,
    { timeout: 20_000 },
  );
  const documentLang = await page.evaluate(() => document.documentElement.lang);
  if (documentLang !== lang) {
    throw new Error(`The page language is "${documentLang}", expected "${lang}".`);
  }
  await page.waitForFunction(
    ({ mask, unknownWords, requireAddress }) => {
      const status = document.querySelector('[data-testid="status-phase"]')?.textContent?.trim() ?? '';
      const address = document.querySelector('[data-testid="ticket-address"]')?.textContent?.trim() ?? '';
      const statusReady = status !== '' && !unknownWords.includes(status);
      return statusReady && (!requireAddress || address === mask);
    },
    { mask: MASK, unknownWords: ['未知', 'Unknown'], requireAddress: expectAddress },
    { timeout: 25_000 },
  );
  await page.waitForFunction(
    () => [...document.querySelectorAll('[data-testid^="room-panel-"]')].some((panel) => !panel.hidden),
    null,
    { timeout: 20_000 },
  );
}

/**
 * Switch rooms through the tab rail and wait for the panel.
 * @param {import('playwright').Page} page - page.
 * @param {'overview' | 'settings' | 'diagnostics'} room - room id.
 * @returns {Promise<void>} resolved after the room is visible.
 */
export async function goRoom(page, room) {
  await page.click(`[data-testid="room-${room}"]`);
  await page.waitForFunction(
    (id) => {
      const tab = document.querySelector(`[data-testid="room-${id}"]`);
      const panel = document.querySelector(`[data-testid="room-panel-${id}"]`);
      return tab?.getAttribute('aria-selected') === 'true' && Boolean(panel) && !panel.hidden;
    },
    room,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(150);
}

/**
 * Expand one settings drawer and bring it into view.
 * @param {import('playwright').Page} page - page (already on settings).
 * @param {'tunnel' | 'relay' | 'address' | 'access' | 'automation'} drawer - drawer id.
 * @returns {Promise<void>} resolved after the drawer is open.
 */
export async function openDrawer(page, drawer) {
  const toggle = page.locator(`[data-testid="drawer-${drawer}-toggle"]`);
  await toggle.scrollIntoViewIfNeeded();
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await page.waitForFunction(
    (id) => {
      const body = document.querySelector(`[data-testid="drawer-${id}"] .drawer-body`);
      return Boolean(body) && !body.hidden;
    },
    drawer,
    { timeout: 10_000 },
  );
  await page.locator(`[data-testid="drawer-${drawer}"]`).scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
}



/**
 * @param {import('playwright').Page} page - page.
 * @param {string} label - context for the failure message.
 * @returns {Promise<void>} resolves when the document does not overflow.
 */
export async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => {
    const root = document.documentElement;
    const widest = [];
    if (root.scrollWidth > window.innerWidth + 1) {
      for (const element of document.querySelectorAll('body *')) {
        const rect = element.getBoundingClientRect();
        if (rect.right > window.innerWidth + 1 && rect.width > 24) {
          widest.push({
            tag: element.tagName.toLowerCase(),
            className: typeof element.className === 'string' ? element.className : '',
            left: Math.round(rect.left),
            top: Math.round(rect.top),
            right: Math.round(rect.right),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            background: getComputedStyle(element).backgroundColor,
            radius: getComputedStyle(element).borderRadius,
          });
        }
      }
    }
    const large = [];
    for (const element of document.querySelectorAll('body *')) {
      const rect = element.getBoundingClientRect();
      if (rect.width * rect.height < 0.15 * window.innerWidth * window.innerHeight) continue;
      const background = getComputedStyle(element).backgroundColor;
      if (background === 'rgba(0, 0, 0, 0)' || background === 'transparent') continue;
      large.push({
        tag: element.tagName.toLowerCase(),
        className: typeof element.className === 'string' ? element.className : '',
        left: Math.round(rect.left),
        top: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        background,
        radius: getComputedStyle(element).borderRadius,
      });
    }
    return {
      scrollWidth: root.scrollWidth,
      innerWidth: window.innerWidth,
      widest: widest.slice(0, 8),
      large: large.slice(0, 10),
    };
  });
  if (metrics.scrollWidth > metrics.innerWidth + 1) {
    throw new Error(
      `Horizontal overflow at ${label}: scrollWidth ${metrics.scrollWidth} > innerWidth ${metrics.innerWidth}. ` +
        `Widest elements: ${JSON.stringify(metrics.widest)}. Large painted elements: ${JSON.stringify(metrics.large)}`,
    );
  }
}

/**
 * Reset both the page scroll and any room scroll before a capture, so every
 * screenshot starts from the top of the console surface.
 * @param {import('playwright').Page} page - page.
 * @returns {Promise<void>} resolved after the scroll is reset.
 */
export async function resetScroll(page) {
  await page.evaluate(() => {
    window.scrollTo({ top: 0, left: 0 });
    for (const element of document.querySelectorAll('.room, .app-main, .content')) {
      element.scrollTop = 0;
      element.scrollLeft = 0;
    }
  });
  await page.waitForTimeout(120);
}

/**
 * Take one viewport screenshot.
 * @param {import('playwright').Page} page - page.
 * @param {string} dir - output directory.
 * @param {string} name - file name.
 * @returns {Promise<string>} saved path.
 */
export async function shot(page, dir, name) {
  const file = path.join(dir, name);
  await page.screenshot({ path: file, animations: 'disabled' });
  console.log(`[screenshots] saved ${name}`);
  return file;
}

/**
 * Fail when the page raised an uncaught error. Console errors are reported but
 * do not fail the run: a console error alone does not break a screenshot.
 * @param {string[]} errors - collected messages.
 * @returns {void}
 */
export function assertPageHealthy(errors) {
  const pageErrors = errors.filter((entry) => entry.startsWith('pageerror:'));
  for (const entry of errors) console.warn(`[screenshots] ${entry}`);
  if (pageErrors.length > 0) {
    throw new Error(`The page raised ${pageErrors.length} uncaught error(s):\n${pageErrors.join('\n')}`);
  }
}

/**
 * Write the debug screenshot and the visible text of a failing page.
 * @param {import('playwright').Page} page - page.
 * @param {string} dir - output directory.
 * @returns {Promise<void>} resolved after the artifacts are written.
 */
export async function captureFailure(page, dir) {
  const file = path.join(dir, 'debug.png');
  try {
    await page.screenshot({ path: file, fullPage: true });
    console.error(`[screenshots] debug screenshot: ${file}`);
  } catch (error) {
    console.error(`[screenshots] could not write the debug screenshot: ${error instanceof Error ? error.message : error}`);
  }
  try {
    const text = await page.evaluate(() => document.body.innerText.slice(0, 6_000));
    console.error('[screenshots] page text follows:\n---\n' + text + '\n---');
  } catch {
    // The page is already gone; nothing else to print.
  }
  try {
    const html = await page.content();
    await fs.writeFile(path.join(dir, 'debug.html'), html);
    console.error(`[screenshots] debug HTML: ${path.join(dir, 'debug.html')}`);
  } catch (error) {
    console.error(`[screenshots] could not write the debug HTML: ${error instanceof Error ? error.message : error}`);
  }
  try {
    const probe = await page.evaluate(() => {
      const describe = (element) => ({
        tag: element.tagName.toLowerCase(),
        className: typeof element.className === 'string' ? element.className : String(element.getAttribute('class') ?? ''),
        background: getComputedStyle(element).backgroundColor,
        color: getComputedStyle(element).color,
        fontSize: getComputedStyle(element).fontSize,
        html: element.outerHTML.slice(0, 180),
      });
      const points = [
        [0.28, 0.5],
        [0.6, 0.5],
        [0.6, 0.72],
        [0.5, 0.25],
      ].map(([fx, fy]) => [Math.round(window.innerWidth * fx), Math.round(window.innerHeight * fy)]);
      return points.map(([x, y]) => ({
        x,
        y,
        stack: document.elementsFromPoint(x, y).slice(0, 6).map(describe),
      }));
    });
    console.error('[screenshots] element probe:\n' + JSON.stringify(probe, null, 1));
  } catch (error) {
    console.error(`[screenshots] element probe failed: ${error instanceof Error ? error.message : error}`);
  }
}
