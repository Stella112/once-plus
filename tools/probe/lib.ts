// Shared helpers for the T0 platform probes. Read-only RPC calls only.
import { createPublicClient, http, type Hex } from "viem";
import { config as loadEnv } from "dotenv";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, "..", "..");
loadEnv({ path: path.join(repoRoot, ".env"), quiet: true });

export const RPC_URL = process.env.AEVUM_RPC_URL || "https://rpc-test.qday.info";
export const BUNDLER_URL = "https://bundler.qday.info";

export const aevum = {
  id: 44005,
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

export const client = createPublicClient({ chain: aevum, transport: http(RPC_URL, { timeout: 60_000 }) });

export const ADDR = {
  tUSD8: "0x456569838f1d43009A91ebA4263147Afd7233483",
  mldsaVerifier: "0x3066c6fff86d50FcEC743A6CD9f363e710919919",
  erc8004Registry: "0xF45E7f39Caba1d2055f613970575a7e7069636Be",
  // Canonical ERC-4337 EntryPoint v0.7 deployment address (eth-infinitism).
  entryPointV07: "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
} as const;

export type Status = "PASS" | "FAIL" | "SKIP" | "WARN";
export interface ProbeResult {
  id: string;
  title: string;
  status: Status;
  facts: Record<string, unknown>;
  notes: string[];
}

/** Raw JSON-RPC call (for non-standard methods such as zkevm_*). */
export async function rpc(url: string, method: string, params: unknown[] = []): Promise<{ result?: unknown; error?: unknown }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { error: { httpStatus: res.status, body: text.slice(0, 300) } };
  }
}

export const short = (h: Hex | string, n = 10) => (h.length > 2 * n + 2 ? `${h.slice(0, n + 2)}…${h.slice(-n)}` : h);
