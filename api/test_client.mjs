// Photo Vault 96 public client tests. Mock fetch only; no network, no secrets.
import assert from "node:assert/strict";
import {
  PRODUCT, PRICING, HEALTH_URL, createClient, oneLoginDescriptor,
  freshApprovalDescriptor, validateSealedEnvelope, selfCheck, Api96Error,
} from "./client.mjs";

let passed = 0, total = 0;
function check(name, fn) {
  total++;
  try { fn(); passed++; console.log("ok - " + name); }
  catch (e) { console.log("FAIL - " + name + ": " + e.message); }
}
async function checkAsync(name, fn) {
  total++;
  try { await fn(); passed++; console.log("ok - " + name); }
  catch (e) { console.log("FAIL - " + name + ": " + e.message); }
}
const throwsCode = (fn, code) => assert.throws(fn,
  (e) => e instanceof Api96Error && e.code === code);

check("product identity and honest status", () => {
  assert.equal(PRODUCT.id, "photo-vault-96");
  assert.equal(PRODUCT.productionReady, false);
  assert.equal(PRODUCT.frontendStatus, "live");
  assert.equal(PRODUCT.backendStatus, "planned");
});
check("pricing: personal free 1 person, payment not live", () => {
  assert.equal(PRICING.personal.price, "FREE");
  assert.equal(PRICING.personal.people, 1);
  assert.equal(PRICING.company.priceUsdPerMonth, 499);
  assert.equal(PRICING.enterprise.priceUsdPerMonthFrom, 4999);
  assert.equal(PRICING.paymentLive, false);
});
check("one-login descriptor, no per-product password", () => {
  const d = oneLoginDescriptor({ username: "Test.User" });
  assert.equal(d.username, "test.user");
  assert.equal(d.perProductPassword, false);
  assert.equal(d.productionReady, false);
});
check("bad username refused", () =>
  throwsCode(() => oneLoginDescriptor({ username: "x" }), "bad_username"));
await checkAsync("fresh-approval descriptor binds product/action/target", async () => {
  const d = await freshApprovalDescriptor({
    username: "test.user", action: "delete", target: "item-reference-1" });
  assert.equal(d.product, "photo-vault-96");
  assert.match(d.digest, /^[0-9a-f]{64}$/);
  assert.equal(d.requiresFreshApproval, true);
  assert.equal(d.productionReady, false);
  const other = await freshApprovalDescriptor({
    username: "test.user", action: "delete", target: "item-reference-2" });
  assert.notEqual(d.digest, other.digest);
});
await checkAsync("fresh-approval refuses bad action/target", async () => {
  await assert.rejects(
    freshApprovalDescriptor({ username: "test.user", action: "Bad Action", target: "item-1" }),
    (e) => e.code === "bad_action");
  await assert.rejects(
    freshApprovalDescriptor({ username: "test.user", action: "delete", target: "has space" }),
    (e) => e.code === "bad_target");
});
const good = {
  product: "photo-vault-96", version: 1, ref: "item-reference-1",
  suite_id: "96-SYM-1",
  ciphertext: "Y2lwaGVydGV4dC1vbmx5LWV4YW1wbGU",
  wrapped_key: "d3JhcHBlZC1rZXktZXhhbXBsZQ",
  nonce: "bm9uY2UtZXhhbXBsZS0xMjM0",
  size_bucket: 4096, epoch: 1,
};
check("sealed envelope accepted", () => {
  const r = validateSealedEnvelope(good);
  assert.equal(r.ok, true);
  assert.equal(r.productionReady, false);
});
check("plaintext field refused", () =>
  throwsCode(() => validateSealedEnvelope({ ...good, plaintext: "hello" }),
    "forbidden_field_plaintext"));
check("secret field refused, including nested", () => {
  throwsCode(() => validateSealedEnvelope({ ...good, secret: "x" }),
    "forbidden_field_secret");
  throwsCode(() => validateSealedEnvelope({ ...good, meta: { password: "x" } }),
    "forbidden_field_password");
});
check("wrong product and bad suite refused", () => {
  throwsCode(() => validateSealedEnvelope({ ...good, product: "other-96" }),
    "wrong_product");
  throwsCode(() => validateSealedEnvelope({ ...good, suite_id: "nope" }),
    "bad_suite");
});
await checkAsync("selfCheck reads health URL, stays productionReady false", async () => {
  let seen = null;
  const fetchImpl = async (url) => {
    seen = url;
    return { ok: true, json: async () => ({ ok: true, productionReady: false }) };
  };
  const r = await selfCheck({ fetchImpl });
  assert.equal(seen, "https://msr4096.com/api96/health");
  assert.equal(HEALTH_URL, seen);
  assert.equal(r.ok, true);
  assert.equal(r.productionReady, false);
  assert.equal(r.serverProductionReady, false);
});
await checkAsync("selfCheck fails closed offline and unhealthy", async () => {
  await assert.rejects(selfCheck({ fetchImpl: async () => { throw new Error("off"); } }),
    (e) => e.code === "unreachable");
  await assert.rejects(selfCheck({ fetchImpl: async () =>
    ({ ok: false, json: async () => ({ ok: false }) }) }),
    (e) => e.code === "unhealthy");
});
check("createClient bundles the contract", () => {
  const c = createClient({ username: "test.user" });
  assert.equal(c.oneLogin().product, "photo-vault-96");
  assert.equal(c.product.productionReady, false);
});

console.log(`\n${passed}/${total} passed`);
if (passed !== total) process.exit(1);
