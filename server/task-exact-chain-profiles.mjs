/** Fixed V2 exact-operation chain profiles. Configuration vocabulary only.
 *
 * A profile names a supported EVM ordinary-operation chain that the reviewed
 * code can bind through the standard exact entry. It claims NO installed
 * endpoint, connected signer, authorization or accepted execution. The chain
 * set/labels come from the one authoritative shared registry; the server adds
 * the Hoodi genesis pin. Genesis pins for the other supported networks are null
 * (chain identity is enforced by eth_chainId at every existing boundary). No
 * stronger genesis claim is made for those chains; nothing here invents a pin,
 * tenant, address or endpoint.
 *
 * CONTROL_CHAINS and the Hoodi-only test-mint scopes remain narrower and are
 * owned by src/agent/taskContract.ts; this module does not widen them.
 */
import { AGENT_EXACT_EVM_CHAIN_IDS, evmNetwork } from '../src/network/evmNetworks.ts';
import { HOODI_GENESIS } from './task-exact-chain-state.mjs';

const profiles = {};
for (const chainId of AGENT_EXACT_EVM_CHAIN_IDS) {
  const network = evmNetwork(chainId);
  if (network === null || network.family !== 'evm') throw Error('TASK_EXACT_PROFILE_REGISTRY_REFUSED');
  profiles[chainId] = Object.freeze({
    chainId,
    label: network.label,
    testnet: network.testnet,
    genesisHash: chainId === '560048' ? HOODI_GENESIS : null,
  });
}
export const TASK_EXACT_V2_CHAIN_PROFILES = Object.freeze(profiles);
export const TASK_EXACT_V2_CHAIN_IDS = Object.freeze([...AGENT_EXACT_EVM_CHAIN_IDS]);
export function taskExactV2ChainProfile(chainId) {
  return typeof chainId === 'string' && Object.hasOwn(TASK_EXACT_V2_CHAIN_PROFILES, chainId)
    ? TASK_EXACT_V2_CHAIN_PROFILES[chainId] : null;
}
