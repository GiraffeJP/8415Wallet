import { observeNftDetails } from './nft-browser.mjs';
import { V2_FORWARD_PROGRESS_TEXT } from './locales/v2-forward-progress.mjs';
import { NFT_BROWSER_TEXT } from './locales/nft-browser.mjs';
import { readV2ForwardProgress, v2ProgressRequest, v2ProgressAsset } from './v2-forward-progress-client.mjs';
/** Human read-only V2 Pending progress on the ordinary native asset page.
 * It uses the authenticated account client only; no provider prompt/sign/send. */
export function mountV2ForwardProgress({ root, login, clientFor, available, document = globalThis.document, window = globalThis, pageName = 'native', fixedAsset = null }) {
  const host = fixedAsset ? root : root?.querySelector?.('[data-page="native"]') ?? root;
  if (!host) return null;
  const removers = [];
  const listen = (target, type, handler) => { target?.addEventListener?.(type, handler); removers.push(() => target?.removeEventListener?.(type, handler)); };
  if (fixedAsset) { const session=login.assert(); fixedAsset=v2ProgressAsset(fixedAsset,session.chainId); }
  const section = document.createElement('section'); section.className = 'card v2-forward-progress';
  const title = document.createElement('h3'), help = document.createElement('p');
  const contractLabel = document.createElement('label'), contract = document.createElement('input');
  const tokenLabel = document.createElement('label'), tokenId = document.createElement('input');
  const sequenceLabel = document.createElement('label'), sequenceId = document.createElement('input');
  contract.type = tokenId.type = sequenceId.type = 'text';
  contract.required = tokenId.required = sequenceId.required = true;
  if (fixedAsset) { contract.value=fixedAsset.contract;tokenId.value=fixedAsset.tokenId;contract.readOnly=tokenId.readOnly=true; }
  const contractCaption = document.createElement('span'), tokenCaption = document.createElement('span'), sequenceCaption = document.createElement('span');
  contractLabel.append(contractCaption, contract); tokenLabel.append(tokenCaption, tokenId); sequenceLabel.append(sequenceCaption, sequenceId);
  const load = document.createElement('button'), output = document.createElement('p'), note = document.createElement('p'), reason = document.createElement('p');
  const graphics = document.createElement('div');
  load.type = 'button'; output.setAttribute('role', 'status'); output.setAttribute('aria-live', 'polite'); reason.id = 'v2-forward-progress-load-reason';
  section.append(title, help, contractLabel, tokenLabel, sequenceLabel, load, reason, output, note, graphics);
  host.append(section);
  let epoch = 0, pending = false, result = null, active = true, page = window.history?.state?.walletPage ?? 'overview';
  const locale = () => document.querySelector('[data-ui-locale-select]')?.value ?? document.documentElement.lang;
  const words = () => V2_FORWARD_PROGRESS_TEXT[locale()] ?? null;
  const usable = () => {
    try { login.assert(); return active && page === pageName && !host.hidden && document.visibilityState !== 'hidden' && available() === true && clientFor() !== null; }
    catch { return false; }
  };
  const selection = () => {
    const session = login.assert();
    return v2ProgressRequest({ asset: fixedAsset ?? { chainId: session.chainId, contract: contract.value.trim(), tokenId: tokenId.value.trim() }, sequenceId: sequenceId.value.trim() }, session.chainId);
  };
  function track(label, position, knownEnd, scaleEnd, labels) {
    const bar = document.createElement('div'); bar.className = 'nft-progress-track';
    bar.setAttribute('aria-label', label + ': ' + position + '/' + scaleEnd + '; ' + labels.join(' / '));
    const scale = BigInt(scaleEnd), point = BigInt(position), end = BigInt(knownEnd);
    const pct = n => Number(n * 10000n / scale) / 100;
    for (const [kind, size] of [['changed', point], ['unchanged', end - point], ['untraded', scale - end]]) {
      const segment = document.createElement('span'); segment.className = 'nft-progress-' + kind;
      segment.style.width = pct(size) + '%'; segment.setAttribute('aria-hidden', 'true'); bar.append(segment);
    }
    const marker = document.createElement('span'); marker.className = 'nft-progress-marker';
    marker.style.left = pct(point) + '%'; marker.setAttribute('aria-hidden', 'true'); bar.append(marker);
    graphics.append(bar);
  }
  function draw() {
    graphics.replaceChildren();
    const text = words();
    section.hidden = page !== pageName || text === null;
    load.disabled = pending || !usable() || text === null;
    if (!text) { title.textContent = ''; help.textContent = ''; note.textContent = ''; output.textContent = ''; reason.textContent = ''; reason.hidden = true; load.removeAttribute?.('aria-describedby'); return; }
    const labels = NFT_BROWSER_TEXT[locale()] ?? NFT_BROWSER_TEXT.en;
    title.textContent = text[0]; load.textContent = text[1]; help.textContent = text[13];
    contractCaption.textContent = text[17]; tokenCaption.textContent = text[18]; sequenceCaption.textContent = text[19];
    contract.setAttribute('aria-label', text[17]); tokenId.setAttribute('aria-label', text[18]); sequenceId.setAttribute('aria-label', text[19]);
    let loggedIn = true; try { login.assert(); } catch { loggedIn = false; }
    const reasonText = pending ? text[15] : !loggedIn ? text[14] : text[16];
    reason.textContent = load.disabled ? reasonText : ''; reason.hidden = !load.disabled;
    if (load.disabled) load.setAttribute('aria-describedby', reason.id); else load.removeAttribute?.('aria-describedby');
    if (!result) { output.textContent = text[2]; note.textContent = ''; return; }
    const position = value => value === null ? text[2] : value + '/' + result.scaleEnd;
    const fundsText = result.funds.state === 'observed' ? text[8] + ': ' + position(result.funds.position) : text[7];
    const rollbackText = result.rollback.state === 'DONE' ? text[11] : result.rollback.state === 'PENDING' ? text[10] : result.rollback.state === 'UNAVAILABLE' ? text[12] : text[9];
    output.textContent = [
      result.state === 'DONE' ? text[5] : result.state === 'PENDING' ? text[6] : text[2],
      text[3] + ': ' + position(result.owner.position), text[4] + ': ' + position(result.holder.position),
      fundsText, rollbackText, text[28] + ': ' + result.blockNumber, ...(result.rollback.observation ? [text[29] + ': ' + result.rollback.observation.blockNumber] : []),
      text[24] + ': ' + (result.protocolFinality === null ? text[25] : result.protocolFinality ? text[26] : text[27])
    ].join(' · ');
    note.textContent = result.frozen || result.rollback.frozen ? text[23] : '';
    const segmentLabels = [labels[56], labels[57], labels[58]];
    if (result.owner.position !== null) track(text[3], result.owner.position, result.knownEnd, result.scaleEnd, segmentLabels);
    if (result.holder.position !== null) track(text[4], result.holder.position, result.knownEnd, result.scaleEnd, segmentLabels);
    if (result.funds.state === 'observed' && result.funds.position !== null) track(text[20], result.funds.position, result.knownEnd, result.scaleEnd, segmentLabels);
    if (result.rollback.nft.position !== null) track(text[21], result.rollback.nft.position, result.rollback.observation.knownEnd, result.rollback.observation.scaleEnd, segmentLabels);
    if (result.rollback.funds.position !== null) track(text[22], result.rollback.funds.position, result.rollback.observation.knownEnd, result.rollback.observation.scaleEnd, segmentLabels);
  }
  const clear = () => { epoch++; pending = false; result = null; draw(); };
  const unsubscribe = login.subscribe(() => { contract.value = ''; tokenId.value = ''; sequenceId.value = ''; clear(); });
  for (const event of ['wallet:summary-stale', 'wallet:authentication-settings', 'wallet:authentication-method', 'wallet:account-features', 'visibilitychange']) listen(document, event, clear);
  listen(document, 'wallet:page', event => { page = event.detail; clear(); });
  listen(window, 'pagehide', () => { active = false; clear(); });
  listen(window, 'pageshow', () => { active = true; clear(); });
  for (const input of [contract, tokenId, sequenceId]) for (const event of ['input', 'change']) listen(input, event, clear);
  for (const event of ['input', 'change']) listen(document.getElementById('tokenId'), event, clear);
  listen(document.querySelector('[data-ui-locale-select]'), 'change', draw);
  listen(load, 'click', async () => {
    if (pending || !usable()) return;
    let input;
    try { input = selection(); } catch { result = null; draw(); return; }
    const generation = ++epoch, client = clientFor(), binding = login.capture(), chainId = login.assert().chainId;
    pending = true; result = null; draw();
    try {
      await login.check(); login.assert(binding);
      if (generation !== epoch || !usable() || client !== clientFor()) return;
      const value = await readV2ForwardProgress(client, input, chainId);
      login.assert(binding);
      if (generation !== epoch || !usable() || client !== clientFor()) return;
      result = value;
    } catch { if (generation === epoch) result = null; }
    finally { if (generation === epoch) { pending = false; draw(); } }
  });
  draw();
  const dispose = () => { active=false;clear();unsubscribe?.();removers.forEach(remove=>remove());contract.value=tokenId.value=sequenceId.value='';section.hidden=true; };
  return { section, load, output, note, reason, graphics, inputs: { contract, tokenId, sequenceId }, clear, dispose };
}

/** Embed the V2-only readout in each actual NFT detail without importing linked authority. */
export function mountV2NftProgress(options) {
  const panels=new Map();
  const reset=()=>{for(const panel of panels.values())panel.dispose();panels.clear();};
  const stop=observeNftDetails({reset,render(card,asset){
    try { const session=options.login.assert();if(asset.chainId!==session.chainId)return;
      const panel=mountV2ForwardProgress({...options,root:card,pageName:'nft',fixedAsset:asset});if(panel)panels.set(card,panel);
    } catch { /* No authenticated own-asset context is displayed. */ }
  }});
  return Object.freeze({dispose(){stop();reset();},panelFor:card=>panels.get(card)??null});
}
