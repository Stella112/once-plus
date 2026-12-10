// Agent mandates (ML-DSA-signed, scoped, capped, expiring) and ML-DSA-65-signed webhooks.
import { bytesToHex, hexToBytes, keccak256, stringToBytes, type Address, type Hex } from "viem";
import { canonicalJson } from "./canonical.ts";
import { mldsaVerify, type PqSigner } from "./crypto.ts";

export const MANDATE_SCOPES = ["request_financing", "prepare_settlement", "relay_authorized_settlement"] as const;
export type MandateScope = (typeof MANDATE_SCOPES)[number];

/**
 * Agent mandate, schema once.mandate.v1: {agent, scope[], maxAmount, expiry, nonce}, canonical JSON, ML-DSA-65 signed by a
 * principal (exporter/importer). The principal and chain are bound by the server's trusted-key registry (key hash → principal),
 * which is configured per deployment. The agent never holds the principal's keys.
 */
export interface Mandate {
  agent: string;
  scope: MandateScope[];
  /** Max tUSD8 base units per call, decimal string. */
  maxAmount: string;
  /** Unix seconds. */
  expiry: number;
  nonce: Hex;
}
export interface SignedMandate { mandate: Mandate; publicKey: Hex; signature: Hex }

export const mandateHash = (m: Mandate): Hex => keccak256(stringToBytes(canonicalJson(m)));

export async function signMandate(m: Mandate, principalPq: PqSigner): Promise<SignedMandate> {
  return { mandate: m, publicKey: principalPq.publicKey, signature: await principalPq.sign(mandateHash(m)) };
}

export class MandateError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

/**
 * Check a mandate for one call. `trustedPkHashes` binds ML-DSA keys to principals (key hash → principal address).
 * Throws MandateError with a plain-language message; returns the mandate hash to record.
 */
export function checkMandate(sm: SignedMandate, call: { scope: MandateScope; amount: bigint; chainId: number; now: number; principal?: Address },
  trustedPkHashes: Record<string, Address>): Hex {
  const m = sm.mandate;
  if (!m || typeof m.agent !== "string" || !Array.isArray(m.scope) || typeof m.maxAmount !== "string" || typeof m.expiry !== "number" || typeof m.nonce !== "string"
    || Object.keys(m).sort().join(",") !== "agent,expiry,maxAmount,nonce,scope") throw new MandateError("BadMandate", "Not a once.mandate.v1 mandate {agent, scope[], maxAmount, expiry, nonce}.");
  const pkHash = keccak256(sm.publicKey).toLowerCase();
  const bound = trustedPkHashes[pkHash];
  if (!bound) throw new MandateError("UntrustedKey", "The mandate's ML-DSA key is not registered with this server.");
  const h = mandateHash(m);
  if (!mldsaVerify(sm.publicKey, h, sm.signature)) throw new MandateError("BadSignature", "The mandate's ML-DSA-65 signature is invalid.");
  if (call.now > m.expiry) throw new MandateError("Expired", "The mandate has expired.");
  if (!m.scope.includes(call.scope)) throw new MandateError("OutOfScope", `The mandate does not allow ${call.scope}.`);
  if (call.amount > BigInt(m.maxAmount)) throw new MandateError("OverLimit", `Amount ${call.amount} exceeds the mandate limit ${m.maxAmount}.`);
  if (call.principal && call.principal.toLowerCase() !== bound.toLowerCase()) throw new MandateError("NotPrincipal", "This action belongs to a different party than the mandate's principal.");
  return h;
}

// ------------------------------------------------------------------ webhooks
export const WEBHOOK_EVENTS = ["claim.funded", "settlement.confirmed", "settlement.pq_final", "reroute.requested", "reroute.completed", "refund.executed"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

const b64 = (h: Hex) => { const b = hexToBytes(h); let x = ""; for (const c of b) x += String.fromCharCode(c); return btoa(x); };
const unb64 = (s: string): Hex => { const x = atob(s); const b = new Uint8Array(x.length); for (let i = 0; i < x.length; i++) b[i] = x.charCodeAt(i); return bytesToHex(b); };
/** What the indexer signs: keccak256 of the raw JSON body. */
export const webhookDigest = (body: string): Hex => keccak256(stringToBytes(body));

/** Headers for a webhook: X-Once-Signature (ML-DSA-65 over the body, base64) and X-Once-Key-Hash. */
export async function signWebhook(body: string, signer: PqSigner) {
  return { "X-Once-Signature": b64(await signer.sign(webhookDigest(body))), "X-Once-Key-Hash": signer.publicKeyHash };
}

/**
 * Receiver-side check. `publicKey` is the indexer's ML-DSA-65 key, configured out of band. Header names are case-insensitive.
 * Replays: each payload carries a unique `id` (event tx hash + log index); receivers process an id once.
 */
export function verifyWebhook(p: { body: string; headers: Record<string, string | undefined> | Headers; publicKey: Hex }) {
  const get = (k: string) => (p.headers instanceof Headers ? p.headers.get(k) : Object.entries(p.headers).find(([h]) => h.toLowerCase() === k.toLowerCase())?.[1]) ?? undefined;
  const sig = get("X-Once-Signature"), kh = get("X-Once-Key-Hash");
  if (!sig || !kh) return { ok: false as const, reason: "missing X-Once-* headers" };
  if (kh.toLowerCase() !== keccak256(p.publicKey).toLowerCase()) return { ok: false as const, reason: "signed by a different key" };
  let ok = false;
  try { ok = mldsaVerify(p.publicKey, webhookDigest(p.body), unb64(sig)); } catch { ok = false; }
  if (!ok) return { ok: false as const, reason: "bad ML-DSA-65 signature" };
  return { ok: true as const };
}
