/** Authoritative EVM network/capability registry shared by the human asset
 * labels and the server read policy. An entry is configuration vocabulary
 * only: it claims no connected provider, configured RPC, contract conformance,
 * signing authority or accepted operation. Unknown families/chains resolve to
 * an explicit unsupported result, never a fallback. No endpoint or credential
 * lives here; read profiles remain read-only and grant no execution authority. */
export type EvmNativeCurrency = { readonly name: string; readonly symbol: string; readonly decimals: number };
/** Implementation vocabulary only: which source path implements a channel and
 * which asset standards that path parses. Never connected/configured/authorized/
 * accepted flags; installation, policy and owner approval remain separate. */
export type EvmAssetStandard = 'native-ether' | 'ERC-20' | 'ERC-721' | 'ERC-1155';
export type EvmSignSendChannel = 'owner-eip1193-wallet' | 'agent-exact-hoodi-bridge' | 'agent-exact-evm-profile';
export type EvmNetwork = {
  readonly family: 'evm'; readonly key: `evm:${string}`; readonly chainId: string; readonly label: string;
  readonly testnet: boolean; readonly nativeCurrency: EvmNativeCurrency;
  readonly humanProviderOption: boolean; readonly legacyTestnetRead: boolean; readonly productRead: boolean;
  readonly agentExactExecution: boolean;
  readonly readChannel: 'https-json-rpc-read-port';
  readonly signChannels: readonly EvmSignSendChannel[];
  readonly sendChannels: readonly EvmSignSendChannel[];
  readonly assetStandards: readonly EvmAssetStandard[];
  readonly erc8415Projection: 'contract-scoped-erc165'; readonly erc8415Settlement: 'contract-scoped-erc165';
};
const ether = (name: string): EvmNativeCurrency => Object.freeze({ name, symbol: 'ETH', decimals: 18 });
const OWNER_ASSET_STANDARDS: readonly EvmAssetStandard[] = Object.freeze(['native-ether', 'ERC-20', 'ERC-721', 'ERC-1155']);
/** Fixed V2 exact-operation profile vocabulary. These are the ordinary-operation
 * EVM chains the reviewed code can bind through the standard exact entry. This
 * list claims code capability only: it is not an installed endpoint, a connected
 * signer, an authorization or an accepted execution. CONTROL_CHAINS and the
 * Hoodi-only test-mint scopes remain narrower and are owned by taskContract. */
export const AGENT_EXACT_EVM_CHAIN_IDS: readonly string[] = Object.freeze(['1', '8453', '11155111', '84532', '560048']);
const network = (chainId: string, label: string, testnet: boolean, humanProviderOption: boolean,
  legacyTestnetRead: boolean, productRead: boolean, agentExactExecution: boolean, nativeName: string): EvmNetwork => {
  // Source facts: ExternalAssetSession signs/sends only through the owner's
  // EIP-1193 wallet on human chains. The exact agent bridge is implemented for
  // the fixed V2 profile set below; Hoodi additionally retains its legacy bridge
  // channel name. This guard still refuses any chain outside the reviewed set.
  if (agentExactExecution && !AGENT_EXACT_EVM_CHAIN_IDS.includes(chainId)) throw Error('EVM_NETWORK_AGENT_BRIDGE_SCOPE');
  const channels: readonly EvmSignSendChannel[] = Object.freeze([
    ...(humanProviderOption ? ['owner-eip1193-wallet' as const] : []),
    ...(agentExactExecution && chainId === '560048' ? ['agent-exact-hoodi-bridge' as const] : []),
    ...(agentExactExecution ? ['agent-exact-evm-profile' as const] : [])]);
  return Object.freeze({ family: 'evm', key: `evm:${chainId}`, chainId, label, testnet, nativeCurrency: ether(nativeName),
    humanProviderOption, legacyTestnetRead, productRead, agentExactExecution,
    readChannel: 'https-json-rpc-read-port', signChannels: channels, sendChannels: channels,
    assetStandards: humanProviderOption ? OWNER_ASSET_STANDARDS : Object.freeze([]),
    erc8415Projection: 'contract-scoped-erc165', erc8415Settlement: 'contract-scoped-erc165' });
};
export const EVM_NETWORKS: Readonly<Record<string, EvmNetwork>> = Object.freeze({
  '1': network('1', 'Ethereum', false, true, false, true, true, 'Ether'),
  '8453': network('8453', 'Base', false, true, false, true, true, 'Ether'),
  '11155111': network('11155111', 'Sepolia', true, true, true, true, true, 'Sepolia Ether'),
  '84532': network('84532', 'Base Sepolia', true, true, true, true, true, 'Ether'),
  '560048': network('560048', 'Hoodi', true, true, true, true, true, 'Hoodi Ether'),
  '31337': network('31337', 'Local 31337', true, false, true, false, false, 'Ether')
});
export const DEFAULT_EVM_CHAIN_ID = '1';
const ordered = (order: readonly string[], predicate: (n: EvmNetwork) => boolean): readonly string[] => {
  const derived = Object.values(EVM_NETWORKS).filter(predicate).map(value => value.chainId);
  if (order.length !== derived.length || order.some(id => !derived.includes(id))) throw Error('EVM_NETWORK_PROFILE_DRIFT');
  return Object.freeze([...order]);
};
export const LEGACY_TESTNET_READ_CHAIN_IDS = ordered(['560048', '11155111', '84532', '31337'], n => n.legacyTestnetRead);
export const PRODUCT_READ_CHAIN_IDS = ordered(['1', '8453', '11155111', '84532', '560048'], n => n.productRead);
const HUMAN_ORDER = ['1', '8453', '11155111', '84532', '560048'] as const;
export type HumanEvmChainId = typeof HUMAN_ORDER[number];
export const HUMAN_EVM_NETWORK_LABELS: Readonly<Record<HumanEvmChainId, string>> = Object.freeze(
  Object.fromEntries(ordered(HUMAN_ORDER, n => n.humanProviderOption).map(id => {
    const value = evmNetwork(id);
    if (value === null) throw Error('EVM_NETWORK_PROFILE_DRIFT');
    return [id, value.label];
  })) as Record<HumanEvmChainId, string>);
export function evmNetwork(chainId: string): EvmNetwork | null {
  return typeof chainId === 'string' && Object.hasOwn(EVM_NETWORKS, chainId) ? EVM_NETWORKS[chainId] ?? null : null;
}
export type NetworkResolution = { readonly supported: true; readonly network: EvmNetwork } |
  { readonly supported: false; readonly code: 'NETWORK_FAMILY_UNSUPPORTED' | 'NETWORK_CHAIN_UNSUPPORTED' };
export function resolveNetwork(family: string, chainId: string): NetworkResolution {
  if (family !== 'evm') return Object.freeze({ supported: false, code: 'NETWORK_FAMILY_UNSUPPORTED' });
  const found = evmNetwork(chainId);
  return found === null ? Object.freeze({ supported: false, code: 'NETWORK_CHAIN_UNSUPPORTED' }) : Object.freeze({ supported: true, network: found });
}
