// GET /api/v1/health — {chainId, latestBlock, rpcOk, contracts:[{name, address, hasCode}], time}, from live chain reads.
import { server } from "@/lib/server";
import { json } from "@/lib/http";
export const dynamic = "force-dynamic";
const NAMES: Record<string, string> = { registry: "OnceRegistry", identity: "PaymentIdentity", finance: "OnceFinance", settlement: "OnceSettlement", pqVerifier: "EthActMLDSA65Adapter",
  tUSD8: "tUSD8", metered: "OnceMetered", purchases: "OncePurchases", milestones: "OnceMilestones" };
export async function health() {
  const { once } = server();
  const pc = once.publicClient;
  let rpcOk = true, chainId: number | null = null, latestBlock: bigint | null = null;
  try { [chainId, latestBlock] = await Promise.all([pc.getChainId(), pc.getBlockNumber()]); } catch { rpcOk = false; }
  const entries = Object.entries(once.addresses as unknown as Record<string, string | undefined>).filter(([, a]) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a!));
  const contracts = await Promise.all(entries.map(async ([k, address]) => {
    let hasCode: boolean | null = null;
    if (rpcOk) { try { const c = await pc.getCode({ address: address as `0x${string}` }); hasCode = !!c && c !== "0x"; } catch { hasCode = null; } }
    return { name: NAMES[k] ?? k, address, hasCode };
  }));
  return { chainId, latestBlock, rpcOk, contracts, time: new Date().toISOString() };
}
export async function GET() {
  const h = await health();
  return json(h, h.rpcOk ? 200 : 502);
}
