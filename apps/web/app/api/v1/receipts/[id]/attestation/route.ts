// GET /api/v1/receipts/:shipmentId/attestation — the attestor's ML-DSA-65 signature over the receipt JSON, read fresh from
// chain events, plus current finality. PQ-final = valid signature AND batch ZK-verified (clients recompute both).
import { attestReceipt } from "@once/sdk";
import { server } from "@/lib/server";
import { fail, hex32, json, parseParam, rateLimit } from "@/lib/http";
export const dynamic = "force-dynamic";
const cache = new Map<string, Awaited<ReturnType<typeof attestReceipt>>>();

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, "attest", 60);
  if (limited) return limited;
  const p = parseParam((await ctx.params).id, hex32);
  if ("res" in p) return p.res;
  const { once, attestor } = server();
  if (!attestor) return fail(503, "attestor not configured");
  const id = (p.data as string).toLowerCase();
  let a = cache.get(id);
  if (!a) {
    const r = await once.receipts.find(id as `0x${string}`);
    if (!r) return fail(404, "No settlement found for this shipment.");
    a = await attestReceipt(once.receipts.json(r), attestor);
    cache.set(id, a);
  }
  const finality = await once.finality.status(a.receipt.txHash).catch(() => null);
  return json({ attestation: a, finality: finality?.status ?? "Unknown", pqFinal: finality?.status === "ZkVerified" });
}
