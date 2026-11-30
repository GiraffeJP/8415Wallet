/** Installed testnet JSON-RPC read port. The endpoint comes only from the
 * root-owned policy; a principal on an unconfigured chain is refused before any
 * network call. No redirect, cookie, write method or unbounded response. */
import {resolveWalletReadProfile,isProfileReadChainId,validateRpcUrl} from './wallet-read-policy.mjs';
const READ_METHODS=new Set(['eth_chainId','eth_getBlockByNumber','eth_getCode','eth_call','eth_getBalance','eth_getLogs']);
const fail=code=>{throw Error('PRINCIPAL_RPC_'+code);};
const check=(ok,code)=>{if(!ok)fail(code);};
const quantity=v=>typeof v==='string'&&/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/.test(v);

async function readBody(response,limit) {
  if(response.body&&typeof response.body.getReader==='function'){
    const reader=response.body.getReader(),chunks=[];let total=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      const bytes=Buffer.from(value);total+=bytes.length;
      if(total>limit){try{await reader.cancel();}catch{}fail('SIZE');}
      chunks.push(bytes);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  check(typeof response.text==='function','ENVELOPE');
  const text=await response.text();
  check(Buffer.byteLength(text)<=limit,'SIZE');
  return text;
}

export function createPrincipalRpcPort({chains,readProfile,fetch:fetchImpl=globalThis.fetch,timeoutMs=8000,maxResponseBytes=262144,now=Date.now}={}) {
  const profile=resolveWalletReadProfile(readProfile);
  check(Array.isArray(chains)&&chains.length>0&&chains.length<=profile.maximumChains&&typeof fetchImpl==='function'&&
    Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=60000&&
    Number.isSafeInteger(maxResponseBytes)&&maxResponseBytes>0&&maxResponseBytes<=4194304&&typeof now==='function','CONFIG');
  const endpoints=new Map();
  for(const item of chains){
    check(item&&typeof item==='object'&&isProfileReadChainId(profile,item.chainId)&&validateRpcUrl(item.rpcUrl)&&!endpoints.has(item.chainId),'CONFIG');
    endpoints.set(item.chainId,item.rpcUrl);
  }
  let counter=0;
  const call=async(url,method,params)=>{
    const id=++counter;check(Number.isSafeInteger(id),'CONFIG');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
    try{
      let response;
      try{
        response=await fetchImpl(url,{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
          referrerPolicy:'no-referrer',signal:controller.signal,
          headers:{'content-type':'application/json',accept:'application/json'},
          body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
      }catch{ fail(controller.signal.aborted?'TIMEOUT':'TRANSPORT'); }
      check(response&&response.ok===true,'HTTP');
      const declared=response.headers&&typeof response.headers.get==='function'?response.headers.get('content-length'):null;
      if(declared!==null&&declared!==undefined)check(/^[0-9]{1,10}$/.test(declared)&&Number(declared)<=maxResponseBytes,'SIZE');
      const text=await readBody(response,maxResponseBytes);
      let payload;try{payload=JSON.parse(text);}catch{fail('ENVELOPE');}
      check(payload&&typeof payload==='object'&&!Array.isArray(payload)&&payload.jsonrpc==='2.0'&&payload.id===id&&
        !Object.hasOwn(payload,'error')&&Object.hasOwn(payload,'result'),'ENVELOPE');
      return payload.result;
    } finally { clearTimeout(timer); }
  };
  return Object.freeze(async function rpcForPrincipal(principal){
    check(principal&&typeof principal==='object'&&typeof principal.account==='string'&&
      /^0x[0-9a-fA-F]{40}$/.test(principal.account)&&!/^0x0{40}$/i.test(principal.account)&&
      typeof principal.chainId==='string'&&/^(0|[1-9][0-9]{0,77})$/.test(principal.chainId),'PRINCIPAL');
    const url=endpoints.get(principal.chainId);
    check(url!==undefined,'CHAIN_SCOPE');
    let verified=null;
    return Object.freeze({async request({method,params}){
      check(READ_METHODS.has(method)&&Array.isArray(params),'METHOD');
      const copied=structuredClone(params);
      return (async()=>{
        if(verified===null)verified=(async()=>{
          const chain=await call(url,'eth_chainId',[]);
          check(quantity(chain)&&BigInt(chain)===BigInt(principal.chainId),'CHAIN');
        })();
        await verified;
        return await call(url,method,copied);
      })();
    }});
  });
}
