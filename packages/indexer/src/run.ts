// Long-running indexer. Env: ONCE_NETWORK=aevum|local, ONCE_RPC_URL (local), ONCE_WEBHOOK_URLS (comma list),
// INDEXER_MLDSA_SEED (falls back to ATTESTOR_MLDSA_SEED; both read by name only from the repo .env), ONCE_POLL_SECONDS.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";
import { createPublicClient, http, type Hex } from "viem";
import { addressesFromDeployment, aevumTestnet, pqSignerFromSeed, type DeploymentFile } from "@once/sdk";
import { Indexer } from "./indexer.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const network = process.env.ONCE_NETWORK === "local" ? "local" : "aevum";
const envFile = path.join(root, ".env");
const fromEnv = (n: string) => process.env[n] || (existsSync(envFile) ? parse(readFileSync(envFile))[n] : undefined) || undefined;
const seed = (fromEnv("INDEXER_MLDSA_SEED") ?? fromEnv("ATTESTOR_MLDSA_SEED")) as Hex | undefined;
if (!seed) throw new Error("INDEXER_MLDSA_SEED (or ATTESTOR_MLDSA_SEED) is required to sign webhooks");
const dep = JSON.parse(readFileSync(path.join(root, "deployments", `${network}.json`), "utf8")) as DeploymentFile;
const rpc = network === "local" ? (process.env.ONCE_RPC_URL ?? "http://127.0.0.1:8545") : "https://rpc-test.qday.info";
const signer = pqSignerFromSeed(seed);
const ix = new Indexer({
  publicClient: createPublicClient({ chain: aevumTestnet, transport: http(rpc) }) as never, chainId: dep.chainId,
  addresses: addressesFromDeployment(dep), startBlock: BigInt(dep.startBlock), signer,
  webhookUrls: (process.env.ONCE_WEBHOOK_URLS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  statePath: path.join(root, "data", "indexer", `state-${network}.json`), log: (s) => console.log(s),
});
console.log(`once-indexer ${network}: signing key hash ${signer.publicKeyHash}, ${ix.state.cursor} → head, webhooks: ${process.env.ONCE_WEBHOOK_URLS ?? "(none)"}`);
for (;;) {
  try {
    const ev = await ix.pollOnce();
    for (const e of ev) console.log(`${e.type} ${e.txHash} block ${e.blockNumber}`);
  } catch (e) { console.log("poll error", (e as Error).message.split("\n")[0]); }
  await new Promise((r) => setTimeout(r, Number(process.env.ONCE_POLL_SECONDS ?? 15) * 1000));
}
