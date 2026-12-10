// Agent mandates (ML-DSA-signed, scoped, capped, expiring) and ML-DSA-65-signed webhooks.
import { keccak256, stringToBytes, type Address, type Hex } from "viem";
import { canonicalJson } from "./canonical.ts";
import { mldsaVerify, type PqSigner } from "./crypto.ts";

export const MANDATE_SCOPES = ["request_financing", "prepare_settlement", "relay_authorized_settlement"] as const;
export type MandateScope = (typeof MANDATE_SCOPES)[number];

/** What a principal (exporter/importer) lets an agent do. The agent never holds the principal's keys. */
export interface Mandate {
  v: "once.mandate.v1";
  agent: string;
  principal: Address;
  chainId: number;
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
  if (m?.v !== "once.mandate.v1") throw new MandateError("BadMandate", "Not a ONCE mandate (v1).");
  const pkHash = keccak256(sm.publicKey).toLowerCase();
  const bound = trustedPkHashes[pkHash];
  if (!bound) throw new MandateError("UntrustedKey", "The mandate's ML-DSA key is not registered with this server.");
  if (bound.toLowerCase() !== m.principal.toLowerCase()) throw new MandateError("WrongPrincipal", "The mandate key belongs to a different principal.");
  const h = mandateHash(m);
  if (!mldsaVerify(sm.publicKey, h, sm.signature)) throw new MandateError("BadSignature", "The mandate's ML-DSA-65 signature is invalid.");
  if (m.chainId !== call.chainId) throw new MandateError("WrongChain", "The mandate is for another chain.");
  if (call.now > m.expiry) throw new MandateError("Expired", "The mandate has expired.");
  if (!m.scope.includes(call.scope)) throw new MandateError("OutOfScope", `The mandate does not allow ${call.scope}.`);
  if (call.amount > BigInt(m.maxAmount)) throw new MandateError("OverLimit", `Amount ${call.amount} exceeds the mandate limit ${m.maxAmount}.`);
  if (call.principal && call.principal.toLowerCase() !== m.principal.toLowerCase()) throw new MandateError("NotPrincipal", "This action belongs to a different party than the mandate's principal.");
  return h;
}

// ------------------------------------------------------------------ webhooks
export const WEBHOOK_EVENTS = ["claim.funded", "settlement.confirmed", "settlement.pq_final", "reroute.requested", "reroute.completed", "refund.executed"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/** Signed message = keccak256(utf8(`${timestamp}.${body}`)). Headers carry the ML-DSA-65 signature and the key hash. */
export const webhookDigest = (timestamp: string, body: string): Hex => keccak256(stringToBytes(`${timestamp}.${body}`));

export async function signWebhook(body: string, signer: PqSigner, timestamp = String(Math.floor(Date.now() / 1000))) {
  return {
    "X-Once-Timestamp": timestamp,
    "X-Once-Key-Hash": signer.publicKeyHash,
    "X-Once-Signature": await signer.sign(webhookDigest(timestamp, body)),
  };
}

/** Receiver-side check. `publicKey` is the indexer's ML-DSA-65 key, configured out of band. Header names are case-insensitive. */
export function verifyWebhook(p: { body: string; headers: Record<string, string | undefined> | Headers; publicKey: Hex; maxAgeSec?: number; now?: number }) {
  const get = (k: string) => (p.headers instanceof Headers ? p.headers.get(k) : Object.entries(p.headers).find(([h]) => h.toLowerCase() === k.toLowerCase())?.[1]) ?? undefined;
  const ts = get("X-Once-Timestamp"), sig = get("X-Once-Signature") as Hex | undefined, kh = get("X-Once-Key-Hash");
  if (!ts || !sig || !kh) return { ok: false as const, reason: "missing X-Once-* headers" };
  if (kh.toLowerCase() !== keccak256(p.publicKey).toLowerCase()) return { ok: false as const, reason: "signed by a different key" };
  const age = (p.now ?? Math.floor(Date.now() / 1000)) - Number(ts);
  if (!(age >= -60 && age <= (p.maxAgeSec ?? 600))) return { ok: false as const, reason: "stale or future timestamp (replay protection)" };
  if (!mldsaVerify(p.publicKey, webhookDigest(ts, p.body), sig)) return { ok: false as const, reason: "bad ML-DSA-65 signature" };
  return { ok: true as const };
}
