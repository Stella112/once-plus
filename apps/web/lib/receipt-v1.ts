// once.receipt.v1 for a shipment: chain receipt (≤1,000-block log windows) + current finality, signed by the attestor (ML-DSA-65).
import "server-only";
import { receiptV1, signReceiptV1, type ReceiptV1 } from "@once/sdk";
import { server } from "@/lib/server";

const cache = new Map<string, ReceiptV1>(); // key: shipmentId + finality (re-signed when finality moves)
export async function signedReceipt(shipmentId: `0x${string}`): Promise<{ receipt: ReceiptV1; attestorPublicKey: `0x${string}` | null } | null> {
  const { once, attestor, deployment } = server();
  const r = await once.receipts.find(shipmentId);
  if (!r) return null;
  const fin = (await once.finality.status(r.txHash).catch(() => null))?.status ?? "Unknown";
  const key = `${shipmentId.toLowerCase()}:${fin}`;
  let v = cache.get(key);
  if (!v) {
    const base = receiptV1(once.receipts.json(r), { chainId: deployment.chainId, finality: fin, attestorPkHash: attestor?.publicKeyHash ?? ("0x" + "00".repeat(32)) as `0x${string}` });
    v = attestor ? await signReceiptV1(base, attestor) : base;
    cache.set(key, v);
  }
  return { receipt: v, attestorPublicKey: attestor?.publicKey ?? null };
}
