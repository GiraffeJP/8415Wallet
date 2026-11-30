/** Temporary, operator-approved test sessions. These proofs are never task,
 * signing, financial or owner-policy grants. Ownership takeover is a separate
 * OTP-bound operation; it permanently disables this temporary access. */
import {randomToken,digest} from './crypto.mjs';
import {testOwnerAuthorityBinding,testOwnerContextDigest} from './test-owner-authority.mjs';
export class TestOwnerAccessError extends Error{constructor(code){super('AUTH_TEST_OWNER_'+code);this.status=401;}}
const fail=code=>{throw new TestOwnerAccessError(code);},check=(ok,code)=>{if(!ok)fail(code);};
const takenOver=credential=>credential?.testOwnerControl?.version===1&&credential.testOwnerControl.takenOver===true;
export function createTestOwnerAccess({authority,tenant,origin,store,resolveUser,assertPreauth,now=Date.now}){
 const bound=testOwnerAuthorityBinding(authority),pending=new Map(),grants=new WeakMap(),sessions=new WeakMap(),owners=new WeakMap();let terminated=false;
 const key=username=>tenant+':'+username,used=id=>'@test-owner-proof:'+tenant+':'+digest(id),terminal='@test-owner-termination:'+tenant;
 const stamp=()=>{const n=now();check(Number.isSafeInteger(n)&&n>=0,'CLOCK_REFUSED');return n;};
 const current=(bootstrap,slot)=>{
  check(!terminated,'TERMINATED');assertPreauth(bootstrap);check(slot&&pending.get(slot.context.requestId)===slot&&slot.bootstrap===bootstrap,'REQUEST_REFUSED');check(stamp()>=slot.context.issuedAt&&stamp()<slot.context.expiresAt,'EXPIRED');
  bound.assertLive(slot.context.username,slot.context.policyId);
 };
 async function start(bootstrap,{identifier,purpose='test-login'}){
  check(!terminated,'TERMINATED');assertPreauth(bootstrap);check(typeof identifier==='string'&&identifier.length<=254&&['test-login','owner-takeover'].includes(purpose),'REQUEST_REFUSED');
  for(const[id,slot]of pending)if(stamp()>=slot.context.expiresAt)pending.delete(id);
  check(pending.size<1000,'BUSY');
  const user=resolveUser(identifier);check(user,'REQUEST_REFUSED');
  const scope=bound.observe(user.username),credential=await store.read(key(user.username));assertPreauth(bootstrap);
  const live=bound.observe(user.username);check(JSON.stringify(live)===JSON.stringify(scope),'SCOPE_CHANGED');
  check(!await store.read(terminal),'TERMINATED');assertPreauth(bootstrap);
  check(!takenOver(credential),'TAKEN_OVER');
  check(Number.isSafeInteger(credential?.revision??0)&&(credential?.revision??0)>=0,'REVISION_REFUSED');
  const issuedAt=stamp(),requestId=randomToken(),context={schema:'8415wallet-test-owner-context/1',policyId:scope.policyId,requestId,purpose,tenant,origin,
   username:user.username,account:scope.account,chainId:scope.chainId,preauthDigest:digest(bootstrap.id),revision:credential?.revision??0,issuedAt,expiresAt:Math.min(issuedAt+120000,bootstrap.expiresAt)};
  check(context.expiresAt>issuedAt,'EXPIRED');
  bound.audit({event:'login-requested',policyId:scope.policyId,username:user.username,requestDigest:digest(requestId),purpose});
  const slot={bootstrap,context,user,stage:'pending'};pending.set(requestId,slot);
  return {schema:'8415wallet-test-owner-request/1',requestId,purpose,contextDigest:testOwnerContextDigest(context),issuedAt,expiresAt:context.expiresAt};
 }
 async function consume(bootstrap,requestId,purpose){
  const slot=pending.get(requestId);current(bootstrap,slot);check(slot.context.purpose===purpose&&slot.stage==='pending','REQUEST_REFUSED');
  const proof=bound.verify(slot.context);if(!proof)return{state:'pending'};
  slot.stage='consuming';
  try{
   await store.transactionMany([key(slot.context.username),used(requestId),terminal],values=>{
    current(bootstrap,slot);check(bound.verify(slot.context)?.contextDigest===proof.contextDigest,'APPROVAL_REFUSED');
    const credential=values[key(slot.context.username)];check(!values[terminal],'TERMINATED');
    check(!takenOver(credential)&&(credential?.revision??0)===slot.context.revision,'REVISION_CHANGED');
    check(values[used(requestId)]===null||values[used(requestId)]===undefined,'ALREADY_CONSUMED');
    return {...values,[used(requestId)]:{version:1,contextDigest:proof.contextDigest,purpose:slot.context.purpose,consumedAt:stamp()}};
   });
  }catch(error){slot.stage='unknown';throw error;}
  // The approval is audited after the durable consumption marker. If this audit fails the request stays consumed but no session is issued: session-issued is audited (fail closed) before any session binding.
  current(bootstrap,slot);slot.stage='consumed';bound.audit({event:'login-approved',policyId:slot.context.policyId,username:slot.context.username,requestDigest:digest(requestId),purpose:slot.context.purpose});return slot;
 }
 async function confirmLogin(bootstrap,{requestId}){
  const slot=await consume(bootstrap,requestId,'test-login');if(slot?.state==='pending')return slot;
  const authorize=credential=>{
   const value=grants.get(authorize);check(value&&!value.invoked,'GRANT_REFUSED');current(bootstrap,slot);
   const actual=bound.observe(slot.context.username);check(actual.account===slot.context.account&&actual.chainId===slot.context.chainId,'SCOPE_CHANGED');
   check(!takenOver(credential)&&(credential?.revision??0)===slot.context.revision,'REVISION_CHANGED');
   value.invoked=true;
  };
  grants.set(authorize,{slot,invoked:false,session:null});
  return {state:'approved',user:slot.user,selected:{account:slot.context.account,chainId:slot.context.chainId},revision:slot.context.revision,authorize};
 }

 async function confirmOwner(bootstrap,{requestId}){
  const slot=await consume(bootstrap,requestId,'owner-takeover');if(slot?.state==='pending')return slot;
  const authorization=Object.freeze({schema:'8415wallet-owner-takeover-authorization/1'});
  owners.set(authorization,{slot,bootstrap,expiresAt:Math.min(stamp()+300000,bootstrap.expiresAt)});
  return {state:'approved',authorization};
 }
 function ownerContext(authorization){
  const value=owners.get(authorization);check(value,'OWNER_AUTHORIZATION_REFUSED');
  return Object.freeze({...value.slot.context,expiresAt:value.expiresAt});
 }
 function guardOwner(authorization,bootstrap,credential){
  const value=owners.get(authorization);check(!terminated&&value&&value.bootstrap===bootstrap&&stamp()<value.expiresAt,'OWNER_AUTHORIZATION_REFUSED');
  assertPreauth(bootstrap);const c=value.slot.context,scope=bound.observe(c.username);
  check(scope.policyId===c.policyId&&scope.account===c.account&&scope.chainId===c.chainId&&!takenOver(credential)&&(credential?.revision??0)===c.revision,'OWNER_AUTHORIZATION_REFUSED');
 }
 function initialOwnerEmail(authorization){return bound.initialEmail(ownerContext(authorization).username);}

 function authorizedLogin(callback){const g=grants.get(callback);return Boolean(g&&!g.invoked&&g.slot.stage==='consumed');}
 function acceptSession(session,callback){
  const g=grants.get(callback);check(g&&g.invoked&&!g.session&&session.kind==='test-access'&&session.username===g.slot.context.username&&session.account.toLowerCase()===g.slot.context.account&&session.chainId===g.slot.context.chainId&&session.revision===g.slot.context.revision,'SESSION_REFUSED');
  g.session=session;bound.audit({event:'session-issued',policyId:g.slot.context.policyId,username:g.slot.context.username,requestDigest:digest(g.slot.context.requestId),purpose:'test-login'});sessions.set(session,Object.freeze({...g.slot.context}));pending.delete(g.slot.context.requestId);
 }
 function guardSession(session,credential){
  check(!terminated,'TERMINATED');const c=sessions.get(session);check(c&&session.kind==='test-access'&&session.username===c.username&&session.account.toLowerCase()===c.account&&session.chainId===c.chainId&&session.revision===c.revision,'SESSION_REFUSED');
  const current=bound.observe(c.username);check(current.policyId===c.policyId&&current.account===c.account&&current.chainId===c.chainId,'SCOPE_CHANGED');
  check(!takenOver(credential)&&(credential?.revision??0)===c.revision,'TAKEN_OVER');
 }
 async function status(bootstrap,{requestId}){
  const slot=pending.get(requestId);current(bootstrap,slot);
  if(slot.stage!=='unknown')return{state:slot.stage==='consumed'?'consumed':'pending'};
  const result=await store.read(used(requestId));current(bootstrap,slot);
  // Read-only reconciliation never reissues a session or repeats consumption.
  return{state:result?.contextDigest===testOwnerContextDigest(slot.context)?'consumed':'unknown'};
 }
 async function terminate(reason){
  check(['revoked','real-assets'].includes(reason),'TERMINATION_REASON_REFUSED');
  terminated=true;pending.clear();
  await store.transaction(terminal,prior=>prior??{version:1,reason,observedAt:stamp()});
  bound.audit({event:'terminated',policyId:null,username:null,requestDigest:null,purpose:null});
 }
 return Object.freeze({start,confirmLogin,confirmOwner,ownerContext,guardOwner,initialOwnerEmail,authorizedLogin,acceptSession,guardSession,status,terminate});
}
