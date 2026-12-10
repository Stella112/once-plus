// GET /api/v1/claims/:shipmentId — the shipment's one financing claim, its lenders and their recorded terms hashes.
import { server } from "@/lib/server";
import { fail, hex32, json, parseParam } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const { once } = server();
  const c = await once.finance.inspect(p.data as `0x${string}`);
  if (!c.claim.exists) return fail(404, "No financing claim for this shipment.");
  return json(c);
}
