# Photo Vault 96 development plan

Goal: convert the existing prototype into a functional Android/iPhone privacy-first vault without replacing its architecture or rebuilding working components.

## Current components to preserve
- Dark professional UI reference: `public/index.html`, `public/styles.css`
- Local vault, albums, favourites, search, photo/video viewer: `public/app.js`
- Per-file AES-256-GCM DEK + vault KEK wrapping and `.pv96` format: `public/drive96.js`
- Google Drive app-folder encrypted-blob sync: `public/drive-sync.js`
- Automated tests: `tests/smoke.test.mjs` (25/25 passing at Review 4)

## Target components
| Component | Responsibility | Current state |
|---|---|---|
| Frontend | Professional dark interface | Web prototype |
| Local database | Encrypted album/file index | IndexedDB prototype |
| Encryption engine | Local encrypt/decrypt | Implemented and unit-tested |
| 96 Security Pass | Authorization and key control | UI gate only; real integration pending |
| Drive API | Upload, download, sync | Code built; OAuth/real round trip pending |
| Recovery module | Secure device recovery | Design only |
| Media viewer | Authorized photo/video display | Web prototype |

## Development order and acceptance gates
1. Functional local vault: import, albums, favourites, search, viewer, delete; phone test passes.
2. Local encryption: tamper, wrong-key, plaintext-absence, and reopen-after-restart tests pass.
3. Device authentication: Android Keystore and iOS Secure Enclave protect key access; biometric unlocks keys, it is not the encryption.
4. 96 Security Pass: fresh approval required for delete, share, original download, export, and recovery changes.
5. Google Drive backup: OAuth, narrow app-folder scope, encrypted `.pv96` upload/list/download/delete round trip verified.
6. Synchronization and recovery: conflict rules, lost-device recovery, revoked-device handling, and restore test pass without plaintext keys reaching Google.
7. Security testing: independent review, large-file/resume, offline queue, token expiry, duplicate detection, metadata leakage, and accessibility/phone checks pass.

## Platform decision
Flutter is a valid shared Android/iPhone route, but it is not adopted automatically. The `.pv96` format, encryption rules, Drive contract, and UI reference stay platform-independent. Choose Flutter or the existing React Native/Expo route only after a small device-key/biometric spike proves Android and iPhone support, free build path, and store constraints. No new app is created from scratch; the native client is a continuation of this build.

Status: planning complete; functional native application not yet production-ready.
