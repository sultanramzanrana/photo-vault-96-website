const $=id=>document.getElementById(id);
let key=null,items=[],pendingGate=null,drive=null,previewUrls=[],viewerItem=null,viewerUrl=null,mediaFilter='all',selected=new Set(),lazyObserver=null,queue=PV96Vault.createQueue(),audit=PV96Vault.createAuditLog();
let albums=[{id:'family',name:'Family'},{id:'travel',name:'Travel'},{id:'work',name:'Work'}];
let settings=PV96Vault.normalizeSettings(JSON.parse(localStorage.getItem('pv96-settings')||'{}')),autoLockTimer=null,pinResolve=null,pinMode='unlock';
const saveSettings=()=>localStorage.setItem('pv96-settings',JSON.stringify(settings));
const status=t=>$('status').textContent=t;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtBytes=n=>n<1024?`${n} B`:n<1048576?`${(n/1024).toFixed(1)} KB`:`${(n/1048576).toFixed(1)} MB`;
function renderSummary(){const photos=key?items.filter(i=>i.metadata.type.startsWith('image')).length:0,videos=key?items.filter(i=>i.metadata.type.startsWith('video')).length:0;
 $('photoCount').textContent=photos;$('videoCount').textContent=videos;
 if(!key){$('vaultSummary').textContent='Vault locked.';return}
 const favs=items.filter(i=>i.metadata.favourite).length,bytes=items.reduce((n,i)=>n+i.data.byteLength,0);
 $('homePhotoCount').textContent=photos;$('homeVideoCount').textContent=videos;$('homeStorage').textContent=fmtBytes(bytes);$('settingsStorage').textContent=fmtBytes(bytes)+' used in your vault';$('recentList').innerHTML=[...items].sort((a,b)=>b.metadata.created-a.metadata.created).slice(0,5).map(i=>`<li>${esc(i.metadata.name)} · ${new Date(i.metadata.created).toISOString().slice(0,10)}</li>`).join('')||'<li>Nothing added yet.</li>';
 $('vaultSummary').textContent=`${items.length} item(s) · ${photos} photo(s) · ${videos} video(s) · ${favs} favourite(s) · ${fmtBytes(bytes)} in vault`;}
const fmtDuration=sec=>{if(!Number.isFinite(sec)||sec<0)return'';sec=Math.round(sec);return `${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}`};
function renderSelection(){$('selectedCount').textContent=selected.size}
function observeLazy(el){if(!('IntersectionObserver' in window)){el.src=el.dataset.src;return}
 lazyObserver??=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){e.target.src=e.target.dataset.src;lazyObserver.unobserve(e.target)}},{rootMargin:'300px'});
 lazyObserver.observe(el)}
function renderNetwork(){$('networkStatus').textContent=navigator.onLine?'Online':'Offline · Vault works'}
function db(){return new Promise((res,rej)=>{const r=indexedDB.open('photo-vault-96-drive',3);
 r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains('blobs'))d.createObjectStore('blobs',{keyPath:'id'});if(!d.objectStoreNames.contains('keys'))d.createObjectStore('keys');if(!d.objectStoreNames.contains('queue'))d.createObjectStore('queue',{keyPath:'id'});if(!d.objectStoreNames.contains('audit'))d.createObjectStore('audit',{keyPath:'seq'})};
 r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function store(mode,fn,storeName='blobs'){const d=await db();return new Promise((res,rej)=>{const tx=d.transaction(storeName,mode),s=tx.objectStore(storeName),q=fn(s);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}
async function makeKey(){key=await store('readonly',s=>s.get('vault-key'),'keys');
 if(!key){key=await crypto.subtle.generateKey({name:'AES-KW',length:256},true,['wrapKey','unwrapKey']);await store('readwrite',s=>s.put(key,'vault-key'),'keys')}}
async function renderQueue(){$('queueStatus').textContent=`Waiting to save: ${queue.size} item(s).`;$('auditStatus').textContent=`Recent activity: ${audit.list().length} item(s).`}
async function logAudit(action,target){const e=await audit.append('owner',action,target);await store('readwrite',s=>s.put(e),'audit');renderQueue()}
async function flushQueue(){if(!settings.cloudBackup||!drive||!navigator.onLine)return;let job;
 while((job=queue.next())){try{const rec=await store('readonly',s=>s.get(job.id));
   const uploaded=await drive.uploadBlobResumable(job.driveName,new Blob([rec.blob]));
   rec.driveId=uploaded.id;await store('readwrite',s=>s.put(rec));
   queue.markDone(job.id);await store('readwrite',s=>s.delete(job.id),'queue');
  }catch(e){queue.markFailed(job.id,e);await store('readwrite',s=>s.put(queue.list().find(j=>j.id===job.id)),'queue');
   if(e.code==='TOKEN_EXPIRED')status('Storage connection expired. Please connect storage again; your items are safe.');break}}
 renderQueue()}
async function saveItem(item){const packed=await PV96.pack(item.metadata,item.data,key);let driveId=item.driveId||null;
 await store('readwrite',s=>s.put({id:item.id,driveId,driveName:packed.driveName,blob:packed.blob}));
 if(settings.cloudBackup&&drive&&navigator.onLine){try{const uploaded=packed.blob.byteLength>8*1024*1024?await drive.uploadBlobResumable(packed.driveName,new Blob([packed.blob])):await drive.uploadBlob(packed.driveName,new Blob([packed.blob]));
   if(driveId&&driveId!==uploaded.id)await drive.deleteBlob(driveId);driveId=uploaded.id;
   await store('readwrite',s=>s.put({id:item.id,driveId,driveName:packed.driveName,blob:packed.blob}));
  }catch(e){queue.enqueue({id:item.id,driveName:packed.driveName});await store('readwrite',s=>s.put(queue.list().find(j=>j.id===item.id)),'queue');
   status(e.code==='TOKEN_EXPIRED'?'Storage connection expired. Your item is safe; please connect storage again.':'Could not save to storage yet. Your item is safe and will retry.')}}
 else if(settings.cloudBackup&&(drive||!navigator.onLine)){queue.enqueue({id:item.id,driveName:packed.driveName});await store('readwrite',s=>s.put(queue.list().find(j=>j.id===item.id)),'queue')}
 renderQueue();return driveId}
async function load(){items=[];
 const blobs=await store('readonly',s=>s.getAll());for(const b of blobs){const opened=await PV96.unpack(b.blob,key);if(b.id==='__albums__'){if(Array.isArray(opened.metadata.albums)&&opened.metadata.albums.length)albums=opened.metadata.albums;continue}items.push({id:b.id,driveId:b.driveId,driveName:b.driveName,metadata:opened.metadata,data:opened.data})}syncAlbumOptions()
 if(settings.cloudBackup&&drive){const localIds=new Set(items.map(i=>i.driveId));for(const f of await drive.listBlobs()){if(localIds.has(f.id))continue;const opened=await PV96.unpack(await drive.downloadBlob(f.id),key);items.push({id:f.id,driveId:f.id,driveName:f.name,metadata:opened.metadata,data:opened.data})}}
 await render()}
async function render(){previewUrls.forEach(u=>URL.revokeObjectURL(u));previewUrls=[];lazyObserver?.disconnect();lazyObserver=null;
 selected=new Set([...selected].filter(id=>items.some(i=>i.id===id)));renderSelection();
 const q=$('search').value.toLowerCase(),album=$('albumFilter').value,g=$('gallery');g.innerHTML='';let lastDate='';
 for(const item of items.sort((a,b)=>b.metadata.created-a.metadata.created)){const m=item.metadata,isVideo=m.type.startsWith('video');
  if(mediaFilter==='photo'&&isVideo)continue;if(mediaFilter==='video'&&!isVideo)continue;
  if(album==='favourites'&&!m.favourite)continue;if(album!=='all'&&album!=='favourites'&&m.album!==album)continue;
  const date=new Date(m.created).toISOString().slice(0,10);if(q&&!m.name.toLowerCase().includes(q)&&!date.includes(q))continue;
  const day=new Date(m.created).toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'});
  if(day!==lastDate){lastDate=day;const h=document.createElement('h3');h.className='col-12 gallery-date';h.textContent=day;g.append(h)}
  const url=URL.createObjectURL(new Blob([item.data],{type:m.type}));previewUrls.push(url);
  const cell=document.createElement('div');cell.className='col-6 col-md-4 col-lg-3 col-xxl-2 gallery-col';cell.dataset.type=isVideo?'video':'photo';
  const wrap=document.createElement('div');wrap.className='gallery-item';
  const open=document.createElement('button');open.className='gallery-open';open.setAttribute('aria-label',`Open ${m.name}`);
  if(isVideo){const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='none';v.dataset.src=url;
   const label=document.createElement('span');label.className='video-label';label.textContent='▶'+(fmtDuration(m.duration)?' '+fmtDuration(m.duration):'');
   v.addEventListener('loadedmetadata',()=>{label.textContent='▶ '+fmtDuration(v.duration);m.duration=v.duration});
   open.append(v,label);observeLazy(v)}
  else{const img=document.createElement('img');img.alt=m.name;img.loading='lazy';img.decoding='async';img.src=url;open.append(img)}
  open.onclick=()=>action('open',item,url);
  const check=document.createElement('input');check.type='checkbox';check.className='media-check';check.checked=selected.has(item.id);
  check.setAttribute('aria-label',`Select ${m.name}`);
  check.onchange=()=>{check.checked?selected.add(item.id):selected.delete(item.id);renderSelection()};
  wrap.append(open,check);cell.append(wrap);g.append(cell)}
 renderAlbums();renderSummary();
 if(!g.children.length)g.innerHTML=`<div class="col-12 gallery-empty"><p>${items.length?'No photos or videos match. Try another search.':'Your vault is ready. Import your first photo or video to keep it private.'}</p>${items.length?'':'<button type="button" class="btn btn-warning gallery-empty-action" data-empty-import>Import photos/videos</button>'}</div>`}
function albumName(id){return albums.find(a=>a.id===id)?.name||id}
function syncAlbumOptions(){const opts=albums.map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
 $('albumFilter').innerHTML='<option value="all">All albums</option>'+opts+'<option value="favourites">Favourites</option>';
 $('albumSelect').innerHTML=albums.map(a=>`<option value="${esc(a.id)}">Upload to ${esc(a.name)}</option>`).join('');
 $('viewerMove').innerHTML=opts}
async function saveAlbums(){const packed=await PV96.pack({name:'albums',type:'application/x-pv96-albums',albums,created:Date.now()},new Uint8Array(),key);
 await store('readwrite',s=>s.put({id:'__albums__',driveId:null,driveName:packed.driveName,blob:packed.blob}));syncAlbumOptions();renderAlbums()}
function renderAlbums(){const counts={favourites:0};albums.forEach(a=>counts[a.id]=0);items.forEach(i=>{if(counts[i.metadata.album]!==undefined)counts[i.metadata.album]++;if(i.metadata.favourite)counts.favourites++});
 $('albumCards').innerHTML=[...albums.map(a=>[a.id,a.name]),['favourites','Favourites']].map(([id,name])=>`<div class="col-12 col-md-6 col-lg-3"><button data-album="${esc(id)}">${esc(name)}<span>${counts[id]||0} item(s)</span></button></div>`).join('');
 document.querySelectorAll('[data-album]').forEach(b=>b.onclick=()=>{$('albumFilter').value=b.dataset.album;render()});
 $('albumManage').innerHTML=albums.map(a=>`<div class="col-12 col-md-6"><div class="status-box"><strong>${esc(a.name)}</strong><span>${counts[a.id]||0} item(s)</span><button class="btn btn-sm btn-outline-light" data-rename-album="${esc(a.id)}">Rename</button> <button class="btn btn-sm btn-outline-light" data-delete-album="${esc(a.id)}">Delete</button></div></div>`).join('');
 document.querySelectorAll('[data-rename-album]').forEach(b=>b.onclick=async()=>{const a=albums.find(x=>x.id===b.dataset.renameAlbum);const name=prompt('Album name',a.name)?.trim();if(!name)return;a.name=name;await saveAlbums();status('Album renamed.')});
 document.querySelectorAll('[data-delete-album]').forEach(b=>b.onclick=async()=>{if(albums.length<=1){status('Keep at least one album.');return}const id=b.dataset.deleteAlbum;const fallback=albums.find(a=>a.id!==id).id;
  for(const item of items.filter(i=>i.metadata.album===id)){item.metadata.album=fallback;await saveItem(item)}
  albums=albums.filter(a=>a.id!==id);await saveAlbums();status('Album deleted. Its photos were moved, not deleted.');await load()})}
async function gate(name,target){const action=name.toLowerCase().replace(/\s+/g,'-');
 const decision=await Shared96.requestApproval({action:action==='recovery-phrase-creation'?'recovery':action,target,
  requireServer:!!settings.msr96Approval,apiBase:window.PV96_CONFIG?.msr96ApiBase,storage:localStorage,
  confirmLocal:()=>new Promise(resolve=>{pendingGate=resolve;$('gateText').textContent=`Please confirm to ${name.toLowerCase()}.`;$('gate').showModal()})});
 if(!decision.ok)status(decision.label);return decision.ok}
function renderShared96(){const session=Shared96.readSharedSession(localStorage);
 $('shared96State').textContent=session?'Signed in with shared 96. Fresh approval is asked only for delete, download, share and recovery.':'One 96 login for every app. No separate Photo Vault signup.';
 $('login96Btn').hidden=!!session}
async function action(a,item,url){try{if(!key){status('Unlock your vault first.');return}
 if(a==='open'){viewerItem=item;viewerUrl=url;$('viewerBody').innerHTML=item.metadata.type.startsWith('video')?`<video controls autoplay src="${url}"></video>`:`<img alt="${esc(item.metadata.name)}" src="${url}">`;$('viewerName').textContent=item.metadata.name;$('viewerMove').value=item.metadata.album;document.querySelector('[data-viewer-action="fav"]').textContent=item.metadata.favourite?'★':'☆';$('viewer').showModal();return}
 if(a==='fav'){item.metadata.favourite=!item.metadata.favourite;await saveItem(item);closeViewer();return load()}
 if(a==='move'){item.metadata.album=$('viewerMove').value;await saveItem(item);status(`Moved to ${albumName(item.metadata.album)}.` );closeViewer();return load()}
 const confirmed=await gate(a[0].toUpperCase()+a.slice(1),item.driveName);if(!PV96Vault.canExport(!!key,confirmed)){status('Cancelled. Nothing was shared or removed.');return}await logAudit(a,item.driveName);
 if(a==='delete'){if(drive&&item.driveId)await drive.deleteBlob(item.driveId);await store('readwrite',s=>s.delete(item.id));queue.markDone(item.id);await store('readwrite',s=>s.delete(item.id),'queue');renderQueue();status('Removed from your vault.');closeViewer();return load()}
 if(a==='download'){const link=document.createElement('a');link.href=url;link.download=item.metadata.name;link.click()}
 if(a==='export'){const packed=await PV96.pack(item.metadata,item.data,key);const u=URL.createObjectURL(new Blob([packed.blob],{type:'application/octet-stream'}));const link=document.createElement('a');link.href=u;link.download=packed.driveName;link.click();setTimeout(()=>URL.revokeObjectURL(u),1000);status('Backup saved. Keep it somewhere safe.')}
 if(a==='share'){if(navigator.share)await navigator.share({title:item.metadata.name,text:'Shared from Photo Vault 96'});else status('Sharing is not available in this browser.')}
 }catch(e){status(`Action failed: ${e.message}`)}}
async function openVault(){if(!key)await makeKey();$('unlockBtn').textContent='Vault unlocked ✓';$('lockBtn').hidden=false;$('protectionStatus').textContent='96 Protected · Unlocked';$('securityStatus').textContent='Unlocked on this device';$('deviceStatus').textContent='Unlocked on this device';$('keyStatus').textContent='Protected on this device';$('welcomePanel').hidden=true;$('marketing').hidden=true;checkRecoveryWarning();$('homePanel').hidden=false;queue=PV96Vault.createQueue(await store('readonly',s=>s.getAll(),'queue'));audit=PV96Vault.createAuditLog(await store('readonly',s=>s.getAll(),'audit'));renderQueue();status(navigator.onLine?'Welcome back. Your vault is open.':'You are offline. Your vault is open on this device.');await load();armAutoLock()}
function askPin(mode){pinMode=mode;$('pinTitle').textContent=mode==='setup'?'Set this device PIN':mode==='change'?'Set a new PIN':'Enter your PIN';$('pinText').textContent=mode==='unlock'?'Your vault works without internet.':'Choose 8 to 12 numbers, or a passphrase of 12 or more characters. You will use this to open your vault on this device, even without internet. This is not a separate account.';$('pinInput').value='';$('pinError').textContent='';$('pinDialog').showModal();$('pinInput').focus();return new Promise(r=>pinResolve=r)}
$('pinCancel').onclick=()=>{$('pinDialog').close();pinResolve?.(false)};
$('pinSubmit').onclick=async()=>{const pin=$('pinInput').value.trim();
 try{
  if(pinMode==='setup'||pinMode==='change'){const record=await PV96Vault.createPinRecord(pin);await store('readwrite',s=>s.put(record,'pin-record'),'keys');localStorage.removeItem('pv96-pin-failures');localStorage.removeItem('pv96-pin-locked-until');$('pinDialog').close();pinResolve?.(true);return}
  const lockedUntil=Number(localStorage.getItem('pv96-pin-locked-until')||0);
  if(Date.now()<lockedUntil){$('pinError').textContent=`Too many tries. Please wait ${Math.ceil((lockedUntil-Date.now())/1000)} seconds.`;return}
  const record=await store('readonly',s=>s.get('pin-record'),'keys');
  if(await PV96Vault.verifyPin(record,pin)){localStorage.removeItem('pv96-pin-failures');localStorage.removeItem('pv96-pin-locked-until');$('pinDialog').close();pinResolve?.(true)}
  else{const failures=Number(localStorage.getItem('pv96-pin-failures')||0)+1;localStorage.setItem('pv96-pin-failures',String(failures));const delay=PV96Vault.pinDelayMs(failures);if(delay)localStorage.setItem('pv96-pin-locked-until',String(Date.now()+delay));$('pinError').textContent=delay?`Wrong PIN. Please wait ${Math.ceil(delay/1000)} seconds and try again.`:'Wrong PIN. Please try again.';$('pinInput').value=''}
 }catch(e){$('pinError').textContent=e.message}};
$('unlockBtn').onclick=async()=>{try{const record=await store('readonly',s=>s.get('pin-record'),'keys');
  const ok=await askPin(record?'unlock':'setup');if(!ok)return;
  await openVault()}catch(e){status(`Could not open the vault: ${e.message}`)}};
$('pinBtn').onclick=async()=>{if(!key){status('Unlock your vault first.');return}if(await askPin('change'))status('Your PIN has been changed.')};
function lockVault(){clearTimeout(autoLockTimer);previewUrls.forEach(u=>URL.revokeObjectURL(u));previewUrls=[];items=[];key=null;drive=null;selected.clear();mediaFilter='all';document.querySelectorAll('[data-media-filter]').forEach(b=>{b.classList.toggle('active',b.dataset.mediaFilter==='all');b.setAttribute('aria-pressed',String(b.dataset.mediaFilter==='all'))});renderSelection();
 $('gallery').innerHTML='';$('albumCards').innerHTML='';$('search').value='';closeViewer();
 $('lockBtn').hidden=true;$('unlockBtn').textContent='Unlock vault';$('protectionStatus').textContent='96 Protected · Locked';$('securityStatus').textContent='Locked until you unlock it';$('deviceStatus').textContent='Locked until you unlock it';$('homePanel').hidden=true;$('welcomePanel').hidden=false;$('marketing').hidden=false;$('driveBtn').textContent='Connect storage';renderCloud();renderSummary();status('Vault locked.')}
$('lockBtn').onclick=lockVault;
function armAutoLock(){clearTimeout(autoLockTimer);if(!key||!settings.autoLockMinutes)return;autoLockTimer=setTimeout(()=>{if(key){lockVault();status('Vault locked automatically.')}},settings.autoLockMinutes*60000)}
['pointerdown','keydown'].forEach(ev=>window.addEventListener(ev,()=>{if(key)armAutoLock()},{passive:true}));
document.addEventListener('visibilitychange',()=>{if(document.hidden&&key)armAutoLock()});
function renderCloud(){$('cloudBackupToggle').checked=settings.cloudBackup;$('driveBtn').disabled=!settings.cloudBackup;
 $('cloudStatus').textContent=settings.cloudBackup?'Backup: ON':'Backup: OFF';$('driveStatus').textContent=!settings.cloudBackup?'Backup is off. Your photos stay on this device.':drive?'Backup is on · Connected':'Backup is on · Not connected yet'}
$('cloudBackupToggle').onchange=e=>{settings.cloudBackup=e.target.checked;saveSettings();if(!settings.cloudBackup)drive=null;renderCloud();status(settings.cloudBackup?'Backup is on. Connect storage to finish. Nothing is sent until you connect.':'Backup is off. Nothing will be sent anywhere.')};
$('autoLockSelect').value=String(settings.autoLockMinutes);$('msr96Toggle').checked=!!settings.msr96Approval;renderShared96();
$('msr96Toggle').onchange=async e=>{if(!e.target.checked&&settings.msr96Approval){if(!await gate('Turn off 96 approval')){e.target.checked=true;status('96 approval stays on.');return}}settings.msr96Approval=e.target.checked;if(settings.msr96Approval&&!Shared96.readSharedSession(localStorage)){settings.msr96Approval=false;e.target.checked=false;status('Sign in once with 96 first. There is no separate Photo Vault login.');return}saveSettings();status(settings.msr96Approval?'96 approval is on for protected actions.':'96 approval is off.')};
$('login96Btn').onclick=()=>{const url=Shared96.sharedLoginUrl(window.PV96_CONFIG?.msr96ApiBase,location.href);if(url)location.href=url};
$('autoLockSelect').onchange=e=>{settings.autoLockMinutes=Number(e.target.value);saveSettings();armAutoLock();status(settings.autoLockMinutes?`Vault will lock after ${settings.autoLockMinutes} minute(s).`:'Automatic lock is off.')};
renderCloud();
function closeViewer(){$('viewerBody').innerHTML='';viewerItem=null;viewerUrl=null;if($('viewer').open)$('viewer').close()}
$('viewerClose').onclick=closeViewer;
document.querySelectorAll('[data-viewer-action]').forEach(b=>b.onclick=()=>{if(viewerItem)action(b.dataset.viewerAction,viewerItem,viewerUrl)});
window.addEventListener('online',()=>{renderNetwork();flushQueue()});window.addEventListener('offline',renderNetwork);renderNetwork();
$('driveBtn').onclick=()=>{if(!settings.cloudBackup){status('Backup is off. Turn on backup in Settings first.');return}const clientId=window.PV96_CONFIG?.googleClientId;
 if(!clientId){status('Storage connection is not available yet.');return}
 if(!window.google?.accounts?.oauth2){status('Storage connection could not start. Please try again.');return}
 const client=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:PV96Drive.scope,callback:async r=>{if(r.error){status('Storage connection failed. Please try again.');return}drive=PV96Drive.createDriveSync({accessToken:r.access_token,expiresAt:Date.now()+(r.expires_in||3600)*1000,onTokenExpired:()=>{status('Storage connection expired. Please connect storage again; your items are safe.');$('driveStatus').textContent='Storage · Please connect again'}});$('driveBtn').textContent='Storage connected ✓';$('driveStatus').textContent='Backup is on · Connected';status('Storage connected. Backup is on.');if(key){await flushQueue();await load()}}});
 client.requestAccessToken()};
$('fileInput').onchange=async e=>{if(!key){status('Unlock your vault first.');e.target.value='';return}try{if(!await checkRecoveryWarning()&&!items.length){if(!await gate('Import without recovery words')){status('Import stopped. Create recovery words in Settings first.');e.target.value='';return}}let done=0,skipped=0;$('importStates').innerHTML='';$('importProgress').value=0;
 const totalBytes=[...e.target.files].reduce((n,f)=>n+f.size,0);
 if(navigator.storage?.estimate){const est=await navigator.storage.estimate();if(!PV96Vault.hasStorageSpace(est.usage||0,est.quota||0,totalBytes))throw new Error('Not enough space on this device. Nothing was added and your originals are untouched.')}
 for(const file of e.target.files){const state=document.createElement('li');state.textContent=`${file.name}: Reading`; $('importStates').append(state);if(!/^(image|video)\//.test(file.type)||!file.size)throw new Error(`${file.name}: only non-empty photo/video files are accepted.`);if(file.size>512*1024*1024)throw new Error(`${file.name}: file is too large. Maximum size is 512 MB.`);status(`Adding ${++done} of ${e.target.files.length} to your vault…`);state.textContent=`${file.name}: Protecting`;const data=await file.arrayBuffer();const contentHash=await PV96.contentHash(data);let duration;if(file.type.startsWith('video'))duration=await videoDuration(file);
 if(PV96Vault.isDuplicate(items,contentHash)){skipped++;state.textContent=`${file.name}: Already in your vault, not added again`;continue}
 const item={id:crypto.randomUUID(),metadata:{name:file.name,type:file.type,album:$('albumSelect').value,created:file.lastModified||Date.now(),favourite:false,contentHash,duration,verified:false},data};await saveItem(item);
 const stored=await store('readonly',s=>s.get(item.id));const checked=await PV96.unpack(stored.blob,key);
 if(checked.metadata.contentHash!==contentHash||checked.data.byteLength!==data.byteLength){await store('readwrite',s=>s.delete(item.id));throw new Error(`${file.name}: we could not check it was saved safely, so it was not added and your original is untouched.`)}
 item.metadata.verified=true;items.push(item);state.textContent=`${file.name}: Checked and saved`;$('importProgress').value=Math.round(done/e.target.files.length*100)}
 const moved=e.target.files.length-skipped;$('importStatus').textContent=moved?`Checked and saved in your vault: ${moved} item(s). This browser cannot remove the original from your gallery, so please remove it yourself if you want only the vault copy.`:'Nothing new was added.';
 status(`${moved} item(s) checked and saved in your vault${skipped?`; ${skipped} duplicate(s) skipped`:''}.`);await load()}catch(err){status(`Upload failed: ${err.message}`)}e.target.value=''};
$('importInput').onchange=async e=>{if(!key){status('Unlock your vault first.');return}try{let added=0,skipped=0;
 for(const file of e.target.files){const blob=await file.arrayBuffer();if(!PV96.isPv96(blob))throw new Error(`${file.name}: not a Photo Vault backup.`);
  const opened=await PV96.unpack(blob,key);const m=opened.metadata;
  if(!m||typeof m.name!=='string'||!/^(image|video)\//.test(m.type||''))throw new Error(`${file.name}: this backup is damaged.`);
  m.contentHash=m.contentHash||await PV96.contentHash(opened.data);
  if(items.some(i=>i.metadata.contentHash===m.contentHash)){skipped++;continue}
  const item={id:crypto.randomUUID(),metadata:m,data:opened.data};await saveItem(item);items.push(item);added++}
 status(`${added} backup item(s) restored${skipped?`; ${skipped} duplicate(s) skipped`:''}.`);await load()}catch(err){status(`Import failed: ${err.message}`)}e.target.value=''};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{const v=b.dataset.view;
 $('settingsPanel').hidden=v!=='settings';$('securityPanel').hidden=v!=='security';$('importPanel').hidden=v!=='import';$('albumsPanel').hidden=v!=='albums';$('homePanel').hidden=v!=='home'||!key;
 if(v==='home'||v==='gallery'||v==='albums')$('albumFilter').value='all';
 if(key)render();
 const target={home:'homePanel',gallery:'gallery',albums:'albumsPanel',import:'importPanel',security:'securityPanel',settings:'settingsPanel'}[v];
 document.getElementById(target).scrollIntoView({behavior:'smooth'})});
function videoDuration(file){return new Promise(resolve=>{const u=URL.createObjectURL(file),v=document.createElement('video');v.preload='metadata';v.onloadedmetadata=()=>{URL.revokeObjectURL(u);resolve(v.duration)};v.onerror=()=>{URL.revokeObjectURL(u);resolve(undefined)};v.src=u})}
document.querySelectorAll('[data-media-filter]').forEach(b=>b.onclick=()=>{mediaFilter=b.dataset.mediaFilter;document.querySelectorAll('[data-media-filter]').forEach(x=>x.classList.toggle('active',x===b));render()});
$('clearSelection').onclick=()=>{selected.clear();document.querySelectorAll('.media-check').forEach(c=>c.checked=false);renderSelection()};
$('search').oninput=render;$('albumFilter').onchange=render;
$('gateApprove').onclick=()=>{$('gate').close();pendingGate?.(true)};$('gateCancel').onclick=()=>{$('gate').close();pendingGate?.(false)};

async function ensureRecoverableKey(){if(key.extractable)return key;
 const fresh=await crypto.subtle.generateKey({name:'AES-KW',length:256},true,['wrapKey','unwrapKey']);
 for(const item of items){const packed=await PV96.pack(item.metadata,item.data,fresh);
  await store('readwrite',s=>s.put({id:item.id,driveId:item.driveId||null,driveName:packed.driveName,blob:packed.blob}))}
 const alb=await PV96.pack({name:'albums',type:'application/x-pv96-albums',albums,created:Date.now()},new Uint8Array(),fresh);
 await store('readwrite',s=>s.put({id:'__albums__',driveId:null,driveName:alb.driveName,blob:alb.blob}));
 await store('readwrite',s=>s.put(fresh,'vault-key'),'keys');key=fresh;return key}
$('recoveryBtn').onclick=async()=>{if(!key){status('Unlock your vault first.');return}
 if(!await gate('Recovery phrase creation'))return;
 try{const phrase=PV96Vault.generateRecoveryPhrase(12);
  const pkg=await PV96Vault.createRecoveryPackage(await ensureRecoverableKey(),phrase);
  await store('readwrite',s=>s.put(pkg,'recovery-package'),'keys');await logAudit('recovery-package-created','vault');
  checkRecoveryWarning();status(`Write these recovery words down now and keep them safe. They are shown once: ${phrase}`);
 }catch(e){status(`Recovery failed: ${e.message}`)}};

$('createVaultBtn').onclick=()=>$('unlockBtn').click();
$('homeLockBtn').onclick=lockVault;
document.querySelectorAll('[data-quick]').forEach(b=>b.onclick=()=>document.querySelector(`[data-view="${b.dataset.quick}"]`).click());
$('createAlbumBtn').onclick=async()=>{if(!key){status('Unlock your vault first.');return}const name=$('newAlbumName').value.trim();if(!name){status('Write an album name first.');return}
 if(albums.some(a=>a.name.toLowerCase()===name.toLowerCase())){status('That album already exists.');return}
 albums.push({id:crypto.randomUUID(),name});$('newAlbumName').value='';await saveAlbums();status('Album created.')};
$('diagnosticsBtn').onclick=async()=>{if(!key){$('diagnosticsStatus').textContent='Unlock your vault first.';return}
 const ok=await audit.verify();$('diagnosticsStatus').textContent=ok?`Your vault looks healthy. ${items.length} item(s) saved on this device.`:'Something needs attention. Your photos were not changed.'};
(async()=>{try{const record=await store('readonly',s=>s.get('pin-record'),'keys');
 if(record){$('createVaultBtn').textContent='Open My Vault';document.querySelector('#welcomePanel h1').textContent='Welcome back.'}}catch{}})();

document.addEventListener('click',e=>{if(e.target.closest('[data-empty-import]'))document.querySelector('[data-view="import"]').click()});
async function checkRecoveryWarning(){try{const pkg=await store('readonly',s=>s.get('recovery-package'),'keys');$('recoveryWarning').hidden=!!pkg;return !!pkg}catch{return false}}
