// pnpm deploy:sim   -> simulate Deploy.s.sol against Aevum (no broadcast)
// pnpm deploy:aevum -> broadcast, then write deployments/aevum.json
// Keys are passed to forge via environment only; nothing secret is printed.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { hexToBytes, keccak256, type Hex } from "viem";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { RPC_URL, client, repoRoot } from "../probe/lib.ts";

const broadcast = process.argv.includes("--broadcast");
const pkHash = (v: string) => {
  const s = process.env[v]!;
  return keccak256(ml_dsa65.keygen(hexToBytes((s.startsWith("0x") ? s : `0x${s}`) as Hex)).publicKey);
};
const gasPrice = (await client.getGasPrice()).toString();
const env = {
  ...process.env,
  CARRIER_MLDSA_PK_HASH: pkHash("CARRIER_MLDSA_SEED"),
  RECOVERY_MLDSA_PK_HASH: pkHash("RECOVERY_MLDSA_SEED"),
  VERIFIER_MLDSA_PK_HASH: pkHash("VERIFIER_MLDSA_SEED"),
};
console.log(`gas price ${gasPrice} wei; carrier pkHash ${env.CARRIER_MLDSA_PK_HASH}`);
const contracts = path.join(repoRoot, "contracts");
const args = ["script", "script/Deploy.s.sol:Deploy", "--rpc-url", RPC_URL, "--legacy", "--slow", "--with-gas-price", gasPrice];
if (broadcast) args.push("--broadcast");
const r = spawnSync("forge", args, { cwd: contracts, env, stdio: "inherit" });
if (r.status !== 0) process.exit(r.status ?? 1);
if (!broadcast) process.exit(0);

// FOUNDRY_BROADCAST lets the local-fork harness keep its broadcast files away from the real Aevum record.
const bdir = process.env.FOUNDRY_BROADCAST ?? "broadcast";
const run = JSON.parse(readFileSync(path.join(contracts, bdir, "Deploy.s.sol", "44005", "run-latest.json"), "utf8"));
const contractsOut: Record<string, { address: string; tx: string; block: number }> = {};
for (const tx of run.transactions) {
  if (tx.transactionType !== "CREATE") continue;
  const rc = run.receipts.find((x: { transactionHash: string }) => x.transactionHash === tx.hash);
  contractsOut[tx.contractName] = { address: tx.contractAddress, tx: tx.hash, block: Number(rc.blockNumber) };
}
const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
const out = {
  chainId: 44005,
  deployedAt: new Date().toISOString(),
  commit,
  gasPriceWei: gasPrice,
  startBlock: Math.min(...Object.values(contractsOut).map((c) => c.block)),
  tUSD8: "0x456569838f1d43009A91ebA4263147Afd7233483",
  mldsaVerifier: "0x3066c6fff86d50FcEC743A6CD9f363e710919919",
  carrierId: keccak256(new TextEncoder().encode("ONCE-DEMO-CARRIER")),
  exporterIdentity: keccak256(new TextEncoder().encode("ONCE-DEMO-EXPORTER")),
  contracts: contractsOut,
  allTxs: run.transactions.map((t: { hash: string; function?: string; contractName?: string }) => ({ hash: t.hash, what: t.function ?? `create ${t.contractName}` })),
};
mkdirSync(path.join(repoRoot, "deployments"), { recursive: true });
const outFile = process.env.DEPLOY_OUT ?? "aevum.json";
writeFileSync(path.join(repoRoot, "deployments", outFile), JSON.stringify(out, null, 2) + "\n");
if (!process.env.DEPLOY_QUIET) console.log(JSON.stringify(out, null, 2));
