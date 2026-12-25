// Photo Vault 96 - public package example. Sends no customer content.
import { createClient } from "./client.mjs";

const client = createClient({ username: "your-96-username" });

console.log(client.product);
console.log(client.oneLogin());
console.log(await client.freshApproval({
  action: "delete", target: "item-reference-1",
}));
console.log(client.validateSealedEnvelope({
  product: "photo-vault-96", version: 1, ref: "item-reference-1",
  suite_id: "96-SYM-1",
  ciphertext: "Y2lwaGVydGV4dC1vbmx5LWV4YW1wbGU",
  wrapped_key: "d3JhcHBlZC1rZXktZXhhbXBsZQ",
  nonce: "bm9uY2UtZXhhbXBsZS0xMjM0",
  size_bucket: 4096, epoch: 1,
}));
try {
  console.log(await client.selfCheck());
} catch {
  console.log("Health check unreachable right now. Nothing was changed.");
}
