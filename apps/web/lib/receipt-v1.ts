// once.receipt.v1 for a shipment: chain receipt (≤1,000-block log windows) + current finality, signed by the attestor (ML-DSA-65).
import "server-only";
import { receiptV1, signReceiptV1, type ReceiptV1 } from "@once/sdk";
import { server } from "@/lib/server";

const cache = new Map<string, ReceiptV1>(); // key: shipmentId + finality (re-signed when finality moves)
export async function signedReceipt(shipmentId: `0x${string}`): Promise<{ receipt: ReceiptV1; attestorPublicKey: `0x${string}` | null } | null> {
  const { once, attestor, deployment } = server();
  const v0 = await once.obligations.verify(shipmentId).catch(() => null);
  const recipe = v0?.exists ? v0.recipe : undefined;
  const special = recipe === "metered" || recipe === "shared-purchasing" || recipe === "milestones";
  const rr = special ? await once.receipts.forRecipe(shipmentId, recipe) : null;
  const r = special ? null : await once.receipts.find(shipmentId);
  if (!r && !rr) return null;
  const txHash = (rr ?? r)!.txHash;
  const fin = (await once.finality.status(txHash).catch(() => null))?.status ?? "Unknown";
  const key = `${shipmentId.toLowerCase()}:${fin}`;
  let v = cache.get(key);
  if (!v) {
    const attestorPkHash = attestor?.publicKeyHash ?? ("0x" + "00".repeat(32)) as `0x${string}`;
    const base: ReceiptV1 = rr
      ? { attestorPkHash, blockNumber: Number(rr.blockNumber), chainId: deployment.chainId, controlTo: null,
          distributions: rr.distributions.map((d) => ({ amount: d.amount.toString(), index: d.index, kind: d.kind, recipient: d.recipient })),
          finality: fin, ...(rr.funders ? { funders: rr.funders.map((f) => ({ amount: f.amount.toString(), funder: f.funder })) } : {}),
          recipe: rr.recipe, schema: "once.receipt.v1", shipmentId, txHash: rr.txHash }
      : receiptV1(once.receipts.json(r!), { chainId: deployment.chainId, finality: fin, attestorPkHash });
    v = attestor ? await signReceiptV1(base, attestor) : base;
    cache.set(key, v);
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
  }
  return { receipt: v, attestorPublicKey: attestor?.publicKey ?? null };
}
