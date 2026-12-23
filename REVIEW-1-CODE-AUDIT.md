# Photo Vault 96 — Review 1 technical code audit

Scope checked: `public/index.html`, `public/styles.css`, `public/config.js`, `public/drive96.js`, `public/drive-sync.js`, `public/app.js`, and `tests/smoke.test.mjs`. Private core material is not included.

## Verified in code and tests
- Mobile viewport, photo/video input, albums, favourites, search, Drive button, device sign-in button, and 96 approval dialog are present.
- Encryption is implemented, not only claimed: per-file AES-256-GCM DEK, separate metadata/file IVs, AES-KW KEK wrapping, encrypted filename/album/metadata, random `.pv96` Drive names.
- Tampered blobs and wrong-KEK opening fail in automated tests; plaintext filename, album, thumbnail marker, and file marker do not appear in test blobs.
- Drive code uses the narrow `drive.appdata` scope, rejects plaintext filenames, paginates listing, and has mocked upload/list/download/delete tests.
- Search runs locally after authorized decryption; search terms are not sent to Google.
- Upload validation now rejects empty/non-photo/non-video files and files over the stated 100 MB prototype limit.
- Metadata inserted into cards is escaped; filename uses `textContent`; referrer policy and control labels are present.
- Tests: 32/32 passing locally at this audit.

## Not proven / not production-ready
- Fingerprint/device authentication is a UI gate only; real MSR 4096 verification is not wired.
- The prototype KEK is a non-extractable IndexedDB key, not Android Keystore/iOS Secure Enclave protection. Same-origin script compromise remains a web-prototype risk.
- Public OAuth client ID is configured (Testing mode) and no real Drive round trip has been verified.
- Whole files are loaded into memory; large-video streaming/chunked encryption and resumable upload are not implemented.
- Recovery, lost-device handling, family access, audit log, native Android/iPhone clients, and independent security review remain pending.
- Google can observe encrypted blob count, approximate sizes, and timing.

Verdict: prototype only. The code proves the encryption format and Drive request shape in tests, not a production-ready secure vault.
