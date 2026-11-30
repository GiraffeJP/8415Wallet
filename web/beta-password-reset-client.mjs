/** Same-origin test-reset client. No session, wallet binding or transaction grant. */
import {authRequestPath,tenantBasePath} from './tenant-path.mjs';
import {loginOrigin,WalletLoginError} from './login-core.mjs';
import {passwordPolicyRefusal} from './password-policy.mjs';
const refuse=code=>{throw new WalletLoginError(code);};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
export class BetaPasswordResetClient{
 #origin;#tenant;#base;#fetch;#csrf=null;#ticket=null;#phase='idle';#busy=false;#epoch=0;#capability;#cancelling=null;
 constructor({origin,tenant,basePath='',fetcher=globalThis.fetch.bind(globalThis)}){
  loginOrigin(origin);tenantBasePath(tenant,basePath);
  if(typeof tenant!=='string'||!/^[a-z][a-z0-9-]{0,47}$/.test(tenant))refuse('LOGIN_SERVICE_BINDING_REFUSED');
  this.#origin=origin;this.#tenant=tenant;this.#base=basePath;this.#fetch=fetcher;
 }
 get phase(){return this.#phase;}
 snapshot(){return Object.freeze({phase:this.#phase,expiresAt:this.#ticket?.expiresAt??null,pending:this.#busy});}
 async #request(path,body){
  const response=await this.#fetch(new URL(authRequestPath(this.#tenant,this.#base,path),this.#origin),{
   method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',
   headers:{'X-Wallet-Tenant':this.#tenant,...(this.#csrf?{'X-Wallet-CSRF':this.#csrf}:{}),
    ...(body===undefined?{}:{'Content-Type':'application/json'})},
   ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const text=await response.text();if(text.length>16384)refuse('LOGIN_SERVER_RESPONSE_REFUSED');
  let result;try{result=JSON.parse(text);}catch{refuse('LOGIN_SERVER_RESPONSE_REFUSED');}
  if(!response.ok){
   const error=new WalletLoginError(/^AUTH_[A-Z_]+$/.test(result?.error??'')?result.error:'LOGIN_SERVICE_UNAVAILABLE');
   error.status=response.status;throw error;
  }
  return result;
 }
 async capability(){
  this.#capability??=this.#request('capabilities').then(value=>{
   if(value.schema!=='8415wallet-auth/1'||value.origin!==this.#origin||value.tenant!==this.#tenant)refuse('LOGIN_SERVICE_BINDING_REFUSED');
   if(value.betaPasswordReset===undefined)return null;
   const option=value.betaPasswordReset;
   if(!exact(option,['schema','mode','available'])||option.schema!=='8415wallet-beta-password-reset/1'||
    option.mode!=='test-otp-only'||typeof option.available!=='boolean')refuse('LOGIN_SERVICE_BINDING_REFUSED');
   return Object.freeze({...option});
  });
  return this.#capability;
 }
 async start(identifier){
  if(this.#busy)refuse('AUTH_RESET_PENDING');
  if(['unknown','confirming'].includes(this.#phase))refuse('AUTH_RESET_RECONCILE_REQUIRED');
  if(typeof identifier!=='string'||!identifier.trim()||identifier.length>254)refuse('AUTH_RESET_INPUT_REFUSED');
  this.#busy=true;this.#phase='starting';const epoch=++this.#epoch;
  try{
   const option=await this.capability();if(!option)refuse('AUTH_RESET_MODE_UNAVAILABLE');if(!option.available)refuse('AUTH_EMAIL_UNAVAILABLE');
   if(epoch!==this.#epoch)refuse('LOGIN_CANCELLED');
   const bootstrap=await this.#request('bootstrap');
   if(typeof bootstrap.csrf!=='string'||!bootstrap.csrf)refuse('LOGIN_SERVICE_BINDING_REFUSED');
   if(bootstrap.entry!==undefined&&!(this.#tenant==='default'&&this.#base===''&&
    exact(bootstrap.entry,['schema','tenant'])&&bootstrap.entry.schema==='8415wallet-auth-entry/1'&&bootstrap.entry.tenant==='default'))
    refuse('LOGIN_SERVICE_BINDING_REFUSED');
   this.#csrf=bootstrap.csrf;if(epoch!==this.#epoch)refuse('LOGIN_CANCELLED');
   const value=await this.#request('password-reset/start',{identifier});
   const time=Date.now();
   if(!exact(value,['schema','mode','challengeId','expiresAt','digits'])||
    value.schema!=='8415wallet-beta-password-reset/1'||value.mode!=='test-otp-only'||value.digits!==8||
    typeof value.challengeId!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value.challengeId)||
    !Number.isSafeInteger(value.expiresAt)||value.expiresAt<=time||value.expiresAt>time+300000)refuse('LOGIN_SERVICE_BINDING_REFUSED');
   this.#ticket=Object.freeze({id:value.challengeId,expiresAt:value.expiresAt});
   if(epoch!==this.#epoch){await this.cancel();refuse('LOGIN_CANCELLED');}
   this.#phase='waiting';this.#busy=false;return this.snapshot();
  }catch(error){if(this.#phase!=='unknown')this.#phase='cancelled';throw error;}
  finally{this.#busy=false;}
 }
 async confirm(input){
  if(this.#busy||this.#phase!=='waiting'||!this.#ticket)refuse('AUTH_RESET_RECONCILE_REQUIRED');
  if(Date.now()>=this.#ticket.expiresAt){this.#ticket=null;this.#phase='cancelled';refuse('AUTH_RESET_EXPIRED');}
  let {code,newPassword}=input;
  if(typeof code!=='string'||!/^\d{8}$/.test(code)||passwordPolicyRefusal(newPassword)!==null)refuse('AUTH_RESET_INPUT_REFUSED');
  this.#busy=true;this.#phase='confirming';const ticket=this.#ticket;
  try{
   const result=await this.#request('password-reset/confirm',{challengeId:ticket.id,code,newPassword});
   if(!exact(result,['updated','loggedOut'])||result.updated!==true||result.loggedOut!==true)refuse('LOGIN_SERVER_RESPONSE_REFUSED');
   this.#phase='committed';this.#busy=false;return this.snapshot();
  }catch(error){
   if(this.#phase!=='cancelled'){
    this.#phase=error instanceof WalletLoginError&&Number.isInteger(error.status)&&error.status<500&&
     ['AUTH_RESET_REFUSED','AUTH_PASSWORD_INPUT_REFUSED','AUTH_RATE_LIMITED','AUTH_CSRF_REFUSED'].includes(error.code)?'waiting':'unknown';
   }
   throw error;
  }finally{this.#busy=false;code='';newPassword='';}
 }
 async cancel(){
  ++this.#epoch;
  if(this.#cancelling)return this.#cancelling;
  if(!this.#ticket){this.#phase='cancelled';return {cancelled:true,confirmationInProgress:false};}
  if(this.#phase==='committed')return {cancelled:false,confirmationInProgress:false,reconcileRequired:true};
  const ticket=this.#ticket;this.#phase='unknown';
  this.#cancelling=(async()=>{
   try{
    const result=await this.#request('password-reset/cancel',{challengeId:ticket.id});
    if(!result||typeof result.cancelled!=='boolean'||typeof result.confirmationInProgress!=='boolean'||
     result.cancelled&&result.confirmationInProgress||
     !result.cancelled&&result.reconcileRequired!==true)refuse('LOGIN_SERVER_RESPONSE_REFUSED');
    if(this.#phase!=='committed'&&result.cancelled){this.#phase='cancelled';this.#ticket=null;}
    return result;
   }catch(error){if(this.#phase!=='committed')this.#phase='unknown';throw error;}
   finally{this.#cancelling=null;}
  })();return this.#cancelling;
 }
 async #renewPreauth(){
  const bootstrap=await this.#request('bootstrap');
  if(typeof bootstrap.csrf!=='string'||!bootstrap.csrf)refuse('LOGIN_SERVICE_BINDING_REFUSED');
  if(bootstrap.entry!==undefined&&!(this.#tenant==='default'&&this.#base===''&&
   exact(bootstrap.entry,['schema','tenant'])&&bootstrap.entry.schema==='8415wallet-auth-entry/1'&&bootstrap.entry.tenant==='default'))
   refuse('LOGIN_SERVICE_BINDING_REFUSED');
  this.#csrf=bootstrap.csrf;
 }
 async status(){
  if(!this.#ticket)refuse('AUTH_RESET_RECONCILE_REQUIRED');
  let result;
  try{result=await this.#request('password-reset/status',{challengeId:this.#ticket.id});}
  catch(error){
   if(!(error instanceof WalletLoginError)||error.status!==403||error.code!=='AUTH_CSRF_REFUSED')throw error;
   // Reconcile only. A renewed preauth never resends a password, OTP or reset start.
   await this.#renewPreauth();result=await this.#request('password-reset/status',{challengeId:this.#ticket.id});
  }
  if(!result||!['pending','unknown','committed'].includes(result.state)||
   !exact(result,result.state==='committed'?['state','loggedOut']:['state'])||
   result.state==='committed'&&result.loggedOut!==true)refuse('LOGIN_SERVER_RESPONSE_REFUSED');
  if(result.state==='committed')this.#phase='committed';
  else if(this.#phase!=='committed'&&result.state==='unknown')this.#phase='unknown';
  return this.snapshot();
 }
}

