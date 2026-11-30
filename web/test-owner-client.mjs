/** Temporary test ownership flow. No secrets are logged or persisted by this client. */
import {AccountAuthClient} from './account-auth.mjs';
import {WalletLoginError} from './login-core.mjs';
export const TEST_OWNER_TEXT=Object.freeze({
 en:{unavailable:"Password setup is temporarily unavailable: verification email is not ready. No password change has been submitted. Refresh this page after the service is restored to try again.",login:'Temporary test access',title:'Set the first owner password',help:'For an existing test wallet only. The approved handover and email OTP set a real password and revoke temporary access.',start:'Start owner handover',waiting:'Check the approved email for the OTP. Delivery is not confirmed by this page.',ready:'Use the existing wallet identifier. No old password or authenticator is required.',pending:'Waiting for the approved handover.'},
 'zh-Hans':{unavailable:"首次密码设置暂不可用：验证邮件尚未就绪。尚未提交密码更改。服务恢复后，请刷新本页重试。",login:'临时测试访问',title:'设置首次接管密码',help:'仅用于已有测试钱包。核准本次交接并验证邮箱 OTP 后设置真实密码，撤销临时访问。',start:'开始接管',waiting:'请查收获准邮箱中的 OTP。本页面不证明邮件送达。',ready:'输入已有钱包标识，无需旧密码或验证器。',pending:'等待核准本次交接。'},
 'zh-Hant':{unavailable:"首次密碼設定暫不可用：驗證郵件尚未就緒。尚未提交密碼變更。服務恢復後，請重新整理本頁再試。",login:'臨時測試存取',title:'設定首次接管密碼',help:'僅用於既有測試錢包。核准本次交接並驗證郵箱 OTP 後設定真實密碼，撤銷臨時存取。',start:'開始接管',waiting:'請查收獲准郵箱中的 OTP。本頁面不證明郵件送達。',ready:'輸入既有錢包識別資料，無需舊密碼或驗證器。',pending:'等候核准本次交接。'},
 fr:{unavailable:"La configuration du mot de passe est temporairement indisponible : le courriel de vérification n’est pas prêt. Aucune modification du mot de passe n’a été soumise. Actualisez cette page après le rétablissement du service.",login:'Accès temporaire de test',title:'Définir le premier mot de passe',help:'Portefeuille de test existant uniquement. La remise approuvée et l’OTP par courriel établissent le mot de passe et révoquent l’accès temporaire.',start:'Commencer la remise',waiting:'Consultez le courriel approuvé pour l’OTP. Cette page ne confirme pas la livraison.',ready:'Utilisez l’identifiant existant sans ancien mot de passe ni authentificateur.',pending:'En attente de la remise approuvée.'},
 es:{unavailable:"La configuración de la contraseña no está disponible temporalmente: el correo de verificación no está listo. No se ha enviado ningún cambio de contraseña. Actualiza esta página cuando se restablezca el servicio.",login:'Acceso temporal de prueba',title:'Establecer la primera contraseña',help:'Solo para una cartera de prueba existente. La entrega aprobada y el OTP por correo establecen la contraseña y revocan el acceso temporal.',start:'Iniciar entrega',waiting:'Comprueba el correo aprobado para el OTP. Esta página no confirma la entrega.',ready:'Usa el identificador existente sin contraseña ni autenticador antiguos.',pending:'Esperando la entrega aprobada.'},
 ja:{unavailable:"確認メールを利用できないため、初回パスワード設定は一時的に利用できません。パスワード変更は送信されていません。サービス復旧後にこのページを更新して再試行してください。",login:'一時テストアクセス',title:'初回所有者パスワードを設定',help:'既存テストウォレット専用です。承認された引き渡しとメール OTP によりパスワードを設定し、一時アクセスを取り消します。',start:'引き渡しを開始',waiting:'承認済みメールの OTP を確認してください。このページは配信完了を示しません。',ready:'既存ウォレットの識別情報を使用します。旧パスワードや認証器は不要です。',pending:'承認された引き渡しを待っています。'}
});
export class TestOwnerResetClient{
 #client;#ticket=null;#phase='idle';#epoch=0;#busy=false;#pending;
 constructor(options,onPending=()=>{}){this.#client=new AccountAuthClient(options);this.#pending=onPending;}
 get phase(){return this.#phase;}
 snapshot(){return Object.freeze({phase:this.#phase,expiresAt:this.#ticket?.expiresAt??null,pending:this.#busy});}
 async start(identifier){
  if(this.#busy||['unknown','confirming'].includes(this.#phase))throw new WalletLoginError('AUTH_RESET_PENDING');
  this.#busy=true;const epoch=++this.#epoch;
  try{
   const r=await this.#client.beginTestOwner('reset',identifier);
   if(r.purpose!=='owner-takeover'||!/^[A-Za-z0-9_-]{43}$/.test(r.requestId??'')||!/^[a-f0-9]{64}$/.test(r.contextDigest??'')||!Number.isSafeInteger(r.expiresAt))throw new WalletLoginError('LOGIN_SERVICE_BINDING_REFUSED');
   this.#ticket=r;this.#phase='awaiting-operator';this.#pending(Object.freeze({...r}));
   while(epoch===this.#epoch&&Date.now()<r.expiresAt){
    const v=await this.#client.testOwner('reset/verify',{requestId:r.requestId});
    if(epoch!==this.#epoch)throw new WalletLoginError('LOGIN_CANCELLED');
    if(v.state==='waiting-otp'&&Number.isSafeInteger(v.expiresAt)){this.#ticket={...r,expiresAt:v.expiresAt};this.#phase='waiting';return this.snapshot();}
    if(v.state!=='awaiting-operator')throw new WalletLoginError('LOGIN_SERVER_RESPONSE_REFUSED');
    await new Promise(resolve=>setTimeout(resolve,3000));
   }
   throw new WalletLoginError('AUTH_RESET_EXPIRED');
  }catch(e){if(epoch===this.#epoch)this.#phase='refused';throw e;}finally{this.#busy=false;}
 }
 async confirm(body){
  if(this.#phase!=='waiting'||this.#busy||Date.now()>=this.#ticket.expiresAt)throw new WalletLoginError('AUTH_RESET_EXPIRED');
  this.#busy=true;this.#phase='confirming';
  try{
   const v=await this.#client.testOwner('reset/confirm',{requestId:this.#ticket.requestId,...body});
   if(v.updated!==true||v.loggedOut!==true||v.testAccessRevoked!==true)throw new WalletLoginError('LOGIN_SERVER_RESPONSE_REFUSED');
   this.#phase='committed';return v;
  }catch(e){this.#phase='unknown';throw e;}finally{body.code='';body.newPassword='';this.#busy=false;}
 }
 async status(){
  if(!this.#ticket||!['unknown','confirming'].includes(this.#phase))throw new WalletLoginError('AUTH_RESET_PENDING');
  const v=await this.#client.testOwner('reset/status',{requestId:this.#ticket.requestId});
  if(v.state==='committed')this.#phase='committed';return v;
 }
 async cancel(){
  this.#epoch++;const t=this.#ticket;
  if(!t)return {cancelled:true};
  const v=await this.#client.testOwner('reset/cancel',{requestId:t.requestId});
  if(v.cancelled===true)this.#phase='cancelled';return v;
 }
}
