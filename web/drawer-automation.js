/**
 * Drawer: auto-start, crash restarts, and the retry backoff bounds.
 *
 * These four runtime numbers are read when the supervisor schedules a restart;
 * saving them never restarts a running tunnel.
 */

import { createDrawer, draftApi } from './drawer.js';
import {
  h,
  field,
  textInput,
  switchControl,
  setValue,
  setSwitchState,
  setOverride,
} from './components.js';
import { settingsOf, failureText } from './format.js';

const KEYS = ['autoStart', 'restartEnabled', 'maxRestartAttempts', 'restartBaseDelayMs', 'restartMaxDelayMs'];

/**
 * @param {object} ctx - shell context.
 * @returns {{ el: HTMLElement, update: (state: object | null) => void }} drawer.
 */
export function createAutomationDrawer(ctx) {
  const t = ctx.t;
  const drawer = createDrawer(ctx, { id: 'automation', testid: 'drawer-automation', title: t('drawerAutomation') });
  const draft = draftApi(drawer.ui, KEYS);

  const autoStartSwitch = switchControl({
    checked: true,
    label: t('automationAutoStart'),
    testid: 'switch-autostart',
    onChange: (next) => {
      draft.set('autoStart', next);
      drawer.clearFeedback();
      update(ctx.state());
    },
  });
  const autoStartField = field({
    label: t('automationAutoStart'),
    hint: t('automationAutoStartHint'),
    override: t('overrideDot'),
    inline: true,
    control: autoStartSwitch,
  });

  const restartSwitch = switchControl({
    checked: true,
    label: t('automationRestart'),
    testid: 'switch-restart',
    onChange: (next) => {
      draft.set('restartEnabled', next);
      drawer.clearFeedback();
      update(ctx.state());
    },
  });
  const restartField = field({
    label: t('automationRestart'),
    override: t('overrideDot'),
    inline: true,
    control: restartSwitch,
  });

  /**
   * @param {string} key - settings key.
   * @param {string} labelKey - label copy.
   * @returns {{ row: HTMLElement, input: HTMLInputElement }} number field.
   */
  function numberField(key, labelKey, min, max, step) {
    const input = textInput({
      value: '',
      ariaLabel: t(labelKey),
      type: 'number',
      min,
      max,
      step,
      inputMode: 'numeric',
      testid: `number-${key}`,
      onInput: (value) => {
        draft.set(key, value);
        drawer.clearFeedback();
        update(ctx.state());
      },
    });
    const row = field({ label: t(labelKey), override: t('overrideDot'), control: input });
    return { row, input };
  }

  const attempts = numberField('maxRestartAttempts', 'automationAttempts', 0, 100, 1);
  const baseDelay = numberField('restartBaseDelayMs', 'automationBaseDelay', 100, 60_000, 100);
  const maxDelay = numberField('restartMaxDelayMs', 'automationMaxDelay', 1_000, 600_000, 1_000);

  drawer.body.append(
    autoStartField,
    restartField,
    attempts.row,
    baseDelay.row,
    maxDelay.row,
    h('p', { class: 'field-hint' }, t('automationNote')));

  /**
   * @param {unknown} value - draft value.
   * @returns {number} integer, or NaN.
   */
  function toInteger(value) {
    if (typeof value === 'number') return value;
    if (typeof value === 'string' && value.trim() !== '') return Number(value.trim());
    return Number.NaN;
  }

  /**
   * @param {string} key - settings key.
   * @param {number} min - lower bound.
   * @param {number} max - upper bound.
   * @param {string} message - validation message.
   * @returns {{ value?: number, error?: string }} parsed value or message.
   */
  function integerIn(key, min, max, message) {
    const value = toInteger(draft.value(key));
    if (!Number.isInteger(value) || value < min || value > max) return { error: message };
    return { value };
  }

  async function save() {
    const patch = {};
    if (draft.isDirty('autoStart')) patch.autoStart = draft.value('autoStart');
    if (draft.isDirty('restartEnabled')) patch.restartEnabled = draft.value('restartEnabled');
    if (draft.isDirty('maxRestartAttempts')) {
      const parsed = integerIn('maxRestartAttempts', 0, 100, t('automationAttemptsRange'));
      if (parsed.error) {
        drawer.setFeedback('error', parsed.error);
        return;
      }
      patch.maxRestartAttempts = parsed.value;
    }
    if (draft.isDirty('restartBaseDelayMs')) {
      const parsed = integerIn('restartBaseDelayMs', 100, 60_000, t('automationBaseRange'));
      if (parsed.error) {
        drawer.setFeedback('error', parsed.error);
        return;
      }
      patch.restartBaseDelayMs = parsed.value;
    }
    if (draft.isDirty('restartMaxDelayMs')) {
      const parsed = integerIn('restartMaxDelayMs', 1_000, 600_000, t('automationMaxRange'));
      if (parsed.error) {
        drawer.setFeedback('error', parsed.error);
        return;
      }
      patch.restartMaxDelayMs = parsed.value;
    }
    const nextBase = patch.restartBaseDelayMs ?? toInteger(draft.value('restartBaseDelayMs'));
    const nextMax = patch.restartMaxDelayMs ?? toInteger(draft.value('restartMaxDelayMs'));
    if (Number.isFinite(nextBase) && Number.isFinite(nextMax) && nextBase > nextMax) {
      drawer.setFeedback('error', t('automationDelayOrder'));
      return;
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

    const autoStart = draft.value('autoStart') !== false;
    const restartEnabled = draft.value('restartEnabled') !== false;
    setSwitchState(autoStartSwitch, autoStart, false);
    setSwitchState(restartSwitch, restartEnabled, false);
    setValue(attempts.input, draft.value('maxRestartAttempts') ?? settings.maxRestartAttempts ?? '');
    setValue(baseDelay.input, draft.value('restartBaseDelayMs') ?? settings.restartBaseDelayMs ?? '');
    setValue(maxDelay.input, draft.value('restartMaxDelayMs') ?? settings.restartMaxDelayMs ?? '');

    const sources = settings.sources && typeof settings.sources === 'object' ? settings.sources : {};
    setOverride(autoStartField, sources.autoStart === 'panel');
    setOverride(restartField, sources.restartEnabled === 'panel');
    setOverride(attempts.row, sources.maxRestartAttempts === 'panel');
    setOverride(baseDelay.row, sources.restartBaseDelayMs === 'panel');
    setOverride(maxDelay.row, sources.restartMaxDelayMs === 'panel');

    const autoLabel = autoStart ? t('summaryAutoOn') : t('summaryAutoOff');
    const restartLabel = restartEnabled ? t('summaryRestartOn') : t('summaryRestartOff');
    const dirtyKeys = draft.dirtyKeys();
    const overridden = KEYS.some((key) => sources[key] === 'panel');
    drawer.renderChrome({
      summary: `${autoLabel}${t('summaryJoin')}${restartLabel}`,
      overridden,
      dirty: dirtyKeys.length > 0,
      restart: false,
      address: false,
      busy: ctx.busy() === 'settings',
      busyText: t('saving'),
    });
  }

  update(ctx.state());
  return { el: drawer.el, update, shell: drawer };
}
