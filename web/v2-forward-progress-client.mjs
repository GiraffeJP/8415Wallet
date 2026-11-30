/** Strict V2 standalone own-occurrence progress client. Read-only; no execution. */
const uint = value => typeof value === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(value) && BigInt(value) < (1n << 256n);
const pos = value => uint(value) && BigInt(value) > 0n;
const hash = value => typeof value === 'string' && /^0x[0-9a-f]{64}$/.test(value) && !/^0x0+$/.test(value);
const address = value => typeof value === 'string' && /^0x[0-9a-f]{40}$/.test(value) && !/^0x0+$/.test(value);
const refuse = ok => { if (!ok) throw new Error('V2_PROGRESS_RESPONSE_REFUSED'); };
function exact(value, keys) {
  refuse(value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype,null].includes(Object.getPrototypeOf(value)));
  const own = Object.getOwnPropertyDescriptors(value), fields = Reflect.ownKeys(own);
  refuse(fields.length === keys.length && fields.every(key => typeof key === 'string' && keys.includes(key) && Object.hasOwn(own[key], 'value')));
}

export function v2ProgressAsset(asset, chainId) {
  exact(asset, ['chainId','contract','tokenId']);
  refuse(uint(chainId) && chainId !== '0' && asset.chainId === chainId && address(asset.contract) && uint(asset.tokenId));
  return Object.freeze({chainId,contract:asset.contract,tokenId:asset.tokenId});
}
export function v2ProgressRequest(input, chainId) {
  exact(input, ['asset','sequenceId']);
  const asset=v2ProgressAsset(input.asset,chainId);refuse(hash(input.sequenceId));
  return {asset,sequenceId:input.sequenceId};
}

function validateTrack(track, value) {
  exact(track, ['state', 'position', 'changedThrough', 'unchangedThrough', 'untradedThrough', 'ratio']);
  refuse(track.unchangedThrough === value.knownEnd && track.untradedThrough === value.scaleEnd);
  if (track.state === 'unavailable') refuse(track.position === null && track.changedThrough === null && track.ratio === null);
  else {
    exact(track.ratio, ['numerator', 'denominator']);
    refuse(track.state === 'observed' && uint(track.position) && BigInt(track.position) <= BigInt(value.knownEnd) &&
      track.changedThrough === track.position && track.ratio.numerator === track.position && track.ratio.denominator === value.scaleEnd);
  }
}
function validateRollback(value, parent) {
  exact(value, ['state', 'frozen', 'boundaryPosition', 'observation', 'nft', 'funds']);
  refuse(['not-evaluated', 'PENDING', 'DONE', 'UNAVAILABLE'].includes(value.state) && typeof value.frozen === 'boolean' &&
    value.frozen === (value.state === 'DONE'));
  exact(value.nft, ['state', 'position']);
  exact(value.funds, ['state', 'position', 'amountBaseUnits']);
  if (value.state === 'not-evaluated') {
    refuse(value.observation === null && value.boundaryPosition === null && value.nft.state === 'not-evaluated' && value.nft.position === null &&
      value.funds.state === 'not-evaluated' && value.funds.position === null && value.funds.amountBaseUnits === null);
    return;
  }
  refuse(uint(value.boundaryPosition) && value.boundaryPosition === parent.userPosition);
  exact(value.observation, ['sourceRevision', 'blockNumber', 'blockHash', 'knownEnd', 'scaleEnd']);
  refuse(pos(value.observation.sourceRevision) && uint(value.observation.blockNumber) && hash(value.observation.blockHash) && uint(value.observation.knownEnd) && uint(value.observation.scaleEnd) && BigInt(value.observation.knownEnd) + 1n === BigInt(value.observation.scaleEnd) && BigInt(value.boundaryPosition) <= BigInt(value.observation.knownEnd));
  refuse(['returned','returning','unavailable'].includes(value.nft.state) && ['refunded','refund-due','unavailable'].includes(value.funds.state));
  for (const track of [value.nft,value.funds]) refuse(track.position === null || uint(track.position) && BigInt(track.position) <= BigInt(value.observation.knownEnd));
  if (value.nft.state === 'returned') refuse(value.nft.position === value.boundaryPosition);
  if (['refunded','refund-due'].includes(value.funds.state)) refuse(value.funds.position === value.boundaryPosition && uint(value.funds.amountBaseUnits));
  if (value.nft.state === 'unavailable') refuse(value.nft.position === null);
  if (value.funds.state === 'unavailable') refuse(value.funds.position === null && value.funds.amountBaseUnits === null);
  const expected = value.nft.state === 'returned' && value.funds.state === 'refunded' ? 'DONE' : value.nft.state === 'unavailable' || value.funds.state === 'unavailable' ? 'UNAVAILABLE' : 'PENDING';
  refuse(value.state === expected);
  if (value.state === 'DONE') refuse(value.nft.state === 'returned' && value.funds.state === 'refunded' &&
    value.nft.position === value.boundaryPosition && value.funds.position === value.boundaryPosition && uint(value.funds.amountBaseUnits));
}
function immutable(value) { if (value && typeof value === 'object') { Object.values(value).forEach(immutable); Object.freeze(value); } return value; }
export function validateV2Progress(value, input) {
  exact(value, ['schema', 'asset', 'sequenceId', 'userPosition', 'sourceRevision', 'blockNumber', 'blockHash', 'knownEnd',
    'scaleEnd', 'state', 'owner', 'holder', 'funds', 'rollback', 'protocolFinality', 'commercialExecution', 'canExecute',
    'recordRevision', 'frozen']);
  exact(value.asset, ['chainId', 'contract', 'tokenId']);
  refuse(value.schema === '8415-v2-forward-progress/1' && value.asset.chainId === input.asset.chainId &&
    value.asset.contract === input.asset.contract && value.asset.tokenId === input.asset.tokenId && value.sequenceId === input.sequenceId &&
    [value.userPosition, value.sourceRevision, value.blockNumber, value.knownEnd, value.scaleEnd, value.recordRevision].every(uint) &&
    uint(value.userPosition) && pos(value.sourceRevision) && pos(value.recordRevision) && hash(value.blockHash) &&
    BigInt(value.knownEnd) + 1n === BigInt(value.scaleEnd) && BigInt(value.userPosition) <= BigInt(value.knownEnd) &&
    ['DONE', 'PENDING', 'UNAVAILABLE'].includes(value.state) && value.canExecute === false &&
    value.commercialExecution === 'not-evaluated' && (value.protocolFinality === null || typeof value.protocolFinality === 'boolean'));
  validateTrack(value.owner, value);
  validateTrack(value.holder, value);
  exact(value.funds, ['state', 'position', 'amountBaseUnits', 'currency']);
  if (value.funds.state === 'not-evaluated') refuse(value.funds.position === null && value.funds.amountBaseUnits === null && value.funds.currency === null);
  else {
    refuse(value.funds.state === 'observed' && uint(value.funds.position) && BigInt(value.funds.position) <= BigInt(value.knownEnd) && uint(value.funds.amountBaseUnits));
    exact(value.funds.currency, ['chainId', 'kind', 'contract', 'decimals']);
    refuse(value.funds.currency.chainId === value.asset.chainId && ['native', 'erc20'].includes(value.funds.currency.kind) &&
      uint(value.funds.currency.decimals) && BigInt(value.funds.currency.decimals) <= 255n && (value.funds.currency.kind === 'native' ? value.funds.currency.contract === null : address(value.funds.currency.contract)));
  }
  validateRollback(value.rollback, value);
  const unavailable = value.owner.position === null || value.holder.position === null;
  const done = !unavailable && BigInt(value.owner.position) >= BigInt(value.userPosition) && value.holder.position === value.userPosition;
  refuse(value.state === (unavailable ? 'UNAVAILABLE' : done ? 'DONE' : 'PENDING') && value.frozen === done);
  return immutable(value);
}
/** Uses the existing authenticated same-origin CSRF AccountAuthClient boundary. */
export async function readV2ForwardProgress(client, input, chainId) {
  if (!client || typeof client.request !== 'function') throw new Error('V2_PROGRESS_CLIENT_REFUSED');
  const body = v2ProgressRequest(input, chainId);
  const result = await client.request('assets/forward-progress', body);
  try { return validateV2Progress(result, body); }
  catch { throw new Error('V2_PROGRESS_RESPONSE_REFUSED'); }
}
