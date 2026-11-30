/** First owner takeover for explicitly configured existing test identities.
 * Root-approved context plus a real delivered email OTP creates an actual
 * verified registration and password. It is not ordinary registration, a
 * fabricated prior verification, a login session or financial authority. */
import {randomBytes,randomInt,createHmac} from 'node:crypto';
import {hashPassword,digest,equal} from './crypto.mjs';
import {registrationFor} from './account-directory.mjs';
/** Owner rule 2026-11-13: every email OTP is valid 180 s; one send per 60 s. */
export const TEST_OWNER_RESET_OTP_TTL_MS=180000;
export const TEST_OWNER_RESET_OTP_RESEND_MS=60000;
export class TestOwnerResetError extends Error{
 constructor(code='AUTH_TEST_OWNER_RESET_REFUSED',status=401){super(code);this.status=status;}
}
const check=(ok,code='AUTH_TEST_OWNER_RESET_REFUSED',status=401)=>{if(!ok)throw new TestOwnerResetError(code,status);};
const fields=(body,allowed)=>check(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===allowed.length&&allowed.every(k=>Object.hasOwn(body,k)),'AUTH_TEST_OWNER_RESET_INPUT',400);
export function createTestOwnerReset({tenant,origin,access,store,directory,users,sendOtp,assertPreauth,revokeAccount,now=Date.now}){
 const pending=new Map(),pepper=randomBytes(32),limits=new Map();
 const h=value=>createHmac('sha256',pepper).update(JSON.stringify(value)).digest('hex');
 const stamp=()=>{const n=now();check(Number.isSafeInteger(n)&&n>=0,'AUTH_CLOCK_REFUSED',503);return n;};
 const snapshot=prior=>h(prior),credentialKey=name=>tenant+':'+name;
 function limit(key,max=5,life=900000){
  const time=stamp();let v=limits.get(key);if(!v||time-v.issuedAt>=life){v={count:0,issuedAt:time};limits.set(key,v);}
  check(++v.count<=max,'AUTH_RATE_LIMITED',429);
 }
 function active(bootstrap,slot){
  assertPreauth(bootstrap);check(slot&&pending.get(slot.requestId)===slot&&slot.bootstrap===bootstrap&&!slot.cancelled&&stamp()<slot.expiresAt);
 }
 const summary=slot=>({schema:'8415wallet-test-owner-reset/1',requestId:slot.requestId,state:slot.phase,expiresAt:slot.expiresAt,digits:8});
 async function start(bootstrap,body){
  fields(body,['identifier']);assertPreauth(bootstrap);limit('start:'+h([bootstrap.id,body.identifier]));
  for(const[id,s]of pending)if(!s.committing&&s.phase!=='unknown'&&stamp()>=s.expiresAt+1800000)pending.delete(id);
  check(pending.size<1000,'AUTH_BUSY',503);
  const request=await access.start(bootstrap,{identifier:body.identifier,purpose:'owner-takeover'});
  const slot={...request,bootstrap,phase:'awaiting-operator',cancelled:false,attempts:0};pending.set(slot.requestId,slot);
  return {...request,state:slot.phase};
 }
 async function verify(bootstrap,body){
  fields(body,['requestId']);const slot=pending.get(body.requestId);active(bootstrap,slot);
  if(slot.phase==='waiting-otp')return summary(slot);
  check(slot.phase==='awaiting-operator');
  const result=await access.confirmOwner(bootstrap,{requestId:slot.requestId});active(bootstrap,slot);
  if(result.state==='pending')return summary(slot);
  slot.phase='preparing';slot.authorization=result.authorization;
  const c=access.ownerContext(slot.authorization),user=users.get(c.username);check(user);
  const prior=await store.read(credentialKey(c.username));access.guardOwner(slot.authorization,bootstrap,prior);active(bootstrap,slot);
  directory.checkCredential(c.username,prior);
  const registration=registrationFor(prior),email=registration?.email??access.initialOwnerEmail(slot.authorization);
  check(typeof sendOtp==='function','AUTH_EMAIL_UNAVAILABLE',503);limit('email:'+h(email));limit('account:'+h(c.username));
  // One send per account/identifier binding AND per pre-auth bootstrap for this purpose.
  limit('resend:'+h([c.username,email]),1,TEST_OWNER_RESET_OTP_RESEND_MS);
  limit('resend-bootstrap:'+h([bootstrap.id,c.username]),1,TEST_OWNER_RESET_OTP_RESEND_MS);
  slot.context=c;slot.priorDigest=snapshot(prior);slot.email=email;slot.expiresAt=Math.min(c.expiresAt,bootstrap.expiresAt,stamp()+TEST_OWNER_RESET_OTP_TTL_MS);slot.phase='sending-otp';
  const code=randomInt(100000000).toString().padStart(8,'0');
  slot.codeHash=h([tenant,origin,slot.requestId,c.username,c.revision,c.policyId,email,slot.expiresAt,code]);
  try{
   await sendOtp({to:email,code,purpose:'reset',expiresAt:slot.expiresAt,tenant,origin});
   active(bootstrap,slot);access.guardOwner(slot.authorization,bootstrap,await store.read(credentialKey(c.username)));
   active(bootstrap,slot);slot.phase='waiting-otp';return summary(slot);
  }catch(error){slot.phase='delivery-unresolved';throw error;}
 }
 async function confirm(bootstrap,body){
  try{
  fields(body,['requestId','code','newPassword']);const slot=pending.get(body.requestId);active(bootstrap,slot);
  check(slot.phase==='waiting-otp');check(typeof body.newPassword==='string'&&body.newPassword.length>=12&&Buffer.byteLength(body.newPassword)<=1024,'AUTH_PASSWORD_INPUT_REFUSED',400);
  if(++slot.attempts>5){slot.cancelled=true;throw new TestOwnerResetError();}
  check(typeof body.code==='string'&&/^[0-9]{8}$/.test(body.code)&&equal(slot.codeHash,h([tenant,origin,slot.requestId,slot.context.username,slot.context.revision,slot.context.policyId,slot.email,slot.expiresAt,body.code])));
  slot.phase='verifying';slot.codeHash=null;
  try{
   const passwordHash=await hashPassword(body.newPassword);active(bootstrap,slot);
   const c=slot.context;
   await directory.commit(c.username,{version:1,email:slot.email,verifiedAt:stamp()},null,prior=>{
    active(bootstrap,slot);access.guardOwner(slot.authorization,bootstrap,prior);
    check(snapshot(prior)===slot.priorDigest,'AUTH_SETUP_STATE_CHANGED',409);
    check((prior?.revision??0)<Number.MAX_SAFE_INTEGER,'AUTH_CREDENTIAL_STATE_REFUSED',503);
    const next={...prior};
    if(Object.hasOwn(next,'passwordBinding')){
     check(next.passwordBinding==='unbound'&&next.passwordHash===null,'AUTH_CREDENTIAL_STATE_REFUSED',503);
     delete next.passwordBinding;
    }
    slot.committing=true;slot.phase='committing';
    return {...next,passwordHash,revision:(prior?.revision??0)+1,
     testOwnerControl:{version:1,takenOver:true,requestHash:digest(slot.requestId),claimedAt:stamp(),claimRevision:(prior?.revision??0)+1}};
   });
   slot.committing=false;slot.phase='committed';revokeAccount(c.username);
   return {updated:true,loggedOut:true,testAccessRevoked:true};
  }catch(error){
   if(slot.committing){slot.committing=false;slot.phase='unknown';revokeAccount(slot.context.username);throw new TestOwnerResetError('AUTH_TEST_OWNER_RESET_UNKNOWN',503);}
   slot.cancelled=true;throw error;
  }finally{body.code='';body.newPassword='';}
  }finally{if(body&&typeof body==='object'){if(Object.hasOwn(body,'code'))body.code='';if(Object.hasOwn(body,'newPassword'))body.newPassword='';}}
 }
 async function status(bootstrap,body){
  fields(body,['requestId']);assertPreauth(bootstrap);const slot=pending.get(body.requestId);
  check(slot&&['committed','committing','unknown'].includes(slot.phase)&&stamp()<slot.expiresAt+1800000,'AUTH_TEST_OWNER_RECONCILE_REQUIRED',409);
  const prior=await directory.reconcile(slot.context.username);assertPreauth(bootstrap);
  const marker=prior?.testOwnerControl;
  if(marker?.version===1&&marker.takenOver===true&&marker.requestHash===digest(slot.requestId)&&marker.claimRevision===slot.context.revision+1){
   slot.phase='committed';return {state:'committed',loggedOut:true,testAccessRevoked:true};
  }
  return {state:slot.committing?'pending':'unknown'};
 }
 function cancel(bootstrap,body){
  fields(body,['requestId']);const slot=pending.get(body.requestId);active(bootstrap,slot);
  if(['committing','committed','unknown'].includes(slot.phase))return {cancelled:false,reconcileRequired:true};
  slot.cancelled=true;return {cancelled:true};
 }
 return Object.freeze({start,verify,confirm,status,cancel});
}
