import { server } from "@/lib/server";
import { chainError, fail, hex32, json, parseParam } from "@/lib/http";
export const dynamic = "force-dynamic";
/** GET /api/v1/metered/:id — {id, state, startTime, duration, amount, elapsed, sellerIdentity}. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const { once } = server();
  if (!once.addresses.metered) return fail(404, "OnceMetered is not deployed on this network.");
  try {
    const s = await once.metered.inspect(p.data as `0x${string}`);
    if (!s.exists) return fail(404, "No metered session with this id.");
    const now = (await once.publicClient.getBlock()).timestamp;
    const el = now - s.startTime;
    return json({ id: s.id, state: s.closed ? "Closed" : "Open", startTime: s.startTime, duration: s.duration, amount: s.amount, elapsed: el < s.duration ? el : s.duration, sellerIdentity: s.sellerIdentity });
  } catch (e) { return chainError(e); }
}
