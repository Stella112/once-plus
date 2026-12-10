// POST /api/v1/obligations/settle — relay an importer's signed EIP-3009 authorization. The relayer pays gas only:
// funds move from the importer's signature, and the contract re-derives the nonce, so the relayer cannot redirect money.
import { server } from "@/lib/server";
import { chainError, fail, json, parseBody, rateLimit } from "@/lib/http";
import { authSchema, toAuth } from "@/lib/schemas";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const limited = rateLimit(req, "relay", 6);
  if (limited) return limited;
  const b = await parseBody(req, authSchema);
  if ("res" in b) return b.res;
  const { once, deployment, relayerAddress } = server();
  if (!relayerAddress) return fail(503, "relayer not configured");
  const a = toAuth(b.data);
  // Cheap pre-checks so the relayer never spends gas on an authorization for another deployment.
  if (a.binding.chainId !== deployment.chainId) return fail(400, "wrong chain");
  if (a.to.toLowerCase() !== once.addresses.settlement.toLowerCase() || a.binding.settlement.toLowerCase() !== once.addresses.settlement.toLowerCase()) return fail(400, "authorization is not for this ONCE settlement contract");
  if (a.binding.token.toLowerCase() !== once.addresses.tUSD8.toLowerCase()) return fail(400, "wrong token");
  const expected = once.settlement.nonce({ shipmentId: a.binding.shipmentId, version: a.binding.version, payer: a.from, amount: BigInt(a.value), attemptId: a.binding.attemptId });
  if (expected !== a.nonce) return fail(400, "nonce does not match the obligation binding");
  try {
    const { hash, receipt } = await (a.kind === "once.deposit.v1" ? once.settlement.deposit(a) : once.settlement.settle(a));
    const r = a.kind === "once.deposit.v1" ? null : await once.receipts.fromTx(hash);
    return json({ status: "Payment confirmed", hash, blockNumber: receipt.blockNumber, receipt: r ? once.receipts.json(r) : null });
  } catch (e) {
    return chainError(e);
  }
}
