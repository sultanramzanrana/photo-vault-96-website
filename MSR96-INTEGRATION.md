# Photo Vault 96 — MSR 4096 Integration Contract

INTERNAL ONLY. Server-contract and integration detail for the coder and the
independent reviewer. Not customer documentation; customers see only a
plain "confirm it is you" prompt and a clean result. No core secret, formula
detail, credential or token appears in this document.

Status at 2026-12-23 (Asia/Dubai): the client side exists
(`public/msr96.js` wired into the web `gate()`; `mobile/src/msr96.ts`
written but **not yet imported by `mobile/App.tsx`**). The server side of
this contract is **specified here and unverified from this workspace** —
nothing in this document may be reported as "live" until the end-to-end
test in §8 passes with Sultan's enrolled device. 96 works as background
security, never as a gate that makes the customer's job harder: one
connect, then each sensitive action asks for one fresh confirmation.

## 1. Principle: offline unlock preserved, approval only for sensitive actions

- Opening the local vault never needs the network or the MSR 4096 server.
  Offline PIN/passphrase unlock (and on-device fingerprint unlock on
  mobile) works in airplane mode, exactly as today. First enrolment of a
  96 account/device may be online; daily unlock may not depend on it.
- Fresh MSR 4096 approval is required only for the sensitive actions in
  §5, and only when the owner has turned "Require my 96 approval" on for
  that vault. Default for a new vault: off until the owner connects their
  96 account, then on — the toggle state must be visible in Security.
- The MSR 4096 server is trusted for approval decisions only. It must
  never receive media, filenames, album names, thumbnails, the vault KEK,
  any per-file key, the PIN/passphrase, or recovery material. It receives
  an action name, an opaque target identifier, and a digest (§3).

## 2. Fail-closed rule (non-negotiable)

When approval is enabled for a vault, a sensitive action proceeds **only**
on an explicit, fresh, action-bound server approval. Every other outcome
blocks the action and changes nothing:

| Situation | Required behaviour |
|---|---|
| Offline / DNS / timeout / server 5xx | Block; plain message; local vault stays usable for viewing/import |
| Approval refused, expired, or for a different digest/action/user | Block |
| Malformed or missing fields in the server response | Block (never treat as approval) |
| Fingerprint prompt cancelled or failed | Block (see self-audit F2 — current mobile fallback must be fixed) |
| No 96 username connected but approval enabled | Block; tell the owner to connect or turn approval off with a fresh approval (§5) |
| Approval token replayed or reused for a second action | Server must reject; client must request a fresh approval per action |

There is no "approve anyway" path, no cached approval, and no silent
downgrade to the plain confirm dialog while approval is enabled. The plain
confirm dialog is only for vaults where the owner has not enabled 96
approval.

## 3. Approval endpoint contract (action-bound)

Base URL is configuration, currently `https://msr4096.com`
(`public/config.js` `msr96ApiBase`; `mobile/src/msr96.ts`
`MSR96_API_BASE`). All calls are HTTPS POST with JSON bodies. No secret is
stored in the client; session/approval tokens live in memory only and are
never persisted to disk, IndexedDB, secure store, logs, or the audit log.

### 3.1 Fresh proof of the registered device + live fingerprint

Web client flow already implemented in `public/msr96.js`:

1. `POST /auth/login/options` with `{username, method:'fingerprint',
   action:'photo-vault-96:<action>'}` → server returns WebAuthn
   public-key options (challenge, allowCredentials, challenge/pending IDs).
   The server must bind the challenge to the username, the action string,
   a short expiry (≤ 2 minutes recommended), and single use.
2. Browser runs `navigator.credentials.get()` with
   `userVerification:'required'` — registered device + live fingerprint.
3. `POST /auth/login/verify` with the challenge/pending IDs, username and
   the credential assertion → server verifies signature, challenge,
   origin, RP ID, user verification flag and counter, then returns a
   short-lived session token. The token must be scoped so it can approve
   only the action named in step 1 (or the approval call in §3.2 must
   re-check the action against the proof — one of the two, explicitly).

Mobile cannot run WebAuthn against the website RP from inside the app in
the same way; its proof is the platform authenticator / device key. The
mobile contract still requires the same server decision (§3.2) with a
session obtained through the MSR 4096 mobile enrolment route. Until that
route exists and is tested, mobile sensitive actions are device-
authentication only and must be reported as such — not as 96-approved.

### 3.2 Action approval

`POST /api/approval/approve`
Header: `Authorization: Bearer <short-lived session token from §3.1>`
Body:

```json
{
  "username": "<96 username>",
  "action": "photo-vault-96:<action>",
  "target": "<opaque target id, e.g. random .pv96 drive name, or 'vault'>",
  "digest": "<hex sha256, see below>",
  "app": "photo-vault-96"
}
```

Digest (both clients implement identically):
`sha256("photo-vault-96|<action>|<target>|<username>")` as lowercase hex.
For bulk actions the target must be a digest of the exact item set (sorted
item IDs) plus count, so an approval for 3 items can never delete 30 —
the current mobile bulk path does not do this yet (self-audit F1).

Server must verify, before approving: token valid, unexpired, issued for
this username and this action; digest recomputes from the submitted
action/target/username; challenge/proof was fresh and single-use; account
and device not revoked; rate limits respected. Response on success:
`{"approved": true, "digest": "<same digest>"}`. The client additionally
checks `approved === true` and, when a digest is returned, exact digest
equality; anything else blocks (§2). A server that omits the digest is
tolerated by the current client — the production server should always
return it, and the client should then require it.

Server must log approvals (username, action, target digest, time, result)
without logging media metadata, and must support device revocation taking
effect on the next approval attempt. Approval validity is one action,
immediately consumed; there is no standing "approved for 15 minutes" mode
for delete/share/download/export/recovery.

### 3.3 What the client must never send

Media bytes, filenames, album names, thumbnails, content hashes of media,
KEK/DEK material, PIN/passphrase, recovery phrase/package, Drive tokens.
Target IDs are the random `.pv96` names or opaque IDs only. If a future
feature seems to need more, it needs a new contract revision and owner
approval first.

## 4. Origin problem: `github.io` vs `msr4096.com` (CORS + passkey RP)

The web vault is currently served from a `github.io` origin while the
approval API and passkey RP live on `msr4096.com`. Two separate walls:

1. **Passkey RP ID.** A WebAuthn credential is scoped to a Relying Party
   ID, which must be a registrable-domain suffix of the page origin.
   `github.io` is a public suffix, so a page on `*.github.io` cannot use
   RP ID `msr4096.com`, and credentials enrolled on `msr4096.com` cannot
   be asserted from the `github.io` page. No CORS setting fixes this; the
   browser enforces it. (WebAuthn "related origin requests" let an RP
   authorise additional origins via a well-known file on the RP domain,
   but browser support is limited and it still needs server-side
   configuration and testing — evaluate, do not assume.)
2. **CORS.** Cross-origin `fetch` from the vault origin to
   `https://msr4096.com` needs the API to return
   `Access-Control-Allow-Origin` for that exact origin (never `*` on an
   authenticated approval endpoint), allow the `Authorization` and
   `Content-Type` headers, and answer preflight. Cookies, if ever used,
   would additionally need `SameSite=None; Secure` — the current design
   uses a bearer token in memory instead, which avoids cookie issues and
   must stay that way.

Options, in order of preference:

- **A. Serve the web vault from a `msr4096.com` subdomain** (for example a
  vault subdomain of the owner's domain). RP ID `msr4096.com` then covers
  the vault origin, CORS becomes same-site, and the approval flow in §3
  works as written. This is the production route; it needs Sultan's
  domain/DNS decision and a live check of every page/button on the new
  origin before it is reported ready.
- **B. Approval popup/redirect on `msr4096.com`.** Vault stays where it
  is; sensitive actions open the MSR 4096 origin to collect the fingerprint
  proof and return a one-time, action-bound approval. More moving parts
  (popup blockers, return-channel binding, phishing look-alike risk) —
  only if A is impossible.
- **C. Related origin requests.** Keep both origins, publish the RP's
  authorised-origins file, test per browser. Fragile today; not the
  launch plan.

Until one option is live and tested, enabling approval on the `github.io`
build will fail closed on every sensitive action (§2). That is the safe
failure, but it must be explained to Sultan plainly before he enables it —
never discovered by him as a broken delete button.

## 5. Sensitive actions list (complete)

One fresh approval each, bound to action + target, when approval is
enabled. Action names are the wire names used by both clients.

| Action | Covers | Target |
|---|---|---|
| `delete` | Delete one item (local + Drive blob) | Item's random `.pv96` name |
| `bulk-delete` | Delete selected items | Digest of sorted item IDs + count |
| `download` | Download original (plaintext) | Item's random `.pv96` name |
| `export` | Export encrypted `.pv96` backup | Item's random `.pv96` name |
| `share` | Share item outside the vault (plaintext or backup) | Item's random `.pv96` name |
| `recovery` | Create/regenerate recovery phrase/package | `vault` |

Also sensitive, to be added to the wire list before production (currently
unprotected — self-audit F4): disabling 96 approval, changing the
connected 96 username, changing the PIN/passphrase (plus current-PIN
proof), connecting/disconnecting cloud storage, and restoring with
recovery words on a new device (plus old-device revocation). Album
delete/rename and favourite/move are non-destructive and stay
approval-free, but must be audited.

Not sensitive (no approval, must keep working offline): unlock with
PIN/fingerprint, browse/search/view, import/Move, create album,
favourite, move between albums, lock.

## 6. Client integration points (current state, honest)

- Web: `gate(name, target)` in `public/app.js` is the single choke point.
  Approval enabled → `PV96MSR96.createClient(...).freshApproval(action,
  target)`; any throw → blocked, nothing changed. Approval disabled →
  plain confirm dialog. Recovery creation maps to action `recovery`.
  Known gaps: no bulk-delete UI yet; toggle-off/PIN-change unprotected
  (F4); origin problem (§4) makes live approval fail closed on
  `github.io`.
- Mobile: `freshApproval()` in `mobile/App.tsx` is device authentication
  only, with the fail-open fallback in self-audit F2, and is not
  action-bound. `mobile/src/msr96.ts` implements §3.2 but is not imported.
  Wiring it in (with a real mobile session route, §3.1) is required
  before any mobile action may be called 96-approved.
- Both clients: tokens in memory only, single-action, never logged;
  username stored as a plain setting (not a secret); approval setting
  defaults off until the owner connects an account.

## 7. Error and message rules

Customer sees plain language only: "Confirm it is you to delete this
photo", "96 approval did not complete. Nothing was changed." No endpoint
names, status codes, digests, RP/CORS detail, or other technical wording
in the app or on the website. Technical detail goes to Sultan/internal
reports only, with exact counts of what was tested.

## 8. Acceptance test before anyone says "96 approval works"

Coder environment first (mock server), then one live confirmation —
never repeated live hammering of production/free quotas.

1. Mock: approve, refuse, wrong-digest, expired, malformed, offline and
   5xx responses each produce proceed/block exactly per §2, for every
   action in §5 including bulk-delete set binding.
2. Replay: the same approval/token used twice, or for a different action
   or target, is rejected.
3. Offline: airplane-mode unlock/browse/import still work; sensitive
   action with approval enabled blocks with the plain message.
4. Live (Sultan's enrolled device, test vault, test photos only, on the
   production origin from §4): one delete, one download, one recovery
   creation each require the fingerprint and succeed; cancelling the
   fingerprint blocks and changes nothing; disabling approval itself
   requires approval.
5. Report exact pass/fail counts to Sultan. Until 1–4 pass, status is
   "client built, server approval not proven" — never "live".

## 9. Exact blockers that only Sultan can clear

1. Domain decision: vault subdomain under `msr4096.com` (option A) or an
   explicit choice of B/C, plus DNS/Cloudflare steps only he can approve.
2. MSR 4096 production approval endpoint decision and his device
   enrolment for the live test.
3. Mobile session route decision (how the app obtains its approval
   session) — product/security decision, not a coder guess.
4. Any paid service that a chosen route would require (free-only rule).

## 10. Customer / internal separation

This contract is internal. The customer experience is: connect once,
confirm with fingerprint for sensitive actions, vault opens offline as
always. Endpoint names, digests, origin mechanics and blockers stay
internal with Sultan and the reviewer.
