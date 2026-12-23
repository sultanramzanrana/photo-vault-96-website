# Photo Vault 96 — Implementation Specification

Screen-by-screen, module-by-module spec and acceptance test plan against
OFFLINE-FIRST-ARCHITECTURE.md. Existing DEK/KEK code is preserved; the web
prototype is not the production vault.

## Screens
| Screen | Purpose | Key rules |
|---|---|---|
| Home | Vault overview, recent media, lock state | No media previews while locked |
| Gallery | All photos/videos, 12-column grid (2/3/4/6 per row) | Protected by 96 on top; no cards; search, All/Photos/Videos, multi-select, date grouping |
| Albums | Private collections | Encrypted album names; favourites |
| Import | Move media into vault | Verify before marking moved; original deleted only after verification + OS permission |
| Security | PIN, biometrics, auto-lock | Brute-force delay; background/timeout lock |
| Settings | Storage, backup opt-in, recovery | Cloud OFF default; no-backup warning in plain language |
| Viewer | Full-screen photo / video player | Actions inside viewer; explicit approval for share/export/delete |

## Modules
- UI layer (Bootstrap 12-column web; native Android Kotlin / iOS Swift).
- Vault controller — orchestrates auth, import, gallery, lock lifecycle.
- Authentication engine — biometrics (Android BiometricPrompt / iOS
  LocalAuthentication), PIN fallback (PBKDF2-SHA256 salted hash, growing
  delay), 96 Security Pass authorization (pending integration).
- Device key manager — Android Keystore / Apple Keychain + Secure Enclave;
  authentication-gated KEK access; offline provisioned capability.
- Encryption engine — AES-256-GCM, unique DEK + nonce per file, authenticated
  metadata, streaming encryption for large videos (no full-file RAM load).
- Media import engine — transactional jobs, verification, crash recovery:
  interrupted imports resume or roll back; original untouched until verified.
- Gallery engine — encrypted thumbnails, lazy loading/pagination for 10,000+
  items, encrypted search index.
- Encrypted database — SQLCipher or equivalent; schema in architecture doc.
- Optional cloud module — disabled by default; explicit opt-in toggle before
  connect/upload; encrypted blobs only; keys never leave the device.
- Platform protections — Android FLAG_SECURE + recent-apps hiding; iOS
  privacy blur on resign-active, screenshot detection where supported;
  rooted/jailbroken detection and policy; secure temp-file cleanup.

## Native plan
Android: Kotlin + Android Keystore + MediaStore/Storage Access Framework
(source deletion via MediaStore trash/delete permission flow).
iOS: Swift + Keychain + LocalAuthentication + Photos framework (deletion via
PHPhotoLibrary change request, user-confirmed by iOS).
Shared: security specification, `.pv96` media format, key-management rules.

## Crash recovery
Import jobs are journaled before each step (read → encrypt → write → verify →
delete-original → activate). On restart, incomplete jobs are inspected:
verified vault copies activate; unverified copies are discarded; originals are
never deleted by recovery. Database transactions keep index and files consistent.

## Acceptance tests
1. Airplane mode: unlock with PIN/biometrics, browse, search, play video, import.
2. Cloud OFF default: fresh install sends no network media traffic; connect/upload
   impossible until explicit opt-in toggle is on.
3. Move import: verified copy activates; simulated verification failure leaves
   original untouched; deletion-permission denial keeps vault copy + plain message.
4. PIN: wrong PINs trigger growing delay; stored record contains no plaintext PIN.
5. Auto-lock: background past timeout and manual lock hide all media; restart locks.
6. Encryption: tampered blob fails; wrong KEK fails; plaintext name/content absent.
7. Large video: streaming import/playback without full-file memory load.
8. Crash during import at each journal step: safe resume/rollback, no data loss.
9. Screenshot/recent-apps: sensitive previews hidden where the OS supports it.
10. No-backup warning shown at setup and in Settings in customer language.
11. Gallery grid: 2/3/4/6 per row; selection, filters, video duration overlay.
12. Customer UI contains no technical/internal wording.

## Pending (not faked)
Real 96 Security Pass authorization, native Keystore/Secure Enclave build,
lost-device recovery, independent security audit, Sultan phone test,
store approval/payment decisions.
