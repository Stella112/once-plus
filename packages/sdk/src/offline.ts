import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { parseSignature, type Address, type Hex, type WalletClient } from "viem";
import { receiveWithAuthorizationTypes, tusd8Domain } from "./eip712.ts";
import { authorizationNonce } from "./math.ts";
import { canonicalJson } from "./canonical.ts";

/** Statuses shown to users. A signed authorization is never "paid" until a settlement event exists. */
export const OfflineStatus = {
  DocumentValid: "Document signature valid",
  SignedAwaiting: "Signed — awaiting settlement",
  LastVerified: "Last verified on-chain",
  PaymentConfirmed: "Payment confirmed",
} as const;

/** What the importer signs off-line: an EIP-3009 authorization bound to one ONCE obligation. */
export interface SignedAuthorization {
  kind: "once.settle.v1" | "once.deposit.v1";
  binding: { chainId: number; token: Address; settlement: Address; shipmentId: Hex; version: number; attemptId: Hex };
  from: Address;
  to: Address;
  value: string; // base units, decimal string (JSON/QR safe)
  validAfter: string;
  validBefore: string;
  nonce: Hex;
  v: number;
  r: Hex;
  s: Hex;
  signature: Hex;
}

/** Importer-side signing; works with no network access (all inputs are local). */
export async function signAuthorization(p: {
  wallet: WalletClient;
  kind?: SignedAuthorization["kind"];
  chainId: number;
  token: Address;
  settlement: Address;
  shipmentId: Hex;
  version: number;
  amount: bigint;
  attemptId: Hex;
  validAfter?: bigint;
  validBefore: bigint;
}): Promise<SignedAuthorization> {
  const account = p.wallet.account;
  if (!account) throw new Error("wallet has no account");
  const nonce = authorizationNonce({
    chainId: p.chainId, settlement: p.settlement, shipmentId: p.shipmentId, version: p.version,
    payer: account.address, amount: p.amount, attemptId: p.attemptId,
  });
  const validAfter = p.validAfter ?? 0n;
  const signature = await p.wallet.signTypedData({
    account,
    domain: tusd8Domain(p.chainId, p.token),
    types: receiveWithAuthorizationTypes,
    primaryType: "ReceiveWithAuthorization",
    message: { from: account.address, to: p.settlement, value: p.amount, validAfter, validBefore: p.validBefore, nonce },
  });
  const { v, r, s } = parseSignature(signature);
  return {
    kind: p.kind ?? "once.settle.v1",
    binding: { chainId: p.chainId, token: p.token, settlement: p.settlement, shipmentId: p.shipmentId, version: p.version, attemptId: p.attemptId },
    from: account.address, to: p.settlement, value: p.amount.toString(), validAfter: validAfter.toString(),
    validBefore: p.validBefore.toString(), nonce, v: Number(v), r, s, signature,
  };
}

// ------------------------------------------------------------------ multi-frame QR payloads
// Format (ADR-011): frame i of n = "ONCE:<i>/<n>:<chunk>", base64url of UTF-8 canonical JSON, chunked;
// frame 1 = "ONCE:1/<n>:<sha256hex>:<chunk>" carries the SHA-256 of the whole base64 payload.

const b64url = (bytes: Uint8Array) => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const FRAME = /^ONCE:(\d+)\/(\d+):(.*)$/;

export function encodeFrames(payload: unknown, chunkSize = 400): string[] {
  const data = b64url(new TextEncoder().encode(canonicalJson(payload)));
  const digest = bytesToHex(sha256(new TextEncoder().encode(data)));
  const chunks: string[] = [];
  for (let i = 0; i < data.length; i += chunkSize) chunks.push(data.slice(i, i + chunkSize));
  if (chunks.length === 0) chunks.push("");
  const n = chunks.length;
  return chunks.map((c, i) => (i === 0 ? `ONCE:1/${n}:${digest}:${c}` : `ONCE:${i + 1}/${n}:${c}`));
}

/** Incremental decoder for a camera scanner: feed frames in any order, duplicates ignored. */
export class FrameDecoder {
  private total = 0;
  private digest = "";
  private parts = new Map<number, string>();

  /** @returns true once all frames are present. */
  push(frame: string): boolean {
    const m = FRAME.exec(frame.trim());
    if (!m) throw new Error("not a ONCE frame");
    const i = Number(m[1]);
    const n = Number(m[2]);
    if (this.total && n !== this.total) throw new Error("frame count mismatch (frames from two payloads?)");
    if (i < 1 || i > n) throw new Error("bad frame index");
    this.total = n;
    let body = m[3];
    if (i === 1) {
      const sep = body.indexOf(":");
      if (sep !== 64) throw new Error("frame 1 must carry a SHA-256");
      this.digest = body.slice(0, 64);
      body = body.slice(65);
    }
    this.parts.set(i, body);
    return this.complete;
  }

  get complete(): boolean {
    return this.total > 0 && this.parts.size === this.total;
  }

  get progress(): { received: number; total: number } {
    return { received: this.parts.size, total: this.total };
  }

  result<T = unknown>(): T {
    if (!this.complete) throw new Error(`incomplete: ${this.parts.size}/${this.total} frames`);
    const data = Array.from({ length: this.total }, (_, k) => this.parts.get(k + 1)!).join("");
    if (bytesToHex(sha256(new TextEncoder().encode(data))) !== this.digest) throw new Error("payload SHA-256 mismatch");
    return JSON.parse(new TextDecoder().decode(fromB64url(data))) as T;
  }
}

export function decodeFrames<T = unknown>(frames: string[]): T {
  const d = new FrameDecoder();
  for (const f of frames) d.push(f);
  return d.result<T>();
}
