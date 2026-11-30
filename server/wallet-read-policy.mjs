/** Root-owned installed read-source policy for testnet reads. HTTP fields, UI
 * flags and copied JSON never create this capability. No password is accepted
 * here: the ledger credential is a separate systemd credential file. */
import * as filesystem from 'node:fs';
import {dirname} from 'node:path';
import {LEGACY_TESTNET_READ_CHAIN_IDS,PRODUCT_READ_CHAIN_IDS,evmNetwork} from '../src/network/evmNetworks.ts';

export const WALLET_READ_TESTNET_CHAIN_IDS = LEGACY_TESTNET_READ_CHAIN_IDS;
/** Process-owned read profiles, identity-checked below; never HTTP/config input.
 * A read profile is read-only vocabulary: no signing, broadcast or real-asset
 * authority. Legacy /1 schemas keep exact testnet-only semantics; the product
 * profile uses additive /2 schemas and never migrates an existing /1 file. */
export const LEGACY_TESTNET_READ_PROFILE = Object.freeze({id:'legacy-testnet-read/1',authority:'read-only',
  readSchema:'8415wallet-wallet-read-sources/1',ledgerSchema:'8415wallet-wallet-funds-ledger/1',
  chainIds:LEGACY_TESTNET_READ_CHAIN_IDS,maximumChains:LEGACY_TESTNET_READ_CHAIN_IDS.length});
export const PRODUCT_EVM_READ_PROFILE = Object.freeze({id:'product-evm-read/1',authority:'read-only',
  readSchema:'8415wallet-wallet-read-sources/2',ledgerSchema:'8415wallet-wallet-funds-ledger/2',
  chainIds:PRODUCT_READ_CHAIN_IDS,maximumChains:PRODUCT_READ_CHAIN_IDS.length});
export function resolveWalletReadProfile(value){
  if(value===undefined||value===LEGACY_TESTNET_READ_PROFILE)return LEGACY_TESTNET_READ_PROFILE;
  if(value===PRODUCT_EVM_READ_PROFILE)return PRODUCT_EVM_READ_PROFILE;
  fail('READ_PROFILE');
}
export function isProfileReadChainId(profile,value){ return profile.chainIds.includes(value)&&evmNetwork(value)!==null; }
const POLICY_LIMIT = 65536;
const fail = code => { throw Error('WALLET_READ_POLICY_'+code); };
const check = (ok,code) => { if(!ok) fail(code); };
const exact = (v,keys) => v!==null && typeof v==='object' && !Array.isArray(v) &&
  Reflect.ownKeys(v).every(k=>typeof k==='string') &&
  Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
const address = v => typeof v==='string' && /^0x[0-9a-f]{40}$/.test(v) && !/^0x0{40}$/.test(v);
const quantity = v => typeof v==='string' && /^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/.test(v);
const identifier = v => typeof v==='string' && /^[A-Za-z0-9_]{1,64}$/.test(v);
const digest = v => typeof v==='string' && /^[a-f0-9]{64}$/.test(v);

/** DNS name only: no address literal, no credential, no trailing dot. */
export function isReadPolicyHostName(value) {
  if(typeof value!=='string'||value.length===0||value.length>253||value.includes('..')) return false;
  const labels=value.split('.');
  if(labels.length<2) return false;
  return labels.every(l=>l.length>0&&l.length<=63&&/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(l)) &&
    !labels.every(l=>/^[0-9]+$/.test(l));
}
export function isTestnetReadChainId(value){ return WALLET_READ_TESTNET_CHAIN_IDS.includes(value); }
export function validateRpcUrl(value) {
  if(typeof value!=='string'||value.length===0||value.length>512) return false;
  let url; try{ url=new URL(value); }catch{ return false; }
  return url.protocol==='https:' && url.username==='' && url.password==='' &&
    url.search==='' && url.hash==='' && url.href===value && isReadPolicyHostName(url.hostname);
}

/** Same strict pattern as the installed test-owner authority policy. */
export function readPolicyFile(fs,path) {
  for(let parent=dirname(path);;parent=dirname(parent)){
    const s=fs.lstatSync(parent);
    check(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===0&&s.gid===0&&!(s.mode&0o022)&&fs.realpathSync(parent)===parent,'DIRECTORY');
    if(parent===dirname(parent))break;
  }
  const fd=fs.openSync(path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
    const s=fs.fstatSync(fd);
    check(s.isFile()&&!s.isSymbolicLink()&&s.uid===0&&s.gid===0&&s.nlink===1&&(s.mode&0o7777)===0o400&&s.size>0&&s.size<=POLICY_LIMIT,'FILE');
    const text=fs.readFileSync(fd,'utf8');
    try{ return JSON.parse(text); }catch{ fail('POLICY'); }
  } finally { fs.closeSync(fd); }
}
const tenantCheck = tenant => check(typeof tenant==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(tenant),'INSTANCE');
const policyPath = (tenant,leaf) => '/etc/8415wallet-auth-'+tenant+'/'+leaf;

/** Read the protected root document once; absence stays null. */
export function readWalletReadSourcesDocument({tenant},{fs=filesystem}={}) {
  tenantCheck(tenant);
  try{ return readPolicyFile(fs,policyPath(tenant,'wallet-read-sources.json')); }
  catch(error){ if(error.code==='ENOENT') return null; throw error; }
}
/** Trusted selection over the already-read bytes: only the two known schema
 * profiles exist. Unknown/damaged schemas fail; no fallback, no migration. */
export function selectWalletReadSchemaProfile(raw) {
  check(raw!==null&&typeof raw==='object'&&!Array.isArray(raw),'POLICY');
  if(raw.schema===LEGACY_TESTNET_READ_PROFILE.readSchema)return LEGACY_TESTNET_READ_PROFILE;
  if(raw.schema===PRODUCT_EVM_READ_PROFILE.readSchema)return PRODUCT_EVM_READ_PROFILE;
  fail('POLICY');
}
/** Strict source codec over the same document; never re-reads the file. */
export function normalizeWalletReadSourcesPolicy(raw,readProfile) {
  const profile=resolveWalletReadProfile(readProfile);
  check(exact(raw,['schema','chains'])||exact(raw,['schema','chains','nftLogDiscovery']),'POLICY');
  check(raw.schema===profile.readSchema,'POLICY');
  check(Array.isArray(raw.chains)&&raw.chains.length>0&&raw.chains.length<=profile.maximumChains,'CHAINS');
  const chains=[],seen=new Set();
  for(const item of raw.chains){
    check(exact(item,['chainId','rpcUrl'])&&isProfileReadChainId(profile,item.chainId)&&validateRpcUrl(item.rpcUrl)&&!seen.has(item.chainId),'CHAINS');
    seen.add(item.chainId); chains.push(Object.freeze({chainId:item.chainId,rpcUrl:item.rpcUrl}));
  }
  let nftLogDiscovery=null;
  if(Object.hasOwn(raw,'nftLogDiscovery')&&raw.nftLogDiscovery!==null){
    const d=raw.nftLogDiscovery;
    check(exact(d,['contracts','fromBlock'])&&Array.isArray(d.contracts)&&d.contracts.length>0&&d.contracts.length<=64&&
      d.contracts.every(address)&&new Set(d.contracts).size===d.contracts.length&&quantity(d.fromBlock),'NFT_DISCOVERY');
    nftLogDiscovery=Object.freeze({contracts:Object.freeze([...d.contracts]),fromBlock:d.fromBlock});
  }
  return Object.freeze({schema:raw.schema,chains:Object.freeze(chains),nftLogDiscovery});
}
export function loadWalletReadSourcesPolicy({tenant,readProfile},{fs=filesystem}={}) {
  tenantCheck(tenant);
  const profile=resolveWalletReadProfile(readProfile);
  const raw=readWalletReadSourcesDocument({tenant},{fs});
  if(raw===null)return null;
  return normalizeWalletReadSourcesPolicy(raw,profile);
}

export function loadWalletFundsLedgerPolicy({tenant,readProfile},{fs=filesystem}={}) {
  tenantCheck(tenant);
  const profile=resolveWalletReadProfile(readProfile);
  let raw; try{ raw=readPolicyFile(fs,policyPath(tenant,'wallet-funds-ledger.json')); }
  catch(error){ if(error.code==='ENOENT') return null; throw error; }
  check(exact(raw,['schema','host','port','database','user','tlsCaSha256','chains']),'POLICY');
  check(raw.schema===profile.ledgerSchema,'POLICY');
  check(isReadPolicyHostName(raw.host),'HOST');
  check(Number.isSafeInteger(raw.port)&&raw.port>0&&raw.port<=65535,'PORT');
  check(identifier(raw.database)&&identifier(raw.user),'IDENTITY');
  check(digest(raw.tlsCaSha256),'TLS_PIN');
  check(Array.isArray(raw.chains)&&raw.chains.length>0&&raw.chains.length<=profile.maximumChains&&
    raw.chains.every(id=>isProfileReadChainId(profile,id))&&new Set(raw.chains).size===raw.chains.length,'CHAINS');
  return Object.freeze({schema:raw.schema,host:raw.host,port:raw.port,database:raw.database,user:raw.user,
    tlsCaSha256:raw.tlsCaSha256,chains:Object.freeze([...raw.chains])});
}

/** Protected loopback socket destination for the installed ledger. policy.host
 * remains optional SNI metadata; database/user/CA-pin/password identity is
 * unchanged. Absence stays null; unknown schema/keys/host/port fail closed. */
export function loadWalletLedgerConnect({tenant},{fs=filesystem}={}) {
  tenantCheck(tenant);
  let raw; try{ raw=readPolicyFile(fs,policyPath(tenant,'wallet-read-transport.json')); }
  catch(error){ if(error.code==='ENOENT') return null; throw error; }
  check(exact(raw,['schema','ledgerConnect']),'POLICY');
  check(raw.schema==='8415wallet-wallet-read-transport/1','POLICY');
  const d=raw.ledgerConnect;
  check(exact(d,['host','port'])&&d.host==='127.0.0.1'&&
    Number.isSafeInteger(d.port)&&d.port>0&&d.port<=65535,'LEDGER_CONNECT');
  return Object.freeze({host:d.host,port:d.port});
}

const transportLoopback=(d,code)=>{
  check(d!==null&&typeof d==='object'&&!Array.isArray(d),code);
  const proto=Object.getPrototypeOf(d);
  check(proto===Object.prototype||proto===null,code);
  const keys=Reflect.ownKeys(d);
  check(keys.length===2&&keys.every(k=>typeof k==='string')&&Object.hasOwn(d,'host')&&Object.hasOwn(d,'port'),code);
  const f=Object.getOwnPropertyDescriptors(d);
  check(Object.hasOwn(f.host,'value')&&Object.hasOwn(f.port,'value'),code);
  check(f.host.value==='127.0.0.1'&&Number.isSafeInteger(f.port.value)&&f.port.value>0&&f.port.value<=65535,code);
  return Object.freeze({host:f.host.value,port:f.port.value});
};
/** Additive transport codec over the same protected file. /1 keeps exact
 * ledger-only semantics; /2 adds a required loopback rpcProxy. The legacy
 * exported wrapper above remains /1-only. */
export function loadWalletReadTransport({tenant},{fs=filesystem}={}) {
  tenantCheck(tenant);
  let raw;try{raw=readPolicyFile(fs,policyPath(tenant,'wallet-read-transport.json'));}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
  if(exact(raw,['schema','ledgerConnect'])&&raw.schema==='8415wallet-wallet-read-transport/1')
    return Object.freeze({schema:raw.schema,ledgerConnect:transportLoopback(raw.ledgerConnect,'LEDGER_CONNECT'),rpcProxy:null});
  if(exact(raw,['schema','ledgerConnect','rpcProxy'])&&raw.schema==='8415wallet-wallet-read-transport/2')
    return Object.freeze({schema:raw.schema,ledgerConnect:raw.ledgerConnect===null?null:transportLoopback(raw.ledgerConnect,'LEDGER_CONNECT'),rpcProxy:transportLoopback(raw.rpcProxy,'RPC_PROXY')});
  fail('POLICY');
}

/** The only ledger credential source. Never config, never environment. */
export function readLedgerCredential(fs,path) {
  try { return readLedgerCredentialChecked(fs,path); }
  catch(error){ if(/^WALLET_READ_POLICY_/.test(error?.message??''))throw error; fail('CREDENTIAL_UNAVAILABLE'); }
}
function readLedgerCredentialChecked(fs,path) {
  for(let parent=dirname(path);;parent=dirname(parent)){
    const s=fs.lstatSync(parent);
    const leaf=parent===dirname(path);
    check(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===0&&s.gid===0&&!(s.mode&(leaf?0o7077:0o022))&&fs.realpathSync(parent)===parent,'CREDENTIAL_DIRECTORY');
    if(parent===dirname(parent))break;
  }
  const fd=fs.openSync(path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
    const s=fs.fstatSync(fd);
    check(s.isFile()&&!s.isSymbolicLink()&&s.uid===0&&s.gid===0&&s.nlink===1&&!(s.mode&0o7077)&&s.size>0&&s.size<=256,'CREDENTIAL_FILE');
    let bytes=Buffer.from(fs.readFileSync(fd));
    if(bytes.length>1&&bytes[bytes.length-1]===10) bytes=bytes.subarray(0,bytes.length-1);
    check(bytes.length>0&&bytes.every(b=>b>=0x21&&b<=0x7e),'CREDENTIAL_FILE');
    return bytes;
  } finally { fs.closeSync(fd); }
}
