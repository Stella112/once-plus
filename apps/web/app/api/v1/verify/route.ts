import { z } from "zod";
import { fail, hex32, json, rateLimit } from "@/lib/http";
import { verifyObligation } from "@/lib/verify";
export const dynamic = "force-dynamic";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS" };
const Q = z.object({ carrier: hex32, bl: z.string().min(1).max(64) });
/** GET /api/v1/verify?carrier=<carrierId>&bl=<number> — normalizes the BL number and computes the shipmentId. Public. */
export async function GET(req: Request) {
  const limited = rateLimit(req, "verify", 120);
  if (limited) return limited;
  const u = new URL(req.url);
  const q = Q.safeParse({ carrier: u.searchParams.get("carrier"), bl: u.searchParams.get("bl") });
  let res;
  if (!q.success) res = fail(400, "invalid query", { issues: q.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
  else {
    try {
      const b = await verifyObligation({ carrierId: q.data.carrier as `0x${string}`, bl: q.data.bl });
      res = b.exists ? json(b) : fail(404, "No obligation for this carrier and BL number.", b);
    } catch (e) { res = fail(400, (e as Error).message); }
  }
  for (const [k, v] of Object.entries(CORS)) res.headers.set(k, v);
  return res;
}
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
