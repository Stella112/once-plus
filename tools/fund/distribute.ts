// Tops up the demo wallets from DEPLOYER on Aevum testnet.
//   pnpm fund:plan   -> prints the transfers only (default, sends nothing)
//   pnpm fund:send   -> sends them (legacy txs) and prints tx hashes
import { createWalletClient, formatEther, formatUnits, http, parseAbi, parseEther, parseUnits, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ADDR, RPC_URL, aevum, client } from "../probe/lib.ts";

// ADR-010 targets (sized for 1 gwei gas; ML-DSA txs ~4.3M gas = 0.0043 tQDAY)
const TARGETS: Record<string, { gas: string; usd: string }> = {
  CARRIER_PK: { gas: "0.10", usd: "0" },
  EXPORTER_PK: { gas: "0.05", usd: "0" },
  EXPORTER_NEW_PK: { gas: "0.03", usd: "0" },
  LENDER_A_PK: { gas: "0.03", usd: "0.4" },
  LENDER_B_PK: { gas: "0.03", usd: "0.2" },
  LENDER_C_PK: { gas: "0.03", usd: "0.1" },
  IMPORTER_PK: { gas: "0.05", usd: "1.5" },
  ROUTE_APPROVER_PK: { gas: "0.03", usd: "0" },
  RELAYER_PK: { gas: "0.10", usd: "0" },
};
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)"]);
const send = process.argv.includes("--send");
const deployer = privateKeyToAccount(process.env.DEPLOYER_PK as Hex);
const wallet = createWalletClient({ account: deployer, chain: aevum, transport: http(RPC_URL) });
const gasPrice = await client.getGasPrice();

const plan: { name: string; to: Hex; kind: "tQDAY" | "tUSD8"; amount: bigint }[] = [];
for (const [name, t] of Object.entries(TARGETS)) {
  const to = privateKeyToAccount(process.env[name] as Hex).address;
  const [g, u] = await Promise.all([
    client.getBalance({ address: to }),
    client.readContract({ address: ADDR.tUSD8, abi: erc20, functionName: "balanceOf", args: [to] }),
  ]);
  const needG = parseEther(t.gas) - g, needU = parseUnits(t.usd, 6) - u;
  if (needG > 0n) plan.push({ name, to, kind: "tQDAY", amount: needG });
  if (needU > 0n) plan.push({ name, to, kind: "tUSD8", amount: needU });
}
const [dg, du] = await Promise.all([
  client.getBalance({ address: deployer.address }),
  client.readContract({ address: ADDR.tUSD8, abi: erc20, functionName: "balanceOf", args: [deployer.address] }),
]);
const outG = plan.filter((p) => p.kind === "tQDAY").reduce((a, p) => a + p.amount, 0n);
const outU = plan.filter((p) => p.kind === "tUSD8").reduce((a, p) => a + p.amount, 0n);
console.log(`DEPLOYER ${deployer.address}: ${formatEther(dg)} tQDAY, ${formatUnits(du, 6)} tUSD8; gasPrice ${gasPrice} wei`);
for (const p of plan) console.log(`  ${p.kind.padEnd(5)} ${(p.kind === "tQDAY" ? formatEther(p.amount) : formatUnits(p.amount, 6)).padStart(6)} -> ${p.name.padEnd(18)} ${p.to}`);
console.log(`TOTAL out: ${formatEther(outG)} tQDAY, ${formatUnits(outU, 6)} tUSD8 · deployer keeps ~${formatEther(dg - outG)} tQDAY, ${formatUnits(du - outU, 6)} tUSD8`);
if (outG >= dg || outU > du) { console.error("INSUFFICIENT deployer balance"); process.exit(1); }
if (!send) { console.log("\nPlan only. Run `pnpm fund:send` to execute."); process.exit(0); }

for (const p of plan) {
  const hash = p.kind === "tQDAY"
    ? await wallet.sendTransaction({ to: p.to, value: p.amount, type: "legacy", gasPrice })
    : await wallet.writeContract({ address: ADDR.tUSD8, abi: erc20, functionName: "transfer", args: [p.to, p.amount], type: "legacy", gasPrice });
  const rc = await client.waitForTransactionReceipt({ hash });
  console.log(`${rc.status.toUpperCase()} ${p.kind} -> ${p.name} ${hash}`);
  if (rc.status !== "success") process.exit(1);
}
