import { describe, expect, it } from "vitest";
import { keccak256, stringToBytes, type Hex } from "viem";
import {
  attestReceipt, mapFinality, pqSignerFromSeed, veilDecrypt, veilDecryptJson, veilEncrypt, veilHash, veilKeypairFromSeed,
  verifyReceiptAttestation, VeilAccessDenied, type ReceiptJson, type VeilEnvelope,
} from "../src/index.ts";

const seed = (s: string) => keccak256(stringToBytes(s));
const PARTIES = ["exporter", "lenderA", "lenderB", "lenderC", "importer", "verifier"] as const;
const kps = Object.fromEntries(PARTIES.map((p) => [p, veilKeypairFromSeed(seed(`veil-${p}`), p)]));
const outsider = veilKeypairFromSeed(seed("veil-outsider"), "outsider");
const content = { blNumber: "BL4471", cargo: "cocoa beans, 20 t", consignee: "Rotterdam Foods BV", amount: "1000000", note: "Côte d'Ivoire ✓" };

describe("Veil hybrid encryption", () => {
  it("every permitted party decrypts; a non-party cannot", async () => {
    const { envelope, ciphertextHash } = await veilEncrypt(content, PARTIES.map((p) => kps[p].publicKey));
    expect(envelope.recipients).toHaveLength(6);
    expect(ciphertextHash).toBe(veilHash(envelope));
    for (const p of PARTIES) expect(await veilDecryptJson(envelope, kps[p])).toEqual(content);
    await expect(veilDecrypt(envelope, outsider)).rejects.toBeInstanceOf(VeilAccessDenied);
  });
  it("a non-party cannot pose as a party by copying its public key", async () => {
    const { envelope } = await veilEncrypt(content, [kps.importer.publicKey]);
    const impostor = { ...outsider, publicKey: kps.importer.publicKey };
    await expect(veilDecrypt(envelope, impostor)).rejects.toBeInstanceOf(VeilAccessDenied);
  });
  it("ML-KEM half alone or X25519 half alone is not enough", async () => {
    const { envelope } = await veilEncrypt(content, [kps.importer.publicKey]);
    await expect(veilDecrypt(envelope, { ...kps.importer, mlkemSecret: outsider.mlkemSecret })).rejects.toBeInstanceOf(VeilAccessDenied);
    await expect(veilDecrypt(envelope, { ...kps.importer, x25519Secret: outsider.x25519Secret })).rejects.toBeInstanceOf(VeilAccessDenied);
  });
  it("tampering (ciphertext, wrapped key, party label) is detected; hash changes", async () => {
    const { envelope, ciphertextHash } = await veilEncrypt(content, [kps.importer.publicKey]);
    const flip = (h: Hex) => (h.slice(0, -2) + (h.endsWith("00") ? "01" : "00")) as Hex;
    const t1: VeilEnvelope = { ...envelope, ciphertext: flip(envelope.ciphertext) };
    const t2: VeilEnvelope = { ...envelope, recipients: [{ ...envelope.recipients[0], wrappedKey: flip(envelope.recipients[0].wrappedKey) }] };
    const t3: VeilEnvelope = { ...envelope, recipients: [{ ...envelope.recipients[0], party: "lenderA" }] };
    for (const t of [t1, t2, t3]) {
      await expect(veilDecrypt(t, kps.importer)).rejects.toBeInstanceOf(VeilAccessDenied);
      expect(veilHash(t)).not.toBe(ciphertextHash);
    }
  });
  it("keys are deterministic per seed and sized as ML-KEM-768 / X25519", () => {
    const a = veilKeypairFromSeed(seed("x"), "p"), b = veilKeypairFromSeed(seed("x"), "p");
    expect(a.publicKey).toEqual(b.publicKey);
    expect((a.publicKey.mlkem.length - 2) / 2).toBe(1184);
    expect((a.publicKey.x25519.length - 2) / 2).toBe(32);
    expect(() => veilKeypairFromSeed("0x12", "p")).toThrow();
  });
});

describe("post-quantum receipt attestation", () => {
  const attestor = pqSignerFromSeed(seed("attestor"));
  const r: ReceiptJson = {
    shipmentId: seed("s"), txHash: seed("t"), blockNumber: "5332984", amountIn: "1000000", controlTo: "0x1ad4e5a6831f5729119a50a57846664b39b36ea4",
    distributions: [{ index: "0", recipient: "0x3fa6a52ebe94420ac259feeb74eb812aa8e321a4", amount: "420000", kind: "Lender" }],
  };
  it("verifies offline; PQ-final only when ZK-verified", async () => {
    const a = await attestReceipt(r, attestor);
    expect(verifyReceiptAttestation(a, { expectedPkHash: attestor.publicKeyHash })).toMatchObject({ signatureOk: true, pqFinal: false });
    for (const f of ["Pending", "Sequenced", "Virtual"] as const) expect(verifyReceiptAttestation(a, { finality: f }).pqFinal).toBe(false);
    expect(verifyReceiptAttestation(a, { finality: mapFinality({ mined: true, batch: 5n, virtualBatch: 9n, verifiedBatch: 5n }) }).pqFinal).toBe(true);
  });
  it("rejects altered receipts, wrong pinned key, forged signature", async () => {
    const a = await attestReceipt(r, attestor);
    const altered = { ...a, receipt: { ...a.receipt, distributions: [{ ...a.receipt.distributions[0], amount: "999999" }] } };
    expect(verifyReceiptAttestation(altered).signatureOk).toBe(false);
    expect(verifyReceiptAttestation(a, { expectedPkHash: seed("other") }).signatureOk).toBe(false);
    const other = pqSignerFromSeed(seed("mallory"));
    const forged = { ...a, attestor: { publicKey: other.publicKey, publicKeyHash: other.publicKeyHash }, signature: await other.sign(a.digest) };
    expect(verifyReceiptAttestation(forged, { expectedPkHash: attestor.publicKeyHash }).signatureOk).toBe(false);
  });
});

describe("once.receipt.v1", () => {
  it("signs canonical JSON without the signature; verifies offline; detects tampering", async () => {
    const { pqSignerFromSeed, receiptV1, signReceiptV1, verifyReceiptV1 } = await import("../src/index.ts");
    const att = pqSignerFromSeed(("0x" + "11".repeat(32)) as `0x${string}`);
    const base = { shipmentId: ("0x" + "ab".repeat(32)) as `0x${string}`, txHash: ("0x" + "cd".repeat(32)) as `0x${string}`, blockNumber: "7", amountIn: "1000000",
      distributions: [{ index: "0", recipient: "0x01", amount: "420000", kind: "Lender" }], controlTo: "0x02" };
    const r = await signReceiptV1(receiptV1(base, { chainId: 44005, finality: "Sequenced", attestorPkHash: att.publicKeyHash }), att);
    expect(r.schema).toBe("once.receipt.v1");
    expect(Object.keys(r).sort()).toEqual(["attestorPkHash", "blockNumber", "chainId", "controlTo", "distributions", "finality", "schema", "shipmentId", "signature", "txHash"]);
    expect(r.signature).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(verifyReceiptV1(r, att.publicKey)).toMatchObject({ keyOk: true, signatureOk: true, pqFinal: false });
    expect(verifyReceiptV1(r, att.publicKey, { finality: "ZkVerified" }).pqFinal).toBe(true);
    expect(verifyReceiptV1({ ...r, distributions: [{ ...r.distributions[0], amount: "1" }] }, att.publicKey).signatureOk).toBe(false);
  });
});
