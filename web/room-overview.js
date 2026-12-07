/**
 * Room: overview.
 *
 * The motifs live here: the status word with its fact sentence, the tunnel
 * line drawn from the cat's tail through a relay waypoint, the pairing ticket,
 * the post-quantum callout, the three onboarding steps, and the quiet keeper
 * card at the end.
 */

import {
  h,
  button,
  setButtonLabel,
  icon,
  nightStar,
  pqWatermark,
  pill,
  alertBox,
  fromMarkup,
  codeBlock,
  setText,
  setHidden,
  setDisabled,
  setClass,
  syncSignature,
  pixelCat,
  ribbonBow,
} from './components.js';
import { createTicket } from './ticket.js';
import {
  phaseOf,
  phaseKey,
  tailcatOf,
  settingsOf,
  installerOf,
  pairingOf,
  formatDuration,
  formatRegion,
  failureText,
} from './format.js';

/**
 * Build the tunnel line: a seated cat on the left, its tail curving into a
 * sinuous wire through a relay waypoint diamond, and the client display on the
 * right. The cat, beacon and device keep fixed aspect ratios while only the
 * middle curve stretches.
 * @param {Function} t - translator.
 * @returns {{ el: HTMLElement, update: (phase: string) => void, dispose: () => void }} tunnel line.
 */
function createTunnelLine(t) {
  const ns = 'http://www.w3.org/2000/svg';

  const cat = fromMarkup(`<svg class="tunnel-cat" width="46" height="54" viewBox="0 0 46 54" aria-hidden="true" focusable="false">
    <g fill="currentColor">
      <path d="M18 16.5 15.8 7.8 23.4 11.6Z"/>
      <path d="M34 16.5 36.2 7.8 28.6 11.6Z"/>
      <path d="M17.2 27.6c-3.1 4.1-4.8 9-4.8 13.7 0 2.5 1.7 4 4.2 4h18.8c2.5 0 4.2-1.5 4.2-4 0-4.7-1.7-9.6-4.8-13.7Z"/>
    </g>
    <g fill="var(--tw-ribbon)" opacity=".92">
      <path d="M18.3 14.3 17 9.9l4.2 2.2Z"/>
      <path d="M33.7 14.3 35 9.9l-4.2 2.2Z"/>
    </g>
    <circle cx="26" cy="21" r="8.6" fill="currentColor" stroke="var(--tw-surface)" stroke-width="2"/>
    <circle cx="22.8" cy="20.4" r="1.1" fill="var(--tw-surface)"/>
    <circle cx="29.2" cy="20.4" r="1.1" fill="var(--tw-surface)"/>
    <rect x="25.1" y="22.2" width="1.8" height="1.1" rx=".4" fill="var(--tw-ribbon)"/>
    <circle cx="26" cy="29.5" r="1.4" fill="var(--tw-accent-fill)"/>
    <path class="tunnel-wire-path" d="M37 40.4c3.9 0 4.2-8.4 9-8.4"/>
  </svg>`);

  const wireSvg = document.createElementNS(ns, 'svg');
  wireSvg.setAttribute('class', 'tunnel-wire');
  wireSvg.setAttribute('viewBox', '0 0 600 54');
  wireSvg.setAttribute('preserveAspectRatio', 'none');
  wireSvg.setAttribute('aria-hidden', 'true');
  const wireGroup = document.createElementNS(ns, 'g');
  wireGroup.setAttribute('class', 'tunnel-line-group');
  wireSvg.append(wireGroup);

  const beacon = fromMarkup(`<svg class="tunnel-beacon" width="48" height="22" viewBox="0 0 48 22" aria-hidden="true" focusable="false">
    <path d="M7.5 8 8.3 10.2 10.5 11 8.3 11.8 7.5 14 6.7 11.8 4.5 11 6.7 10.2Z" fill="var(--tw-accent-fill)" opacity=".75"/>
    <path d="M40.5 8 41.3 10.2 43.5 11 41.3 11.8 40.5 14 39.7 11.8 37.5 11 39.7 10.2Z" fill="var(--tw-accent-fill)" opacity=".75"/>
    <path class="tunnel-beacon-shell" d="M24 4.2 30.8 11 24 17.8 17.2 11Z" fill="var(--tw-surface)" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
    <circle class="tunnel-beacon-core" cx="24" cy="11" r="2.2" fill="currentColor"/>
    <path class="tunnel-beacon-cut" d="M21.8 8.8 26.2 13.2M26.2 8.8 21.8 13.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`);

  const wireSeg = h('div', { class: 'tunnel-wire-seg', 'aria-hidden': 'true' }, wireSvg, beacon);

  const device = fromMarkup(`<svg class="tunnel-device" width="36" height="54" viewBox="0 0 36 54" aria-hidden="true" focusable="false">
    <path class="tunnel-wire-path" d="M0 32H6"/>
    <rect x="6" y="23" width="25" height="17" rx="3.5" fill="var(--tw-surface)" stroke="currentColor" stroke-width="1.7"/>
    <path d="M9.5 27.5h18" stroke="currentColor" stroke-width="1" opacity=".32" stroke-linecap="round"/>
    <circle class="tunnel-device-led" cx="18.5" cy="33.5" r="2.2" fill="currentColor"/>
    <path d="M13 40v3.5h11V40M10.5 43.5h16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`);

  const labels = h('div', { class: 'tunnel-labels', 'aria-hidden': 'true' },
    h('span', { class: 'tunnel-label-item' },
      h('span', { class: 'tunnel-label-dot' }),
      h('span', null, t('wireLocal'))),
    h('span', { class: 'tunnel-label-item' },
      h('span', null, t('wireClient')),
      h('span', { class: 'tunnel-label-dot' })));

  const el = h('div', { class: 'tunnel', 'data-wire': 'stopped' },
    h('div', { class: 'tunnel-frame' },
      h('div', { class: 'tunnel-stage' }, cat, wireSeg, device),
      labels));

  let signature = '';

  function paint(next) {
    const shape = next === 'error' ? 'error' : 'line';
    if (shape === signature) return;
    signature = shape;
    const paths = shape === 'error'
      ? [
          'M0 32C44 32 72 29.8 128 29.8S212 34.2 276 32',
          'M324 32C388 29.8 424 34.2 472 34.2S556 32 600 32',
        ]
      : ['M0 32C40 32 58 29.8 98 29.8S156 34.2 196 34.2S254 30.2 288 32C322 33.8 364 29.8 404 29.8S462 34.2 502 34.2S560 32 600 32'];
    const nodes = [];
    for (const d of paths) {
      const glow = document.createElementNS(ns, 'path');
      glow.setAttribute('class', 'tunnel-wire-glow');
      glow.setAttribute('d', d);
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('class', 'tunnel-wire-path');
      path.setAttribute('d', d);
      nodes.push(glow, path);
    }
    wireGroup.replaceChildren(...nodes);
  }

  return {
    el,
    /**
     * @param {string} phase - pipeline phase.
     */
    update(phase) {
      let wire = 'stopped';
      if (phase === 'online') wire = 'online';
      else if (phase === 'starting' || phase === 'restarting' || phase === 'stopping') wire = 'pending';
      else if (phase === 'error') wire = 'error';
      el.setAttribute('data-wire', wire);
      paint(phase);
    },
    dispose() {},
  };
}

/**
 * @param {object} ctx - shell context.
 * @returns {{ el: HTMLElement, update: (state: object | null) => void, dispose: () => void }} room.
 */
export function createOverviewRoom(ctx) {
  const t = ctx.t;
  const ui = ctx.overviewUi;
  if (typeof ui.rotateArmed !== 'boolean') ui.rotateArmed = false;
  let rotateTimer = null;
  let lastSpokenPhase = '';
  let lastPhase = '';

  const ticket = createTicket(ctx, ctx.ticketUi);
  const tunnel = createTunnelLine(t);

  /* Program banner -------------------------------------------------------- */
  const programBanner = h('div', { class: 'program-banner', role: 'note', hidden: true },
    h('span', { class: 'program-banner-icon', 'aria-hidden': 'true' }, icon('caution')),
    h('div', { class: 'program-banner-copy' },
      h('p', { class: 'program-banner-title' }, t('programMissingTitle')),
      h('p', { class: 'program-banner-body' }, t('programBannerBody'))),
    button({
      label: t('programMissingAction'),
      variant: 'secondary',
      testid: 'program-banner-action',
      onClick: () => ctx.goRoom('diagnostics'),
    }));

  const lastErrorText = h('p', { class: 'error-text' });
  const errorAlert = alertBox({ tone: 'danger', title: t('lastErrorTitle'), children: lastErrorText });
  setHidden(errorAlert, true);

  /* Hero ------------------------------------------------------------------ */
  const statusWord = h('h2', { class: 'hero-status', 'data-testid': 'status-phase' });
  const statusDot = h('span', { class: 'hero-dot', 'aria-hidden': 'true' });
  const pqPill = pill(t('pqPill'), 'pq', 'postquantum');
  setHidden(pqPill, true);
  const fact = h('p', { class: 'hero-fact' });
  const live = h('span', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });

  const stopButton = button({ label: t('heroStop'), iconName: 'stop', testid: 'hero-stop', onClick: () => void run('stop', 'noticeStopped') });
  const restartButton = button({ label: t('heroRestart'), iconName: 'restart', testid: 'hero-restart', onClick: () => void run('restart', 'noticeRestarted') });
  const rotateButton = button({ label: t('heroRotate'), iconName: 'rotate', variant: 'ghost', testid: 'hero-rotate', onClick: armOrRotate });
  const rotateCancel = button({ label: t('cancel'), variant: 'ghost', hidden: true, testid: 'hero-rotate-cancel', onClick: disarmRotate });

  const startButton = button({ label: t('heroStart'), iconName: 'play', variant: 'primary', testid: 'hero-start', onClick: () => void run('start', 'noticeStarted') });
  const refreshButton = button({ label: t('refresh'), iconName: 'restart', variant: 'ghost', testid: 'hero-refresh', onClick: () => void ctx.refresh() });

  const runningActions = h('div', { class: 'hero-actions', hidden: true }, stopButton, restartButton, rotateButton, rotateCancel);
  const idleActions = h('div', { class: 'hero-actions', hidden: true }, startButton, refreshButton);
  const rotateNote = h('p', { class: 'hero-rotate-note', hidden: true }, t('rotateArmNote'));
  const actionBlock = h('div', { class: 'hero-actions-block' }, runningActions, idleActions, rotateNote);

  const hero = h('section', { class: 'hero', 'data-phase': 'unknown' },
    h('div', { class: 'hero-main' },
      h('div', { class: 'hero-status-row' }, statusDot, statusWord, pqPill),
      fact,
      live),
    actionBlock);

  /* Post-quantum callout -------------------------------------------------- */
  const pqCallout = h('section', { class: 'pq-callout', 'data-testid': 'pq-warning' },
    pqWatermark(),
    h('span', { class: 'pq-callout-icon', 'aria-hidden': 'true' }, icon('postquantum')),
    h('div', { class: 'pq-callout-body' },
      h('h2', { class: 'pq-callout-title' }, t('pqTitle')),
      h('p', { class: 'pq-callout-text' }, t('pqBody')),
      button({
        label: t('pqAction'),
        variant: 'pq',
        testid: 'pq-action',
        onClick: () => {
          ctx.goRoom('settings');
          ctx.openDrawer('access', { focus: true, select: '[data-testid="switch-hybrid"]' });
        },
      })));

  /* Steps ----------------------------------------------------------------- */
  const stepCommandSlot = h('div', { class: 'step-code' });
  const stepLocalSlot = h('div', { class: 'step-code' });
  const steps = h('section', { class: 'steps' },
    h('div', { class: 'steps-head' },
      h('span', { class: 'steps-star', 'aria-hidden': 'true' }, nightStar(13)),
      h('h2', { class: 'steps-title' }, t('stepsTitle')),
      h('span', { class: 'steps-rule', 'aria-hidden': 'true' })),
    h('div', { class: 'steps-grid' },
      h('article', { class: 'step' },
        h('span', { class: 'step-index', 'aria-hidden': 'true' }, '01'),
        h('span', { class: 'step-num', 'aria-hidden': 'true' }, '1'),
        h('div', { class: 'step-body' },
          h('h3', { class: 'step-title' }, t('step1Title')),
          h('p', { class: 'step-text' }, t('step1Body')),
          h('a', {
            class: 'step-link',
            href: 'https://github.com/tailscale/tailcat#install',
            target: '_blank',
            rel: 'noopener noreferrer',
          },
            h('span', null, t('step1Link')),
            h('span', { class: 'btn-icon', 'aria-hidden': 'true' }, icon('external'))))),
      h('article', { class: 'step' },
        h('span', { class: 'step-index', 'aria-hidden': 'true' }, '02'),
        h('span', { class: 'step-num', 'aria-hidden': 'true' }, '2'),
        h('div', { class: 'step-body' },
          h('h3', { class: 'step-title' }, t('step2Title')),
          h('p', { class: 'step-text' }, t('step2Body')),
          stepCommandSlot)),
      h('article', { class: 'step' },
        h('span', { class: 'step-index', 'aria-hidden': 'true' }, '03'),
        h('span', { class: 'step-num', 'aria-hidden': 'true' }, '3'),
        h('div', { class: 'step-body' },
          h('h3', { class: 'step-title' }, t('step3Title')),
          h('p', { class: 'step-text' }, t('step3Body')),
          stepLocalSlot))));

  /* Keeper card ----------------------------------------------------------- */
  const keeperStars = fromMarkup(`<svg class="keeper-stars" width="120" height="44" viewBox="0 0 120 44" aria-hidden="true" focusable="false">
    <path d="M24 8 25.2 12.8 30 14 25.2 15.2 24 20 22.8 15.2 18 14 22.8 12.8Z" fill="var(--tw-accent-fill)" opacity=".36"/>
    <path d="M76 22 76.9 25.1 80 26 76.9 26.9 76 30 75.1 26.9 72 26 75.1 25.1Z" fill="var(--tw-ribbon)" opacity=".45"/>
    <circle cx="52" cy="11" r="1.4" fill="var(--tw-accent-fill)" opacity=".35"/>
    <circle cx="102" cy="12" r="1.2" fill="var(--tw-ribbon)" opacity=".45"/>
    <circle cx="92" cy="34" r="1.1" fill="var(--tw-accent-fill)" opacity=".3"/>
  </svg>`);

  const keeperArt = h('div', { class: 'keeper-art' },
    h('span', { class: 'keeper-halo', 'aria-hidden': 'true' }),
    h('img', {
      class: 'keeper-portrait',
      src: '/assets/portrait.jpg',
      alt: '',
      width: 176,
      height: 176,
      loading: 'lazy',
      decoding: 'async',
    }),
    ribbonBow(30));

  const keeper = h('section', { class: 'keeper', 'data-testid': 'keeper', 'aria-labelledby': 'keeper-title' },
    keeperStars,
    keeperArt,
    h('div', { class: 'keeper-copy' },
      h('h2', { class: 'keeper-title', id: 'keeper-title' },
        h('span', { class: 'keeper-badge', 'aria-hidden': 'true' }, pixelCat(18)),
        h('span', null, t('keeperTitle')),
        h('span', { class: 'keeper-title-star', 'aria-hidden': 'true' }, nightStar(12))),
      h('p', { class: 'keeper-text' }, t('keeperBody')),
      h('p', { class: 'keeper-credit' }, t('keeperCredit'))),
    h('div', { class: 'keeper-plush', 'aria-hidden': 'true' },
      h('span', { class: 'keeper-plush-ring' }),
      pixelCat(48)));

  const el = h('section', {
    class: 'room',
    'data-testid': 'room-panel-overview',
    id: 'room-overview',
    role: 'tabpanel',
    'aria-labelledby': 'tab-overview',
  }, programBanner, errorAlert, hero, tunnel.el, ticket.el, pqCallout, steps, keeper);

  function disarmRotate() {
    ui.rotateArmed = false;
    if (rotateTimer !== null) {
      clearTimeout(rotateTimer);
      rotateTimer = null;
    }
  }

  function armOrRotate() {
    if (ui.rotateArmed) {
      void run('rotate', 'noticeRotated');
      return;
    }
    ui.rotateArmed = true;
    if (rotateTimer !== null) clearTimeout(rotateTimer);
    rotateTimer = setTimeout(() => {
      rotateTimer = null;
      disarmRotate();
      update(ctx.state());
    }, 8_000);
    update(ctx.state());
  }

  /**
   * @param {string} action - write action.
   * @param {string} successKey - notice copy on success.
   */
  async function run(action, successKey) {
    disarmRotate();
    const result = await ctx.act(action, {});
    if (result.ok) ctx.notify('ok', t(successKey));
    else ctx.notify('error', failureText(result.error, t, 'actionFailed'));
    update(ctx.state());
  }

  /**
   * @param {object | null} state - latest snapshot.
   */
  function update(state) {
    if (!state) return;
    const phase = phaseOf(state);
    const tailcat = tailcatOf(state);
    const settings = settingsOf(state);
    const pairing = pairingOf(state);
    const phaseWord = t(phaseKey(phase));

    hero.setAttribute('data-phase', phase);
    if (phase === 'online' && lastPhase !== 'online') {
      ticket.el.classList.remove('is-stamped');
      void ticket.el.offsetWidth;
      ticket.el.classList.add('is-stamped');
    }
    lastPhase = phase;
    setText(statusWord, phaseWord);
    if (phaseWord !== lastSpokenPhase) {
      lastSpokenPhase = phaseWord;
      setText(live, phaseWord);
    }

    const parts = [];
    const region = formatRegion(tailcat.region);
    if (phase === 'online') {
      if (region !== '') parts.push(t('factVia', { region }));
      const since = tailcat.onlineAt || tailcat.startedAt;
      if (typeof since === 'string') {
        const started = Date.parse(since);
        if (Number.isFinite(started)) parts.push(t('factUptime', { duration: formatDuration(Date.now() - started, t) }));
      }
    } else if (phase === 'starting') {
      parts.push(t('factStarting'));
    } else if (phase === 'restarting') {
      parts.push(t('factRestarting'));
    } else if (phase === 'stopping') {
      parts.push(t('factStopping'));
    }
    setText(fact, parts.join(t('factJoin')));

    const hybrid = settings.hybrid === true;
    setHidden(pqPill, !hybrid);
    setHidden(pqCallout, hybrid);
    setHidden(programBanner, !programMissing(state));

    const lastError = typeof tailcat.lastError === 'string' && tailcat.lastError !== '' ? tailcat.lastError : '';
    setHidden(errorAlert, !(phase === 'error' && lastError !== ''));
    if (lastError !== '') setText(lastErrorText, lastError);

    const busy = ctx.busy() !== null;
    const running = phase === 'online' || phase === 'starting' || phase === 'restarting' || phase === 'stopping';
    setHidden(runningActions, !running);
    setHidden(idleActions, running);
    runningActions.setAttribute('aria-busy', busy ? 'true' : 'false');
    idleActions.setAttribute('aria-busy', busy ? 'true' : 'false');

    setDisabled(stopButton, busy);
    setDisabled(restartButton, busy);
    setDisabled(startButton, busy);
    setDisabled(refreshButton, busy);
    setButtonLabel(stopButton, ctx.busy() === 'stop' ? t('busyStop') : t('heroStop'));
    setButtonLabel(restartButton, ctx.busy() === 'restart' ? t('busyRestart') : t('heroRestart'));
    setButtonLabel(startButton, ctx.busy() === 'start' ? t('busyStart') : t('heroStart'));

    const ephemeral = settings.addressMode === 'ephemeral';
    if (ephemeral) disarmRotate();
    setHidden(rotateNote, !ui.rotateArmed);
    setHidden(rotateCancel, !ui.rotateArmed);
    setDisabled(rotateButton, busy || ephemeral);
    setButtonLabel(rotateButton, ctx.busy() === 'rotate' ? t('busyRotate') : ui.rotateArmed ? t('heroRotateConfirm') : t('heroRotate'));
    setClass(rotateButton, 'is-armed', ui.rotateArmed);
    const rotateTitle = ephemeral ? t('rotateEphemeral') : '';
    if (rotateButton.title !== rotateTitle) rotateButton.title = rotateTitle;

    tunnel.update(phase);
    ticket.update(state);

    const command = pairing && typeof pairing.command === 'string' ? pairing.command : '';
    syncSignature(stepCommandSlot, command || 'empty', () => (command
      ? [codeBlock({ text: command, t, testid: 'step-command' })]
      : [h('p', { class: 'code-empty' }, t('commandEmpty'))]));
    const localPort = pairing && Number.isFinite(Number(pairing.localPort)) ? Number(pairing.localPort) : 18_080;
    if (pairing && typeof pairing.address === 'string' && pairing.address !== '') {
      const localUrl = `http://127.0.0.1:${localPort}/`;
      syncSignature(stepLocalSlot, localUrl, () => [codeBlock({ text: localUrl, t, testid: 'step-local-url' })]);
    } else {
      syncSignature(stepLocalSlot, 'empty', () => []);
    }
  }

  update(ctx.state());
  return {
    el,
    update,
    dispose() {
      if (rotateTimer !== null) clearTimeout(rotateTimer);
      rotateTimer = null;
      tunnel.dispose();
    },
  };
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
