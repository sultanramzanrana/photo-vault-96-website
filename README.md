# Photo Vault 96 — working name

Original photo/video vault prototype inspired by the self-hosted photo-backup category. It does not copy Immich code, name, design, or assets.

## Rules
- MSR 4096 (96) device + fingerprint login in production.
- Delete, share, and original download require a fresh 96 approval.
- Core/private backend stays private; public website/frontend only.
- No money: free tiers only, warn before any free limit ends.
- GitHub planning board + Actions automation from the start.

## Prototype now
- Web upload, timeline gallery, albums, move between albums, date/name search, favourites, viewer, lock vault, duplicate detection, encrypted `.pv96` export/import, vault summary and online/offline status.
- Storage is the user's own Google Drive, but only as random-name encrypted `.pv96` ciphertext blobs. Encryption happens on phone/browser before upload; filename, album, dates and thumbnail metadata are encrypted too. See `DRIVE-96-DESIGN.md`.
- Chunked `.pv96` v2 (v1 readable), offline queue, resumable Drive upload, token-expiry handling, wrapped recovery package, family roles and hash-chained audit log are implemented and tested (236/236 web + 26 mobile assertions). Prototype stores the same `.pv96` blobs in IndexedDB until the user turns backup ON and connects storage; per-file AES-256-GCM keys are wrapped by the vault key.
- 96 approval gate UI for delete/share/download (prototype gate; production must call real MSR 4096 auth).

## Production readiness
See `PRODUCTION-READINESS.md` (Review 5): 4 pass, 6 partial, 4 pending gates.
Verdict: functional prototype, **not production-ready**.

## Honest limits
- This is not yet phone auto-backup, face recognition, CLIP search, or multi-user family sharing.
- Storage uses each user's own Google Drive quota. Google can see blob count, approximate sizes and timing, not readable content. Drive API free quotas and Google OAuth verification apply for public users.
- Real 96 login/encryption-key recovery must be wired and independently tested before real family photos are trusted to it.
