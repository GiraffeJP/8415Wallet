/** Display-only quote provenance and arithmetic. No account, provider or transaction authority. */
const check = (ok, code = 'MARKET_QUOTE_REFUSED') => { if (!ok) throw Error(code); };
const plain = v => v && typeof v === 'object' && !Array.isArray(v) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(v));
const exact = (v, keys) => plain(v) && Reflect.ownKeys(v).length === keys.length &&
  keys.every(k => Object.hasOwn(v, k) && Object.hasOwn(Object.getOwnPropertyDescriptor(v, k), 'value'));
const identifier = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
const uint = v => typeof v === 'string' && /^(0|[1-9][0-9]{0,77})$/.test(v) && BigInt(v) < 1n << 256n;
const time = v => Number.isSafeInteger(v) && v >= 0;
const quoteDecimals = v => Number.isInteger(v) && v >= 0 && v <= 36;
const holdingDecimals = v => Number.isInteger(v) && v >= 0 && v <= 255;
export function marketAssetKey(asset) {
  check(exact(asset, ['chainId', 'kind', 'contract']) && uint(asset.chainId) && asset.chainId !== '0');
  check(asset.kind === 'native' ? asset.contract === null :
    asset.kind === 'erc20' && typeof asset.contract === 'string' && /^0x[0-9a-f]{40}$/.test(asset.contract) && !/^0x0+$/.test(asset.contract));
  return JSON.stringify([asset.chainId, asset.kind, asset.contract]);
}
export function validateMarketQuote(value, now = Date.now()) {
  check(exact(value, ['schema','sourceId','instrumentId','market','asset','currency','unit','priceBaseUnits','priceDecimals','quoteTime','retrievedAt','validUntil']));
  check(value.schema === '8415wallet-market-quote/1' && [value.sourceId,value.instrumentId,value.market].every(identifier));
  marketAssetKey(value.asset);
  check(value.currency === 'USD' && value.unit === 'one-asset' && uint(value.priceBaseUnits) && quoteDecimals(value.priceDecimals));
  check(time(now) && [value.quoteTime,value.retrievedAt,value.validUntil].every(time) &&
    value.quoteTime <= value.retrievedAt && value.retrievedAt <= now && value.validUntil >= value.quoteTime);
  return Object.freeze({...value, asset:Object.freeze({...value.asset})});
}
/** Each source selection and refresh has an opaque in-process identity. No JSON token is authority. */
export function createMarketQuoteBook({now = Date.now, maxEntries = 256} = {}) {
  check(typeof now === 'function' && Number.isInteger(maxEntries) && maxEntries > 0 && maxEntries <= 4096);
  let sourceId = null, generation = 0;
  const quotes = new Map(), acceptedGenerations = new Map(), pending = new Map(), admitted = new WeakMap(), failures = new Set();
  function selectSource(value) {
    check(identifier(value)); sourceId = value; generation++; pending.clear(); failures.clear();
  }
  function begin(asset) {
    const key = marketAssetKey(asset); check(sourceId !== null, 'MARKET_SOURCE_UNBOUND');
    if (pending.has(key)) return null;
    check(quotes.has(key) || quotes.size + pending.size < maxEntries, 'MARKET_QUOTE_CAPACITY');
    const token = Object.freeze({}); admitted.set(token,{key,sourceId,generation}); pending.set(key,token); return token;
  }
  function current(token) {
    const binding = token && typeof token === 'object' ? admitted.get(token) : null;
    return binding && binding.sourceId === sourceId && binding.generation === generation &&
      pending.get(binding.key) === token ? binding : null;
  }
  function accept(token, input) {
    const binding = current(token); if (!binding) return false;
    const quote = validateMarketQuote(input, now());
    check(quote.sourceId === binding.sourceId && marketAssetKey(quote.asset) === binding.key, 'MARKET_QUOTE_BINDING_REFUSED');
    const previous = quotes.get(binding.key);
    // An older or corrected-at-the-same-time value never silently rewrites accepted evidence.
    if (previous?.sourceId === quote.sourceId &&
      (quote.quoteTime < previous.quoteTime || quote.retrievedAt < previous.retrievedAt ||
       quote.quoteTime === previous.quoteTime && (quote.priceBaseUnits !== previous.priceBaseUnits || quote.priceDecimals !== previous.priceDecimals))) {
      pending.delete(binding.key); failures.add(binding.key); return false;
    }
    pending.delete(binding.key); failures.delete(binding.key); quotes.set(binding.key,quote); acceptedGenerations.set(binding.key,generation); return true;
  }
  function fail(token) {
    const binding = current(token); if (!binding) return false;
    pending.delete(binding.key); failures.add(binding.key); return true;
  }
  function snapshot(asset) {
    const key = marketAssetKey(asset), quote = quotes.get(key) ?? null, stamp = now(); check(time(stamp));
    const fresh = quote !== null && quote.sourceId === sourceId && acceptedGenerations.get(key) === generation && !failures.has(key) &&
      stamp >= quote.retrievedAt && stamp < quote.validUntil;
    return Object.freeze({sourceId, generation, state:pending.has(key)?'updating':fresh?'ready':quote?'stale':'unavailable',
      quote, lastSuccessfulRetrieval:quote?.retrievedAt ?? null});
  }
  return Object.freeze({selectSource,begin,accept,fail,snapshot});
}
/** Integer micro-USD, rounded down per holding. Coverage is explicit; native balances are never rewritten. */
export function indicativeUsdValuation(holdings, snapshots, now = Date.now()) {
  check(Array.isArray(holdings) && Array.isArray(snapshots) && holdings.length <= 256 && snapshots.length <= 256 && time(now));
  const prices = new Map(), seen = new Set();
  for (const snapshot of snapshots) {
    check(exact(snapshot,['sourceId','generation','state','quote','lastSuccessfulRetrieval']) &&
      ['ready','updating','stale','unavailable'].includes(snapshot.state));
    if (snapshot.quote === null) continue;
    const quote = validateMarketQuote(snapshot.quote,now), key = marketAssetKey(quote.asset);
    check(!prices.has(key)); prices.set(key,{snapshot,quote});
  }
  let subtotal = 0n; const rows = [];
  for (const holding of holdings) {
    check(exact(holding,['asset','quantityBaseUnits','decimals','observedAt','validUntil']) &&
      uint(holding.quantityBaseUnits) && holdingDecimals(holding.decimals) && time(holding.observedAt) &&
      time(holding.validUntil) && holding.observedAt <= now && holding.validUntil >= holding.observedAt);
    const key = marketAssetKey(holding.asset); check(!seen.has(key)); seen.add(key);
    const price = prices.get(key);
    const priced = holding.validUntil > now && price?.snapshot.state === 'ready' &&
      price.snapshot.sourceId === price.quote.sourceId && price.quote.validUntil > now;
    const value = priced ? BigInt(holding.quantityBaseUnits) * BigInt(price.quote.priceBaseUnits) * 1000000n /
      (10n ** BigInt(holding.decimals + price.quote.priceDecimals)) : null;
    if (value !== null) subtotal += value;
    rows.push(Object.freeze({asset:Object.freeze({...holding.asset}),quantityBaseUnits:holding.quantityBaseUnits,
      decimals:holding.decimals,observedAt:holding.observedAt,valueMicroUsd:value?.toString() ?? null,
      quote:price?.quote ?? null,state:priced?'priced':holding.validUntil<=now?'balance-stale':'unpriced'}));
  }
  return Object.freeze({schema:'8415wallet-indicative-usd/1',currency:'USD',decimals:6,rounding:'down-per-holding',
    coverage:rows.every(r=>r.state==='priced')?'complete':'partial',pricedSubtotalMicroUsd:subtotal.toString(),
    rows:Object.freeze(rows),canExecute:false});
}
const commodityUnit = v => typeof v === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(v);
const currencyCode = v => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
const commodityUpdateModes = ['scheduled','delayed','on-demand'];
export function validateCommodityReference(value) {
  check(exact(value,['commodity','instrumentId','market','unit','currency','updateMode','permittedAgeMs']));
  check([value.commodity,value.instrumentId,value.market].every(identifier) && commodityUnit(value.unit) && currencyCode(value.currency) && commodityUpdateModes.includes(value.updateMode));
  check(Number.isSafeInteger(value.permittedAgeMs) && value.permittedAgeMs >= 0 && value.permittedAgeMs <= 86400000);
  return Object.freeze({...value});
}
export function commodityReferenceKey(value) {
  const reference = validateCommodityReference(value);
  return JSON.stringify([reference.commodity,reference.instrumentId,reference.market,reference.unit,reference.currency]);
}
export function validateCommodityQuote(value, now = Date.now()) {
  check(exact(value,['schema','sourceId','revision','commodity','instrumentId','market','unit','currency','priceBaseUnits','priceDecimals','sampleTime','retrievedAt','permittedAgeMs','updateMode']));
  check(value.schema === '8415wallet-commodity-quote/1' && [value.sourceId,value.revision,value.commodity,value.instrumentId,value.market].every(identifier));
  check(commodityUnit(value.unit) && currencyCode(value.currency) && commodityUpdateModes.includes(value.updateMode));
  check(uint(value.priceBaseUnits) && quoteDecimals(value.priceDecimals));
  check(time(now) && [value.sampleTime,value.retrievedAt].every(time) && value.sampleTime <= value.retrievedAt && value.retrievedAt <= now);
  check(Number.isSafeInteger(value.permittedAgeMs) && value.permittedAgeMs >= 0 && value.permittedAgeMs <= 86400000 && value.sampleTime <= Number.MAX_SAFE_INTEGER - value.permittedAgeMs);
  return Object.freeze({...value});
}
/** Project a strictly validated commodity quote onto its seven reference fields.
 * The reference and quote contracts stay distinct; neither accepts a mixed shape. */
export function commodityQuoteReference(value) {
  check(exact(value,['schema','sourceId','revision','commodity','instrumentId','market','unit','currency','priceBaseUnits','priceDecimals','sampleTime','retrievedAt','permittedAgeMs','updateMode']));
  check(value.schema === '8415wallet-commodity-quote/1' && [value.sourceId,value.revision,value.commodity,value.instrumentId,value.market].every(identifier));
  check(commodityUnit(value.unit) && currencyCode(value.currency) && commodityUpdateModes.includes(value.updateMode));
  check(Number.isSafeInteger(value.permittedAgeMs) && value.permittedAgeMs >= 0 && value.permittedAgeMs <= 86400000);
  return Object.freeze({commodity:value.commodity,instrumentId:value.instrumentId,market:value.market,unit:value.unit,currency:value.currency,updateMode:value.updateMode,permittedAgeMs:value.permittedAgeMs});
}
export function commodityQuoteKey(value) {
  return commodityReferenceKey(commodityQuoteReference(value));
}
/** Commodity references are public market instruments, never native/ERC20 wallet asset keys. */
export function createCommodityQuoteBook({now = Date.now, maxEntries = 256} = {}) {
  check(typeof now === 'function' && Number.isInteger(maxEntries) && maxEntries > 0 && maxEntries <= 4096);
  let source = null, generation = 0;
  const quotes = new Map(), acceptedGenerations = new Map(), pending = new Map(), admitted = new WeakMap(), failures = new Set(), references = new Map();
  function selectSource(value) {
    check(exact(value,['id','revision']) && identifier(value.id) && identifier(value.revision));
    source = Object.freeze({id:value.id,revision:value.revision}); generation++; pending.clear(); failures.clear();
  }
  function begin(reference) {
    const key = commodityReferenceKey(reference); check(source !== null, 'MARKET_SOURCE_UNBOUND');
    if (pending.has(key)) return null;
    check(quotes.has(key) || quotes.size + pending.size < maxEntries, 'MARKET_QUOTE_CAPACITY');
    const token = Object.freeze({}), frozen = Object.freeze({...reference});
    admitted.set(token,{key,sourceId:source.id,revision:source.revision,generation,reference:frozen}); pending.set(key,token); references.set(key,frozen); return token;
  }
  function current(token) {
    const binding = token && typeof token === 'object' ? admitted.get(token) : null;
    return binding && source !== null && binding.sourceId === source.id && binding.revision === source.revision && binding.generation === generation && pending.get(binding.key) === token ? binding : null;
  }
  function accept(token, input) {
    const binding = current(token); if (!binding) return false;
    const quote = validateCommodityQuote(input, now());
    check(quote.sourceId === binding.sourceId && quote.revision === binding.revision && commodityQuoteKey(quote) === binding.key && quote.updateMode === binding.reference.updateMode && quote.permittedAgeMs === binding.reference.permittedAgeMs, 'MARKET_QUOTE_BINDING_REFUSED');
    const previous = quotes.get(binding.key);
    if (previous && (quote.sampleTime < previous.sampleTime || quote.retrievedAt < previous.retrievedAt || quote.sampleTime === previous.sampleTime && (quote.priceBaseUnits !== previous.priceBaseUnits || quote.priceDecimals !== previous.priceDecimals))) {
      pending.delete(binding.key); failures.add(binding.key); return false;
    }
    pending.delete(binding.key); failures.delete(binding.key); quotes.set(binding.key,quote); acceptedGenerations.set(binding.key,generation); references.set(binding.key,binding.reference); return true;
  }
  function fail(token) { const binding = current(token); if (!binding) return false; pending.delete(binding.key); failures.add(binding.key); return true; }
  function snapshot(reference) {
    const key = commodityReferenceKey(reference), quote = quotes.get(key) ?? null, stamp = now(); check(time(stamp));
    const fresh = quote !== null && source !== null && quote.sourceId === source.id && quote.revision === source.revision && acceptedGenerations.get(key) === generation && !failures.has(key) && stamp >= quote.retrievedAt && stamp < quote.sampleTime + quote.permittedAgeMs && quote.updateMode === reference.updateMode && quote.permittedAgeMs === reference.permittedAgeMs;
    return Object.freeze({sourceId:source?.id ?? null, revision:source?.revision ?? null, generation, state:pending.has(key)?'updating':fresh?'ready':quote?'stale':'unavailable', reference:Object.freeze({...reference}), quote, lastSuccessfulRetrieval:quote?.retrievedAt ?? null});
  }
  return Object.freeze({selectSource,begin,accept,fail,snapshot});
}
