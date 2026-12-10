import { server } from "@/lib/server";
import { fail, hex32, json, parseParam } from "@/lib/http";
export const dynamic = "force-dynamic";
/** GET /api/v1/obligations/:shipmentId — shipment, claim, contributions, escrow, controller, waterfall preview. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const o = await server().once.obligations.get(p.data as `0x${string}`);
  return o.exists ? json(o) : fail(404, "No shipment with this id.");
}
