// Post-quantum receipts: an attestor signs the receipt JSON (shipmentId, tx hash, block, amount, distributions,
// BL control) with ML-DSA-65. A receipt is PQ-final only when its signature is valid AND its batch is ZK-verified.
import { bytesToHex, hexToBytes, keccak256, stringToBytes, type Hex } from "viem";
import { canonicalJson } from "./canonical.ts";
import { mldsaVerify, type PqSigner } from "./crypto.ts";
import type { Finality } from "./finality.ts";

export interface ReceiptJson {
  shipmentId: Hex; txHash: Hex; blockNumber: string; amountIn: string;
  distributions: { index: string; recipient: string; amount: string; kind: string }[];
  controlTo: string | null;
}
export interface ReceiptAttestation {
  v: "once.receipt-attestation.v1";
  receipt: ReceiptJson;
  digest: Hex;
  attestor: { publicKey: Hex; publicKeyHash: Hex };
  signature: Hex;
  signedAt: string;
}

export const receiptJsonDigest = (r: ReceiptJson): Hex => keccak256(stringToBytes(canonicalJson(r)));

export async function attestReceipt(receipt: ReceiptJson, attestor: PqSigner): Promise<ReceiptAttestation> {
  const digest = receiptJsonDigest(receipt);
  return {
    v: "once.receipt-attestation.v1", receipt, digest,
    attestor: { publicKey: attestor.publicKey, publicKeyHash: attestor.publicKeyHash },
    signature: await attestor.sign(digest), signedAt: new Date().toISOString(),
  };
}

/**
 * Offline check (no network): digest recomputed from the receipt JSON, attestor key pinned by hash, ML-DSA-65 signature.
 * Pass `finality` to also get `pqFinal`.
 */
export function verifyReceiptAttestation(a: ReceiptAttestation, opts: { expectedPkHash?: Hex; finality?: Finality } = {}) {
  const digestOk = receiptJsonDigest(a.receipt) === a.digest;
  const keyOk = keccak256(a.attestor.publicKey) === a.attestor.publicKeyHash && (!opts.expectedPkHash || opts.expectedPkHash.toLowerCase() === a.attestor.publicKeyHash.toLowerCase());
  const signatureOk = digestOk && keyOk && mldsaVerify(a.attestor.publicKey, a.digest, a.signature);
  return { digestOk, keyOk, signatureOk, pqFinal: signatureOk && opts.finality === "ZkVerified" };
}

// ------------------------------------------------------------------ once.receipt.v1 (the described receipt format)
/** Receipt, schema "once.receipt.v1". `signature` = ML-DSA-65 (base64) over keccak256(canonical JSON of the receipt without `signature`). */
export interface ReceiptV1 {
  attestorPkHash: Hex;
  blockNumber: number;
  chainId: number;
  controlTo: string | null;
  distributions: { amount: string; index: number; kind: string; recipient: string }[];
  finality: Finality | "Unknown";
  /** For shared purchasing: each co-buyer's contribution (every funder holds this receipt). */
  funders?: { amount: string; funder: string }[];
  /** Present for metered, shared-purchasing and milestone receipts; absent means trade-finance/refunds. */
  recipe?: string;
  schema: "once.receipt.v1";
  shipmentId: Hex;
  signature?: string;
  txHash: Hex;
}

const toB64 = (h: Hex) => { const b = hexToBytes(h); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
const fromB64 = (s: string): Hex => { const bin = atob(s); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return bytesToHex(b); };

/** Build an unsigned once.receipt.v1 from the chain receipt JSON. */
export function receiptV1(r: ReceiptJson, p: { chainId: number; finality: Finality | "Unknown"; attestorPkHash: Hex }): ReceiptV1 {
  return {
    attestorPkHash: p.attestorPkHash, blockNumber: Number(r.blockNumber), chainId: p.chainId, controlTo: r.controlTo,
    distributions: r.distributions.map((d) => ({ amount: d.amount, index: Number(d.index), kind: d.kind, recipient: d.recipient })),
    finality: p.finality, schema: "once.receipt.v1", shipmentId: r.shipmentId, txHash: r.txHash,
  };
}
/** Digest the attestor signs: keccak256 of the canonical receipt with `signature` removed. */
export const receiptV1Digest = (r: ReceiptV1): Hex => { const { signature: _s, ...rest } = r; return keccak256(stringToBytes(canonicalJson(rest))); };
export async function signReceiptV1(r: ReceiptV1, attestor: PqSigner): Promise<ReceiptV1> {
  if (attestor.publicKeyHash.toLowerCase() !== r.attestorPkHash.toLowerCase()) throw new Error("attestorPkHash does not match the signer");
  const { signature: _s, ...unsigned } = r;
  return { ...unsigned, signature: toB64(await attestor.sign(receiptV1Digest(r))) };
}
/** Offline check: key pinned by attestorPkHash, ML-DSA-65 signature. pqFinal also needs finality ZkVerified (pass the current one to override). */
export function verifyReceiptV1(r: ReceiptV1, attestorPublicKey: Hex, opts: { finality?: Finality } = {}) {
  const keyOk = keccak256(attestorPublicKey).toLowerCase() === r.attestorPkHash.toLowerCase();
  let signatureOk = false;
  try { signatureOk = keyOk && !!r.signature && mldsaVerify(attestorPublicKey, receiptV1Digest(r), fromB64(r.signature)); } catch { signatureOk = false; }
  return { keyOk, signatureOk, pqFinal: signatureOk && (opts.finality ?? r.finality) === "ZkVerified" };
}
