# Photo Vault 96 — Public Core/API Package

A private photo vault. Photos stay sealed on your device or in your own Drive.

**Try it:** [TRY-IT.md](TRY-IT.md) · **Licence:** [LICENSE](LICENSE) ·
**Source:** https://github.com/sultanramzanrana/photo-vault-96-website/tree/main/api

This folder is the separate single-person (Personal) public package for
Photo Vault 96: the public client and contract only. The private protection
core, any secret formula, and all customer data are never published here.

## Honest status (registry snapshot 2026-12-24)

| Surface | Status |
|---|---|
| Frontend | [live](https://sultanramzanrana.github.io/photo-vault-96-website/) |
| Backend | `planned` |
| Auth | `one-login` — one 96 login, no per-product signup or password |
| Customer data | `sealed-only` — sealed under the customer's own protection |
| Production ready | **false** — device-bound phone test and independent review still required |

Registry note: Photos never in Neon. Shared github.io origin; token bound to product+action.

Nothing here is production-ready yet, and nothing here should protect
real customer data until a production-ready release is announced.
Health is live at https://msr4096.com/api96/health and is reported
exactly as the server states it.

## Pricing and licence

| Tier | Price | Who |
|---|---|---|
| Personal | **FREE** | 1 person, personal use |
| Company | $499/month | Company or team use |
| Enterprise | from $4,999/month | Enterprise use, agreed in writing |

Payment is **not live** yet. Personal free use needs no payment.
Company and Enterprise use requires a licence (see [LICENSE](LICENSE));
until payment is live, that means prior written permission.

## What is in this package

- `client.mjs` — public contract client: one-login descriptor,
  fresh-approval descriptor, sealed-envelope validator, and health
  self-check. It stores nothing and sends no customer content.
- `example.mjs` — a short runnable example.
- `test_client.mjs` — tests with a mock fetch; no network, no secrets.
- `TRY-IT.md` — live checks and quick start.
- `LICENSE` — Personal free / Company / Enterprise licence terms.

## Rules that never bend

1. One login. No per-product signup, password, or account.
2. Customer data stays with the customer, sealed on their device.
   Only opaque references and digests ever reach an API.
3. Fresh confirmation is bound to the exact product, action, and
   target. One product's approval never opens another.
4. The sealed-envelope validator refuses plaintext and secret fields.
5. Refused, expired, offline, or mismatched means nothing changes.
6. Quantum wording is "quantum-ready, both required" once deployed —
   classical and post-quantum both required; if one fails, signing
   stops. No stronger claim is made.

## Quick start

```sh
node test_client.mjs
node example.mjs
```

```js
import { createClient } from "./client.mjs";

const client = createClient({ username: "your-96-username" });
console.log(client.oneLogin());
console.log(await client.freshApproval({
  action: "delete", target: "item-reference-1" }));
console.log(await client.selfCheck());
```

Customer-facing words stay clean: "One 96 login for every app.",
"Confirm it is you", "That did not confirm. Nothing was changed."
