/**
 * Drawer: the device allow-list, the pre-shared key, the post-quantum
 * handshake, and the two logging switches.
 *
 * The allow-list is its own resource (`devices` action) with its own save
 * buttons, because it restarts the tunnel on its own; the four switches share
 * the drawer's save bar and the `settings` patch.
 */

import { createDrawer, draftApi } from './drawer.js';
import {
  h,
  field,
  textareaControl,
  switchControl,
  button,
  setButtonLabel,
  codeBlock,
  icon,
  setValue,
  setText,
  setHidden,
  setDisabled,
  setSwitchState,
  setOverride,
  syncSignature,
} from './components.js';
import { settingsOf, failureText } from './format.js';

const KEYS = ['psk', 'hybrid', 'logAccess', 'verbose'];
const CLIENT_KEY_COMMAND = 'tailcat genkey --client --key=client-default';

/**
 * @param {object} ctx - shell context.
 * @returns {{ el: HTMLElement, update: (state: object | null) => void }} drawer.
 */
export function createAccessDrawer(ctx) {
  const t = ctx.t;
  const drawer = createDrawer(ctx, { id: 'access', testid: 'drawer-access', title: t('drawerAccess') });
  const draft = draftApi(drawer.ui, KEYS);
  const local = drawer.ui.local;
  if (typeof local.devicesText !== 'string') local.devicesText = '';
  if (typeof local.devicesDirty !== 'boolean') local.devicesDirty = false;
  if (!local.devicesFeedback) local.devicesFeedback = null;

  /* Allow-list ------------------------------------------------------------ */
  const devicesStatus = h('p', { class: 'field-hint' });
  const devicesFeedback = h('div', { class: 'drawer-feedback', role: 'status', 'aria-live': 'polite', hidden: true });
  const devicesArea = textareaControl({
    value: local.devicesText,
    ariaLabel: t('accessDevices'),
    placeholder: t('accessDevicesPlaceholder'),
    rows: 6,
    testid: 'devices-textarea',
    onInput: (value) => {
      local.devicesText = value;
      local.devicesDirty = true;
      local.devicesFeedback = null;
      paintDevicesFeedback();
      update(ctx.state());
    },
  });
  const devicesResetButton = button({
    label: t('accessDevicesReset'),
    variant: 'ghost',
    testid: 'devices-reset',
    onClick: () => resetDevices(false),
  });
  const devicesSaveButton = button({
    label: t('accessDevicesSave'),
    variant: 'primary',
    testid: 'devices-save',
    onClick: () => {
      void saveDevices();
    },
  });
  const devicesBlock = h('div', { class: 'field-block' },
    h('h4', { class: 'subhead' }, t('accessDevices')),
    h('p', { class: 'field-hint' }, t('accessDevicesHint')),
    devicesArea,
    h('div', { class: 'actions-row' }, devicesResetButton, devicesSaveButton),
    devicesFeedback,
    devicesStatus,
    h('p', { class: 'field-hint' }, t('accessDevicesKeyHint')),
    codeBlock({ text: CLIENT_KEY_COMMAND, t, testid: 'client-key-command' }));

  /* Credentials ----------------------------------------------------------- */
  const pskSwitch = switchControl({
    checked: false,
    label: t('accessPsk'),
    testid: 'switch-psk',
    onChange: (next) => {
      draft.set('psk', next);
      if (!next && draft.value('hybrid') === true) draft.set('hybrid', false);
      drawer.clearFeedback();
      update(ctx.state());
    },
  });
  const pskField = field({
    label: t('accessPsk'),
    hint: t('accessPskHint'),
    override: t('overrideDot'),
    inline: true,
    control: pskSwitch,
  });

  const hybridSwitch = switchControl({
    checked: false,
    label: t('accessHybrid'),
    testid: 'switch-hybrid',
    onChange: (next) => {
      draft.set('hybrid', next);
      drawer.clearFeedback();
      update(ctx.state());
    },
  });
  const hybridField = field({
    label: t('accessHybrid'),
    hint: t('accessHybridHint'),
    override: t('overrideDot'),
    inline: true,
    control: hybridSwitch,
  });

  const pqNoteInner = h('div', { class: 'pq-note-inner' });
  const pqNote = h('div', { class: 'pq-note', 'data-testid': 'access-pq-note' }, pqNoteInner);

  const logSwitch = switchControl({
    checked: true,
    label: t('accessLog'),
    testid: 'switch-log',
    onChange: (next) => {
      draft.set('logAccess', next);
      drawer.clearFeedback();
      update(ctx.state());
    },
  });
  const logField = field({
    label: t('accessLog'),
    hint: t('accessLogHint'),
    override: t('overrideDot'),
    inline: true,
    control: logSwitch,
  });

  const verboseSwitch = switchControl({
    checked: false,
    label: t('accessVerbose'),
    testid: 'switch-verbose',
    onChange: (next) => {
      draft.set('verbose', next);
      drawer.clearFeedback();
      update(ctx.state());
    },
  });
  const verboseField = field({
    label: t('accessVerbose'),
    hint: t('accessVerboseHint'),
    override: t('overrideDot'),
    inline: true,
    control: verboseSwitch,
  });

  drawer.body.append(
    devicesBlock,
    h('h4', { class: 'subhead' }, t('accessCredentials')),
    pskField,
    hybridField,
    pqNote,
    logField,
    verboseField,
  );

  function paintDevicesFeedback() {
    const feedback = local.devicesFeedback;
    if (!feedback) {
      setHidden(devicesFeedback, true);
      setText(devicesFeedback, '');
      devicesFeedback.className = 'drawer-feedback';
      return;
    }
    setText(devicesFeedback, feedback.text);
    devicesFeedback.className = `drawer-feedback drawer-feedback-${feedback.tone}`;
    setHidden(devicesFeedback, false);
  }

  /**
   * @param {boolean} keepDirty - whether undo keeps the edited text.
   */
  function resetDevices(keepDirty) {
    const state = ctx.state();
    const devices = state && typeof state.devices === 'object' && state.devices !== null ? state.devices : {};
    local.devicesText = Array.isArray(devices.allow) ? devices.allow.join('\n') : '';
    if (!keepDirty) local.devicesDirty = false;
    local.devicesFeedback = null;
    paintDevicesFeedback();
    setValue(devicesArea, local.devicesText);
    update(state);
  }

  async function saveDevices() {
    const allow = local.devicesText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));
    const result = await ctx.act('devices', { allow });
    if (!result.ok) {
      local.devicesFeedback = { tone: 'error', text: failureText(result.error, t, 'accessDevicesSaveFailed') };
      paintDevicesFeedback();
      update(ctx.state());
      return;
    }
    local.devicesDirty = false;
    local.devicesFeedback = { tone: 'ok', text: t('accessDevicesSaved') };
    paintDevicesFeedback();
    update(ctx.state());
  }

  async function save() {
    if (draft.value('hybrid') === true && draft.value('psk') !== true) {
      drawer.setFeedback('error', t('accessPskOffHybrid'));
      return;
    }
    const patch = draft.patch();
    if (Object.keys(patch).length === 0) return;
    const result = await ctx.act('settings', { settings: patch });
    if (!result.ok) {
      drawer.setFeedback('error', failureText(result.error, t, 'saveFailed'));
      return;
    }
    draft.clear();
    drawer.setFeedback('ok', t('saved'));
    update(ctx.state());
  }

  function reset() {
    const state = ctx.state();
    draft.reset(settingsOf(state));
    resetDevices(false);
    drawer.clearFeedback();
    update(state);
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
    const settings = settingsOf(state);
    draft.sync(state);

    const devices = state.devices && typeof state.devices === 'object' ? state.devices : {};
    if (!local.devicesDirty) {
      const allow = Array.isArray(devices.allow) ? devices.allow : [];
      const text = allow.join('\n');
      if (text !== local.devicesText) {
        local.devicesText = text;
        setValue(devicesArea, text);
      }
    }
    const devicesBusy = ctx.busy() === 'devices';
    setButtonLabel(devicesSaveButton, devicesBusy ? t('saving') : t('accessDevicesSave'));
    setDisabled(devicesSaveButton, !local.devicesDirty || devicesBusy);
    setDisabled(devicesResetButton, !local.devicesDirty || devicesBusy);
    const enforced = devices.enforced === true;
    const count = Number(devices.count) || 0;
    setText(devicesStatus, enforced ? t('accessDevicesEnforced', { count }) : t('accessDevicesOpenBody'));
    devicesStatus.classList.toggle('is-warning', !enforced);
    paintDevicesFeedback();

    const psk = draft.value('psk') !== false;
    const hybrid = draft.value('hybrid') === true;
    const logAccess = draft.value('logAccess') !== false;
    const verbose = draft.value('verbose') === true;
    setSwitchState(pskSwitch, psk, false);
    setSwitchState(hybridSwitch, hybrid, !psk);
    setSwitchState(logSwitch, logAccess, false);
    setSwitchState(verboseSwitch, verbose, false);

    syncSignature(pqNoteInner, hybrid ? 'on' : 'off', () => (hybrid
      ? [h('span', { class: 'pq-icon', 'aria-hidden': 'true' }, icon('check')), h('p', { class: 'pq-enabled' }, t('pqEnabled'))]
      : [
          h('span', { class: 'pq-icon', 'aria-hidden': 'true' }, icon('postquantum')),
          h('div', null,
            h('p', { class: 'pq-note-title' }, t('accessHybrid')),
            h('p', { class: 'pq-note-body' }, t('accessHybridNote'))),
        ]));
    pqNote.classList.toggle('is-on', hybrid);

    const sources = settings.sources && typeof settings.sources === 'object' ? settings.sources : {};
    setOverride(pskField, sources.psk === 'panel');
    setOverride(hybridField, sources.hybrid === 'panel');
    setOverride(logField, sources.logAccess === 'panel');
    setOverride(verboseField, sources.verbose === 'panel');

    const dirtyKeys = draft.dirtyKeys();
    const overridden = KEYS.some((key) => sources[key] === 'panel');
    const devicesLabel = count > 0 ? t('summaryAccessDevices', { n: count }) : t('summaryAccessDevicesNone');
    const pskLabel = psk ? t('summaryPskOn') : t('summaryPskOff');
    const modeLabel = hybrid ? t('summaryHybridOn') : t('summaryHybridOff');
    drawer.renderChrome({
      summary: `${devicesLabel}${t('summaryJoin')}${pskLabel}${t('summaryJoin')}${modeLabel}`,
      overridden,
      dirty: dirtyKeys.length > 0,
      restart: dirtyKeys.length > 0,
      address: dirtyKeys.some((key) => key === 'psk' || key === 'hybrid'),
      busy: ctx.busy() === 'settings',
      busyText: t('saving'),
    });
  }

  update(ctx.state());
  return { el: drawer.el, update, shell: drawer };
}
