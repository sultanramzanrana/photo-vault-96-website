# Native platform spike decision

Decision: continue with the existing React Native / Expo route, do not start a new app.

Evidence from this workspace: AI Teacher 96 already builds with Expo/React Native
(v1.8, Google/Drive tests passing, APK delivered 2026-12-22) on the free route.
That proves the free Android build path in this setup; it does not prove
iPhone store distribution, which needs Apple developer approval/payment decision.

Native client continuation plan (same `.pv96` v2 format, same Drive contract):
1. Port `drive96.js` chunked encryption and `vault96.js` queue/recovery/audit models.
2. Android Keystore / iOS Secure Enclave hold the vault KEK; biometric unlocks key use.
3. Real MSR 4096 authorization before KEK use and fresh approval for delete/share/download/export/recovery.
4. Background auto-backup, resumable Drive upload, offline queue flush.
5. Face/CLIP search on-device only; embeddings encrypted like metadata, never uploaded in plaintext.

Not claimed: native app built, Keystore/Secure Enclave wired, store listing approved.
Gate 7 stays partial until a native build passes Sultan's phone test.
