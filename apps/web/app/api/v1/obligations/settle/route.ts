// POST /api/v1/obligations/settle — relay an importer's signed EIP-3009 authorization. The relayer pays gas only:
// funds move from the importer's signature, and the contract re-derives the nonce, so the relayer cannot redirect money.
// Body (described): {shipmentId, attemptId, validAfter, validBefore, v, r, s}; optional function: "deposit" for escrow.
// A full SignedAuthorization (from once.offline.sign / QR frames / file) is also accepted. Returns {txHash, status}.
import { z } from "zod";
import type { SignedAuthorization } from "@once/sdk";
import { server } from "@/lib/server";
import { chainError, fail, hex32, json, parseBody, rateLimit, uint } from "@/lib/http";
import { authSchema, toAuth } from "@/lib/schemas";
export const dynamic = "force-dynamic";

const flat = z.object({
  shipmentId: hex32, attemptId: hex32, validAfter: uint, validBefore: uint,
  v: z.number().int().min(27).max(28), r: hex32, s: hex32, function: z.enum(["settle", "deposit"]).default("settle"),
});
const body = z.union([flat, authSchema]);

export async function POST(req: Request) {
  const limited = rateLimit(req, "relay", 6);
  if (limited) return limited;
  const b = await parseBody(req, body);
  if ("res" in b) return b.res;
  const { once, deployment, relayerAddress } = server();
  if (!relayerAddress) return fail(503, "relayer not configured");
  let a: SignedAuthorization;
  try {
    if ("binding" in b.data) {
      a = toAuth(b.data);
      if (a.binding.chainId !== deployment.chainId) return fail(400, "wrong chain");
      if (a.to.toLowerCase() !== once.addresses.settlement.toLowerCase() || a.binding.settlement.toLowerCase() !== once.addresses.settlement.toLowerCase()) return fail(400, "authorization is not for this ONCE settlement contract");
      if (a.binding.token.toLowerCase() !== once.addresses.tUSD8.toLowerCase()) return fail(400, "wrong token");
    } else {
      // payer, amount and version come from the obligation on-chain (the contract enforces the same)
      const d = b.data;
      const s = await once.documents.get(d.shipmentId as `0x${string}`);
      if (s.state === 0) return fail(404, "Unknown shipment.");
      a = {
        kind: d.function === "deposit" ? "once.deposit.v1" : "once.settle.v1",
        binding: { chainId: deployment.chainId, token: once.addresses.tUSD8, settlement: once.addresses.settlement, shipmentId: d.shipmentId as `0x${string}`, version: s.version, attemptId: d.attemptId as `0x${string}` },
        from: s.importer, to: once.addresses.settlement, value: s.amount.toString(), validAfter: d.validAfter.toString(), validBefore: d.validBefore.toString(),
        nonce: once.settlement.nonce({ shipmentId: d.shipmentId as `0x${string}`, version: s.version, payer: s.importer, amount: s.amount, attemptId: d.attemptId as `0x${string}` }),
        v: d.v, r: d.r as `0x${string}`, s: d.s as `0x${string}`,
      } as unknown as SignedAuthorization;
    }
    const expected = once.settlement.nonce({ shipmentId: a.binding.shipmentId, version: a.binding.version, payer: a.from, amount: BigInt(a.value), attemptId: a.binding.attemptId });
    if (expected !== a.nonce) return fail(400, "nonce does not match the obligation binding");
    const { hash } = await (a.kind === "once.deposit.v1" ? once.settlement.deposit(a) : once.settlement.settle(a));
    return json({ txHash: hash, status: a.kind === "once.deposit.v1" ? "Escrow deposited" : "Payment confirmed" });
  } catch (e) {
    return chainError(e);
  }
}
