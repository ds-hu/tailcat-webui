/**
 * Drawer: the tunnel identity and the user-maintained port mappings.
 *
 * `settings.extraTargets` is the complete serve list for the standalone tool:
 * every row is one `virtual:target` mapping the tunnel exposes. At least one
 * row is required before the tunnel can start, so the empty state explains it.
 */

import { createDrawer, draftApi } from './drawer.js';
import {
  h,
  field,
  textInput,
  selectControl,
  button,
  iconButton,
  alertBox,
  setValue,
  setSelect,
  setDisabled,
  setOverride,
} from './components.js';
import { settingsOf, targetsOf, parseMapping, buildMapping, failureText } from './format.js';

const KEYS = ['addressMode', 'keyName', 'extraTargets'];

/**
 * @param {object} ctx - shell context.
 * @returns {{ el: HTMLElement, update: (state: object | null) => void }} drawer.
 */
export function createTunnelDrawer(ctx) {
  const t = ctx.t;
  const drawer = createDrawer(ctx, { id: 'tunnel', testid: 'drawer-tunnel', title: t('drawerTunnel') });
  const draft = draftApi(drawer.ui, KEYS);
  const local = drawer.ui.local;
  if (local.rows === undefined) local.rows = null;

  /** @type {{ node: HTMLElement, virtual: HTMLInputElement, target: HTMLInputElement }[]} */
  const rowControls = [];
  const rowsEl = h('div', { class: 'mappings', 'data-testid': 'tunnel-mappings' });

  const modeControl = selectControl({
    value: '',
    options: [
      ['stable', t('tunnelModeStable')],
      ['ephemeral', t('tunnelModeEphemeral')],
    ],
    ariaLabel: t('tunnelMode'),
    onChange: (value) => {
      draft.set('addressMode', value);
      drawer.clearFeedback();
      update(ctx.state());
    },
  });
  const modeField = field({
    label: t('tunnelMode'),
    hint: t('tunnelModeHint'),
    override: t('overrideDot'),
    control: modeControl,
  });

  const keyNameInput = textInput({
    value: '',
    ariaLabel: t('tunnelKeyName'),
    placeholder: 'tailcat-webui',
    onInput: (value) => {
      draft.set('keyName', value);
      drawer.clearFeedback();
      update(ctx.state());
    },
    testid: 'tunnel-key-name',
  });
  const keyNameField = field({
    label: t('tunnelKeyName'),
    hint: t('tunnelKeyNameHint'),
    override: t('overrideDot'),
    control: keyNameInput,
  });

  const emptyRows = h('p', { class: 'mapping-empty' }, t('tunnelMappingEmpty'));

  /**
   * @param {{ virtual: string, target: string }} row - editable row.
   * @param {number} index - row position.
   * @returns {HTMLElement} one mapping row.
   */
  function buildRow(row, index) {
    const virtual = textInput({
      value: row.virtual,
      ariaLabel: t('tunnelMappingVirtual'),
      placeholder: '13080',
      inputMode: 'numeric',
      onInput: (value) => {
        local.rows[index].virtual = value;
        draft.set('extraTargets', serializeRows());
        drawer.clearFeedback();
        update(ctx.state());
      },
      testid: `mapping-virtual-${index}`,
    });
    const target = textInput({
      value: row.target,
      ariaLabel: t('tunnelMappingTarget'),
      placeholder: t('tunnelMappingTargetPlaceholder'),
      onInput: (value) => {
        local.rows[index].target = value;
        draft.set('extraTargets', serializeRows());
        drawer.clearFeedback();
        update(ctx.state());
      },
      testid: `mapping-target-${index}`,
    });
    const remove = iconButton({
      label: t('tunnelMappingRemove'),
      onClick: () => {
        local.rows.splice(index, 1);
        draft.set('extraTargets', serializeRows());
        drawer.clearFeedback();
        rebuildRows();
        update(ctx.state());
      },
      testid: `mapping-remove-${index}`,
    });
    const node = h('div', { class: 'mapping-row' },
      virtual,
      h('span', { class: 'mapping-colon', 'aria-hidden': 'true' }, ':'),
      target,
      remove);
    rowControls[index] = { node, virtual, target };
    return node;
  }

  function rebuildRows() {
    rowControls.length = 0;
    if (local.rows.length === 0) {
      rowsEl.replaceChildren(emptyRows);
      return;
    }
    rowsEl.replaceChildren(...local.rows.map((row, index) => buildRow(row, index)));
  }

  /**
   * Refresh row inputs in place without taking focus from a field being edited.
   */
  function paintRowValues() {
    local.rows.forEach((row, index) => {
      const controls = rowControls[index];
      if (!controls) return;
      setValue(controls.virtual, row.virtual);
      setValue(controls.target, row.target);
    });
  }

  /**
   * @returns {string[]} canonical mappings, incomplete rows included as text.
   */
  function serializeRows() {
    return local.rows.map((row) => buildMapping(row.virtual, row.target));
  }

  const addButton = button({
    label: t('tunnelMappingAdd'),
    iconName: 'plus',
    variant: 'secondary',
    testid: 'tunnel-mapping-add',
    onClick: () => {
      local.rows.push({ virtual: '', target: '' });
      draft.set('extraTargets', serializeRows());
      drawer.clearFeedback();
      rebuildRows();
      const controls = rowControls[local.rows.length - 1];
      if (controls) controls.virtual.focus();
      update(ctx.state());
    },
  });

  const mappingsDot = h('span', {
    class: 'override-dot',
    role: 'img',
    'aria-label': t('overrideDot'),
    title: t('overrideDot'),
    hidden: true,
  });
  const mappingsBlock = h('div', { class: 'field-block' },
    h('h4', { class: 'subhead' }, h('span', { class: 'field-label-line' }, mappingsDot, t('tunnelMappings'))),
    h('p', { class: 'field-hint' }, t('tunnelMappingsHint')),
    alertBox({ tone: 'warn', children: t('tunnelMappingsWarning') }),
    rowsEl,
    addButton);

  drawer.body.append(modeField, keyNameField, mappingsBlock);

  /**
   * @param {{ virtual: string, target: string }[]} rows - editable rows.
   * @returns {string | null} validation message, or null.
   */
  function validate(rows) {
    const seen = new Set();
    for (const row of rows) {
      const virtual = String(row.virtual).trim();
      const target = String(row.target).trim();
      if (virtual === '' && target === '') continue;
      if (virtual === '' || target === '') return t('mappingIncomplete');
      if (!/^\d+$/.test(virtual) || Number(virtual) < 1 || Number(virtual) > 65535) return t('mappingInvalidPort');
      if (seen.has(virtual)) return t('mappingDuplicate');
      seen.add(virtual);
    }
    return null;
  }

  async function save() {
    const patch = {};
    if (draft.isDirty('addressMode')) patch.addressMode = draft.value('addressMode');
    if (draft.isDirty('keyName')) {
      const keyName = String(draft.value('keyName') ?? '').trim();
      if (keyName === '') {
        drawer.setFeedback('error', t('keyNameRequired'));
        return;
      }
      patch.keyName = keyName;
    }
    if (draft.isDirty('extraTargets')) {
      const message = validate(local.rows);
      if (message) {
        drawer.setFeedback('error', message);
        return;
      }
      patch.extraTargets = local.rows
        .map((row) => ({ virtual: String(row.virtual).trim(), target: String(row.target).trim() }))
        .filter((row) => row.virtual !== '' && row.target !== '')
        .map((row) => buildMapping(row.virtual, row.target));
    }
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
    local.rows = targetsOf(state).map(parseMapping);
    rebuildRows();
    draft.reset(settingsOf(state));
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
    if (local.rows === null) local.rows = targetsOf(state).map(parseMapping);
    if (!draft.isDirty('extraTargets')) {
      const next = targetsOf(state).map(parseMapping);
      const same = JSON.stringify(next) === JSON.stringify(local.rows);
      if (!same) {
        local.rows = next;
        const editing = rowsEl.contains(document.activeElement);
        if (editing && rowControls.length === local.rows.length) paintRowValues();
        else rebuildRows();
      } else if (rowControls.length === 0) {
        rebuildRows();
      } else if (!rowsEl.contains(document.activeElement)) {
        paintRowValues();
      }
    }

    const mode = draft.value('addressMode') ?? settings.addressMode ?? 'stable';
    setSelect(modeControl.selectEl, mode);
    setValue(keyNameInput, draft.value('keyName') ?? settings.keyName ?? '');
    setDisabled(keyNameInput, mode === 'ephemeral');

    const keyName = draft.value('keyName') ?? settings.keyName ?? '';
    const count = local.rows.length;
    const modeLabel = mode === 'ephemeral' ? t('summaryTunnelEphemeral') : t('summaryTunnelKey', { key: keyName });
    const countLabel = count > 0 ? t('mappingCount', { n: count }) : t('mappingCountZero');
    const sources = settings.sources && typeof settings.sources === 'object' ? settings.sources : {};
    const overridden = KEYS.some((key) => sources[key] === 'panel');
    setOverride(modeField, sources.addressMode === 'panel');
    setOverride(keyNameField, sources.keyName === 'panel');
    if (mappingsDot.hidden === (sources.extraTargets === 'panel')) mappingsDot.hidden = sources.extraTargets !== 'panel';
    const dirtyKeys = draft.dirtyKeys();
    const busy = ctx.busy() === 'settings';
    drawer.renderChrome({
      summary: `${modeLabel}${t('summaryJoin')}${countLabel}`,
      overridden,
      dirty: dirtyKeys.length > 0,
      restart: dirtyKeys.length > 0,
      address: dirtyKeys.includes('addressMode') || dirtyKeys.includes('keyName'),
      busy,
      busyText: t('saving'),
    });
  }

  update(ctx.state());
  return { el: drawer.el, update, shell: drawer };
}
