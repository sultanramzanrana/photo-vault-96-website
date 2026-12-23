const $=id=>document.getElementById(id);
let key=null,items=[],pendingGate=null,drive=null,previewUrls=[];
const status=t=>$('status').textContent=t;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function db(){return new Promise((res,rej)=>{const r=indexedDB.open('photo-vault-96-drive',2);
 r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains('blobs'))d.createObjectStore('blobs',{keyPath:'id'});if(!d.objectStoreNames.contains('keys'))d.createObjectStore('keys')};
 r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function store(mode,fn,storeName='blobs'){const d=await db();return new Promise((res,rej)=>{const tx=d.transaction(storeName,mode),s=tx.objectStore(storeName),q=fn(s);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}
async function makeKey(){key=await store('readonly',s=>s.get('vault-key'),'keys');
 if(!key){key=await crypto.subtle.generateKey({name:'AES-KW',length:256},false,['wrapKey','unwrapKey']);await store('readwrite',s=>s.put(key,'vault-key'),'keys')}}
async function saveItem(item){const packed=await PV96.pack(item.metadata,item.data,key);let driveId=item.driveId||null;
 if(drive){const uploaded=await drive.uploadBlob(packed.driveName,new Blob([packed.blob]));if(driveId)await drive.deleteBlob(driveId);driveId=uploaded.id}
 await store('readwrite',s=>s.put({id:item.id,driveId,driveName:packed.driveName,blob:packed.blob}));return driveId}
async function load(){items=[];
 if(drive){for(const f of await drive.listBlobs()){const opened=await PV96.unpack(await drive.downloadBlob(f.id),key);items.push({id:f.id,driveId:f.id,driveName:f.name,metadata:opened.metadata,data:opened.data})}}
 else{const blobs=await store('readonly',s=>s.getAll());for(const b of blobs){const opened=await PV96.unpack(b.blob,key);items.push({id:b.id,driveId:b.driveId,driveName:b.driveName,metadata:opened.metadata,data:opened.data})}}
 await render()}
async function render(){previewUrls.forEach(u=>URL.revokeObjectURL(u));previewUrls=[];
 const q=$('search').value.toLowerCase(),album=$('albumFilter').value,g=$('gallery');g.innerHTML='';
 for(const item of items.sort((a,b)=>b.metadata.created-a.metadata.created)){const m=item.metadata;if(album==='favourites'&&!m.favourite)continue;if(album!=='all'&&album!=='favourites'&&m.album!==album)continue;
  const date=new Date(m.created).toISOString().slice(0,10);if(q&&!m.name.toLowerCase().includes(q)&&!date.includes(q))continue;
  const url=URL.createObjectURL(new Blob([item.data],{type:m.type}));previewUrls.push(url);const card=document.createElement('article');card.className='card';
  card.innerHTML=`${m.type.startsWith('video')?`<video controls src="${url}"></video>`:`<img alt="" src="${url}">`}<div><strong></strong><br><small>${date} · ${esc(m.album)} · Drive file ${esc(item.driveName.slice(0,8))}….pv96</small><br><button data-a="fav">${m.favourite?'★':'☆'} Favourite</button><button data-a="download">Download</button><button data-a="share">Share</button><button data-a="delete">Delete</button></div>`;
  card.querySelector('strong').textContent=m.name;card.querySelectorAll('button').forEach(b=>b.onclick=()=>action(b.dataset.a,item,url));g.append(card)}
 renderAlbums();if(!g.children.length)g.innerHTML='<p>Your vault is ready. Upload your first photo or video; it will be encrypted on this device before storage.</p>'}
function renderAlbums(){const counts={family:0,travel:0,work:0,favourites:0};items.forEach(i=>{if(counts[i.metadata.album]!==undefined)counts[i.metadata.album]++;if(i.metadata.favourite)counts.favourites++});$('albumCards').innerHTML=Object.entries(counts).map(([name,count])=>`<button data-album="${name}">${name[0].toUpperCase()+name.slice(1)}<span>${count} encrypted item(s)</span></button>`).join('');document.querySelectorAll('[data-album]').forEach(b=>b.onclick=()=>{$('albumFilter').value=b.dataset.album;render()})}
function gate(name){return new Promise(resolve=>{pendingGate=resolve;$('gateText').textContent=`${name} needs fresh MSR 4096 device + fingerprint approval.`;$('gate').showModal()})}
async function action(a,item,url){if(a==='fav'){item.metadata.favourite=!item.metadata.favourite;await saveItem(item);return load()}
 if(!await gate(a[0].toUpperCase()+a.slice(1)))return;
 if(a==='delete'){if(drive&&item.driveId)await drive.deleteBlob(item.driveId);await store('readwrite',s=>s.delete(item.id));status('Encrypted Drive blob deleted after 96 approval.');return load()}
 if(a==='download'){const link=document.createElement('a');link.href=url;link.download=item.metadata.name;link.click()}
 if(a==='share'){if(navigator.share)await navigator.share({title:item.metadata.name,text:'Shared from Photo Vault 96'});else status('Sharing is not available in this browser.')}}
$('unlockBtn').onclick=async()=>{try{if(!key)await makeKey();$('unlockBtn').textContent='Vault unlocked ✓';$('protectionStatus').textContent='96 Protected · Unlocked';$('securityStatus').textContent='Device authorized for this prototype session';status('Prototype unlocked. Production will verify real MSR 4096 device + fingerprint before unwrapping keys.');await load()}catch(e){status(`Could not open the vault: ${e.message}`)}};
$('driveBtn').onclick=()=>{const clientId=window.PV96_CONFIG?.googleClientId;
 if(!clientId){status('Drive sync code is ready. Add the Google OAuth client ID to enable Connect; Drive will receive encrypted .pv96 blobs only.');return}
 if(!window.google?.accounts?.oauth2){status('Google sign-in library did not load. Please try again.');return}
 const client=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:PV96Drive.scope,callback:async r=>{if(r.error){status('Google Drive connection failed.');return}drive=PV96Drive.createDriveSync({accessToken:r.access_token});$('driveBtn').textContent='Google Drive connected ✓';$('driveStatus').textContent='Google Drive · Connected, encrypted storage only';status('Drive connected. Only encrypted .pv96 blobs will enter the app folder.');if(key)await load()}});
 client.requestAccessToken()};
$('fileInput').onchange=async e=>{if(!key){status('Sign in first.');return}try{let done=0;for(const file of e.target.files){if(!/^(image|video)\//.test(file.type)||!file.size)throw new Error(`${file.name}: only non-empty photo/video files are accepted.`);if(file.size>100*1024*1024)throw new Error(`${file.name}: prototype limit is 100 MB per file.`);status(`Encrypting ${++done} of ${e.target.files.length} on this device…`);const item={id:crypto.randomUUID(),metadata:{name:file.name,type:file.type,album:$('albumSelect').value,created:file.lastModified||Date.now(),favourite:false},data:await file.arrayBuffer()};await saveItem(item)}status(`${e.target.files.length} file(s) encrypted on this device as random-name .pv96 blobs${drive?' and uploaded to your Google Drive app folder':''}.`);await load()}catch(err){status(`Upload failed: ${err.message}`)}e.target.value=''};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{const v=b.dataset.view;$('settingsPanel').hidden=v!=='settings';if(v==='favourites')$('albumFilter').value='favourites';else if(v==='all'||v==='albums')$('albumFilter').value='all';render();document.getElementById(v==='albums'?'albumCards':'gallery').scrollIntoView({behavior:'smooth'})});
$('search').oninput=render;$('albumFilter').onchange=render;
$('gateApprove').onclick=()=>{$('gate').close();pendingGate?.(true)};$('gateCancel').onclick=()=>{$('gate').close();pendingGate?.(false)};
