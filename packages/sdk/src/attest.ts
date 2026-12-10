// Post-quantum receipts: an attestor signs the receipt JSON (shipmentId, tx hash, block, amount, distributions,
// BL control) with ML-DSA-65. A receipt is PQ-final only when its signature is valid AND its batch is ZK-verified.
import { keccak256, stringToBytes, type Hex } from "viem";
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
