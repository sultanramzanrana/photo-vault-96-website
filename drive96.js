(function(root){
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function pack(metadata,data,vaultKey){
  const fileKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const metaIv=crypto.getRandomValues(new Uint8Array(12));
  const metaCipher=await crypto.subtle.encrypt({name:'AES-GCM',iv:metaIv},fileKey,enc.encode(JSON.stringify(metadata)));
  const fileCipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},fileKey,data);
  const wrappedKey=await crypto.subtle.wrapKey('raw',fileKey,vaultKey,{name:'AES-KW'});
  const header=enc.encode(JSON.stringify({v:1,iv:b64(iv),metaIv:b64(metaIv),wrappedKey:b64(wrappedKey),metaLength:metaCipher.byteLength}));
  const out=new Uint8Array(8+header.length+metaCipher.byteLength+fileCipher.byteLength);
  out.set(enc.encode('PV96'),0);new DataView(out.buffer).setUint32(4,header.length);
  out.set(header,8);out.set(new Uint8Array(metaCipher),8+header.length);
  out.set(new Uint8Array(fileCipher),8+header.length+metaCipher.byteLength);
  return {driveName:`${crypto.randomUUID()}.pv96`,blob:out.buffer};
}
async function unpack(blob,vaultKey){
  const bytes=new Uint8Array(blob);
  if(dec.decode(bytes.slice(0,4))!=='PV96')throw new Error('Not a Photo Vault 96 file');
  if(!isPv96(blob))throw new Error('Not a Photo Vault 96 file');
  const headerLength=new DataView(blob).getUint32(4);
  if(headerLength<=0||8+headerLength>bytes.length)throw new Error('Damaged Photo Vault 96 file');
  const header=JSON.parse(dec.decode(bytes.slice(8,8+headerLength)));
  const fileKey=await crypto.subtle.unwrapKey('raw',unb64(header.wrappedKey),vaultKey,{name:'AES-KW'},{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const metaStart=8+headerLength;
  if(!Number.isInteger(header.metaLength)||header.metaLength<0||metaStart+header.metaLength>bytes.length)throw new Error('Damaged Photo Vault 96 file');
  const metadata=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(header.metaIv)},fileKey,bytes.slice(metaStart,metaStart+header.metaLength))));
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(header.iv)},fileKey,bytes.slice(metaStart+header.metaLength));
  return {metadata,data};
}
async function contentHash(data){
  const digest=await crypto.subtle.digest('SHA-256',data);
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function isPv96(blob){
  if(!blob||blob.byteLength<8)return false;
  return dec.decode(new Uint8Array(blob).slice(0,4))==='PV96';
}
const api={pack,unpack,contentHash,isPv96};
if(typeof module!=='undefined')module.exports=api;root.PV96=api;
})(typeof window!=='undefined'?window:globalThis);
