# Photo Vault 96 security self-audit

Internal audit only. This is not an independent audit (gate 12 remains pending).

## Checked and fixed
- `.pv96` v2 chunked AES-256-GCM: per-chunk IV derivation + AAD binding chunk index/count/length; tampered or truncated chunks fail; v1 files still readable.
- Header bounds: header length capped, metadata length validated, chunk counts cross-checked against plain length.
- Drive upload name allowlist kept: only random-name `.pv96` blobs, including resumable sessions.
- Token expiry: 401 and known expiry raise `TOKEN_EXPIRED`, user told to reconnect, encrypted items stay queued; token never stored by the queue.
- Offline queue stores encrypted blobs + random drive names only.
- Recovery package stores salt + wrapped key only; phrase never stored; wrong phrase fails unwrap.
- Audit log is hash-chained; editing an entry breaks verification.
- Metadata escaping / `textContent` filename / `no-referrer` from Review 1 retained.

## Known weaknesses (not fixed, not hidden)
- 96 gate is still UI-only; real MSR 4096 device/fingerprint verification is not wired.
- Web vault key is a non-extractable IndexedDB key, not Keystore/Secure Enclave; recovery prototype wraps a copy key, production must bind recovery to the real vault KEK under real 96 approval.
- Whole file is still held in memory in the web prototype; chunked format is resume-compatible but true streaming needs the native client.
- Google sees blob count, sizes and timing. Size-bucket padding not implemented.
- No independent audit, no penetration test, no Sultan phone verdict yet.
