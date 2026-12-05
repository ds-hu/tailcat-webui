/**
 * Room: settings.
 *
 * Five independent drawers. Each one keeps its own draft and its own save bar,
 * so a failed save in one drawer never throws away edits in another.
 */

import { h } from './components.js';
import { createTunnelDrawer } from './drawer-tunnel.js';
import { createRelayDrawer } from './drawer-relay.js';
import { createAddressDrawer } from './drawer-address.js';
import { createAccessDrawer } from './drawer-access.js';
import { createAutomationDrawer } from './drawer-automation.js';

const FACTORIES = [
  ['tunnel', createTunnelDrawer],
  ['relay', createRelayDrawer],
  ['address', createAddressDrawer],
  ['access', createAccessDrawer],
  ['automation', createAutomationDrawer],
];

/**
 * @param {object} ctx - shell context.
 * @returns {{ el: HTMLElement, update: (state: object | null) => void, openDrawer: (id: string, options?: { focus?: boolean }) => boolean }} room.
 */
export function createSettingsRoom(ctx) {
  const t = ctx.t;
  const drawers = FACTORIES.map(([id, factory]) => ({ id, ...factory(ctx) }));
  const byId = new Map(drawers.map((drawer) => [drawer.id, drawer]));

  const el = h('section', {
    class: 'room',
    'data-testid': 'room-panel-settings',
    id: 'room-settings',
    role: 'tabpanel',
    'aria-labelledby': 'tab-settings',
  },
    h('header', { class: 'room-head' },
      h('h2', { class: 'room-title' }, t('settingsTitle')),
      h('p', { class: 'room-subtitle' }, t('settingsSubtitle'))),
    h('div', { class: 'drawers' }, drawers.map((drawer) => drawer.el)));

  /**
   * @param {string} id - drawer id (tunnel/relay/address/access/automation).
   * @param {{ focus?: boolean }} [options] - whether to move focus inside.
   * @returns {boolean} whether the drawer exists.
   */
  function openDrawer(id, options = {}) {
    const drawer = byId.get(id);
    if (!drawer) return false;
    drawer.shell.setOpen(true, false);
    if (options.focus !== false) {
      // The room may have just become visible; focus after layout so the
      // control scrolls into view instead of being scrolled past.
      requestAnimationFrame(() => drawer.shell.focus(options.select));
    }
    return true;
  }

  return {
    el,
    /**
     * @param {object | null} state - latest snapshot.
     */
    update(state) {
      for (const drawer of drawers) drawer.update(state);
    },
    openDrawer,
  };
}
