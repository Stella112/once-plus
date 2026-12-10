// POST /api/v1/metered/ticks — relay (verified-tick mode): {id, sellerIdentity, tickAmount, ticks, tickDeadline,
// verifierPkHash, authorization} → {txHash, status}. One EIP-3009 authorization escrows ticks × tickAmount; the nonce binds
// every term, so the relayer cannot change them. tickDeadline = seconds allowed per tick.
import { z } from "zod";
import { server } from "@/lib/server";
import { address, chainError, fail, hex32, json, parseBody, rateLimit, uint } from "@/lib/http";
import { amount } from "@/lib/prepare";
export const dynamic = "force-dynamic";
const Body = z.object({
  id: hex32, sellerIdentity: hex32, tickAmount: amount, ticks: z.number().int().min(1).max(10), tickDeadline: uint, verifierPkHash: hex32,
  authorization: z.object({ from: address, validAfter: uint, validBefore: uint, v: z.number().int().min(27).max(28), r: hex32, s: hex32 }),
});
export async function POST(req: Request) {
  const limited = rateLimit(req, "metered-ticks", 6);
  if (limited) return limited;
  const b = await parseBody(req, Body);
  if ("res" in b) return b.res;
  const { once, relayerAddress } = server();
  if (!once.addresses.metered) return fail(404, "OnceMetered is not deployed on this network.");
  if (!relayerAddress) return fail(503, "relayer not configured");
  const d = b.data, a = d.authorization;
  try {
    const r = await once.metered.openTicks({
      id: d.id as `0x${string}`, payer: a.from as `0x${string}`, sellerIdentity: d.sellerIdentity as `0x${string}`, tickAmount: d.tickAmount, ticks: d.ticks,
      tickDeadline: d.tickDeadline, verifierPkHash: d.verifierPkHash as `0x${string}`,
      auth: { validAfter: a.validAfter, validBefore: a.validBefore, v: a.v, r: a.r as `0x${string}`, s: a.s as `0x${string}` },
    });
    return json({ txHash: r.hash, status: "Tick session open" });
  } catch (e) { return chainError(e); }
}
