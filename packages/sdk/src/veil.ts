// Veil: hybrid document encryption. X25519 + ML-KEM-768 shared secrets → HKDF-SHA-256 → per-party key-encryption key
// that wraps one random AES-256-GCM content key (WebCrypto). Only keccak256(canonical envelope) goes on-chain.
// Veil hides document CONTENTS. On-chain amounts and addresses stay public.
import { x25519 } from "@noble/curves/ed25519.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, keccak256, stringToBytes, type Hex } from "viem";
import { concatBytes } from "@noble/hashes/utils.js"; // variadic (viem's takes an array)
import { canonicalJson } from "./canonical.ts";

export const VEIL_VERSION = "once.veil.v1" as const;
export const VEIL_ALG = "X25519+ML-KEM-768/HKDF-SHA-256/AES-256-GCM" as const;
export const VEIL_NOTICE = "Veil hides document contents; on-chain amounts and addresses stay public.";

export interface VeilPublicKey { party: string; x25519: Hex; mlkem: Hex }
export interface VeilKeypair { party: string; publicKey: VeilPublicKey; x25519Secret: Uint8Array; mlkemSecret: Uint8Array }
export interface VeilRecipient { party: string; x25519: Hex; ephemeral: Hex; kemCiphertext: Hex; wrapIv: Hex; wrappedKey: Hex }
export interface VeilEnvelope { v: typeof VEIL_VERSION; alg: typeof VEIL_ALG; iv: Hex; ciphertext: Hex; recipients: VeilRecipient[] }

export class VeilAccessDenied extends Error {
  constructor(msg = "This key is not a party to this Veil document.") { super(msg); }
}

const enc = new TextEncoder();
const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error("WebCrypto (crypto.subtle) is required for Veil");
  return s;
};
const rnd = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const buf = (u: Uint8Array) => u as Uint8Array<ArrayBuffer>;
const aesKey = (raw: Uint8Array, use: KeyUsage[]) => subtle().importKey("raw", buf(raw), "AES-GCM", false, use);

/** Derive a Veil keypair from a 32-byte secret seed (HKDF-separated X25519 and ML-KEM-768 seeds). */
export function veilKeypairFromSeed(seed: Hex, party: string): VeilKeypair {
  const s = hexToBytes(seed);
  if (s.length !== 32) throw new RangeError("Veil seed must be 32 bytes");
  const xs = hkdf(sha256, s, undefined, enc.encode("ONCE-VEIL-v1/x25519"), 32);
  const ks = hkdf(sha256, s, undefined, enc.encode("ONCE-VEIL-v1/ml-kem-768"), 64);
  const kem = ml_kem768.keygen(ks);
  return {
    party,
    publicKey: { party, x25519: bytesToHex(x25519.getPublicKey(xs)), mlkem: bytesToHex(kem.publicKey) },
    x25519Secret: xs,
    mlkemSecret: kem.secretKey,
  };
}

function kek(ssX: Uint8Array, ssK: Uint8Array, eph: Uint8Array, kemCt: Uint8Array, rx: Uint8Array, party: string) {
  const salt = sha256(concatBytes(eph, kemCt, rx));
  return hkdf(sha256, concatBytes(ssX, ssK), salt, enc.encode(`ONCE-VEIL-v1/kek/${party}`), 32);
}

/** Encrypt bytes or a JSON value to every listed party. */
export async function veilEncrypt(content: Uint8Array | unknown, recipients: VeilPublicKey[]): Promise<{ envelope: VeilEnvelope; ciphertextHash: Hex }> {
  if (recipients.length === 0) throw new Error("Veil needs at least one recipient");
  const plain = content instanceof Uint8Array ? content : enc.encode(canonicalJson(content));
  const cek = rnd(32);
  const iv = rnd(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: buf(enc.encode(VEIL_VERSION)) }, await aesKey(cek, ["encrypt"]), buf(plain)));
  const out: VeilRecipient[] = [];
  for (const r of recipients) {
    const rx = hexToBytes(r.x25519);
    const eph = x25519.keygen();
    const ssX = x25519.getSharedSecret(eph.secretKey, rx);
    const { cipherText, sharedSecret } = ml_kem768.encapsulate(hexToBytes(r.mlkem));
    const k = kek(ssX, sharedSecret, eph.publicKey, cipherText, rx, r.party);
    const wrapIv = rnd(12);
    const wrapped = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv: buf(wrapIv), additionalData: buf(enc.encode(r.party)) }, await aesKey(k, ["encrypt"]), buf(cek)));
    out.push({ party: r.party, x25519: r.x25519, ephemeral: bytesToHex(eph.publicKey), kemCiphertext: bytesToHex(cipherText), wrapIv: bytesToHex(wrapIv), wrappedKey: bytesToHex(wrapped) });
  }
  const envelope: VeilEnvelope = { v: VEIL_VERSION, alg: VEIL_ALG, iv: bytesToHex(iv), ciphertext: bytesToHex(ct), recipients: out };
  return { envelope, ciphertextHash: veilHash(envelope) };
}

/** keccak256 of the canonical JSON of the envelope — the value registered on-chain as `ciphertextHash`. */
export const veilHash = (e: VeilEnvelope): Hex => keccak256(stringToBytes(canonicalJson(e)));

/** Decrypt with a party's keypair. Throws VeilAccessDenied for a non-party or any tampering. */
export async function veilDecrypt(envelope: VeilEnvelope, kp: VeilKeypair): Promise<Uint8Array> {
  if (envelope.v !== VEIL_VERSION) throw new Error(`unsupported Veil version ${envelope.v}`);
  const mine = envelope.recipients.filter((r) => r.x25519.toLowerCase() === kp.publicKey.x25519.toLowerCase());
  if (mine.length === 0) throw new VeilAccessDenied();
  for (const r of mine) {
    try {
      const rx = hexToBytes(r.x25519);
      const eph = hexToBytes(r.ephemeral);
      const kemCt = hexToBytes(r.kemCiphertext);
      const ssX = x25519.getSharedSecret(kp.x25519Secret, eph);
      const ssK = ml_kem768.decapsulate(kemCt, kp.mlkemSecret);
      const k = kek(ssX, ssK, eph, kemCt, rx, r.party);
      const cek = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: buf(hexToBytes(r.wrapIv)), additionalData: buf(enc.encode(r.party)) }, await aesKey(k, ["decrypt"]), buf(hexToBytes(r.wrappedKey))));
      return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: buf(hexToBytes(envelope.iv)), additionalData: buf(enc.encode(VEIL_VERSION)) }, await aesKey(cek, ["decrypt"]), buf(hexToBytes(envelope.ciphertext))));
    } catch {
      /* try the next entry for this key; otherwise deny */
    }
  }
  throw new VeilAccessDenied("Veil decryption failed: not a party, or the envelope was altered.");
}

export async function veilDecryptJson<T = unknown>(envelope: VeilEnvelope, kp: VeilKeypair): Promise<T> {
  return JSON.parse(new TextDecoder().decode(await veilDecrypt(envelope, kp))) as T;
}
