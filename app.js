const $=id=>document.getElementById(id);
let key=null,items=[],pendingGate=null,drive=null,previewUrls=[],queue=PV96Vault.createQueue(),audit=PV96Vault.createAuditLog();
const status=t=>$('status').textContent=t;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtBytes=n=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:`${(n/1048576).toFixed(1)} MB`;
function renderSummary(){if(!key){$('vaultSummary').textContent='Vault locked.';return}
 const photos=items.filter(i=>i.metadata.type.startsWith('image')).length,videos=items.filter(i=>i.metadata.type.startsWith('video')).length,favs=items.filter(i=>i.metadata.favourite).length,bytes=items.reduce((n,i)=>n+i.data.byteLength,0);
 $('vaultSummary').textContent=`${items.length} item(s) · ${photos} photo(s) · ${videos} video(s) · ${favs} favourite(s) · ${fmtBytes(bytes)} in vault`;}
function renderNetwork(){$('networkStatus').textContent=navigator.onLine?'Online':'Offline — local vault only'}
function db(){return new Promise((res,rej)=>{const r=indexedDB.open('photo-vault-96-drive',3);
 r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains('blobs'))d.createObjectStore('blobs',{keyPath:'id'});if(!d.objectStoreNames.contains('keys'))d.createObjectStore('keys');if(!d.objectStoreNames.contains('queue'))d.createObjectStore('queue',{keyPath:'id'});if(!d.objectStoreNames.contains('audit'))d.createObjectStore('audit',{keyPath:'seq'})};
 r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function store(mode,fn,storeName='blobs'){const d=await db();return new Promise((res,rej)=>{const tx=d.transaction(storeName,mode),s=tx.objectStore(storeName),q=fn(s);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}
async function makeKey(){key=await store('readonly',s=>s.get('vault-key'),'keys');
 if(!key){key=await crypto.subtle.generateKey({name:'AES-KW',length:256},false,['wrapKey','unwrapKey']);await store('readwrite',s=>s.put(key,'vault-key'),'keys')}}
async function renderQueue(){$('queueStatus').textContent=`Offline queue: ${queue.size} encrypted item(s) waiting.`;$('auditStatus').textContent=`Audit log: ${audit.list().length} entr(ies), hash-chained.`}
async function logAudit(action,target){const e=await audit.append('owner',action,target);await store('readwrite',s=>s.put(e),'audit');renderQueue()}
async function flushQueue(){if(!drive||!navigator.onLine)return;let job;
 while((job=queue.next())){try{const rec=await store('readonly',s=>s.get(job.id));
   const uploaded=await drive.uploadBlobResumable(job.driveName,new Blob([rec.blob]));
   rec.driveId=uploaded.id;await store('readwrite',s=>s.put(rec));
   queue.markDone(job.id);await store('readwrite',s=>s.delete(job.id),'queue');
  }catch(e){queue.markFailed(job.id,e);await store('readwrite',s=>s.put(queue.list().find(j=>j.id===job.id)),'queue');
   if(e.code==='TOKEN_EXPIRED')status('Google Drive token expired. Reconnect Google Drive; encrypted items stay queued.');break}}
 renderQueue()}
async function saveItem(item){const packed=await PV96.pack(item.metadata,item.data,key);let driveId=item.driveId||null;
 await store('readwrite',s=>s.put({id:item.id,driveId,driveName:packed.driveName,blob:packed.blob}));
 if(drive&&navigator.onLine){try{const uploaded=packed.blob.byteLength>8*1024*1024?await drive.uploadBlobResumable(packed.driveName,new Blob([packed.blob])):await drive.uploadBlob(packed.driveName,new Blob([packed.blob]));
   if(driveId&&driveId!==uploaded.id)await drive.deleteBlob(driveId);driveId=uploaded.id;
   await store('readwrite',s=>s.put({id:item.id,driveId,driveName:packed.driveName,blob:packed.blob}));
  }catch(e){queue.enqueue({id:item.id,driveName:packed.driveName});await store('readwrite',s=>s.put(queue.list().find(j=>j.id===item.id)),'queue');
   status(e.code==='TOKEN_EXPIRED'?'Google Drive token expired. Item encrypted and queued; reconnect Drive.':'Drive upload failed. Item encrypted locally and queued for retry.')}}
 else if(drive||!navigator.onLine){queue.enqueue({id:item.id,driveName:packed.driveName});await store('readwrite',s=>s.put(queue.list().find(j=>j.id===item.id)),'queue')}
 renderQueue();return driveId}
async function load(){items=[];
 if(drive){for(const f of await drive.listBlobs()){const opened=await PV96.unpack(await drive.downloadBlob(f.id),key);items.push({id:f.id,driveId:f.id,driveName:f.name,metadata:opened.metadata,data:opened.data})}}
 else{const blobs=await store('readonly',s=>s.getAll());for(const b of blobs){const opened=await PV96.unpack(b.blob,key);items.push({id:b.id,driveId:b.driveId,driveName:b.driveName,metadata:opened.metadata,data:opened.data})}}
 await render()}
async function render(){previewUrls.forEach(u=>URL.revokeObjectURL(u));previewUrls=[];
 const q=$('search').value.toLowerCase(),album=$('albumFilter').value,g=$('gallery');g.innerHTML='';
 for(const item of items.sort((a,b)=>b.metadata.created-a.metadata.created)){const m=item.metadata;if(album==='favourites'&&!m.favourite)continue;if(album!=='all'&&album!=='favourites'&&m.album!==album)continue;
  const date=new Date(m.created).toISOString().slice(0,10);if(q&&!m.name.toLowerCase().includes(q)&&!date.includes(q))continue;
  const url=URL.createObjectURL(new Blob([item.data],{type:m.type}));previewUrls.push(url);const card=document.createElement('article');card.className='col-12 col-md-6 col-lg-4';
  card.innerHTML=`<div class="card h-100">${m.type.startsWith('video')?`<video controls src="${url}"></video>`:`<img alt="" src="${url}">`}<div class="card-body"><strong></strong><br><small>${date} · ${esc(m.album)} · Drive file ${esc(item.driveName.slice(0,8))}….pv96</small><br><button data-a="open">Open</button><button data-a="fav">${m.favourite?'★':'☆'} Favourite</button><select data-move aria-label="Move to album"><option value="family">Family</option><option value="travel">Travel</option><option value="work">Work</option></select><button data-a="move">Move</button><button data-a="download">Download</button><button data-a="export">Export .pv96</button><button data-a="share">Share</button><button data-a="delete">Delete</button></div></div>`;
  card.querySelector('strong').textContent=m.name;card.querySelector('[data-move]').value=m.album;card.querySelectorAll('button').forEach(b=>b.onclick=()=>action(b.dataset.a,item,url,card));g.append(card)}
 renderAlbums();renderSummary();if(!g.children.length)g.innerHTML='<div class="col-12"><p>Your vault is ready. Upload your first photo or video; it will be encrypted on this device before storage.</p></div>'}
function renderAlbums(){const counts={family:0,travel:0,work:0,favourites:0};items.forEach(i=>{if(counts[i.metadata.album]!==undefined)counts[i.metadata.album]++;if(i.metadata.favourite)counts.favourites++});$('albumCards').innerHTML=Object.entries(counts).map(([name,count])=>`<div class="col-12 col-md-6 col-lg-3"><button data-album="${name}">${name[0].toUpperCase()+name.slice(1)}<span>${count} encrypted item(s)</span></button></div>`).join('');document.querySelectorAll('[data-album]').forEach(b=>b.onclick=()=>{$('albumFilter').value=b.dataset.album;render()})}
function gate(name){return new Promise(resolve=>{pendingGate=resolve;$('gateText').textContent=`${name} needs fresh MSR 4096 device + fingerprint approval.`;$('gate').showModal()})}
async function action(a,item,url,card){try{
 if(a==='open'){$('viewerBody').innerHTML=item.metadata.type.startsWith('video')?`<video controls autoplay src="${url}"></video>`:`<img alt="" src="${url}">`;$('viewerName').textContent=item.metadata.name;$('viewer').showModal();return}
 if(a==='fav'){item.metadata.favourite=!item.metadata.favourite;await saveItem(item);return load()}
 if(a==='move'){item.metadata.album=card.querySelector('[data-move]').value;await saveItem(item);status(`Moved to ${item.metadata.album}.`);return load()}
 if(!await gate(a[0].toUpperCase()+a.slice(1)))return;await logAudit(a,item.driveName);
 if(a==='delete'){if(drive&&item.driveId)await drive.deleteBlob(item.driveId);await store('readwrite',s=>s.delete(item.id));queue.markDone(item.id);await store('readwrite',s=>s.delete(item.id),'queue');renderQueue();status('Encrypted Drive blob deleted after 96 approval.');return load()}
 if(a==='download'){const link=document.createElement('a');link.href=url;link.download=item.metadata.name;link.click()}
 if(a==='export'){const packed=await PV96.pack(item.metadata,item.data,key);const u=URL.createObjectURL(new Blob([packed.blob],{type:'application/octet-stream'}));const link=document.createElement('a');link.href=u;link.download=packed.driveName;link.click();setTimeout(()=>URL.revokeObjectURL(u),1000);status('Encrypted .pv96 exported. It opens only with this vault key.')}
 if(a==='share'){if(navigator.share)await navigator.share({title:item.metadata.name,text:'Shared from Photo Vault 96'});else status('Sharing is not available in this browser.')}
 }catch(e){status(`Action failed: ${e.message}`)}}
$('unlockBtn').onclick=async()=>{try{if(!key)await makeKey();$('unlockBtn').textContent='Vault unlocked ✓';$('lockBtn').hidden=false;$('protectionStatus').textContent='96 Protected · Unlocked';$('securityStatus').textContent='Device authorized for this prototype session';queue=PV96Vault.createQueue(await store('readonly',s=>s.getAll(),'queue'));audit=PV96Vault.createAuditLog(await store('readonly',s=>s.getAll(),'audit'));renderQueue();status('Prototype unlocked. Production will verify real MSR 4096 device + fingerprint before unwrapping keys.');await load()}catch(e){status(`Could not open the vault: ${e.message}`)}};
$('lockBtn').onclick=()=>{previewUrls.forEach(u=>URL.revokeObjectURL(u));previewUrls=[];items=[];key=null;drive=null;
 $('gallery').innerHTML='';$('albumCards').innerHTML='';$('search').value='';$('viewerBody').innerHTML='';if($('viewer').open)$('viewer').close();
 $('lockBtn').hidden=true;$('unlockBtn').textContent='Sign in with device / fingerprint';$('protectionStatus').textContent='96 Protected · Locked';$('securityStatus').textContent='Device authorization required';$('driveBtn').textContent='Connect Google Drive';$('driveStatus').textContent='Google Drive · Not connected';renderSummary();status('Vault locked. Decrypted items and previews cleared from this page.')};
$('viewerClose').onclick=()=>{$('viewerBody').innerHTML='';$('viewer').close()};
window.addEventListener('online',()=>{renderNetwork();flushQueue()});window.addEventListener('offline',renderNetwork);renderNetwork();
$('driveBtn').onclick=()=>{const clientId=window.PV96_CONFIG?.googleClientId;
 if(!clientId){status('Drive sync code is ready. Add the Google OAuth client ID to enable Connect; Drive will receive encrypted .pv96 blobs only.');return}
 if(!window.google?.accounts?.oauth2){status('Google sign-in library did not load. Please try again.');return}
 const client=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:PV96Drive.scope,callback:async r=>{if(r.error){status('Google Drive connection failed.');return}drive=PV96Drive.createDriveSync({accessToken:r.access_token,expiresAt:Date.now()+(r.expires_in||3600)*1000,onTokenExpired:()=>{status('Google Drive token expired. Reconnect Google Drive; encrypted items stay queued.');$('driveStatus').textContent='Google Drive · Token expired, reconnect'}});$('driveBtn').textContent='Google Drive connected ✓';$('driveStatus').textContent='Google Drive · Connected, encrypted storage only';status('Drive connected. Only encrypted .pv96 blobs will enter the app folder.');if(key){await flushQueue();await load()}}});
 client.requestAccessToken()};
$('fileInput').onchange=async e=>{if(!key){status('Sign in first.');return}try{let done=0,skipped=0;for(const file of e.target.files){if(!/^(image|video)\//.test(file.type)||!file.size)throw new Error(`${file.name}: only non-empty photo/video files are accepted.`);if(file.size>512*1024*1024)throw new Error(`${file.name}: prototype limit is 512 MB per file.`);status(`Encrypting ${++done} of ${e.target.files.length} on this device…`);const data=await file.arrayBuffer();const contentHash=await PV96.contentHash(data);
 if(items.some(i=>i.metadata.contentHash===contentHash)){skipped++;continue}
 const item={id:crypto.randomUUID(),metadata:{name:file.name,type:file.type,album:$('albumSelect').value,created:file.lastModified||Date.now(),favourite:false,contentHash},data};await saveItem(item);items.push(item)}status(`${e.target.files.length-skipped} file(s) encrypted on this device as random-name .pv96 blobs${drive?' and uploaded to your Google Drive app folder':''}${skipped?`; ${skipped} duplicate(s) skipped`:''}.`);await load()}catch(err){status(`Upload failed: ${err.message}`)}e.target.value=''};
$('importInput').onchange=async e=>{if(!key){status('Sign in first.');return}try{let added=0,skipped=0;
 for(const file of e.target.files){const blob=await file.arrayBuffer();if(!PV96.isPv96(blob))throw new Error(`${file.name}: not a .pv96 file.`);
  const opened=await PV96.unpack(blob,key);const m=opened.metadata;
  if(!m||typeof m.name!=='string'||!/^(image|video)\//.test(m.type||''))throw new Error(`${file.name}: damaged vault metadata.`);
  m.contentHash=m.contentHash||await PV96.contentHash(opened.data);
  if(items.some(i=>i.metadata.contentHash===m.contentHash)){skipped++;continue}
  const item={id:crypto.randomUUID(),metadata:m,data:opened.data};await saveItem(item);items.push(item);added++}
 status(`${added} encrypted .pv96 file(s) imported${skipped?`; ${skipped} duplicate(s) skipped`:''}.`);await load()}catch(err){status(`Import failed: ${err.message}`)}e.target.value=''};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{const v=b.dataset.view;$('settingsPanel').hidden=v!=='settings';if(v==='favourites')$('albumFilter').value='favourites';else if(v==='all'||v==='albums')$('albumFilter').value='all';render();document.getElementById(v==='albums'?'albumCards':'gallery').scrollIntoView({behavior:'smooth'})});
$('search').oninput=render;$('albumFilter').onchange=render;
$('gateApprove').onclick=()=>{$('gate').close();pendingGate?.(true)};$('gateCancel').onclick=()=>{$('gate').close();pendingGate?.(false)};

$('recoveryBtn').onclick=async()=>{if(!key){status('Sign in first.');return}
 if(!await gate('Recovery phrase creation'))return;
 try{const phrase=PV96Vault.generateRecoveryPhrase(12);
  const copy=await crypto.subtle.generateKey({name:'AES-KW',length:256},true,['wrapKey','unwrapKey']);
  const pkg=await PV96Vault.createRecoveryPackage(copy,phrase);
  await store('readwrite',s=>s.put(pkg,'recovery-package'),'keys');await logAudit('recovery-package-created','vault');
  status(`Write this recovery phrase down now, it is shown once: ${phrase}. Prototype package stored wrapped only; production recovery needs real 96 approval.`);
 }catch(e){status(`Recovery failed: ${e.message}`)}};
