/**
 * Drawer: address format, relay region, and the two-step address rotation.
 *
 * Region fields are stored as settings but only read when a saved key is
 * generated, so saving them never restarts the tunnel; the rotate action sends
 * an unsaved region patch along with the rotation.
 */

import { createDrawer, draftApi } from './drawer.js';
import {
  h,
  field,
  textInput,
  selectControl,
  button,
  setButtonLabel,
  setValue,
  setSelect,
  setDisabled,
  setHidden,
  setClass,
  setOverride,
} from './components.js';
import { settingsOf, failureText } from './format.js';

const KEYS = ['fullAddress', 'regionMode', 'regionValue'];

/**
 * @param {object} ctx - shell context.
 * @returns {{ el: HTMLElement, update: (state: object | null) => void }} drawer.
 */
export function createAddressDrawer(ctx) {
  const t = ctx.t;
  const drawer = createDrawer(ctx, { id: 'address', testid: 'drawer-address', title: t('drawerAddress') });
  const draft = draftApi(drawer.ui, KEYS);
  const local = drawer.ui.local;
  if (typeof local.armed !== 'boolean') local.armed = false;
  let disarmTimer = null;

  const formatControl = selectControl({
    value: 'short',
    options: [
      ['short', t('addressFormatShort')],
      ['full', t('addressFormatFull')],
    ],
    ariaLabel: t('addressFormat'),
    onChange: (value) => {
      draft.set('fullAddress', value === 'full');
      drawer.clearFeedback();
      update(ctx.state());
    },
  });
  const formatField = field({
    label: t('addressFormat'),
    hint: t('addressFormatHint'),
    override: t('overrideDot'),
    control: formatControl,
  });

  const regionModeControl = selectControl({
    value: 'auto',
    options: [
      ['auto', t('regionModeAuto')],
      ['explicit', t('regionModeExplicit')],
      ['hosts', t('regionModeHosts')],
    ],
    ariaLabel: t('regionMode'),
    onChange: (value) => {
      draft.set('regionMode', value);
      drawer.clearFeedback();
      update(ctx.state());
    },
  });
  const regionModeField = field({
    label: t('regionMode'),
    hint: t('regionValueHint'),
    override: t('overrideDot'),
    control: regionModeControl,
  });

  const regionValueInput = textInput({
    value: '',
    ariaLabel: t('regionValueLabel'),
    placeholder: t('regionPlaceholder'),
    onInput: (value) => {
      draft.set('regionValue', value);
      drawer.clearFeedback();
      update(ctx.state());
    },
    testid: 'region-value',
  });
  const regionValueField = field({
    label: t('regionValueLabel'),
    override: t('overrideDot'),
    control: regionValueInput,
  });

  const rotateButton = button({
    label: t('addressRotate'),
    iconName: 'rotate',
    variant: 'secondary',
    testid: 'address-rotate',
    onClick: () => {
      if (local.armed) {
        void rotate();
        return;
      }
      arm();
    },
  });
  const cancelButton = button({
    label: t('cancel'),
    variant: 'ghost',
    hidden: true,
    testid: 'address-rotate-cancel',
    onClick: () => disarm(),
  });
  const rotateNote = h('p', { class: 'field-hint', hidden: true }, t('rotateArmNote'));
  const rotateHint = h('p', { class: 'field-hint', hidden: true }, t('rotateEphemeral'));
  const rotateBlock = h('div', { class: 'field-block' },
    h('div', { class: 'rotate-actions' }, rotateButton, cancelButton),
    rotateNote,
    rotateHint);

  drawer.body.append(formatField, regionModeField, regionValueField, rotateBlock);

  function disarm() {
    local.armed = false;
    if (disarmTimer !== null) {
      clearTimeout(disarmTimer);
      disarmTimer = null;
    }
    drawer.clearFeedback();
    update(ctx.state());
  }

  function arm() {
    local.armed = true;
    if (disarmTimer !== null) clearTimeout(disarmTimer);
    disarmTimer = setTimeout(() => {
      disarmTimer = null;
      if (local.armed) disarm();
    }, 8_000);
    update(ctx.state());
  }

  /**
   * @returns {string | null} validation message for the region fields, or null.
   */
  function regionError() {
    const mode = draft.value('regionMode');
    if (mode && mode !== 'auto' && String(draft.value('regionValue') ?? '').trim() === '') return t('regionValueEmpty');
    return null;
  }

  async function save() {
    const message = regionError();
    if (message) {
      drawer.setFeedback('error', message);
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

  async function rotate() {
    const message = regionError();
    if (message) {
      drawer.setFeedback('error', message);
      return;
    }
    const regionKeys = ['regionMode', 'regionValue'].filter((key) => draft.isDirty(key));
    const payload = {};
    if (regionKeys.length > 0) {
      payload.region = { regionMode: draft.value('regionMode'), regionValue: draft.value('regionValue') };
    }
    disarmSilently();
    const result = await ctx.act('rotate', payload);
    if (!result.ok) {
      drawer.setFeedback('error', failureText(result.error, t, 'actionFailed'));
      update(ctx.state());
      return;
    }
    if (regionKeys.length > 0) draft.clear(regionKeys);
    drawer.setFeedback('ok', t('addressRotated'));
    update(ctx.state());
  }

  function disarmSilently() {
    local.armed = false;
    if (disarmTimer !== null) {
      clearTimeout(disarmTimer);
      disarmTimer = null;
    }
  }

  function reset() {
    const state = ctx.state();
    draft.reset(settingsOf(state));
    local.armed = false;
    if (disarmTimer !== null) {
      clearTimeout(disarmTimer);
      disarmTimer = null;
    }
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

    setSelect(formatControl.selectEl, draft.value('fullAddress') === true ? 'full' : 'short');
    const regionMode = ['auto', 'explicit', 'hosts'].includes(draft.value('regionMode')) ? draft.value('regionMode') : 'auto';
    setSelect(regionModeControl.selectEl, regionMode);
    setHidden(regionValueField, regionMode === 'auto');
    if (regionValueInput.placeholder !== (regionMode === 'hosts' ? t('regionHostsPlaceholder') : t('regionPlaceholder'))) {
      regionValueInput.placeholder = regionMode === 'hosts' ? t('regionHostsPlaceholder') : t('regionPlaceholder');
    }
    setValue(regionValueInput, draft.value('regionValue') ?? '');

    const ephemeral = (draft.value('addressMode') ?? settings.addressMode) === 'ephemeral';
    const busy = ctx.busy() !== null;
    setHidden(rotateHint, !ephemeral);
    setHidden(rotateNote, !local.armed);
    setHidden(cancelButton, !local.armed);
    setDisabled(rotateButton, ephemeral || busy);
    setButtonLabel(rotateButton, ctx.busy() === 'rotate' ? t('addressRotateBusy') : local.armed ? t('addressRotateConfirm') : t('addressRotate'));
    setClass(rotateButton, 'btn-danger', local.armed);
    setClass(rotateButton, 'is-armed', local.armed);

    const sources = settings.sources && typeof settings.sources === 'object' ? settings.sources : {};
    setOverride(formatField, sources.fullAddress === 'panel');
    setOverride(regionModeField, sources.regionMode === 'panel');
    setOverride(regionValueField, sources.regionValue === 'panel');

    const formatLabel = draft.value('fullAddress') === true ? t('addressFull') : t('addressShort');
    const regionLabel =
      regionMode === 'auto' ? t('regionAuto') : regionMode === 'hosts' ? t('regionHosts') : t('regionExplicit');
    const dirtyKeys = draft.dirtyKeys();
    const overridden = KEYS.some((key) => sources[key] === 'panel');
    drawer.renderChrome({
      summary: `${formatLabel}${t('summaryJoin')}${regionLabel}`,
      overridden,
      dirty: dirtyKeys.length > 0,
      restart: dirtyKeys.includes('fullAddress'),
      address: dirtyKeys.includes('fullAddress'),
      busy: ctx.busy() === 'settings',
      busyText: t('saving'),
    });
  }

  update(ctx.state());
  return { el: drawer.el, update, shell: drawer };
}
