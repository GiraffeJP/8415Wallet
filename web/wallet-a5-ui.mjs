import { msg, paint, t, ownWalletReceive, paintWalletReceive } from './i18n.mjs';
import { mountTaskActivity } from './task-activity-ui.mjs';

const CHAIN_NAMES = Object.freeze({
  '1': 'Ethereum',
  '8453': 'Base',
  '11155111': 'Sepolia',
  '84532': 'Base Sepolia',
  '560048': 'Hoodi'
});

function chainLabel(chainId) {
  const id = String(chainId ?? '');
  if (Object.hasOwn(CHAIN_NAMES, id)) return CHAIN_NAMES[id];
  return t('receive.unknownChain', { chainId: id });
}

function insertAfter(node, reference) {
  const parent = reference.parentElement ?? reference.parentNode ?? null;
  if (!parent || typeof parent.insertBefore !== 'function') return;
  parent.insertBefore(node, reference.nextSibling ?? null);
}

export function mountWalletReceive({ document, window, walletLogin, writeClipboard = null }) {
  const pre = document.getElementById('asset-receive');
  if (!pre) return null;
  ownWalletReceive(pre);
  const controls = document.createElement('div'); controls.className = 'actions'; controls.hidden = true;
  const copy = document.createElement('button'); copy.type = 'button'; copy.disabled = true; paint(copy, msg('receive.copy'));
  const chain = document.createElement('p'); chain.className = 'muted'; chain.hidden = true;
  const status = document.createElement('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  controls.append(copy);
  insertAfter(controls, pre); insertAfter(chain, controls); insertAfter(status, chain);
  let binding = null, shownAccount = null, shownChain = null;
  // Every authenticated render/logout advances the epoch; a completion may only
  // paint while its own attempt, render epoch and live session all still match.
  let renderEpoch = 0, latestAttempt = 0;
  function clear() {
    renderEpoch += 1;
    binding = null; shownAccount = null; shownChain = null;
    paintWalletReceive(pre, msg('ui.038'));
    controls.hidden = true; copy.disabled = true; chain.hidden = true;
    paint(chain, ''); paint(status, '');
  }
  function render(session) {
    renderEpoch += 1;
    if (!session || typeof session.account !== 'string' || session.chainId === undefined || session.chainId === null) { clear(); return; }
    try { binding = walletLogin.capture(); } catch { clear(); return; }
    shownAccount = session.account; shownChain = String(session.chainId);
    paintWalletReceive(pre, shownAccount);
    controls.hidden = false; chain.hidden = false; copy.disabled = false;
    paint(chain, msg('receive.chain', { chain: chainLabel(shownChain) }));
    paint(status, '');
  }
  copy.addEventListener('click', async () => {
    let capturedBinding = null, capturedAccount = null, capturedChain = null, attempt = 0, epoch = 0;
    try {
      const session = walletLogin.assert(binding);
      if (!session || session.account !== shownAccount || String(session.chainId) !== shownChain) throw new Error('LOGIN_SESSION_CHANGED');
      capturedBinding = walletLogin.capture(); capturedAccount = shownAccount; capturedChain = shownChain;
      epoch = renderEpoch; attempt = ++latestAttempt;
    } catch { paint(status, msg('receive.copyRefused')); return; }
    const currentAttempt = () => {
      if (attempt !== latestAttempt || epoch !== renderEpoch) return false;
      try {
        const current = walletLogin.assert(capturedBinding);
        return Boolean(current) && current.account === capturedAccount && String(current.chainId) === capturedChain &&
          current.account === shownAccount && String(current.chainId) === shownChain;
      } catch { return false; }
    };
    try {
      const clipboard = globalThis.navigator?.clipboard;
      const writer = writeClipboard ?? (typeof clipboard?.writeText === 'function' ? clipboard.writeText.bind(clipboard) : null);
      if (typeof writer !== 'function') throw new Error('CLIPBOARD_UNAVAILABLE');
      // The clipboard write is invoked synchronously inside the user gesture.
      // Once begun it cannot be cancelled; a stale result is simply discarded.
      await writer(capturedAccount);
      if (currentAttempt()) paint(status, msg('receive.copySuccess'));
    } catch { if (currentAttempt()) paint(status, msg('receive.copyRefused')); }
  });
  walletLogin.subscribe(render);
  try { render(walletLogin.assert()); } catch { render(null); }
  return Object.freeze({ render });
}

export function mountWalletActivity({ document, window, walletLogin, getClient, observationDetailsClientFor = () => null }) {
  const section = document.querySelector?.('[data-page=activity]');
  if (!section) return null;
  let host = document.getElementById('wallet-activity-host');
  if (!host) {
    host = document.createElement('section');
    host.id = 'wallet-activity-host';
    host.className = 'card';
    section.insertBefore(host, section.firstChild ?? null);
  }
  if (host.dataset.mounted === 'true') return null;
  host.dataset.mounted = 'true';
  return mountTaskActivity({ document, window, walletLogin, getClient, observationDetailsClientFor,
    host, route: 'activity', open: true, autoOpenObservation: true });
}
