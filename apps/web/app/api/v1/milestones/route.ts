// POST /api/v1/milestones — prepare (unsigned tx): open a milestone obligation. Body {amount, milestones:[{amount, verifier}]}
// where `verifier` is the verifier's ML-DSA-65 public-key hash, plus id, payer, payeeIdentity, finalDeadline and the payer's
// EIP-3009 authorization {validAfter, validBefore, v, r, s} for the full amount (anyone may submit the tx).
import { z } from "zod";
import { server } from "@/lib/server";
import { address, fail, hex32, json, parseBody, rateLimit, uint } from "@/lib/http";
import { amount } from "@/lib/prepare";
export const dynamic = "force-dynamic";
const Body = z.object({
  amount, milestones: z.array(z.object({ amount, verifier: hex32 })).min(1).max(10),
  id: hex32, payer: address, payeeIdentity: hex32, finalDeadline: uint,
  authorization: z.object({ validAfter: uint, validBefore: uint, v: z.number().int().min(27).max(28), r: hex32, s: hex32 }),
});
export async function POST(req: Request) {
  const limited = rateLimit(req, "prepare", 60);
  if (limited) return limited;
  const b = await parseBody(req, Body);
  if ("res" in b) return b.res;
  const { once } = server();
  if (!once.addresses.milestones) return fail(404, "OnceMilestones is not deployed on this network.");
  const d = b.data;
  if (d.milestones.reduce((a, m) => a + m.amount, 0n) !== d.amount) return fail(400, "amount must equal the sum of the milestone amounts");
  return json({ action: "open-milestones", tx: once.milestones.prepareOpen({
    id: d.id as `0x${string}`, payer: d.payer as `0x${string}`, payeeIdentity: d.payeeIdentity as `0x${string}`, amounts: d.milestones.map((m) => m.amount),
    verifierPkHashes: d.milestones.map((m) => m.verifier as `0x${string}`), finalDeadline: d.finalDeadline, auth: { ...d.authorization, r: d.authorization.r as `0x${string}`, s: d.authorization.s as `0x${string}` },
  }) });
}
