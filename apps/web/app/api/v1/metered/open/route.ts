// POST /api/v1/metered/open — relay: {id, sellerIdentity, duration, amount, authorization} → {txHash, status}.
// `authorization` = the payer's EIP-3009 receiveWithAuthorization {from, validAfter, validBefore, v, r, s} (to = OnceMetered).
// The relayer pays gas; the nonce binds id, payer, seller, duration and amount, so it cannot be redirected.
import { z } from "zod";
import { server } from "@/lib/server";
import { address, chainError, fail, hex32, json, parseBody, rateLimit, uint } from "@/lib/http";
import { amount } from "@/lib/prepare";
export const dynamic = "force-dynamic";
const Body = z.object({
  id: hex32, sellerIdentity: hex32, duration: uint, amount,
  authorization: z.object({ from: address, validAfter: uint, validBefore: uint, v: z.number().int().min(27).max(28), r: hex32, s: hex32 }),
});
export async function POST(req: Request) {
  const limited = rateLimit(req, "metered-open", 6);
  if (limited) return limited;
  const b = await parseBody(req, Body);
  if ("res" in b) return b.res;
  const { once, relayerAddress } = server();
  if (!once.addresses.metered) return fail(404, "OnceMetered is not deployed on this network.");
  if (!relayerAddress) return fail(503, "relayer not configured");
  const d = b.data, a = d.authorization;
  const o = { id: d.id as `0x${string}`, payer: a.from as `0x${string}`, sellerIdentity: d.sellerIdentity as `0x${string}`, duration: d.duration, amount: d.amount,
    auth: { validAfter: a.validAfter, validBefore: a.validBefore, v: a.v, r: a.r as `0x${string}`, s: a.s as `0x${string}` } };
  try {
    const r = await once.metered.open(o);
    return json({ txHash: r.hash, status: "Session open" });
  } catch (e) { return chainError(e); }
}
