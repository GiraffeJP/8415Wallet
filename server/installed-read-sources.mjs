/** Process-owned composition of installed read sources (legacy testnet default;
 * explicit product EVM read profile optional). Absent
 * policy keeps today's unavailable behaviour. Funds are bound only when both
 * the RPC policy and the principal ledger policy (plus its systemd credential)
 * are installed. Nothing here is reachable from HTTP, config or environment. */
import * as filesystem from 'node:fs';
import * as nodeNet from 'node:net';
import * as nodeTls from 'node:tls';
import * as nodeHttp from 'node:http';
import * as nodeHttps from 'node:https';
import {createLoopbackHttpsReadTransport} from './loopback-https-read-transport.mjs';
import {loadWalletReadSourcesPolicy,loadWalletFundsLedgerPolicy,readLedgerCredential,resolveWalletReadProfile} from './wallet-read-policy.mjs';
import {createPrincipalRpcPort} from './principal-rpc-port.mjs';
import {createMysqlReadPort} from './mysql-read-port.mjs';
import {createPrincipalFundsLedgerReader} from './principal-funds-ledger.mjs';
const fail=code=>{throw Error('INSTALLED_READ_SOURCES_'+code);};
const check=(ok,code)=>{if(!ok)fail(code);};

export function assertInstalledReadInstance({tenant,origin}) {
  check(typeof tenant==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(tenant),'INSTANCE');
  check(typeof origin==='string'&&new URL(origin).origin===origin&&new URL(origin).protocol==='https:','INSTANCE');
}
/** Trusted-code composition over an already normalized read policy; the schema
 * profile must match that policy. Never reachable from HTTP/config/env. */
export function composeInstalledReadSources({tenant,origin,credentialDirectory,readProfile,readPolicy,ledgerConnect,rpcProxy},
  {fs=filesystem,fetch:fetchImpl=globalThis.fetch,net=nodeNet,tls=nodeTls,http=nodeHttp,https=nodeHttps,now=Date.now}={}) {
  const profile=resolveWalletReadProfile(readProfile);
  assertInstalledReadInstance({tenant,origin});
  check(readPolicy!==null&&readPolicy.schema===profile.readSchema,'POLICY');
  let ledgerDestination;
  if(ledgerConnect!==undefined){
    check(ledgerConnect!==null&&typeof ledgerConnect==='object'&&!Array.isArray(ledgerConnect),'LEDGER_CONNECT');
    const proto=Object.getPrototypeOf(ledgerConnect);
    check(proto===Object.prototype||proto===null,'LEDGER_CONNECT');
    check(Reflect.ownKeys(ledgerConnect).length===2&&Object.hasOwn(ledgerConnect,'host')&&Object.hasOwn(ledgerConnect,'port'),'LEDGER_CONNECT');
    const fields=Object.getOwnPropertyDescriptors(ledgerConnect);
    check(Object.hasOwn(fields.host,'value')&&Object.hasOwn(fields.port,'value'),'LEDGER_CONNECT');
    const host=fields.host.value,port=fields.port.value;
    check(host==='127.0.0.1'&&Number.isSafeInteger(port)&&port>0&&port<=65535,'LEDGER_CONNECT');
    ledgerDestination=Object.freeze({host,port});
  }
  let proxyDestination;
  if(rpcProxy!==undefined){
    check(rpcProxy!==null&&typeof rpcProxy==='object'&&!Array.isArray(rpcProxy),'RPC_PROXY');
    const proto=Object.getPrototypeOf(rpcProxy);
    check(proto===Object.prototype||proto===null,'RPC_PROXY');
    check(Reflect.ownKeys(rpcProxy).length===2&&Object.hasOwn(rpcProxy,'host')&&Object.hasOwn(rpcProxy,'port'),'RPC_PROXY');
    const fields=Object.getOwnPropertyDescriptors(rpcProxy);
    check(Object.hasOwn(fields.host,'value')&&Object.hasOwn(fields.port,'value'),'RPC_PROXY');
    const host=fields.host.value,port=fields.port.value;
    check(host==='127.0.0.1'&&Number.isSafeInteger(port)&&port>0&&port<=65535,'RPC_PROXY');
    proxyDestination=Object.freeze({host,port});
  }
  const rpcFetch=proxyDestination===undefined?fetchImpl:createLoopbackHttpsReadTransport({rpcProxy:proxyDestination,http,https,tls,now});
  const sources={rpcForPrincipal:createPrincipalRpcPort({chains:readPolicy.chains,readProfile:profile,fetch:rpcFetch,now})};
  if(readPolicy.nftLogDiscovery!==null)sources.nftLogDiscovery=readPolicy.nftLogDiscovery;
  const ledgerPolicy=loadWalletFundsLedgerPolicy({tenant,readProfile:profile},{fs});
  if(ledgerPolicy!==null){
    check(ledgerPolicy.chains.every(chainId=>readPolicy.chains.some(c=>c.chainId===chainId)),'CHAIN_SCOPE');
    check(credentialDirectory==='/run/credentials/8415wallet-auth-'+tenant+'.service','CREDENTIAL_DIRECTORY');
    const password=readLedgerCredential(fs,credentialDirectory+'/ledger-password');
    const sql=createMysqlReadPort({policy:ledgerPolicy,password,net,tls,connectDestination:ledgerDestination});
    sources.ledgerReader=createPrincipalFundsLedgerReader({sql,chains:ledgerPolicy.chains,readProfile:profile,now});
  }
  return sources;
}
/** Legacy default: exact /1 test-only semantics unless trusted code explicitly
 * passes the product profile. /2 is never inferred here. */
export function loadInstalledReadSources({tenant,origin,credentialDirectory,readProfile},
  {fs=filesystem,fetch:fetchImpl=globalThis.fetch,net=nodeNet,tls=nodeTls,now=Date.now}={}) {
  const profile=resolveWalletReadProfile(readProfile);
  assertInstalledReadInstance({tenant,origin});
  const readPolicy=loadWalletReadSourcesPolicy({tenant,readProfile:profile},{fs});
  if(readPolicy===null)return null;
  return composeInstalledReadSources({tenant,origin,credentialDirectory,readProfile:profile,readPolicy},{fs,fetch:fetchImpl,net,tls,now});
}
