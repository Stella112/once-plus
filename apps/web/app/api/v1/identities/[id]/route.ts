import { server } from "@/lib/server";
import { fail, hex32, json, parseParam } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const { once } = server();
  const id = p.data as `0x${string}`;
  const identity = await once.identities.get(id);
  if (!identity.exists) return fail(404, "No payment identity with this id.");
  const [frozen, pending, payout] = await Promise.all([once.identities.isFrozen(id), once.identities.pendingReroute(id), once.identities.payoutOf(id)]);
  return json({ id, ...identity, frozen, payout, pendingReroute: pending.active ? pending : null });
}
