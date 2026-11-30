/** Strict authenticated display projection. Quotes never alter native funds or authority. */
import {validateFunds} from './funds-client.mjs';
import {validateMarketQuote,marketAssetKey,indicativeUsdValuation,validateCommodityQuote,validateCommodityReference,commodityReferenceKey,commodityQuoteKey} from './market-valuation.mjs';
const check=ok=>{if(!ok)throw Error('MARKET_RESPONSE_REFUSED');};
const plain=v=>v&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const exact=(v,keys)=>plain(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)&&Object.hasOwn(Object.getOwnPropertyDescriptor(v,k),'value'));
const dense=v=>{if(!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype||Reflect.ownKeys(v).length!==v.length+1)return false;for(let i=0;i<v.length;i++){const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!Object.hasOwn(d,'value'))return false;}return true;};
const id=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
// Detach accepted data from the caller's mutable response without invoking accessors.
const detach=(value,depth=0)=>{
 check(depth<=16);
 if(value===null||typeof value!=='object')return value;
 if(Array.isArray(value)){check(dense(value));return Object.freeze(value.map(item=>detach(item,depth+1)));}
 check(plain(value));
 const out={};
 for(const key of Reflect.ownKeys(value)){const d=Object.getOwnPropertyDescriptor(value,key);check(Object.hasOwn(d,'value'));out[key]=detach(d.value,depth+1);}
 return Object.freeze(out);
};
export function validateMarketRead(value,context,now=Date.now()){
 // Read the schema through its own-data descriptor before any field access so an
 // accessor envelope is refused without executing code.
 check(value&&typeof value==='object'&&!Array.isArray(value));
 const schemaDescriptor=Object.getOwnPropertyDescriptor(value,'schema');
 check(schemaDescriptor&&Object.hasOwn(schemaDescriptor,'value'));
 const extended=schemaDescriptor.value==='8415wallet-market-read/2';
 check(extended||schemaDescriptor.value==='8415wallet-market-read/1');
 const keys=['schema','scope','readId','funds','source','quotes','refresh'];
 check(exact(value,extended?[...keys,'fundsState','commodityCapability','commodities']:keys));
 // Snapshot before the legacy funds decoder can read nested caller objects.
 value=detach(value);
 check(exact(value.scope,['tenant','origin','account','chainId'])&&Object.keys(context.scope).every(k=>value.scope[k]===context.scope[k])&&value.readId===context.readId);
 let funds=null,holdings=[];
 if(extended)check(exact(value.fundsState,['state','code']));
 if(!extended||value.fundsState.state==='ready'){
  funds=validateFunds(value.funds,context,now);
  holdings=funds.currencies.filter(row=>row.state==='ready').map(row=>({asset:{chainId:row.currency.chainId,kind:row.currency.kind,contract:row.currency.contract},
   quantityBaseUnits:row.totalBaseUnits,decimals:row.currency.decimals,observedAt:funds.observedAt,validUntil:funds.validUntil}));
  if(extended)check(value.fundsState.state==='ready'&&value.fundsState.code===null);
 }else{
  check(['unavailable','unconfigured'].includes(value.fundsState.state)&&typeof value.fundsState.code==='string'&&/^FUNDS_[A-Z0-9_]+$/.test(value.fundsState.code)&&value.funds===null);
 }
 check(exact(value.source,['id','revision'])&&id(value.source.id)&&id(value.source.revision));
 const refresh=value.refresh;
 check(exact(refresh,['mechanism','timeoutMs','minimumIntervalMs','nextAttemptAt','state','code','scheduledIntervalMs','backoffMs'])&&
  ['on-demand','scheduled-and-on-demand'].includes(refresh.mechanism)&&
  (refresh.mechanism==='on-demand'?refresh.scheduledIntervalMs===null:Number.isSafeInteger(refresh.scheduledIntervalMs)&&refresh.scheduledIntervalMs>=1000&&refresh.scheduledIntervalMs<=3600000)&&
  Number.isSafeInteger(refresh.backoffMs)&&refresh.backoffMs>=0&&refresh.backoffMs<=86400000&&
  Number.isInteger(refresh.timeoutMs)&&refresh.timeoutMs>=10&&refresh.timeoutMs<=30000&&Number.isInteger(refresh.minimumIntervalMs)&&refresh.minimumIntervalMs>=0&&refresh.minimumIntervalMs<=300000&&
  Number.isSafeInteger(refresh.nextAttemptAt)&&refresh.nextAttemptAt>=0&&['idle','updating','unavailable'].includes(refresh.state)&&
  [null,'MARKET_RATE_LIMITED','MARKET_DISCONNECTED','MARKET_SOURCE_UNAVAILABLE','MARKET_SOURCE_TIMEOUT'].includes(refresh.code));
 check(dense(value.quotes)&&value.quotes.length===holdings.length);
 const quotes=Object.freeze(value.quotes.map((snapshot,index)=>{
  check(exact(snapshot,['sourceId','generation','state','quote','lastSuccessfulRetrieval'])&&snapshot.sourceId===value.source.id&&Number.isSafeInteger(snapshot.generation)&&snapshot.generation>0&&['ready','stale','updating','unavailable'].includes(snapshot.state));
  let quote=null;
  if(snapshot.quote===null)check(snapshot.lastSuccessfulRetrieval===null&&['unavailable','updating'].includes(snapshot.state));
  else{
   quote=validateMarketQuote(snapshot.quote,now);
   check(quote.sourceId===value.source.id&&marketAssetKey(quote.asset)===marketAssetKey(holdings[index].asset)&&snapshot.lastSuccessfulRetrieval===quote.retrievedAt);
   // Token source binding is unchanged; only the separate commodity schema
   // carries explicit accepted-source provenance for historical references.
   if(snapshot.state==='ready')check(quote.sourceId===value.source.id&&quote.validUntil>now);
  }
  return Object.freeze({sourceId:snapshot.sourceId,generation:snapshot.generation,state:snapshot.state,quote,lastSuccessfulRetrieval:snapshot.lastSuccessfulRetrieval});
 }));
 const estimate=funds===null?null:indicativeUsdValuation(holdings,quotes,now);
 const valuation=estimate===null?null:Object.freeze({...estimate,
  coverage:funds.inventoryState==='complete'&&funds.state==='ready'?estimate.coverage:'partial',
  pricedSubtotalMicroUsd:estimate.rows.some(row=>row.state==='priced')?estimate.pricedSubtotalMicroUsd:null,
  holdingsState:funds.inventoryState,unavailableHoldings:funds.currencies.length-holdings.length});
 let commodities=Object.freeze([]);
 if(extended){
  check(exact(value.commodityCapability,['schema','referenceCount'])&&value.commodityCapability.schema==='8415wallet-commodity-capability/1'&&Number.isSafeInteger(value.commodityCapability.referenceCount)&&value.commodityCapability.referenceCount>0&&value.commodityCapability.referenceCount<=256);
  check(dense(value.commodities)&&value.commodities.length===value.commodityCapability.referenceCount);
  const seen=new Set();
  commodities=Object.freeze(value.commodities.map(snapshot=>{
   check(exact(snapshot,['sourceId','revision','generation','state','reference','quote','lastSuccessfulRetrieval'])&&snapshot.sourceId===value.source.id&&snapshot.revision===value.source.revision&&Number.isSafeInteger(snapshot.generation)&&snapshot.generation>0&&['ready','stale','updating','unavailable'].includes(snapshot.state));
   const reference=validateCommodityReference(snapshot.reference);
   const key=commodityReferenceKey(reference);check(!seen.has(key));seen.add(key);
   let quote=null;
   if(snapshot.quote===null)check(snapshot.lastSuccessfulRetrieval===null&&['unavailable','updating'].includes(snapshot.state));
   else{
    quote=validateCommodityQuote(snapshot.quote,now);
    check(commodityQuoteKey(quote)===key&&snapshot.lastSuccessfulRetrieval===quote.retrievedAt);
    // Ready requires the current source/revision and the current reference policy.
    // Historical quotes keep their accepted source and policy explicitly.
    if(snapshot.state==='ready')check(quote.sourceId===value.source.id&&quote.revision===value.source.revision&&quote.updateMode===reference.updateMode&&quote.permittedAgeMs===reference.permittedAgeMs&&now<quote.sampleTime+quote.permittedAgeMs);
   }
   return Object.freeze({sourceId:snapshot.sourceId,revision:snapshot.revision,generation:snapshot.generation,state:snapshot.state,reference,quote,lastSuccessfulRetrieval:snapshot.lastSuccessfulRetrieval});
  }));
 }
 const result={schema:value.schema,scope:value.scope,readId:value.readId,funds,source:value.source,quotes,refresh:value.refresh,valuation};
 if(extended){result.fundsState=value.fundsState;result.commodityCapability=value.commodityCapability;result.commodities=commodities;}
 return Object.freeze(result);
}

