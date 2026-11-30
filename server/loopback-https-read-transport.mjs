/** Real built-in-only HTTPS reads through an explicit loopback CONNECT proxy.
 * The proxy never terminates TLS. A documented https.Agent.createConnection
 * override supplies the already verified TLS socket; agent:false is not used. */
import * as nodeHttp from 'node:http';
import * as nodeHttps from 'node:https';
import * as nodeTls from 'node:tls';
import {validateRpcUrl} from './wallet-read-policy.mjs';
const fail=code=>{throw Error('LOOPBACK_HTTPS_READ_'+code);};
const check=(ok,code)=>{if(!ok)fail(code);};
const destination=v=>{check(v!==null&&typeof v==='object'&&!Array.isArray(v),'CONFIG');const p=Object.getPrototypeOf(v);check(p===Object.prototype||p===null,'CONFIG');const k=Reflect.ownKeys(v);check(k.length===2&&k.every(x=>typeof x==='string')&&Object.hasOwn(v,'host')&&Object.hasOwn(v,'port'),'CONFIG');const f=Object.getOwnPropertyDescriptors(v);check(Object.hasOwn(f.host,'value')&&Object.hasOwn(f.port,'value'),'CONFIG');check(f.host.value==='127.0.0.1'&&Number.isSafeInteger(f.port.value)&&f.port.value>0&&f.port.value<=65535,'CONFIG');return Object.freeze({host:f.host.value,port:f.port.value});};
export function createLoopbackHttpsReadTransport({rpcProxy,http=nodeHttp,https=nodeHttps,tls=nodeTls,timeoutMs=8000,maxResponseBytes=4194304,maxRequestBytes=65536}={}){
 const proxy=destination(rpcProxy);
 check(typeof http?.request==='function'&&typeof http?.Agent==='function'&&typeof https?.request==='function'&&typeof https?.Agent==='function'&&typeof tls?.connect==='function','CONFIG');
 check(Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=60000&&Number.isSafeInteger(maxResponseBytes)&&maxResponseBytes>0&&maxResponseBytes<=4194304&&Number.isSafeInteger(maxRequestBytes)&&maxRequestBytes>0&&maxRequestBytes<=65536,'CONFIG');
 return async function(url,input={}){
  check(validateRpcUrl(url),'URL');
  const target=new URL(url),port=target.port===''?'443':target.port,authority=target.hostname+':'+port;
  check(input&&typeof input==='object'&&input.method==='POST'&&(input.body===undefined||typeof input.body==='string'),'REQUEST');
  const body=input.body??'',size=Buffer.byteLength(body);check(size<=maxRequestBytes,'REQUEST_SIZE');
  const signal=input.signal;check(signal===undefined||(signal&&typeof signal.aborted==='boolean'&&typeof signal.addEventListener==='function'&&typeof signal.removeEventListener==='function'),'REQUEST');
  let settled=false,timer,abort,connectReq,raw,secure,request,response,connectAgent,tlsAgent;
  const hooks=[],own=(x,ev,fn)=>{x.on(ev,fn);hooks.push([x,ev,fn]);},guard=fn=>{try{fn();}catch{}};
  const cleanup=()=>{guard(()=>{if(timer)clearTimeout(timer);});guard(()=>{if(signal&&abort)signal.removeEventListener('abort',abort);});for(const [x,ev,fn] of hooks)guard(()=>x.removeListener(ev,fn));for(const x of [request,connectReq,response,secure,raw])guard(()=>x?.destroy?.());guard(()=>tlsAgent?.destroy?.());guard(()=>connectAgent?.destroy?.());};
  return await new Promise((resolve,reject)=>{
   const settle=(e,v)=>{if(settled)return;settled=true;cleanup();e?reject(e):resolve(v);};
   const no=code=>settle(Error('LOOPBACK_HTTPS_READ_'+code));
   try{
   if(signal?.aborted)return no('ABORT');
   abort=()=>no('ABORT');if(signal)signal.addEventListener('abort',abort,{once:true});
   timer=setTimeout(()=>no('TIMEOUT'),timeoutMs);
   connectAgent=new http.Agent({keepAlive:false,maxSockets:1});
   connectReq=http.request({host:proxy.host,port:proxy.port,method:'CONNECT',path:authority,agent:connectAgent,headers:{Host:authority},maxHeaderSize:16384});
   connectReq.on('error',()=>no('CONNECT'));
   connectReq.on('connect',(res,socket,head)=>{
    if(settled){guard(()=>{socket?.on?.('error',()=>{});socket?.destroy?.();});return;}
    try{
    raw=socket;raw.on('error',()=>no('CONNECT'));raw.on('close',()=>{if(!settled)no('CLOSED');});
    if(res.statusCode!==200)return no('CONNECT_STATUS');
    if(head&&head.length>0)return no('CONNECT_HEAD');
    secure=tls.connect({socket:raw,servername:target.hostname,rejectUnauthorized:true,minVersion:'TLSv1.2'});
    secure.on('error',()=>no('TLS'));secure.on('close',()=>{if(!settled)no('CLOSED');});
    own(secure,'secureConnect',()=>{
     if(settled)return;
     try{
     if(secure.authorized!==true)return no('TLS_AUTH');
     tlsAgent=new https.Agent({keepAlive:false,maxSockets:1});
     tlsAgent.createConnection=(options,callback)=>callback(null,secure);
     request=https.request({hostname:target.hostname,port:Number(port),path:target.pathname,method:'POST',agent:tlsAgent,maxHeaderSize:16384,headers:{Host:target.host,'content-type':'application/json',accept:'application/json','content-length':String(size)}},res=>{
      if(settled){guard(()=>{res?.on?.('error',()=>{});res?.destroy?.();});return;}response=res;
      const status=res.statusCode;if(status>=300&&status<400)return no('REDIRECT');
      const declared=res.headers?.['content-length'];
      if(declared!==undefined&&(!/^[0-9]{1,10}$/.test(declared)||Number(declared)>maxResponseBytes))return no('SIZE');
      const chunks=[];let total=0;
      own(res,'data',c=>{if(settled)return;const b=Buffer.from(c);total+=b.length;if(total>maxResponseBytes)return no('SIZE');chunks.push(b);});
      res.on('error',()=>no('RESPONSE'));res.on('aborted',()=>no('TRUNCATED'));res.on('close',()=>{if(!settled)no('CLOSED');});
      own(res,'end',()=>{if(settled)return;if(res.complete===false||(declared!==undefined&&Number(declared)!==total))return no('TRUNCATED');const text=Buffer.concat(chunks).toString('utf8');settle(null,{ok:status>=200&&status<300,headers:{get:n=>{const v=res.headers?.[String(n).toLowerCase()];return v===undefined?null:String(v);}},text:async()=>text,body:null});});
     });
     request.on('error',()=>no('REQUEST'));request.end(body);
     }catch{no('REQUEST');}
    });
    }catch{no('TLS');}
   });
   connectReq.end();
   }catch{no('CONNECT');}
  });
 };
}
