(function(root){
const enc=new TextEncoder();
const b64=b=>{let s='';const u=new Uint8Array(b);for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');

/* Offline queue: encrypted blobs only. Pure model, storage-agnostic. */
function createQueue(saved=[]){
  const jobs=new Map(saved.map(j=>[j.id,j]));
  return {
    enqueue(job){
      if(!job||!job.id||!job.driveName)throw new Error('Queue job needs id and driveName');
      if(jobs.has(job.id))return false;
      jobs.set(job.id,{attempts:0,created:Date.now(),...job,status:'pending'});
      return true;
    },
    next(){return [...jobs.values()].filter(j=>j.status==='pending').sort((a,b)=>a.created-b.created)[0]||null},
    markDone(id){return jobs.delete(id)},
    markFailed(id,error){const j=jobs.get(id);if(!j)return false;j.attempts++;j.lastError=String(error&&error.message||error);j.status=j.attempts>=5?'failed':'pending';return true},
    retryFailed(){let n=0;for(const j of jobs.values())if(j.status==='failed'){j.status='pending';j.attempts=0;n++}return n},
    list(){return [...jobs.values()]},
    get size(){return jobs.size}
  };
}

/* Token expiry: refresh 60s early; never store the token here. */
function tokenState(expiresAt,now=Date.now()){
  if(!expiresAt)return 'unknown';
  if(now>=expiresAt)return 'expired';
  if(expiresAt-now<=60000)return 'refresh-soon';
  return 'valid';
}

/* Sync conflict rule: newest modified wins; equal time keeps local (no silent overwrite). */
function resolveConflict(local,remote){
  if(!remote)return 'upload';
  if(!local)return 'download';
  if(remote.modified>local.modified)return 'download';
  if(local.modified>remote.modified)return 'upload';
  return 'keep-local';
}

/* Recovery: phrase -> PBKDF2 -> AES-KW wraps the ACTUAL vault KEK (must be extractable; legacy keys are rotated by re-packing items first).
   Stored package holds salt + wrapped key only, never plaintext key or phrase. */
const WORDS='amber anchor apple arrow atlas autumn bamboo beacon birch breeze bridge brook candle canyon cedar cipher cliff clover cobalt comet copper coral crater crystal dahlia delta desert diamond dune ember falcon fern flint forest garnet glacier granite harbor hazel heron island ivory jasper juniper lagoon lantern laurel lilac lotus lunar magnet maple marble meadow mesa mint mist moon moss nectar oak ocean olive onyx opal orchard pearl pebble pine pollen quartz rain raven reed ridge river robin rowan ruby sage sand sapphire scarlet sequoia shadow shore silver sky slate snow solar sparrow spruce stone stream summit sun talon teak thistle tide timber topaz trail tulip umber vale valley velvet violet vista walnut wave willow winter wren zephyr zinc zircon'.split(' ');
function generateRecoveryPhrase(words=12){
  const picks=[];const buf=new Uint32Array(words);crypto.getRandomValues(buf);
  for(const n of buf)picks.push(WORDS[n%WORDS.length]);
  return picks.join(' ');
}
async function phraseKey(phrase,salt,iterations=600000){
  const base=await crypto.subtle.importKey('raw',enc.encode(phrase.trim().toLowerCase().replace(/\s+/g,' ')),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},base,{name:'AES-KW',length:256},false,['wrapKey','unwrapKey']);
}
async function createRecoveryPackage(extractableVaultKey,phrase){
  if(!phrase||phrase.trim().split(/\s+/).length<8)throw new Error('Recovery phrase must have at least 8 words');
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const key=await phraseKey(phrase,salt);
  const wrapped=await crypto.subtle.wrapKey('raw',extractableVaultKey,key,{name:'AES-KW'});
  return {v:1,kdf:'PBKDF2-SHA256-600000',iterations:600000,salt:b64(salt),wrappedVaultKey:b64(wrapped)};
}
async function openRecoveryPackage(pkg,phrase){
  if(!pkg||pkg.v!==1)throw new Error('Unsupported recovery package');
  const key=await phraseKey(phrase,unb64(pkg.salt),pkg.iterations||310000);
  return crypto.subtle.unwrapKey('raw',unb64(pkg.wrappedVaultKey),key,{name:'AES-KW'},{name:'AES-KW',length:256},false,['wrapKey','unwrapKey']);
}

/* Family roles: local permission model. Production enforcement needs real 96 identity. */
const PERMISSIONS={
  owner:['view','upload','move','favourite','download','share','delete','export','manage-family','recovery'],
  editor:['view','upload','move','favourite','download'],
  viewer:['view']
};
function can(role,action){return (PERMISSIONS[role]||[]).includes(action)}
function createFamily(ownerId){
  const members=new Map([[ownerId,'owner']]);
  return {
    add(actorId,memberId,role){
      if(!can(members.get(actorId),'manage-family'))throw new Error('Only the owner can manage family access');
      if(!PERMISSIONS[role]||role==='owner')throw new Error('Role must be editor or viewer');
      members.set(memberId,role);return true;
    },
    remove(actorId,memberId){
      if(!can(members.get(actorId),'manage-family'))throw new Error('Only the owner can manage family access');
      if(memberId===ownerId)throw new Error('Owner cannot be removed');
      return members.delete(memberId);
    },
    roleOf:id=>members.get(id)||null,
    can:(id,action)=>can(members.get(id),action),
    list:()=>[...members].map(([id,role])=>({id,role}))
  };
}

/* Hash-chained audit log: tampering with any entry breaks verification. */
async function auditHash(entry){
  return hex(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(entry))));
}
function createAuditLog(saved=[]){
  const entries=[...saved];
  return {
    async append(actor,action,target){
      const prev=entries.length?entries[entries.length-1].hash:'GENESIS';
      const base={seq:entries.length+1,at:new Date().toISOString(),actor,action,target,prev};
      const entry={...base,hash:await auditHash(base)};
      entries.push(entry);return entry;
    },
    async verify(){
      let prev='GENESIS';
      for(const e of entries){
        const {hash,...base}=e;
        if(e.prev!==prev||await auditHash(base)!==hash)return false;
        prev=hash;
      }
      return true;
    },
    list:()=>[...entries]
  };
}

/* PIN v4 (2026-12-23 quantum rollout): new secret = 8-12 digit PIN OR
   12+ char passphrase. Web KDF stays PBKDF2-SHA256 600k (no Argon2 lib in
   browser bundle; mobile v4 uses Argon2id). Legacy 6-digit records still
   verify once and are flagged for upgrade. Never plaintext. */
const PIN_ITERATIONS=600000;
function validPin(pin){const s=String(pin||'');return /^\d{8,12}$/.test(s)||(s.length>=12&&!/^\d+$/.test(s))}
function pinNeedsUpgrade(record){return !record||record.v!==4}
async function pinHash(pin,salt,iterations=PIN_ITERATIONS){
  const base=await crypto.subtle.importKey('raw',enc.encode(String(pin)),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations,hash:'SHA-256'},base,256);
  return b64(bits);
}
async function createPinRecord(pin){
  if(!validPin(pin))throw new Error('Use an 8 to 12 number PIN or a passphrase of 12 or more characters');
  const salt=crypto.getRandomValues(new Uint8Array(16));
  return {v:4,kdf:'PBKDF2-SHA256-600000',iterations:PIN_ITERATIONS,salt:b64(salt),hash:await pinHash(pin,salt),created:Date.now()};
}
async function verifyPin(record,pin){
  if(!record||![1,2,4].includes(record.v)||String(pin||'').length<4||String(pin||'').length>128)return false;
  const candidate=await pinHash(pin,unb64(record.salt),record.iterations||310000);
  let diff=candidate.length^record.hash.length;
  for(let i=0;i<Math.min(candidate.length,record.hash.length);i++)diff|=candidate.charCodeAt(i)^record.hash.charCodeAt(i);
  return diff===0;
}
/* Brute-force delay: free for first 2 mistakes, then growing wait, capped 15 minutes (v4). */
function pinDelayMs(failures){
  if(failures<3)return 0;
  return Math.min(900000,1000*Math.pow(2,Math.min(failures-3,10)));
}
/* Offline-first defaults: cloud backup OFF, auto-lock 5 minutes. */
const DEFAULT_SETTINGS=Object.freeze({cloudBackup:false,autoLockMinutes:5});
function normalizeSettings(saved={}){
  const mins=[0,1,5,15].includes(saved.autoLockMinutes)?saved.autoLockMinutes:5;
  return {cloudBackup:saved.cloudBackup===true,autoLockMinutes:mins,msr96Approval:saved.msr96Approval===true&&!!saved.msr96Username,msr96Username:typeof saved.msr96Username==='string'?saved.msr96Username.trim().toLowerCase().slice(0,64):''};
}

function canExport(unlocked,confirmed){return unlocked===true&&confirmed===true}
function hasStorageSpace(usage,quota,needed){if(!quota||quota<=0)return true;return usage+needed<=quota*0.95}
function isDuplicate(items,contentHash){return !!contentHash&&items.some(i=>(i.metadata||i).contentHash===contentHash)}
const api={canExport,hasStorageSpace,isDuplicate,createQueue,tokenState,resolveConflict,generateRecoveryPhrase,createRecoveryPackage,openRecoveryPackage,can,createFamily,createAuditLog,PERMISSIONS,validPin,pinNeedsUpgrade,PIN_ITERATIONS,createPinRecord,verifyPin,pinDelayMs,DEFAULT_SETTINGS,normalizeSettings};
if(typeof module!=='undefined')module.exports=api;root.PV96Vault=api;
})(typeof window!=='undefined'?window:globalThis);
