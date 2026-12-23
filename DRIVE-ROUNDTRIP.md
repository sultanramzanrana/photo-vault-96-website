# Photo Vault 96 — Google Drive Round-Trip Harness (Coder Instructions)

INTERNAL ONLY. Coder/reviewer instructions for proving the optional Google
Drive backup end to end. Not customer documentation; customers see only
"Backup is on/off" and plain status messages. No token, credential, or
real photo is ever recorded in this file, in test output, or in a report.

Status at 2026-12-23 (Asia/Dubai): Drive sync code exists and is
mock-tested (`public/drive-sync.js`, web only; mobile cloud backup is
disabled/"Coming soon" and must stay that way until its own round trip
passes). The **real** round trip with a real Google account has **not**
been done, and Google OAuth verification for public users is pending.
Until §6 passes, report Drive backup as "mock-tested, real round trip not
proven" — never "live".

## 1. Rules before any test

- Coder environment first: mocks and unit tests in the coder workspace,
  compile/test there, then **one** final live confirmation. Never hammer
  production or free-tier quotas with repeated live checks.
- Free only: no paid Google/Cloudflare/EAS plan, no quota upgrade. Warn
  Sultan before any free limit is close; stop instead of spending.
- Test data only: generated test images/videos with known content hashes.
  Never Sultan's or any customer's real photos. Never a real recovery
  phrase.
- Secrets hygiene: the Drive access token lives in memory only. Do not
  print it, log it, paste it into a report, commit it, or store it in the
  offline queue (the queue stores encrypted blobs + random names only —
  verify this in §3). The public OAuth client ID in `public/config.js` is
  a public identifier, not a secret; there must be no client secret
  anywhere in the workspace.
- Scope is fixed: `https://www.googleapis.com/auth/drive.appdata` only.
  If a test seems to need a broader scope, stop and report — do not widen
  it.
- Cloud backup stays OFF by default. Nothing uploads before the owner
  turns backup on **and** connects storage. Any upload observed while OFF
  is a release-blocking failure.

## 2. Harness setup (mock first)

Code under test: `public/drive-sync.js` (`createDriveSync` accepts an
injected `fetchImpl` — use it), `public/drive96.js` (pack/unpack),
`public/vault96.js` (queue, token state), `public/app.js` (flush/load
wiring). Existing suites must pass before and after:

```bash
node tests/smoke.test.mjs        # web suite
cd mobile && npm test            # mobile suite (must stay green; no mobile Drive yet)
```

Build the mock harness as a throwaway coder script (not shipped, not in
`public/`): an in-memory fake Drive implementing the exact endpoints the
client calls — multipart upload, resumable session create/chunk/offset
query (308 + `Range`), list with `spaces=appDataFolder` + pagination,
download `alt=media`, delete — recording every request's method, path,
headers (token redacted) and body size. Assert on the recording, not on
the client's own claims.

## 3. Mock round trip — required cases, exact assertions

Run all of these against the mock; report pass/fail counts exactly.

1. **Upload shape.** Multipart and resumable uploads send
   `parents:['appDataFolder']`, `mimeType:'application/octet-stream'`,
   and a name matching `/^[0-9a-f-]+\.pv96$/i`. A non-random or plaintext
   filename is rejected client-side before any request.
2. **Ciphertext only.** Uploaded bytes contain none of: the test file's
   plaintext marker, its filename, album name, or thumbnail marker.
   Downloaded blob unpacks with the vault KEK to byte-identical media and
   metadata; unpack with a wrong KEK fails; one flipped byte fails.
3. **Resumable resume.** Interrupt after some chunks (mock returns 308
   with `Range`), query offset, send only the remainder, finish with a
   file id. A session that never completes raises the documented error
   and leaves the item queued, not lost.
4. **List + pagination.** More than one page of blobs (mock `nextPageToken`)
   lists completely, scoped to `appDataFolder`, trashed excluded.
5. **Download + merge.** Blobs already local (same Drive id) are not
   duplicated; a blob only in Drive is downloaded, decrypted and appears;
   a damaged/foreign blob in Drive fails that item without breaking the
   rest of the vault load (if current code aborts the whole load, record
   it as a finding, do not silently fix scope).
6. **Delete.** Deleting an item with a Drive id issues exactly one Drive
   delete for that id; deleting a local-only item issues none. (Approval
   gating itself is covered in `MSR96-INTEGRATION.md` §8.)
7. **Token expiry.** Known-expired token and HTTP 401 (upload, chunk,
   list, download, delete) each raise `TOKEN_EXPIRED`, notify once, keep
   items queued and local copies intact, and never retry with a stale
   token in a loop.
8. **Offline queue.** With backup ON but offline/not connected, saved
   items queue as encrypted blob + random name only; on reconnect the
   queue flushes in order, marks done, and removes queue records. Queue
   records contain no token and no plaintext.
9. **Backup OFF.** With backup OFF: no Drive client is created, no
   request is made on save/load/delete, queue does not grow. Toggling OFF
   drops the Drive client immediately.
10. **Update path.** Editing an item (favourite/move/album delete rewrite)
    uploads the new blob and deletes the superseded Drive blob, leaving
    exactly one Drive blob per item — no orphan growth.
11. **Large item.** An item over the 8 MB multipart threshold uses the
    resumable path; chunk sizes and `Content-Range` headers are exact,
    including the final short chunk and a zero-length/empty-media edge
    case if the format allows it.
12. **Quota/permission errors.** Mock 403/404/5xx surface as plain
    failure, item stays local + queued, no data loss, no infinite retry
    (queue attempt cap respected).

## 4. What the mock cannot prove (say so in the report)

Real Google behaviour: OAuth consent + token lifetime, `appDataFolder`
visibility rules, resumable session expiry, rate limits, eventual
consistency of list-after-upload, and behaviour when the user revokes
access in their Google account. Mock pass = "request shape and client
logic proven", nothing more.

## 5. Live confirmation (one run, Sultan present)

Preconditions — all Sultan-only, do not work around them:

- Sultan connects storage himself with his **test** Google account (the
  OAuth client is in Testing mode; only test users can connect). The coder
  never enters his credentials and never asks for them.
- Test vault, test photos only, backup explicitly turned ON by Sultan.
- Agree the exact checklist below before starting; one run, then report.

Live checklist (record pass/fail per line, with counts):

1. Connect storage → status shows connected; no upload happens until an
   item is saved.
2. Add 3 test photos + 1 test video (>8 MB if a test file is available,
   to force resumable) → each appears in Drive `appDataFolder` as a
   random-name `.pv96` blob; sizes roughly match ciphertext, names reveal
   nothing.
3. Lock, reload the page, unlock offline (airplane mode) → local vault
   opens, items present, no network needed.
4. Fresh browser profile (or cleared site data) + same account: connect,
   restore path downloads blobs and decrypts — **only if** the KEK
   recovery route for that profile is part of the test plan agreed with
   Sultan; otherwise record as not tested, because a new profile has a
   new KEK and Drive blobs alone cannot decrypt (by design).
5. Delete one item (with approval flow as configured) → its Drive blob is
   gone, others untouched.
6. Turn backup OFF → further saves make no Drive requests; local vault
   keeps working.
7. Revoke/expire: if Sultan agrees, revoke app access in the Google
   account → next sync shows the plain "connect storage again" message,
   items stay safe locally. Reconnect only if he asks.
8. Cleanup: delete the test blobs / disconnect, confirm the test account's
   app data is empty, leave backup OFF.

Evidence to report to Sultan: exact counts (uploaded/downloaded/deleted/
failed), blob names are random (yes/no), plaintext markers absent
(yes/no), offline unlock result, and any error message verbatim. Never
report the token, his email beyond what he already uses in the chat, or
file contents.

## 6. Pass criteria and honest status wording

- Mock §3 all pass + live §5 all pass → "Drive round trip proven with a
  test account in Testing mode." Public release still needs Google OAuth
  verification — a separate Sultan decision/process.
- Mock pass, live not run → "mock-tested; real round trip not proven."
- Any §3/§5 failure → report the exact failing case and counts; backup
  stays OFF by default and mobile stays "Coming soon" until fixed and
  re-proven. Partial is reported as partial, never as done.

## 7. Exact blockers that only Sultan can clear

1. Connect his Google test account (login/consent is his click only) and
   approve the one live run.
2. Google OAuth verification/publishing for public users, and any Google
   Cloud project/billing decision (free-only rule).
3. Decision on when mobile cloud backup may be built/enabled (currently
   disabled by design).
4. Production-ready verdict for the backup feature.

## 8. Customer / internal separation

Internal: endpoints, scopes, harness cases, quota and blocker detail —
Sultan/reviewer/coder only. Customer: "Backup is off. Your photos stay on
this device." / "Backup is on · Connected" and plain reconnect wording.
No technical detail, no claim that backup is proven until §6 says so.
