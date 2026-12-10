import { bytesToHex, hexToBytes, keccak256, type Hex } from "viem";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

/**
 * A post-quantum signer (ML-DSA-65, FIPS 204 pure mode, empty context) — the PQ analogue of a viem Account.
 * SDK write methods take a PqSigner, never a raw key.
 */
export interface PqSigner {
  readonly publicKey: Hex;
  readonly publicKeyHash: Hex;
  /** Sign a 32-byte digest (ONCE always signs the EIP-712 digest). */
  sign(digest: Hex): Promise<Hex>;
}

/** Build a PqSigner from a 32-byte seed (keys derived with `ml_dsa65.keygen(seed)`). Keep seeds server-side or in secure storage. */
export function pqSignerFromSeed(seed: Hex, opts: { deterministic?: boolean } = {}): PqSigner {
  const s = hexToBytes(seed);
  if (s.length !== 32) throw new RangeError("ML-DSA seed must be 32 bytes");
  const { publicKey, secretKey } = ml_dsa65.keygen(s);
  const pk = bytesToHex(publicKey);
  return {
    publicKey: pk,
    publicKeyHash: keccak256(publicKey),
    async sign(digest: Hex) {
      const m = hexToBytes(digest);
      if (m.length !== 32) throw new RangeError("ONCE ML-DSA messages are 32-byte digests");
      return bytesToHex(ml_dsa65.sign(m, secretKey, opts.deterministic ? { extraEntropy: false } : {}));
    },
  };
}

/** Verify an ML-DSA-65 signature off-chain (same semantics as the on-chain verifier). */
export function mldsaVerify(publicKey: Hex, message: Hex, signature: Hex): boolean {
  try {
    return ml_dsa65.verify(hexToBytes(signature), hexToBytes(message), hexToBytes(publicKey));
  } catch {
    return false;
  }
}

export const MLDSA65 = { publicKeyBytes: 1952, signatureBytes: 3309 } as const;
export const mldsaPublicKeyHash = (publicKey: Hex): Hex => keccak256(publicKey);
