import { walletLogin } from './wallet-auth.mjs';
import { HOODI_TEXT } from './locales/hoodi-journey.mjs';
import { openHoodiJourneyRead, compareHoodiReleaseHistory, renderHoodiReleaseHistory }
  from '../dist/browser/browser.js';

// This module adds a read-only panel, never an authentication or execution path.
const root = document.getElementById('wallet-private');
if (root) {
  const panel = document.createElement('section');
  panel.setAttribute('aria-label', '');
  const title = document.createElement('h2');
  const help = document.createElement('p');
  const input = document.createElement('input');
  input.type = 'file'; input.accept = '.json,application/json';
  input.setAttribute('aria-label', '');
  const button = document.createElement('button');
  button.type = 'button';
  const output = document.createElement('pre');
  output.setAttribute('aria-live', 'polite');
  output.style.whiteSpace = 'pre-wrap'; output.style.overflowWrap = 'anywhere';
  panel.append(title, help, input, button, output); root.append(panel);
  const locale = () => document.documentElement.lang;
  const words = () => HOODI_TEXT[locale()] ?? HOODI_TEXT.en;
  let evidenceCode = null;
  const showEvidence = code => {
    evidenceCode = EVIDENCE_CODES.has(code) ? code : 'HOODI_EVIDENCE_UNAVAILABLE';
    if (/^[A-Z][A-Z0-9_]{2,63}$/.test(evidenceCode)) output.setAttribute?.('data-code', evidenceCode);
    else output.removeAttribute?.('data-code');
    output.textContent = words()[evidenceCode] ?? words().HOODI_EVIDENCE_UNAVAILABLE;
  };
  const draw = () => {
    const text = words();
    panel.setAttribute('aria-label', text.panel);
    title.textContent = text.title;
    help.textContent = text.help;
    input.setAttribute('aria-label', text.input);
    button.textContent = text.button;
    if (evidenceCode) output.textContent = text[evidenceCode] ?? text.HOODI_EVIDENCE_UNAVAILABLE;
  };
  // Each refusal is tagged by code; the visible sentence is localized and the
  // code remains available as a data attribute, never as the message text.
  const EVIDENCE_CODES = new Set(['EVIDENCE_FILE_REQUIRED', 'EVIDENCE_FILE_TOO_LARGE', 'EVIDENCE_INTEGER_INVALID', 'EVIDENCE_ENVELOPE_INVALID', 'EVIDENCE_SESSION_MISMATCH']);
  const refuse = code => { const error = new Error(code); error.evidenceCode = code; throw error; };
  let generation = 0, pending = false;
  let page = globalThis.history?.state?.walletPage ?? 'activity';
  panel.setAttribute('data-page', 'activity'); panel.hidden = page !== 'activity';
  const clear = () => { generation++; input.value = ''; output.textContent = ''; output.removeAttribute?.('data-code'); evidenceCode = null; pending = false; };
  const refresh = () => {
    try { walletLogin.assert(); button.disabled = pending || panel.hidden || document.visibilityState === 'hidden'; input.disabled = button.disabled; }
    catch { clear(); button.disabled = true; input.disabled = true; }
  };
  walletLogin.subscribe(() => { clear(); refresh(); });
  globalThis.addEventListener('pagehide', () => { clear(); refresh(); });
  globalThis.addEventListener('pageshow', () => { clear(); refresh(); });
  document.addEventListener?.('wallet:page', event => { page = event.detail; panel.hidden = page !== 'activity'; clear(); refresh(); });
  document.addEventListener?.('visibilitychange', () => { clear(); refresh(); });
  input.addEventListener('change', () => { generation++; output.textContent = ''; output.removeAttribute?.('data-code'); evidenceCode = null; pending = false; refresh(); });
  const integers = new Set(['chainId', 'tokenId', 'blockNumber', 'recordedAt', 'version',
    'effectiveAt', 'supersededAt', 'buyerOccurrence', 'ownerOccurrence', 'holderOccurrence']);
  button.addEventListener('click', async () => {
    if (pending || panel.hidden || document.visibilityState === 'hidden') return;
    const currentGeneration = ++generation;
    pending = true; refresh();
    let binding;
    output.textContent = ''; output.removeAttribute?.('data-code'); evidenceCode = null;
    try {
      binding = walletLogin.capture();
      await walletLogin.check(); const session = walletLogin.assert(binding);
      if (currentGeneration !== generation || panel.hidden || document.visibilityState === 'hidden') return;
      const file = input.files?.[0];
      if (!file) refuse('EVIDENCE_FILE_REQUIRED');
      if (file.size > 65536) refuse('EVIDENCE_FILE_TOO_LARGE');
      const text = await file.text(); walletLogin.assert(binding);
      if (currentGeneration !== generation || panel.hidden || document.visibilityState === 'hidden') return;
      const envelope = JSON.parse(text, (key, value) => {
        if (!integers.has(key)) return value;
        if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,77})$/.test(value)) {
          refuse('EVIDENCE_INTEGER_INVALID');
        }
        return BigInt(value);
      });
      if (!envelope || Object.keys(envelope).sort().join(',') !== 'laterV3,original') {
        refuse('EVIDENCE_ENVELOPE_INVALID');
      }
      const manifest = envelope.original.manifest;
      const currentWallet = manifest.wallets.find(w =>
        typeof w.account === 'string' && w.account.toLowerCase() === session.account.toLowerCase());
      if (session.chainId !== '560048' || !currentWallet ||
          typeof session.tenant !== 'string' || session.tenant !== currentWallet.tenant) refuse('EVIDENCE_SESSION_MISMATCH');
      const pinned = await openHoodiJourneyRead(walletLogin.provider(), manifest);
      walletLogin.assert(binding); if (currentGeneration !== generation || panel.hidden || document.visibilityState === 'hidden') return;
      const report = await compareHoodiReleaseHistory(envelope.original, envelope.laterV3, pinned);
      walletLogin.assert(binding); await walletLogin.check(); walletLogin.assert(binding);
      if (currentGeneration !== generation || panel.hidden || document.visibilityState === 'hidden') return;
      output.textContent = renderHoodiReleaseHistory(report);
    } catch (error) {
      // Never display/log backend text, raw JSON, signatures or session details.
      if (binding) {
        try {
          walletLogin.assert(binding);
          if (currentGeneration === generation) showEvidence(error?.evidenceCode);
        }
        catch { clear(); }
      }
    } finally {
      if (currentGeneration === generation) { pending = false; refresh(); }
    }
  });
  document.querySelector('[data-ui-locale-select]')?.addEventListener('change', draw);
  draw(); refresh();
}
