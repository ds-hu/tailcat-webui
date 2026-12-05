/**
 * Drawer: the optional custom DERP map.
 *
 * The map is its own preference (`POST /api/action` action `derpMap`), not a
 * field of the settings patch: saving it restarts a running tunnel but never
 * regenerates the saved key.
 */

import { createDrawer } from './drawer.js';
import {
  h,
  field,
  textInput,
  alertBox,
  codeBlock,
  setValue,
  setHidden,
  syncSignature,
} from './components.js';
import { relayOf, failureText } from './format.js';

/**
 * @param {object} ctx - shell context.
 * @returns {{ el: HTMLElement, update: (state: object | null) => void }} drawer.
 */
export function createRelayDrawer(ctx) {
  const t = ctx.t;
  const drawer = createDrawer(ctx, { id: 'relay', testid: 'drawer-relay', title: t('drawerRelay') });
  const local = drawer.ui.local;
  if (typeof local.value !== 'string') local.value = '';
  if (typeof local.dirty !== 'boolean') local.dirty = false;

  const sourceNote = h('p', { class: 'field-hint', hidden: true }, t('relaySourceConfig'));
  const insecureBox = h('div', { class: 'field-note', hidden: true }, alertBox({ tone: 'warn', children: t('relayInsecure') }));
  const clientBlock = h('div', { class: 'field-block', hidden: true },
    h('h4', { class: 'subhead' }, t('relayClientLabel')),
    h('p', { class: 'field-hint' }, t('relayClientHint')),
    h('div', { class: 'client-env' }));
  const clientEnvEl = clientBlock.querySelector('.client-env');

  const urlInput = textInput({
    value: local.value,
    ariaLabel: t('relayLabel'),
    placeholder: t('relayPlaceholder'),
    mono: true,
    testid: 'relay-map-url',
    onInput: (value) => {
      local.value = value;
      local.dirty = true;
      drawer.clearFeedback();
      update(ctx.state());
    },
  });

  const urlField = field({
    label: t('relayLabel'),
    hint: t('relayHint'),
    override: t('overrideDot'),
    control: urlInput,
  });

  drawer.body.append(urlField, sourceNote, insecureBox, clientBlock);

  async function save() {
    if (!local.dirty) return;
    const result = await ctx.act('derpMap', { derpMapUrl: local.value.trim() });
    if (!result.ok) {
      drawer.setFeedback('error', failureText(result.error, t, 'saveFailed'));
      return;
    }
    local.dirty = false;
    drawer.setFeedback('ok', t('relaySaved'));
    update(ctx.state());
  }

  function reset() {
    const localState = ctx.state();
    local.value = String(relayOf(localState).mapUrl ?? '');
    local.dirty = false;
    drawer.clearFeedback();
    update(localState);
  }

  drawer.onSave(() => {
    void save();
  });
  drawer.onReset(reset);

  /**
   * @param {object | null} state - latest snapshot.
   */
  function update(state) {
    if (!state) return;
    const relay = relayOf(state);
    const mapUrl = typeof relay.mapUrl === 'string' ? relay.mapUrl : '';
    if (!local.dirty) local.value = mapUrl;
    setValue(urlInput, local.value);
    setHidden(sourceNote, relay.source !== 'config');
    setHidden(insecureBox, relay.insecure !== true);

    const needsClient = relay.custom === true && relay.needsClientMap === true;
    setHidden(clientBlock, !needsClient);
    const env = needsClient && typeof relay.clientEnv === 'string' ? relay.clientEnv : '';
    syncSignature(clientEnvEl, env, () => (env ? [codeBlock({ text: env, t, testid: 'relay-client-env' })] : []));

    const custom = relay.custom === true || mapUrl !== '';
    const summary = custom
      ? relay.source === 'config'
        ? t('summaryRelayConfig')
        : t('summaryRelayCustom')
      : t('summaryRelayDefault');
    const busy = ctx.busy() === 'derpMap';
    drawer.renderChrome({
      summary,
      overridden: relay.source === 'panel',
      dirty: local.dirty,
      restart: local.dirty,
      address: false,
      busy,
      busyText: t('relayBusy'),
    });
    const dot = urlField.overrideDot;
    if (dot) dot.hidden = relay.source !== 'panel';
  }

  update(ctx.state());
  return { el: drawer.el, update, shell: drawer };
}
