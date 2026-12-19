const $=id=>document.getElementById(id);
let key=null,items=[],pendingGate=null;
const status=t=>$('status').textContent=t;
function db(){return new Promise((res,rej)=>{const r=indexedDB.open('photo-vault-96-drive',1);r.onupgradeneeded=()=>r.result.createObjectStore('blobs',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function store(mode,fn){const d=await db();return new Promise((res,rej)=>{const tx=d.transaction('blobs',mode),s=tx.objectStore('blobs'),q=fn(s);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}
async function makeKey(){key=await crypto.subtle.generateKey({name:'AES-KW',length:256},false,['wrapKey','unwrapKey'])}
async function saveItem(item){const packed=await PV96.pack(item.metadata,item.data,key);await store('readwrite',s=>s.put({id:item.id,driveName:packed.driveName,blob:packed.blob}))}
async function load(){const blobs=await store('readonly',s=>s.getAll());items=[];for(const b of blobs){const opened=await PV96.unpack(b.blob,key);items.push({id:b.id,driveName:b.driveName,metadata:opened.metadata,data:opened.data})}await render()}
async function render(){const q=$('search').value.toLowerCase(),album=$('albumFilter').value,g=$('gallery');g.innerHTML='';
 for(const item of items.sort((a,b)=>b.metadata.created-a.metadata.created)){const m=item.metadata;if(album==='favourites'&&!m.favourite)continue;if(album!=='all'&&album!=='favourites'&&m.album!==album)continue;
  const date=new Date(m.created).toISOString().slice(0,10);if(q&&!m.name.toLowerCase().includes(q)&&!date.includes(q))continue;
  const url=URL.createObjectURL(new Blob([item.data],{type:m.type})),card=document.createElement('article');card.className='card';
  card.innerHTML=`${m.type.startsWith('video')?`<video controls src="${url}"></video>`:`<img alt="" src="${url}">`}<div><strong></strong><br><small>${date} · ${m.album} · Drive file ${item.driveName.slice(0,8)}….pv96</small><br><button data-a="fav">${m.favourite?'★':'☆'} Favourite</button><button data-a="download">Download</button><button data-a="share">Share</button><button data-a="delete">Delete</button></div>`;
  card.querySelector('strong').textContent=m.name;card.querySelectorAll('button').forEach(b=>b.onclick=()=>action(b.dataset.a,item,url));g.append(card)}
 if(!g.children.length)g.innerHTML='<p>No photos yet. Upload your first memory.</p>'}
function gate(name){return new Promise(resolve=>{pendingGate=resolve;$('gateText').textContent=`${name} needs fresh MSR 4096 device + fingerprint approval.`;$('gate').showModal()})}
async function action(a,item,url){if(a==='fav'){item.metadata.favourite=!item.metadata.favourite;await saveItem(item);return load()}
 if(!await gate(a[0].toUpperCase()+a.slice(1)))return;
 if(a==='delete'){await store('readwrite',s=>s.delete(item.id));status('Encrypted Drive blob deleted after 96 approval.');return load()}
 if(a==='download'){const link=document.createElement('a');link.href=url;link.download=item.metadata.name;link.click()}
 if(a==='share'){if(navigator.share)await navigator.share({title:item.metadata.name,text:'Shared from Photo Vault 96'});else status('Sharing is not available in this browser.')}}
$('unlockBtn').onclick=async()=>{if(!key)await makeKey();$('unlockBtn').textContent='Vault unlocked ✓';status('Prototype unlocked. Production will verify real MSR 4096 device + fingerprint before unwrapping keys.');await load()};
$('driveBtn').onclick=()=>status('Google Drive connection is next: OAuth app-folder access only. Drive will receive encrypted .pv96 blobs, never readable photos.');
$('fileInput').onchange=async e=>{if(!key){status('Sign in first.');return}for(const file of e.target.files){const item={id:crypto.randomUUID(),metadata:{name:file.name,type:file.type,album:$('albumSelect').value,created:file.lastModified||Date.now(),favourite:false},data:await file.arrayBuffer()};await saveItem(item)}status(`${e.target.files.length} file(s) encrypted on this device as random-name .pv96 blobs, ready for your Google Drive.`);await load()};
$('search').oninput=render;$('albumFilter').onchange=render;
$('gateApprove').onclick=()=>{$('gate').close();pendingGate?.(true)};$('gateCancel').onclick=()=>{$('gate').close();pendingGate?.(false)};
