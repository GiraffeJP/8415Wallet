/** In-memory proof-of-account login for the static DApp. Not an API access token. */
import { authenticatedRoute } from './wallet-entry.mjs';
export class WalletLoginError extends Error {
  constructor(code) { super(code); this.name = 'WalletLoginError'; this.code = code; }
}
const insist = (ok, code) => { if (!ok) throw new WalletLoginError(code); };
const supportedChains = new Set(['1', '8453', '11155111', '84532', '560048', '31337']);
export const LOGIN_LIFETIME_MS = 15 * 60 * 1000;
export const CHALLENGE_LIFETIME_MS = 2 * 60 * 1000;
export function loginOrigin(value) {
  const url = new URL(value);
  insist(url.origin === value && !url.username && !url.password &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))), 'LOGIN_ORIGIN_REFUSED');
  return url;
}
export function loginMessage({ origin, account, chainId, nonce, issuedAt, expiresAt }) {
  const url = loginOrigin(origin);
  return `${url.origin} wants you to sign in with your Ethereum account:\n${account}\n\nLog in to 8415wallet to view assets and history. This does not authorize a transaction or standing access.\n\nURI: ${origin}\nVersion: 1\nChain ID: ${chainId}\nNonce: ${nonce}\nIssued At: ${new Date(issuedAt).toISOString()}\nExpiration Time: ${new Date(expiresAt).toISOString()}`;
}
/** EIP-191 EOA recovery or EIP-1271 verification on the selected chain. */
export async function verifyLoginSignature(provider, challenge, signature, crypto) {
  insist(typeof signature === 'string' && /^0x(?:[0-9a-fA-F]{2})+$/.test(signature) && signature.length <= 16386, 'LOGIN_SIGNATURE_REFUSED');
  const code = await provider.request({ method: 'eth_getCode', params: [challenge.account, 'latest'] });
  insist(typeof code === 'string' && /^0x(?:[0-9a-fA-F]{2})*$/.test(code), 'LOGIN_VERIFICATION_UNAVAILABLE');
  if (code === '0x') {
    let recovered;
    try { recovered = crypto.verifyMessage(challenge.message, signature); } catch { throw new WalletLoginError('LOGIN_SIGNATURE_REFUSED'); }
    insist(recovered.toLowerCase() === challenge.account.toLowerCase(), 'LOGIN_SIGNATURE_REFUSED');
    return 'eoa';
  }
  const abi = new crypto.Interface(['function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)']);
  let answer;
  try { answer = await provider.request({ method: 'eth_call', params: [{ to: challenge.account,
    data: abi.encodeFunctionData('isValidSignature', [crypto.hashMessage(challenge.message), signature]) }, 'latest'] }); }
  catch { throw new WalletLoginError('LOGIN_CONTRACT_SIGNATURE_REFUSED'); }
  insist(typeof answer === 'string' && /^0x1626ba7e0{56}$/i.test(answer), 'LOGIN_CONTRACT_SIGNATURE_REFUSED');
  return 'eip1271';
}
export class WalletLogin {
  #crypto; #origin; #now; #random; #epoch = 0; #session = null; #provider = null;
  #pending = null; #signing = false; #usedNonces = new Set(); #listeners = new Set(); #removeListeners = null; #observerGeneration = 0; #abort = null; #contractProof = null; #server = null; #revoking = Promise.resolve();
  constructor({ crypto, origin, now = Date.now, random = bytes => globalThis.crypto.getRandomValues(bytes) }) {
    this.#crypto = crypto; this.#origin = origin; this.#now = now; this.#random = random;
  }
  subscribe(listener) { this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  #notify(reason) { for (const listener of this.#listeners) listener(this.#session, reason); }
  logout(reason = 'LOGIN_REQUIRED') {
    if (this.#server) { const server = this.#server; this.#server = null; this.#revoking = Promise.resolve(server.logout()).catch(() => {}); }
    this.#epoch++; this.#pending = null; this.#session = null; this.#provider = null;
    this.#abort?.abort(); this.#abort = null; this.#contractProof = null;
    // Continue observing chain/disconnect while locked so an account-switch
    // handoff cannot retain a completed consent across an unseen chain change.
    this.#notify(reason);
  }
  assert(binding) {
    const session = this.#session, now = this.#now();
    if (!session) throw new WalletLoginError('LOGIN_REQUIRED');
    if (now < session.issuedAt || now >= session.expiresAt || this.#origin() !== session.origin) {
      this.logout('LOGIN_EXPIRED'); throw new WalletLoginError('LOGIN_EXPIRED');
    }
    insist(!binding || (binding.id === session.id && binding.signal === this.#abort.signal && !binding.signal.aborted), 'LOGIN_SESSION_CHANGED');
    return session;
  }
  capture() { const session = this.assert(); return Object.freeze({ id: session.id, signal: this.#abort.signal }); }
  async #identity(provider) {
    const accounts = await provider.request({ method: 'eth_accounts', params: [] });
    const chain = await provider.request({ method: 'eth_chainId', params: [] });
    insist(Array.isArray(accounts) && typeof accounts[0] === 'string' && /^0x[0-9a-fA-F]{40}$/.test(accounts[0]), 'LOGIN_ACCOUNT_REQUIRED');
    let account; try { account = this.#crypto.getAddress(accounts[0].toLowerCase()); } catch { throw new WalletLoginError('LOGIN_ACCOUNT_REQUIRED'); }
    insist(!/^0x0+$/i.test(account) && typeof chain === 'string' && /^0x[0-9a-f]+$/i.test(chain), 'LOGIN_CHAIN_REFUSED');
    const chainId = BigInt(chain).toString(); insist(supportedChains.has(chainId), 'LOGIN_CHAIN_REFUSED');
    return { account, chainId };
  }
  async check() {
    const binding = this.capture(), session = this.assert(binding), provider = this.#provider;
    try {
      if(provider){const current = await this.#identity(provider); this.assert(binding);
      insist(current.account === session.account && current.chainId === session.chainId, 'LOGIN_ACCOUNT_OR_CHAIN_CHANGED');}
      if (this.#server) {
        const current = await this.#server.check(); this.assert(binding);
        insist(current.id === session.serverId && current.origin === session.origin && current.tenant === session.tenant &&
          current.account === session.account && current.chainId === session.chainId && current.issuedAt === session.issuedAt && current.expiresAt === session.expiresAt && current.kind === session.kind, 'LOGIN_SERVER_SESSION_CHANGED');
        const route = current.walletRoute === undefined ? null : authenticatedRoute(current.walletRoute);
        insist((current.walletRoute === undefined || route !== null) && JSON.stringify(route) === JSON.stringify(session.walletRoute ?? null), 'LOGIN_SERVER_SESSION_CHANGED');
      }
      if (this.#contractProof) {
        const proof = this.#contractProof;
        insist(await verifyLoginSignature(provider, proof.challenge, proof.signature, this.#crypto) === 'eip1271', 'LOGIN_CONTRACT_SIGNATURE_REFUSED');
        this.assert(binding);
      }
    } catch (error) {
      if (this.#session?.id === binding.id) this.logout('LOGIN_ACCOUNT_OR_CHAIN_CHANGED');
      throw error;
    }
    return session;
  }

  /** Independent credential and hardware CA proofs retain a revocable server session without a wallet provider. */
  async signInIndependent(server, contextProvider = null) {
    insist(!this.#signing,'LOGIN_ALREADY_PENDING');
    insist(server&&['authenticateIndependent','check','logout'].every(k=>typeof server[k]==='function'),'LOGIN_SERVER_REQUIRED');
    const origin=this.#origin();loginOrigin(origin);
    this.logout('LOGIN_STARTING');this.#removeListeners?.();this.#removeListeners=null;this.#observerGeneration++;
    this.#signing=true;const epoch=this.#epoch;
    // Optional ambient wallet events cancel the current UI context. They are
    // not identity proof and never attach a provider to the server session.
    const observer=this.#observerGeneration;
    const callbacks=['accountsChanged','chainChanged','disconnect'].map(event=>[event,()=>{
      if(observer===this.#observerGeneration)this.logout(event==='accountsChanged'?'LOGIN_ACCOUNT_CHANGED':event==='chainChanged'?'LOGIN_CHAIN_CHANGED':'LOGIN_DISCONNECTED');
    }]);
    this.#removeListeners=()=>{for(const [event,callback] of callbacks){
      try{contextProvider?.removeListener?.(event,callback);}catch{/* A failed context cleanup cannot restore authentication authority. */}
    }};
    this.#abort=new AbortController();const signal=this.#abort.signal;
    const current=()=>insist(epoch===this.#epoch&&!signal.aborted,'LOGIN_CANCELLED');
    const validate=verified=>{
      // Only fixed reason labels leave this validator; never attach session values.
      const requireSession=(ok,reason)=>{
        if(!ok){const error=new WalletLoginError('LOGIN_SERVER_SESSION_REFUSED');error.reason=reason;throw error;}
      };
      const stamp=this.#now();let account;
      try{account=this.#crypto.getAddress(verified?.account?.toLowerCase());}
      catch{requireSession(false,'ACCOUNT_FORMAT');}
      const route=verified.walletRoute===undefined?null:authenticatedRoute(verified.walletRoute);
      requireSession(verified&&typeof verified.id==='string'&&/^[A-Za-z0-9_-]{43}$/.test(verified.id),'SESSION_ID');
      requireSession(verified.account===account&&!/^0x0+$/i.test(account),'ACCOUNT_CANONICAL');
      requireSession(supportedChains.has(verified.chainId),'CHAIN');
      requireSession(verified.origin===origin&&this.#origin()===origin,'ORIGIN');
      requireSession(typeof verified.tenant==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(verified.tenant),'TENANT');
      requireSession(['password','totp','recovery','ca','test-access'].includes(verified.kind),'KIND');
      requireSession(Number.isSafeInteger(verified.issuedAt)&&Number.isSafeInteger(verified.expiresAt),'TIME_FORMAT');
      requireSession(stamp>=verified.issuedAt,'CLOCK_BEFORE_ISSUANCE');
      requireSession(stamp<verified.expiresAt,'EXPIRED');
      requireSession(verified.expiresAt-verified.issuedAt<=LOGIN_LIFETIME_MS,'LIFETIME');
      requireSession(verified.walletRoute===undefined||route!==null,'WALLET_ROUTE');
      return {account,chainId:verified.chainId,route};
    };
    const validateAfterClockCatchup=async verified=>{
      try{return validate(verified);}catch(error){
        if(!(error instanceof WalletLoginError)||error.reason!=='CLOCK_BEFORE_ISSUANCE')throw error;
        const delay=verified.issuedAt-this.#now();
        if(!Number.isSafeInteger(delay)||delay>2000)throw error;
        if(delay>0)await new Promise((resolve,reject)=>{
          let timer;
          const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(new WalletLoginError('LOGIN_CANCELLED'));};
          timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},delay);
          signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
        });
        current();
        // Waiting grants nothing: run every original time and binding check again.
        return validate(verified);
      }
    };
    try{
      try{for(const [event,callback] of callbacks)contextProvider?.on?.(event,callback);}
      catch(error){this.#removeListeners?.();this.#removeListeners=null;this.#observerGeneration++;throw error;}
      await this.#revoking;current();
      const verified=await server.authenticateIndependent({signal});current();const identity=await validateAfterClockCatchup(verified);current();
      const live=await server.check();current();validate(live);
      insist(['id','origin','tenant','account','chainId','kind','issuedAt','expiresAt'].every(k=>live[k]===verified[k])&&
        JSON.stringify(live.walletRoute??null)===JSON.stringify(verified.walletRoute??null),'LOGIN_SERVER_SESSION_CHANGED');
      this.#server=server;this.#provider=null;this.#contractProof=null;
      this.#session=Object.freeze({id:epoch,serverId:verified.id,tenant:verified.tenant,origin,account:identity.account,chainId:identity.chainId,
        issuedAt:verified.issuedAt,expiresAt:verified.expiresAt,kind:verified.kind,...(identity.route?{walletRoute:identity.route}:{})});
      this.#notify('LOGIN_VERIFIED');return this.#session;
    }catch(error){
      await Promise.resolve(server.logout()).catch(()=>{});
      if(epoch===this.#epoch)this.logout('LOGIN_REQUIRED');
      if(error instanceof WalletLoginError)throw error;
      throw new WalletLoginError('LOGIN_VERIFICATION_UNAVAILABLE');
    }finally{this.#signing=false;}
  }
  /** Only requests account access and the clearly scoped personal_sign challenge. */
  async signIn(provider, server = null) {
    insist(!this.#signing, 'LOGIN_ALREADY_PENDING');
    insist(provider && typeof provider.request === 'function', 'LOGIN_PROVIDER_REQUIRED');
    this.logout('LOGIN_STARTING'); this.#signing = true; const epoch = this.#epoch;
    const current = () => insist(epoch === this.#epoch, 'LOGIN_CANCELLED');
    let watching = false; // The initial account-permission event precedes the challenge.
    this.#removeListeners?.(); const observer = ++this.#observerGeneration;
    const callbacks = ['accountsChanged', 'chainChanged', 'disconnect'].map(event => [event, () => { if ((watching || event !== 'accountsChanged') && observer === this.#observerGeneration) this.logout(event === 'accountsChanged' ? 'LOGIN_ACCOUNT_CHANGED' : event === 'chainChanged' ? 'LOGIN_CHAIN_CHANGED' : 'LOGIN_DISCONNECTED'); }]);
    for (const [event, callback] of callbacks) provider.on?.(event, callback);
    this.#removeListeners = () => { for (const [event, callback] of callbacks) provider.removeListener?.(event, callback); };
    try {
      await this.#revoking; current();
      await provider.request({ method: 'eth_requestAccounts', params: [] }); current();
      const identity = await this.#identity(provider); current(); watching = true;
      const origin = this.#origin(); loginOrigin(origin);
      if (server) {
        insist(typeof server.authenticate === 'function' && typeof server.check === 'function' && typeof server.logout === 'function', 'LOGIN_SERVER_REQUIRED');
        const verified = await server.authenticate(identity, provider); current();
        const walletRoute = verified?.walletRoute === undefined ? null : authenticatedRoute(verified.walletRoute);
        insist(verified?.walletRoute === undefined || walletRoute !== null, 'LOGIN_SERVER_SESSION_REFUSED');
        const time = this.#now();
        insist(verified && typeof verified.id === 'string' && /^[A-Za-z0-9_-]{43}$/.test(verified.id) &&
          verified.origin === origin && verified.account === identity.account && verified.chainId === identity.chainId &&
          typeof verified.tenant === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(verified.tenant) &&
          ['password', 'totp', 'recovery', 'wallet', 'ca'].includes(verified.kind) &&
          Number.isSafeInteger(verified.issuedAt) && Number.isSafeInteger(verified.expiresAt) && verified.issuedAt <= time &&
          time < verified.expiresAt && verified.expiresAt - verified.issuedAt <= LOGIN_LIFETIME_MS, 'LOGIN_SERVER_SESSION_REFUSED');
        const latest = await this.#identity(provider); current();
        insist(latest.account === identity.account && latest.chainId === identity.chainId, 'LOGIN_ACCOUNT_OR_CHAIN_CHANGED');
        // The provider recheck can outlive the verified server session.
        // Revalidate time and origin before publishing a successful login.
        const commitTime = this.#now();
        insist(commitTime >= time && commitTime < verified.expiresAt && this.#origin() === origin, 'LOGIN_SERVER_SESSION_REFUSED');
        this.#abort = new AbortController(); this.#provider = provider; this.#server = server;
        this.#session = Object.freeze({ id: epoch, serverId: verified.id, tenant: verified.tenant, ...identity, origin,
          issuedAt: verified.issuedAt, expiresAt: verified.expiresAt, kind: verified.kind,
          ...(walletRoute ? { walletRoute } : {}) });
        this.#notify('LOGIN_VERIFIED'); return this.#session;
      }
      const nonce = Array.from(this.#random(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
      insist(/^[0-9a-f]{64}$/.test(nonce) && !this.#usedNonces.has(nonce) && this.#usedNonces.size < 1024, 'LOGIN_NONCE_REFUSED');
      this.#usedNonces.add(nonce);
      const issuedAt = this.#now(), expiresAt = issuedAt + LOGIN_LIFETIME_MS;
      const challenge = Object.freeze({ origin, ...identity, nonce, issuedAt, expiresAt,
        message: loginMessage({ origin, ...identity, nonce, issuedAt, expiresAt }) });
      this.#pending = challenge;
      const encoded = `0x${Array.from(new TextEncoder().encode(challenge.message), b => b.toString(16).padStart(2, '0')).join('')}`;
      const signature = await provider.request({ method: 'personal_sign', params: [encoded, challenge.account] }); current();
      insist(this.#pending === challenge, 'LOGIN_NONCE_REFUSED'); this.#pending = null;
      const timely = () => insist(this.#now() >= issuedAt && this.#now() < issuedAt + CHALLENGE_LIFETIME_MS && this.#origin() === origin, 'LOGIN_CHALLENGE_EXPIRED');
      timely();
      const kind = await verifyLoginSignature(provider, challenge, signature, this.#crypto); current(); timely();
      const latest = await this.#identity(provider); current(); timely();
      insist(latest.account === challenge.account && latest.chainId === challenge.chainId, 'LOGIN_ACCOUNT_OR_CHAIN_CHANGED');
      this.#abort = new AbortController(); this.#provider = provider;
      this.#contractProof = kind === 'eip1271' ? { challenge, signature } : null;
      // No proof is persisted or exposed as an API token. Contract proofs stay private
      // in memory solely to recheck revocable EIP-1271 authorization per operation.
      this.#session = Object.freeze({ id: epoch, account: challenge.account, chainId: challenge.chainId, origin, issuedAt, expiresAt, kind });
      this.#notify('LOGIN_VERIFIED'); return this.#session;
    } catch (error) {
      if (server) await Promise.resolve(server.logout()).catch(() => {});
      if (epoch === this.#epoch) this.logout('LOGIN_REQUIRED');
      if (error?.code === 4001 || error?.code === '4001') throw new WalletLoginError('LOGIN_REJECTED');
      if (error instanceof WalletLoginError) throw error;
      throw new WalletLoginError('LOGIN_VERIFICATION_UNAVAILABLE');
    } finally { this.#signing = false; }
  }
  /** EIP-1193 cannot cancel a request already handed to a wallet. Discard every late result. */
  provider() {
    const binding = this.capture(), provider = this.#provider;
    insist(provider && typeof provider.request === 'function','LOGIN_PROVIDER_REQUIRED');
    return Object.freeze({ request: async args => {
      this.assert(binding); await this.check(); const session = this.assert(binding);
      const result = await provider.request(args);
      this.assert(binding); await this.check(); this.assert(binding);
      if (args.method === 'eth_accounts' || args.method === 'eth_requestAccounts') {
        if (!Array.isArray(result) || result[0]?.toLowerCase() !== session.account.toLowerCase()) { this.logout('LOGIN_ACCOUNT_CHANGED'); throw new WalletLoginError('LOGIN_ACCOUNT_CHANGED'); }
      }
      if (args.method === 'eth_chainId' && (typeof result !== 'string' || !/^0x[0-9a-f]+$/i.test(result) || BigInt(result).toString() !== session.chainId)) {
        this.logout('LOGIN_CHAIN_CHANGED'); throw new WalletLoginError('LOGIN_CHAIN_CHANGED');
      }
      return result;
    } });
  }
}
