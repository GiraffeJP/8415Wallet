/** Read-only bridge from the authoritative per-operation verification policy to
 * the Agent settings summary row. It reads the saved setting for the current
 * authenticated wallet and displays it; it never changes a policy, enables a
 * control, prepares a verification or invents a value. An unavailable service,
 * failed read retains the last accepted choice only within the same login and
 * marks it stale. With no accepted view, or after an identity change, the row
 * shows the initial unlocked ON default; this display grants no authority.
 *
 * Operating the switch stays in the human management entry, which owns login,
 * secondary verification, revision conflicts and cancellation.
 */
import { msg, paint } from './i18n.mjs';
const UNCONNECTED = 'unconnected-default', SAVED = 'saved-policy';
const connections = new WeakMap();

export function connectFoundationPolicySummary({ document, walletLogin, getPolicyClient }) {
  if (connections.has(document)) return connections.get(document);
  const control = document.getElementById('foundation-humanVerification-switch');
  const value = document.getElementById('foundation-humanVerification-value');
  const savedNote = document.getElementById('foundation-policy-saved-note');
  if (!control || !value || !savedNote) return null;

  let epoch = 0, reading = false, destroyed = false, savedBinding = null;
  function reset() {
    epoch++; savedBinding = null;
    control.dataset.readState = 'unread';
    control.dataset.policySource = UNCONNECTED;
    control.dataset.displayMode = 'ON';
    delete control.dataset.savedRevision;
    control.setAttribute('aria-describedby', 'foundation-policy-note');
    value.textContent = 'ON';
    savedNote.hidden = true;
  }
  function show(view, binding) {
    if (view?.mode !== 'ON' && view?.mode !== 'OFF') return false;
    try { binding ??= walletLogin.capture(); walletLogin.assert(binding); }
    catch { reset(); return false; }
    // Displaying an authoritative view also invalidates any read still in
    // flight: that response predates this one and must never put the previous
    // mode and revision back after a saved change.
    epoch++;
    savedBinding = binding;
    control.dataset.readState = 'ready';
    control.dataset.policySource = SAVED;
    control.dataset.displayMode = view.mode;
    control.dataset.savedRevision = view.revision;
    control.setAttribute('aria-describedby', 'foundation-policy-saved-note');
    value.textContent = view.mode;
    paint(savedNote, msg('foundation.policySavedNote'));
    savedNote.hidden = false;
    return true;
  }
  function unavailable(binding) {
    try {
      walletLogin.assert(binding);
      if (savedBinding === null) { reset(); return; }
      walletLogin.assert(savedBinding);
    } catch { reset(); return; }
    epoch++;
    control.dataset.readState = 'unavailable';
    paint(savedNote, msg('foundation.policyStaleNote'));
    savedNote.hidden = false;
  }
  // A hanging read must not leave the row loading forever or block the retry.
  const READ_TIMEOUT_MS = 8000;
  let readTimer = null;
  function bounded(promise) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { if (readTimer === timer) readTimer = null;
        reject(new Error('FOUNDATION_POLICY_READ_TIMEOUT')); }, READ_TIMEOUT_MS);
      readTimer = timer;
      const settle = finish => value => { if (readTimer === timer) readTimer = null; clearTimeout(timer); finish(value); };
      Promise.resolve(promise).then(settle(resolve), settle(reject));
    });
  }
  async function read() {
    if (destroyed || reading) return;
    const ticket = ++epoch;
    reading = true;
    let binding;
    try {
      binding = walletLogin.capture();
      walletLogin.assert(binding);
      const adapter = getPolicyClient();
      if (!adapter) { if (ticket === epoch) unavailable(binding); return; }
      const view = await bounded(adapter.read({ binding }));
      // A login, account or chain change during the read invalidates its result.
      walletLogin.assert(binding);
      if (ticket !== epoch || destroyed) return;
      if (!show(view, binding)) unavailable(binding);
    } catch { if (ticket === epoch && !destroyed) unavailable(binding); }
    finally { reading = false; }
  }
  const onPage = event => { if (event.detail === 'settings') void read(); };
  reset();
  document.addEventListener('wallet:page', onPage);
  const unsubscribe = walletLogin.subscribe(() => reset());
  const connection = Object.freeze({
    read,
    // A fresh authoritative view from the management entry is adopted at once.
    // Hidden, busy and draft states carry no authoritative mode and change nothing.
    observe(state) { if (!destroyed) show(state?.view); },
    destroy() {
      if (destroyed) return;
      destroyed = true; reset(); unsubscribe?.();
      document.removeEventListener('wallet:page', onPage); connections.delete(document);
    },
  });
  connections.set(document, connection);
  return connection;
}
