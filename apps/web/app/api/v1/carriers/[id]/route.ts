// GET /api/v1/carriers/:carrierId — public keys pinned for a carrier (cached by the service worker for offline verification).
import { server } from "@/lib/server";
import { fail, hex32, json, parseParam } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const c = await server().once.documents.carrier(p.data as `0x${string}`);
  if (!c.exists) return fail(404, "This carrier is not registered with ONCE.");
  return json({ carrierId: p.data, ecdsaSigner: c.ecdsaSigner, mldsaPkHash: c.mldsaPkHash, active: c.active, fetchedAt: new Date().toISOString() });
}
