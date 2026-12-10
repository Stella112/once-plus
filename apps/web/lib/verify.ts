// Public verification: one function used by GET /api/v1/verify/... and the /verify/[id] page, so both show the same data.
import "server-only";
import { canonicalJson } from "@once/sdk";
import { keccak256, stringToBytes, type Hex } from "viem";
import { server } from "@/lib/server";

const TTL_MS = 15_000; // nothing is cached longer than 15 s
const cache = new Map<string, { at: number; body: Record<string, unknown> }>();
const plain = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));

export async function verifyObligation(q: Hex | { carrierId: Hex; bl: string }) {
  const { once, attestor } = server();
  const key = typeof q === "string" ? q.toLowerCase() : `${q.carrierId.toLowerCase()}:${q.bl}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.body;
  const data = plain(await once.obligations.verify(q)) as Record<string, unknown>;
  let body: Record<string, unknown> = data;
  if (data.exists && attestor) {
    // ML-DSA-65 over keccak256(canonical JSON of the response without the signature)
    const digest = keccak256(stringToBytes(canonicalJson(data)));
    body = { ...data, attestorSignature: { scheme: "ML-DSA-65", digest, publicKeyHash: attestor.publicKeyHash, signature: await attestor.sign(digest) } };
  }
  cache.set(key, { at: Date.now(), body });
  return body;
}
