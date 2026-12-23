# Photo Vault 96 — Independent Audit Preparation Package

INTERNAL ONLY. This document is for an independent reviewer engaged by the
owner. It is not customer documentation and must not be published on the
public website, in app-store listings, or in customer-facing material.
Customers see only the clean final product.

Prepared: 2026-12-23 (Asia/Dubai). Snapshot note: code in this workspace was
still changing on this date (the MSR 4096 approval client landed the same
day). The reviewer must re-confirm file hashes / commit IDs at engagement
start and audit that frozen snapshot, not a moving tree.

Verdict carried into this package, unchanged: **functional prototype, NOT
production-ready.** This package prepares an independent audit; it is not
itself an audit, and no self-audit result in this workspace may be presented
as independent certification.

## 1. What the product is

Photo Vault 96 is an offline-first photo/video vault. The phone/browser is
the primary vault; internet is optional. Cloud backup is OFF by default.
When the user explicitly turns backup on and connects their own Google
Drive, Drive receives only random-name encrypted `.pv96` blobs in the
app-data folder. Encryption happens on the device before upload; filename,
album, dates, favourite state and thumbnail metadata are inside the
encrypted metadata. Delete, share, original download, encrypted export and
recovery creation are sensitive actions that require a fresh approval (see
`MSR96-INTEGRATION.md`).

Three interfaces exist: web (`public/`), Android and iPhone from one Expo /
React Native codebase (`mobile/`). The private core/backend is not in this
package and no core secret, formula detail, credential, token, recovery
phrase, or private key is included anywhere in these documents.

## 2. Audit scope

In scope — please audit all of the following:

1. `.pv96` container format and cryptography (web + mobile implementations,
   and their byte-level compatibility): per-file AES-256-GCM data key,
   AES-KW wrapping by the vault key (KEK), chunked v2 format, v1 read path,
   v3-labelled read path, IV derivation, AAD binding, header parsing bounds.
2. Key management: KEK generation, storage and extractability on web
   (IndexedDB) and mobile (OS secure store, biometric-bound copy,
   PIN-wrapped copy), key rotation / rewrap, legacy-key migration.
3. Unlock: PIN/passphrase policy, KDF choice and parameters (web
   PBKDF2-SHA256; mobile Argon2id with legacy PBKDF2 records), lockout /
   delay behaviour, auto-lock, lock-state data exposure.
4. Sensitive-action approval: web confirm gate, mobile fresh device
   authentication hook, the new MSR 4096 fresh-approval client
   (`public/msr96.js`, `mobile/src/msr96.ts`), action binding, fail-closed
   behaviour, and every code path that deletes, shares, downloads, exports
   or creates recovery material — including bulk paths.
5. Recovery: phrase generation (word-list size, entropy, modulo bias),
   phrase-to-key derivation, wrapped-KEK package, phrase display, restore
   flow, lost-device story end to end.
6. Import / Move engine (mobile): verify-before-commit, transactional
   journal and crash reconciliation, original-deletion permission flow,
   duplicate detection, low-storage and size guards.
7. Optional Google Drive sync (web): OAuth scope, token handling and
   expiry, resumable upload, offline queue contents, list/download/delete
   request shape, random-name allowlist, metadata leakage to Google.
8. Local data exposure: decrypted media in memory, object URLs, decrypted
   cache files (mobile video), thumbnails, audit log integrity, settings
   storage, diagnostics output.
9. Web surface: XSS / metadata escaping, third-party scripts (CDN,
   Google sign-in library), referrer policy, absence/presence of CSP and
   SRI, origin assumptions.
10. Family-role permission model and audit log (currently local-only).
11. The hybrid post-quantum code (`mobile/src/quantum96.ts`, flags OFF):
    correctness of the primitives' composition and honesty of the v3
    header labels. It is not wired into production paths; audit it as
    pre-production code, not as a live control.
12. Test suites: coverage quality, negative tests, and whether passing
    tests actually prove the claims in the readiness documents.

Out of scope:

- The MSR 4096 private core itself (separate system, separate audit). Only
  the client-side integration contract in `MSR96-INTEGRATION.md` is in
  scope here.
- Google Drive / Google OAuth platform security.
- App-store review, legal review of privacy/terms, and business claims.
- Any penetration test against third-party systems. Testing is limited to
  this codebase, the owner's own test accounts/devices, and mock servers.

## 3. Threat model

Assets: original photos/videos, filenames and metadata, the vault KEK,
per-file data keys, PIN/passphrase, recovery phrase, Drive access token,
MSR 4096 session/approval tokens, audit history.

Adversaries and what they must not achieve:

| Adversary | Must not be able to |
|---|---|
| Cloud storage provider / anyone with the Drive blobs | Read media, filenames, albums, thumbnails; only blob count, approximate sizes and timing are visible |
| Network attacker | Read or alter blobs in transit; replay or forge an approval |
| Person holding the locked phone/browser profile | Open the vault, guess the PIN at scale, extract the KEK, or bypass lockout |
| Person holding the *unlocked* session briefly | Delete/share/download/export or create recovery material without a fresh approval; silently disable the approval requirement; change the PIN without proof |
| Malicious or damaged `.pv96` file (import / restore) | Crash the app into an unsafe state, overwrite existing items, execute script via metadata, or exhaust memory/storage |
| Malicious web content / script injection on the vault origin | Exfiltrate decrypted media or keys (origin compromise is catastrophic by design in a browser vault — reviewer to confirm the residual risk is stated honestly) |
| Lost/stolen device with backup OFF | Recover media without PIN/biometric/recovery phrase; equally, the owner must be told recovery may be impossible |
| Insider / future maintainer | Ship a build that quietly weakens approval, KDF, or encryption defaults |

Trust boundaries: device OS keystore/secure enclave (partially used today),
browser origin and IndexedDB, Google Drive (untrusted storage), MSR 4096
approval server (trusted for approval decisions only — it must never
receive media, filenames, KEK, PIN, or recovery material), CDN/third-party
script origins on the web page.

Explicit non-goals today: hiding blob count/size/timing from Google
(no size-bucket padding), guaranteed physical secure erasure on flash
storage, protection against a fully compromised unlocked device/OS,
face/CLIP search privacy (feature not built).

## 4. Files to hand the reviewer

Source (freeze and hash at handover):

- Web: `public/index.html`, `public/styles.css`, `public/app.js`,
  `public/drive96.js`, `public/vault96.js`, `public/drive-sync.js`,
  `public/msr96.js`, `public/config.js` (contains only public identifiers
  and feature flags — no secret), `public/privacy.html`,
  `public/terms.html`.
- Mobile: `mobile/App.tsx`, `mobile/src/pv96.ts`, `mobile/src/security.ts`,
  `mobile/src/msr96.ts`, `mobile/src/quantum96.ts`, `mobile/app.json`,
  `mobile/eas.json`, `mobile/package.json`, `mobile/package-lock.json`.
- Tests: `tests/smoke.test.mjs`, `mobile/test/pv96.test.mjs`.
- CI: `.github/workflows/ci.yml`, `.github/workflows/android-apk.yml`
  (in the public repo snapshot under `repos/public/.github/workflows/`).

Internal documents (reviewer only, not for publication):

- `SECURITY-SELF-AUDIT.md` — fresh self-audit findings, including open gaps.
- `MSR96-INTEGRATION.md` — approval server contract and origin problem.
- `DRIVE-ROUNDTRIP.md` — coder harness for the real Drive round trip.
- `PRODUCTION-READINESS.md`, `GAP-REPORT.md`, `CRITICAL-ROADMAP.md`,
  `SECURITY-ARCHITECTURE.md`, `OFFLINE-FIRST-ARCHITECTURE.md`,
  `DRIVE-96-DESIGN.md`, `NATIVE-SECURITY-RESEARCH.md`,
  `IMPLEMENTATION-SPEC.md`, `COMPLETION-CHECKLIST.md`,
  `QUALITY-CHECKLIST.md`, `REVIEW-1-CODE-AUDIT.md`.

Never hand over: private core repositories, signing keys, OAuth client
secrets (none should exist in this workspace — reviewer to confirm),
recovery phrases, real user photos, production tokens, or owner account
credentials. Use test photos and a test Google account only.

## 5. Test commands (coder environment, no live services)

From the workspace root `photo-vault-96/`:

```bash
node tests/smoke.test.mjs        # web crypto/model suite
cd mobile && npm ci && npm test  # mobile suite (node --test test/*.test.mjs)
```

Last local run recorded while preparing this package (2026-12-23):
web `238/238 PASS` plus `audit recovery tests: 7/7 PASS`; mobile
`10/10 + 16/16 + 13/13` assertions, 1 test file passing. Older documents
cite 236 web / 26 mobile — those counts are stale; the reviewer should
record the counts from the frozen snapshot. Passing tests are evidence of
the tested behaviour only, not a security certification.

The Drive round trip and the MSR 4096 approval flow must first be exercised
against mocks (see `DRIVE-ROUNDTRIP.md`); live checks are one final
confirmation with the owner's test account, never repeated hammering of
production or free-tier quotas.

## 6. Known limits (declared, not hidden)

1. Real MSR 4096 server authorization is not yet proven end to end. The web
   client exists and fails closed when enabled; the mobile approval client
   module exists but is not yet wired into `mobile/App.tsx`, whose fresh
   approval is still device authentication only. Server-side endpoint
   behaviour is specified in `MSR96-INTEGRATION.md` and is unverified from
   this workspace.
2. Web KEK is an extractable IndexedDB key and the web PIN does not wrap
   it — the PIN is a UI gate on web, not cryptographic protection against
   someone with the browser profile. Mobile is stronger (PIN-wrapped KEK,
   biometric-bound copy) but has no custom StrongBox / Secure Enclave
   module yet.
3. Whole files are held in memory in the web prototype and largely in the
   mobile JS layer (100 MB mobile import guard). True streaming
   encrypt/decrypt/playback needs the native module.
4. Real Google Drive round trip with a real account, and Google OAuth
   verification for public users, are not done. Drive code is mock-tested.
5. No independent audit or penetration test has happened yet — this
   package is the preparation for the first one.
6. Owner phone test (including airplane-mode test) is pending; iOS
   distribution is blocked on an Apple Developer account/payment decision.
7. Google sees blob count, approximate sizes and timing. No padding.
8. Family sharing enforcement, face/CLIP search, SQLCipher-grade local
   database encryption, and lost-device recovery end to end on a new phone
   are not built/proven.
9. The v3 `.pv96` header carries hybrid algorithm labels while the actual
   wrap is still AES-KW; writers stay on v2 and hybrid flags are OFF.
   Labels must not be read as implemented post-quantum protection.
10. Free-tier limits apply (CI/EAS builds, Drive API quota, OAuth Testing
    mode). No paid service may be added without the owner's approval.

## 7. Questions we ask the reviewer to answer explicitly

1. Is the `.pv96` v2 construction (per-file DEK, chunk IV derivation, AAD
   binding index/count/length, AES-KW wrap) sound, including nonce-reuse
   analysis across metadata and chunks, and the v1/v3 read paths?
2. Where exactly can a locked-device attacker, an unlocked-session
   attacker, and a browser-profile attacker each get to today — per
   platform (web / Android / iOS)? Which of our stated protections are
   only UI-deep?
3. Is every sensitive action (delete, bulk delete, share, download,
   export, recovery creation, PIN change, disabling approval, cloud
   connect/disconnect) actually behind a fresh, action-bound approval on
   every platform? List any path that is not.
4. Recovery phrase entropy: word-list size, modulo bias, KDF parameters —
   is offline brute force of a stolen recovery package adequately
   expensive? What minimum change makes it so?
5. Does the MSR 4096 approval contract (`MSR96-INTEGRATION.md`) prevent
   replay, cross-action reuse, cross-user reuse, and approval of a
   different target than the user saw? Is fail-closed truly fail-closed
   (offline, server error, malformed response, cancelled biometric)?
6. Origin design: is hosting the web vault under the MSR 4096 domain the
   correct fix for the passkey RP/CORS problem, and what residual risk
   remains on a `github.io` origin?
7. Drive sync: can any code path upload plaintext, a real filename, or a
   key? Can a malicious blob already in Drive harm the client on list /
   download / import?
8. Import/Move crash safety: is there any crash point where the original
   is deleted without a verified vault copy, or where a duplicate or
   partial item becomes visible?
9. Decrypted-data residue: memory, object URLs, cache files, thumbnails,
   status text (including the recovery phrase display), logs, diagnostics.
   What remains after lock, background, and app kill?
10. Web supply chain: CDN script without SRI, Google sign-in script, no
    CSP — what is the minimum acceptable hardening for a vault origin?
11. Audit log: hash chain without external anchoring — what does it
    actually prove, and is it presented honestly?
12. Hybrid post-quantum module: composition correctness, key storage
    story, and whether the v3 labels create a false-claim risk.
13. Which findings are release blockers for (a) owner's own family photos,
    (b) a public free release, (c) a paid release? Give severity and a
    concrete fix for each.
14. What did we not ask that we should have?

## 8. Exact blockers that only Sultan can clear

These cannot be done by the coder, the reviewer, or automation:

1. Engage/pay (or formally decline) an independent reviewer and approve
   what may be shared with them. No audit happens without this decision.
2. Phone test on his own Android device, including airplane-mode unlock /
   import / playback, with test photos only.
3. Google account actions: connect storage with his test account for the
   real Drive round trip; Google OAuth verification / publishing decisions
   for public users.
4. MSR 4096 account/device enrolment for the approval test, and the
   decision on the production approval endpoint and vault domain
   (`github.io` vs a `msr4096.com` subdomain — see `MSR96-INTEGRATION.md`).
5. Apple Developer account/payment decision for iOS distribution; any
   paid build/store decision (free-only rule until he approves otherwise).
6. Final production-ready verdict. Until he gives it, the product is
   reported as a functional prototype, not production-ready.

## 9. Customer / internal separation

- Internal (this package, self-audit, roadmap, gap report): exact gaps,
  blockers, test counts, architecture. Owner + engaged reviewer only.
- Customer-facing (website, app UI, store listing): clean product language
  only, no technical internals, and no claim stronger than the evidence —
  in particular no "independently audited", no post-quantum claim, and no
  production-ready claim until the gates actually pass.
