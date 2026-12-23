# Photo Vault 96 — Offline-First Secure Vault Architecture

Status: architecture baseline. The web build implements the web-feasible parts;
native Android/iPhone components are specified, not yet built. Existing tests are
not a production security certification. Real 96 Security Pass authorization and
lost-device recovery remain pending capabilities.

## Core principle
The user's phone is the primary vault. Internet is never required to access
locally stored photos and videos. Cloud backup is OFF by default.

| Decision | Final setting |
|---|---|
| Media import | Move |
| Original gallery | Remove original after verified transfer, where the OS permits |
| Primary storage | Phone's private storage |
| Encryption | Before saving media |
| Cloud backup | OFF by default, explicit opt-in only |
| Internet | Optional |
| Unlock | Authentication required (biometrics, PIN fallback, 96 Security Pass) |
| Media access | Only after successful unlock |
| Platform | Android + iPhone |

Preserved from the existing prototype: per-file DEK, vault KEK wrapping,
AES-256-GCM media + authenticated encrypted metadata, `.pv96` format.

## Components
1. Secure authentication gateway — unlock engine (biometrics / PIN / 96 pass).
2. Key manager — DEK/KEK/device keys; KEK protected by Android Keystore or
   Apple Keychain/Secure Enclave-supported mechanisms; offline unlock uses a
   previously provisioned device-bound capability (first enrollment may be online).
3. Encrypted local vault — media, thumbnails, metadata encrypted at rest.
4. Media Move Engine — select, read, encrypt (unique DEK), save locally,
   verify integrity tag + size + successful decryption, only then delete the
   original with OS permission, then activate the vault record. Verification
   failure means the original is never deleted. If deletion permission is
   denied, the item stays safely in the vault and the user is told the original
   is still in the phone gallery.
5. Optional cloud module — disabled by default; no automatic upload, sync or
   cloud dependency. No key or recovery secret is ever sent to cloud storage.

## Lock conditions
Manual lock; app background past the configured timeout; device restart;
authentication-failure rules (PIN brute-force delay).

## Online / offline behaviour
Offline: unlock, browse, search, import, move, play, manage — fully local.
Online: same local behaviour; security services may connect when needed;
internet alone never triggers a media upload.

## Security protections (production mandatory)
No readable media while locked; screenshot protection where supported; hide
recent-apps previews; temporary files encrypted or securely cleaned; no
automatic sensitive clipboard copying; explicit decrypt-and-share; rooted/
jailbroken risk detection and policy; crash-safe import recovery; encrypted
database with integrity checks; authentication-gated key access; notifications
without private names/previews. Flash storage deletion cannot guarantee
physical overwrite — no false secure-erasure guarantee.

## Lost phone / no-backup policy
With backup OFF, a lost/damaged phone or deleted app data can make recovery
impossible. Setup must state this clearly. Recovery capability follows the
user's explicit policy; recovery secrets are never stored in plaintext.

## Local database (logical schema)
`vault_config(id, vault_id, encrypted_master_key, key_version, created_at)`;
`media_items(id, encrypted_filename, encrypted_path, media_type,
encrypted_metadata, wrapped_dek, nonce, auth_tag, file_size, integrity_status,
created_at)`; `albums(id, encrypted_name, created_at)`;
`album_media(album_id, media_id)`;
`import_jobs(id, source_uri, destination_id, status, verification_status,
original_deleted, created_at)`. Production adds database-level encryption
(SQLCipher or equivalent), encrypted search indexes, key versioning,
transactional imports, crash recovery. Source URIs are sensitive data.

## Development order
1 Local encrypted storage · 2 Key management and unlock · 3 Safe Move Import
Engine · 4 Gallery and video playback · 5 Offline functionality · 6 Crash
recovery and integrity · 7 Android/iOS integration · 8 96 Security Pass ·
9 Optional cloud module (disabled).

**Local First. Secure Always.**
