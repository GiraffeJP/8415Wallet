/** Non-executable deployment contract for the fixed exact JSON-RPC bridge. */
import { isAbsolute, normalize } from 'node:path';
import { taskExactV2ChainProfile, TASK_EXACT_V2_CHAIN_IDS } from './task-exact-chain-profiles.mjs';
const fail = () => { throw Error('TASK_EXACT_DEPLOYMENT_CONFIG_REFUSED'); };
function fields(v, names) {
  if (!v || Object.getPrototypeOf(v) !== Object.prototype) fail();
  const d = Object.getOwnPropertyDescriptors(v);
  if (Reflect.ownKeys(d).length !== names.length || names.some(k => !Object.hasOwn(d, k) || !Object.hasOwn(d[k], 'value'))) fail();
}
const hash = v => typeof v === 'string' && /^0x[0-9a-f]{64}$/.test(v) && !/^0x0+$/.test(v);
const id = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
function endpoint(v) {
  fields(v, ['url', 'timeoutMs', 'tls']);
  let u; try { u = new URL(v.url); } catch { fail(); }
  if (typeof v.url !== 'string' || u.href !== v.url || u.protocol !== 'https:' || u.username || u.password || u.search || u.hash ||
      !Number.isSafeInteger(v.timeoutMs) || v.timeoutMs < 1 || v.timeoutMs > 60000) fail();
  fields(v.tls, ['certFile', 'keyFile', 'caFile', 'serverFingerprint256']);
  if (!['certFile', 'keyFile', 'caFile'].every(k => typeof v.tls[k] === 'string' && isAbsolute(v.tls[k]) &&
      normalize(v.tls[k]) === v.tls[k] && !v.tls[k].includes('\0')) ||
      typeof v.tls.serverFingerprint256 !== 'string' || !/^[a-f0-9]{64}$/.test(v.tls.serverFingerprint256)) fail();
}
// The existing exact planner performs strict rule validation at construction.
// JSON clone refuses functions/accessors before any endpoint or credential use.
const assertJSON = v => {
  if (v === null || ['string', 'boolean'].includes(typeof v)) return;
  if (typeof v === 'number' && Number.isSafeInteger(v)) return;
  if (!v || Object.getPrototypeOf(v) !== Object.prototype) fail();
  for (const key of Reflect.ownKeys(v)) {
    const d = Object.getOwnPropertyDescriptor(v, key);
    if (typeof key !== 'string' || !Object.hasOwn(d, 'value') || ['__proto__', 'constructor', 'toJSON'].includes(key)) fail();
    assertJSON(d.value);
  }
};
function observationPolicy(v) {
  fields(v, ['minimumConfirmations']);
  if (typeof v.minimumConfirmations !== 'string' ||
      !/^[1-9][0-9]{0,3}$/.test(v.minimumConfirmations) ||
      Number(v.minimumConfirmations) > 1024) fail();
}
// Shared per-chain binding checks. Identical to the legacy schema/1 checks so a
// profile chain is held to the same HTTPS/mTLS, identity, priority and fee-rule
// contract; only the accepted chainId set differs by explicit schema version.
function chainBinding(v) {
  endpoint(v.rpc); endpoint(v.wallet);
  fields(v.signerIdentity, ['signerId', 'signerVersion', 'implementationDigest']);
  if (!id(v.signerIdentity.signerId) || !id(v.signerIdentity.signerVersion) || !hash(v.signerIdentity.implementationDigest) ||
      !id(v.agentId) || !id(v.agentVersion) || typeof v.maxPriorityFeePerGasWei !== 'string' ||
      !/^(0|[1-9][0-9]{0,77})$/.test(v.maxPriorityFeePerGasWei) || BigInt(v.maxPriorityFeePerGasWei) >= 1n << 256n) fail();
  assertJSON(v.plannerFeeRule);
}
function ownData(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) fail();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || !Object.hasOwn(descriptors[key], 'value'))) fail();
  return Object.fromEntries(Reflect.ownKeys(descriptors).map(key => [key, descriptors[key].value]));
}
function chainArray(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) fail();
  const descriptors = Object.getOwnPropertyDescriptors(value), keys = Reflect.ownKeys(descriptors);
  if (keys.length !== value.length + 1 || !Object.hasOwn(descriptors, 'length')) fail();
  for (let index = 0; index < value.length; index++) {
    const key = String(index);
    if (!Object.hasOwn(descriptors, key) || !Object.hasOwn(descriptors[key], 'value')) fail();
  }
  return value;
}
export function validateTaskExactConfig(value, { v2 = false } = {}) {
  if (value === null || value === undefined) return null;
  const data = ownData(value);
  if (data.enabled === false) {
    fields(value, ['schema', 'enabled']);
    if (data.schema !== '8415-task-exact-runtime/1' && !(v2 && data.schema === '8415-task-exact-runtime/2')) fail();
    return { schema: data.schema, enabled: false };
  }
  // Schema/2 is the fixed V2 multichain profile: one shared observation policy
  // and 1..5 explicitly configured, unique supported EVM ordinary-operation
  // chains. It does not widen CONTROL_CHAINS or the Hoodi-only test-mint scope.
  if (v2 && data.schema === '8415-task-exact-runtime/2') {
    fields(value, ['schema', 'enabled', 'observationPolicy', 'chains']);
    if (data.enabled !== true) fail();
    observationPolicy(data.observationPolicy);
    const chains = chainArray(data.chains);
    if (chains.length < 1 || chains.length > TASK_EXACT_V2_CHAIN_IDS.length) fail();
    const seen = new Set();
    for (let index = 0; index < chains.length; index++) {
      const entry = ownData(chains[index]);
      fields(chains[index], ['chainId', 'rpc', 'wallet', 'signerIdentity', 'maxPriorityFeePerGasWei', 'agentId', 'agentVersion', 'plannerFeeRule']);
      if (typeof entry.chainId !== 'string' || taskExactV2ChainProfile(entry.chainId) === null || seen.has(entry.chainId)) fail();
      seen.add(entry.chainId);
      chainBinding(entry);
    }
    return structuredClone(data);
  }
  // Legacy schema/1 remains Hoodi-only and byte-for-byte compatible.
  fields(value, ['schema', 'enabled', 'chainId', 'rpc', 'wallet', 'signerIdentity',
    'maxPriorityFeePerGasWei', 'agentId', 'agentVersion', 'observationPolicy', 'plannerFeeRule']);
  if (data.schema !== '8415-task-exact-runtime/1' || data.enabled !== true || data.chainId !== '560048') fail();
  chainBinding(data);
  observationPolicy(data.observationPolicy);
  return structuredClone(data);
}

