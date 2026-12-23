# Photo Vault 96 — Critical / High Roadmap (audit round 2)

Honest status: functional prototype, NOT production-ready. Do not trust
irreplaceable family photos yet.

## Fixed in code (this round)
- PIN minimum 6 digits (web 6-12, mobile 6-12); legacy 4-digit PINs still
  unlock once, new PINs must be 6+. Web PBKDF2-SHA256 600,000 iterations;
  mobile PBKDF2-HMAC-SHA256 310,000. Mobile stores no separate PIN hash:
  correct-PIN proof is AES-KW unwrap of the wrapped KEK only.
- Mobile cloud backup toggle is disabled, labelled "Coming soon", Backup
  always OFF in the app. It can never display ON.
- Import journal reconciles every crash point idempotently
  (selected/writing/verifying/committed/deleting-original/completed):
  unverified = original preserved; verified final = original deletion
  retried once per unlock; already-deleted original counts as done.
- Large media: 100 MB import guard with a clear message and untouched
  original; chunked positioned reads and native-handle chunked writes, no
  full-file Base64 string. `.pv96` v2 already encrypts in 1 MB chunks.
- Decrypted cache: photos memory-only, one video cache file while playing,
  cleared on lock/background/startup/viewer close (best effort; JS/native
  image caches cannot be guaranteed wiped).
- Sensitive actions (export/share/delete) require fresh device
  authentication bound to the secure-store key when available.

## Critical blockers (exact, not faked)
1. Real MSR 4096 authorization: `freshApproval()` in mobile/App.tsx and
   web `gate()` are the integration hooks. Production needs the MSR 4096
   server challenge + registered-device signature + live fingerprint
   verified server-side before KEK use and fresh approval for
   delete/share/download/export/recovery. Blocked on MSR 4096 production
   auth endpoint decision + Sultan device enrollment test.
2. Hardware key: expo-secure-store uses Keychain/Keystore, but a custom
   native module is still needed for StrongBox (Android) / Secure Enclave
   (iOS) non-extractable keys with biometric-bound use. Blocked on native
   Kotlin/Swift module + real-device testing.
3. Streaming: true streaming encrypt/decrypt/playback for large videos
   needs the native module (chunked format exists; JS still holds file
   bytes in memory, hence the 100 MB guard).
4. Recovery: web recovery wraps the actual KEK and is test-proven; mobile
   recovery + lost-device end-to-end (new phone, phrase, re-enroll) is
   not built/tested.
5. Independent security audit: not done. Audit prep = this file,
   GAP-REPORT.md, SECURITY-SELF-AUDIT.md, source ZIP, test suites.
   Needs an external reviewer; cannot self-certify.
6. Device testing: Sultan Android phone test + airplane-mode test pending;
   iOS device test/distribution blocked on Apple Developer account/payment.
7. Signed APK: free EAS Android builds exhausted until 1 Jan 2027; do not
   rebuild until reset or Sultan approves paid.

## Device testing checklist (Sultan, test photos only)
- [ ] Install signed APK, create vault with 6+ digit PIN
- [ ] Fingerprint unlock; wrong PIN lockout message
- [ ] Airplane mode: unlock, gallery, import, play video
- [ ] Move photo: original removed only after verified save
- [ ] Deny gallery permission: original kept, clear message
- [ ] Lock/background: previews gone, unlock required
- [ ] Large video >100 MB: clear limit message, original untouched
- [ ] Kill app mid-import: original preserved, no duplicate
- [ ] Albums/favourites/delete/export encrypted backup + restore
- [ ] Settings shows Cloud backup Coming soon / Backup OFF
