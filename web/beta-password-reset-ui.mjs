/** Test reset presentation only; all mutation authority remains in the original service. */
import {getLocale,paint,presentation} from './i18n.mjs';
/** One code send per 60 s; the panel counts down locally and never claims delivery. */
export const BETA_RESET_RESEND_MS=60000;
export const BETA_RESET_TEXT=Object.freeze({
  "en": {
    "title": "Test password reset",
    "help": "Email OTP only in this explicitly enabled test profile. Recover the existing account; do not register another account.",
    "identifier": "Existing wallet name, email or address",
    "code": "Enter one-time code (OTP)",
    "resendWait": "You can request a new code in {seconds} s",
    "codeValid": "Code valid for {seconds} s",
    "rateLimited": "A code was requested too recently. Wait for the countdown before requesting another.",
    "password": "New password",
    "confirmPassword": "Confirm new password",
    "start": "Request reset code",
    "confirm": "Reset password",
    "status": "Check submitted reset",
    "cancel": "Close / cancel",
    "ready": "Enter the existing wallet identity to request its reset code.",
    "waiting": "If this account is eligible, check its previously verified email. This response does not confirm delivery.",
    "done": "Password update confirmed. Sign in again. No session or transaction permission was created.",
    "unknown": "The submitted result is unresolved. Check the original reset result before attempting another change.",
    "unavailable": "Email OTP reset is unavailable here. No credential change is confirmed.",
    "invalid": "Enter an existing identifier, eight-digit code and matching passwords of at least 8 characters using at least two of uppercase letters, lowercase letters, digits and special symbols.",
    "expired": "The code expired. An unresolved submitted result still requires reconciliation.",
    "refused": "Verification was not accepted. Check the code and expiry; no account details are disclosed.",
    "pending": "Waiting for the original result."
  },
  "zh-Hans": {
    "title": "测试版密码重设",
    "help": "仅在明确启用的测试配置中使用邮箱 OTP。恢复已有账户，不注册替代账户。",
    "identifier": "已有钱包名、邮箱或地址",
    "code": "输入一次性验证码 OTP",
    "resendWait": "{seconds} 秒后可再次获取验证码",
    "codeValid": "验证码有效期剩余 {seconds} 秒",
    "rateLimited": "获取验证码过于频繁，请等待倒计时结束后再试。",
    "password": "新密码",
    "confirmPassword": "确认新密码",
    "start": "获取重设验证码",
    "confirm": "重设密码",
    "status": "核对已提交的重设",
    "cancel": "关闭／取消",
    "ready": "输入已有钱包身份以获取其重设验证码。",
    "waiting": "如果该账户符合测试重设条件，请查收原先已验证的邮箱。本响应不证明邮件已送达。",
    "done": "密码更新已确认。请重新登录；未创建会话或交易权限。",
    "unknown": "已提交结果尚未确定。尝试其他更改前，请先核对原重设结果。",
    "unavailable": "此环境的邮箱 OTP 重设不可用，尚未确认任何认证资料更改。",
    "invalid": "请输入已有身份、八位验证码及一致且至少十二个字符的新密码。",
    "expired": "验证码已过期；已提交但未确定的结果仍须对账。",
    "refused": "核验未获接受。请检查验证码和有效期；不披露账户详情。",
    "pending": "正在等待原请求结果。"
  },
  "zh-Hant": {
    "title": "測試版密碼重設",
    "help": "僅在明確啟用的測試設定中使用郵箱 OTP。復原既有帳戶，不註冊替代帳戶。",
    "identifier": "既有錢包名稱、郵箱或地址",
    "code": "輸入一次性驗證碼 OTP",
    "resendWait": "{seconds} 秒後可再次取得驗證碼",
    "codeValid": "驗證碼有效期剩餘 {seconds} 秒",
    "rateLimited": "取得驗證碼過於頻繁，請等待倒數結束後再試。",
    "password": "新密碼",
    "confirmPassword": "確認新密碼",
    "start": "取得重設驗證碼",
    "confirm": "重設密碼",
    "status": "核對已提交的重設",
    "cancel": "關閉／取消",
    "ready": "輸入既有錢包身分以取得其重設驗證碼。",
    "waiting": "若該帳戶符合測試重設條件，請查收原先已驗證的郵箱。本回應不證明郵件已送達。",
    "done": "密碼更新已確認。請重新登入；未建立工作階段或交易權限。",
    "unknown": "已提交結果尚未確定。嘗試其他變更前，請先核對原重設結果。",
    "unavailable": "此環境的郵箱 OTP 重設無法使用，尚未確認任何驗證資料變更。",
    "invalid": "請輸入既有身分、八位驗證碼及一致且至少十二個字元的新密碼。",
    "expired": "驗證碼已過期；已提交但未確定的結果仍須對帳。",
    "refused": "驗證未獲接受。請檢查驗證碼及有效期；不揭露帳戶詳情。",
    "pending": "正在等候原請求結果。"
  },
  "fr": {
    "title": "Réinitialisation du mot de passe de test",
    "help": "OTP par courriel uniquement dans ce profil de test explicitement activé. Récupérez le compte existant sans en créer un autre.",
    "identifier": "Nom, courriel ou adresse du portefeuille existant",
    "code": "Saisir le code à usage unique (OTP)",
    "resendWait": "Vous pourrez demander un nouveau code dans {seconds} s",
    "codeValid": "Code valable encore {seconds} s",
    "rateLimited": "Un code a été demandé trop récemment. Attendez la fin du compte à rebours.",
    "password": "Nouveau mot de passe",
    "confirmPassword": "Confirmer le nouveau mot de passe",
    "start": "Demander le code",
    "confirm": "Réinitialiser le mot de passe",
    "status": "Vérifier la réinitialisation soumise",
    "cancel": "Fermer / annuler",
    "ready": "Saisissez l’identité du portefeuille existant pour demander son code.",
    "waiting": "Si ce compte est admissible, consultez son courriel déjà vérifié. Cette réponse ne confirme pas la livraison.",
    "done": "Mise à jour confirmée. Reconnectez-vous. Aucune session ni autorisation de transaction n’a été créée.",
    "unknown": "Le résultat soumis reste indéterminé. Vérifiez l’opération originale avant toute autre modification.",
    "unavailable": "La réinitialisation par courriel est indisponible ici. Aucune modification des identifiants n’est confirmée.",
    "invalid": "Saisissez un identifiant existant, un code à huit chiffres et deux mots de passe identiques d’au moins douze caractères.",
    "expired": "Le code a expiré. Un résultat soumis indéterminé doit toujours être rapproché.",
    "refused": "La vérification n’a pas été acceptée. Vérifiez le code et son expiration ; aucun détail du compte n’est divulgué.",
    "pending": "En attente du résultat original."
  },
  "es": {
    "title": "Restablecimiento de contraseña de prueba",
    "help": "Solo OTP por correo en este perfil de prueba habilitado expresamente. Recupera la cuenta existente sin registrar otra.",
    "identifier": "Nombre, correo o dirección de la cartera existente",
    "code": "Introducir el código de un solo uso (OTP)",
    "resendWait": "Podrás solicitar un código nuevo en {seconds} s",
    "codeValid": "El código es válido durante {seconds} s más",
    "rateLimited": "Se solicitó un código hace muy poco. Espera a que termine la cuenta atrás.",
    "password": "Contraseña nueva",
    "confirmPassword": "Confirmar contraseña nueva",
    "start": "Solicitar código",
    "confirm": "Restablecer contraseña",
    "status": "Comprobar el cambio enviado",
    "cancel": "Cerrar / cancelar",
    "ready": "Introduce la identidad de la cartera existente para solicitar su código.",
    "waiting": "Si la cuenta cumple los requisitos, revisa su correo previamente verificado. Esta respuesta no confirma la entrega.",
    "done": "Cambio confirmado. Inicia sesión de nuevo. No se creó ninguna sesión ni permiso de transacción.",
    "unknown": "El resultado enviado sigue sin determinar. Comprueba el cambio original antes de intentar otro.",
    "unavailable": "El restablecimiento por correo no está disponible aquí. No se ha confirmado ningún cambio de credenciales.",
    "invalid": "Introduce un identificador existente, un código de ocho dígitos y contraseñas iguales de al menos doce caracteres.",
    "expired": "El código ha caducado. Un resultado enviado sin determinar aún requiere conciliación.",
    "refused": "No se aceptó la verificación. Comprueba el código y su vigencia; no se revelan datos de la cuenta.",
    "pending": "Esperando el resultado original."
  },
  "ja": {
    "title": "テスト版パスワード再設定",
    "help": "明示的に有効化されたテスト設定でのみメール OTP を使用します。別のアカウントを登録せず、既存アカウントを復旧します。",
    "identifier": "既存ウォレット名、メールまたはアドレス",
    "code": "ワンタイム認証コード（OTP）を入力",
    "resendWait": "{seconds} 秒後に新しいコードを取得できます",
    "codeValid": "コードの有効期限は残り {seconds} 秒",
    "rateLimited": "コードの要求が短時間に集中しています。カウントダウンの終了をお待ちください。",
    "password": "新しいパスワード",
    "confirmPassword": "新しいパスワードを確認",
    "start": "再設定コードを取得",
    "confirm": "パスワードを再設定",
    "status": "送信済みの再設定を確認",
    "cancel": "閉じる／キャンセル",
    "ready": "既存ウォレットの識別情報を入力してコードを取得してください。",
    "waiting": "対象のアカウントであれば、確認済みのメールを確認してください。この応答はメール配信の完了を示しません。",
    "done": "パスワード更新を確認しました。再度ログインしてください。セッションや取引権限は作成されていません。",
    "unknown": "送信済みの結果は未確定です。他の変更を試す前に元の処理結果を確認してください。",
    "unavailable": "この環境ではメール OTP による再設定を利用できません。認証情報の変更は確認されていません。",
    "invalid": "既存の識別情報、8桁のコード、12文字以上の一致するパスワードを入力してください。",
    "expired": "コードの有効期限が切れました。未確定の送信結果は引き続き照合が必要です。",
    "refused": "検証は受け付けられませんでした。コードと有効期限を確認してください。アカウントの詳細は開示されません。",
    "pending": "元の処理結果を待っています。"
  }
});
export function mountBetaPasswordResetPanel({document,host,client,available,identifier='',labels=null,acquire=()=>true,release=()=>{},onClose=()=>{},clock=Date.now,window=globalThis}){
 const root=document.createElement('section');root.className='card';root.id='beta-password-reset-panel';root.setAttribute('aria-labelledby','beta-password-reset-title');
 const heading=document.createElement('h3');heading.id='beta-password-reset-title';
 const help=document.createElement('p'),status=document.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const resendNote=document.createElement('p'),validityNote=document.createElement('p');
 resendNote.id='beta-reset-resend-note';resendNote.className='muted';resendNote.hidden=true;
 validityNote.id='beta-reset-validity-note';validityNote.className='muted';validityNote.hidden=true;
 let resendAt=0;
 const controls={},buttons={};let closed=false,busy=false,timer=null,statusKey=available?'ready':'unavailable';
 const raw=key=>{const current=BETA_RESET_TEXT[getLocale()]??BETA_RESET_TEXT.en;return labels?.[getLocale()]?.[key]??labels?.en?.[key]??current[key];};
 const text=key=>presentation(()=>raw(key));
 const counted=(key,seconds)=>presentation(()=>String(raw(key)).replace('{seconds}',String(seconds)));
 const label=(element,key)=>paint(element,text(key));
 label(heading,'title');label(help,'help');root.append(heading,help);
 let codeRow=null;
 for(const [name,type,autocomplete,max]of [['identifier','text','username',254],['code','password','one-time-code',8],['password','password','new-password',1024],['confirmPassword','password','new-password',1024]]){
  const row=document.createElement('label'),span=document.createElement('span'),input=document.createElement('input');
  label(span,name);input.id='beta-reset-'+name;input.type=type;input.autocomplete=autocomplete;input.maxLength=max;input.spellcheck=false;
  if(name==='code')input.inputMode='numeric';if(name==='identifier')input.value=identifier;
  row.append(span,input);controls[name]=input;
  if(name==='code'){codeRow=document.createElement('div');codeRow.className='beta-reset-otp-row';codeRow.append(row);root.append(codeRow);}
  else root.append(row);
 }
 const actions=document.createElement('div');actions.className='actions';
 for(const name of ['start','confirm','status','cancel']){const button=document.createElement('button');button.type='button';button.id='beta-reset-'+name;label(button,name);buttons[name]=button;if(name!=='start')actions.append(button);}
 // The request button shares the OTP row and always follows the input.
 codeRow.append(buttons.start);
 root.append(actions,resendNote,validityNote,status);host.append(root);
 const clearSecrets=()=>{for(const name of ['code','password','confirmPassword'])controls[name].value='';};
 const render=()=>{
  if(closed)return;
  const state=client.snapshot(),time=clock();
  const expired=state.phase==='waiting'&&state.expiresAt<=time,wait=Math.max(0,resendAt-time);
  buttons.start.disabled=!available||busy||wait>0||['unknown','confirming'].includes(state.phase);
  buttons.confirm.disabled=!available||busy||state.phase!=='waiting'||expired;
  buttons.status.disabled=busy||!['unknown','confirming'].includes(state.phase);
  controls.identifier.disabled=busy||['unknown','confirming'].includes(state.phase);
  for(const name of ['code','password','confirmPassword'])controls[name].disabled=!available||busy||state.phase!=='waiting'||expired;
  if(wait>0){paint(resendNote,counted('resendWait',Math.ceil(wait/1000)));resendNote.hidden=false;buttons.start.setAttribute('aria-describedby',resendNote.id);}
  else{resendNote.hidden=true;paint(resendNote,'');buttons.start.removeAttribute?.('aria-describedby');}
  if(state.phase==='waiting'&&!expired){paint(validityNote,counted('codeValid',Math.ceil((state.expiresAt-time)/1000)));validityNote.hidden=false;controls.code.setAttribute('aria-describedby',validityNote.id);}
  else{validityNote.hidden=true;paint(validityNote,'');controls.code.removeAttribute?.('aria-describedby');}
  if(expired){clearSecrets();statusKey='expired';}
  else if(state.phase==='committed')statusKey='done';
  else if(state.phase==='unknown')statusKey='unknown';
  label(status,statusKey);
  window.clearTimeout(timer);
  const delays=[];
  if(state.phase==='waiting'&&!expired)delays.push(state.expiresAt-time,1000);
  if(wait>0)delays.push(wait,1000);
  if(delays.length)timer=window.setTimeout(()=>render(),Math.max(0,Math.min(...delays)));
 };
 async function run(action){
  if(closed||busy||!available)return;
  if(action==='start'&&resendAt>clock())return;
  const state=client.snapshot();
  if(action==='confirm'&&(state.phase!=='waiting'||state.expiresAt<=clock())){clearSecrets();render();return;}
  let code=controls.code.value,password=controls.password.value,confirmation=controls.confirmPassword.value;
  if(action==='start'&&!controls.identifier.value.trim()||action==='confirm'&&
   (!/^\d{8}$/.test(code)||password.length<12||new TextEncoder().encode(password).length>1024||password!==confirmation)){
   clearSecrets();statusKey='invalid';render();return;
  }
  const lock=acquire();if(lock===null){clearSecrets();return;}
  busy=true;clearSecrets();statusKey='pending';render();
  try{
   if(action==='start'){await client.start(controls.identifier.value);resendAt=clock()+BETA_RESET_RESEND_MS;statusKey='waiting';}
   else if(action==='confirm'){await client.confirm({code,newPassword:password});statusKey='done';}
   else await client.status();
  }catch(error){
   if(error?.code==='AUTH_RATE_LIMITED'){resendAt=Math.max(resendAt,clock()+BETA_RESET_RESEND_MS);statusKey='rateLimited';}
   else statusKey=client.phase==='unknown'?'unknown':error?.code==='AUTH_RESET_EXPIRED'?'expired':
    ['AUTH_EMAIL_UNAVAILABLE','AUTH_RESET_MODE_UNAVAILABLE'].includes(error?.code)?'unavailable':'refused';
  }finally{code='';password='';confirmation='';busy=false;release(lock);render();}
 }
 for(const name of ['start','confirm','status'])buttons[name].addEventListener('click',()=>run(name));
 function close(notify=false){
  if(closed)return;closed=true;window.clearTimeout(timer);clearSecrets();controls.identifier.value='';
  root.replaceChildren();root.remove();void client.cancel().catch(()=>{});if(notify)onClose();
 }
 buttons.cancel.addEventListener('click',()=>close(true));
 render();heading.focus?.();
 return Object.freeze({close,snapshot:()=>client.snapshot()});
}

