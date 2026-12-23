# Photo Vault 96 — Production Specification Gap Report

Audit date: 2026-12-23. Existing build preserved; no discard or rewrite.
Verdict: **functional web prototype, not production-ready.** Browser IndexedDB KEK storage is not hardware-backed security, and the confirm dialog is not real 96 authentication.

## File-by-file audit

| File | Implemented | Partial / missing |
|---|---|---|
| `public/index.html` | Welcome/setup, unlock entry, Home, Gallery, Import, Albums, Security, Settings, viewer, PIN and confirm dialogs; Bootstrap 12-column; logo; customer-clean language | Native screens, biometric prompt and OS privacy screens missing |
| `public/styles.css` | Emerald/black premium theme, no gallery cards, 2/3/4/6 grid, phone layout | Native screenshot/recent-apps protection impossible in web |
| `public/app.js` | PIN unlock offline, auto/manual lock, verified import, duplicate skip, low-storage abort, custom albums in encrypted registry, date grouping, selection/search/filters, viewer actions, cloud OFF default, queue/audit, diagnostics | Browser cannot delete originals, use Keystore/Secure Enclave, stream-decrypt video, or guarantee crash-safe transactions |
| `public/drive96.js` | Per-file AES-256-GCM DEK, AES-KW wrapped by vault KEK, encrypted metadata/thumbnail field, random `.pv96` names, chunked v2, v1 readable, tamper/wrong-key rejection, key rewrap prototype | Whole file still loaded in browser memory; no native streaming engine |
| `public/vault96.js` | PIN hash/delay, recovery package prototype, queue, conflict rule, family model, hash-chained audit, export/storage/duplicate guards | Recovery not bound to real vault KEK under real 96; family enforcement local only |
| `public/drive-sync.js` | Optional Drive app-folder sync, resumable upload, pagination, token expiry | Mock-tested; real round trip needs Sultan connect; cloud remains OFF by default |
| `public/config.js` | Public OAuth client ID only | Google verification for public users pending |
| `public/privacy.html`, `public/terms.html` | Plain customer privacy/terms | Store listing/legal review pending |
| `tests/smoke.test.mjs` | Automated web/crypto/model tests | Not production security certification; native/device tests missing |
| Private core repo | Architecture/design skeleton | Real 96 authorization and recovery engine missing |

## Screen status

| Screen | Status |
|---|---|
| 01 Welcome/setup | Implemented web: Create My Vault, offline/no-backup/Move explanation, recovery limitation |
| 02 Unlock | Partial: PIN offline + delay; biometric/native key authorization missing |
| 03 Home | Implemented web: counts, storage, recent, quick access, lock |
| 04 Gallery | Implemented web: 2/3/4/6, date groups, search, filters, multi-select, viewer; encrypted thumbnail field exists, separate thumbnail engine missing |
| 05 Import/Move | Partial: progress/states, verify before commit, duplicate/low-storage protection; OS original deletion missing in browser |
| 06 Albums | Implemented web: create/rename/delete custom albums, encrypted album registry/metadata, delete moves media |
| 07 Security | Partial: PIN, auto-lock, device/protection status, recovery info; biometrics/hardware status missing |
| 08 Settings | Implemented web: storage, version, privacy/terms, export via viewer, cloud OFF, plain diagnostics |

## Module status

| Module | Status |
|---|---|
| VaultController | Partial web coordination in `app.js`; native controller missing |
| AuthEngine | Partial PIN; BiometricPrompt/LocalAuthentication missing |
| KeyManager | Partial DEK/KEK/AES-KW + rewrap; hardware-backed KEK missing |
| LocalVaultStorage | Partial IndexedDB encrypted blobs; private native sandbox/SQLCipher missing |
| MediaImportEngine | Partial verified state flow; journal/crash recovery and OS deletion missing |
| MediaCryptoEngine | Implemented web chunked AES-256-GCM; native streaming missing |
| ThumbnailEngine | Partial encrypted thumbnail metadata; generation/separate encrypted store missing |
| GalleryEngine | Implemented web |
| VideoEngine | Partial browser playback; secure streaming decryption missing |
| AlbumEngine | Implemented web |
| LockManager | Implemented web manual/auto/background re-arm; OS restart/privacy screen native-only |
| RecoveryEngine | Partial prototype; real 96-bound recovery missing |
| CloudModule | Implemented optional/off; real round trip and Google verification pending |
| AuditLogger | Implemented local hash chain; native protected audit store missing |

## Acceptance tests PV96-001 to PV96-024

| ID | Status | Evidence / gap |
|---|---|---|
| PV96-001 First setup | Partial | PIN/key created web; hardware key generation missing |
| PV96-002 Valid fingerprint | Missing | Native biometric required |
| PV96-003 Invalid PIN | Pass web | Wrong PIN stays locked, delay tested |
| PV96-004 Internet disabled | Pass web model | Offline PIN/local vault; Sultan airplane-mode phone test pending |
| PV96-005 Import photo | Pass web | Encrypted verified local copy |
| PV96-006 Import video | Pass web | Encrypted verified local copy, duration overlay |
| PV96-007 Wrong key | Pass | Decryption rejected in tests |
| PV96-008 Tampering | Pass | Integrity failure in tests |
| PV96-009 Import interrupted | Partial | Original untouched on failure; crash journal missing |
| PV96-010 Verification fails | Pass web | Vault copy removed, original preserved |
| PV96-011 Verification succeeds | Partial | Commit done; browser cannot attempt OS deletion |
| PV96-012 Deletion denied | Partial | Plain message; native permission flow missing |
| PV96-013 App locked | Partial | Media cleared from UI; native plaintext access test missing |
| PV96-014 Backgrounded | Partial | Auto-lock re-armed; native privacy screen missing |
| PV96-015 Device restart | Missing | Native device test required |
| PV96-016 Thumbnail locked | Partial | Gallery cleared on lock; separate thumbnail store missing |
| PV96-017 Large video | Partial | Chunked format tested; streaming playback missing |
| PV96-018 Cloud disabled | Pass web | OFF default, no queue/upload while off |
| PV96-019 Database corruption | Partial | Damaged file errors; DB recovery missing |
| PV96-020 Duplicate import | Pass web | Hash duplicate skipped, no overwrite |
| PV96-021 Low storage | Pass web guard | Estimate check aborts before import |
| PV96-022 Transaction crash | Missing | Native journal/transaction recovery required |
| PV96-023 Key rotation | Partial | Rewrap prototype tested, media readable with new key |
| PV96-024 Unauthorized export | Pass web guard | Locked or unconfirmed export denied |

Exact acceptance count: **Pass 10, Partial 11, Missing 3** (002, 015, 022).

## Release blockers

Native Android/iOS security engine, Android Keystore/StrongBox, iOS Keychain/Secure Enclave, BiometricPrompt/LocalAuthentication, MediaStore/Photos original deletion, SQLCipher/private sandbox, streaming video, crash journal, real 96 Security Pass, lost-device recovery, independent audit, Sultan phone/airplane-mode test, store/legal approval.

## Mobile continuation (2026-12-23)
- Expo/React Native app added in `mobile/` (Android + iOS one codebase):
  Welcome, Unlock (PIN + biometric), Home, Gallery, Albums, Import,
  Security, Settings; no-card gallery, Protected by 96, 2/3/4/6 grid.
- Same `.pv96` v2 format, verified import, cloud OFF, no auto sync.
- Key in OS secure store; custom StrongBox/Secure Enclave module, native
  original deletion, real MSR 4096 authorization still pending.
- Android preview APK build started on free EAS route; iOS build blocked
  on Apple Developer account/payment decision.

## Audit fixes applied 2026-12-23 (security foundation first)
1. Recovery now wraps the ACTUAL vault KEK; legacy non-extractable keys rotate by re-packing every item first. Test restores a real item; wrong phrase fails.
2. Mobile vault key stored/retrieved with `requireAuthentication: true` (biometric-bound). Fallback where device biometrics are unavailable: no plain key copy; PIN-wrapped copy only.
3. Decrypted cache minimized: photos in memory only, one video cache file while playing, cleared on lock/background/startup/close.
4. Mobile PIN: PBKDF2-HMAC-SHA256 210,000 iterations wrapping the KEK + persistent growing lockout (cap 5 min).
5. Mobile dependencies installed with package-lock; `npm test` runs (26 assertions).
6. Mobile: video playback, albums create/rename/delete/move, favourites, delete, encrypted export/import, genuine Move via MediaLibrary deleteAssetsAsync after verified commit + permission (manual message if denied/no asset id), transactional import journal with crash recovery.
7. Docs corrected: test counts, public OAuth client ID exists (Testing), mobile cloud toggle honestly states not connected / nothing uploads.
Remaining blockers: real MSR 4096 authorization, StrongBox/Secure Enclave custom module, streaming video decryption, SQLCipher, real Drive round trip + Google verification, lost-device recovery end-to-end, independent audit, Sultan phone/airplane test, iOS distribution (Apple account/payment), store approval. Not production-ready.
