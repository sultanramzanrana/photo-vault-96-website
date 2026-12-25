# Try Photo Vault 96 — Personal Package

One person, one 96 login. The Personal tier is **FREE** for 1 person.
Company use is $499/month and Enterprise is from $4,999/month under
[LICENSE](LICENSE); payment is not live yet.

**Please try it and tell us what breaks.** Honest limit first:
`productionReady: false`. Frontend status is
`live` and backend status is
`planned` (registry snapshot 2026-12-24). Do not
protect real customer data with this package yet.

## 1. Live health check (no account, no key)

```sh
curl -s https://msr4096.com/api96/health
```

Expected today: `ok:true` with `productionReady:false` reported
honestly by the server.

## 2. Run the client (Node 18+)

```sh
git clone https://github.com/sultanramzanrana/photo-vault-96-website.git
cd photo-vault-96-website/api
node test_client.mjs
node example.mjs
```

```js
import { createClient } from "./client.mjs";

const client = createClient({ username: "your-96-username" });
console.log(client.oneLogin());        // one login, no product password
console.log(await client.freshApproval({
  action: "delete", target: "item-reference-1" }));
console.log(await client.selfCheck()); // live health, honestly read
```

The fresh-approval call above builds the binding descriptor and digest
only. It sends nothing and carries no customer content; the live step
still needs the device confirmation flow.

## 3. Sealed records

`validateSealedEnvelope()` checks the ciphertext-only envelope a
device-sealed record syncs as. Plaintext, filenames, passphrases,
shares, private keys, and other secret fields are refused, including
nested ones. See `example.mjs` for a valid envelope shape.

## 4. Report what you find

Open an issue on https://github.com/sultanramzanrana/photo-vault-96-website. Include the exact
URL or file, what you expected, and what happened. Never send
passwords, passphrases, recovery phrases, private keys, or customer
data.
