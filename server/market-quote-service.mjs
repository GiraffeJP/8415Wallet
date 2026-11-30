/** Authenticated quotation reads and explicitly configured public-asset refresh. No execution authority. */
import {randomBytes} from 'node:crypto';
import {createMarketQuoteBook,marketAssetKey,validateMarketQuote,createCommodityQuoteBook,commodityReferenceKey,commodityQuoteKey,validateCommodityQuote} from '../web/market-valuation.mjs';
export class MarketQuoteError extends Error {
 constructor(code='MARKET_SOURCE_UNAVAILABLE',status=503){super(code);this.status=status;}
}
const check=(ok,code='MARKET_SOURCE_REFUSED',status=503)=>{if(!ok)throw new MarketQuoteError(code,status);};
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const exact=(value,keys)=>plain(value)&&Reflect.ownKeys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(value,k),'value'));
const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const dense=value=>{if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||Reflect.ownKeys(value).length!==value.length+1)return false;for(let i=0;i<value.length;i++){const d=Object.getOwnPropertyDescriptor(value,String(i));if(!d||!Object.hasOwn(d,'value'))return false;}return true;};
export function createMarketQuoteService({reader=null,funds,origin,tenant,validateSession,now=Date.now,timeoutMs=5000,minimumIntervalMs=1000,timers=globalThis}){
 check(Number.isInteger(timeoutMs)&&timeoutMs>=10&&timeoutMs<=30000&&Number.isInteger(minimumIntervalMs)&&minimumIntervalMs>=0&&minimumIntervalMs<=300000,'MARKET_CONFIG_REFUSED',500);
 check(typeof timers.setTimeout==='function'&&typeof timers.clearTimeout==='function','MARKET_CONFIG_REFUSED',500);
 const setTimer=timers.setTimeout.bind(timers),clearTimer=timers.clearTimeout.bind(timers);
 // Capture own-data configuration before any field read, reader binding or call.
 // Accessor/sparse/unknown declarative capability data is refused here, not executed.
 let source=null,read=null,commodities=null,schedule=null;
 if(reader!==null){
  check(reader&&typeof reader==='object','MARKET_CONFIG_REFUSED',500);
  const descriptors=Object.create(null);
  // Established executable readers can define methods on a class prototype.
  // Capture data descriptors without invoking getters on any defining object.
  for(const key of ['sourceId','revision','readForAssets','commodities','schedule']){
   let object=reader;
   for(let depth=0;object!==null&&depth<32;depth++,object=Object.getPrototypeOf(object)){
    const descriptor=Object.getOwnPropertyDescriptor(object,key);
    if(descriptor){descriptors[key]=descriptor;break;}
   }
  }
  const has=key=>Object.hasOwn(descriptors,key);
  const own=key=>has(key)&&Object.hasOwn(descriptors[key],'value')?descriptors[key].value:undefined;
  for(const key of ['sourceId','revision','readForAssets','commodities','schedule'])if(has(key))check(Object.hasOwn(descriptors[key],'value'),'MARKET_CONFIG_REFUSED',500);
  const sourceId=own('sourceId'),revision=own('revision'),readForAssets=own('readForAssets');
  check(id(sourceId)&&id(revision)&&typeof readForAssets==='function','MARKET_CONFIG_REFUSED',500);
  source=Object.freeze({id:sourceId,revision});
  const commodityInput=has('commodities')?descriptors.commodities.value:null;
  if(commodityInput!==null){
   check(exact(commodityInput,['schema','references'])&&commodityInput.schema==='8415wallet-commodity-capability/1'&&dense(commodityInput.references)&&commodityInput.references.length>0&&commodityInput.references.length<=256,'MARKET_CONFIG_REFUSED',500);
   const seen=new Set();const references=commodityInput.references.map(reference=>{let key;try{key=commodityReferenceKey(reference);}catch{throw new MarketQuoteError('MARKET_CONFIG_REFUSED',500);}check(!seen.has(key),'MARKET_CONFIG_REFUSED',500);seen.add(key);return Object.freeze({...reference});});
   commodities=Object.freeze({schema:commodityInput.schema,references:Object.freeze(references)});
  }
  const configured=has('schedule')?descriptors.schedule.value:null;
  if(configured!==null){
   check(exact(configured,['assets','intervalMs','maximumBackoffMs'])&&dense(configured.assets)&&(configured.assets.length>0||commodities!==null)&&configured.assets.length<=256&&
    Number.isSafeInteger(configured.intervalMs)&&configured.intervalMs>=Math.max(1000,minimumIntervalMs)&&configured.intervalMs<=3600000&&
    Number.isSafeInteger(configured.maximumBackoffMs)&&configured.maximumBackoffMs>=configured.intervalMs&&configured.maximumBackoffMs<=86400000,'MARKET_CONFIG_REFUSED',500);
   const seen=new Set();const assets=configured.assets.map(asset=>{let key;try{key=marketAssetKey(asset);}catch{throw new MarketQuoteError('MARKET_CONFIG_REFUSED',500);}check(!seen.has(key),'MARKET_CONFIG_REFUSED',500);seen.add(key);return Object.freeze({...asset});});
   schedule=Object.freeze({assets:Object.freeze(assets),intervalMs:configured.intervalMs,maximumBackoffMs:configured.maximumBackoffMs});
  }
  read=Function.prototype.bind.call(readForAssets,reader);
 }
 const book=createMarketQuoteBook({now,maxEntries:4096});
 const commodityBook=commodities===null?null:createCommodityQuoteBook({now,maxEntries:4096});
 if(source)book.selectSource(source.id);
 if(source&&commodityBook)commodityBook.selectSource(source);
 let active=null,nextAttemptAt=0,lastFailure=null,failures=0,backoffMs=0,running=false,closed=false,scheduleTimer=null,stopPromise=null;
 const stamp=()=>{const t=now();check(Number.isSafeInteger(t)&&t>=0,'MARKET_CLOCK_REFUSED');return t;};
 const future=delay=>{const value=stamp()+delay;check(Number.isSafeInteger(value),'MARKET_CLOCK_REFUSED');return value;};
 const state=()=>Object.freeze({state:closed?(active?'stopping':'stopped'):running?'running':'disabled',pending:active!==null,
  scheduledIntervalMs:running?schedule.intervalMs:null,backoffMs,nextAttemptAt});
 function refresh(assets,readId){
  if(closed||active||stamp()<nextAttemptAt||(!assets.length&&commodities===null))return null;
  const tokens=new Map(),commodityTokens=new Map();
  try{
   for(const asset of assets){const token=book.begin(asset);if(token)tokens.set(marketAssetKey(asset),token);}
   if(commodities!==null)for(const reference of commodities.references){const token=commodityBook.begin(reference);if(token)commodityTokens.set(commodityReferenceKey(reference),token);}
  }catch(error){for(const token of tokens.values())book.fail(token);for(const token of commodityTokens.values())commodityBook.fail(token);throw error;}
  if(!tokens.size&&!commodityTokens.size)return null;
  const controller=new AbortController(),attempt={tokens,commodityTokens,controller,expired:false};active=attempt;
  nextAttemptAt=future(minimumIntervalMs);
  const fail=(code,retryAfterMs=0)=>{
   lastFailure=code;failures=Math.min(failures+1,20);
   const base=schedule?.intervalMs??Math.max(1000,minimumIntervalMs),maximum=schedule?.maximumBackoffMs??300000;
   backoffMs=Math.min(maximum,base*2**(failures-1));
   if(Number.isSafeInteger(retryAfterMs)&&retryAfterMs>=0&&retryAfterMs<=86400000)backoffMs=Math.max(backoffMs,retryAfterMs);
   for(const token of tokens.values())book.fail(token);
   for(const token of commodityTokens.values())commodityBook.fail(token);
   try{nextAttemptAt=Math.max(nextAttemptAt,future(backoffMs));}
   catch{running=false;lastFailure='MARKET_SOURCE_UNAVAILABLE';nextAttemptAt=Number.MAX_SAFE_INTEGER;}
  };
  const context=Object.freeze({readId,source,assets:Object.freeze(assets.map(asset=>Object.freeze({...asset}))),...(commodities===null?{}:{commodities:commodities.references}),signal:controller.signal});
  const work=Promise.resolve().then(()=>attempt.expired?null:read(context)).then(value=>{
   if(attempt.expired)return;
   check(exact(value,commodities===null?['sourceId','revision','quotes']:['sourceId','revision','quotes','commodities'])&&value.sourceId===source.id&&value.revision===source.revision&&dense(value.quotes)&&value.quotes.length<=assets.length);
   const seen=new Set(),validated=value.quotes.map(input=>{
    const quote=validateMarketQuote(input,stamp()),key=marketAssetKey(quote.asset);
    check(quote.sourceId===source.id&&tokens.has(key)&&!seen.has(key));seen.add(key);return {key,quote};
   });
   const seenCommodities=new Set();let validatedCommodities=[];
   if(commodities!==null){
    check(dense(value.commodities)&&value.commodities.length<=commodities.references.length);
    validatedCommodities=value.commodities.map(input=>{
     const quote=validateCommodityQuote(input,stamp()),key=commodityQuoteKey(quote);
     check(quote.sourceId===source.id&&quote.revision===source.revision&&commodityTokens.has(key)&&!seenCommodities.has(key));seenCommodities.add(key);return {key,quote};
    });
   }
   lastFailure=null;failures=0;backoffMs=0;
   for(const {key,quote}of validated)book.accept(tokens.get(key),quote);
   for(const [key,token]of tokens)if(!seen.has(key))book.fail(token);
   if(commodities!==null){
    for(const {key,quote}of validatedCommodities)commodityBook.accept(commodityTokens.get(key),quote);
    for(const [key,token]of commodityTokens)if(!seenCommodities.has(key))commodityBook.fail(token);
   }
  }).catch(error=>{if(!attempt.expired)fail(['MARKET_RATE_LIMITED','MARKET_DISCONNECTED'].includes(error?.code)?error.code:'MARKET_SOURCE_UNAVAILABLE',error?.retryAfterMs);})
   .finally(()=>{clearTimer(attempt.timer);if(active===attempt)active=null;});
  attempt.work=work;
  const deadline=new Promise(resolve=>{attempt.release=resolve;attempt.timer=setTimer(()=>{
   attempt.expired=true;controller.abort();fail('MARKET_SOURCE_TIMEOUT');resolve();
  },timeoutMs);});
  // Timeout does not release active: no new source call before actual settlement.
  return Promise.race([work,deadline]);
 }
 function arm(delay){
  if(!running||closed)return;
  scheduleTimer=setTimer(()=>{scheduleTimer=null;void tick();},Math.min(Math.max(0,delay),2147483647));scheduleTimer?.unref?.();
 }
 async function tick(){
  if(!running||closed)return;
  try{
   const job=refresh(schedule.assets,randomBytes(16).toString('hex'));if(job)await job;
   if(!running||closed)return;
   arm(Math.max(schedule.intervalMs,backoffMs,nextAttemptAt-stamp()));
  }catch{running=false;lastFailure='MARKET_SOURCE_UNAVAILABLE';}
 }
 function start(){
  check(!closed,'MARKET_SERVICE_STOPPED');
  if(running||read===null||schedule===null)return state();
  stamp();running=true;arm(0);return state();
 }
 function stop(){
  if(stopPromise)return stopPromise;
  closed=true;running=false;if(scheduleTimer!==null)clearTimer(scheduleTimer);scheduleTimer=null;
  const pending=active;
  if(pending){pending.expired=true;pending.controller.abort();clearTimer(pending.timer);for(const token of pending.tokens.values())book.fail(token);for(const token of pending.commodityTokens.values())commodityBook.fail(token);pending.release();}
  // Do not report a drained reader merely because abort was requested.
  stopPromise=Promise.resolve(pending?.work).then(()=>state());return stopPromise;
 }
 return Object.freeze({start,stop,status:state,commoditiesConfigured:commodities!==null,async read(body,session){
  check(!closed,'MARKET_SERVICE_STOPPED');check(exact(body,['readId'])&&typeof body.readId==='string'&&/^[a-f0-9]{32}$/.test(body.readId),'MARKET_REQUEST_REFUSED',400);
  await validateSession(session);check(!closed,'MARKET_SERVICE_STOPPED');check(read!==null,'MARKET_SOURCE_UNBOUND');
  let value=null,fundsState=Object.freeze({state:'unconfigured',code:'FUNDS_NOT_ENABLED'}),assets=[];
  const absorbFunds=()=>{assets=value.currencies.filter(row=>row.state==='ready').map(row=>Object.freeze({chainId:row.currency.chainId,kind:row.currency.kind,contract:row.currency.contract}));fundsState=Object.freeze({state:'ready',code:null});};
  if(commodities===null){
   value=await funds.read(body,session);await validateSession(session);check(!closed,'MARKET_SERVICE_STOPPED');absorbFunds();
  }else if(funds!==null&&funds!==undefined){
   try{value=await funds.read(body,session);await validateSession(session);check(!closed,'MARKET_SERVICE_STOPPED');absorbFunds();}
   catch(error){
    await validateSession(session);check(!closed,'MARKET_SERVICE_STOPPED');
    // FundsError/AuthError carry their code in Error.message, not Error.code.
    const message=error instanceof Error?error.message:null;
    if(typeof message==='string'&&/^AUTH_[A-Z0-9_]+$/.test(message))throw error;
    value=null;
    if(typeof message==='string'&&/^FUNDS_[A-Z0-9_]+$/.test(message))fundsState=Object.freeze({state:message==='FUNDS_NOT_ENABLED'?'unconfigured':'unavailable',code:message});
    else fundsState=Object.freeze({state:'unavailable',code:'FUNDS_UNAVAILABLE'});
   }
  }
  const job=refresh(assets,body.readId);if(job)await job;
  await validateSession(session);check(!closed,'MARKET_SERVICE_STOPPED');
  const scope=value?.scope??Object.freeze({tenant,origin,account:session.account,chainId:session.chainId});
  const quotes=Object.freeze(assets.map(asset=>book.snapshot(asset)));
  const refreshState=Object.freeze({mechanism:running?'scheduled-and-on-demand':'on-demand',timeoutMs,minimumIntervalMs,nextAttemptAt,
   state:active?'updating':lastFailure?'unavailable':'idle',code:lastFailure,scheduledIntervalMs:running?schedule.intervalMs:null,backoffMs});
  if(commodities===null)return Object.freeze({schema:'8415wallet-market-read/1',scope,readId:body.readId,funds:value,source,quotes,refresh:refreshState});
  return Object.freeze({schema:'8415wallet-market-read/2',scope,readId:body.readId,funds:value,fundsState,source,quotes,refresh:refreshState,
   commodityCapability:Object.freeze({schema:commodities.schema,referenceCount:commodities.references.length}),
   commodities:Object.freeze(commodities.references.map(reference=>commodityBook.snapshot(reference)))});
 }});
}
