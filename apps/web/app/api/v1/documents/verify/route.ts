// POST /api/v1/documents/verify — {document, ecdsaSig, mldsaPk, mldsaSig} → {ecdsaValid, mldsaValid, carrierRegistered, shipmentId}.
// Checks the carrier's EIP-712 ECDSA signature and ML-DSA-65 signature (pinned key hash). No transaction.
import { server } from "@/lib/server";
import { chainError, json, parseBody, rateLimit } from "@/lib/http";
import { documentSchema, toDoc } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const limited = rateLimit(req, "verify", 60);
  if (limited) return limited;
  const b = await parseBody(req, documentSchema);
  if ("res" in b) return b.res;
  const { once } = server();
  try {
    const d = toDoc(b.data);
    const v = await once.documents.verify(d);
    const c = await once.documents.carrier(d.message.carrierId);
    return json({ ecdsaValid: v.ecdsaOk, mldsaValid: v.pqOk, carrierRegistered: !!c.active, shipmentId: v.id });
  } catch (e) { return chainError(e); }
}
