// POST /api/v1/documents/verify — check a carrier-signed BL: ECDSA (EIP-712) + ML-DSA-65 against the carrier's
// registered signer and pinned key hash, plus whether the shipment is already registered.
import { server } from "@/lib/server";
import { json, parseBody, rateLimit } from "@/lib/http";
import { documentSchema, toDoc } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const limited = rateLimit(req, "verify", 60);
  if (limited) return limited;
  const b = await parseBody(req, documentSchema);
  if ("res" in b) return b.res;
  const { once } = server();
  const v = await once.documents.verify(toDoc(b.data));
  const s = await once.documents.get(v.id);
  return json({ ...v, registered: s.state !== 0, state: s.stateName });
}
