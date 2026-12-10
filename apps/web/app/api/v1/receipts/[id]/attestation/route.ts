// GET /api/v1/receipts/:shipmentId/attestation — the signed once.receipt.v1 plus the attestor's public key (for offline
// verification), the current finality and the PQ-final flag (valid signature AND batch ZK-verified; clients recompute both).
import { hex32, json, parseParam, rateLimit } from "@/lib/http";
import { apiError } from "@/lib/errors";
import { signedReceipt } from "@/lib/receipt-v1";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, "attest", 60);
  if (limited) return limited;
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const s = await signedReceipt(p.data as `0x${string}`);
  if (!s) return apiError(404, "not_found", "No settlement found for this shipment.");
  if (!s.attestorPublicKey) return apiError(502, "chain_unavailable", "attestor not configured");
  return json({ receipt: s.receipt, attestorPublicKey: s.attestorPublicKey, finality: s.receipt.finality, pqFinal: s.receipt.finality === "ZkVerified" });
}
