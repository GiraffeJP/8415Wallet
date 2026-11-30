/** Read-only principal funds ledger over an injected SQL port. Only
 * parameterized SELECTs; no write, no DDL, no connection identity here. Missing
 * hold rows mean "no holds". A missing inventory attestation is unavailable and
 * a failed read is never a zero balance. Amounts stay integer base units. */
import {resolveWalletReadProfile,isProfileReadChainId} from './wallet-read-policy.mjs';
const fail=code=>{throw Error('PRINCIPAL_LEDGER_'+code);};
const check=(ok,code)=>{if(!ok)fail(code);};
const quantity=v=>typeof v==='string'&&/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/.test(v);
const hash=v=>typeof v==='string'&&/^0x[0-9a-f]{64}$/.test(v)&&!/^0x0+$/.test(v);
const address=v=>typeof v==='string'&&/^0x[0-9a-f]{40}$/.test(v)&&!/^0x0{40}$/.test(v);
const reference=v=>typeof v==='string'&&v.length>0&&v.length<=128&&
  v.split('').every(c=>c.charCodeAt(0)>=0x21&&c.charCodeAt(0)<=0x7e);
const uint=v=>{check(typeof v==='string'&&/^(0|[1-9][0-9]{0,77})$/.test(v),'AMOUNT');
  const n=BigInt(v);check(n<1n<<256n,'AMOUNT');return n;};
const integer=v=>{const n=typeof v==='number'?v:(typeof v==='string'&&/^(0|[1-9][0-9]{0,15})$/.test(v)?Number(v):NaN);
  check(Number.isSafeInteger(n)&&n>=0,'TIME');return n;};
const STATES=Object.freeze(['held','released','refunded','unknown']);
const COVERAGE=Object.freeze(['complete','partial','stale','unavailable']);
const KINDS=Object.freeze(['native','erc20']);

const INVENTORY_SQL='SELECT coverage_state, observed_at_ms, valid_until_ms, block_number, block_hash FROM wallet_principal_ledger_inventory WHERE tenant = ? AND origin = ? AND account = ? AND chain_id = ?';
const CURRENCY_SQL='SELECT currency_kind, contract, decimals, escrow_coverage FROM wallet_principal_currencies WHERE tenant = ? AND origin = ? AND account = ? AND chain_id = ? ORDER BY currency_kind, contract';
const BALANCE_SQL='SELECT currency_kind, contract, total_base_units, reserved_base_units FROM wallet_principal_balances WHERE tenant = ? AND origin = ? AND account = ? AND chain_id = ?';
const HOLD_SQL='SELECT currency_kind, contract, reservation_id, nft_reference, amount_base_units, state FROM wallet_principal_holds WHERE tenant = ? AND origin = ? AND account = ? AND chain_id = ? ORDER BY currency_kind, contract, reservation_id';

function currencyKey(row) {
  check(row&&typeof row==='object'&&KINDS.includes(row.currency_kind),'CURRENCIES');
  if(row.currency_kind==='native'){
    check(row.contract===''||row.contract===null||row.contract===undefined,'CURRENCIES');
    return 'native:';
  }
  check(address(row.contract),'CURRENCIES');
  return 'erc20:'+row.contract;
}
function currencyOf(row,chainId) {
  const decimals=integer(row.decimals);
  check(decimals<=36,'CURRENCIES');
  return {chainId,kind:row.currency_kind,contract:row.currency_kind==='native'?null:row.contract,decimals};
}

export function createPrincipalFundsLedgerReader({sql,chains,readProfile,now=Date.now,maximumCurrencies=256,maximumHolds=4096}) {
  const profile=resolveWalletReadProfile(readProfile);
  check(sql&&typeof sql.query==='function'&&Array.isArray(chains)&&chains.length>0&&chains.length<=profile.maximumChains&&
    chains.every(id=>isProfileReadChainId(profile,id))&&new Set(chains).size===chains.length&&typeof now==='function'&&
    Number.isSafeInteger(maximumCurrencies)&&maximumCurrencies>0&&maximumCurrencies<=256&&
    Number.isSafeInteger(maximumHolds)&&maximumHolds>0&&maximumHolds<=4096,'CONFIG');
  const configured=Object.freeze([...chains]),query=sql.query.bind(sql);
  const scopeOf=context=>{
    check(context&&typeof context==='object','CONTEXT');
    const principal=context.principal;
    check(principal&&typeof principal==='object','PRINCIPAL');
    const {tenant,origin,username,account,chainId}=principal;
    check(typeof tenant==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(tenant)&&
      typeof origin==='string'&&new URL(origin).origin===origin&&new URL(origin).protocol==='https:'&&
      typeof username==='string'&&username.length>0&&username.length<=64&&
      typeof account==='string'&&/^0x[0-9a-fA-F]{40}$/.test(account)&&!/^0x0{40}$/i.test(account)&&
      typeof chainId==='string'&&configured.includes(chainId),'PRINCIPAL');
    return {principal,chainId,params:[tenant,origin,account.toLowerCase(),chainId]};
  };
  return Object.freeze({
  /** The block this principal's ledger was attested at, or null when there is
   * no attestation row. Same identity, scope and evidence checks as the read;
   * it never invents a block and never refreshes a timestamp. */
  async readAttestation(context) {
    const {params}=scopeOf(context);
    check(typeof context.readId==='string'&&/^[0-9a-f]{32}$/.test(context.readId),'CONTEXT');
    const rows=await query(INVENTORY_SQL,[...params]);
    check(Array.isArray(rows)&&rows.length<=1,'INVENTORY');
    if(rows.length===0)return null;
    const row=rows[0];
    check(row&&typeof row==='object'&&(row.coverage_state==='complete'||row.coverage_state==='partial'),'INVENTORY');
    const at=now();check(Number.isSafeInteger(at)&&at>=0,'TIME');
    const observedAt=integer(row.observed_at_ms),validUntil=integer(row.valid_until_ms);
    check(observedAt<=at&&validUntil>=observedAt,'INVENTORY');
    check(quantity(row.block_number)&&hash(row.block_hash),'INVENTORY');
    return Object.freeze({blockNumber:row.block_number,blockHash:row.block_hash,observedAt,validUntil});
  },
  async readForPrincipal(context) {
    const {principal,chainId,params}=scopeOf(context);
    const {readId,blockNumber,blockHash}=context;
    check(typeof readId==='string'&&/^[0-9a-f]{32}$/.test(readId)&&quantity(blockNumber)&&hash(blockHash),'CONTEXT');
    const inventoryRows=await query(INVENTORY_SQL,[...params]);
    check(Array.isArray(inventoryRows)&&inventoryRows.length<=1,'INVENTORY');
    const at=now();check(Number.isSafeInteger(at)&&at>=0,'TIME');
    const base={scope:{...principal},readId,blockNumber,blockHash};
    // No attestation row is missing evidence, never an empty complete wallet.
    if(inventoryRows.length===0)return {...base,observedAt:at,validUntil:at,inventoryState:'unavailable',currencies:[]};
    const inventory=inventoryRows[0];
    check(inventory&&typeof inventory==='object'&&(inventory.coverage_state==='complete'||inventory.coverage_state==='partial'),'INVENTORY');
    const observedAt=integer(inventory.observed_at_ms),validUntil=integer(inventory.valid_until_ms);
    check(observedAt<=at&&validUntil>=observedAt,'INVENTORY');
    const attested=inventory.block_number===blockNumber&&inventory.block_hash===blockHash;
    const currencyRows=await query(CURRENCY_SQL,[...params]);
    check(Array.isArray(currencyRows)&&currencyRows.length<=maximumCurrencies,'CURRENCIES');
    const balanceRows=await query(BALANCE_SQL,[...params]);
    check(Array.isArray(balanceRows)&&balanceRows.length<=maximumCurrencies,'BALANCES');
    const holdRows=attested?await query(HOLD_SQL,[...params]):[];
    check(Array.isArray(holdRows)&&holdRows.length<=8192,'HOLDS');
    const balances=new Map();
    for(const row of balanceRows){
      const key=currencyKey(row);check(!balances.has(key),'BALANCES');
      const total=uint(row.total_base_units),reserved=uint(row.reserved_base_units);
      check(reserved<=total,'BALANCES');
      balances.set(key,{total,reserved});
    }
    const holds=new Map();
    for(const row of holdRows){
      const key=currencyKey(row),list=holds.get(key)??[];
      check(list.length<maximumHolds,'HOLDS');
      check(reference(row.reservation_id)&&reference(row.nft_reference)&&STATES.includes(row.state),'HOLDS');
      uint(row.amount_base_units);
      check(!list.some(x=>x.reservation_id===row.reservation_id),'HOLDS');
      list.push(row);holds.set(key,list);
    }
    const currencies=[],seen=new Set();
    for(const row of currencyRows){
      const key=currencyKey(row);check(!seen.has(key),'CURRENCIES');seen.add(key);
      check(COVERAGE.includes(row.escrow_coverage),'CURRENCIES');
      const currency=currencyOf(row,chainId),lines=holds.get(key)??[],balance=balances.get(key)??null;
      if(!attested){/* holds are not read for an unattested block; escrow is stale */}
      else if(balance!==null){
        let sum=0n;
        for(const line of lines)if(line.state==='held')sum+=BigInt(line.amount_base_units);
        check(sum===balance.reserved,'RESERVATION_SUM');
      } else check(lines.length===0,'RESERVATION_SUM');
      currencies.push({currency,escrowState:attested?row.escrow_coverage:'stale',
        escrows:attested?lines.map(line=>({kind:'financial-principal',currency:{...currency},
          reservationId:line.reservation_id,nftId:line.nft_reference,amountBaseUnits:line.amount_base_units,
          state:line.state,blockHash})):[]});
    }
    // A hold without a declared currency row is a ledger defect, never ignored.
    for(const key of holds.keys())check(seen.has(key),'CURRENCIES');
    return {...base,observedAt,validUntil,inventoryState:attested?inventory.coverage_state:'stale',currencies};
  }});
}
