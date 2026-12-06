/**
 * Room: overview.
 *
 * The three motifs live here: the status word with its fact sentence, the
 * tunnel line drawn from the cat's tail, and the pairing ticket. The page also
 * explains the connection in three steps and is the only place the
 * post-quantum callout appears.
 */

import {
  h,
  button,
  icon,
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
  CAT_FACE_PATH,
  CAT_EYES_PATH,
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
 * Build the tunnel line. The wire itself is one stretched SVG; the cat and the
 * client device are fixed-size drawings at the ends so a wide window does not
 * flatten them.
 * @param {Function} t - translator.
 * @returns {{ el: HTMLElement, update: (phase: string) => void }} tunnel line.
 */
function createTunnelLine(t) {
  const ns = 'http://www.w3.org/2000/svg';
  const clipId = 'tw-tunnel-reveal';

  const cat = fromMarkup(`<svg class="tunnel-cat" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    <g fill="currentColor">
      <path d="M38 49c7 1.5 12-2 15-6 1.6-1.8 2.6-4 3-6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
      <path d="M20 62c-3-7-4-15-2-22 1.2-4.6 3.4-8.2 6.4-10.6h15.2c3 2.4 5.2 6 6.4 10.6 2 7 1 15-2 22H20Z"/>
      <g transform="translate(21 10) scale(0.62)">
        <path fill="currentColor" fill-rule="evenodd" d="${CAT_FACE_PATH} ${CAT_EYES_PATH}"/>
      </g>
    </g>
  </svg>`);

  const device = fromMarkup(`<svg class="tunnel-device" viewBox="0 0 18 12" aria-hidden="true" focusable="false">
    <rect x="0.75" y="0.75" width="16.5" height="8" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.4"/>
    <path d="M4.5 11h9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
  </svg>`);

  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'tunnel-wire');
  svg.setAttribute('viewBox', '0 0 720 64');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const defs = document.createElementNS(ns, 'defs');
  const clip = document.createElementNS(ns, 'clipPath');
  clip.setAttribute('id', clipId);
  const reveal = document.createElementNS(ns, 'rect');
  reveal.setAttribute('x', '0');
  reveal.setAttribute('y', '0');
  reveal.setAttribute('height', '64');
  reveal.setAttribute('width', '720');
  clip.append(reveal);
  defs.append(clip);
  svg.append(defs);
  const group = document.createElementNS(ns, 'g');
  group.setAttribute('class', 'tunnel-line-group');
  group.setAttribute('clip-path', `url(#${clipId})`);
  svg.append(group);

  const labels = h('div', { class: 'tunnel-labels', 'aria-hidden': 'true' },
    h('span', null, t('wireLocal')),
    h('span', null, t('wireClient')));

  const el = h('div', { class: 'tunnel', 'data-wire': 'stopped' },
    h('div', { class: 'tunnel-stage' }, cat, svg, device),
    labels);

  let drawn = false;
  let raf = 0;
  let signature = '';

  function paint(next) {
    const shape = next === 'error' ? 'error' : 'line';
    if (shape !== signature) {
      signature = shape;
      const paths = shape === 'error' ? ['M0 40 H322', 'M328 40 H720'] : ['M0 40 H720'];
      group.replaceChildren(...paths.map((d) => {
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', d);
        return path;
      }));
    }
  }

  function drawIn() {
    if (drawn) return;
    drawn = true;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      reveal.setAttribute('width', '720');
      return;
    }
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const step = (now) => {
      const progress = Math.min(1, (now - start) / 700);
      const eased = 1 - Math.pow(1 - progress, 3);
      reveal.setAttribute('width', String(720 * eased));
      if (progress < 1) raf = requestAnimationFrame(step);
      else raf = 0;
    };
    raf = requestAnimationFrame(step);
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
      drawIn();
    },
    dispose() {
      if (raf !== 0) cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}

/**
 * @param {object} ctx - shell context.
 * @returns {{ el: HTMLElement, update: (state: object | null) => void }} room.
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
  const pqPill = pill(t('pqPill'), 'pq');
  setHidden(pqPill, true);
  const fact = h('p', { class: 'hero-fact' });
  const live = h('span', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });

  const stopButton = button({ label: t('heroStop'), testid: 'hero-stop', onClick: () => void run('stop', 'noticeStopped') });
  const restartButton = button({ label: t('heroRestart'), testid: 'hero-restart', onClick: () => void run('restart', 'noticeRestarted') });
  const rotateButton = button({ label: t('heroRotate'), variant: 'ghost', testid: 'hero-rotate', onClick: armOrRotate });
  const rotateCancel = button({ label: t('cancel'), variant: 'ghost', hidden: true, testid: 'hero-rotate-cancel', onClick: disarmRotate });

  const startButton = button({ label: t('heroStart'), variant: 'primary', testid: 'hero-start', onClick: () => void run('start', 'noticeStarted') });
  const refreshButton = button({ label: t('refresh'), variant: 'ghost', testid: 'hero-refresh', onClick: () => void ctx.refresh() });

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
    h('span', { class: 'pq-callout-icon', 'aria-hidden': 'true' }, icon('postquantum')),
    h('div', { class: 'pq-callout-body' },
      h('h2', { class: 'pq-callout-title' }, t('pqTitle')),
      h('p', { class: 'pq-callout-text' }, t('pqBody')),
      button({
        label: t('pqAction'),
        variant: 'ghost',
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
    h('h2', { class: 'steps-title' }, t('stepsTitle')),
    h('div', { class: 'steps-grid' },
      h('article', { class: 'step' },
        h('span', { class: 'step-num', 'aria-hidden': 'true' }, '1'),
        h('div', { class: 'step-body' },
          h('h3', { class: 'step-title' }, t('step1Title')),
          h('p', { class: 'step-text' }, t('step1Body')),
          h('a', {
            class: 'step-link',
            href: 'https://github.com/tailscale/tailcat#install',
            target: '_blank',
            rel: 'noopener noreferrer',
          }, t('step1Link')))),
      h('article', { class: 'step' },
        h('span', { class: 'step-num', 'aria-hidden': 'true' }, '2'),
        h('div', { class: 'step-body' },
          h('h3', { class: 'step-title' }, t('step2Title')),
          h('p', { class: 'step-text' }, t('step2Body')),
          stepCommandSlot)),
      h('article', { class: 'step' },
        h('span', { class: 'step-num', 'aria-hidden': 'true' }, '3'),
        h('div', { class: 'step-body' },
          h('h3', { class: 'step-title' }, t('step3Title')),
          h('p', { class: 'step-text' }, t('step3Body')),
          stepLocalSlot))));

  /* Keeper card ------------------------------------------------------------- */
  const keeperArt = h('div', { class: 'keeper-art' },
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
    keeperArt,
    h('div', { class: 'keeper-copy' },
      h('h2', { class: 'keeper-title', id: 'keeper-title' }, pixelCat(18), t('keeperTitle')),
      h('p', { class: 'keeper-text' }, t('keeperBody')),
      h('p', { class: 'keeper-credit' }, t('keeperCredit'))),
    h('div', { class: 'keeper-plush', 'aria-hidden': 'true' }, pixelCat(56)));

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
    setText(stopButton, ctx.busy() === 'stop' ? t('busyStop') : t('heroStop'));
    setText(restartButton, ctx.busy() === 'restart' ? t('busyRestart') : t('heroRestart'));
    setText(startButton, ctx.busy() === 'start' ? t('busyStart') : t('heroStart'));

    const ephemeral = settings.addressMode === 'ephemeral';
    if (ephemeral) disarmRotate();
    setHidden(rotateNote, !ui.rotateArmed);
    setHidden(rotateCancel, !ui.rotateArmed);
    setDisabled(rotateButton, busy || ephemeral);
    setText(rotateButton, ctx.busy() === 'rotate' ? t('busyRotate') : ui.rotateArmed ? t('heroRotateConfirm') : t('heroRotate'));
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
