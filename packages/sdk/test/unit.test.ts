import { describe, expect, it } from "vitest";
import { encodeAbiParameters, keccak256, stringToBytes, toHex, type Address } from "viem";
import {
  canonicalJson, decodeFrames, documentHash, encodeFrames, FrameDecoder, mapFinality, mldsaVerify, normalizeBl,
  pqSignerFromSeed, previewWaterfall, shipmentIdOf, UnderpaidError, authorizationNonce, NONCE_DOMAIN,
} from "../src/index.ts";

const L = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;

describe("canonical JSON", () => {
  it("sorts keys recursively, no whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, "x"], c: null }, e: true })).toBe('{"a":{"c":null,"d":[3,"x"]},"b":1,"e":true}');
  });
  it("is independent of insertion order", () => {
    const a = { vessel: "MV A", amount: "1000000", cargo: "cocoa" };
    const b = { cargo: "cocoa", amount: "1000000", vessel: "MV A" };
    expect(documentHash(a)).toBe(documentHash(b));
  });
  it("hashes UTF-8 bytes of the canonical string", () => {
    const c = { port: "Abidjan — Côte d'Ivoire", amount: "1" };
    expect(documentHash(c)).toBe(keccak256(stringToBytes('{"amount":"1","port":"Abidjan — Côte d\'Ivoire"}')));
  });
  it("rejects floats, bigint and undefined", () => {
    expect(() => canonicalJson({ a: 1.5 })).toThrow();
    expect(() => canonicalJson({ a: 1n })).toThrow();
    expect(() => canonicalJson({ a: undefined })).toThrow();
  });
});

describe("BL normalisation and shipment id", () => {
  it("normalises", () => {
    expect(normalizeBl("bl-4471")).toBe("BL4471");
    expect(() => normalizeBl("--")).toThrow();
    expect(() => normalizeBl("A".repeat(65))).toThrow();
  });
  it("shipmentId = keccak(abi.encode(carrierId, keccak(bl)))", () => {
    const carrier = keccak256(stringToBytes("C"));
    expect(shipmentIdOf(carrier, "BL4471")).toBe(
      keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }], [carrier, keccak256(stringToBytes("BL4471"))])),
    );
  });
});

describe("nonce", () => {
  it("binds every field", () => {
    const base = { chainId: 44005, settlement: L(1), shipmentId: keccak256("0x01"), version: 1, payer: L(2), amount: 1_000_000n, attemptId: keccak256("0x02") };
    const n = authorizationNonce(base);
    expect(NONCE_DOMAIN).toBe(keccak256(stringToBytes("ONCE_SETTLEMENT_V1")));
    for (const k of Object.keys(base) as (keyof typeof base)[]) {
      const changed = { ...base, [k]: typeof base[k] === "number" ? (base[k] as number) + 1 : typeof base[k] === "bigint" ? (base[k] as bigint) + 1n : k === "settlement" || k === "payer" ? L(9) : keccak256("0x09") };
      expect(authorizationNonce(changed as typeof base)).not.toBe(n);
    }
  });
});

describe("waterfall", () => {
  it("reproduces the demo numbers", () => {
    const w = previewWaterfall({
      amount: 1_000_000n, feeBps: 100n,
      claim: { target: 700_000n, repayment: 735_000n, contributions: [{ lender: L(1), amount: 400_000n }, { lender: L(2), amount: 200_000n }, { lender: L(3), amount: 100_000n }] },
    });
    expect(w.lenders.map((x) => x.amount)).toEqual([420_000n, 210_000n, 105_000n]);
    expect(w.fee).toBe(10_000n);
    expect(w.exporter).toBe(255_000n);
  });
  it("unfinanced: fee + exporter", () => {
    const w = previewWaterfall({ amount: 200_000n, feeBps: 100n });
    expect([w.lenders.length, w.fee, w.exporter]).toEqual([0, 2_000n, 198_000n]);
  });
  it("sum out == in for random inputs; underpaid throws", () => {
    for (let i = 0; i < 2000; i++) {
      const amount = BigInt(1000 + Math.floor(Math.random() * 1e9));
      const fee = (amount * 100n) / 10_000n;
      const target = 3n + BigInt(Math.floor(Math.random() * Number((amount - fee) * 9n / 10n - 3n)));
      const repayment = target + 1n + BigInt(Math.floor(Math.random() * Number(amount - fee - target - 1n)));
      const c1 = 1n + BigInt(Math.floor(Math.random() * Number(target - 2n)));
      const c2 = target - c1;
      const w = previewWaterfall({ amount, feeBps: 100n, claim: { target, repayment, contributions: [{ lender: L(1), amount: c1 }, { lender: L(2), amount: c2 }] } });
      const out = w.lenders.reduce((a, x) => a + x.amount, 0n) + w.fee + w.exporter;
      expect(out).toBe(amount);
      expect(w.lenders.reduce((a, x) => a + x.amount, 0n) <= repayment).toBe(true);
    }
    expect(() => previewWaterfall({ amount: 100n, feeBps: 100n, claim: { target: 90n, repayment: 100n, contributions: [] } })).toThrow(UnderpaidError);
  });
});

describe("multi-frame QR", () => {
  const payload = { kind: "once.settle.v1", sig: toHex(new Uint8Array(3309).fill(7)), note: "Côte d'Ivoire ✓" };
  it("round-trips in order, shuffled, with duplicates", () => {
    const frames = encodeFrames(payload, 300);
    expect(frames.length).toBeGreaterThan(5);
    expect(frames[0]).toMatch(/^ONCE:1\/\d+:[0-9a-f]{64}:/);
    expect(decodeFrames(frames)).toEqual(JSON.parse(canonicalJson(payload)));
    const shuffled = [...frames].reverse();
    const d = new FrameDecoder();
    for (const f of [...shuffled, shuffled[0], shuffled[2]]) d.push(f);
    expect(d.progress).toEqual({ received: frames.length, total: frames.length });
    expect(d.result()).toEqual(JSON.parse(canonicalJson(payload)));
  });
  it("single tiny frame", () => {
    expect(decodeFrames(encodeFrames({ a: 1 }))).toEqual({ a: 1 });
  });
  it("detects tampering and incompleteness", () => {
    const frames = encodeFrames(payload, 300);
    const bad = [...frames];
    bad[2] = bad[2].slice(0, -2) + (bad[2].endsWith("AA") ? "BB" : "AA");
    expect(() => decodeFrames(bad)).toThrow(/SHA-256/);
    expect(() => decodeFrames(frames.slice(1))).toThrow();
    expect(() => new FrameDecoder().push("hello")).toThrow();
  });
});

describe("ML-DSA-65", () => {
  const s = pqSignerFromSeed(keccak256(stringToBytes("unit-seed")), { deterministic: true });
  it("sign/verify; any bit flip fails", async () => {
    const msg = keccak256(stringToBytes("digest"));
    const sig = await s.sign(msg);
    expect((sig.length - 2) / 2).toBe(3309);
    expect((s.publicKey.length - 2) / 2).toBe(1952);
    expect(mldsaVerify(s.publicKey, msg, sig)).toBe(true);
    const flipped = (msg.slice(0, -1) + (msg.endsWith("0") ? "1" : "0")) as `0x${string}`;
    expect(mldsaVerify(s.publicKey, flipped, sig)).toBe(false);
    const other = pqSignerFromSeed(keccak256(stringToBytes("other")));
    expect(mldsaVerify(other.publicKey, msg, sig)).toBe(false);
    expect(s.publicKeyHash).toBe(keccak256(s.publicKey));
  });
  it("rejects non-32-byte messages and bad seeds", async () => {
    await expect(s.sign("0x1234")).rejects.toThrow();
    expect(() => pqSignerFromSeed("0x12")).toThrow();
  });
});

describe("finality mapping", () => {
  const f = (mined: boolean, batch: bigint | null, v = 100n, z = 50n) => mapFinality({ mined, batch, virtualBatch: v, verifiedBatch: z });
  it("maps batch numbers", () => {
    expect(f(false, null)).toBe("Pending");
    expect(f(true, null)).toBe("Pending");
    expect(f(true, 0n)).toBe("Pending");
    expect(f(true, 150n)).toBe("Sequenced");
    expect(f(true, 100n)).toBe("Virtual");
    expect(f(true, 51n)).toBe("Virtual");
    expect(f(true, 50n)).toBe("ZkVerified");
    expect(f(true, 1n)).toBe("ZkVerified");
  });
});
