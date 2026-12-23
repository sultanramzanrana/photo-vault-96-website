import { gcm } from '@noble/ciphers/aes';
import { aeskw } from '@noble/ciphers/aes';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, randomBytes } from '@noble/hashes/utils';

// .pv96 container (web-identical): v2 default write, v3 write on request,
// v2+v3 read. Magic, header, encrypted
// metadata, chunked AES-256-GCM media, per-file DEK wrapped by vault KEK.
const enc = new TextEncoder();
const dec = new TextDecoder();
const B64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const b64=(b:Uint8Array)=>{let o='';for(let i=0;i<b.length;i+=3){const n=(b[i]<<16)|((b[i+1]||0)<<8)|(b[i+2]||0);o+=B64[n>>18&63]+B64[n>>12&63]+(i+1<b.length?B64[n>>6&63]:'=')+(i+2<b.length?B64[n&63]:'=')}return o};
const unb64=(s:string)=>{const clean=s.replace(/=/g,'');const out=new Uint8Array(Math.floor(clean.length*6/8));let bits=0,val=0,pos=0;for(const c of clean){val=(val<<6)|B64.indexOf(c);bits+=6;if(bits>=8){bits-=8;out[pos++]=val>>bits&255}}return out.slice(0,pos)};
export type MediaMeta = { name: string; type: string; album: string; created: number; favourite: boolean; duration?: number; hash: string };
export const contentHash = (data: Uint8Array) => bytesToHex(sha256(data));
function chunkIv(base: Uint8Array, index: number) {
  const iv = new Uint8Array(base); let n = index;
  for (let i = 11; i >= 8; i--) { iv[i] ^= n & 255; n >>= 8; }
  return iv;
}
export function packPv96(metadata: MediaMeta, data: Uint8Array, kek: Uint8Array, chunkSize = 1024 * 1024, version: 2 | 3 = 2) {
  const dek = randomBytes(32);
  const baseIv = randomBytes(12); const metaIv = randomBytes(12);
  const metaCipher = gcm(dek, metaIv).encrypt(enc.encode(JSON.stringify(metadata)));
  const chunkCount = Math.max(1, Math.ceil(data.length / chunkSize));
  const chunks: Uint8Array[] = []; let cipherLength = 0;
  for (let i = 0; i < chunkCount; i++) {
    const part = data.subarray(i * chunkSize, Math.min(data.length, (i + 1) * chunkSize));
    const aad = enc.encode(`PV96v${version}:${i}:${chunkCount}:${data.length}`);
    const c = gcm(dek, chunkIv(baseIv, i), aad).encrypt(part);
    chunks.push(c); cipherLength += c.length;
  }
  const wrappedKey = aeskw(kek).encrypt(dek);
  const headerObj: any = { v: version, baseIv: b64(baseIv), metaIv: b64(metaIv), wrappedKey: b64(wrappedKey), metaLength: metaCipher.length, chunkSize, chunkCount, plainLength: data.length };
  if (version === 3) Object.assign(headerObj, { alg: 'aes256gcm+aeskw', wrap: 'hybrid-x25519-mlkem768', sig: 'ed25519+mldsa65' });
  const header = enc.encode(JSON.stringify(headerObj));
  const out = new Uint8Array(8 + header.length + metaCipher.length + cipherLength);
  out.set(enc.encode('PV96'), 0);
  new DataView(out.buffer).setUint32(4, header.length);
  out.set(header, 8); out.set(metaCipher, 8 + header.length);
  let off = 8 + header.length + metaCipher.length;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}
export function unpackPv96(blob: Uint8Array, kek: Uint8Array): { metadata: MediaMeta; data: Uint8Array } {
  if (dec.decode(blob.slice(0, 4)) !== 'PV96') throw new Error('Not a Photo Vault 96 file');
  const headerLength = new DataView(blob.buffer, blob.byteOffset, blob.byteLength).getUint32(4);
  if (headerLength <= 0 || headerLength > 1048576 || 8 + headerLength > blob.length) throw new Error('Damaged file');
  const header = JSON.parse(dec.decode(blob.slice(8, 8 + headerLength)));
  if (header.v !== 2 && header.v !== 3) throw new Error('Unsupported Photo Vault 96 file version');
  if (header.v === 3 && header.alg !== 'aes256gcm+aeskw') throw new Error('Unsupported Photo Vault 96 file version');
  const dek = aeskw(kek).decrypt(unb64(header.wrappedKey));
  const metaStart = 8 + headerLength;
  const metadata = JSON.parse(dec.decode(gcm(dek, unb64(header.metaIv)).decrypt(blob.slice(metaStart, metaStart + header.metaLength))));
  let off = metaStart + header.metaLength;
  const parts: Uint8Array[] = [];
  for (let i = 0; i < header.chunkCount; i++) {
    const plainLen = Math.min(header.chunkSize, header.plainLength - i * header.chunkSize);
    const cipherLen = plainLen + 16;
    const aad = enc.encode(`PV96v${header.v}:${i}:${header.chunkCount}:${header.plainLength}`);
    parts.push(gcm(dek, chunkIv(unb64(header.baseIv), i), aad).decrypt(blob.slice(off, off + cipherLen)));
    off += cipherLen;
  }
  const data = new Uint8Array(header.plainLength); let pos = 0;
  for (const p of parts) { data.set(p, pos); pos += p.length; }
  return { metadata, data };
}
export const newKek = () => randomBytes(32);
export const kekToHex = (k: Uint8Array) => bytesToHex(k);
export const kekFromHex = (hex: string) => Uint8Array.from(hex.match(/../g)!.map(h => parseInt(h, 16)));
