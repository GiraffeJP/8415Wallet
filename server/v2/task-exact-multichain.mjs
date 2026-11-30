/** Server-only fixed per-chain exact composition and authorized task routing.
 *
 * This is NOT a capability loader and NOT an endpoint factory. HTTP/config JSON
 * cannot supply ports. It composes one existing createTaskExactRuntime per
 * explicitly configured chain (from the reviewed bootstrap output or an approved
 * server capability object), then routes execution/receipt by the task's chain.
 *
 * Honesty rules (MC05):
 *  - A single reconfigured endpoint is not multichain parity. Parity requires
 *    this explicit per-chain composition.
 *  - A task whose chain has no configured adapter fails explicitly
 *    (TASK_EXACT_CHAIN_NOT_CONFIGURED) before any port is touched. There is no
 *    fallback and no reuse of another chain's authority.
 *  - Each chain keeps its own provider/sign-only signer/executor identity and
 *    its own configured-chain refusal. Grants, nonces, recovery and reservations
 *    remain chain/account scoped in the existing single-writer store.
 *  - Code capability, installed configuration and accepted execution are
 *    distinct; nothing here fabricates support or an accepted result.
 *
 * The receipt verifier identity is intentionally chain-agnostic (code/pins) so
 * the existing observation-source provenance machinery is unchanged; chain
 * binding is enforced by each receipt adapter's configured-chain guard and
 * verifyTaskExactChain. Executor identities ARE chain-bound (bootstrap signer
 * digest + explicit chainId) and are presented per chain via taskExactChainBindings.
 */
import { createHash } from 'node:crypto';
import { createTaskExactRuntime } from './task-exact-runtime.mjs';
import { taskExactV2ChainProfile } from '../task-exact-chain-profiles.mjs';
import { freezeTaskExecutorIdentity } from '../task-authorization.mjs';
import { freezeTaskObservationPolicy } from '../../src/agent/receiptObservation.ts';

const refuse = code => { throw Error(code); };
const sha = value => createHash('sha256').update(value).digest('hex');
const plain = value => value && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const ownData = (value, code) => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) refuse(code);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || !Object.hasOwn(descriptors[key], 'value'))) refuse(code);
  return Object.fromEntries(Reflect.ownKeys(descriptors).map(key => [key, descriptors[key].value]));
};
const chainArray = (value, code) => {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) refuse(code);
  const descriptors = Object.getOwnPropertyDescriptors(value), keys = Reflect.ownKeys(descriptors);
  if (keys.length !== value.length + 1 || !Object.hasOwn(descriptors, 'length')) refuse(code);
  for (let index = 0; index < value.length; index++) {
    const key = String(index);
    if (!Object.hasOwn(descriptors, key) || !Object.hasOwn(descriptors[key], 'value')) refuse(code);
  }
  return value;
};
const exactFields = (value, required, optional, code) => {
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' ||
      (!required.includes(key) && !optional.includes(key)) || !Object.hasOwn(descriptors[key], 'value'))) refuse(code);
  if (required.some(key => !Object.hasOwn(descriptors, key))) refuse(code);
};
const portMethod = (value, name, code) => {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) refuse(code);
  const descriptor = Object.getOwnPropertyDescriptor(value, name);
  if (!descriptor || !Object.hasOwn(descriptor, 'value') || typeof descriptor.value !== 'function') refuse(code);
};
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const digestHex = value => typeof value === 'string' && /^0x[0-9a-f]{64}$/.test(value) && !/^0x0+$/.test(value);
const plainJSON = (value, code) => {
  if (value === null || ['string', 'boolean'].includes(typeof value)) return;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return;
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) refuse(code);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !Object.hasOwn(descriptor, 'value') || ['__proto__', 'constructor', 'toJSON'].includes(key)) refuse(code);
    plainJSON(descriptor.value, code);
  }
};
const CHAIN_REQUIRED = ['chainId', 'provider', 'externalSigner', 'signerIdentity', 'maxPriorityFeePerGasWei', 'agentId', 'agentVersion', 'observationPolicy'];
const disabled = () => Object.freeze({ state: 'disabled', code: 'TASK_EXACT_NOT_CONFIGURED', authOptions: Object.freeze({}) });
const chainOf = input => {
  const chainId = input?.task?.policy?.chainId;
  return typeof chainId === 'string' ? chainId : null;
};

export function createTaskExactMultichainRuntime({ store, serverConfiguration = null, now = Date.now, testAuthorization = null,
  testAssetPins = [], testMint721Bindings = [], testNFT721Metadata = null } = {}) {
  if (serverConfiguration === null) return disabled();
  const config = ownData(serverConfiguration, 'TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');

  // Legacy single-chain server capability object: preserve the original runtime
  // exactly, injecting the shared test pins the standard entry computes.
  if (config.chains === undefined) {
    return createTaskExactRuntime({ store, now, testAuthorization, serverConfiguration: {
      ...config,
      testAssetPins: config.testAssetPins ?? testAssetPins,
      testMint721Bindings: config.testMint721Bindings ?? testMint721Bindings,
      testNFT721Metadata: config.testNFT721Metadata ?? testNFT721Metadata,
    } });
  }

  // Fixed multichain bootstrap output (schema/2). The outer object and every
  // chain entry are exact own-data: no extra fields, accessors, symbols or
  // prototype tricks, and enabled:false can never become a configured runtime.
  exactFields(config, ['schema', 'enabled', 'observationPolicy', 'chains'], [], 'TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
  if (config.schema !== '8415-task-exact-runtime/2' || config.enabled !== true) refuse('TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
  const sharedPolicy = freezeTaskObservationPolicy(config.observationPolicy);
  const entries = chainArray(config.chains, 'TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
  if (entries.length < 1) refuse('TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');

  // Capture and fully validate ALL entries before constructing any per-chain
  // runtime, so a late malformed entry never invokes an earlier constructor/port.
  const captured = [], seen = new Set();
  for (let index = 0; index < entries.length; index++) {
    const entry = ownData(entries[index], 'TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    exactFields(entry, CHAIN_REQUIRED, ['plannerFeeRule'], 'TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    if (typeof entry.chainId !== 'string' || taskExactV2ChainProfile(entry.chainId) === null || seen.has(entry.chainId)) refuse('TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    seen.add(entry.chainId);
    const entryPolicy = freezeTaskObservationPolicy(entry.observationPolicy);
    if (entryPolicy.digest !== sharedPolicy.digest) refuse('TASK_EXACT_MULTICHAIN_POLICY_REFUSED');
    portMethod(entry.provider, 'request', 'TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    portMethod(entry.externalSigner, 'signExactTransaction', 'TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    const signer = ownData(entry.signerIdentity, 'TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    exactFields(signer, ['signerId', 'signerVersion', 'implementationDigest'], [], 'TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    if (!identifier(signer.signerId) || !identifier(signer.signerVersion) || !digestHex(signer.implementationDigest)) refuse('TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    if (typeof entry.maxPriorityFeePerGasWei !== 'string' || !/^(0|[1-9][0-9]{0,77})$/.test(entry.maxPriorityFeePerGasWei) ||
        BigInt(entry.maxPriorityFeePerGasWei) >= 1n << 256n) refuse('TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    if (!identifier(entry.agentId) || !identifier(entry.agentVersion)) refuse('TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    if (entry.plannerFeeRule !== undefined && entry.plannerFeeRule !== null) plainJSON(entry.plannerFeeRule, 'TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    captured.push(Object.freeze({ entry, policy: entryPolicy.policy }));
  }

  const perChain = [];
  for (const { entry, policy } of captured) {
    const runtime = createTaskExactRuntime({ store, now, testAuthorization, serverConfiguration: {
      provider: entry.provider, externalSigner: entry.externalSigner, signerIdentity: entry.signerIdentity,
      maxPriorityFeePerGasWei: entry.maxPriorityFeePerGasWei, agentId: entry.agentId, agentVersion: entry.agentVersion,
      observationPolicy: policy, plannerFeeRule: entry.plannerFeeRule ?? null, chainId: entry.chainId,
      testAssetPins, testMint721Bindings, testNFT721Metadata,
    } });
    if (runtime.state !== 'configured') refuse('TASK_EXACT_MULTICHAIN_CONFIG_REFUSED');
    perChain.push(Object.freeze({ chainId: entry.chainId, execution: runtime.authOptions.taskExecution,
      receipt: runtime.authOptions.taskReceipt, executorIdentity: runtime.authOptions.taskExecutorIdentity }));
  }

  // All receipt adapters share the same chain-agnostic verifier identity; refuse
  // any drift rather than silently mixing observation provenance.
  const receiptIdentity = perChain[0].receipt.identity;
  for (const chain of perChain) if (JSON.stringify(chain.receipt.identity) !== JSON.stringify(receiptIdentity)) refuse('TASK_EXACT_MULTICHAIN_RECEIPT_IDENTITY_REFUSED');

  const byChain = new Map(perChain.map(chain => [chain.chainId, chain]));
  const select = input => {
    const chainId = chainOf(input);
    const chain = chainId === null ? undefined : byChain.get(chainId);
    if (chain === undefined) throw Error('TASK_EXACT_CHAIN_NOT_CONFIGURED');
    return chain;
  };
  const routeExecution = method => (input, ...args) => select(input).execution[method](input, ...args);
  const routeReceipt = method => (input, ...args) => select(input).receipt[method](input, ...args);

  // Composition presence marker only. The service selects the per-chain executor
  // by task chain (exactChainBindings); this composite is never stored as a grant
  // executor for a specific chain. Build it before freezing the routed execution.
  const composite = freezeTaskExecutorIdentity({ schema: '8415-task-executor/1', agentId: '8415wallet:exact-multichain', agentVersion: '1',
    adapterId: '8415wallet:external-exact-signer-multichain', adapterVersion: '1',
    implementationDigest: '0x' + sha(JSON.stringify({ observationPolicyDigest: sharedPolicy.digest,
      chains: perChain.map(chain => ({ chainId: chain.chainId, executorDigest: freezeTaskExecutorIdentity(chain.executorIdentity).digest })) })) });

  const taskExecution = Object.freeze({
    identity: composite.identity,
    verify: routeExecution('verify'), send: routeExecution('send'), recover: routeExecution('recover'),
    recoverHistorical: routeExecution('recoverHistorical'),
    ...(perChain.every(chain => typeof chain.execution.plan === 'function') ? { plan: routeExecution('plan') } : {}),
  });
  const taskReceipt = Object.freeze({
    identity: receiptIdentity, observationPolicy: sharedPolicy,
    assessChild: routeReceipt('assessChild'), observe: routeReceipt('observe'),
    observeReplacement: routeReceipt('observeReplacement'), observeMintResult: routeReceipt('observeMintResult'),
    observeHistorical: routeReceipt('observeHistorical'), observeReplacementHistorical: routeReceipt('observeReplacementHistorical'),
    observeMintResultHistorical: routeReceipt('observeMintResultHistorical'),
    verifyMintInventoryRecord: record => select(record?.input).receipt.verifyMintInventoryRecord(record),
  });

  const taskExactChainBindings = Object.freeze(Object.fromEntries(perChain.map(chain => [chain.chainId, Object.freeze({ executorIdentity: chain.executorIdentity })])));

  return Object.freeze({ state: 'configured', code: null,
    chains: Object.freeze(perChain.map(chain => Object.freeze({ chainId: chain.chainId, state: 'configured' }))),
    authOptions: Object.freeze({ taskExecution, taskExecutorIdentity: composite.identity, taskReceipt,
      taskObservationPolicy: sharedPolicy.policy, taskExactChainBindings }) });
}
