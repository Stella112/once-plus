import { fail, hex32, json, parseParam, rateLimit } from "@/lib/http";
import { verifyObligation } from "@/lib/verify";
export const dynamic = "force-dynamic";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS" };
/** GET /api/v1/verify/:id — public, no auth, CORS open. Fresh chain reads (≤15 s cache). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, "verify", 120);
  if (limited) return limited;
  const p = parseParam((await ctx.params).id, hex32);
  const res = "res" in p ? p.res : await (async () => { const b = await verifyObligation(p.data as `0x${string}`); return b.exists ? json(b) : fail(404, "No obligation with this id.", b); })();
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
  return res;
}
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
