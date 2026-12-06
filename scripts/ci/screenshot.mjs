/**
 * Capture the documentation screenshots against a locally running console.
 *
 * This script runs only inside `.github/workflows/screenshot.yml`; it is never
 * part of the published package and is never executed on a developer machine.
 *
 * The workflow starts two servers first:
 *   - the normal console (a deterministic tailcat stub on PATH), seeded through
 *     its API with one mapping and one allowed device;
 *   - an install-missing console (`--binary` points at a path that does not
 *     exist), used for the "tailcat is not installed" screenshot.
 *
 * Every shot captures the whole console surface, not a clipped dialog: viewport
 * screenshots from the top of the page.
 */

import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  DEMO_MAPPING,
  assertNoHorizontalOverflow,
  assertPageHealthy,
  captureFailure,
  createApi,
  goRoom,
  openDrawer,
  openPage,
  resetScroll,
  seedDemo,
  shot,
} from './page.mjs';

const UI_URL = process.env.TAILCAT_WEBUI_URL || 'http://127.0.0.1:17890';
const EMPTY_URL = process.env.TAILCAT_WEBUI_EMPTY_URL || 'http://127.0.0.1:17891';
const OUTPUT_DIR = fileURLToPath(new URL('../../docs/screenshots/', import.meta.url));

/** Width of the wide documentation shots. */
const WIDE_WIDTH = 1440;
/** Height floor so a short page still reads as a console surface, not a strip. */
const MIN_HEIGHT = 900;
/** Height cap; a very long page keeps its own scroll rather than a giant image. */
const MAX_HEIGHT = 2400;
/** A tighter first-screen frame for the two ticket close-ups. */
const TICKET_FRAME = { width: 1180, height: 1000 };

/**
 * @param {number} ms - delay.
 * @returns {Promise<void>} resolved after the delay.
 */
function wait(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Size the viewport to the whole console surface: the top bar plus the content
 * of the current room, with a floor and a cap. This keeps documentation images
 * complete without the blank half-screen a fixed 2200px frame would add.
 * @param {import('playwright').Page} page - page.
 * @param {number} [width] - viewport width.
 * @returns {Promise<{width: number, height: number}>} the applied viewport.
 */
async function fitViewport(page, width = WIDE_WIDTH) {
  const height = await page.evaluate(({ floor, cap }) => {
    const content = document.querySelector('.content');
    if (!content) return floor;
    const top = content.getBoundingClientRect().top + window.scrollY;
    return Math.ceil(Math.min(cap, Math.max(floor, top + content.scrollHeight + 48)));
  }, { floor: MIN_HEIGHT, cap: MAX_HEIGHT });
  const viewport = { width, height };
  await page.setViewportSize(viewport);
  await page.waitForTimeout(250);
  return viewport;
}

/**
 * @param {import('playwright').Page} page - page.
 * @param {{width: number, height: number}} viewport - viewport the shot uses.
 * @param {string} label - failure context.
 * @returns {Promise<void>} resolves when the ticket is entirely inside the viewport.
 */
async function assertTicketFullyVisible(page, viewport, label) {
  const box = await page.locator('[data-testid="ticket"]').boundingBox();
  if (!box) throw new Error(`${label}: the ticket was not rendered.`);
  const top = Math.round(box.y);
  const bottom = Math.round(box.y + box.height);
  if (top < 0 || bottom > viewport.height) {
    throw new Error(`${label}: the ticket is clipped (y ${top}–${bottom}, viewport height ${viewport.height}).`);
  }
}

async function main() {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });

  const api = createApi(UI_URL);
  const state = await seedDemo(api);
  const targets = Array.isArray(state.settings?.extraTargets) ? state.settings.extraTargets : [];
  if (!targets.includes(DEMO_MAPPING)) {
    throw new Error(`The demo mapping ${DEMO_MAPPING} is not in the saved settings.`);
  }
  console.log(
    `[screenshots] demo tunnel ${state.tailcat?.phase}; ` +
      `${targets.length} mapping(s); ` +
      `${Array.isArray(state.devices?.allow) ? state.devices.allow.length : 0} allowed device(s)`,
  );

  const browser = await chromium.launch();
  /** @type {import('playwright').Page | null} */
  let page = null;
  /** @type {string[]} */
  const saved = [];

  try {
    /* 01, 05, 06 and the two ticket close-ups share one light wide context. */
    const wide = await openPage({
      browser,
      url: UI_URL,
      viewport: { width: WIDE_WIDTH, height: MIN_HEIGHT },
      theme: 'light',
      lang: 'zh',
      deviceScaleFactor: 1,
    });
    page = wide.page;

    await wait(1_000);
    await fitViewport(page);
    await resetScroll(page);
    saved.push(await shot(page, OUTPUT_DIR, '01-overview-light.png'));
    assertPageHealthy(wide.errors);

    /* 09 — the keeper card, close up. */
    const keeper = page.locator('[data-testid="keeper"]').first();
    await keeper.scrollIntoViewIfNeeded();
    await wait(300);
    const keeperFile = `${OUTPUT_DIR}09-keeper.png`;
    await keeper.screenshot({ path: keeperFile });
    saved.push(keeperFile);

    await goRoom(page, 'settings');
    await openDrawer(page, 'tunnel');
    await fitViewport(page);
    await resetScroll(page);
    await wait(250);
    saved.push(await shot(page, OUTPUT_DIR, '05-settings-light.png'));

    await goRoom(page, 'diagnostics');
    await fitViewport(page);
    await resetScroll(page);
    await wait(250);
    saved.push(await shot(page, OUTPUT_DIR, '06-diagnostics-light.png'));

    /* Ticket close-ups: a shorter frame keeps the whole ticket in the shot. */
    await page.setViewportSize(TICKET_FRAME);
    await goRoom(page, 'overview');
    await wait(900);
    await resetScroll(page);
    await assertTicketFullyVisible(page, TICKET_FRAME, 'ticket close-up');
    saved.push(await shot(page, OUTPUT_DIR, '03-ticket-light.png'));

    await page.click('[data-testid="ticket-show-qr"]');
    await page.waitForSelector('[data-testid="ticket"] .qr-board', { state: 'visible', timeout: 10_000 });
    await wait(300);
    await resetScroll(page);
    await assertTicketFullyVisible(page, TICKET_FRAME, 'QR ticket');
    saved.push(await shot(page, OUTPUT_DIR, '04-ticket-qr-light.png'));
    assertPageHealthy(wide.errors);

    /* 02 — the same overview in the dark theme. */
    const dark = await openPage({
      browser,
      url: UI_URL,
      viewport: { width: WIDE_WIDTH, height: MIN_HEIGHT },
      theme: 'dark',
      lang: 'zh',
      deviceScaleFactor: 1,
    });
    page = dark.page;
    await wait(1_000);
    await fitViewport(page);
    await resetScroll(page);
    const darkTheme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    if (darkTheme !== 'dark') throw new Error(`The dark screenshot rendered with data-theme="${darkTheme}".`);
    saved.push(await shot(page, OUTPUT_DIR, '02-overview-dark.png'));
    assertPageHealthy(dark.errors);

    /* 07 — phone width, light, 390×844. */
    const mobile = await openPage({
      browser,
      url: UI_URL,
      viewport: { width: 390, height: 844 },
      theme: 'light',
      lang: 'zh',
      deviceScaleFactor: 2,
    });
    page = mobile.page;
    await wait(1_000);
    await resetScroll(page);
    await assertNoHorizontalOverflow(page, '390px overview');
    saved.push(await shot(page, OUTPUT_DIR, '07-mobile-overview.png'));

    /* The layout also has to survive 320px; no screenshot, just the check. */
    await page.setViewportSize({ width: 320, height: 720 });
    await goRoom(page, 'overview');
    await wait(500);
    await assertNoHorizontalOverflow(page, '320px overview');
    assertPageHealthy(mobile.errors);

    /* 08 — the install-missing state on the second, empty server. */
    const emptyApi = createApi(EMPTY_URL);
    let emptyState = await emptyApi.state();
    const emptyDeadline = Date.now() + 30_000;
    while (
      Date.now() < emptyDeadline &&
      (!emptyState.installer?.system || emptyState.installer.system.status === 'checking')
    ) {
      await wait(250);
      emptyState = await emptyApi.state();
    }
    const installerStatus = emptyState.installer?.system?.status;
    if (installerStatus !== 'missing') {
      throw new Error(
        `The install-missing server reported installer status "${installerStatus}"; ` +
          'start it with --binary pointing at a path that does not exist.',
      );
    }
    // Save one mapping so the empty ticket shows its online hint rather than
    // the "add a mapping" call-to-action; the install banner stays the point
    // of the screenshot. Saving settings never starts a stopped tunnel.
    const emptyTargets = Array.isArray(emptyState.settings?.extraTargets) ? emptyState.settings.extraTargets : [];
    if (!emptyTargets.includes(DEMO_MAPPING)) {
      await emptyApi.action('settings', { settings: { extraTargets: [DEMO_MAPPING] } });
    }
    const empty = await openPage({
      browser,
      url: EMPTY_URL,
      viewport: { width: WIDE_WIDTH, height: MIN_HEIGHT },
      theme: 'light',
      lang: 'zh',
      expectAddress: false,
    });
    page = empty.page;
    await goRoom(page, 'overview');
    await page.waitForSelector('[data-testid="program-banner-action"]', { state: 'visible', timeout: 10_000 });
    await wait(500);
    await fitViewport(page);
    await resetScroll(page);
    saved.push(await shot(page, OUTPUT_DIR, '08-install-missing.png'));
    assertPageHealthy(empty.errors);

    /* Report sizes so the package decision (1.2 MB budget) is measurable. */
    let total = 0;
    for (const file of saved) {
      const stats = await fs.stat(file);
      total += stats.size;
      console.log(`[screenshots] ${file.split('/').pop()} — ${(stats.size / 1024).toFixed(1)} KiB`);
    }
    console.log(`[screenshots] total ${(total / 1024).toFixed(1)} KiB across ${saved.length} files`);
    if (total > 1.2 * 1024 * 1024) {
      console.warn(
        '[screenshots] the images exceed the 1.2 MB packaging budget; keep them out of package.json "files".',
      );
    }
    console.log('[screenshots] all documentation screenshots captured');
  } catch (error) {
    if (page) await captureFailure(page, OUTPUT_DIR);
    throw error;
  } finally {
    await browser.close();
  }
}

main().then(
  () => {
    process.exitCode = 0;
  },
  (error) => {
    console.error(`[screenshots] failed: ${error instanceof Error ? error.stack || error.message : error}`);
    process.exitCode = 1;
  },
);
