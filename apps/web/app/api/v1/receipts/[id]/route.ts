import { hex32, json, parseParam } from "@/lib/http";
import { apiError } from "@/lib/errors";
import { signedReceipt } from "@/lib/receipt-v1";
export const dynamic = "force-dynamic";
/** GET /api/v1/receipts/:shipmentId — once.receipt.v1 JSON, signed by the attestor (ML-DSA-65, base64). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  try {
    const s = await signedReceipt(p.data as `0x${string}`);
    return s ? json(s.receipt) : apiError(404, "not_found", "No settlement found for this shipment.");
  } catch (e) { return apiError(502, "chain_unavailable", (e as Error).message); }
}
