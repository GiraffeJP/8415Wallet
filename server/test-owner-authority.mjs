/** Root-owned authorization for temporary access to existing test identities.
 * HTTP fields, UI flags and copied JSON never create this capability. */
import * as filesystem from 'node:fs';
import {dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {normalizeEmail} from './mail-otp.mjs';
const bindings=new WeakMap(),id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const fail=code=>{throw Error('TEST_OWNER_'+code);},check=(ok,code)=>{if(!ok)fail(code);};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys.slice().sort().join(',');
const TESTNET_CHAIN_IDS=Object.freeze(['560048','11155111','84532','31337']);
export const TEST_TENANT_ID='test';
const canonical=v=>JSON.stringify(v),sha=v=>createHash('sha256').update(v).digest('hex');
export function testOwnerContextDigest(context){
 check(exact(context,['schema','policyId','requestId','purpose','tenant','origin','username','account','chainId','preauthDigest','revision','issuedAt','expiresAt']),'CONTEXT_REFUSED');
 const keys=['schema','policyId','requestId','purpose','tenant','origin','username','account','chainId','preauthDigest','revision','issuedAt','expiresAt'];
 return sha(canonical(Object.fromEntries(keys.map(k=>[k,context[k]]))));
}
export function testOwnerAuthorityBinding(value){const bound=bindings.get(value);check(bound,'UNVERIFIED_AUTHORITY');return bound;}
export function isProductionWalletHost(hostname){return typeof hostname==='string'&&(hostname==='8415wallet.com'||hostname.endsWith('.8415wallet.com'));}
/** Filesystem/clock injection is used by isolated tests. The installed entry
 * supplies no overrides; there are no CLI path or environment overrides. */
export function loadTestOwnerAuthority({tenant,origin,accounts},{fs=filesystem,getuid=()=>process.getuid?.(),geteuid=()=>process.geteuid?.(),now=Date.now,audit=undefined}={}){
 check(getuid()===0&&geteuid()===0,'ROOT_SERVICE_REQUIRED');
 check(/^[a-z][a-z0-9-]{0,47}$/.test(tenant??'')&&new URL(origin).origin===origin&&new URL(origin).protocol==='https:','INSTANCE_REFUSED');
 const configRoot='/etc/8415wallet-auth-'+tenant,policyPath=configRoot+'/test-owner-access.json',approvalRoot='/var/lib/8415wallet-auth-'+tenant+'/test-owner-approvals';
 const read=(path,limit=65536)=>{
  for(let parent=dirname(path);;parent=dirname(parent)){
   const s=fs.lstatSync(parent);check(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===0&&s.gid===0&&!(s.mode&0o022)&&fs.realpathSync(parent)===parent,'DIRECTORY_REFUSED');
   if(parent===dirname(parent))break;
  }
  const fd=fs.openSync(path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{const s=fs.fstatSync(fd);check(s.isFile()&&s.uid===0&&s.gid===0&&s.nlink===1&&(s.mode&0o7777)===(path===policyPath?0o400:0o600)&&s.size>0&&s.size<=limit,'FILE_REFUSED');return JSON.parse(fs.readFileSync(fd,'utf8'));}
  finally{fs.closeSync(fd);}
 };
 let terminated=false,initialId=null,initialFingerprint=null;
 const scope=(profileOnly=false)=>{
  check(!terminated||profileOnly,'TERMINATED');
  let p;try{p=read(policyPath);}catch(e){terminated=true;throw e;}
  check(exact(p,['schema','id','tenant','origin','accounts','issuedAt','revoked','realAssetsObserved','stopOnRealAssets','initialEmail']),'POLICY_REFUSED');
  check(p.schema==='8415wallet-test-owner-access/1'&&id(p.id)&&p.tenant===tenant&&p.origin===origin&&p.stopOnRealAssets===true&&typeof p.revoked==='boolean'&&typeof p.realAssetsObserved==='boolean'&&Number.isSafeInteger(p.issuedAt)&&p.issuedAt<=now(),'POLICY_REFUSED');
  if(p.revoked||p.realAssetsObserved)terminated=true;
  check(!terminated||profileOnly,'TERMINATED');
  const fingerprint=sha(canonical({...p,revoked:false,realAssetsObserved:false}));
  if(initialFingerprint===null)initialFingerprint=fingerprint;check(fingerprint===initialFingerprint,'POLICY_CHANGED');
  if(initialId===null)initialId=p.id;check(p.id===initialId,'POLICY_CHANGED');
  check(Array.isArray(p.accounts)&&p.accounts.length>0&&p.accounts.length<=3,'POLICY_REFUSED');
  check(typeof p.initialEmail==='string'&&normalizeEmail(p.initialEmail)===p.initialEmail,'EMAIL_CONFIGURATION_REFUSED');
  const users=new Map(),seen=new Set();
  for(const item of p.accounts){
   check(exact(item,['username','account','chainId'])&&typeof item.username==='string'&&!seen.has(item.username)&&typeof item.account==='string'&&/^0x[a-fA-F0-9]{40}$/.test(item.account)&&!/^0x0{40}$/i.test(item.account)&&TESTNET_CHAIN_IDS.includes(item.chainId),'TEST_SCOPE_REFUSED');
   const known=accounts.find(a=>a.username===item.username);
   check(known&&known.wallets.every(w=>TESTNET_CHAIN_IDS.includes(w.chainId))&&known.wallets.some(w=>w.account.toLowerCase()===item.account.toLowerCase()&&w.chainId===item.chainId),'TEST_SCOPE_REFUSED');
   seen.add(item.username);users.set(item.username,Object.freeze({...item,account:item.account.toLowerCase()}));
  }
  return {policyId:p.id,users,initialEmail:p.initialEmail};
 };
 try{scope(true);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 // Production-origin test access is permitted only through the root-owned policy,
 // root-written short-lived approvals and testnet-only accounts.
 check(Array.isArray(accounts)&&accounts.every(a=>Array.isArray(a?.wallets)&&a.wallets.every(w=>TESTNET_CHAIN_IDS.includes(w?.chainId))),'MAINNET_CONFIGURATION_REFUSED');
 const auditPath='/var/lib/8415wallet-auth-'+tenant+'/test-owner-audit.jsonl';
 let sink=null;
 if(typeof audit==='function')sink=audit;
 else if(fs===filesystem)sink=line=>{
  for(let parent=dirname(auditPath);;parent=dirname(parent)){
   const s=fs.lstatSync(parent);check(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===0&&s.gid===0&&!(s.mode&0o022)&&fs.realpathSync(parent)===parent,'DIRECTORY_REFUSED');
   if(parent===dirname(parent))break;
  }
  const fd=fs.openSync(auditPath,fs.constants.O_WRONLY|fs.constants.O_APPEND|fs.constants.O_CREAT|fs.constants.O_NOFOLLOW,0o600);
  try{const s=fs.fstatSync(fd);check(s.isFile()&&s.uid===0&&s.gid===0&&s.nlink===1&&(s.mode&0o7777)===0o600,'FILE_REFUSED');fs.writeSync(fd,line);fs.fsyncSync(fd);}
  finally{fs.closeSync(fd);}
 };
 const capability=Object.freeze({schema:'8415wallet-test-owner-authority/1'});
 bindings.set(capability,Object.freeze({
  audit(entry){
   check(exact(entry,['event','policyId','username','requestDigest','purpose']),'AUDIT_REFUSED');
   check(['login-requested','login-approved','session-issued','terminated'].includes(entry.event),'AUDIT_REFUSED');
   let event=entry.event,policyId=null,username=null,requestDigest=null,purpose=null;
   if(event==='terminated'){check(entry.policyId===null&&entry.username===null&&entry.requestDigest===null&&entry.purpose===null,'AUDIT_REFUSED');}
   else{
    check(entry.purpose==='test-login'||entry.purpose==='owner-takeover','AUDIT_REFUSED');
    check(typeof entry.requestDigest==='string'&&hash(entry.requestDigest),'AUDIT_REFUSED');
    check(typeof entry.username==='string','AUDIT_REFUSED');
    const p=scope();
    check(entry.policyId===p.policyId&&p.users.has(entry.username),'AUDIT_REFUSED');
    policyId=p.policyId;username=entry.username;requestDigest=entry.requestDigest;purpose=entry.purpose;
   }
   const record={schema:'8415wallet-test-owner-audit/1',at:now(),event,policyId,username,requestDigest,purpose};
   if(sink!==null){try{sink(JSON.stringify(record)+'\n');}catch(e){throw Error('TEST_OWNER_AUDIT_UNAVAILABLE');}}
  },
  initialEmail(username){const p=scope();check(p.users.has(username),'SCOPE_REFUSED');return p.initialEmail;},
  configuredUsers(){return Object.freeze([...scope(true).users.keys()]);},
  assertNoRealAssets(){scope();},
  observe(username){const p=scope(),selected=p.users.get(username);check(selected,'SCOPE_REFUSED');return Object.freeze({policyId:p.policyId,...selected});},
  verify(context){
   const p=scope(),selected=p.users.get(context?.username);
   check(selected&&context.schema==='8415wallet-test-owner-context/1'&&context.policyId===p.policyId&&context.tenant===tenant&&context.origin===origin&&context.account===selected.account&&context.chainId===selected.chainId&&['test-login','owner-takeover'].includes(context.purpose)&&id(context.requestId)&&hash(context.preauthDigest)&&Number.isSafeInteger(context.revision)&&context.revision>=0&&Number.isSafeInteger(context.issuedAt)&&Number.isSafeInteger(context.expiresAt)&&context.expiresAt>context.issuedAt&&context.expiresAt-context.issuedAt<=120000&&now()>=context.issuedAt&&now()<context.expiresAt,'CONTEXT_REFUSED');
   const digest=testOwnerContextDigest(context);let a;
   try{a=read(approvalRoot+'/'+context.requestId+'.json');}catch(e){if(e.code==='ENOENT')return null;throw e;}
   check(exact(a,['schema','policyId','requestId','purpose','contextDigest','issuedAt','expiresAt'])&&a.schema==='8415wallet-test-owner-approval/1'&&a.policyId===p.policyId&&a.requestId===context.requestId&&a.purpose===context.purpose&&a.contextDigest===digest&&Number.isSafeInteger(a.issuedAt)&&Number.isSafeInteger(a.expiresAt)&&a.issuedAt>=context.issuedAt&&a.expiresAt<=context.expiresAt&&a.expiresAt>a.issuedAt&&now()>=a.issuedAt&&now()<a.expiresAt,'APPROVAL_REFUSED');
   return Object.freeze({contextDigest:digest,policyId:p.policyId,expiresAt:Math.min(a.expiresAt,context.expiresAt)});
  },
  assertLive(username,policyId){const p=scope();check(p.policyId===policyId&&p.users.has(username),'SCOPE_REFUSED');},
 }));
 return capability;
}
