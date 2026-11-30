import {WalletLoginError} from './login-core.mjs';
export const CREDENTIAL_SELECTION_TEXT=Object.freeze({
 en:{title:'Choose your authenticated account and network',placeholder:'Select account and network',confirm:'Continue',cancel:'Cancel',empty:'Enter the password or authenticator code for the selected method.'},
 'zh-Hans':{title:'选择已认证的账户与网络',placeholder:'选择账户与网络',confirm:'继续',cancel:'取消',empty:'请输入所选登录方式的密码或认证器代码。'},
 'zh-Hant':{title:'選擇已認證的帳戶與網路',placeholder:'選擇帳戶與網路',confirm:'繼續',cancel:'取消',empty:'請輸入所選登入方式的密碼或驗證器代碼。'},
 fr:{title:'Choisir le compte et le réseau authentifiés',placeholder:'Sélectionner le compte et le réseau',confirm:'Continuer',cancel:'Annuler',empty:'Saisissez le mot de passe ou le code de votre méthode de connexion.'},
 es:{title:'Elige tu cuenta y red autenticadas',placeholder:'Selecciona la cuenta y la red',confirm:'Continuar',cancel:'Cancelar',empty:'Introduce la contraseña o el código del método seleccionado.'},
 ja:{title:'認証済みのアカウントとネットワークを選択',placeholder:'アカウントとネットワークを選択',confirm:'続行',cancel:'キャンセル',empty:'選択した方法のパスワードまたは認証コードを入力してください。'}
});
export const credentialSelectionText=locale=>CREDENTIAL_SELECTION_TEXT[locale]??CREDENTIAL_SELECTION_TEXT.en;
/** Called only after credential verification. Never enumerate accounts from a public identifier. */
export function chooseAuthenticatedWallet({document,root,wallets,signal,expiresAt,now=Date.now,window=globalThis}){
 if(!root||!Array.isArray(wallets)||wallets.length<1||wallets.length>64)return Promise.reject(new WalletLoginError('LOGIN_WALLET_SELECTION_REQUIRED'));
 if(signal?.aborted)return Promise.reject(new WalletLoginError('LOGIN_CANCELLED'));
 if(!Number.isSafeInteger(expiresAt)||expiresAt<=now())return Promise.reject(new WalletLoginError('LOGIN_EXPIRED'));
 if(wallets.length===1)return Promise.resolve(wallets[0]);
 return new Promise((resolve,reject)=>{
  const text=credentialSelectionText(document.documentElement.lang),section=document.createElement('section'),
   heading=document.createElement('h3'),select=document.createElement('select'),confirm=document.createElement('button'),cancel=document.createElement('button');
  section.className='card';section.setAttribute('data-authenticated-wallet-selection','');
  heading.textContent=text.title;select.setAttribute('aria-label',text.title);
  const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=text.placeholder;select.append(placeholder);select.value='';
  wallets.forEach((wallet,index)=>{const option=document.createElement('option');option.value=String(index);option.textContent=wallet.account+' · chainId '+wallet.chainId;select.append(option);});
  confirm.type=cancel.type='button';confirm.textContent=text.confirm;cancel.textContent=text.cancel;confirm.disabled=true;
  section.append(heading,select,confirm,cancel);root.append(section);select.focus?.();
  let settled=false,timer;
  const finish=(value,error)=>{if(settled)return;settled=true;window.clearTimeout(timer);signal?.removeEventListener('abort',abort);section.replaceChildren();section.remove();error?reject(error):resolve(value);};
  const abort=()=>finish(null,new WalletLoginError('LOGIN_CANCELLED'));
  select.addEventListener('change',()=>{const index=Number(select.value);confirm.disabled=select.value===''||String(index)!==select.value||!wallets[index];});
  confirm.addEventListener('click',()=>{
   if(signal?.aborted)return abort();
   if(now()>=expiresAt)return finish(null,new WalletLoginError('LOGIN_EXPIRED'));
   const index=Number(select.value);if(select.value===''||String(index)!==select.value||!wallets[index])return;
   finish(wallets[index]);
  });
  cancel.addEventListener('click',abort);signal?.addEventListener('abort',abort,{once:true});
  timer=window.setTimeout(()=>finish(null,new WalletLoginError('LOGIN_EXPIRED')),Math.max(0,expiresAt-now()));
  if(signal?.aborted)abort();
 });
}
