# Photo Vault 96 — Security Self-Audit

INTERNAL ONLY. Not customer documentation; do not publish on the public
website, in the app, or in store material.

This is a self-audit by the builder. It is **not** an independent audit
(gate 12 remains pending; see `AUDIT-PREP.md`). Verdict unchanged:
functional prototype, **not production-ready**. Do not trust irreplaceable
family photos to it yet.

Fresh pass: 2026-12-23 (Asia/Dubai), read against the code as it stood that
evening. The MSR 4096 approval client (`public/msr96.js`,
`mobile/src/msr96.ts`) and mobile recovery landed the same day, so line
references will drift — re-check before acting on any single reference.
No code was changed for this document; findings below are reported, not
fixed, unless marked fixed.

Tests re-run for this pass: web `node tests/smoke.test.mjs` →
`238/238 PASS` + `audit recovery tests: 7/7 PASS`; mobile `npm test` →
`10/10 + 16/16 + 13/13` assertions passing. Older counts (236 / 26) in
other documents are stale.

## Checked and holding

- `.pv96` v2 chunked AES-256-GCM: fresh per-file DEK, separate metadata
  IV, per-chunk IV derivation, AAD binds version/chunk index/chunk
  count/plain length; tampered, truncated or reordered chunks fail;
  header length capped (1 MB), metadata length and chunk-count vs
  plain-length cross-checked before decrypt; v1 files still readable.
- Drive upload name allowlist: only random-name `.pv96` blobs, including
  resumable sessions; uploads go to `appDataFolder` under the narrow
  `drive.appdata` scope; list is scoped to `appDataFolder`.
- Token expiry: HTTP 401 and known expiry raise `TOKEN_EXPIRED`, the user
  is told to reconnect, encrypted items stay queued; the queue stores
  encrypted blobs + random drive names only, never the token.
- Recovery package stores salt + wrapped actual vault KEK only; the phrase
  itself is never stored; wrong phrase fails unwrap (web PBKDF2-SHA256
  600k; mobile Argon2id). Legacy non-extractable web keys are rotated by
  re-packing every item before a recovery package is made.
- Mobile PIN: Argon2id (t=3, m=64 MiB, p=4, hostile-parameter caps on
  read), PIN-derived key wraps the KEK — no separate PIN hash; persistent
  growing lockout capped at 15 minutes. Web PIN: PBKDF2-SHA256 600k,
  8–12 digit PIN or 12+ character passphrase for new secrets.
- Mobile biometric copy of the KEK is stored with
  `requireAuthentication: true`; where that fails, no plain copy is kept,
  only the PIN-wrapped copy.
- Import/Move (mobile): original is deleted only after verified commit;
  journal reconciliation is idempotent across crash points; unverified
  copies never cause original deletion; 100 MB import guard leaves the
  original untouched.
- Decrypted cache (mobile): photos memory-only, one video cache file while
  playing, cleared on lock/background/startup/viewer close (best effort —
  JS/native image caches cannot be guaranteed wiped).
- Cloud backup OFF by default on both platforms; mobile toggle is disabled
  and labelled "Coming soon" and can never display ON.
- Metadata escaping / `textContent` filename / `no-referrer` retained on
  web. `public/config.js` contains only a public OAuth client ID and
  feature flags — no client secret or private key found in the workspace
  files reviewed.
- Web sensitive actions (delete/download/export/share/recovery creation)
  pass through one `gate()`; with MSR 4096 approval enabled it requires a
  fresh server approval and any error returns false (fail-closed, nothing
  changed). Mobile single-item delete, encrypted export and recovery
  creation call `freshApproval()`.

## Fresh findings — gaps, ordered by severity

### F1. Bulk-delete approval is present but weak, and not action-bound (mobile)

Status at this pass: partially fixed the same day, gap remains.

- Earlier the same day, mobile "Delete selected" deleted every selected
  file with no approval, no confirmation and no audit entry. It now calls
  the generic `freshApproval()` first. That closes the no-approval hole
  but not the binding hole: the approval is not bound to the action, the
  item count, or the selected item set, there is still no confirmation
  showing how many items will be deleted, no audit entry, and a failure
  mid-loop stops silently with some items already deleted, selection not
  cleared and no status shown.
- The action-bound path exists in code (`bulk-delete` is in the protected
  action list in both approval clients, with an action+target digest) but
  mobile `App.tsx` does not import `mobile/src/msr96.ts` at all, so bulk
  delete — and every other mobile sensitive action — never reaches the
  MSR 4096 server today.
- Web has no bulk delete (selection bar only clears selection), so the gap
  is mobile-only. If web bulk delete is added, it must go through
  `gate('bulk-delete', <digest of selected set>)`, not a plain confirm.

Required fix: one fresh approval bound to `bulk-delete` + digest of the
sorted selected item IDs + count, a confirmation that states the count,
per-item result reporting, and an audit entry. Until then, bulk delete is
device-authentication-deep only, and weaker than single delete in
reporting.

### F2. Mobile `freshApproval()` falls back to "already unlocked" (fail-open)

`freshApproval()` in `mobile/App.tsx` returns
`!!bound || !!kekRef.current`, where `bound` is the biometric-bound key
read with errors swallowed to `null`. It therefore cannot distinguish
"this device has no biometric-bound key (PIN-only)" from "the user just
cancelled or failed fingerprint authentication" — both fall back to the
unlocked session and approve. The comment above the function claims
fail-closed; the code is the opposite for the cancel/fail case. Anyone
holding the unlocked phone can tap Delete/Export, cancel the fingerprint
prompt, and the action proceeds.

Required fix: track whether a biometric-bound key exists (a non-secret
flag set at enrolment); if it exists, authentication failure or
cancellation must return false. PIN-only devices should require a fresh
PIN entry for sensitive actions, not session presence.

### F3. Web PIN does not protect the KEK; KEK is extractable in IndexedDB

On web the vault KEK is generated extractable (needed for the recovery
package) and stored in IndexedDB; the PIN record is only a hash checked by
the UI. The PIN does not wrap the KEK (unlike mobile). Anyone with the
browser profile / IndexedDB contents can use the KEK directly and decrypt
every blob without the PIN. Web lockout counters also live in
`localStorage`, so clearing site data resets the delay (the blobs and key
in IndexedDB are the real target anyway). The older self-audit text said
"non-extractable IndexedDB key" — that is no longer true and is corrected
here.

Required fix (production): PIN/passphrase-wrapped KEK on web as on mobile,
non-extractable working key where the platform allows, and honest UI
wording until then. This is the largest web-vs-mobile security difference.

### F4. Approval can be switched off, and the PIN changed, without approval

- Web: turning "Require my 96 approval" off, or changing the 96 username,
  needs no fresh approval and no PIN re-entry — an unlocked-session
  attacker disables the protection, then deletes/shares freely.
- Web: "Change PIN" does not ask for the current PIN or a fresh approval.
- Cloud backup on/off and Drive connect/disconnect likewise need no
  approval (lower severity; disconnect/connect affects where ciphertext
  goes).

Required fix: disabling approval, changing the approval account, and PIN
change are themselves sensitive actions requiring fresh approval (and
current-PIN proof for PIN change). See the sensitive-actions list in
`MSR96-INTEGRATION.md`.

### F5. Recovery phrase entropy is lower than it looks

- Web word list: 119 words; 12 words from 32-bit values modulo 119 →
  at most ~82 bits, with modulo bias.
- Mobile word list: 87 words; 12 words from single bytes modulo 87 →
  at most ~77 bits, with stronger modulo bias (bytes 0–255 do not divide
  evenly by 87).
- The two lists differ, so a phrase created on one platform contains words
  the other platform's list may not include; restore relies on free-text
  entry, which works, but the inconsistency invites user error. The
  packages also use different KDFs (web PBKDF2, mobile Argon2id) and are
  not cross-restorable as packages.
- The phrase is written into the persistent status line on both platforms
  ("shown once" in wording, but it stays in the DOM/status state until the
  next status message, and is screenshot-able). It must be cleared on
  lock/background and after a short display.

Required fix: one shared word list of at least 256 words (or a standard
2048-word list), unbiased selection (rejection sampling), same package
format/KDF across platforms, and a dedicated phrase screen that clears
itself. Reviewer question 4 in `AUDIT-PREP.md` asks for the minimum
acceptable change.

### F6. v3 header labels claim hybrid protection that is not applied

`.pv96` v3 headers (web `drive96.js`, mobile `pv96.ts`) carry
`wrap:'hybrid-x25519-mlkem768'` and `sig:'ed25519+mldsa65'` while the
actual key wrap is plain AES-KW and no signature is produced or checked.
Writers stay on v2 and hybrid flags are OFF, so no live file is
misprotected — but any v3 file that exists is labelled with protection it
does not have, and the reader accepts it on the `alg` label alone.
`mobile/src/quantum96.ts` itself (hybrid sign/wrap composition) is not
wired into any production path.

Required fix: either implement and verify the hybrid wrap/signature
before writing v3, or remove the labels. No customer-facing post-quantum
claim until then.

### F7. Web decrypted-data exposure while unlocked

`load()` decrypts every item fully into memory; `render()` creates an
object URL for every rendered item. Lock revokes URLs and drops item
references, but while unlocked the entire vault plaintext is in page
memory, and any script running on the origin can read it. The page loads
Bootstrap JS/CSS from a CDN without SRI and Google's sign-in script, and
there is no Content-Security-Policy. Origin/script compromise is therefore
total. This is partly inherent to a browser vault, but CSP + SRI (or
self-hosting) and lazy decrypt-on-open are concrete reductions.

Also noted: web "share" shares only title/text via `navigator.share`, not
the photo — gated, but the label overpromises; and the gate dialog's
native Esc close leaves the pending promise unresolved (action hangs
rather than proceeding — fail-closed in effect, poor UX, and a second gate
call can overwrite `pendingGate`).

### F8. Audit log proves less than it appears; mobile has none

Web audit log is hash-chained, so editing one entry breaks verification —
but nothing anchors the chain outside the same IndexedDB, so rewriting the
whole chain from genesis verifies cleanly. It is tamper-evident against
casual edits only. Album delete/rename, favourite/move, PIN change,
approval toggle and cloud connect are not audited. Mobile has no audit log
at all, including for bulk delete (F1). Family roles remain a local model
with no server enforcement.

### F9. Smaller items

- Album delete (both platforms) rewrites every member item with no
  approval and no audit; items are moved, not deleted, so severity is low,
  but it is a bulk rewrite path outside the gate.
- Mobile favourite-selected and album rename/delete: no approval (low).
- Mobile restore-with-recovery-words replaces the in-memory KEK with no
  approval and no lockout on phrase attempts beyond KDF cost; phrase entry
  field is plain text state. Acceptable for a recovery path only if the
  package KDF cost (F5) is adequate.
- Web import of a `.pv96` backup needs no approval (adding items is not
  destructive) but trusts metadata `type`/`album` after a regex check;
  unknown album IDs and duplicate handling should be reviewer-checked.
- Whole file in memory (web; mobile JS layer with 100 MB guard) — known
  limit, streaming needs the native module.
- Google sees blob count, sizes and timing; no size-bucket padding.
- Docs drift: test counts and the "non-extractable key" line were stale;
  readiness/gap documents should be re-synced after the next code freeze.

## Known weaknesses carried forward (not fixed, not hidden)

- Real MSR 4096 server authorization not proven end to end; web client
  fail-closed when enabled, mobile client module not wired into the app;
  server endpoint unverified from this workspace (contract in
  `MSR96-INTEGRATION.md`). The `github.io` origin cannot use an
  `msr4096.com` passkey RP — see the origin section there.
- No custom StrongBox (Android) / Secure Enclave (iOS) module; secure
  store is Keychain/Keystore-backed only.
- Real Drive round trip + Google OAuth verification not done
  (harness in `DRIVE-ROUNDTRIP.md`).
- Lost-device recovery end to end on a new phone not proven.
- No independent audit, no penetration test, no Sultan phone verdict yet.
- iOS distribution blocked on Apple Developer account/payment decision;
  free EAS Android builds exhausted until 1 Jan 2027 per roadmap — do not
  rebuild until reset or Sultan approves paid.

## Exact blockers that only Sultan can clear

1. Phone/airplane-mode test on his device (test photos only).
2. Connect his Google test account for the real Drive round trip; OAuth
   verification/publishing decisions.
3. MSR 4096 enrolment + approval-endpoint/domain decision for the live
   approval test.
4. Independent reviewer engagement decision (see `AUDIT-PREP.md`).
5. Apple Developer / any paid-service decision.
6. Production-ready verdict — until then this stays "not production-ready"
   in every report.

## Customer / internal separation

This file is internal. Customers never see findings, blockers, test counts
or architecture — only the clean final product, with no claim stronger
than the evidence (no "independently audited", no post-quantum claim, no
production-ready claim) until the corresponding gate actually passes.
