import type { Hex, PublicClient } from "viem";

export type Finality = "Pending" | "Sequenced" | "Virtual" | "ZkVerified";
/** Display labels: Pending, Sequenced, Virtual, Abelian ZK-verified. */
export const FINALITY_LABELS: Record<Finality, string> = { Pending: "Pending", Sequenced: "Sequenced", Virtual: "Virtual", ZkVerified: "Abelian ZK-verified" };

/** Pure mapping from zkEVM batch numbers to a finality level (see docs/VERIFICATION.md P5). */
export function mapFinality(p: { mined: boolean; batch: bigint | null; virtualBatch: bigint; verifiedBatch: bigint }): Finality {
  if (!p.mined || p.batch === null || p.batch === 0n) return "Pending";
  if (p.batch <= p.verifiedBatch) return "ZkVerified";
  if (p.batch <= p.virtualBatch) return "Virtual";
  return "Sequenced";
}

const big = (x: unknown): bigint | null => (typeof x === "string" && x.startsWith("0x") ? BigInt(x) : null);

/** Finality of a transaction on Aevum via zkevm_batchNumberByBlockNumber / virtual / verified batch RPCs. */
export async function finalityStatus(client: PublicClient, txHash: Hex) {
  const receipt = await client.getTransactionReceipt({ hash: txHash }).catch(() => null);
  if (!receipt) return { status: "Pending" as Finality, blockNumber: null, batch: null, virtualBatch: null, verifiedBatch: null };
  const req = client.request as (a: { method: string; params: unknown[] }) => Promise<unknown>;
  const [batch, virtualBatch, verifiedBatch] = await Promise.all([
    req({ method: "zkevm_batchNumberByBlockNumber", params: [`0x${receipt.blockNumber.toString(16)}`] }).then(big),
    req({ method: "zkevm_virtualBatchNumber", params: [] }).then(big),
    req({ method: "zkevm_verifiedBatchNumber", params: [] }).then(big),
  ]);
  return {
    status: mapFinality({ mined: true, batch, virtualBatch: virtualBatch ?? 0n, verifiedBatch: verifiedBatch ?? 0n }),
    get label() { return FINALITY_LABELS[this.status]; },
    blockNumber: receipt.blockNumber,
    batch,
    virtualBatch,
    verifiedBatch,
  };
}
