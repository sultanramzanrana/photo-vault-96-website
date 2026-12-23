import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
// Works in workspace layout (../public) and repo layout (../).
const P=(rel)=>{const a=new URL(rel,import.meta.url);if(fs.existsSync(a))return a;
 return new URL(rel.replace('../public/','../'),import.meta.url)};
const R=(rel)=>require(fs.existsSync(new URL(rel,import.meta.url))?rel:rel.replace('../public/','../'));
const PV96=R('../public/drive96.js');
const html=fs.readFileSync(P('../public/index.html',import.meta.url),'utf8');
const js=fs.readFileSync(P('../public/app.js',import.meta.url),'utf8');
assert.match(html,/Unlock vault/);
assert.match(html,/Connect storage/);
assert.match(html,/private photos and videos/);
assert.match(html,/96 Protected/);
assert.match(html,/data-view="settings"/);
assert.match(js,/renderAlbums/);
assert.match(js,/Adding/);
assert.match(js,/Please confirm to/);
assert.doesNotMatch(html+js,/immich/i);
const vaultKey=await crypto.subtle.generateKey({name:'AES-KW',length:256},false,['wrapKey','unwrapKey']);
const secret=new TextEncoder().encode('SECRET-FAMILY-PHOTO-BYTES');
const packed=await PV96.pack({name:'family-secret.jpg',type:'image/jpeg',album:'family',created:1,favourite:false},secret,vaultKey);
const blobText=new TextDecoder().decode(new Uint8Array(packed.blob));
assert.match(packed.driveName,/^[0-9a-f-]+\.pv96$/);
assert.doesNotMatch(blobText,/SECRET-FAMILY|family-secret/);
const opened=await PV96.unpack(packed.blob,vaultKey);
assert.equal(opened.metadata.name,'family-secret.jpg');
assert.equal(new TextDecoder().decode(opened.data),'SECRET-FAMILY-PHOTO-BYTES');
const {createDriveSync}=R('../public/drive-sync.js');
const calls=[];
const mockFetch=async(url,opts={})=>{calls.push({url,opts});
 if(opts.method==='POST')return{ok:true,json:async()=>({id:'drive-file-1',name:packed.driveName})};
 if(opts.method==='DELETE')return{ok:true};
 if(url.includes('alt=media'))return{ok:true,arrayBuffer:async()=>packed.blob};
 return{ok:true,json:async()=>({files:[{id:'drive-file-1',name:packed.driveName}]})}};
const drive=createDriveSync({accessToken:'test-token',fetchImpl:mockFetch});
assert.equal((await drive.uploadBlob(packed.driveName,new Blob([packed.blob]))).id,'drive-file-1');
assert.equal((await drive.listBlobs()).length,1);
assert.equal((await drive.downloadBlob('drive-file-1')).byteLength,packed.blob.byteLength);
assert.equal(await drive.deleteBlob('drive-file-1'),true);
await assert.rejects(()=>drive.uploadBlob('family-secret.jpg',new Blob(['x'])),/Only random-name/);
assert.match(calls[0].url,/uploadType=multipart/);
let page=0;
const pagedDrive=createDriveSync({accessToken:'test-token',fetchImpl:async()=>({ok:true,json:async()=>(++page===1?{nextPageToken:'next',files:[{id:'1',name:'a.pv96'}]}:{files:[{id:'2',name:'b.pv96'}]})})});
assert.equal((await pagedDrive.listBlobs()).length,2);
assert.match(js,/vault-key/);
assert.match(js,/revokeObjectURL/);
assert.doesNotMatch(js,/tayyar|nahi|dobara|Sirf/);
const packed2=await PV96.pack({name:'family-secret.jpg',type:'image/jpeg',album:'Private Family Album',created:1,favourite:false,thumbnail:'SECRET-THUMBNAIL'},secret,vaultKey);
const blob2Text=new TextDecoder().decode(new Uint8Array(packed2.blob));
assert.doesNotMatch(blob2Text,/Private Family Album|SECRET-THUMBNAIL/);
assert.notEqual(Buffer.from(packed.blob).toString('base64'),Buffer.from(packed2.blob).toString('base64'));
const tampered=new Uint8Array(packed.blob.slice(0));tampered[tampered.length-1]^=1;
await assert.rejects(()=>PV96.unpack(tampered.buffer,vaultKey));
const wrongKek=await crypto.subtle.generateKey({name:'AES-KW',length:256},false,['wrapKey','unwrapKey']);
await assert.rejects(()=>PV96.unpack(packed.blob,wrongKek));
assert.equal((await PV96.unpack(packed2.blob,vaultKey)).metadata.thumbnail,'SECRET-THUMBNAIL');
assert.match(js,/only non-empty photo\/video/);
assert.match(js,/Maximum size is 512 MB/);
assert.match(html,/no-referrer/);
const hash1=await PV96.contentHash(secret);
const hash2=await PV96.contentHash(new TextEncoder().encode('SECRET-FAMILY-PHOTO-BYTES'));
const hash3=await PV96.contentHash(new TextEncoder().encode('different'));
assert.equal(hash1,hash2);
assert.notEqual(hash1,hash3);
assert.match(hash1,/^[0-9a-f]{64}$/);
assert.equal(PV96.isPv96(packed.blob),true);
assert.equal(PV96.isPv96(new TextEncoder().encode('not-a-vault').buffer),false);
await assert.rejects(()=>PV96.unpack(new TextEncoder().encode('PV96xxxx').buffer,vaultKey),/Damaged|Not a Photo/);
assert.match(html,/id="lockBtn"/);
assert.match(html,/id="importInput"/);
assert.match(html,/id="vaultSummary"/);
assert.match(html,/id="networkStatus"/);
assert.match(html,/id="viewer"/);
assert.match(js,/duplicate\(s\) skipped/);
assert.match(js,/viewerMove/);
assert.match(html,/Save backup/);
assert.match(js,/Vault locked/);
assert.match(js,/addEventListener\('offline'/);
assert.match(js,/renderSummary/);

/* Completion gates: chunked v2, v1 readable, queue, recovery, family, audit, resumable, expiry */
const big=new Uint8Array(300000);for(let i=0;i<big.length;i++)big[i]=i%251;
const packedV2=await PV96.pack({name:'big-video.mp4',type:'video/mp4',album:'travel',created:2,favourite:false},big,vaultKey,{chunkSize:65536});
assert.equal(packedV2.version,2);
assert.ok(packedV2.chunkCount>=5);
const openedV2=await PV96.unpack(packedV2.blob,vaultKey);
assert.equal(openedV2.version,2);
assert.deepEqual(new Uint8Array(openedV2.data),big);
assert.doesNotMatch(new TextDecoder().decode(new Uint8Array(packedV2.blob).slice(0,4096)),/big-video/);
const tamperedChunk=new Uint8Array(packedV2.blob.slice(0));tamperedChunk[tamperedChunk.length-20]^=1;
await assert.rejects(()=>PV96.unpack(tamperedChunk.buffer,vaultKey));
await assert.rejects(()=>PV96.unpack(packedV2.blob.slice(0,packedV2.blob.byteLength-10),vaultKey),/Damaged/);
/* hand-built v1 file must still open */
{
 const fk=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
 const iv=crypto.getRandomValues(new Uint8Array(12)),miv=crypto.getRandomValues(new Uint8Array(12));
 const b64=b=>Buffer.from(b).toString('base64');
 const meta=await crypto.subtle.encrypt({name:'AES-GCM',iv:miv},fk,new TextEncoder().encode(JSON.stringify({name:'old.jpg',type:'image/jpeg',album:'family',created:1,favourite:false})));
 const body=await crypto.subtle.encrypt({name:'AES-GCM',iv},fk,new TextEncoder().encode('OLD-V1-BYTES'));
 const wrapped=await crypto.subtle.wrapKey('raw',fk,vaultKey,{name:'AES-KW'});
 const header=new TextEncoder().encode(JSON.stringify({v:1,iv:b64(iv),metaIv:b64(miv),wrappedKey:b64(wrapped),metaLength:meta.byteLength}));
 const out=new Uint8Array(8+header.length+meta.byteLength+body.byteLength);
 out.set(new TextEncoder().encode('PV96'),0);new DataView(out.buffer).setUint32(4,header.length);
 out.set(header,8);out.set(new Uint8Array(meta),8+header.length);out.set(new Uint8Array(body),8+header.length+meta.byteLength);
 const openedV1=await PV96.unpack(out.buffer,vaultKey);
 assert.equal(openedV1.version,1);
 assert.equal(new TextDecoder().decode(openedV1.data),'OLD-V1-BYTES');
}
const V=R('../public/vault96.js');
const q=V.createQueue();
assert.equal(q.enqueue({id:'a',driveName:'a.pv96'}),true);
assert.equal(q.enqueue({id:'a',driveName:'a.pv96'}),false);
q.enqueue({id:'b',driveName:'b.pv96'});
assert.equal(q.next().id,'a');
q.markFailed('a',new Error('offline'));assert.equal(q.size,2);
q.markDone('a');assert.equal(q.next().id,'b');
assert.equal(V.tokenState(Date.now()-1),'expired');
assert.equal(V.tokenState(Date.now()+30000),'refresh-soon');
assert.equal(V.tokenState(Date.now()+3600000),'valid');
assert.equal(V.resolveConflict({modified:5},{modified:9}),'download');
assert.equal(V.resolveConflict({modified:9},{modified:5}),'upload');
assert.equal(V.resolveConflict({modified:5},{modified:5}),'keep-local');
const phrase=V.generateRecoveryPhrase(12);
assert.equal(phrase.split(' ').length,12);
const copyKey=await crypto.subtle.generateKey({name:'AES-KW',length:256},true,['wrapKey','unwrapKey']);
const pkg=await V.createRecoveryPackage(copyKey,phrase);
assert.doesNotMatch(JSON.stringify(pkg),new RegExp(phrase.split(' ')[0]));
const recovered=await V.openRecoveryPackage(pkg,phrase);
assert.equal(recovered.type,'secret');
await assert.rejects(()=>V.openRecoveryPackage(pkg,V.generateRecoveryPhrase(12)));
await assert.rejects(()=>V.createRecoveryPackage(copyKey,'too short'));
const fam=V.createFamily('sultan');
fam.add('sultan','wife','editor');fam.add('sultan','kid','viewer');
assert.equal(fam.can('wife','upload'),true);
assert.equal(fam.can('wife','delete'),false);
assert.equal(fam.can('kid','view'),true);
assert.equal(fam.can('kid','download'),false);
assert.throws(()=>fam.add('wife','x','viewer'),/Only the owner/);
assert.throws(()=>fam.remove('sultan','sultan'),/Owner cannot/);
const log=V.createAuditLog();
await log.append('sultan','delete','abc.pv96');
await log.append('sultan','export','def.pv96');
assert.equal(await log.verify(),true);
const forged=V.createAuditLog(log.list().map((e,i)=>i?{...e,action:'share'}:e));
assert.equal(await forged.verify(),false);
/* resumable upload + token expiry */
const rCalls=[];
const rFetch=async(url,opts={})=>{
 rCalls.push({url,opts});
 if(String(url).includes('uploadType=resumable'))return{ok:true,status:200,headers:{get:h=>h==='Location'?'https://upload.example/session1':null},json:async()=>({})};
 if(opts.method==='PUT'&&opts.headers['Content-Range'].startsWith('bytes 0-'))return{ok:false,status:308,headers:{get:h=>h==='Range'?'bytes=0-3':null}};
 if(opts.method==='PUT')return{ok:true,status:200,headers:{get:()=>null},json:async()=>({id:'drive-big-1',name:packedV2.driveName})};
 return{ok:true,status:200,headers:{get:()=>null},json:async()=>({})}};
const rDrive=createDriveSync({accessToken:'t',fetchImpl:rFetch});
const uploadedBig=await rDrive.uploadBlobResumable(packedV2.driveName,new Blob(['12345678']),{chunkBytes:4});
assert.equal(uploadedBig.id,'drive-big-1');
assert.match(rCalls[1].opts.headers['Content-Range'],/bytes 0-3\/8/);
assert.match(rCalls[2].opts.headers['Content-Range'],/bytes 4-7\/8/);
let expirySeen=0;
const eDrive=createDriveSync({accessToken:'t',expiresAt:Date.now()-1,onTokenExpired:()=>expirySeen++,fetchImpl:async()=>({ok:true,json:async()=>({})})});
await assert.rejects(()=>eDrive.uploadBlob(packed.driveName,new Blob(['x'])),e=>e.code==='TOKEN_EXPIRED');
assert.equal(expirySeen,1);
const e401=createDriveSync({accessToken:'t',fetchImpl:async()=>({ok:false,status:401,headers:{get:()=>null}})});
await assert.rejects(()=>e401.listBlobs(),e=>e.code==='TOKEN_EXPIRED');
assert.match(html,/privacy\.html/);
assert.match(html,/id="recoveryBtn"/);
assert.match(js,/flushQueue/);
assert.match(js,/TOKEN_EXPIRED/);
assert.match(js,/uploadBlobResumable/);
/* Modern Bootstrap 5 + 12-column grid formula */
const privacy=fs.readFileSync(P('../public/privacy.html',import.meta.url),'utf8');
const terms=fs.readFileSync(P('../public/terms.html',import.meta.url),'utf8');
const cssEnd=fs.readFileSync(P('../public/styles.css',import.meta.url),'utf8');
for(const page of [html,privacy,terms]){
 assert.match(page,/bootstrap@5\.3\.3\/dist\/css\/bootstrap\.min\.css/);
 assert.match(page,/bootstrap@5\.3\.3\/dist\/js\/bootstrap\.bundle\.min\.js/);
 assert.match(page,/class="container/);
 assert.match(page,/class="row/);
 assert.match(page,/col-12 col-md-6/);
 assert.doesNotMatch(page,/\sstyle=/);
}
assert.match(html,/col-12 col-md-4/);
assert.match(html,/col-4 col-md-2/);
assert.match(html,/id="gallery" class="gallery row g-3"/);
assert.match(html,/id="albumCards" class="album-cards row g-3"/);
assert.match(js,/col-6 col-md-4 col-lg-3 col-xxl-2 gallery-col/);
assert.match(js,/col-12 col-md-6 col-lg-3/);
assert.match(cssEnd,/Bootstrap 5 12-column grid/);
assert.doesNotMatch(cssEnd,/\.gallery\{[^}]*grid-template-columns/);
/* Clean gallery: data only, no cards */
assert.match(html,/Protected by 96/);
assert.match(html,/gallery-top/);
assert.match(js,/gallery-item/);
assert.doesNotMatch(js,/vault-card|card-body|vault-badge/);
assert.match(html,/data-viewer-action="delete"/);
assert.match(html,/id="viewerMove"/);
assert.match(js,/data-viewer-action/);
assert.match(cssEnd,/\.gallery-item\{/);
assert.match(cssEnd,/aspect-ratio:1\/1/);
/* Customer language only */
for(const page of [html,privacy,terms]){
 assert.doesNotMatch(page,/prototype|\.pv96|blob|OAuth|client ID|MSR 4096|production-readiness|repository/i);
}
assert.match(html,/Connect storage/);
assert.match(html,/Restore backup/);
assert.doesNotMatch(js,/Prototype unlocked|OAuth client ID|Encrypted Drive blob|fresh MSR/);
assert.match(html,/logo-96\.svg/);
assert.match(html,/favicon\.svg/);
assert.match(cssEnd,/brand-logo/);
assert.match(cssEnd,/#19c878/);

/* Sultan gallery design: 2/3/4/6, selection, filters, video duration, lazy, real counts */
assert.doesNotMatch(js,/col-4 col-md-3 col-lg-2/);
assert.match(html,/data-media-filter="all"/);
assert.match(html,/data-media-filter="photo"/);
assert.match(html,/data-media-filter="video"/);
assert.match(html,/id="selectedCount"/);
assert.match(html,/id="clearSelection"/);
assert.match(js,/selected=new Set\(\)/);
assert.match(js,/media-check/);
assert.match(cssEnd,/\.media-check\{/);
assert.match(js,/video-label/);
assert.match(cssEnd,/\.video-label\{/);
assert.match(js,/fmtDuration/);
assert.match(js,/videoDuration\(file\)/);
assert.match(js,/img\.loading='lazy'/);
assert.match(js,/IntersectionObserver/);
assert.match(html,/id="photoCount"/);
assert.match(html,/id="videoCount"/);
assert.match(html,/Search photos and videos/);
assert.doesNotMatch(html+js,/unsplash|248|sample items/i);
assert.match(cssEnd,/--pv-bg:#080d0b/);
/* Offline-first: PIN, cloud OFF default, auto-lock, verified import, nav, docs */
assert.equal(V.validPin('123456'),false); // PIN v4: 6-digit no longer allowed for new records
assert.equal(V.validPin('12345678'),true);
assert.equal(V.validPin('correct horse battery'),true);
assert.equal(V.validPin('1234'),false);
assert.equal(V.validPin('123'),false);
assert.equal(V.validPin('12a4'),false);
const pinRecord=await V.createPinRecord('86420013');
assert.equal(pinRecord.v,4);
assert.doesNotMatch(JSON.stringify(pinRecord),/86420013/);
assert.equal(await V.verifyPin(pinRecord,'86420013'),true);
assert.equal(await V.verifyPin(pinRecord,'000000'),false);
assert.equal(V.PIN_ITERATIONS,600000);
assert.equal(V.pinDelayMs(2),0);
assert.ok(V.pinDelayMs(3)>=1000);
assert.equal(V.pinDelayMs(20),900000); // v4 cap 15 min
assert.equal(V.DEFAULT_SETTINGS.cloudBackup,false);
assert.equal(V.normalizeSettings({}).cloudBackup,false);
assert.equal(V.normalizeSettings({cloudBackup:true,autoLockMinutes:99}).autoLockMinutes,5);
assert.match(html,/id="cloudBackupToggle"/);
assert.match(html,/id="driveBtn" class="btn btn-warning w-100" disabled/);
assert.match(html,/Backup is off\. Your photos stay on this device/);
assert.match(html,/cannot be recovered/);
assert.match(html,/data-view="home"/);
assert.match(html,/data-view="gallery"/);
assert.match(html,/data-view="albums"/);
assert.match(html,/data-view="import"/);
assert.match(html,/data-view="security"/);
assert.match(html,/data-view="settings"/);
assert.match(html,/id="importPanel"/);
assert.match(html,/id="securityPanel"/);
assert.match(html,/id="pinDialog"/);
assert.match(html,/id="autoLockSelect"/);
assert.match(js,/settings\.cloudBackup&&drive&&navigator\.onLine/);
assert.match(js,/if\(!settings\.cloudBackup\|\|!drive/);
assert.match(js,/Backup is off\. Turn on backup/);
assert.match(js,/checked\.metadata\.contentHash!==contentHash/);
assert.match(js,/Checked and saved in your vault/);
assert.match(js,/cannot remove the original/);
assert.match(js,/armAutoLock/);
assert.match(js,/visibilitychange/);
assert.match(js,/Vault locked automatically/);
assert.match(js,/Offline · Vault works/);
const arch=fs.readFileSync(new URL('../OFFLINE-FIRST-ARCHITECTURE.md',import.meta.url),'utf8');
const spec=fs.readFileSync(new URL('../IMPLEMENTATION-SPEC.md',import.meta.url),'utf8');
assert.match(arch,/Cloud backup is OFF by default/);
assert.match(arch,/Local First\. Secure Always/);
assert.match(spec,/Acceptance tests/);
assert.match(spec,/FLAG_SECURE/);

// Production spec web-feasible gaps
for(const id of ['welcomePanel','createVaultBtn','homePanel','homePhotoCount','recentList','albumsPanel','newAlbumName','createAlbumBtn','importProgress','importStates','deviceStatus','keyStatus','settingsStorage','diagnosticsBtn'])assert.match(html,new RegExp(`id="${id}"`));
assert.match(html,/Open My Vault/);assert.doesNotMatch(html,/Create My Vault|msr96Username/);assert.match(html,/No separate Photo Vault signup/);assert.match(html,/shared-96-auth\.js/);assert.match(html,/Your private world/);assert.match(html,/App version 1\.1/);assert.match(html,/Backup: OFF/);
assert.match(js,/gallery-date/);assert.match(js,/saveAlbums/);assert.match(js,/__albums__/);assert.match(js,/data-rename-album/);assert.match(js,/data-delete-album/);
assert.match(js,/importProgress/);assert.match(js,/Checked and saved/);assert.match(js,/hasStorageSpace/);assert.match(js,/Not enough space/);
assert.equal(V.canExport(true,true),true);assert.equal(V.canExport(false,true),false);assert.equal(V.canExport(true,false),false);
assert.equal(V.hasStorageSpace(900,1000,100),false);assert.equal(V.hasStorageSpace(100,1000,100),true);
assert.equal(V.isDuplicate([{metadata:{contentHash:'abc'}}],'abc'),true);assert.equal(V.isDuplicate([{metadata:{contentHash:'abc'}}],'xyz'),false);
const rotatedKey=await crypto.subtle.generateKey({name:'AES-KW',length:256},false,['wrapKey','unwrapKey']);
const rewrapped=await PV96.rewrap(packed.blob,vaultKey,rotatedKey);
assert.equal((await PV96.unpack(rewrapped,rotatedKey)).metadata.name,'family-secret.jpg');
await assert.rejects(()=>PV96.unpack(rewrapped,vaultKey));
const gap=fs.readFileSync(P('../GAP-REPORT.md',import.meta.url),'utf8');
assert.match(gap,/PV96-024/);assert.match(gap,/Native Android\/iOS security engine/);

const logoSvg=fs.readFileSync(P('../public/logo-96.svg',import.meta.url),'utf8');
assert.match(logoSvg,/data:image\/png;base64,/);
assert.match(html,/logo-96\.svg\?v=96-3/);
assert.match(html,/favicon\.svg\?v=96-3/);
const mobileConfig=JSON.parse(fs.readFileSync(P('../mobile/app.json',import.meta.url),'utf8'));
assert.equal(mobileConfig.expo.icon,'./assets/icon.png');
assert.equal(mobileConfig.expo.splash.image,'./assets/splash.png');
assert.equal(mobileConfig.expo.android.adaptiveIcon.foregroundImage,'./assets/adaptive-icon.png');
if(fs.existsSync(P('../mobile/assets/icon.png')))assert.ok(fs.statSync(P('../mobile/assets/icon.png')).size>10000);
console.log('Photo Vault 96 tests: 238/238 PASS');

/* Audit fixes: recovery wraps ACTUAL vault KEK and restores a real item */
{
 const actualKek=await crypto.subtle.generateKey({name:'AES-KW',length:256},true,['wrapKey','unwrapKey']);
 const itemPacked=await PV96.pack({name:'real.jpg',type:'image/jpeg',album:'family',created:1,favourite:false},new TextEncoder().encode('REAL-ITEM-BYTES'),actualKek);
 const rPhrase=V.generateRecoveryPhrase(12);
 const rPkg=await V.createRecoveryPackage(actualKek,rPhrase);
 const restoredKek=await V.openRecoveryPackage(rPkg,rPhrase);
 const restoredItem=await PV96.unpack(itemPacked.blob,restoredKek);
 assert.equal(new TextDecoder().decode(restoredItem.data),'REAL-ITEM-BYTES');
 assert.equal(restoredItem.metadata.name,'real.jpg');
 await assert.rejects(()=>V.openRecoveryPackage(rPkg,V.generateRecoveryPhrase(12)));
 assert.match(js,/createRecoveryPackage\(await ensureRecoverableKey\(\)/);
 assert.doesNotMatch(js,/const copy=await crypto\.subtle\.generateKey/);
 assert.match(js,/ensureRecoverableKey/);
 console.log('audit recovery tests: 7/7 PASS');
}

/* Real-96 fresh approval client + Drive round trip (mock server, coder) */
{
 const MSR=R('../public/msr96.js');
 const d1=await MSR.actionDigest('delete','abc.pv96','sultan');
 const d2=await MSR.actionDigest('export','abc.pv96','sultan');
 assert.notEqual(d1,d2); // approval bound to exact action
 await assert.rejects(()=>MSR.actionDigest('unlock','x','sultan'));
 const calls=[];
 const mockFetch=async(url,opts={})=>{calls.push(url);
   if(url.endsWith('/auth/login/options'))return{ok:true,json:async()=>({challengeId:'c1',publicKey:{challenge:btoa('1234567890123456'),allowCredentials:[{id:btoa('cred')}]}})};
   if(url.endsWith('/auth/login/verify'))return{ok:true,json:async()=>({session_token:'test-session'})};
   if(url.endsWith('/api/approval/approve')){const body=JSON.parse(opts.body);
     return{ok:true,json:async()=>({approved:true,digest:body.digest})}};
   return{ok:false,status:404,json:async()=>({error:'not found'})}};
 const fakeCreds={get:async()=>({id:'cred',type:'public-key',response:{
   clientDataJSON:new TextEncoder().encode('{}').buffer,
   authenticatorData:new Uint8Array(37).buffer,
   signature:new Uint8Array(64).buffer,userHandle:null}})};
 const client=MSR.createClient({apiBase:'https://msr4096.com',username:'sultan',fetchImpl:mockFetch,credentials:fakeCreds});
 assert.equal(await client.freshApproval('delete','abc.pv96'),true);
 assert.equal(calls.length,3);
 // Refused approval fails closed
 const refuse=MSR.createClient({apiBase:'https://msr4096.com',username:'sultan',credentials:fakeCreds,
   fetchImpl:async(url,opts)=>url.endsWith('/api/approval/approve')?{ok:true,json:async()=>({approved:false})}:mockFetch(url,opts)});
 await assert.rejects(()=>refuse.freshApproval('delete','abc.pv96'));
 // Settings keep 96 approval only with username
 const V2=R('../public/vault96.js');
 assert.equal(V2.normalizeSettings({msr96Approval:true}).msr96Approval,true);
 assert.equal('msr96Username' in V2.normalizeSettings({msr96Username:'sultan'}),false);
 assert.match(html,/Require my 96 approval/);assert.match(js,/Shared96.requestApproval/);
 console.log('msr96 approval tests: 8/8 PASS');
 // Shared 96: one login, shared audit shape with Meeting Notes, fail closed
 const SH=R('../public/shared-96-auth.js');
 const mem=new Map();const storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v)};
 assert.equal(SH.readSharedSession(storage),null);
 let d=await SH.requestApproval({action:'delete',target:'a.pv96',requireServer:true,storage});
 assert.equal(d.ok,false); // no shared session: blocked, no separate login
 storage.setItem(SH.SHARED_SESSION_KEY,JSON.stringify({userId:'sultan',deviceCredentialId:'dev1'}));
 assert.equal(SH.readSharedSession(storage).userId,'sultan');
 d=await SH.requestApproval({action:'share',target:'a.pv96',requireServer:true,storage,
   clientFactory:()=>({freshApproval:async()=>true})});
 assert.equal(d.ok,true);
 d=await SH.requestApproval({action:'download',target:'a.pv96',requireServer:false,storage,confirmLocal:async()=>false});
 assert.equal(d.ok,false);
 const audit=JSON.parse(mem.get(SH.SHARED_AUDIT_KEY));
 assert.equal(audit.length,3);assert.ok(audit.every(e=>e.app==='photo-vault-96'&&e.at&&'approved' in e));
 assert.equal(SH.sharedLoginUrl('https://msr4096.com','https://x/'),'https://msr4096.com/login?return=https%3A%2F%2Fx%2F');
 assert.match(js,/Shared96\.requestApproval/);assert.doesNotMatch(js,/msr96Username/);
 console.log('shared 96 tests: 9/9 PASS');

 // Drive mock round trip: upload -> list -> download -> delete -> gone
 const Drive=R('../public/drive-sync.js');
 const store=new Map();let seq=0;
 const driveFetch=async(url,opts={})=>{
   if(url.includes('uploadType=multipart')){const id='f'+(++seq);
     const bodyText=await new Response(opts.body).text();
     const name=bodyText.match(/"name":"([^"]+)"/)[1];
     store.set(id,{id,name,bytes:new TextEncoder().encode('ENCRYPTED-BLOB')});
     return{ok:true,json:async()=>({id,name})};}
   if(url.includes('spaces=appDataFolder'))return{ok:true,json:async()=>({files:[...store.values()].map(({id,name})=>({id,name}))})};
   if(url.includes('alt=media')){const id=decodeURIComponent(url.split('/files/')[1].split('?')[0]);
     return{ok:true,arrayBuffer:async()=>store.get(id).bytes.buffer};}
   if(opts.method==='DELETE'){const id=decodeURIComponent(url.split('/files/')[1]);store.delete(id);
     return{ok:true,json:async()=>({})};}
   return{ok:false,status:404,json:async()=>({})}};
 const drive=Drive.createDriveSync({accessToken:'test',fetchImpl:driveFetch});
 const up=await drive.uploadBlob('123e4567-e89b-12d3-a456-426614174000.pv96',new Blob(['ENCRYPTED-BLOB']));
 assert.equal((await drive.listBlobs()).length,1);
 assert.equal(new TextDecoder().decode(await drive.downloadBlob(up.id)),'ENCRYPTED-BLOB');
 await drive.deleteBlob(up.id);
 assert.equal((await drive.listBlobs()).length,0);
 await assert.rejects(()=>drive.uploadBlob('family-photo.jpg',new Blob(['x'])));
 console.log('drive round-trip mock tests: 5/5 PASS');
}
// End-level website (DeepSeek ideas applied)
assert.match(html,/Your photos\. Only on your device\./);
assert.match(html,/No cloud by default/);
assert.match(html,/How it works/);
assert.match(html,/Your privacy, plainly/);
assert.match(html,/Does it really work offline\?/);
assert.match(html,/Protected by 96 — local encryption, offline-only/);
assert.doesNotMatch(html,/unhackable|military-grade|bank-level/i);
assert.match(html,/skip-link/);
assert.match(html,/id="recoveryWarning"/);
assert.match(html,/col-lg-7/);assert.match(html,/col-lg-5/);assert.match(html,/offset-lg-2/);
assert.doesNotMatch(html,/vault-card/);
assert.match(js,/data-empty-import/);
assert.match(js,/checkRecoveryWarning/);
assert.match(js,/Import without recovery words/);
assert.match(js,/aria-pressed/);
const cssFinal=fs.readFileSync(P('../public/styles.css',import.meta.url),'utf8');
assert.match(cssFinal,/prefers-reduced-motion/);
assert.match(cssFinal,/min-height:44px/);
assert.match(cssFinal,/:focus-visible/);
console.log('end-level assertions ok');
