// Quantum rollout (2026-12-23): hybrid approval + hybrid recovery.
// Behind flags (config hybridApproval/hybridRecovery, default OFF) until
// every device is updated. Classical AND post-quantum must both pass.
// Honest limit: Android Keystore has no ML-DSA/ML-KEM hardware keys yet,
// so PQ private keys are software-protected: store them encrypted under
// the vault KEK and keep hardware fingerprint binding as device proof.
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { gcm } from '@noble/ciphers/aes.js';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils.js';

const enc = new TextEncoder();
const concat = (...a: Uint8Array[]) => {
  const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o;
};

export const QUANTUM_FLAGS = { hybridApproval: false, hybridRecovery: false, pv96WriteVersion: 2 as 2 | 3 };

// --- Hybrid approval signature: Ed25519 + ML-DSA-65 (delete/share/download)
export function hybridSignKeygen() {
  const ed = ed25519.keygen(); const pq = ml_dsa65.keygen();
  return { edSecret: ed.secretKey, edPublic: ed.publicKey, pqSecret: pq.secretKey, pqPublic: pq.publicKey };
}
export function approvalChallenge(action: string, fileHashHex: string, nonce = randomBytes(32), ts = Date.now()) {
  return concat(enc.encode(`96-approval-v3|${action}|${fileHashHex}|${ts}|`), nonce);
}
export function hybridSign(keys: ReturnType<typeof hybridSignKeygen>, msg: Uint8Array) {
  return { alg: 'ed25519+mldsa65', ed: bytesToHex(ed25519.sign(msg, keys.edSecret)), pq: bytesToHex(ml_dsa65.sign(msg, keys.pqSecret)) };
}
export function hybridVerify(pub: { edPublic: Uint8Array; pqPublic: Uint8Array }, msg: Uint8Array, sig: any): boolean {
  if (!sig || sig.alg !== 'ed25519+mldsa65') return false;
  try {
    return ed25519.verify(hexToBytes(sig.ed), msg, pub.edPublic) &&
           ml_dsa65.verify(hexToBytes(sig.pq), msg, pub.pqPublic);
  } catch { return false; }
}

// --- Hybrid recovery/device wrap: X25519 + ML-KEM-768 -> HKDF -> AES-GCM
export function hybridWrapKeygen() {
  const x = x25519.keygen(); const pq = ml_kem768.keygen();
  return { xSecret: x.secretKey, xPublic: x.publicKey, pqSecret: pq.secretKey, pqPublic: pq.publicKey };
}
const combine = (xShared: Uint8Array, pqShared: Uint8Array) =>
  hkdf(sha512, concat(xShared, pqShared), sha256(enc.encode('pv96-recovery-v3')), enc.encode('96-hybrid-wrap-v3'), 32);

export function wrapKekHybrid(recipientPub: { xPublic: Uint8Array; pqPublic: Uint8Array }, kek: Uint8Array) {
  const eph = x25519.keygen();
  const xShared = x25519.getSharedSecret(eph.secretKey, recipientPub.xPublic);
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(recipientPub.pqPublic);
  const iv = randomBytes(12);
  const ct = gcm(combine(xShared, sharedSecret), iv, enc.encode('PV96-RECOVERY-V3')).encrypt(kek);
  return { v: 3, alg: 'hybrid-x25519-mlkem768', ephX: bytesToHex(eph.publicKey), kemCt: bytesToHex(cipherText), iv: bytesToHex(iv), wrappedKek: bytesToHex(ct) };
}
export function unwrapKekHybrid(recipientKeys: ReturnType<typeof hybridWrapKeygen>, pkg: any): Uint8Array {
  if (!pkg || pkg.v !== 3 || pkg.alg !== 'hybrid-x25519-mlkem768') throw new Error('Unsupported recovery package');
  const xShared = x25519.getSharedSecret(recipientKeys.xSecret, hexToBytes(pkg.ephX));
  const pqShared = ml_kem768.decapsulate(hexToBytes(pkg.kemCt), recipientKeys.pqSecret);
  return gcm(combine(xShared, pqShared), hexToBytes(pkg.iv), enc.encode('PV96-RECOVERY-V3')).decrypt(hexToBytes(pkg.wrappedKek));
}
