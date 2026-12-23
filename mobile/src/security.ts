import { aeskw } from '@noble/ciphers/aes';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils';

// PIN protection: PBKDF2-HMAC-SHA256 (expensive KDF), never plain SHA-256.
// The PIN-derived key both verifies the PIN and wraps a copy of the vault KEK,
// so PIN unlock does not need the biometric-bound key copy.
export const PIN_ITERATIONS = 210000;
const enc = new TextEncoder();

export type PinRecord = { v: 2; salt: string; hash: string; wrappedKek: string; iterations: number };

function derive(pin: string, salt: Uint8Array, iterations: number) {
  return pbkdf2(sha256, enc.encode(pin), salt, { c: iterations, dkLen: 32 });
}

export function createPinRecord(pin: string, kek: Uint8Array): PinRecord {
  if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN must be 4 to 8 numbers');
  const salt = randomBytes(16);
  const derived = derive(pin, salt, PIN_ITERATIONS);
  return {
    v: 2,
    salt: bytesToHex(salt),
    hash: bytesToHex(sha256(derived)),
    wrappedKek: bytesToHex(aeskw(derived).encrypt(kek)),
    iterations: PIN_ITERATIONS,
  };
}

// Returns the vault KEK on correct PIN, null on wrong PIN.
export function openPinRecord(record: PinRecord, pin: string): Uint8Array | null {
  if (!record || record.v !== 2 || !/^\d{4,8}$/.test(pin)) return null;
  const derived = derive(pin, hexToBytes(record.salt), record.iterations || PIN_ITERATIONS);
  const candidate = sha256(derived);
  const expected = hexToBytes(record.hash);
  let diff = candidate.length ^ expected.length;
  for (let i = 0; i < Math.min(candidate.length, expected.length); i++) diff |= candidate[i] ^ expected[i];
  if (diff !== 0) return null;
  try { return aeskw(derived).decrypt(hexToBytes(record.wrappedKek)); } catch { return null; }
}

// Growing lockout: free for first 2 mistakes, then doubling wait, capped 5 min.
export function pinDelayMs(failures: number): number {
  if (failures < 3) return 0;
  return Math.min(300000, 1000 * Math.pow(2, Math.min(failures - 3, 8)));
}

// Transactional import journal states. Original deletion is allowed only
// after 'committed' (encrypted copy written + verified by re-decryption).
export type JournalState = 'selected' | 'writing' | 'verifying' | 'committed' | 'completed' | 'failed';
export type JournalEntry = { id: string; tmpName: string; finalName: string; state: JournalState; assetId?: string; at: number };
export const canDeleteOriginal = (e: JournalEntry) => e.state === 'committed';
export const isIncomplete = (e: JournalEntry) => e.state === 'selected' || e.state === 'writing' || e.state === 'verifying' || e.state === 'failed';
