# Photo Vault 96 — Mobile (Android + iOS)

One Expo/React Native codebase for Android and iPhone, continuing the existing
Photo Vault 96 build. The phone is the primary vault: media is encrypted on
the device into the same `.pv96` v2 format as the web vault, stored in the
app-private folder, and works offline. Cloud backup is OFF by default and
nothing syncs automatically between phone and browser.

Screens: Welcome, Unlock (PIN + fingerprint/face), Home, Gallery, Albums,
Import, Security, Settings. Gallery has no cards, shows Protected by 96 on
top, and uses a 12-column responsive grid: 2 per row on phones, 3 on
tablets, 4 on desktop-width, 6 on large screens. Videos show play + duration.

Honest limits: the vault key is held in the OS secure store
(Keychain/Keystore-backed via expo-secure-store), not yet a custom native
StrongBox/Secure Enclave module; originals are removed by the user after
verified import until native MediaStore/Photos deletion is wired; real
MSR 4096 authorization is not yet integrated. iOS distribution needs an
Apple Developer account/payment decision by Sultan.

Setup for tests (fresh checkout): `npm ci` then `npm test` and
`npm run typecheck`. Dependencies are pinned in package-lock.json
(includes @noble/ciphers and @noble/hashes); without `npm ci` the mobile
tests cannot run.
