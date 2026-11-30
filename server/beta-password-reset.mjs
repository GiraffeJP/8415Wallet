/** Isolated test-profile password replacement. Never login, enrollment or task authority. */
import {createHmac,randomBytes,randomInt} from 'node:crypto';
import {randomToken,digest,equal,hashPassword} from './crypto.mjs';
import {passwordPolicyRefusal} from './password-policy.mjs';
import {registrationFor} from './account-directory.mjs';
export class BetaPasswordResetError extends Error {
 constructor(code='AUTH_RESET_REFUSED',status=401){super(code);this.status=status;}
}
/** One 180 s code; at most one send per 60 s per identifier, preauth and account. */
export const BETA_RESET_OTP_TTL_MS=180000;
export const BETA_RESET_RESEND_MS=60000;
const requireThat=(ok,code,status)=>{if(!ok)throw new BetaPasswordResetError(code,status);};
const exact=(body,keys)=>requireThat(body&&typeof body==='object'&&!Array.isArray(body)&&
 Object.keys(body).length===keys.length&&keys.every(key=>Object.hasOwn(body,key)),'AUTH_RESET_INPUT_REFUSED',400);
export function createBetaPasswordResetService({origin,tenant,policy,store,users,directory,resolveUser,passwordFor,
 assertPreauth,revokeAccount,sendOtp=null,now=Date.now}){
 const allowed=new Set(policy.accounts),slots=new Map(),owners=new Map(),limits=new Map(),sends=new Map(),pepper=randomBytes(32);
 let expensive=0;
 const keyed=value=>createHmac('sha256',pepper).update(JSON.stringify(value)).digest('hex');
 const stamp=()=>{const value=now();requireThat(Number.isSafeInteger(value)&&value>=0,'AUTH_CLOCK_REFUSED',503);return value;};
 function sweep(){
  const time=stamp();
  for(const [id,slot]of slots)if(!slot.committing&&slot.stage!=='unknown'&&
   (time<slot.issuedAt||time>=(slot.stage==='committed'?slot.reconcileUntil:slot.expiresAt))){
   slots.delete(id);if(slot.username&&owners.get(slot.username)===slot)owners.delete(slot.username);
  }
  for(const [id,value]of limits)if(time<value.issuedAt||time>=value.expiresAt)limits.delete(id);
  for(const [key,value]of sends)if(time<value||time-value>=BETA_RESET_RESEND_MS)sends.delete(key);
 }
 function resendAllowed(key){const time=stamp(),last=sends.get(key);return last===undefined||time<last||time-last>=BETA_RESET_RESEND_MS;}
 function markSent(key){requireThat(sends.size<10000,'AUTH_BUSY',503);sends.set(key,stamp());}
 function limit(key,maximum,life=15*60000){
  sweep();let value=limits.get(key),time=stamp();
  if(!value){requireThat(limits.size<10000,'AUTH_BUSY',503);value={count:0,issuedAt:time,expiresAt:time+life};limits.set(key,value);}
  requireThat(++value.count<=maximum,'AUTH_RATE_LIMITED',429);
 }
 function current(bootstrap,slot){
  assertPreauth(bootstrap);sweep();
  requireThat(slot&&slots.get(slot.id)===slot&&slot.bootstrap===bootstrap&&stamp()>=slot.issuedAt&&
   stamp()<slot.expiresAt,'AUTH_RESET_REFUSED',401);
 }
 const snapshot=(user,prior)=>keyed([user.username,user.wallets,registrationFor(prior),prior,passwordFor(user,prior)]);
 function unchanged(slot,prior){
  requireThat(users.get(slot.username)===slot.user&&allowed.has(slot.username));
  directory.checkCredential(slot.username,prior);
  requireThat((prior?.revision??0)===slot.revision&&snapshot(slot.user,prior)===slot.binding);
 }
 const summary=slot=>({schema:'8415wallet-beta-password-reset/1',mode:'test-otp-only',
  challengeId:slot.id,expiresAt:slot.expiresAt,digits:8});
 function positiveOriginalResult(slot,prior){
  const user=users.get(slot.username),record=prior?.betaPasswordReset;
  return slots.get(slot.id)===slot&&stamp()>=slot.issuedAt&&user&&allowed.has(slot.username)&&
   keyed([user.username,user.wallets,registrationFor(prior)])===slot.userBinding&&prior.passwordHash===slot.passwordHash&&
   record?.version===1&&record.requestHash===digest(slot.id)&&record.revision===slot.revision+1&&prior.revision===record.revision;
 }
 function releaseConfirmed(slot){
  slot.reconcileUntil=stamp()+30*60000;slot.stage='committed';
  if(owners.get(slot.username)===slot)owners.delete(slot.username);
 }
 async function start(bootstrap,body){
  exact(body,['identifier']);requireThat(typeof body.identifier==='string'&&body.identifier.length<=254,'AUTH_RESET_INPUT_REFUSED',400);
  requireThat(typeof sendOtp==='function','AUTH_EMAIL_UNAVAILABLE',503);assertPreauth(bootstrap);
  limit('entry:'+keyed(body.identifier.toLowerCase()),5);limit('bootstrap:'+bootstrap.id,5);
  // Uniform for known and unknown identifiers, so the refusal never enumerates.
  limit('resend-entry:'+keyed(body.identifier.toLowerCase()),1,BETA_RESET_RESEND_MS);
  limit('resend-bootstrap:'+bootstrap.id,1,BETA_RESET_RESEND_MS);
  requireThat(slots.size<10000,'AUTH_BUSY',503);
  const user=resolveUser(body.identifier),eligible=user&&allowed.has(user.username)?user:null;
  // An identifier is never proof or an account directory. One read occurs even for unknown input.
  const prior=await store.read(eligible?tenant+':'+eligible.username:'@beta-reset:unresolved');
  assertPreauth(bootstrap);
  let registration=null,binding=null,valid=false;
  if(eligible){
   directory.checkCredential(eligible.username,prior);registration=registrationFor(prior);
   requireThat(Number.isSafeInteger(prior?.revision??0)&&(prior?.revision??0)>=0&&(prior?.revision??0)<Number.MAX_SAFE_INTEGER,'AUTH_CREDENTIAL_STATE_REFUSED',503);
   valid=Boolean(registration&&passwordFor(eligible,prior));
   if(valid)binding=snapshot(eligible,prior);
  }
  const issuedAt=stamp(),slot={id:randomToken(),bootstrap,issuedAt,expiresAt:Math.min(issuedAt+BETA_RESET_OTP_TTL_MS,bootstrap.expiresAt),
   stage:'waiting',attempts:0,ready:false,reconcileUntil:issuedAt+30*60000,username:valid?eligible.username:null};
  requireThat(slot.expiresAt>issuedAt);requireThat(slots.size<10000,'AUTH_BUSY',503);slots.set(slot.id,slot);
  if(valid){
   limit('recipient:'+keyed(registration.email.toLowerCase()),5);
   const accountKey=keyed(['beta-reset-account',eligible.username]);
   const previous=owners.get(eligible.username);
   if(previous?.committing||previous?.stage==='unknown'){
    // A reload loses its opaque ticket. Reconcile only the existing owner from
    // the original store read; neither an identifier nor a new OTP proves a write.
    if(previous.committing||!positiveOriginalResult(previous,prior)){slot.username=null;return summary(slot);}
    releaseConfirmed(previous);
   }
   // Account binding: another identifier for the same account inside 60 s gets the
   // identical neutral reply and no further delivery; the earlier code stays usable.
   if(!resendAllowed(accountKey)){slot.username=null;return summary(slot);}
   if(previous&&previous.stage!=='committed')slots.delete(previous.id);
   Object.assign(slot,{user:eligible,revision:prior?.revision??0,binding,userBinding:keyed([eligible.username,eligible.wallets,registration])});
   owners.set(slot.username,slot);
   const code=randomInt(100000000).toString().padStart(8,'0');
   slot.codeHash=keyed([origin,tenant,slot.id,slot.bootstrap.id,slot.binding,slot.expiresAt,code]);
   markSent(accountKey);
   // Delivery is bounded by the existing sender. The common public reply neither
   // enumerates accounts nor claims delivery. Cancellation cannot revive this slot.
   void Promise.resolve().then(()=>sendOtp({to:registration.email,code,purpose:'reset',expiresAt:slot.expiresAt,tenant,origin}))
    .then(()=>{try{current(bootstrap,slot);slot.ready=true;}catch{/* Cancelled or expired delivery gives no reset authority. */}})
    .catch(()=>{slot.ready=false;});
  }
  return summary(slot);
 }
 async function confirm(bootstrap,body){
  exact(body,['challengeId','code','newPassword']);
  const slot=slots.get(body.challengeId);current(bootstrap,slot);
  requireThat(slot.stage==='waiting');limit('confirm:'+bootstrap.id,10);
  requireThat(typeof body.newPassword==='string'&&passwordPolicyRefusal(body.newPassword)===null,'AUTH_PASSWORD_INPUT_REFUSED',400);
  if(++slot.attempts>5){slots.delete(slot.id);throw new BetaPasswordResetError();}
  const valid=slot.ready&&slot.username&&typeof body.code==='string'&&/^\d{8}$/.test(body.code)&&
   equal(slot.codeHash,keyed([origin,tenant,slot.id,bootstrap.id,slot.binding,slot.expiresAt,body.code]));
  if(!valid){if(slot.attempts>=5)slots.delete(slot.id);throw new BetaPasswordResetError();}
  // Claim the OTP before hashing or queueing. A reset code can commit at most once.
  requireThat(expensive<2,'AUTH_BUSY',503);slot.stage='verifying';slot.ready=false;expensive++;
  try{
   const passwordHash=await hashPassword(body.newPassword);current(bootstrap,slot);slot.passwordHash=passwordHash;
   await store.transaction(tenant+':'+slot.username,prior=>{
    current(bootstrap,slot);unchanged(slot,prior);
    slot.committing=true;slot.stage='committing';
    return {...prior,passwordHash,revision:slot.revision+1,
     betaPasswordReset:{version:1,requestHash:digest(slot.id),revision:slot.revision+1,committedAt:stamp()}};
   });
   slot.committing=false;slot.stage='committed';revokeAccount(slot.username);
   if(owners.get(slot.username)===slot)owners.delete(slot.username);
   return {updated:true,loggedOut:true};
  }catch(error){
   if(slot.committing){slot.committing=false;slot.stage='unknown';revokeAccount(slot.username);
    throw new BetaPasswordResetError('AUTH_RESET_UNKNOWN',503);}
   if(slots.get(slot.id)===slot)slots.delete(slot.id);
   if(slot.username&&owners.get(slot.username)===slot)owners.delete(slot.username);
   throw error;
  }finally{expensive--;body.newPassword='';body.code='';}
 }
 function cancel(bootstrap,body){
  exact(body,['challengeId']);const slot=slots.get(body.challengeId);current(bootstrap,slot);
  if(slot.committing||slot.stage==='unknown'||slot.stage==='committed')return {cancelled:false,confirmationInProgress:slot.committing,reconcileRequired:true};
  slots.delete(slot.id);if(slot.username&&owners.get(slot.username)===slot)owners.delete(slot.username);
  return {cancelled:true,confirmationInProgress:false};
 }
 function reconciliationCurrent(bootstrap,slot){
  // This fresh preauth authorizes only reading an unguessable original request.
  // It cannot renew its OTP, cancel a commit or authorize another replacement.
  assertPreauth(bootstrap);sweep();
  requireThat(slot&&slots.get(slot.id)===slot&&stamp()>=slot.issuedAt&&
   ['committing','committed','unknown'].includes(slot.stage));
  const user=users.get(slot.username);
  requireThat(user&&allowed.has(slot.username));
 }
 async function status(bootstrap,body){
  exact(body,['challengeId']);const slot=slots.get(body.challengeId);
  if(['committing','committed','unknown'].includes(slot?.stage))reconciliationCurrent(bootstrap,slot);
  else current(bootstrap,slot);
  if(slot.stage==='committing')return {state:'pending'};
  if(slot.stage!=='committed'&&slot.stage!=='unknown')return {state:'pending'};
  const prior=await store.read(tenant+':'+slot.username);reconciliationCurrent(bootstrap,slot);
  directory.checkCredential(slot.username,prior);
  if(positiveOriginalResult(slot,prior)){
   releaseConfirmed(slot);
   return {state:'committed',loggedOut:true};
  }
  return {state:'unknown'};
 }
 async function handler(path,body,bootstrap){
  const routes={'password-reset/start':start,'password-reset/confirm':confirm,'password-reset/cancel':cancel,'password-reset/status':status};
  requireThat(Object.hasOwn(routes,path),'AUTH_ROUTE_REFUSED',404);
  try{return await routes[path](bootstrap,body);}
  finally{if(body&&typeof body==='object'){if(Object.hasOwn(body,'newPassword'))body.newPassword='';if(Object.hasOwn(body,'code'))body.code='';}}
 }
 return Object.freeze({handler});
}

