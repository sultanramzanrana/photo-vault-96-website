import { aeskw } from '@noble/ciphers/aes';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils';

// PIN protection: PBKDF2-HMAC-SHA256 (expensive KDF), never plain SHA-256.
// The PIN-derived key both verifies the PIN and wraps a copy of the vault KEK,
// so PIN unlock does not need the biometric-bound key copy.
export const PIN_ITERATIONS = 310000;
export const MAX_MEDIA_BYTES = 100 * 1024 * 1024;
export const validNewPin = (pin: string) => /^\d{6,12}$/.test(pin);
const enc = new TextEncoder();

// No separate PIN hash is stored: correct-PIN proof is AES-KW unwrap success only.
export type PinRecord = { v: 2 | 3; salt: string; hash?: string; wrappedKek: string; iterations: number };

function derive(pin: string, salt: Uint8Array, iterations: number) {
  return pbkdf2(sha256, enc.encode(pin), salt, { c: iterations, dkLen: 32 });
}

export function createPinRecord(pin: string, kek: Uint8Array): PinRecord {
  if (!validNewPin(pin)) throw new Error('PIN must be 6 to 12 numbers');
  const salt = randomBytes(16);
  const derived = derive(pin, salt, PIN_ITERATIONS);
  return {
    v: 3,
    salt: bytesToHex(salt),
    wrappedKek: bytesToHex(aeskw(derived).encrypt(kek)),
    iterations: PIN_ITERATIONS,
  };
}

// Returns the vault KEK on correct PIN, null on wrong PIN.
export function openPinRecord(record: PinRecord, pin: string): Uint8Array | null {
  // Legacy 4-digit PINs still unlock once; new PINs must be 6-12 digits.
  if (!record || (record.v !== 2 && record.v !== 3) || !/^\d{4,12}$/.test(pin)) return null;
  const derived = derive(pin, hexToBytes(record.salt), record.iterations || PIN_ITERATIONS);
  try { return aeskw(derived).decrypt(hexToBytes(record.wrappedKek)); } catch { return null; }
}

// Growing lockout: free for first 2 mistakes, then doubling wait, capped 5 min.
export function pinDelayMs(failures: number): number {
  if (failures < 3) return 0;
  return Math.min(300000, 1000 * Math.pow(2, Math.min(failures - 3, 8)));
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
