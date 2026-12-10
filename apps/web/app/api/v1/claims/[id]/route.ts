import { server } from "@/lib/server";
import { chainError, hex32, json, parseParam } from "@/lib/http";
import { apiError } from "@/lib/errors";
export const dynamic = "force-dynamic";
/** GET /api/v1/claims/:shipmentId — {target, repayment, raised, expiry, contributors:[{lender, amount}]}. Terms hashes: once.finance.inspect. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const { once } = server();
  try {
    const c = await once.finance.inspect(p.data as `0x${string}`);
    if (!c.claim.exists) return apiError(404, "not_found", "No financing claim for this shipment.");
    return json({
      target: c.claim.target, repayment: c.claim.repayment, raised: c.claim.raised, expiry: c.claim.expiry,
      contributors: c.contributions.map((x) => ({ lender: x.lender, amount: x.amount })),
    });
  } catch (e) { return chainError(e); }
}
