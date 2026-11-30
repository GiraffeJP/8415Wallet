import { msg, paint, jsonUi, decimalUi } from './i18n.mjs';
import { walletLogin, WalletLoginError } from './wallet-auth.mjs';
import { getReleaseProfile } from './release-profile.mjs';
import { acquireWalletUi, releaseWalletUi, walletUiBusy } from './ui-lock.mjs';
import { ExternalAssetSession, ASSET_CHAINS, ControlAdapterError, controlRpc, formatWeiAsEth, isAddressInput } from '../dist/browser/browser.js';
import { BrowserExternalAssetStore } from './external-store.mjs';
// The page-wide operation lock rejects duplicate business actions. Never toggle
// unrelated task/auth/policy controls: each controller owns its disabled state.
const el = id => document.getElementById(id);
// Selection is caller intent, never inferred from an RPC response. Legacy
// compositions without a selector retain Ethereum as their explicit default.
const selectedNetwork = () => {
  const selected = el('asset-network')?.value || '1';
  if (!Object.hasOwn(ASSET_CHAINS, selected)) throw new ControlAdapterError('ASSET_CHAIN_UNSUPPORTED');
  return selected;
};
const ASSET_ERROR_KNOWN = new Set(['ASSET_CONNECTION_REQUIRED','LOGIN_PROVIDER_REQUIRED','ASSET_WALLET_PROVIDER_REQUIRED','ASSET_CONNECTION_CHANGED','ASSET_READ_CHANGED','ASSET_REVIEW_CHANGED','CONTROL_CHAIN_MISMATCH','ASSET_CHAIN_UNSUPPORTED','ASSET_CONNECTION_REFUSED','ASSET_RELEASE_CONFIG_REFUSED','ASSET_RELEASE_FEATURE_REFUSED','ASSET_REQUEST_SIZE_REFUSED','ASSET_OWNER_REVIEW_REQUIRED','ASSET_RECIPIENT_INVALID','ASSET_AMOUNT_INVALID','ASSET_ADDRESS_REFUSED','ASSET_UI_OPERATION_REFUSED']);
const assetErrorKey = code => typeof code === 'string' && ASSET_ERROR_KNOWN.has(code) ? `assetError.${code}` : 'assetError.UNKNOWN';
const isRawAmountInput = value => typeof value === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(value) && BigInt(value) < 1n << 256n;
const UW20_UINT256_MAX = (1n << 256n) - 1n;
const UW20_DECIMAL_INPUT = /^(0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
function uw20FailAmount() { throw new ControlAdapterError('ASSET_AMOUNT_INVALID'); }
function uw20DecimalToRaw(value, decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) uw20FailAmount();
  if (typeof value !== 'string' || !UW20_DECIMAL_INPUT.test(value)) uw20FailAmount();
  const [whole, fraction = ''] = value.split('.');
  if (whole.length > 80 || fraction.length > decimals) uw20FailAmount();
  const raw = BigInt(whole) * (10n ** BigInt(decimals)) + (fraction === '' ? 0n : BigInt(fraction.padEnd(decimals, '0')));
  if (raw > UW20_UINT256_MAX) uw20FailAmount();
  return raw;
}
let uw20TokenDecimals = new Map();
function uw20ClearTokenDecimals() { uw20TokenDecimals = new Map(); }
function uw20SetTokenDecimals(contract, decimals) {
  const key = typeof contract === 'string' ? contract.trim().toLowerCase() : '';
  if (!key) return;
  uw20TokenDecimals.set(key, Number.isInteger(decimals) && decimals >= 0 && decimals <= 255 ? decimals : null);
}
function uw20AmountNodes() {
  const input = el('asset-amount');
  if (!input) return { mode: null, preview: null };
  let mode = el('asset-amount-mode'), preview = el('asset-amount-preview');
  const anchor = input.closest?.('label') ?? input;
  if (!mode) {
    mode = document.createElement?.('p');
    if (mode) { mode.id = 'asset-amount-mode'; mode.className = 'muted'; mode.setAttribute?.('role', 'status'); anchor.insertAdjacentElement?.('afterend', mode); }
  }
  if (!preview) {
    preview = document.createElement?.('p');
    if (preview) { preview.id = 'asset-amount-preview'; preview.setAttribute?.('role', 'status'); (mode ?? anchor).insertAdjacentElement?.('afterend', preview); }
  }
  return { mode, preview };
}
function uw20CurrentMode() {
  const kind = el('asset-kind')?.value || '';
  const contract = el('asset-contract')?.value.trim() || '';
  if (kind === 'native-transfer') return Object.freeze({ kind, contract: '', decimals: 18, reason: 'native' });
  if (kind === 'erc20-transfer') {
    const key = contract.toLowerCase();
    if (contract && uw20TokenDecimals.has(key)) {
      const decimals = uw20TokenDecimals.get(key);
      return Object.freeze({ kind, contract, decimals, reason: decimals === null ? 'unavailable' : 'known' });
    }
    return Object.freeze({ kind, contract, decimals: null, reason: 'unknown' });
  }
  if (kind === 'erc1155-transfer') return Object.freeze({ kind, contract, decimals: null, reason: 'quantity' });
  if (kind === 'erc721-transfer') return Object.freeze({ kind, contract, decimals: null, reason: 'ignored' });
  return Object.freeze({ kind: '', contract: '', decimals: null, reason: 'unknown' });
}
function uw20ModeMessage(mode) {
  if (mode.reason === 'native') return msg('uw20.amountModeNative');
  if (mode.reason === 'known') return msg('uw20.amountModeErc20Known', { decimals: mode.decimals });
  if (mode.reason === 'unavailable') return msg('uw20.amountModeErc20Unavailable');
  if (mode.reason === 'quantity') return msg('uw20.amountModeErc1155');
  if (mode.reason === 'ignored') return msg('uw20.amountModeErc721');
  return msg('uw20.amountModeErc20Unknown');
}
function uw20UpdateAmountPreview() {
  const { preview } = uw20AmountNodes();
  if (!preview) return;
  const mode = uw20CurrentMode();
  const value = el('asset-amount')?.value.trim() ?? '';
  if (mode.reason === 'ignored') { paint(preview, msg('uw20.amountIgnoredPreview')); return; }
  if (value === '') { paint(preview, ''); return; }
  try {
    let raw;
    if (mode.reason === 'native' || mode.reason === 'known') raw = uw20DecimalToRaw(value, mode.decimals).toString();
    else { if (!isRawAmountInput(value)) uw20FailAmount(); raw = value; }
    if (BigInt(raw) <= 0n) uw20FailAmount();
    paint(preview, msg('uw20.amountPreview', { raw }));
  } catch { paint(preview, msg('uw20.amountInvalid')); }
}
function uw20UpdateAmountUi() {
  const nodes = uw20AmountNodes();
  const mode = uw20CurrentMode();
  const input = el('asset-amount');
  if (input) input.placeholder = mode.reason === 'native' || mode.reason === 'known' ? '1.2345' : '123';
  if (nodes.mode) paint(nodes.mode, uw20ModeMessage(mode));
  uw20UpdateAmountPreview();
}
function uw20UpdateUiSafe() { try { uw20UpdateAmountUi(); } catch { /* Presentation-only guard. */ } }
function uw20PrepareAmount(kind) {
  const value = el('asset-amount')?.value.trim() ?? '';
  const mode = uw20CurrentMode();
  if (kind === 'erc721-transfer') return null;
  if (kind === 'native-transfer') {
    if (mode.reason !== 'native') uw20FailAmount();
    const raw = uw20DecimalToRaw(value, 18);
    if (raw <= 0n) uw20FailAmount();
    return raw.toString();
  }
  if (kind === 'erc20-transfer') {
    if (mode.reason === 'known') {
      const raw = uw20DecimalToRaw(value, mode.decimals);
      if (raw <= 0n) uw20FailAmount();
      return raw.toString();
    }
    if (mode.reason !== 'unknown' && mode.reason !== 'unavailable') uw20FailAmount();
    if (!isRawAmountInput(value)) uw20FailAmount();
    const raw = BigInt(value);
    if (raw <= 0n) uw20FailAmount();
    return raw.toString();
  }
  if (kind === 'erc1155-transfer') {
    if (!isRawAmountInput(value)) uw20FailAmount();
    const raw = BigInt(value);
    if (raw <= 0n) uw20FailAmount();
    return raw.toString();
  }
  return uw20FailAmount();
}
let networkWarning = null;
const ensureNetworkWarning = network => {
  if (networkWarning) return networkWarning;
  networkWarning = document.createElement?.('p');
  if (!networkWarning) return null;
  networkWarning.id = 'asset-network-warning';
  networkWarning.setAttribute?.('role', 'status');
  networkWarning.hidden = true;
  if (network.insertAdjacentElement) network.insertAdjacentElement('afterend', networkWarning);
  else network.parentNode?.appendChild?.(networkWarning);
  return networkWarning;
};
const updateNetworkWarning = sessionState => {
  const network = el('asset-network');
  if (!network) return;
  const warning = ensureNetworkWarning(network);
  if (!warning) return;
  const selected = network.value || '';
  const chain = sessionState && typeof sessionState.chainId === 'string' ? sessionState.chainId : '';
  if (!sessionState || (selected === chain && Object.hasOwn(ASSET_CHAINS, chain))) { paint(warning, ''); warning.hidden = true; return; }
  const key = !chain ? 'assetError.ASSET_NETWORK_SESSION_UNKNOWN' : !Object.hasOwn(ASSET_CHAINS, chain) ? 'assetError.ASSET_NETWORK_SESSION_UNSUPPORTED' : 'assetError.ASSET_NETWORK_SESSION_MISMATCH';
  paint(warning, msg(key));
  warning.hidden = false;
};
const applySessionNetwork = sessionState => {
  const network = el('asset-network');
  if (!sessionState || !network) { networkSynced = false; updateNetworkWarning(sessionState); return; }
  const chainId = typeof sessionState.chainId === 'string' ? sessionState.chainId : '';
  const optionExists = Array.prototype.some.call(network.options ?? [], option => option.value === chainId);
  if (Object.hasOwn(ASSET_CHAINS, chainId) && optionExists) {
    if (!networkSynced) { network.value = chainId; networkSynced = true; }
  } else {
    networkSynced = false;
  }
  updateNetworkWarning(sessionState);
};
const fieldErrorNodes = new WeakMap();
const fieldErrorId = input => `${input.id}-error`;
const ensureFieldError = input => {
  if (!input) return null;
  if (fieldErrorNodes.has(input)) return fieldErrorNodes.get(input);
  const id = fieldErrorId(input);
  let node = document.getElementById?.(id);
  if (!node) {
    node = document.createElement?.('p');
    if (!node) return null;
    node.id = id;
    node.setAttribute?.('role', 'status');
    if (input.insertAdjacentElement) input.insertAdjacentElement('afterend', node);
    else input.parentNode?.appendChild?.(node);
  }
  fieldErrorNodes.set(input, node);
  return node;
};
const setFieldError = (input, key, code) => {
  if (!input) return;
  const node = ensureFieldError(input);
  input.setAttribute?.('aria-invalid', 'true');
  if (node) {
    input.setAttribute?.('aria-describedby', node.id);
    if (/^[A-Z][A-Z0-9_]{2,63}$/.test(code)) node.setAttribute?.('data-code', code);
    paint(node, msg(key));
    node.hidden = false;
  }
};
const clearFieldError = input => {
  if (!input) return;
  input.removeAttribute?.('aria-invalid');
  input.removeAttribute?.('aria-describedby');
  const node = fieldErrorNodes.get(input);
  if (node) { paint(node, ''); node.hidden = true; node.removeAttribute?.('data-code'); }
};
const recipientNoticeId = 'asset-recipient-notice';
const recipientNoticeNode = () => {
  const input = el('asset-recipient');
  if (!input) return null;
  let node = document.getElementById?.(recipientNoticeId);
  if (!node) {
    node = document.createElement?.('p');
    if (!node) return null;
    node.id = recipientNoticeId;
    node.setAttribute?.('role', 'status');
    node.hidden = true;
    if (input.insertAdjacentElement) input.insertAdjacentElement('afterend', node);
    else input.parentNode?.appendChild?.(node);
  }
  return node;
};
// An all-lowercase address is accepted, but its checksum cannot be checked.
// Say so beside the field without marking an accepted value invalid.
const updateRecipientNotice = () => {
  const input = el('asset-recipient');
  if (!input) return;
  const node = recipientNoticeNode();
  if (!node) return;
  const value = input.value.trim();
  const acceptedLowercase = /^0x[0-9a-f]{40}$/.test(value) && isAddressInput(value);
  if (!acceptedLowercase || input.getAttribute?.('aria-invalid') === 'true') {
    paint(node, ''); node.hidden = true;
    if (input.getAttribute?.('aria-describedby') === recipientNoticeId) input.removeAttribute?.('aria-describedby');
    return;
  }
  paint(node, msg('assetError.ASSET_RECIPIENT_LOWERCASE_NOTICE'));
  node.hidden = false;
  input.setAttribute?.('aria-describedby', recipientNoticeId);
};
const format = value => jsonUi(value);
let session = null, provider = null, listeningProvider = null, review = null, busy = false, generation = 0, reviewRevision = 0, nftRevision = 0, loginSession = null, networkSynced = false;
// UW-14: the signed-out notice is a state, not a permanent label. Remember it so
// a starting session repaints it, while a real result is never overwritten.
let signedOutResult = true;
const output = (value, code = null) => { signedOutResult = false; paint(el('asset-result'), typeof value === 'string' ? value : format(value));
  const resultElement = el('asset-result');
  if (resultElement) {
    if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(code)) resultElement.setAttribute?.('data-code', code);
    else resultElement.removeAttribute?.('data-code');
  }
  if (value && typeof value === 'object' && typeof value.balanceETH === 'string') document.dispatchEvent?.(new CustomEvent('wallet:asset-balance', { detail: value }));
};
function dismiss() { reviewRevision++; document.dispatchEvent?.(new CustomEvent('wallet:asset-review-cleared')); review = null; el('asset-ack').checked = false; paint(el('asset-review-text'), msg('ui.055')); }
function invalidate() {
  document.dispatchEvent?.(new CustomEvent('wallet:summary-stale', { detail: 'external' }));
  paint(el('nft-result'), msg('design.noNft')); document.dispatchEvent?.(new CustomEvent('wallet:nft-view', { detail: null }));
  generation++; nftRevision++; session = null; dismiss(); uw20ClearTokenDecimals(); paint(el('asset-receive'), msg('message.022')); paint(el('asset-identity'), msg('message.023'));
  output(msg('message.024'));
  uw20UpdateUiSafe();
}
async function run(fn) {
  if (busy) return; const uiLock = acquireWalletUi(); if (uiLock === null) return; busy = true; const current = generation;
  // This controller owns the asset load/send triggers. Keep their visible busy
  // state in sync without disabling login, logout or other controllers.
  const actions = [el('asset-connect'), el('asset-send')].map(button => [button, button.disabled]);
  for (const [button] of actions) button.disabled = true;

  try {
    await walletLogin.check();
    let profile;
    try { profile = await getReleaseProfile(); }
    catch { throw new ControlAdapterError('ASSET_RELEASE_CONFIG_REFUSED'); }
    if (!profile.features.externalAssets) throw new ControlAdapterError('ASSET_RELEASE_FEATURE_REFUSED');
    checkCurrent(current); await fn(current);
  } catch (e) {
    const code = current !== generation ? 'ASSET_CONNECTION_CHANGED' : e instanceof WalletLoginError ? e.code : e instanceof ControlAdapterError ? e.code : 'ASSET_UI_OPERATION_REFUSED';
    if (code === 'CONTROL_PROVIDER_REQUEST_REJECTED') output(msg('message.025'), code);
    else output(msg(assetErrorKey(code)), code);
  } finally {
    if (session && current === generation) {
      const s = session;
      try { const state = await s.status(); if (s === session && current === generation) paint(el('asset-state'), format(state)); }
      catch { if (s === session && current === generation) paint(el('asset-state'), msg('message.026')); }
    }
    for (const [button, wasDisabled] of actions) button.disabled = wasDisabled;
    busy = false; releaseWalletUi(uiLock);
  }
}
const checkCurrent = (g, expectedChain = session?.chainId) => {
  walletLogin.assert();
  if (g !== generation || (expectedChain !== undefined && selectedNetwork() !== expectedChain)) throw new ControlAdapterError('ASSET_CONNECTION_CHANGED');
};
el('asset-network')?.addEventListener('change', () => { invalidate(); updateNetworkWarning(loginSession); });
const selected = () => { walletLogin.assert(); if (!session) throw new ControlAdapterError('ASSET_CONNECTION_REQUIRED'); return session; };
el('asset-connect').addEventListener('click', () => {
  if (busy || walletUiBusy()) return;
  invalidate(); return run(async g => {
    const expectedChain = selectedNetwork();
    provider = walletLogin.provider();
    if (!provider || typeof provider.request !== 'function') throw new ControlAdapterError('ASSET_WALLET_PROVIDER_REQUIRED');
    if (listeningProvider !== provider) {
      provider.on?.('accountsChanged', invalidate); provider.on?.('chainChanged', invalidate); provider.on?.('disconnect', invalidate);
      // Listener attachment is local UI state only; no wallet permission or persistent delegation.
      listeningProvider = provider;
    }
    const accounts = await controlRpc(provider, 'eth_requestAccounts', []); checkCurrent(g, expectedChain);
    const chainHex = await controlRpc(provider, 'eth_chainId', []); checkCurrent(g, expectedChain);
    if (typeof chainHex !== 'string' || !/^0x[0-9a-f]+$/i.test(chainHex) || !Array.isArray(accounts) || typeof accounts[0] !== 'string') throw new ControlAdapterError('ASSET_CONNECTION_REFUSED');
    const chainId = BigInt(chainHex).toString(), actor = accounts[0].toLowerCase();
    if (chainId !== expectedChain) throw new ControlAdapterError('CONTROL_CHAIN_MISMATCH');
    const releaseProfile = await getReleaseProfile(); checkCurrent(g, expectedChain);
    const next = new ExternalAssetSession(provider, chainId, actor, new BrowserExternalAssetStore(chainId, actor, releaseProfile.legacy?.prefix ?? null), () => checkCurrent(g, expectedChain));
    const balance = await next.balance(); checkCurrent(g, expectedChain); await next.status(); checkCurrent(g, expectedChain);
    session = next; paint(el('asset-identity'), `${ASSET_CHAINS[chainId]} · EOA ${actor}`);
    paint(el('asset-receive'), msg('status.receive', { network: ASSET_CHAINS[chainId], chain: chainId, account: actor }));
    output({ ...balance, balanceETH: formatWeiAsEth(balance.balanceWei), custody: msg('message.027') });
  });
});
el('nft-read').addEventListener('click', () => run(async g => {
  const revision = nftRevision;
  paint(el('nft-result'), msg('design.loading')); document.dispatchEvent?.(new CustomEvent('wallet:nft-view', { detail: null }));
  try {
    const selectedSession = selected();
    const result = await selectedSession.nftHolding(el('nft-standard').value, el('nft-contract').value.trim(), el('nft-token-id').value.trim()); checkCurrent(g);
    if (revision !== nftRevision || selectedSession !== session) throw new ControlAdapterError('ASSET_READ_CHANGED');
    // The SDK may read ownerOf, but neighboring wallet identity is not UI data.
    const { owner: _privateOwner, ...snapshot } = result;
    paint(el('nft-result'), format(snapshot)); document.dispatchEvent?.(new CustomEvent('wallet:nft-view', { detail: snapshot }));
  } catch (error) { if (revision === nftRevision && g === generation) paint(el('nft-result'), msg('design.readFailed')); throw error; }
}));
for (const id of ['nft-standard', 'nft-contract', 'nft-token-id']) for (const event of ['input', 'change']) el(id).addEventListener(event, () => {
  nftRevision++;
  paint(el('nft-result'), msg('design.noNft')); document.dispatchEvent?.(new CustomEvent('wallet:nft-view', { detail: null }));
});
el('asset-token-balance').addEventListener('click', () => run(async g => {
  dismiss();
  const selectedSession = selected(), contract = el('asset-contract').value.trim();
  const result = await selectedSession.erc20Balance(contract); checkCurrent(g);
  if (selectedSession !== session || contract !== el('asset-contract').value.trim()) throw new ControlAdapterError('ASSET_READ_CHANGED');
  uw20SetTokenDecimals(contract, result?.metadata?.decimals ?? null);
  uw20UpdateUiSafe();
  output({ ...result, amountUnit: msg('message.028'),
    metadataTrust: msg('message.029') });
}));
el('asset-balance').addEventListener('click', () => run(async g => { document.dispatchEvent?.(new CustomEvent('wallet:summary-stale', { detail: 'eth' })); const result = await selected().balance(); checkCurrent(g); output({ ...result, balanceETH: formatWeiAsEth(result.balanceWei) }); }));
for (const id of ['asset-kind', 'asset-recipient', 'asset-amount', 'asset-contract', 'asset-token-id', 'asset-request-file']) { el(id).addEventListener('change', dismiss); el(id).addEventListener('input', dismiss); }
el('asset-recipient')?.addEventListener('input', () => { clearFieldError(el('asset-recipient')); updateRecipientNotice(); });
el('asset-amount')?.addEventListener('input', () => clearFieldError(el('asset-amount')));
for (const id of ['asset-kind', 'asset-contract', 'asset-amount']) { el(id)?.addEventListener('change', uw20UpdateUiSafe); el(id)?.addEventListener('input', uw20UpdateUiSafe); }
el('asset-dismiss').addEventListener('click', dismiss);
// The shell's successful prepare routes transfer -> review; keep that exact review.
// Leaving the transfer/review workflow cancels unsent authorization only.
document.addEventListener?.('wallet:page', event => {
  if (!['transfer', 'review'].includes(event.detail)) dismiss();
});
async function prepare(text, g) {
  dismiss(); const revision = reviewRevision, selectedSession = selected();
  const prepared = await selectedSession.prepare(text); checkCurrent(g);
  if (revision !== reviewRevision || selectedSession !== session) throw new ControlAdapterError('ASSET_REVIEW_CHANGED');
  review = prepared;
  paint(el('asset-review-text'), format({ ...prepared, requestText: undefined, humanAmount: prepared.asset === 'ETH' ? `${formatWeiAsEth(prepared.amount)} ETH` : prepared.asset === 'ERC-20' ? (prepared.displayAmount === null ? msg('message.030') : msg('amount.tokenUnits', { amount: decimalUi(prepared.displayAmount) })) : msg('amount.nftUnits', { amount: decimalUi(prepared.amount) }), amountUnit: prepared.asset === 'ETH' ? 'wei (1 ETH = 1000000000000000000 wei)' : prepared.asset === 'ERC-20' ? msg('message.031') : msg('message.032'),
    tokenCautions: prepared.asset === 'ERC-20' ? msg('message.033') : undefined, gas: msg('message.034'),
    custody: msg('message.035'), acceptance: msg('message.036') }));
  output(msg('message.037'));
  document.dispatchEvent?.(new CustomEvent('wallet:asset-review', { detail: prepared }));
}
el('asset-prepare').addEventListener('click', () => run(async g => {
  // A failed new form attempt must not retain an earlier one-use review.
  dismiss();
  const kind = el('asset-kind').value, recipient = el('asset-recipient').value.trim();
  clearFieldError(el('asset-recipient')); clearFieldError(el('asset-amount'));
  if (!isAddressInput(recipient)) {
    setFieldError(el('asset-recipient'), 'assetError.ASSET_RECIPIENT_INVALID', 'ASSET_RECIPIENT_INVALID');
    updateRecipientNotice();
    throw new ControlAdapterError('ASSET_RECIPIENT_INVALID');
  }
  updateRecipientNotice();
  let amountRaw = null;
  if (kind !== 'erc721-transfer') {
    try { amountRaw = uw20PrepareAmount(kind); }
    catch (error) {
      setFieldError(el('asset-amount'), 'assetError.ASSET_AMOUNT_INVALID', 'ASSET_AMOUNT_INVALID');
      throw error;
    }
  }
  const s = selected(); checkCurrent(g); updateNetworkWarning(loginSession);
  const action = kind === 'native-transfer' ? { kind, recipient, valueWei: amountRaw } :
    kind === 'erc20-transfer' ? { kind, recipient, contract: el('asset-contract').value.trim(), amount: amountRaw } :
    { kind, recipient, contract: el('asset-contract').value.trim(), tokenId: el('asset-token-id').value.trim(), ...(kind === 'erc1155-transfer' ? { amount: amountRaw } : {}) };
  const text = JSON.stringify({ schema: 'wallet-asset-request/1', requestId: `owner-${Date.now()}`, agent: 'Owner form',
    chainId: s.chainId, actor: s.actor, expiresAt: String(Math.floor(Date.now() / 1000) + 600), action });
  const expectedErc20Decimals = kind === 'erc20-transfer' && uw20CurrentMode().reason === 'known' ? uw20CurrentMode().decimals : undefined;
  await prepare(text, g);
  if (expectedErc20Decimals !== undefined) {
    const reviewedDecimals = review && review.asset === 'ERC-20' && review.tokenMetadata ? review.tokenMetadata.decimals : null;
    if (reviewedDecimals !== expectedErc20Decimals) { dismiss(); throw new ControlAdapterError('ASSET_REVIEW_CHANGED'); }
  }
}));
el('asset-review-file').addEventListener('click', () => run(async g => {
  const revision = reviewRevision, f = el('asset-request-file').files?.[0];
  if (!f || f.size > 8192) throw new ControlAdapterError('ASSET_REQUEST_SIZE_REFUSED');
  const text = await f.text(); checkCurrent(g);
  if (revision !== reviewRevision || f !== el('asset-request-file').files?.[0]) throw new ControlAdapterError('ASSET_REVIEW_CHANGED');
  await prepare(text, g);
}));
el('asset-send').addEventListener('click', () => run(async g => {
  document.dispatchEvent?.(new CustomEvent('wallet:summary-stale'));
  const s = selected(); if (!review || !el('asset-ack').checked) throw new ControlAdapterError('ASSET_OWNER_REVIEW_REQUIRED');
  const confirmed = review; dismiss();
  output(msg('message.039'));
  const transactionHash = await s.submit(confirmed, confirmed.digest); checkCurrent(g);
  output({ transactionHash, state: 'submitted', next: msg('message.040') });
}));
el('asset-reconcile').addEventListener('click', () => run(async g => { const r = await selected().reconcile(); checkCurrent(g); output(r); }));
el('asset-recover').addEventListener('click', () => run(async g => { const r = await selected().recover(el('asset-recovery-hash').value.trim()); checkCurrent(g); output(r); }));
el('asset-ack-terminal').addEventListener('click', () => run(async g => { await selected().acknowledge(); checkCurrent(g); output(msg('message.041')); }));

el('asset-replacement').addEventListener('click', () => run(async g => { const r = await selected().acknowledgeReplacement(el('asset-recovery-hash').value.trim()); checkCurrent(g); output(r); }));

// A history-restored page cannot retain an old review or account binding.
globalThis.addEventListener?.('pagehide', invalidate);
globalThis.addEventListener?.('pageshow', event => { if (event.persisted) invalidate(); });

try { loginSession = walletLogin.assert(); } catch { loginSession = null; }
applySessionNetwork(loginSession);
uw20UpdateUiSafe();
walletLogin.subscribe(sessionState => {
  const previousSession = loginSession;
  loginSession = sessionState || null;
  if (sessionState) {
    // A new account or chain must start from its own session chain. Only an
    // unchanged session keeps an explicit user network choice.
    if (!previousSession || previousSession.chainId !== sessionState.chainId || previousSession.account !== sessionState.account) networkSynced = false;
    applySessionNetwork(sessionState);
    if (!session) {
      paint(el('asset-identity'), msg('assetError.ASSET_IDENTITY_NOT_LOADED'));
      paint(el('asset-state'), msg('assetError.ASSET_STATE_NOT_LOADED'));
    }
    // Signed in: the external block must state the provider state, never ask to log in.
    if (signedOutResult) output(msg('asset.providerNotConnected'));
    return;
  }
  networkSynced = false;
  const network = el('asset-network');
  if (network && network.options && network.options.length) network.value = network.options[0].value;
  updateNetworkWarning(null);
  invalidate(); provider = null;
  for (const id of ['asset-recipient', 'asset-amount', 'asset-contract', 'asset-token-id', 'asset-request-file', 'asset-recovery-hash', 'nft-contract', 'nft-token-id']) { el(id).value = ''; clearFieldError(el(id)); }
  uw20ClearTokenDecimals(); uw20UpdateUiSafe(); updateRecipientNotice(); paint(el('asset-state'), msg('message.042'));
  output(msg('message.011')); signedOutResult = true;
});
