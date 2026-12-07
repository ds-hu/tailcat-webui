/**
 * Room: diagnostics.
 *
 * Read-only runtime facts, the tailcat program state, recent connections and
 * refusals, warnings, and the collapsed log. Every section re-reads the
 * snapshot and only rebuilds a list when its content actually changed.
 */

import {
  h,
  button,
  setButtonLabel,
  icon,
  alertBox,
  setText,
  setHidden,
  setDisabled,
  syncSignature,
} from './components.js';
import {
  ADDRESS_MASK,
  phaseOf,
  phaseKey,
  tailcatOf,
  installerOf,
  settingsOf,
  pairingOf,
  targetsOf,
  formatRegion,
  formatDuration,
  formatClock,
  formatBytes,
  parseMapping,
  failureText,
} from './format.js';

const INSTALL_PHASE_KEYS = {
  downloading: 'programPhaseDownload',
  checksums: 'programPhaseChecksums',
  verifying: 'programPhaseVerify',
  verify: 'programPhaseVerify',
  extracting: 'programPhaseExtract',
  extract: 'programPhaseExtract',
  installing: 'programPhaseInstall',
  install: 'programPhaseInstall',
  homebrew: 'programPhaseHomebrew',
};

const MANUAL_URL = 'https://github.com/tailscale/tailcat/releases';

/**
 * @param {string} iconName - ICONS key.
 * @param {string} title - heading text.
 * @returns {HTMLElement} framed panel header.
 */
function panelHead(iconName, title) {
  return h('div', { class: 'panel-head' },
    h('span', { class: 'panel-icon', 'aria-hidden': 'true' }, icon(iconName)),
    h('h3', { class: 'panel-title' }, title));
}

/**
 * @param {Function} t - translator.
 * @param {string} labelKey - label copy key.
 * @param {{ mono?: boolean, testid?: string }} [options] - value style.
 * @returns {{ row: HTMLElement, value: HTMLElement }} one fact row.
 */
function factRow(t, labelKey, options = {}) {
  const value = h('span', {
    class: `fact-value${options.mono ? ' is-mono' : ''}`,
    ...(options.testid ? { 'data-testid': options.testid } : {}),
  });
  const row = h('div', { class: 'fact' },
    h('span', { class: 'fact-label' }, t(labelKey)),
    value);
  return { row, value };
}

/**
 * @param {string} iconName - ICONS key.
 * @param {string} title - heading text.
 * @returns {HTMLElement} framed panel header.
 */
function panelHead(iconName, title) {
  return h('div', { class: 'panel-head' },
    h('span', { class: 'panel-icon', 'aria-hidden': 'true' }, icon(iconName)),
    h('h3', { class: 'panel-title' }, title));
}

/**
 * @param {Function} t - translator.
 * @param {'zh' | 'en'} lang - language code.
 * @param {object} entry - connection record.
 * @returns {HTMLTableRowElement} table row.
 */
function connectionRow(t, lang, entry) {
  const peer = typeof entry.peer === 'string' && entry.peer !== '' ? entry.peer : '—';
  const port = entry.port === null || entry.port === undefined ? '—' : String(entry.port);
  const via = typeof entry.via === 'string' && entry.via !== '' ? entry.via : '—';
  return h('tr', null,
    h('td', { 'data-label': t('connTime') }, formatClock(entry.at, lang)),
    h('td', { 'data-label': t('connPeer'), class: 'is-mono' }, peer),
    h('td', { 'data-label': t('connPort'), class: 'is-mono' }, port),
    h('td', { 'data-label': t('connVia'), class: 'is-mono' }, via),
    h('td', { 'data-label': t('connDuration') }, formatDuration(entry.durationMs, t)));
}

/**
 * @param {string} iconName - ICONS key.
 * @param {string} title - heading text.
 * @returns {HTMLElement} framed panel header.
 */
function panelHead(iconName, title) {
  return h('div', { class: 'panel-head' },
    h('span', { class: 'panel-icon', 'aria-hidden': 'true' }, icon(iconName)),
    h('h3', { class: 'panel-title' }, title));
}

/**
 * @param {Function} t - translator.
 * @param {string | null} reason - machine reason from tailcat.
 * @returns {string} localized reason.
 */
function refusalReason(t, reason) {
  if (reason === 'not-in-allow') return t('refusalNotInAllow');
  if (reason === 'port-not-served') return t('refusalPortNotServed');
  if (typeof reason === 'string' && reason !== '') return reason;
  return t('refusalUnknown');
}

/**
 * @param {string} iconName - ICONS key.
 * @param {string} title - heading text.
 * @returns {HTMLElement} framed panel header.
 */
function panelHead(iconName, title) {
  return h('div', { class: 'panel-head' },
    h('span', { class: 'panel-icon', 'aria-hidden': 'true' }, icon(iconName)),
    h('h3', { class: 'panel-title' }, title));
}

/**
 * @param {Function} t - translator.
 * @param {'zh' | 'en'} lang - language code.
 * @param {object} entry - refusal record.
 * @returns {HTMLTableRowElement} table row.
 */
function refusalRow(t, lang, entry) {
  const peer = typeof entry.peer === 'string' && entry.peer !== '' ? entry.peer : t('refusalUnknownPeer');
  const port = entry.port === null || entry.port === undefined ? '—' : String(entry.port);
  return h('tr', null,
    h('td', { 'data-label': t('refusalTime') }, formatClock(entry.at, lang)),
    h('td', { 'data-label': t('refusalPeer'), class: 'is-mono' }, peer),
    h('td', { 'data-label': t('refusalReason') }, refusalReason(t, entry.reason)),
    h('td', { 'data-label': t('refusalPort'), class: 'is-mono' }, port));
}

/**
 * @param {object | null} state - snapshot.
 * @returns {boolean} whether the interface should point at the installer.
 */
function programMissing(state) {
  const installer = installerOf(state);
  if (installer.installed === true) return false;
  const system = installer.system && typeof installer.system === 'object' ? installer.system : {};
  if (system.status === 'found') return false;
  const binary = tailcatOf(state).binary && typeof tailcatOf(state).binary === 'object' ? tailcatOf(state).binary : {};
  if (binary.resolved) return false;
  return system.status === 'missing';
}

/**
 * @param {object} ctx - shell context.
 * @returns {{ el: HTMLElement, update: (state: object | null) => void }} room.
 */
export function createDiagnosticsRoom(ctx) {
  const t = ctx.t;
  const lang = ctx.lang;

  /* Errors and warnings --------------------------------------------------- */
  const lastErrorText = h('p', { class: 'error-text' });
  const lastErrorAlert = alertBox({ tone: 'danger', title: t('lastErrorTitle'), children: lastErrorText });
  setHidden(lastErrorAlert, true);
  const warningSlot = h('div', { class: 'warning-slot' });

  /* Runtime facts --------------------------------------------------------- */
  const phaseFact = factRow(t, 'factPhase', { testid: 'diag-phase' });
  const addressFact = factRow(t, 'factAddress', { mono: true });
  const targetsFact = factRow(t, 'factTargets', { mono: true });
  const keyModeFact = factRow(t, 'factKeyMode');
  const formatFact = factRow(t, 'factAddressFormat');
  const versionFact = factRow(t, 'factVersion', { mono: true });
  const binaryFact = factRow(t, 'factBinary', { mono: true });
  const regionFact = factRow(t, 'factRegion');
  const restartsFact = factRow(t, 'factRestarts');
  const refusalsFact = factRow(t, 'factRefusals');
  const stateFileFact = factRow(t, 'factStateFile', { mono: true });

  const factsPanel = h('section', { class: 'panel' },
    panelHead('diagFacts', t('factsTitle')),
    h('div', { class: 'facts' },
      phaseFact.row,
      addressFact.row,
      targetsFact.row,
      keyModeFact.row,
      formatFact.row,
      regionFact.row,
      versionFact.row,
      binaryFact.row,
      restartsFact.row,
      refusalsFact.row,
      stateFileFact.row));

  /* Program --------------------------------------------------------------- */
  const programStatus = h('p', { class: 'program-status' });
  const programDetail = h('p', { class: 'program-detail' });
  const programExtra = h('div', { class: 'program-extra' });
  const progressBar = h('div', { class: 'progress-bar' });
  const progressText = h('p', { class: 'progress-text' });
  const progressBox = h('div', { class: 'progress', hidden: true },
    h('div', { class: 'progress-track' }, progressBar),
    progressText);
  const installErrorSlot = h('div', { class: 'install-error-slot' });

  const installButton = button({ label: t('programInstall'), variant: 'primary', testid: 'install-button' });
  const redetectButton = button({ label: t('programRedetect'), iconName: 'restart', variant: 'secondary', testid: 'redetect-button' });
  const manualLink = h('a', {
    class: 'manual-link',
    href: MANUAL_URL,
    target: '_blank',
    rel: 'noopener noreferrer',
  }, t('programManual'));
  const programActions = h('div', { class: 'program-actions' }, installButton, redetectButton, manualLink);

  const programPanel = h('section', { class: 'panel' },
    panelHead('diagProgram', t('programTitle')),
    h('div', { class: 'program-head' }, h('span', { class: 'program-dot', 'aria-hidden': 'true' }), programStatus),
    programDetail,
    programExtra,
    installErrorSlot,
    progressBox,
    programActions);

  installButton.addEventListener('click', () => {
    void (async () => {
      const state = ctx.state();
      const installer = installerOf(state);
      const system = installer.system && typeof installer.system === 'object' ? installer.system : {};
      const force = installer.installed === true || system.status === 'found';
      const result = await ctx.act('install', force ? { force: true } : {});
      if (result.ok) ctx.notify('ok', t('programInstalledNotice'));
      else ctx.notify('error', failureText(result.error, t, 'actionFailed'));
      update(ctx.state());
    })();
  });
  redetectButton.addEventListener('click', () => {
    void (async () => {
      const state = ctx.state();
      const phase = phaseOf(state);
      const running = phase === 'online' || phase === 'starting' || phase === 'restarting' || phase === 'stopping';
      if (running) {
        const result = await ctx.act('restart', {});
        if (result.ok) ctx.notify('ok', t('noticeRestarted'));
        else ctx.notify('error', failureText(result.error, t, 'actionFailed'));
      } else {
        await ctx.refresh();
        ctx.notify('info', t('noticeRefreshed'));
      }
      update(ctx.state());
    })();
  });

  /* Recent connections ---------------------------------------------------- */
  const connectionsSlot = h('div', { class: 'table-slot' });
  const connectionsPanel = h('section', { class: 'panel' },
    panelHead('diagConnections', t('connectionsTitle')),
    connectionsSlot);

  /* Refusals -------------------------------------------------------------- */
  const refusalsSlot = h('div', { class: 'table-slot' });
  const refusalsPanel = h('section', { class: 'panel' },
    panelHead('diagRefusals', t('refusalsTitle')),
    refusalsSlot);

  /* Log ------------------------------------------------------------------- */
  const logText = h('pre', { class: 'log-text' });
  const logDetails = h('details', { class: 'panel log-panel' },
    h('summary', { class: 'log-summary' },
      h('span', { class: 'panel-icon', 'aria-hidden': 'true' }, icon('diagLog')),
      h('span', { class: 'panel-title' }, t('logTitle')),
      h('span', { class: 'log-chevron', 'aria-hidden': 'true' }, icon('chevron'))),
    h('p', { class: 'field-hint' }, t('logHint')),
    logText);

  const el = h('section', {
    class: 'room',
    'data-testid': 'room-panel-diagnostics',
    id: 'room-diagnostics',
    role: 'tabpanel',
    'aria-labelledby': 'tab-diagnostics',
  },
    h('header', { class: 'room-head' },
      h('h2', { class: 'room-title' }, t('diagTitle')),
      h('p', { class: 'room-subtitle' }, t('diagSubtitle'))),
    lastErrorAlert,
    warningSlot,
    factsPanel,
    programPanel,
    connectionsPanel,
    refusalsPanel,
    logDetails);

  /**
   * @param {object | null} state - latest snapshot.
   */
  function update(state) {
    if (!state) return;
    const tailcat = tailcatOf(state);
    const installer = installerOf(state);
    const settings = settingsOf(state);
    const pairing = pairingOf(state);
    const phase = phaseOf(state);

    /* Errors and warnings */
    const lastError = typeof tailcat.lastError === 'string' && tailcat.lastError !== '' ? tailcat.lastError : '';
    setHidden(lastErrorAlert, lastError === '');
    if (lastError !== '') setText(lastErrorText, lastError);
    const warnings = [
      ...(Array.isArray(state.warnings) ? state.warnings : []),
      ...(Array.isArray(tailcat.warnings) ? tailcat.warnings : []),
    ].filter((warning) => typeof warning === 'string');
    syncSignature(warningSlot, warnings, () => (warnings.length === 0
      ? []
      : [alertBox({
          tone: 'warn',
          title: t('warningsTitle'),
          children: h('ul', { class: 'warning-list' }, warnings.map((warning) => h('li', null, warning))),
        })]));

    /* Facts */
    setText(phaseFact.value, t(phaseKey(phase)));
    setText(addressFact.value, pairing && typeof pairing.address === 'string' ? ADDRESS_MASK : '—');
    const mappings = targetsOf(state).map(parseMapping);
    setText(targetsFact.value, mappings.length > 0
      ? mappings.map((row) => row.virtual).join(t('listJoin'))
      : t('factTargetsEmpty'));
    targetsFact.value.title = mappings.map((row) => `${row.virtual}:${row.target}`).join('\n');
    setText(keyModeFact.value, settings.addressMode === 'ephemeral' ? t('factModeEphemeral') : t('factModeStable'));
    setText(formatFact.value, settings.fullAddress === true ? t('factFullAddress') : t('factShortAddress'));
    const region = formatRegion(tailcat.region);
    setText(regionFact.value, region !== '' ? region : '—');
    const binary = tailcat.binary && typeof tailcat.binary === 'object' ? tailcat.binary : {};
    const version = binary.version || installer.installedVersion || '';
    setText(versionFact.value, version !== '' ? String(version) : '—');
    setText(binaryFact.value, typeof binary.resolved === 'string' && binary.resolved !== '' ? binary.resolved : '—');
    setText(restartsFact.value, String(Number.isFinite(Number(tailcat.restarts)) ? Number(tailcat.restarts) : 0));
    setText(refusalsFact.value, String(Number.isFinite(Number(tailcat.refusals)) ? Number(tailcat.refusals) : 0));
    const preferences = state.preferences && typeof state.preferences === 'object' ? state.preferences : {};
    setText(stateFileFact.value, typeof preferences.file === 'string' ? preferences.file : '—');

    /* Program */
    const system = installer.system && typeof installer.system === 'object' ? installer.system : {};
    const found = system.status === 'found';
    const checking = system.status === 'checking';
    const compatible = system.compatible !== false;
    const installed = installer.installed === true;
    const systemVersion = typeof system.version === 'string' ? system.version : t('unknown');
    const systemPath = typeof system.path === 'string' ? system.path : '—';
    if (checking) {
      setText(programStatus, t('programChecking'));
      setText(programDetail, '');
    } else if (found && !compatible) {
      setText(programStatus, t('programOutdated', { version: systemVersion }));
      setText(programDetail, t('programOutdatedBody'));
    } else if (found) {
      setText(programStatus, t('programFound'));
      setText(programDetail, t('programFoundBody', { version: systemVersion, path: systemPath }));
    } else if (installed) {
      setText(programStatus, t('programInstalled'));
      setText(programDetail, t('programInstalledBody', { path: installer.binaryPath || '—' }));
    } else {
      setText(programStatus, t('programMissing'));
      setText(programDetail, t('programMissingBody'));
    }
    const programDotMissing = programMissing(state);
    programPanel.classList.toggle('is-missing', programDotMissing);

    const config = state.config && typeof state.config === 'object' ? state.config : {};
    const configOverride = typeof config.binaryPath === 'string' && config.binaryPath !== '' && config.binaryPath !== 'tailcat';
    const extras = [];
    if (configOverride) extras.push(t('programConfigOverride', { path: config.binaryPath }));
    if (installer.method === 'brew' && typeof installer.command === 'string' && installer.command !== '') {
      extras.push(t('programBrew', { command: installer.command }));
      extras.push(t('programBrewNote'));
    } else if (installer.method === 'archive' && typeof installer.asset === 'string' && installer.asset !== '') {
      extras.push(t('programDownload', { asset: installer.asset }));
    }
    if (installer.supported === false) {
      extras.push(t('programUnsupported', { platform: installer.platform || '', arch: installer.arch || '' }));
    }
    syncSignature(programExtra, extras, () => extras.map((text) => h('p', { class: 'program-note' }, text)));

    const installBusy = installer.busy === true || ctx.busy() === 'install';
    const showInstall = !configOverride && installer.supported !== false && (found ? !compatible : true);
    setHidden(installButton, !showInstall);
    setDisabled(installButton, installBusy);
    const installLabel = found && !compatible
      ? t('programUpgrade')
      : installed
        ? t('programReinstall')
        : t('programInstall');
    setButtonLabel(installButton, installBusy ? t('programInstalling') : installLabel);
    setDisabled(redetectButton, installBusy || checking);
    if (typeof installer.manualUrl === 'string' && installer.manualUrl !== '' && manualLink.href !== installer.manualUrl) {
      manualLink.href = installer.manualUrl;
    }

    const installError = typeof installer.error === 'string' && installer.error !== '' ? installer.error : '';
    syncSignature(installErrorSlot, installError, () => (installError === ''
      ? []
      : [alertBox({ tone: 'danger', title: t('programError'), children: h('p', { class: 'error-text' }, installError) })]));

    const progress = installer.progress && typeof installer.progress === 'object' ? installer.progress : null;
    setHidden(progressBox, !(installBusy && progress));
    if (installBusy && progress) {
      const received = Number(progress.received);
      const total = Number(progress.total);
      let percent = Number(progress.percent);
      if (!Number.isFinite(percent)) percent = total > 0 && Number.isFinite(received) ? Math.round((received / total) * 100) : Number.NaN;
      const clamped = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
      progressBar.style.width = `${clamped}%`;
      const phaseText = t(INSTALL_PHASE_KEYS[progress.phase] || 'programPhaseDownload');
      const size = Number.isFinite(received) && Number.isFinite(total) && total > 0
        ? t('programProgress', { percent: clamped, received: formatBytes(received), total: formatBytes(total) })
        : Number.isFinite(received) && received > 0
          ? t('programProgressUnknown', { received: formatBytes(received) })
          : '';
      setText(progressText, size === '' ? phaseText : `${phaseText} ${size}`);
    }

    /* Connections */
    const recent = Array.isArray(tailcat.recent) ? tailcat.recent : [];
    const connections = recent.filter((entry) => entry && entry.kind !== 'refused');
    const refusals = recent.filter((entry) => entry && entry.kind === 'refused');
    syncSignature(connectionsSlot, connections, () => (connections.length === 0
      ? [h('p', { class: 'empty-line' }, t('connectionsEmpty'))]
      : [h('table', { class: 'data-table' },
          h('thead', null,
            h('tr', null,
              h('th', { scope: 'col' }, t('connTime')),
              h('th', { scope: 'col' }, t('connPeer')),
              h('th', { scope: 'col' }, t('connPort')),
              h('th', { scope: 'col' }, t('connVia')),
              h('th', { scope: 'col' }, t('connDuration')))),
          h('tbody', null, connections.map((entry) => connectionRow(t, lang, entry))))]));
    syncSignature(refusalsSlot, refusals, () => (refusals.length === 0
      ? [h('p', { class: 'empty-line' }, t('refusalsEmpty'))]
      : [h('table', { class: 'data-table' },
          h('thead', null,
            h('tr', null,
              h('th', { scope: 'col' }, t('refusalTime')),
              h('th', { scope: 'col' }, t('refusalPeer')),
              h('th', { scope: 'col' }, t('refusalReason')),
              h('th', { scope: 'col' }, t('refusalPort')))),
          h('tbody', null, refusals.map((entry) => refusalRow(t, lang, entry))))]));

    /* Log */
    const stderr = Array.isArray(tailcat.stderrTail) ? tailcat.stderrTail.filter((line) => typeof line === 'string') : [];
    const logTextValue = stderr.length > 0 ? stderr.join('\n') : t('logEmpty');
    setText(logText, logTextValue);
  }

  update(ctx.state());
  return { el, update };
}
