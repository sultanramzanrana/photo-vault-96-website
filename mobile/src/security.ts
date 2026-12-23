import { aeskw } from '@noble/ciphers/aes';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { argon2id } from '@noble/hashes/argon2';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils';

// PIN protection: PBKDF2-HMAC-SHA256 (expensive KDF), never plain SHA-256.
// The PIN-derived key both verifies the PIN and wraps a copy of the vault KEK,
// so PIN unlock does not need the biometric-bound key copy.
export const PIN_ITERATIONS = 310000; // legacy PBKDF2 records only
// PIN v4 (quantum rollout): 8-12 digit PIN or 12+ char passphrase, Argon2id.
export const ARGON2_PARAMS = { t: 3, m: 65536, p: 4, dkLen: 32 };
export const MAX_MEDIA_BYTES = 100 * 1024 * 1024;
export const validNewPin = (pin: string) => /^\d{8,12}$/.test(pin) || (pin.length >= 12 && !/^\d+$/.test(pin));
export const pinNeedsUpgrade = (r: PinRecord | null) => !r || r.v !== 4;
const enc = new TextEncoder();

// No separate PIN hash is stored: correct-PIN proof is AES-KW unwrap success only.
export type PinRecord = { v: 2 | 3 | 4; salt: string; hash?: string; wrappedKek: string; iterations: number; kdf?: string; params?: typeof ARGON2_PARAMS };

function derive(pin: string, salt: Uint8Array, iterations: number) {
  return pbkdf2(sha256, enc.encode(pin), salt, { c: iterations, dkLen: 32 });
}

export function createPinRecord(pin: string, kek: Uint8Array): PinRecord {
  if (!validNewPin(pin)) throw new Error('Use an 8 to 12 number PIN or a passphrase of 12 or more characters');
  const salt = randomBytes(16);
  const derived = argon2id(enc.encode(pin), salt, ARGON2_PARAMS);
  return {
    v: 4, kdf: 'argon2id', params: ARGON2_PARAMS,
    salt: bytesToHex(salt),
    wrappedKek: bytesToHex(aeskw(derived).encrypt(kek)),
    iterations: 0,
  };
}

// Returns the vault KEK on correct PIN, null on wrong PIN.
export function openPinRecord(record: PinRecord, pin: string): Uint8Array | null {
  // Legacy PINs still unlock once (then upgrade to v4); new secrets are v4 policy.
  if (!record || ![2, 3, 4].includes(record.v) || pin.length < 4 || pin.length > 128) return null;
  let derived: Uint8Array;
  if (record.v === 4) {
    const p = record.params || ARGON2_PARAMS;
    if (!(p.t >= 1 && p.t <= 10 && p.m >= 8192 && p.m <= 262144 && p.p >= 1 && p.p <= 8)) return null; // hostile-param cap
    derived = argon2id(enc.encode(pin), hexToBytes(record.salt), p);
  } else {
    derived = derive(pin, hexToBytes(record.salt), record.iterations || PIN_ITERATIONS);
  }
  try { return aeskw(derived).decrypt(hexToBytes(record.wrappedKek)); } catch { return null; }
}

// Growing lockout: free for first 2 mistakes, then doubling wait, capped 15 min (v4).
export function pinDelayMs(failures: number): number {
  if (failures < 3) return 0;
  return Math.min(900000, 1000 * Math.pow(2, Math.min(failures - 3, 10)));
}

// Transactional import journal states. Original deletion is allowed only
// after 'committed' (encrypted copy written + verified by re-decryption).
export type JournalState = 'selected' | 'writing' | 'verifying' | 'committed' | 'deleting-original' | 'completed' | 'failed' | 'needs-verify';
export type JournalEntry = { id: string; tmpName: string; finalName: string; state: JournalState; assetId?: string; hash?: string; at: number };
export const canDeleteOriginal = (e: JournalEntry) => e.state === 'committed' || e.state === 'deleting-original';
export const isIncomplete = (e: JournalEntry) => e.state === 'selected' || e.state === 'writing' || e.state === 'verifying' || e.state === 'failed';

// Idempotent crash reconciliation for every import crash point.
// Returns the safe action; original deletion is only ever retried after a
// verified final file exists (committed / deleting-original states).
export type JournalAction = 'drop' | 'delete-tmp-preserve-original' | 'verify-final' | 'verify-tmp-then-promote' | 'retry-delete-original' | 'preserve-original-failed';
export function reconcileAction(e: JournalEntry, files: { tmp: boolean; final: boolean }): JournalAction {
  if (e.state === 'completed') return 'drop';
  if (e.state === 'committed' || e.state === 'deleting-original') {
    if (files.final) return 'retry-delete-original';
    if (files.tmp) return 'verify-tmp-then-promote';
    return 'preserve-original-failed';
  }
  // selected/writing/verifying/needs-verify/failed: never delete original.
  if (files.final) return 'verify-final';
  if (files.tmp && e.state === 'needs-verify') return 'verify-tmp-then-promote';
  return 'delete-tmp-preserve-original';
}
export const mediaTooLarge = (bytes?: number | null) => !!bytes && bytes > MAX_MEDIA_BYTES;
