// Server-only ONCE context. Holds RELAYER_PK (gas only) — never user spending keys. Never imported by client code.
import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { addressesFromDeployment, aevumTestnet, createOnce, type DeploymentFile } from "@once/sdk";

const repoRoot = path.resolve(process.cwd(), "..", "..");
const network = process.env.ONCE_NETWORK === "local" ? "local" : "aevum";
const rpcUrl = network === "local" ? (process.env.ONCE_LOCAL_RPC_URL ?? "http://127.0.0.1:8545") : (process.env.AEVUM_RPC_URL ?? "https://rpc-test.qday.info");

let ctx: ReturnType<typeof build> | undefined;
function build() {
  const deployment = JSON.parse(readFileSync(path.join(repoRoot, "deployments", `${network}.json`), "utf8")) as DeploymentFile;
  const publicClient = createPublicClient({ chain: aevumTestnet, transport: http(rpcUrl) });
  const pk = process.env.RELAYER_PK as Hex | undefined;
  const relayer = pk ? createWalletClient({ account: privateKeyToAccount(pk), chain: aevumTestnet, transport: http(rpcUrl) }) : undefined;
  const once = createOnce({ chainId: deployment.chainId, publicClient: publicClient as never, addresses: addressesFromDeployment(deployment), startBlock: BigInt(deployment.startBlock), wallet: relayer });
  return { network, deployment, once, relayerAddress: relayer?.account.address ?? null };
}
export const server = () => (ctx ??= build());
