// Photo Vault 96 - public client and contract (single-person Personal tier).
//
// Public contract only. The private protection core, any secret
// formula, and all customer data are never included or described here.
// This client stores nothing, sends no customer content, and fails
// closed: refused, expired, offline, or mismatched means nothing changes.
//
// Honest status (registry snapshot 2026-12-24): frontend
// "live", backend "planned".
// productionReady is false. Do not protect real customer data with
// this package yet.

export const PRODUCT = Object.freeze({
  id: "photo-vault-96",
  label: "Photo Vault 96",
  ecosystem: "security",
  frontendStatus: "live",
  frontend: "https://sultanramzanrana.github.io/photo-vault-96-website/",
  backendStatus: "planned",
  auth: "one-login",
  customerData: "sealed-only",
  exampleAction: "delete",
  repository: "https://github.com/sultanramzanrana/photo-vault-96-website",
  productionReady: false,
});

export const PRICING = Object.freeze({
  personal: Object.freeze({ label: "Personal", price: "FREE", people: 1 }),
  company: Object.freeze({ label: "Company", priceUsdPerMonth: 499 }),
  enterprise: Object.freeze({ label: "Enterprise", priceUsdPerMonthFrom: 4999 }),
  paymentLive: false,
});

export const HEALTH_URL = "https://msr4096.com/api96/health";
export const CLIENT_VERSION = "0.1.0";

export class Api96Error extends Error {
  constructor(code) {
    super("That did not confirm. Nothing was changed.");
    this.name = "Api96Error";
    this.code = code;
  }
}

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const REF_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,127}$/;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
export const SIZE_BUCKETS = Object.freeze([1024, 4096, 16384, 65536, 262144]);
export const SUITES = Object.freeze(["96-SYM-1", "96-SIG-H1", "96-KEM-H1", "96-AUTH-H1"]);
// Fields that must never appear in anything sent through this client.
const FORBIDDEN = new Set([
  "plaintext", "content", "photo", "file", "voice", "message",
  "password", "passphrase", "private_key", "privateKey", "share",
  "shares", "key", "secret", "token_value", "filename", "title",
  "email", "phone",
]);

function cleanUsername(value) {
  const u = String(value || "").trim().toLowerCase().replace(/\s+/g, "");
  if (!USERNAME_RE.test(u)) throw new Api96Error("bad_username");
  return u;
}

function refuseForbidden(obj) {
  if (!obj || typeof obj !== "object") return;
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN.has(k)) throw new Api96Error("forbidden_field_" + k);
    if (v && typeof v === "object") refuseForbidden(v);
  }
}

// One-login descriptor: this product never creates its own signup or
// password. One 96 login serves every 96 product.
export function oneLoginDescriptor({ username } = {}) {
  const u = cleanUsername(username);
  return Object.freeze({
    mode: PRODUCT.auth,
    product: PRODUCT.id,
    username: u,
    people: 1,
    tier: "personal",
    price: "FREE",
    perProductPassword: false,
    productionReady: false,
    words: "One 96 login for every app.",
  });
}

// Fresh-approval descriptor for exactly one product + action + target.
// This builds the binding and its digest only; it sends nothing and
// carries no customer content, only an opaque target reference. The
// live approval step still needs the device confirmation flow, and
// the device-bound phone test is pending, so productionReady is false.
export async function freshApprovalDescriptor({ username, action, target } = {}) {
  const u = cleanUsername(username);
  const act = String(action || "");
  if (!ID_RE.test(act)) throw new Api96Error("bad_action");
  const t = String(target || "");
  if (!REF_RE.test(t)) throw new Api96Error("bad_target");
  const buf = await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(`${PRODUCT.id}|${act}|${t}|${u}`));
  const digest = [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  return Object.freeze({
    product: PRODUCT.id,
    username: u,
    action: act,
    target: t,
    digest,
    requiresFreshApproval: true,
    singleUse: true,
    status: "descriptor-only-device-confirmation-required",
    productionReady: false,
    words: "Confirm it is you",
  });
}

// Validate a sealed-record envelope before it is stored or synced.
// The record was sealed on the customer device; servers and databases
// only ever hold ciphertext, a wrapped key, public metadata, and an
// opaque reference. Anything readable or secret is refused.
export function validateSealedEnvelope(env) {
  if (!env || typeof env !== "object" || Array.isArray(env)) {
    throw new Api96Error("bad_envelope");
  }
  refuseForbidden(env);
  if (env.product !== PRODUCT.id) throw new Api96Error("wrong_product");
  if (env.version !== 1) throw new Api96Error("bad_envelope_version");
  if (!REF_RE.test(String(env.ref || ""))) throw new Api96Error("bad_ref");
  if (!SUITES.includes(env.suite_id)) throw new Api96Error("bad_suite");
  for (const f of ["ciphertext", "wrapped_key", "nonce"]) {
    if (typeof env[f] !== "string" || !B64URL_RE.test(env[f]) || env[f].length < 16) {
      throw new Api96Error("bad_" + f);
    }
  }
  if (!SIZE_BUCKETS.includes(env.size_bucket)) throw new Api96Error("bad_size_bucket");
  if (!Number.isInteger(env.epoch) || env.epoch < 1) throw new Api96Error("bad_epoch");
  if (env.digest !== undefined && !HEX64_RE.test(String(env.digest))) {
    throw new Api96Error("bad_digest");
  }
  return Object.freeze({ ok: true, product: env.product, ref: env.ref,
    suite_id: env.suite_id, size_bucket: env.size_bucket, epoch: env.epoch,
    productionReady: false });
}

// Customer self-check: read the live 96 health endpoint and report it
// honestly. This package stays productionReady: false regardless.
export async function selfCheck({ fetchImpl = (...a) => fetch(...a) } = {}) {
  let res;
  try {
    res = await fetchImpl(HEALTH_URL, { method: "GET" });
  } catch {
    throw new Api96Error("unreachable");
  }
  let json = null;
  try { json = await res.json(); } catch { /* malformed = refuse */ }
  if (!res.ok || !json || json.ok !== true) throw new Api96Error("unhealthy");
  return Object.freeze({
    ok: true,
    product: PRODUCT.id,
    tier: "personal",
    healthUrl: HEALTH_URL,
    serverProductionReady: json.productionReady === true,
    productionReady: false,
    words: "Your 96 protection is on. Final checks are still running.",
  });
}

export function createClient({ username, fetchImpl } = {}) {
  const u = cleanUsername(username);
  return Object.freeze({
    version: CLIENT_VERSION,
    product: PRODUCT,
    pricing: PRICING,
    username: u,
    oneLogin: () => oneLoginDescriptor({ username: u }),
    freshApproval: (args = {}) =>
      freshApprovalDescriptor({ ...args, username: u }),
    validateSealedEnvelope,
    selfCheck: () => selfCheck({ fetchImpl }),
  });
}
