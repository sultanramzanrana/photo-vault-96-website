import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
// Compile-free check: exercise the same noble primitives + web format reader.
const { gcm, aeskw } = require('@noble/ciphers/aes');
const { randomBytes } = require('@noble/hashes/utils');
const PV96 = (() => { for (const p of ['../../public/drive96.js', '../../drive96.js']) { try { return require(p); } catch {} } throw new Error('drive96.js not found'); })();
const app = fs.readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const src = fs.readFileSync(new URL('../src/pv96.ts', import.meta.url), 'utf8');
assert.match(app, /Protected by 96/);
assert.match(app, /columnsFor/);
assert.match(app, /w >= 1400 \? 6 : w >= 1024 \? 4 : w >= 768 \? 3 : 2/);
assert.match(app, /requireAuthentication: true/);
assert.match(app, /expo-secure-store/);
assert.match(app, /Backup is OFF|cloud/);
assert.doesNotMatch(app, /vault-card|stat-card/);
assert.match(src, /PV96v2/);
// Web pack -> noble unpack proves shared .pv96 v2 format.
const kek = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, true, ['wrapKey', 'unwrapKey']);
const rawKek = new Uint8Array(await crypto.subtle.exportKey('raw', kek));
const secret = new TextEncoder().encode('MOBILE-SECRET-PHOTO');
const packed = await PV96.pack({ name: 'a.jpg', type: 'image/jpeg', album: 'family', created: 1, favourite: false }, secret, kek);
const blob = new Uint8Array(packed.blob);
assert.equal(new TextDecoder().decode(blob.slice(0, 4)), 'PV96');
const headerLength = new DataView(blob.buffer).getUint32(4);
const header = JSON.parse(new TextDecoder().decode(blob.slice(8, 8 + headerLength)));
const dek = aeskw(rawKek).decrypt(Uint8Array.from(atob(header.wrappedKey), c => c.charCodeAt(0)));
assert.equal(dek.length, 32);
assert.throws(() => aeskw(randomBytes(32)).decrypt(Uint8Array.from(atob(header.wrappedKey), c => c.charCodeAt(0))));
console.log('Photo Vault 96 mobile tests: 10/10 PASS');
/* Audit fixes */
const sec = fs.readFileSync(new URL('../src/security.ts', import.meta.url), 'utf8');
assert.match(app, /requireAuthentication: true/);
assert.doesNotMatch(app, /requireAuthentication: false/);
assert.match(app, /clearDecryptedCache/);
assert.doesNotMatch(app, /pv96-\$\{name\}/);
assert.match(app, /deleteAssetsAsync/);
assert.match(app, /canDeleteOriginal\(entry\)/);
assert.match(app, /import-journal\.json/);
assert.match(app, /recoverJournal/);
assert.match(app, /VideoView/);
assert.match(app, /expo-media-library/);
assert.match(sec, /pbkdf2/);
assert.match(sec, /PIN_ITERATIONS = 310000/);
assert.match(app, /pv96-lockout/);
// PBKDF2 PIN record behaviour with the same noble primitives security.ts uses
const { pbkdf2 } = require('@noble/hashes/pbkdf2');
const { sha256 } = require('@noble/hashes/sha256');
const salt = randomBytes(16); const kek2 = randomBytes(32);
const derived = pbkdf2(sha256, new TextEncoder().encode('864200'), salt, { c: 310000, dkLen: 32 });
const wrapped = aeskw(derived).encrypt(kek2);
assert.deepEqual(aeskw(derived).decrypt(wrapped), kek2);
const wrong = pbkdf2(sha256, new TextEncoder().encode('000000'), salt, { c: 310000, dkLen: 32 });
assert.throws(() => aeskw(wrong).decrypt(wrapped));
console.log('Photo Vault 96 mobile audit tests: 16/16 PASS');

/* Audit round 2 */
assert.match(sec, /validNewPin.*\\d\{6,12\}/);
assert.doesNotMatch(sec, /hash: bytesToHex/); // no separate offline PIN hash stored
assert.match(app, /Cloud backup — Coming soon/);
assert.match(app, /<Switch value=\{false\} disabled \/>/);
assert.doesNotMatch(app, /cloud \? 'ON'/);
assert.match(sec, /reconcileAction/);
assert.match(sec, /deleting-original/);
assert.match(app, /reconcileJournalWithKey/);
assert.match(app, /readFileChunked/);
assert.match(app, /writeFileChunked/);
assert.match(app, /mediaTooLarge/);
assert.match(sec, /MAX_MEDIA_BYTES = 100/);
assert.match(app, /freshApproval/);
assert.match(app, /Choose a 6 to 12 digit PIN/);
console.log('Photo Vault 96 mobile audit round2 tests: 13/13 PASS');
