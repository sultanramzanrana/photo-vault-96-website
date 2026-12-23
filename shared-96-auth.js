/* Shared 96 auth client for Photo Vault 96.
   One login for every 96 app: no separate Photo Vault signup, account
   or gate. The shared 96 package owns the one device credential, fresh
   approval events and the shared audit record. Same keys and event
   shape as Meeting Notes 96, so both apps write one audit trail.
   Offline PIN unlock of the local vault is unchanged and is not an
   account. No secret is stored here. */
(function(root){
const SHARED_SESSION_KEY='shared96:session';
const SHARED_AUDIT_KEY='shared96:audit';
const APP='photo-vault-96';
function readSharedSession(storage){
  try{const s=JSON.parse(storage.getItem(SHARED_SESSION_KEY)||'null');
    if(!s||!s.userId||!s.deviceCredentialId)return null;return s}catch{return null}}
function recordSharedAudit(storage,entry){
  let audit=[];try{audit=JSON.parse(storage.getItem(SHARED_AUDIT_KEY)||'[]')}catch{}
  if(!Array.isArray(audit))audit=[];
  audit.push({app:APP,at:new Date().toISOString(),...entry});
  try{storage.setItem(SHARED_AUDIT_KEY,JSON.stringify(audit.slice(-500)))}catch{}
  return audit.length}
function sharedLoginUrl(authOrigin,returnUrl){
  if(!authOrigin)return null;
  return String(authOrigin).replace(/\/$/,'')+'/login?return='+encodeURIComponent(returnUrl)}
/* One fresh shared approval event for one sensitive action.
   requireServer: shared session + fresh server approval, fail closed.
   Otherwise the local confirm dialog (offline vault, approval off).
   Every decision is written to the shared audit record. */
async function requestApproval({action,target,requireServer,apiBase,storage,confirmLocal,clientFactory}={}){
  const session=storage?readSharedSession(storage):null;
  let ok=false,label='';
  if(requireServer){
    if(!session){label='Sign in once with 96 first. There is no separate Photo Vault login.'}
    else{try{const factory=clientFactory||(o=>root.PV96MSR96.createClient(o));
      await factory({apiBase,username:session.userId}).freshApproval(action,target);
      ok=true;label='Fresh 96 approval given.'}
      catch{label='96 approval did not complete. Nothing was changed.'}}
  }else{
    ok=confirmLocal?await confirmLocal(action)===true:false;
    label=ok?'Confirmed on this device.':'Cancelled on this device.'}
  if(storage)recordSharedAudit(storage,{action,approved:ok,label});
  return {ok,label,session}}
const api={SHARED_SESSION_KEY,SHARED_AUDIT_KEY,APP,readSharedSession,recordSharedAudit,sharedLoginUrl,requestApproval};
if(typeof module!=='undefined')module.exports=api;root.Shared96=api;
})(typeof window!=='undefined'?window:globalThis);
