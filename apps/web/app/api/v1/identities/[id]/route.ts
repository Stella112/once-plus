import { server } from "@/lib/server";
import { chainError, hex32, json, parseParam } from "@/lib/http";
import { apiError } from "@/lib/errors";
export const dynamic = "force-dynamic";
/** GET /api/v1/identities/:id — {payout, frozen, pendingReroute?:{newPayout, readyAt, approved}}. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const { once } = server();
  const id = p.data as `0x${string}`;
  try {
    const identity = await once.identities.get(id);
    if (!identity.exists) return apiError(404, "not_found", "No payment identity with this id.");
    const [frozen, pending] = await Promise.all([once.identities.isFrozen(id), once.identities.pendingReroute(id)]);
    return json({
      payout: identity.payout, frozen,
      ...(pending.active ? { pendingReroute: { newPayout: pending.newPayout, readyAt: pending.readyAt, approved: pending.approved } } : {}),
    });
  } catch (e) { return chainError(e); }
}
