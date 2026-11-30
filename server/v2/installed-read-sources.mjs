/** Fixed V2-owned installed read loader. Reads the protected root read policy
 * once, selects ONLY the known /1 or /2 schema profile from those same bytes,
 * validates through the strict source codec and composes the matching ledger
 * profile. Absence stays null/unavailable. No HTTP/env profile flag, caller
 * profile, module/source path, credential fallback or approval/receipt file. */
import * as filesystem from 'node:fs';
import * as nodeNet from 'node:net';
import * as nodeTls from 'node:tls';
import * as nodeHttp from 'node:http';
import * as nodeHttps from 'node:https';
import {readWalletReadSourcesDocument,selectWalletReadSchemaProfile,normalizeWalletReadSourcesPolicy,loadWalletReadTransport} from '../wallet-read-policy.mjs';
import {assertInstalledReadInstance,composeInstalledReadSources} from '../installed-read-sources.mjs';

export function loadV2InstalledReadSources({tenant,origin,credentialDirectory},
  {fs=filesystem,fetch=globalThis.fetch,net=nodeNet,tls=nodeTls,http=nodeHttp,https=nodeHttps,now=Date.now}={}) {
  assertInstalledReadInstance({tenant,origin});
  const raw=readWalletReadSourcesDocument({tenant},{fs});
  if(raw===null)return null;
  const readProfile=selectWalletReadSchemaProfile(raw);
  const readPolicy=normalizeWalletReadSourcesPolicy(raw,readProfile);
  const transport=loadWalletReadTransport({tenant},{fs});
  return composeInstalledReadSources({tenant,origin,credentialDirectory,readProfile,readPolicy,ledgerConnect:transport?.ledgerConnect??undefined,rpcProxy:transport?.rpcProxy??undefined},{fs,fetch,net,tls,http,https,now});
}
