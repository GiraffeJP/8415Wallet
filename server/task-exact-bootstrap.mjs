/** Fixed standard-entry binding: existing pinned HTTPS/mTLS JSON-RPC only.
 * No module-path factories, endpoint discovery, key loading, retries or send fallback.
 */
import { createHash } from 'node:crypto';
import { validateTaskExactConfig } from './task-exact-config.mjs';
import { readTaskListingTLS, createTaskListingTransport } from './task-listing-transport.mjs';
import { createTaskExactSignOnly } from './task-exact-sign-only.mjs';
const READ = ['eth_chainId', 'eth_getTransactionCount', 'eth_getBlockByNumber', 'eth_getCode',
  'eth_call', 'eth_estimateGas', 'eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_blockNumber', 'eth_getBalance'];
const WALLET = ['eth_chainId', 'eth_accounts', 'eth_signTransaction'];
export function createTaskExactRPCPort({ configuration, tls, methods, transport = null }) {
  const allowed = new Set(methods), send = transport ?? createTaskListingTransport({
    url: configuration.url, tls, serverFingerprint256: configuration.tls.serverFingerprint256,
    timeoutMs: configuration.timeoutMs });
  let sequence = 0;
  return Object.freeze({ async request({ method, params = [] }) {
    if (!allowed.has(method) || !Array.isArray(params) || sequence >= Number.MAX_SAFE_INTEGER) throw Error('TASK_EXACT_RPC_METHOD_REFUSED');
    const id = ++sequence;
    const response = await send(configuration.url, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params: structuredClone(params) }) });
    if (response.status !== 200) throw Error('TASK_EXACT_RPC_UNAVAILABLE');
    let body; try { body = await response.json(); } catch { throw Error('TASK_EXACT_RPC_RESPONSE_REFUSED'); }
    if (!body || Array.isArray(body) || body.jsonrpc !== '2.0' || body.id !== id ||
        Object.hasOwn(body, 'error') || !Object.hasOwn(body, 'result') ||
        Object.keys(body).sort().join() !== 'id,jsonrpc,result') throw Error('TASK_EXACT_RPC_RESPONSE_REFUSED');
    return structuredClone(body.result);
  } });
}
// One fixed chain binding. Both endpoints use the same existing private-file
// protections as listing; the signer implementationDigest binds chainId, RPC
// and wallet identity so a wrong chain cannot reuse another chain's authority.
async function bindTaskExactChain(entry, observationPolicy) {
  const rpcTLS = await readTaskListingTLS(entry.rpc.tls); let walletTLS = null;
  try {
    walletTLS = await readTaskListingTLS(entry.wallet.tls);
    const provider = createTaskExactRPCPort({ configuration: entry.rpc, tls: rpcTLS, methods: [...READ, 'eth_sendRawTransaction'] });
    const walletProvider = createTaskExactRPCPort({ configuration: entry.wallet, tls: walletTLS, methods: WALLET });
    const binding = { chainId: entry.chainId, rpc: { url: entry.rpc.url, peer: entry.rpc.tls.serverFingerprint256, timeoutMs: entry.rpc.timeoutMs },
      wallet: { url: entry.wallet.url, peer: entry.wallet.tls.serverFingerprint256, timeoutMs: entry.wallet.timeoutMs }, signer: entry.signerIdentity };
    const signerIdentity = { ...entry.signerIdentity, implementationDigest: '0x' + createHash('sha256').update(JSON.stringify(binding)).digest('hex') };
    return Object.freeze({ provider, externalSigner: createTaskExactSignOnly({ walletProvider }), signerIdentity,
      maxPriorityFeePerGasWei: entry.maxPriorityFeePerGasWei, agentId: entry.agentId, agentVersion: entry.agentVersion,
      observationPolicy, plannerFeeRule: entry.plannerFeeRule });
  } finally { rpcTLS.key.fill(0); walletTLS?.key.fill(0); }
}
export async function bootstrapTaskExactConfiguration(configuration, { v2 = false } = {}) {
  const c = validateTaskExactConfig(configuration, { v2 });
  if (c === null || !c.enabled) return null;
  // Schema/2 composes one fixed binding per explicitly configured chain. There
  // is no endpoint discovery, module-path factory, retry or send fallback.
  if (c.schema === '8415-task-exact-runtime/2') {
    const chains = [];
    for (const entry of c.chains) chains.push(Object.freeze({ chainId: entry.chainId, ...await bindTaskExactChain(entry, c.observationPolicy) }));
    return Object.freeze({ schema: c.schema, enabled: true, observationPolicy: c.observationPolicy, chains: Object.freeze(chains) });
  }
  // Legacy schema/1 keeps the original single-chain return shape (no chainId)
  // so generic callers and the Hoodi path are unchanged.
  return bindTaskExactChain(c, c.observationPolicy);
}


