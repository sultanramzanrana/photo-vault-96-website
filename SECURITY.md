# Photo Vault 96 security architecture

Principle: your data, under your protection. Google Drive is encrypted storage, not a trusted authority.

## Implemented in the current prototype
- Each file gets a fresh random AES-256-GCM data encryption key (DEK).
- The DEK encrypts file bytes and metadata (filename, album, dates, favourite state, and thumbnail data when present) with separate random IVs.
- A vault key-encryption key (KEK) wraps each DEK with AES-KW. Drive receives a random-name `.pv96` ciphertext blob only.
- Drive sync rejects non-random plaintext filenames and uses the narrow `drive.appdata` scope.
- Automated tests cover plaintext absence, correct-key recovery, tamper failure, wrong-KEK failure, per-file key/IV uniqueness, Drive pagination, and upload/list/download/delete request shape.

## Required before production
- Real 96 Security Pass authorization before KEK use; fingerprint/biometric unlocks a device-protected key and is not itself the encryption.
- Android Keystore / iOS Secure Enclave-backed key protection where supported.
- Secure recovery that never exposes plaintext keys or recovery secrets to Google.
- Google OAuth client setup, verification, and a real Drive upload/download/delete round trip.
- Native Android/iPhone clients, encrypted thumbnails, secure albums, backup/restore, and independent security review.
- Metadata-risk controls: Google can still observe blob count, approximate size, and timing. Optional size padding is a later decision because it consumes user quota.

Status: architecture implemented in prototype code and unit-tested; production implementation is not yet verified end to end.

## Critical security test status
| Test | Status |
|---|---|
| Downloaded `.pv96` blob cannot reveal original, filename, album, or thumbnail marker | Pass in automated tests |
| Open without real 96 authorization is denied | Pending: current gate is UI-only |
| Modified encrypted blob fails integrity | Pass in automated tests |
| Blob copied to another account/key cannot decrypt | Pass with wrong-KEK automated test |
| Lost registered device requires secure recovery | Pending: recovery not implemented |
| Disconnect Drive leaves local files accessible | Partial: local encrypted fallback exists; real Drive disconnect test pending |
