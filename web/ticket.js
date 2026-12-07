/**
 * The pairing ticket: the address (masked by default), the QR tray, the client
 * command, the local URL, and the stamped stub with seal, port and barcode.
 *
 * The ticket owns only its own two toggles (show address, show QR); everything
 * else is derived from the snapshot on every update.
 */

import {
  h,
  icon,
  dotGrid,
  nightStar,
  ticketConstellation,
  button,
  setButtonLabel,
  setButtonIcon,
  copyButton,
  codeBlock,
  catSeal,
  qrBoard,
  setText,
  setHidden,
  setDisabled,
  setClass,
  syncSignature,
} from './components.js';
import {
  ADDRESS_MASK,
  addressOf,
  pairingOf,
  relayOf,
  hasTargets,
} from './format.js';

/**
 * @param {object} ctx - shell context.
 * @param {object} ui - ticket UI state shared across rebuilds.
 * @returns {{ el: HTMLElement, update: (state: object | null) => void }} ticket.
 */
export function createTicket(ctx, ui) {
  const t = ctx.t;
  if (typeof ui.showAddress !== 'boolean') ui.showAddress = false;
  if (typeof ui.showQr !== 'boolean') ui.showQr = false;

  const titleId = 'ticket-title';
  const title = h('h2', { class: 'ticket-title', id: titleId }, t('ticketTitle'));
  const head = h('div', { class: 'ticket-head' },
    h('div', { class: 'ticket-title-group' },
      h('span', { class: 'ticket-title-star', 'aria-hidden': 'true' }, nightStar(13)),
      title),
    ticketConstellation());

  const addressEl = h('code', {
    class: 'ticket-address',
    'data-testid': 'ticket-address',
    'aria-live': 'polite',
  });
  const showButton = button({
    label: t('ticketShowAddress'),
    iconName: 'eye',
    variant: 'ghost',
    testid: 'ticket-show-address',
    onClick: () => {
      ui.showAddress = !ui.showAddress;
      update(ctx.state());
    },
  });
  const copySlot = h('span', { class: 'ticket-action-slot' });
  const addressWell = h('div', { class: 'ticket-address-well' },
    h('div', { class: 'ticket-address-row' },
      addressEl,
      h('div', { class: 'ticket-address-actions' }, showButton, copySlot)));
  const credentialHint = h('p', { class: 'ticket-hint' }, t('ticketCredentialHint'));

  const qrToggleLabel = h('span', { class: 'ticket-qr-toggle-text' }, t('qrShow'));
  const qrButton = h('button', {
    type: 'button',
    class: 'ticket-qr-toggle',
    'data-testid': 'ticket-show-qr',
    'aria-expanded': 'false',
    'aria-controls': 'ticket-qr-panel',
    onClick: () => {
      ui.showQr = !ui.showQr;
      update(ctx.state());
    },
  },
    h('span', { class: 'btn-icon', 'aria-hidden': 'true' }, icon('qr')),
    qrToggleLabel,
    h('span', { class: 'ticket-qr-chevron', 'aria-hidden': 'true' }, icon('chevron')));

  const qrCaption = h('p', { class: 'ticket-qr-caption' }, t('qrCaption'));
  const qrFailure = h('p', { class: 'ticket-qr-failure', hidden: true }, t('qrFailed'));
  const qrCustomNote = h('p', { class: 'ticket-qr-note', hidden: true }, t('customMapNote'));
  const qrBoardSlot = h('div', { class: 'ticket-qr-board-slot' });
  const qrPanel = h('div', { class: 'ticket-qr', id: 'ticket-qr-panel', hidden: true },
    qrBoardSlot,
    h('div', { class: 'ticket-qr-copy' }, qrCaption, qrFailure, qrCustomNote));

  const commandSlot = h('div', { class: 'ticket-code-slot' });
  const localUrlEl = h('code', { class: 'ticket-address ticket-local-url', 'data-testid': 'ticket-local-url' });
  const localCopySlot = h('span', { class: 'ticket-action-slot' });
  const localLink = h('a', {
    class: 'btn btn-ghost ticket-open-link',
    href: '#',
    target: '_blank',
    rel: 'noopener noreferrer',
    'data-testid': 'ticket-open-local',
  },
    h('span', null, t('openLocal')),
    h('span', { class: 'btn-icon', 'aria-hidden': 'true' }, icon('external')));
  const localRow = h('div', { class: 'ticket-local-box' },
    localUrlEl,
    h('div', { class: 'ticket-local-actions' }, localCopySlot, localLink));
  const localSection = h('div', { class: 'ticket-section', hidden: true },
    h('p', { class: 'ticket-label' }, t('localAddress')),
    localRow);

  const emptyCta = button({
    label: t('ticketEmptyAction'),
    variant: 'secondary',
    testid: 'ticket-empty-action',
    onClick: () => {
      ctx.goRoom('settings');
      ctx.openDrawer('tunnel', { focus: true });
    },
  });
  const emptyRow = h('div', { class: 'ticket-empty-row', hidden: true },
    h('p', { class: 'ticket-empty-note' }, t('ticketEmptyNoTargets')),
    emptyCta);

  const main = h('div', { class: 'ticket-main' },
    head,
    addressWell,
    credentialHint,
    qrButton,
    qrPanel,
    h('div', { class: 'ticket-divider', 'aria-hidden': 'true' }),
    h('p', { class: 'ticket-label' }, t('clientRun')),
    commandSlot,
    h('div', { class: 'ticket-divider', 'aria-hidden': 'true' }),
    localSection,
    emptyRow);

  const portEl = h('span', { class: 'ticket-port' }, '#—');
  const stub = h('aside', { class: 'ticket-stub' },
    h('div', { class: 'ticket-stub-row' },
      catSeal(),
      h('div', { class: 'ticket-stub-meta' },
        h('div', { class: 'ticket-wordmark-row', 'aria-hidden': 'true' },
          h('span', { class: 'ticket-wordmark-dot' }),
          h('span', { class: 'ticket-wordmark' }, t('sealWordmark')),
          h('span', { class: 'ticket-wordmark-dot' })),
        portEl,
        h('span', { class: 'ticket-stub-dots', 'aria-hidden': 'true' }, dotGrid(14)))),
    h('span', { class: 'ticket-barcode', 'aria-hidden': 'true' }));

  const footnote = h('p', { class: 'ticket-footnote', hidden: true }, t('customMapNote'));

  const el = h('section', {
    class: 'ticket',
    'data-testid': 'ticket',
    'aria-labelledby': titleId,
  },
    h('div', { class: 'ticket-grid' }, main, stub),
    footnote);

  /**
   * @param {object | null} state - latest snapshot.
   */
  function update(state) {
    if (!state) return;
    const address = addressOf(state);
    const pairing = pairingOf(state);
    const relay = relayOf(state);
    const empty = address === null;
    const targets = hasTargets(state);
    setClass(el, 'is-empty', empty);

    if (empty) {
      setText(addressEl, t('ticketEmpty'));
      addressEl.classList.add('is-empty-copy');
    } else {
      setText(addressEl, ui.showAddress ? address : ADDRESS_MASK);
      addressEl.classList.remove('is-empty-copy');
    }
    showButton.hidden = empty;
    setButtonLabel(showButton, ui.showAddress ? t('ticketHideAddress') : t('ticketShowAddress'));
    setButtonIcon(showButton, ui.showAddress ? 'eyeOff' : 'eye');
    showButton.setAttribute('aria-pressed', ui.showAddress ? 'true' : 'false');
    setDisabled(showButton, empty);
    setHidden(credentialHint, empty);

    syncSignature(copySlot, empty ? 'empty' : address, () => {
      if (empty) {
        return [button({ label: t('copy'), iconName: 'copy', variant: 'ghost', disabled: true })];
      }
      return [copyButton({
        text: address,
        t,
        onResult: (ok) => {
          if (!ok) ctx.notify('error', t('copyFailed'));
        },
        testid: 'ticket-copy',
      })];
    });

    const command = pairing && typeof pairing.command === 'string' && pairing.command !== '' ? pairing.command : '';
    syncSignature(commandSlot, empty ? 'empty' : command, () => (command
      ? [codeBlock({ text: command, t, testid: 'ticket-command' })]
      : [h('p', { class: 'code-empty' }, t('commandEmpty'))]));

    const localPort = pairing && Number.isFinite(Number(pairing.localPort)) ? Number(pairing.localPort) : 18_080;
    const localUrl = `http://127.0.0.1:${localPort}/`;
    setHidden(localSection, empty);
    if (!empty) {
      setText(localUrlEl, localUrl);
      localLink.href = localUrl;
      syncSignature(localCopySlot, localUrl, () => [copyButton({
        text: localUrl,
        t,
        onResult: (ok) => {
          if (!ok) ctx.notify('error', t('copyFailed'));
        },
        testid: 'ticket-copy-local',
      })]);
    }

    const stubPort = pairing && Number.isFinite(Number(pairing.port)) ? `#${pairing.port}` : '#—';
    setText(portEl, stubPort);

    const footnoteVisible = !empty && relay.custom === true && relay.needsClientMap === true;
    setHidden(emptyRow, !(empty && !targets));
    setDisabled(qrButton, empty);
    setText(qrToggleLabel, ui.showQr ? t('qrHide') : t('qrShow'));
    qrButton.setAttribute('aria-expanded', ui.showQr && !empty ? 'true' : 'false');
    setHidden(qrPanel, empty || !ui.showQr);
    setClass(el, 'is-qr-open', !empty && ui.showQr);
    if (!empty && ui.showQr) {
      const matrix = pairing.qr;
      const board = qrBoard({ matrix, t });
      syncSignature(qrBoardSlot, board ? `qr:${pairing.address}:${matrix.size}` : 'none', () => (board ? [board] : []));
      setHidden(qrCaption, !board);
      setHidden(qrFailure, Boolean(board));
      setHidden(qrCustomNote, !footnoteVisible);
    }

    setHidden(footnote, !footnoteVisible);
    setClass(el, 'has-footnote', footnoteVisible);
  }

  update(ctx.state());
  return { el, update };
}
