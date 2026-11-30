/** Presentation of existing certificate-login availability only.
 * The real adapter still performs fresh capability, challenge and proof checks. */
export const CA_LOGIN_TEXT=Object.freeze({
 en:{checking:'Checking certificate sign-in availability.',service:'Certificate sign-in is unavailable for this service. Use another configured sign-in method.',device:'Certificate sign-in is unavailable on this device. Use another configured sign-in method.'},
 'zh-Hans':{checking:'正在检查证书登录是否可用。',service:'此服务暂不支持证书登录，请使用其他已配置的登录方式。',device:'此设备暂不支持证书登录，请使用其他已配置的登录方式。'},
 'zh-Hant':{checking:'正在檢查憑證登入是否可用。',service:'此服務暫不支援憑證登入，請使用其他已設定的登入方式。',device:'此裝置暫不支援憑證登入，請使用其他已設定的登入方式。'},
 fr:{checking:'Vérification de la connexion par certificat.',service:'La connexion par certificat est indisponible pour ce service. Utilisez une autre méthode configurée.',device:'La connexion par certificat est indisponible sur cet appareil. Utilisez une autre méthode configurée.'},
 es:{checking:'Comprobando el acceso con certificado.',service:'El acceso con certificado no está disponible en este servicio. Utiliza otro método configurado.',device:'El acceso con certificado no está disponible en este dispositivo. Utiliza otro método configurado.'},
 ja:{checking:'証明書ログインの利用可否を確認しています。',service:'このサービスでは証明書ログインを利用できません。設定済みの別のログイン方法を使用してください。',device:'この端末では証明書ログインを利用できません。設定済みの別のログイン方法を使用してください。'}
});
export function caLoginAvailability(capabilities,bridge){
 if(capabilities===null)return Object.freeze({available:false,reason:'checking'});
 if(capabilities?.independentCaLogin!=='v1')return Object.freeze({available:false,reason:'service'});
 if(bridge?.version!=='8415wallet-ca/1'||typeof bridge.signChallenge!=='function')return Object.freeze({available:false,reason:'device'});
 return Object.freeze({available:true,reason:null});
}
export function applyCaLoginAvailability({button,help,method,capabilities,bridge,busy=false,paint,locale='en'}){
 const state=method==='ca'?caLoginAvailability(capabilities,bridge):{available:true,reason:null};
 button.disabled=busy||!state.available;
 if(!state.available){
  help.setAttribute('role','status');button.setAttribute('aria-describedby',help.id);
  paint(help,locale=>(CA_LOGIN_TEXT[locale]??CA_LOGIN_TEXT.en)[state.reason]);
 }else{
  help.removeAttribute('role');button.removeAttribute('aria-describedby');
 }
 return state;
}
