// Server-only ONCE context. Holds RELAYER_PK (gas only) — never user spending keys. Never imported by client code.
import "server-only";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import path from "node:path";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { addressesFromDeployment, aevumTestnet, createOnce, pqSignerFromSeed, type DeploymentFile, type PqSigner } from "@once/sdk";

// ONCE_REPO_ROOT lets a host (Vercel) point at the bundled repo files; default: the monorepo root above apps/web.
const repoRoot = process.env.ONCE_REPO_ROOT ?? path.resolve(process.cwd(), "..", "..");
const network = process.env.ONCE_NETWORK === "local" ? "local" : "aevum";
const rpcUrl = network === "local" ? (process.env.ONCE_LOCAL_RPC_URL ?? "http://127.0.0.1:8545") : (process.env.AEVUM_RPC_URL ?? "https://rpc-test.qday.info");

/**
 * Server secrets, by name only: RELAYER_PK (gas), ATTESTOR_MLDSA_SEED (receipt attestations), LLM_API_KEY (optional BL reading).
 * Process env wins (used by the local-fork e2e); otherwise these two names are read from the repo-root .env.
 * No other value from .env is loaded into this process.
 */
export function serverSecret(name: "RELAYER_PK" | "ATTESTOR_MLDSA_SEED" | "LLM_API_KEY" | "TWILIO_AUTH_TOKEN"): string | undefined {
  if (process.env[name]) return process.env[name];
  if (network !== "aevum") return undefined;
  const f = path.join(repoRoot, ".env");
  return existsSync(f) ? parse(readFileSync(f))[name] || undefined : undefined;
}

let ctx: ReturnType<typeof build> | undefined;
function build() {
  const deployment = JSON.parse(readFileSync(path.join(repoRoot, "deployments", `${network}.json`), "utf8")) as DeploymentFile;
  const publicClient = createPublicClient({ chain: aevumTestnet, transport: http(rpcUrl) });
  const pk = serverSecret("RELAYER_PK") as Hex | undefined;
  const as = serverSecret("ATTESTOR_MLDSA_SEED") as Hex | undefined;
  const attestor: PqSigner | null = as ? pqSignerFromSeed(as) : null;
  const relayer = pk ? createWalletClient({ account: privateKeyToAccount(pk), chain: aevumTestnet, transport: http(rpcUrl) }) : undefined;
  const once = createOnce({ chainId: deployment.chainId, publicClient: publicClient as never, addresses: addressesFromDeployment(deployment), startBlock: BigInt(deployment.startBlock), wallet: relayer });
  return { network, deployment, once, relayerAddress: relayer?.account.address ?? null, attestor, repoRoot };
}
export const server = () => (ctx ??= build());
