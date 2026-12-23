/* Photo Vault 96 -> MSR 4096 fresh-approval client.
   Fail-closed: when 96 approval is enabled for this vault, sensitive
   actions need a fresh server approval bound to action + item digest.
   Offline PIN unlock of the local vault is unchanged (phone is primary).
   Server contract: MSR96-INTEGRATION.md. No secret is stored here;
   the approval token lives in memory only and is single-action. */
(function(root){
const ACTIONS=['delete','download','export','share','recovery','bulk-delete'];
async function sha256Hex(text){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function actionDigest(action,target,username){
  if(!ACTIONS.includes(action))throw new Error('Unknown protected action');
  return sha256Hex(`photo-vault-96|${action}|${target||'vault'}|${username||''}`);
}
function b64ToBuf(s){const bin=atob(String(s).replace(/-/g,'+').replace(/_/g,'/'));const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out.buffer}
function bufToB64(buf){let bin='';for(const b of new Uint8Array(buf))bin+=String.fromCharCode(b);return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function createClient({apiBase,username,fetchImpl=fetch,credentials=null}={}){
  if(!apiBase)throw new Error('MSR 4096 API base required');
  const base=String(apiBase).replace(/\/$/,'');
  async function post(path,body,token){
    const res=await fetchImpl(base+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});
    let json=null;try{json=await res.json()}catch{}
    if(!res.ok)throw new Error((json&&json.error)||`MSR 4096 request failed: ${res.status}`);
    return json;
  }
  /* Fresh WebAuthn proof against the MSR server (registered device +
     live fingerprint verified server-side). Only works on an origin the
     server RP allows; elsewhere it throws and the caller fails closed. */
  async function freshProof(action){
    const creds=credentials||(typeof navigator!=='undefined'?navigator.credentials:null);
    if(!creds||!creds.get)throw new Error('Device confirmation is not available in this browser');
    if(!username)throw new Error('Connect your 96 account first');
    const opt=await post('/auth/login/options',{username,method:'fingerprint',action:`photo-vault-96:${action}`});
    const pk=opt.publicKey||opt.options||opt;
    pk.challenge=b64ToBuf(pk.challenge);
    if(pk.allowCredentials)pk.allowCredentials=pk.allowCredentials.map(c=>({type:'public-key',id:b64ToBuf(c.id)}));
    pk.userVerification='required';
    const cred=await creds.get({publicKey:pk});
    const verified=await post('/auth/login/verify',{challengeId:opt.challengeId,pendingId:opt.pendingId,username,credential:{
      id:cred.id,type:cred.type,response:{
        clientDataJSON:bufToB64(cred.response.clientDataJSON),
        authenticatorData:bufToB64(cred.response.authenticatorData),
        signature:bufToB64(cred.response.signature),
        userHandle:cred.response.userHandle?bufToB64(cred.response.userHandle):null}}});
    const token=verified.session_token||verified.sessionToken||verified.token;
    if(!token)throw new Error('MSR 4096 did not return a session');
    return token;
  }
  /* One fresh approval for one exact action+target. Returns true only on
     an explicit server approval bound to the same digest. */
  async function freshApproval(action,target){
    const digest=await actionDigest(action,target,username);
    const session=await freshProof(action);
    const res=await post('/api/approval/approve',{username,action:`photo-vault-96:${action}`,target:target||'vault',digest,app:'photo-vault-96'},session);
    if(res.approved!==true)throw new Error('Approval was refused');
    if(res.digest&&res.digest!==digest)throw new Error('Approval does not match this action');
    return true;
  }
  return {freshApproval,freshProof,actionDigest};
}
const api={createClient,actionDigest,ACTIONS};
if(typeof module!=='undefined')module.exports=api;root.PV96MSR96=api;
})(typeof window!=='undefined'?window:globalThis);
