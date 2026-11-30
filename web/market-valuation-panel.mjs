/** Read-only, same-session indicative display. No provider selection or execution controls. */
import {fundsDisplayAmount} from './funds-panel.mjs';
import {MARKET_TEXT} from './locales/market-valuation.mjs';
import {attachAutoRefresh} from './panel-auto-refresh.mjs';
function usd(value){
 // A valuation multiplies two valid uint256 quantities and sums holdings;
 // it is a display integer, not a native uint256 balance or spending amount.
 if(typeof value!=='string'||!/^(0|[1-9][0-9]{0,163})$/.test(value))throw Error('MARKET_DISPLAY_REFUSED');
 const amount=BigInt(value);return (amount/1000000n).toString()+'.'+(amount%1000000n).toString().padStart(6,'0');
}
function scaled(value,decimals){
 if(typeof value!=='string'||!/^(0|[1-9][0-9]{0,163})$/.test(value)||!Number.isInteger(decimals)||decimals<0||decimals>36)throw Error('MARKET_DISPLAY_REFUSED');
 const amount=BigInt(value),scale=10n**BigInt(decimals);return (amount/scale).toString()+(decimals===0?'':'.'+(amount%scale).toString().padStart(decimals,'0'));
}
export function mountMarketValuationPanel({document,root,login,clientFor,available,locale=()=>document.documentElement.lang,now=Date.now,window=globalThis}){
 if(!root)return null;
 const section=document.createElement('section');section.className='card market-valuation-panel';section.setAttribute('data-page','overview');
 const heading=document.createElement('h2'),load=document.createElement('button'),cancel=document.createElement('button'),status=document.createElement('p'),metadata=document.createElement('div'),output=document.createElement('div'),references=document.createElement('div'),note=document.createElement('p');
 const reason=document.createElement('p');reason.id='market-valuation-load-reason';load.type=cancel.type='button';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 section.append(heading,load,reason,cancel,status,metadata,output,references,note);root.append(section);
 let page=window.history?.state?.walletPage??'overview',epoch=0,pending=false,error=false,retainedToken=false,snapshot=null,refreshStatus=null,visibleAt=null,controller=null,timer=null;
 const words=()=>MARKET_TEXT[locale()]??MARKET_TEXT.en;
 const usable=()=>{try{login.assert();return available()===true&&clientFor()!==null&&page==='overview'&&document.visibilityState!=='hidden';}catch{return false;}};
 const append=(parent,tag,text)=>{const node=document.createElement(tag);node.textContent=text;parent.append(node);};
 const timestamp=value=>Number.isSafeInteger(value)?new Date(value).toISOString():words().unavailable;
 const identity=source=>source.id+' / '+source.revision;
 function clear(){epoch++;controller?.abort();controller=null;pending=false;error=false;retainedToken=false;snapshot=null;refreshStatus=null;visibleAt=null;if(timer!==null)window.clearTimeout(timer);timer=null;draw();}
 function tokenExpiration(){if(!snapshot)return null;const times=[];if(snapshot.funds)times.push(snapshot.funds.validUntil);if(snapshot.valuation)for(const row of snapshot.valuation.rows)if(row.valueMicroUsd!==null&&row.quote)times.push(row.quote.validUntil);return times.length?Math.min(...times):null;}
 function expiration(){if(!snapshot)return null;const token=tokenExpiration(),times=token===null?[]:[token];if(snapshot.commodities)for(const entry of snapshot.commodities)if(entry.quote)times.push(entry.quote.sampleTime+entry.quote.permittedAgeMs);const future=times.filter(time=>time>now());return future.length?Math.min(...future):null;}
 function schedule(){if(timer!==null)window.clearTimeout(timer);timer=null;const expiry=expiration();if(expiry!==null&&expiry>now())timer=window.setTimeout(()=>{timer=null;draw();schedule();},Math.min(expiry-now(),2147483647));}
 function draw(){
  const text=words(),expiry=tokenExpiration(),expired=snapshot!==null&&expiry!==null&&expiry<=now(),historical=pending||error||expired||retainedToken;
  section.hidden=page!=='overview';heading.textContent=text.title;load.textContent=text.load;cancel.textContent=text.cancel;note.textContent=text.note;
  load.disabled=pending||!usable();cancel.hidden=!pending;cancel.disabled=!pending;
  let loggedIn=true;try{login.assert();}catch{loggedIn=false;}
  const reasonText=pending?text.reasonPending:!loggedIn?text.reasonSignedOut:text.reasonUnavailable;
  reason.textContent=load.disabled?reasonText:'';reason.hidden=!load.disabled;
  if(load.disabled)load.setAttribute('aria-describedby',reason.id);else load.removeAttribute?.('aria-describedby');
  const valuation=snapshot?.valuation??null,commodityRows=snapshot?.commodities??[];
  status.textContent=pending?text.loading:!available()?text.unbound:!snapshot?error?text.failed:text.unavailable:historical?text.historical:valuation?(valuation.coverage==='complete'?text.ready:text.partial):commodityRows.length?text.commodityReferences:text.unavailable;
  metadata.replaceChildren();output.replaceChildren();references.replaceChildren();if(!snapshot)return;
  append(metadata,'p',text.account+': '+snapshot.scope.account+' · chainId '+snapshot.scope.chainId);
  append(metadata,'p',text.source+': '+identity(snapshot.source));
  append(metadata,'p',text.balanceTime+': '+(snapshot.funds?timestamp(snapshot.funds.observedAt):text.unavailable));
  append(metadata,'p',text.visibleTime+': '+timestamp(visibleAt));append(metadata,'p',refreshStatus.mechanism==='scheduled-and-on-demand'?
   text.scheduled+': '+refreshStatus.scheduledIntervalMs+' ms; '+text.backoff+': '+refreshStatus.backoffMs+' ms':text.refresh);
  if(historical)append(metadata,'p',text.historical);
  if(snapshot.valuation){
   append(output,'p',(snapshot.valuation.coverage==='complete'?text.estimate:text.subtotal)+': '+
    (snapshot.valuation.pricedSubtotalMicroUsd===null?text.unavailable:'USD '+usd(snapshot.valuation.pricedSubtotalMicroUsd)));
   append(output,'p',text.coverage+': '+snapshot.valuation.rows.filter(row=>row.valueMicroUsd!==null).length+'/'+snapshot.valuation.rows.length+'; '+text.unavailableHoldings+': '+snapshot.valuation.unavailableHoldings);
   append(output,'p',text.rounding);
   for(const row of snapshot.valuation.rows){
    const card=document.createElement('article');card.className='funds-currency';
    append(card,'h3','chainId '+row.asset.chainId+' / '+(row.asset.kind==='native'?'native':row.asset.contract));
    append(card,'p',text.quantity+': '+fundsDisplayAmount(row.quantityBaseUnits,row.decimals));
    append(card,'p',text.value+': '+(row.valueMicroUsd===null?text.unavailable:'USD '+usd(row.valueMicroUsd)));
    if(row.quote){append(card,'p',text.instrument+': '+row.quote.instrumentId+' / '+row.quote.market);
     append(card,'p',text.quoteTime+': '+timestamp(row.quote.quoteTime));append(card,'p',text.retrievalTime+': '+timestamp(row.quote.retrievedAt));
     append(card,'p',text.validUntil+': '+timestamp(row.quote.validUntil));}
    output.append(card);
   }
  }
  if(snapshot.commodities?.length){
   append(references,'h3',text.commodityTitle);append(references,'p',text.commodityNote);
   for(const entry of snapshot.commodities){
    const card=document.createElement('article');card.className='funds-currency market-commodity-reference';
    const reference=entry.reference,quote=entry.quote;
    append(card,'h3',text.commodity+': '+reference.commodity);
    append(card,'p',text.instrument+': '+reference.instrumentId+' / '+reference.market);
    append(card,'p',text.commodityUnit+': '+reference.unit);append(card,'p',text.commodityCurrency+': '+reference.currency);
    append(card,'p',text.commodityPrice+': '+(quote===null?text.unavailable:quote.currency+' '+scaled(quote.priceBaseUnits,quote.priceDecimals)+' / '+quote.unit));
    append(card,'p',text.commoditySampleTime+': '+(quote===null?text.unavailable:timestamp(quote.sampleTime)));
    append(card,'p',text.retrievalTime+': '+(entry.lastSuccessfulRetrieval===null?text.unavailable:timestamp(entry.lastSuccessfulRetrieval)));
    append(card,'p',text.commodityPermittedAge+': '+(quote?quote.permittedAgeMs:reference.permittedAgeMs)+' ms');
    append(card,'p',text.commodityUpdateMode+': '+(quote?quote.updateMode:reference.updateMode));
    // Attribute the price to the accepted quote source, not the current snapshot source.
    append(card,'p',text.commoditySource+': '+(quote?quote.sourceId+' / '+quote.revision:entry.sourceId+' / '+entry.revision));
    // Commodity freshness is independent of balance/token expiry: only this entry's
    // own source state and quote age decide a current-ready label.
    const fresh=!pending&&!error&&entry.state==='ready'&&quote!==null&&entry.sourceId===snapshot.source.id&&entry.revision===snapshot.source.revision&&now()>=quote.retrievedAt&&now()<quote.sampleTime+quote.permittedAgeMs;
    append(card,'p',text.commodityState+': '+(fresh?text.commodityReady:entry.state==='unavailable'?text.unavailable:entry.state==='updating'?text.loading:text.commodityHistorical));
    if(quote!==null&&!fresh)append(card,'p',text.commodityHistorical);
    references.append(card);
   }
  }
 }
 async function read(){
  if(pending||!usable())return;
  const token=++epoch,binding=login.capture(),client=clientFor(),abort=new AbortController();controller=abort;pending=true;error=false;draw();
  try{
   await login.check();const session=login.assert(binding);
   if(token!==epoch||!usable()||client!==clientFor())return;
   const value=await client.readMarketQuotes({signal:abort.signal});login.assert(binding);
   if(token!==epoch||abort.signal.aborted||!usable()||client!==clientFor())return;
   if(value.scope.tenant!==session.tenant||value.scope.origin!==session.origin||value.scope.chainId!==session.chainId||value.scope.account.toLowerCase()!==session.account.toLowerCase())throw Error('MARKET_CONTEXT_CHANGED');
   if(snapshot?.funds&&value.funds&&value.funds.observedAt<snapshot.funds.observedAt)throw Error('MARKET_BALANCE_REGRESSION');
   if(snapshot&&identity(snapshot.source)!==identity(value.source)){snapshot=null;visibleAt=null;}
   // Latest verified refresh policy is independent of retained historical holdings.
   // Update only after the original session, source and balance guards above.
   refreshStatus=Object.freeze({...value.refresh});
   // Token valuation history is preserved independently of commodity updates.
   // A refresh without an accepted priced token subtotal cannot republish old
   // token quotes under newer quantities or advance the token visible-update.
   const hasPriced=(value.valuation?.pricedSubtotalMicroUsd??null)!==null;
   const preserveToken=!hasPriced&&snapshot?.valuation!=null;
   const accepted=preserveToken?{...value,funds:snapshot.funds,valuation:snapshot.valuation,quotes:snapshot.quotes}:value;
   snapshot=accepted;
   if(!preserveToken)visibleAt=now();
   retainedToken=!hasPriced&&accepted.funds!==null;
   error=false;schedule();
  }catch{if(token===epoch)error=true;}
  finally{if(token===epoch){pending=false;controller=null;draw();}}
 }
 load.addEventListener('click',read);cancel.addEventListener('click',clear);login.subscribe(clear);
 document.addEventListener('wallet:page',event=>{if(event.detail!==page)clear();page=event.detail;draw();});
 for(const event of ['wallet:account-features','wallet:summary-stale','visibilitychange'])document.addEventListener(event,clear);
 document.querySelector('[data-ui-locale-select]')?.addEventListener('change',draw);window.addEventListener?.('pagehide',clear);
 const auto=attachAutoRefresh({read,usable,isPending:()=>pending,hasError:()=>error,dueAt:()=>expiration(),login,document,window,now});
 draw();return {section,load,cancel,status,metadata,output,references,clear,read,auto};
}

