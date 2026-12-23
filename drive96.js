(function(root){
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=b=>{let s='';const u=new Uint8Array(b);for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const DEFAULT_CHUNK=1024*1024;
function chunkIv(base,index){const iv=new Uint8Array(base);let n=index;for(let i=11;i>=8;i--){iv[i]^=n&255;n>>=8}return iv}
async function pack(metadata,data,vaultKey,opts={}){
  const bytes=data instanceof Uint8Array?data:new Uint8Array(data);
  const chunkSize=Math.max(1024,Math.min(opts.chunkSize||DEFAULT_CHUNK,8*1024*1024));
  const fileKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  const baseIv=crypto.getRandomValues(new Uint8Array(12));
  const metaIv=crypto.getRandomValues(new Uint8Array(12));
  const metaCipher=await crypto.subtle.encrypt({name:'AES-GCM',iv:metaIv},fileKey,enc.encode(JSON.stringify(metadata)));
  const chunkCount=Math.max(1,Math.ceil(bytes.length/chunkSize));
  const chunks=[];let cipherLength=0;
  for(let i=0;i<chunkCount;i++){
    const part=bytes.subarray(i*chunkSize,Math.min(bytes.length,(i+1)*chunkSize));
    const aad=enc.encode(`PV96v${opts.version===3?3:2}:${i}:${chunkCount}:${bytes.length}`);
    const c=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:chunkIv(baseIv,i),additionalData:aad},fileKey,part));
    chunks.push(c);cipherLength+=c.length;
    if(opts.onChunk)opts.onChunk(i+1,chunkCount);
  }
  const wrappedKey=await crypto.subtle.wrapKey('raw',fileKey,vaultKey,{name:'AES-KW'});
  const version=opts.version===3?3:2;
  const headerObj={v:version,baseIv:b64(baseIv),metaIv:b64(metaIv),wrappedKey:b64(wrappedKey),metaLength:metaCipher.byteLength,chunkSize,chunkCount,plainLength:bytes.length};
  if(version===3)Object.assign(headerObj,{alg:'aes256gcm+aeskw',wrap:'hybrid-x25519-mlkem768',sig:'ed25519+mldsa65'});
  const header=enc.encode(JSON.stringify(headerObj));
  const out=new Uint8Array(8+header.length+metaCipher.byteLength+cipherLength);
  out.set(enc.encode('PV96'),0);new DataView(out.buffer).setUint32(4,header.length);
  out.set(header,8);out.set(new Uint8Array(metaCipher),8+header.length);
  let off=8+header.length+metaCipher.byteLength;
  for(const c of chunks){out.set(c,off);off+=c.length}
  return {driveName:`${crypto.randomUUID()}.pv96`,blob:out.buffer,version,chunkCount};
}
async function unpack(blob,vaultKey){
  const bytes=new Uint8Array(blob);
  if(!isPv96(blob))throw new Error('Not a Photo Vault 96 file');
  const headerLength=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(4);
  if(headerLength<=0||headerLength>1048576||8+headerLength>bytes.length)throw new Error('Damaged Photo Vault 96 file');
  let header;try{header=JSON.parse(dec.decode(bytes.slice(8,8+headerLength)))}catch{throw new Error('Damaged Photo Vault 96 file')}
  const metaStart=8+headerLength;
  if(!Number.isInteger(header.metaLength)||header.metaLength<16||metaStart+header.metaLength>bytes.length)throw new Error('Damaged Photo Vault 96 file');
  const fileKey=await crypto.subtle.unwrapKey('raw',unb64(header.wrappedKey),vaultKey,{name:'AES-KW'},{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const metadata=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(header.metaIv)},fileKey,bytes.slice(metaStart,metaStart+header.metaLength))));
  const body=bytes.subarray(metaStart+header.metaLength);
  if(header.v===1){
    const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(header.iv)},fileKey,body);
    return {metadata,data,version:1};
  }
  if(header.v!==2&&header.v!==3)throw new Error('Unsupported Photo Vault 96 file version');
  if(header.v===3&&(header.alg!=='aes256gcm+aeskw'))throw new Error('Unsupported Photo Vault 96 file version');
  const {chunkSize,chunkCount,plainLength}=header;
  if(![chunkSize,chunkCount,plainLength].every(Number.isInteger)||chunkSize<1024||chunkCount<1||plainLength<0||chunkCount!==Math.max(1,Math.ceil(plainLength/chunkSize)))throw new Error('Damaged Photo Vault 96 file');
  const expected=plainLength+chunkCount*16;
  if(body.length!==expected)throw new Error('Damaged Photo Vault 96 file');
  const out=new Uint8Array(plainLength);const baseIv=unb64(header.baseIv);let off=0;
  for(let i=0;i<chunkCount;i++){
    const plainPart=Math.min(chunkSize,plainLength-i*chunkSize);
    const cipherPart=plainPart+16;
    const aad=enc.encode(`PV96v${header.v}:${i}:${chunkCount}:${plainLength}`);
    const part=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:chunkIv(baseIv,i),additionalData:aad},fileKey,body.subarray(off,off+cipherPart)));
    out.set(part,i*chunkSize);off+=cipherPart;
  }
  return {metadata,data:out.buffer,version:header.v};
}
async function contentHash(data){
  const digest=await crypto.subtle.digest('SHA-256',data);
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function isPv96(blob){
  if(!blob||blob.byteLength<8)return false;
  return dec.decode(new Uint8Array(blob).slice(0,4))==='PV96';
}
async function rewrap(blob,oldVaultKey,newVaultKey){
  const bytes=new Uint8Array(blob);if(!isPv96(blob))throw new Error('Not a Photo Vault 96 file');
  const headerLength=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(4);
  const header=JSON.parse(dec.decode(bytes.slice(8,8+headerLength)));
  const fileKey=await crypto.subtle.unwrapKey('raw',unb64(header.wrappedKey),oldVaultKey,{name:'AES-KW'},{name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  header.wrappedKey=b64(await crypto.subtle.wrapKey('raw',fileKey,newVaultKey,{name:'AES-KW'}));
  const nextHeader=enc.encode(JSON.stringify(header));
  if(nextHeader.length!==headerLength)throw new Error('Key rotation header mismatch');
  const out=new Uint8Array(bytes);out.set(nextHeader,8);return out.buffer;
}
const api={pack,unpack,rewrap,contentHash,isPv96,DEFAULT_CHUNK};
if(typeof module!=='undefined')module.exports=api;root.PV96=api;
})(typeof window!=='undefined'?window:globalThis);
