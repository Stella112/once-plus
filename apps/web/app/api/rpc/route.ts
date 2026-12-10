// Same-origin JSON-RPC proxy for the dashboard. Method allowlist: no anvil_*/debug_*/admin methods, no batching.
import { fail, rateLimit } from "@/lib/http";
export const dynamic = "force-dynamic";
const ALLOWED = new Set([
  "eth_chainId", "net_version", "eth_blockNumber", "eth_getBlockByNumber", "eth_getBlockByHash", "eth_call", "eth_estimateGas",
  "eth_gasPrice", "eth_maxPriorityFeePerGas", "eth_feeHistory", "eth_getTransactionCount", "eth_getTransactionByHash",
  "eth_getTransactionReceipt", "eth_sendRawTransaction", "eth_getLogs", "eth_getCode", "eth_getBalance",
  "zkevm_batchNumberByBlockNumber", "zkevm_virtualBatchNumber", "zkevm_verifiedBatchNumber",
]);
const upstream = () => process.env.ONCE_NETWORK === "local" ? (process.env.ONCE_LOCAL_RPC_URL ?? "http://127.0.0.1:8545") : (process.env.AEVUM_RPC_URL ?? "https://rpc-test.qday.info");

export async function POST(req: Request) {
  const limited = rateLimit(req, "rpc", 3000);
  if (limited) return limited;
  let body: { jsonrpc?: string; id?: unknown; method?: unknown; params?: unknown };
  try { body = await req.json(); } catch { return fail(400, "body must be JSON"); }
  if (Array.isArray(body) || typeof body.method !== "string" || !ALLOWED.has(body.method)) return fail(403, "method not allowed");
  const r = await fetch(upstream(), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: body.id ?? 1, method: body.method, params: Array.isArray(body.params) ? body.params : [] }),
  });
  return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
}
