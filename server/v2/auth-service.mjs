/** Standalone V2 auth composition. Linked forward-progress reader/source options
 * remain refused. A separately captured V2 standalone read-only progress source
 * may be supplied only by server composition; absent source stays unavailable.
 * The V2-owned standalone contract/service is kept in this existing V2 runtime
 * module so the protected server runtime path inventory is not widened. */
import { createAuthServiceCore, AuthError } from '../auth-service-core.mjs';
import { createHash } from 'node:crypto';
export { AuthError, createNativeWalletLoginSigner, createNativeWalletLogin, createNativeWalletAuthClient, createNativeKeystoreWalletLogin, createNativeRawKeyWalletLogin, createNativeRawKeyLoginSigner, createNativeRawKeyDirectoryLoginSigner, createNativeLoginCustodyBridge, runNativeLoginCustodyRequest } from '../auth-service-core.mjs';

export class V2ProgressError extends Error {
  constructor(code = 'FORWARD_PROGRESS_UNAVAILABLE', status = 503) { super(code); this.status = status; }
}
const refuse = (ok, code = 'FORWARD_PROGRESS_SOURCE_REFUSED', status = 503) => { if (!ok) throw new V2ProgressError(code, status); };
const uint = value => typeof value === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(value) && BigInt(value) < (1n << 256n);
const pos = value => uint(value) && BigInt(value) > 0n;
const hash = value => typeof value === 'string' && /^0x[0-9a-f]{64}$/.test(value) && !/^0x0+$/.test(value);
const address = value => typeof value === 'string' && /^0x[0-9a-f]{40}$/.test(value) && !/^0x0+$/.test(value);
const reference = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,191}$/.test(value);
function exact(value, keys) {
  refuse(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)), 'FORWARD_PROGRESS_REQUEST_REFUSED', 400);
  const descriptors = Object.getOwnPropertyDescriptors(value), own = Reflect.ownKeys(descriptors);
  refuse(own.length === keys.length && own.every(key => typeof key === 'string' && keys.includes(key) &&
    Object.hasOwn(descriptors[key], 'value')), 'FORWARD_PROGRESS_REQUEST_REFUSED', 400);
}
function freezeDeep(value) { if (value && typeof value === 'object') { Object.values(value).forEach(freezeDeep); Object.freeze(value); } return value; }

const captures = new WeakMap();
/** Capture server-owned callbacks once. HTTP/JSON cannot supply or replace them. */
export function captureV2StandaloneProgressSource(config) {
  try { exact(config, ['schema', 'sourceId', 'sourceRevision', 'capabilityId', 'capabilityRevision', 'readObservation', 'readMilestone']); } catch { throw new V2ProgressError('FORWARD_PROGRESS_READER_CONFIG_REFUSED'); }
  refuse(config.schema === '8415-v2-standalone-progress-source/1' && reference(config.sourceId) && pos(config.sourceRevision) &&
    reference(config.capabilityId) && pos(config.capabilityRevision) && typeof config.readObservation === 'function' &&
    typeof config.readMilestone === 'function', 'FORWARD_PROGRESS_READER_CONFIG_REFUSED');
  const captured = Object.freeze({ ...config });
  const methods = Object.freeze({ readObservation: captured.readObservation.bind(captured), readMilestone: captured.readMilestone.bind(captured) });
  const handle = Object.freeze({ schema: config.schema, sourceId: config.sourceId, sourceRevision: config.sourceRevision,
    capabilityId: config.capabilityId, capabilityRevision: config.capabilityRevision });
  captures.set(handle, methods);
  return handle;
}
export function isV2StandaloneProgressSource(value) { return captures.has(value); }
export async function invokeV2StandaloneSource(handle, method, context) {
  const methods = captures.get(handle);
  refuse(methods && typeof methods[method] === 'function', 'FORWARD_PROGRESS_READER_CONFIG_REFUSED');
  return await methods[method](context);
}

function samePrincipal(value, principal) {
  exact(value, ['tenant', 'origin', 'username', 'account', 'chainId']);
  return value.tenant === principal.tenant && value.origin === principal.origin && value.username === principal.username &&
    value.account === principal.account && value.chainId === principal.chainId;
}
function sameAsset(value, asset) {
  exact(value, ['chainId', 'contract', 'tokenId']);
  return value.chainId === asset.chainId && value.contract === asset.contract && value.tokenId === asset.tokenId;
}
function validatePositionTrack(value, knownEnd, userPosition, ownOccurrenceId) {
  exact(value, ['position', 'occurrenceId']);
  if (value.position === null) { refuse(value.occurrenceId === null); return; }
  refuse(uint(value.position) && BigInt(value.position) <= BigInt(knownEnd) && hash(value.occurrenceId));
  if (value.position === userPosition || value.occurrenceId === ownOccurrenceId) refuse(value.position === userPosition && value.occurrenceId === ownOccurrenceId);
}
function validateFundsEvidence(value, observation) {
  if (value === null) return;
  exact(value, ['position', 'amountBaseUnits', 'currency', 'blockNumber', 'blockHash']);
  refuse(pos(value.position) && BigInt(value.position) <= BigInt(observation.knownEnd) && uint(value.amountBaseUnits) &&
    value.blockNumber === observation.blockNumber && value.blockHash === observation.blockHash);
  exact(value.currency, ['chainId', 'kind', 'contract', 'decimals']);
  refuse(value.currency.chainId === observation.asset.chainId && ['native', 'erc20'].includes(value.currency.kind) &&
    uint(value.currency.decimals) && BigInt(value.currency.decimals) <= 255n &&
    (value.currency.kind === 'native' ? value.currency.contract === null : address(value.currency.contract)));
}
function validateRollbackEvidence(value, observation) {
  if (value === null) return;
  exact(value, ['boundaryPosition', 'nft', 'funds']);
  refuse(value.boundaryPosition === observation.userPosition);
  exact(value.nft, ['state', 'position', 'evidenceId']);
  refuse(['returned', 'returning', 'unavailable'].includes(value.nft.state));
  if (value.nft.state === 'returned') refuse(value.nft.position === value.boundaryPosition && hash(value.nft.evidenceId));
  else if (value.nft.state === 'returning') refuse((value.nft.position === null || pos(value.nft.position) && BigInt(value.nft.position) <= BigInt(observation.knownEnd)) && value.nft.evidenceId === null);
  else refuse(value.nft.position === null && value.nft.evidenceId === null);
  exact(value.funds, ['state', 'position', 'amountBaseUnits', 'evidenceId']);
  refuse(['refunded', 'refund-due', 'unavailable'].includes(value.funds.state));
  if (value.funds.state === 'refunded') refuse(value.funds.position === value.boundaryPosition && uint(value.funds.amountBaseUnits) && hash(value.funds.evidenceId));
  else if (value.funds.state === 'refund-due') refuse(value.funds.position === value.boundaryPosition && uint(value.funds.amountBaseUnits) && value.funds.evidenceId === null);
  else refuse(value.funds.position === null && value.funds.amountBaseUnits === null && value.funds.evidenceId === null);
}
/** Supported read-only observation shape. It is evidence, not execution authority. */
export function validateV2Observation(value, context) {
  exact(value, ['schema', 'principal', 'asset', 'sequenceId', 'ownOccurrenceId', 'userPosition', 'sourceRevision',
    'blockNumber', 'blockHash', 'knownEnd', 'coverage', 'owner', 'holder', 'protocolFinality', 'funds', 'rollback']);
  refuse(value.schema === '8415-v2-progress-observation/1' && samePrincipal(value.principal, context.principal) &&
    sameAsset(value.asset, context.asset) && value.sequenceId === context.sequenceId && hash(value.ownOccurrenceId) &&
    uint(value.userPosition) && pos(value.sourceRevision) && uint(value.blockNumber) && hash(value.blockHash) &&
    uint(value.knownEnd) && BigInt(value.knownEnd) + 1n < (1n << 256n) && BigInt(value.userPosition) <= BigInt(value.knownEnd));
  exact(value.coverage, ['state', 'fromPosition', 'throughPosition']);
  refuse(value.coverage.state === 'verified-complete' && ['0', '1'].includes(value.coverage.fromPosition) && BigInt(value.coverage.fromPosition) <= BigInt(value.userPosition) && value.coverage.throughPosition === value.knownEnd);
  validatePositionTrack(value.owner, value.knownEnd, value.userPosition, value.ownOccurrenceId);
  validatePositionTrack(value.holder, value.knownEnd, value.userPosition, value.ownOccurrenceId);
  if (value.owner.position !== null && value.owner.position === value.holder.position) refuse(value.owner.occurrenceId === value.holder.occurrenceId);
  refuse(value.protocolFinality === null || typeof value.protocolFinality === 'boolean');
  validateFundsEvidence(value.funds, value);
  validateRollbackEvidence(value.rollback, value);
  if (value.rollback?.nft.state === 'returned') refuse(value.owner.position === value.userPosition && value.holder.position === value.userPosition && value.owner.occurrenceId === value.ownOccurrenceId && value.holder.occurrenceId === value.ownOccurrenceId);
  return freezeDeep(value);
}
function validateObservationEnvelope(value, context) {
  const status = Object.getOwnPropertyDescriptor(value ?? {}, 'status');
  refuse(status && Object.hasOwn(status, 'value'));
  exact(value, status.value === 'available' ? ['status', 'observation', 'historical'] : ['status']);
  if (value.status !== 'available') {
    refuse(['unavailable', 'revoked', 'reorged'].includes(value.status));
    return Object.freeze({ status: value.status, observation: null, historical: [] });
  }
  exact(value, ['status', 'observation', 'historical']);
  refuse(Array.isArray(value.historical) && value.historical.length <= 128);
  const observation = validateV2Observation(value.observation, context);
  const historical = value.historical.map(item => validateV2Observation(item, context));
  return Object.freeze({ status: 'available', observation, historical });
}
function validateMilestoneEnvelope(value, context) {
  const status = Object.getOwnPropertyDescriptor(value ?? {}, 'status');
  refuse(status && Object.hasOwn(status, 'value'));
  exact(value, status.value === 'canonical' ? ['status', 'observation'] : ['status']);
  if (value.status !== 'canonical') {
    refuse(['unavailable', 'revoked', 'reorged'].includes(value.status));
    return Object.freeze({ status: value.status, observation: null });
  }
  exact(value, ['status', 'observation']);
  return Object.freeze({ status: 'canonical', observation: validateV2Observation(value.observation, context) });
}

function trackView(position, knownEnd, scaleEnd) {
  if (position === null) return Object.freeze({ state: 'unavailable', position: null, changedThrough: null,
    unchangedThrough: knownEnd, untradedThrough: scaleEnd, ratio: null });
  return Object.freeze({ state: 'observed', position, changedThrough: position, unchangedThrough: knownEnd,
    untradedThrough: scaleEnd, ratio: Object.freeze({ numerator: position, denominator: scaleEnd }) });
}
export function projectV2Forward(observation) {
  const scaleEnd = (BigInt(observation.knownEnd) + 1n).toString();
  const owner = trackView(observation.owner.position, observation.knownEnd, scaleEnd);
  const holder = trackView(observation.holder.position, observation.knownEnd, scaleEnd);
  const unavailable = owner.position === null || holder.position === null;
  const done = !unavailable && BigInt(owner.position) >= BigInt(observation.userPosition) && holder.position === observation.userPosition;
  const funds = observation.funds === null ? Object.freeze({ state: 'not-evaluated', position: null, amountBaseUnits: null, currency: null }) :
    Object.freeze({ state: 'observed', position: observation.funds.position, amountBaseUnits: observation.funds.amountBaseUnits, currency: observation.funds.currency });
  return Object.freeze({ schema: '8415-v2-forward-progress/1', asset: observation.asset, sequenceId: observation.sequenceId,
    userPosition: observation.userPosition, sourceRevision: observation.sourceRevision, blockNumber: observation.blockNumber,
    blockHash: observation.blockHash, knownEnd: observation.knownEnd, scaleEnd,
    state: unavailable ? 'UNAVAILABLE' : done ? 'DONE' : 'PENDING', owner, holder, funds,
    protocolFinality: observation.protocolFinality, commercialExecution: 'not-evaluated', canExecute: false });
}
export function projectV2Rollback(evidence, observation = null) {
  if (evidence === null) return Object.freeze({ state: 'not-evaluated', frozen: false, boundaryPosition: null, observation: null,
    nft: Object.freeze({ state: 'not-evaluated', position: null }),
    funds: Object.freeze({ state: 'not-evaluated', position: null, amountBaseUnits: null }) });
  const done = evidence.nft.state === 'returned' && evidence.funds.state === 'refunded';
  const unavailable = evidence.nft.state === 'unavailable' || evidence.funds.state === 'unavailable';
  return Object.freeze({ state: done ? 'DONE' : unavailable ? 'UNAVAILABLE' : 'PENDING', frozen: done,
    observation: Object.freeze({ sourceRevision: observation.sourceRevision, blockNumber: observation.blockNumber, blockHash: observation.blockHash, knownEnd: observation.knownEnd, scaleEnd: (BigInt(observation.knownEnd) + 1n).toString() }),
    boundaryPosition: evidence.boundaryPosition,
    nft: Object.freeze({ state: evidence.nft.state, position: evidence.nft.position }),
    funds: Object.freeze({ state: evidence.funds.state, position: evidence.funds.position, amountBaseUnits: evidence.funds.amountBaseUnits }) });
}
function validateForwardView(value, context) {
  exact(value, ['schema', 'asset', 'sequenceId', 'userPosition', 'sourceRevision', 'blockNumber', 'blockHash', 'knownEnd',
    'scaleEnd', 'state', 'owner', 'holder', 'funds', 'protocolFinality', 'commercialExecution', 'canExecute']);
  refuse(value.schema === '8415-v2-forward-progress/1' && sameAsset(value.asset, context.asset) && value.sequenceId === context.sequenceId &&
    [value.userPosition, value.sourceRevision, value.blockNumber, value.knownEnd, value.scaleEnd].every(uint) &&
    uint(value.userPosition) && pos(value.sourceRevision) && hash(value.blockHash) &&
    BigInt(value.knownEnd) + 1n === BigInt(value.scaleEnd) && BigInt(value.userPosition) <= BigInt(value.knownEnd) &&
    ['DONE', 'PENDING', 'UNAVAILABLE'].includes(value.state) && value.commercialExecution === 'not-evaluated' && value.canExecute === false &&
    (value.protocolFinality === null || typeof value.protocolFinality === 'boolean'));
  for (const track of [value.owner, value.holder]) {
    exact(track, ['state', 'position', 'changedThrough', 'unchangedThrough', 'untradedThrough', 'ratio']);
    refuse(track.unchangedThrough === value.knownEnd && track.untradedThrough === value.scaleEnd);
    if (track.state === 'unavailable') refuse(track.position === null && track.changedThrough === null && track.ratio === null);
    else {
      exact(track.ratio, ['numerator', 'denominator']);
      refuse(track.state === 'observed' && uint(track.position) && BigInt(track.position) <= BigInt(value.knownEnd) &&
        track.changedThrough === track.position && track.ratio.numerator === track.position && track.ratio.denominator === value.scaleEnd);
    }
  }
  exact(value.funds, ['state', 'position', 'amountBaseUnits', 'currency']);
  if (value.funds.state === 'not-evaluated') refuse(value.funds.position === null && value.funds.amountBaseUnits === null && value.funds.currency === null);
  else {
    refuse(value.funds.state === 'observed' && uint(value.funds.position) && BigInt(value.funds.position) <= BigInt(value.knownEnd) && uint(value.funds.amountBaseUnits));
    exact(value.funds.currency, ['chainId', 'kind', 'contract', 'decimals']);
    refuse(value.funds.currency.chainId === value.asset.chainId && ['native', 'erc20'].includes(value.funds.currency.kind) &&
      uint(value.funds.currency.decimals) && (value.funds.currency.kind === 'native' ? value.funds.currency.contract === null : address(value.funds.currency.contract)));
  }
  const unavailable = value.owner.position === null || value.holder.position === null;
  const done = !unavailable && BigInt(value.owner.position) >= BigInt(value.userPosition) && value.holder.position === value.userPosition;
  refuse(value.state === (unavailable ? 'UNAVAILABLE' : done ? 'DONE' : 'PENDING'));
  return value;
}
const stable = value => JSON.stringify(value && typeof value === 'object' ? (Array.isArray(value) ? value.map(x => JSON.parse(stable(x))) : Object.fromEntries(Object.keys(value).sort().map(k => [k, JSON.parse(stable(value[k]))]))) : value);
const equal = (left, right) => stable(left) === stable(right);
const sourceIdentity = source => Object.freeze({schema: source.schema, sourceId: source.sourceId, sourceRevision: source.sourceRevision, capabilityId: source.capabilityId, capabilityRevision: source.capabilityRevision});
function record(value, binding, context, source) {
  if (value === null) return null;
  exact(value, ['schema', 'binding', 'source', 'ownOccurrenceId', 'revision', 'frozen', 'progress', 'rollback', 'rollbackFrozen', 'forwardObservation', 'rollbackObservation', 'latestObservation']);
  refuse(value.schema === '8415-v2-forward-progress-record/1' && value.binding === binding && equal(value.source, sourceIdentity(source)) && hash(value.ownOccurrenceId) && pos(value.revision) && typeof value.frozen === 'boolean' && typeof value.rollbackFrozen === 'boolean', 'FORWARD_PROGRESS_RECORD_BINDING_REFUSED');
  const forwardObservation = validateV2Observation(value.forwardObservation, context), latestObservation = validateV2Observation(value.latestObservation, context);
  const progress = validateForwardView(value.progress, context);
  refuse(forwardObservation.ownOccurrenceId === value.ownOccurrenceId && latestObservation.ownOccurrenceId === value.ownOccurrenceId && forwardObservation.userPosition === latestObservation.userPosition && equal(projectV2Forward(forwardObservation), progress), 'FORWARD_PROGRESS_RECORD_BINDING_REFUSED');
  const rollbackObservation = value.rollbackObservation === null ? null : validateV2Observation(value.rollbackObservation, context);
  if (rollbackObservation !== null) refuse(rollbackObservation.ownOccurrenceId === value.ownOccurrenceId && rollbackObservation.userPosition === progress.userPosition && rollbackObservation.rollback !== null, 'FORWARD_PROGRESS_RECORD_BINDING_REFUSED');
  const rollback = projectV2Rollback(rollbackObservation?.rollback ?? null, rollbackObservation);
  refuse(equal(value.rollback, rollback) && value.frozen === (progress.state === 'DONE') && value.rollbackFrozen === (rollback.state === 'DONE'), 'FORWARD_PROGRESS_RECORD_BINDING_REFUSED');
  return freezeDeep({ ...value, progress, rollback, forwardObservation, rollbackObservation, latestObservation });
}
function request(body, session) {
  exact(body, ['asset', 'sequenceId']);
  exact(body.asset, ['chainId', 'contract', 'tokenId']);
  const { chainId, contract, tokenId } = body.asset;
  refuse(uint(chainId) && chainId !== '0' && chainId === session.chainId && address(contract) && uint(tokenId) && hash(body.sequenceId),
    'FORWARD_PROGRESS_REQUEST_REFUSED', 400);
  return Object.freeze({ asset: Object.freeze({ chainId, contract, tokenId }), sequenceId: body.sequenceId });
}

/** Read-only V2 progress service. No signer, send, grant, retry or budget port. */
export function createV2StandaloneProgressService({ store, source = null, origin, tenant, assertSession }) {
  refuse(store && typeof store.read === 'function' && typeof store.transactionMany === 'function' && typeof assertSession === 'function', 'FORWARD_PROGRESS_READER_CONFIG_REFUSED');
  refuse(typeof tenant === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(tenant) && typeof origin === 'string' && origin.length > 0, 'FORWARD_PROGRESS_READER_CONFIG_REFUSED');
  refuse(source === null || isV2StandaloneProgressSource(source), 'FORWARD_PROGRESS_READER_CONFIG_REFUSED');
  async function revalidate(session, context, observation, kind) {
    const milestone = Object.freeze({ kind, blockNumber: observation.blockNumber, blockHash: observation.blockHash, sourceRevision: observation.sourceRevision, userPosition: observation.userPosition, observationDigest: createHash('sha256').update(stable(observation)).digest('hex') });
    const raw = await invokeV2StandaloneSource(source, 'readMilestone', Object.freeze({ ...context, source: sourceIdentity(source), milestone }));
    assertSession(session);
    const envelope = validateMilestoneEnvelope(raw, context);
    refuse(envelope.status === 'canonical' && equal(envelope.observation, observation), 'FORWARD_PROGRESS_MILESTONE_UNAVAILABLE');
    return envelope.observation;
  }
  async function read(body, session) {
    assertSession(session);
    const input = request(body, session);
    refuse(source !== null, 'FORWARD_PROGRESS_NOT_APPLICABLE', 404);
    const principal = Object.freeze({ tenant, origin, username: session.username, account: session.account.toLowerCase(), chainId: session.chainId });
    const context = Object.freeze({ principal, asset: input.asset, sequenceId: input.sequenceId, source: sourceIdentity(source) });
    const binding = createHash('sha256').update(JSON.stringify({ principal, asset: input.asset, sequenceId: input.sequenceId })).digest('hex');
    const progressKey = 'v2-forward-progress:' + binding, credentialKey = tenant + ':' + session.username;
    const previous = record(await store.read(progressKey), binding, context, source);
    assertSession(session);
    const raw = await invokeV2StandaloneSource(source, 'readObservation', context);
    assertSession(session);
    const envelope = validateObservationEnvelope(raw, context);
    if (envelope.status !== 'available') throw new V2ProgressError(previous?.frozen || previous?.rollbackFrozen ? 'FORWARD_PROGRESS_MILESTONE_UNAVAILABLE' : 'FORWARD_PROGRESS_SOURCE_UNAVAILABLE');
    const current = envelope.observation;
    if (previous) {
      refuse(previous.ownOccurrenceId === current.ownOccurrenceId && previous.progress.userPosition === current.userPosition, 'FORWARD_PROGRESS_RECORD_BINDING_REFUSED');
      refuse(BigInt(current.sourceRevision) >= BigInt(previous.latestObservation.sourceRevision) && BigInt(current.blockNumber) >= BigInt(previous.latestObservation.blockNumber), 'FORWARD_PROGRESS_STALE_SOURCE', 409);
      if (current.sourceRevision === previous.latestObservation.sourceRevision) refuse(equal(current, previous.latestObservation), 'FORWARD_PROGRESS_SOURCE_REVISION_CONFLICT', 409);
    }
    // Validate the complete current immutable DTO, including pending and finance,
    // against the source-owned canonical/lifecycle read before any state write.
    // This records the actual observation point, not future external state.
    await revalidate(session, context, current, 'current');
    let forwardObservation;
    if (previous?.frozen) forwardObservation = await revalidate(session, context, previous.forwardObservation, 'forward');
    else {
      for (const historical of envelope.historical) refuse(historical.userPosition === current.userPosition && historical.ownOccurrenceId === current.ownOccurrenceId && BigInt(historical.blockNumber) <= BigInt(current.blockNumber) && BigInt(historical.sourceRevision) <= BigInt(current.sourceRevision), 'FORWARD_PROGRESS_SOURCE_REFUSED');
      const completed = [current, ...envelope.historical].filter(item => projectV2Forward(item).state === 'DONE');
      completed.sort((a,b) => BigInt(a.blockNumber) < BigInt(b.blockNumber) ? -1 : BigInt(a.blockNumber) > BigInt(b.blockNumber) ? 1 : 0);
      forwardObservation = completed.length ? completed[0] : current;
      if (!equal(forwardObservation, current)) await revalidate(session, context, forwardObservation, 'forward');
    }
    const selected = projectV2Forward(forwardObservation);
    let rollbackObservation = current.rollback === null ? null : current;
    if (previous?.rollbackFrozen) rollbackObservation = await revalidate(session, context, previous.rollbackObservation, 'rollback');
    const rollback = projectV2Rollback(rollbackObservation?.rollback ?? null, rollbackObservation);
    const publicChanged = !previous || !equal(previous.progress, selected) || !equal(previous.rollback, rollback);
    const next = { schema:'8415-v2-forward-progress-record/1', binding, source:sourceIdentity(source), ownOccurrenceId:current.ownOccurrenceId,
      revision: publicChanged ? (BigInt(previous?.revision ?? '0') + 1n).toString() : previous.revision,
      frozen:selected.state === 'DONE', progress:selected, rollback, rollbackFrozen:rollback.state === 'DONE', forwardObservation, rollbackObservation, latestObservation:current };
    // Validate the full durable shape and bounds BEFORE persistence.
    record(next, binding, context, source);
    assertSession(session);
    const result = await store.transactionMany([credentialKey,progressKey], values => {
      assertSession(session, values[credentialKey]);
      const live = record(values[progressKey], binding, context, source);
      refuse(equal(live, previous), 'FORWARD_PROGRESS_REVISION_CHANGED', 409);
      return { [credentialKey]:values[credentialKey], [progressKey]:next };
    });
    assertSession(session);
    const saved = record(result[progressKey], binding, context, source);
    return { ...saved.progress, rollback:saved.rollback, recordRevision:saved.revision, frozen:saved.frozen };
  }
  return Object.freeze({ read });
}

export function createAuthService(options) {
  if (options.forwardProgressReader != null || options.forwardProgressSource != null)
    throw new AuthError('AUTH_V2_LINKED_CAPABILITY_REFUSED', 500);
  const { standaloneProgressSource = null, ...rest } = options;
  let standalone = null;
  if (standaloneProgressSource !== null) {
    try { standalone = captureV2StandaloneProgressSource(standaloneProgressSource); }
    catch { throw new AuthError('AUTH_V2_STANDALONE_SOURCE_REFUSED', 500); }
  }
  return createAuthServiceCore({ ...rest, forwardProgressReader: standalone }, {
    createForwardProgressService: ({ store, reader, origin, tenant, assertSession }) => reader === null ?
      Object.freeze({ read() { throw new AuthError('FORWARD_PROGRESS_NOT_APPLICABLE', 404); } }) :
      createV2StandaloneProgressService({ store, source: reader, origin, tenant, assertSession }),
    createRpcForwardProgressReader: () => { throw new AuthError('AUTH_V2_LINKED_CAPABILITY_REFUSED', 500); },
    isForwardProgressError: error => error instanceof V2ProgressError,
  });
}
