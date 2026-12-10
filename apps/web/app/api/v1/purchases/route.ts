// POST /api/v1/purchases — prepare (unsigned tx): open a shared purchase. Body {target, expiry, seller} where `seller` is the
// seller's payment identity; optional deliverBy (default expiry + 1 day) and maxFunders (default 10). The signer becomes the confirmer.
import { z } from "zod";
import { server } from "@/lib/server";
import { fail, hex32, json, parseBody, rateLimit, uint } from "@/lib/http";
import { amount } from "@/lib/prepare";
export const dynamic = "force-dynamic";
const Body = z.object({ target: amount, expiry: uint, seller: hex32, deliverBy: uint.optional(), maxFunders: z.number().int().min(1).max(10).optional() });
export async function POST(req: Request) {
  const limited = rateLimit(req, "prepare", 60);
  if (limited) return limited;
  const b = await parseBody(req, Body);
  if ("res" in b) return b.res;
  const { once } = server();
  if (!once.addresses.purchases) return fail(404, "OncePurchases is not deployed on this network.");
  return json({ action: "open-purchase", tx: once.purchases.prepareOpen({ sellerIdentity: b.data.seller as `0x${string}`, target: b.data.target, expiry: b.data.expiry, deliverBy: b.data.deliverBy, maxFunders: b.data.maxFunders }) });
}
