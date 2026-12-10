import { server } from "@/lib/server";
import { fail, hex32, json, parseParam } from "@/lib/http";
export const dynamic = "force-dynamic";
/** GET /api/v1/receipts/:shipmentId — settlement receipt found via ≤1,000-block log windows, re-verified against chain. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const { once } = server();
  const r = await once.receipts.find(p.data as `0x${string}`);
  if (!r) return fail(404, "No settlement found for this shipment.");
  const v = await once.receipts.verify(r);
  return json({ receipt: once.receipts.json(r), digest: once.receipts.digest(r), verified: v.onchainMatch });
}
