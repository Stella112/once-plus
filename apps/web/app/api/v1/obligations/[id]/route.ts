import { server } from "@/lib/server";
import { chainError, hex32, json, parseParam } from "@/lib/http";
import { apiError } from "@/lib/errors";
export const dynamic = "force-dynamic";
/**
 * GET /api/v1/obligations/:shipmentId — {shipmentId, recipe, state, version, documentHash, amount, importer, exporterIdentity,
 * controller, lastVerifiedBlock} for every recipe. For metered, shared-purchasing and milestone obligations: amount = the
 * escrowed or target amount, importer = the payer (null for a shared purchase, which has several funders), exporterIdentity =
 * the seller's or payee's identity, documentHash = null.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const { once } = server();
  const id = p.data as `0x${string}`;
  try {
    const v = await once.obligations.verify(id);
    if (!v.exists) return apiError(404, "not_found", "No obligation with this id.");
    if ("details" in v) {
      const d = v.details as { payer?: string; sellerIdentity?: string; payeeIdentity?: string };
      return json({ shipmentId: id, recipe: v.recipe, state: v.state, version: v.version, documentHash: v.documentHash, amount: v.target,
        importer: d.payer ?? null, exporterIdentity: d.sellerIdentity ?? d.payeeIdentity ?? null, controller: v.controller, lastVerifiedBlock: v.lastVerifiedBlock });
    }
    const s = await once.documents.get(id);
    return json({
      shipmentId: id, recipe: v.recipe, state: s.stateName, version: s.version, documentHash: s.documentHash, amount: s.amount,
      importer: s.importer, exporterIdentity: s.exporterIdentity, controller: v.controller, lastVerifiedBlock: v.lastVerifiedBlock,
    });
  } catch (e) { return chainError(e); }
}
