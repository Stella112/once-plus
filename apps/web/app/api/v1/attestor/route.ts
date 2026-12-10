import { server } from "@/lib/server";
import { fail, json } from "@/lib/http";
export const dynamic = "force-dynamic";
/** GET /api/v1/attestor — the attestor's ML-DSA-65 public key and its keccak256 hash (pin the hash). */
export async function GET() {
  const { attestor } = server();
  if (!attestor) return fail(503, "attestor not configured");
  return json({ algorithm: "ML-DSA-65 (FIPS 204, pure, empty context)", publicKey: attestor.publicKey, publicKeyHash: attestor.publicKeyHash });
}
