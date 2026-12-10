// pnpm --filter @once/tools exec tsx qid/register.ts
// Registers ONCE's three ML-DSA-65 public keys (carrier, recovery, milestone verifier) on the qID-team MLDSAKeyStore
// (MIT, github.com/MendeMatthias/qid-aevum-agent-limits) and expands all 6 rows of each, paid by the deployer. Deploys
// QidMLDSAAdapter, then checks through it that a real verifier signature is valid and a tampered one is not.
// Writes docs/evidence/qid-fallback.json. Only public keys are sent; seeds stay in .env.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createWalletClient, formatEther, hexToBytes, http, keccak256, toHex, type Abi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { RPC_URL, aevum, client, repoRoot } from "../probe/lib.ts";

const STORE = "0x44f5597c0a0aa0d9a7636be97039948d03f76065" as Hex;
const MAX_SPEND = 0.2; // tQDAY: abort before sending if the estimate is above this
const storeAbi = [
  { type: "function", name: "registerKey", stateMutability: "nonpayable", inputs: [{ name: "pk", type: "bytes" }], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "expandRow", stateMutability: "nonpayable", inputs: [{ name: "keyId", type: "bytes32" }, { name: "r", type: "uint256" }], outputs: [] },
  { type: "function", name: "keyInfo", stateMutability: "view", inputs: [{ name: "keyId", type: "bytes32" }], outputs: [{ type: "uint8" }, { type: "uint8" }, { type: "uint256" }, { type: "bool" }, { type: "address" }] },
] as const;
const art = JSON.parse(readFileSync(path.join(repoRoot, "contracts", "out", "QidMLDSAAdapter.sol", "QidMLDSAAdapter.json"), "utf8"));
const deployer = privateKeyToAccount(process.env.DEPLOYER_PK as Hex);
const w = createWalletClient({ account: deployer, chain: aevum, transport: http(RPC_URL, { timeout: 120_000 }) });
const gasPrice = await client.getGasPrice();
const keys = Object.fromEntries((["CARRIER", "RECOVERY", "VERIFIER"] as const).map((n) => [n.toLowerCase(), ml_dsa65.keygen(hexToBytes(process.env[`${n}_MLDSA_SEED`] as Hex))]));
const info = (id: Hex) => client.readContract({ address: STORE, abi: storeAbi, functionName: "keyInfo", args: [id] });

const send = async (label: string, req: Parameters<typeof w.writeContract>[0] | { deploy: true }) => {
  for (let a = 1; ; a++) {
    try {
      const hash = "deploy" in req
        ? await w.deployContract({ abi: art.abi as Abi, bytecode: art.bytecode.object as Hex, args: [STORE], gasPrice, type: "legacy" })
        : await w.writeContract({ ...req, gasPrice, type: "legacy" } as never);
      const r = await client.waitForTransactionReceipt({ hash, timeout: 300_000 });
      if (r.status !== "success") throw new Error(`${label} reverted ${hash}`);
      console.log(`${label}: ${hash} gas ${r.gasUsed}`);
      return { label, txHash: hash, gasUsed: r.gasUsed.toString(), contractAddress: r.contractAddress ?? undefined };
    } catch (e) { if (a >= 3 || String(e).includes("reverted")) throw e; console.log(`${label} retry ${a}: ${String((e as Error).message).split("\n")[0]}`); await new Promise((r) => setTimeout(r, 5000)); }
  }
};

// Plan and estimate
const before = await client.getBalance({ address: deployer.address });
const plan: { name: string; pk: Hex; id: Hex; register: boolean; rows: number[] }[] = [];
for (const [name, k] of Object.entries(keys)) {
  const pk = toHex(k.publicKey), id = keccak256(pk);
  const [, rowsDone, rowCount, ready] = await info(id);
  plan.push({ name, pk, id, register: rowCount === 0n, rows: ready ? [] : Array.from({ length: 6 }, (_, i) => i).filter((i) => (rowsDone >> i & 1) === 0) }); // rowsDone is a bitmask
}
const est = plan.reduce((g, p) => g + (p.register ? 550_000 : 0) + p.rows.length * 4_800_000, 600_000) * 1.25;
const estCost = Number(formatEther(BigInt(Math.round(est)) * gasPrice));
console.log(`deployer ${formatEther(before)} tQDAY; gasPrice ${gasPrice}; estimated ${est.toFixed(0)} gas = ${estCost.toFixed(4)} tQDAY`);
if (estCost > MAX_SPEND) throw new Error(`estimate ${estCost} tQDAY above the ${MAX_SPEND} limit; stopping`);

const txs = [];
for (const p of plan) {
  if (p.register) txs.push(await send(`register ${p.name}`, { address: STORE, abi: storeAbi, functionName: "registerKey", args: [p.pk], gas: 1_500_000n, account: deployer, chain: aevum }));
  for (const r of p.rows) {
    const [, done, , ready] = await info(p.id as Hex);
    if (ready || (done >> r & 1) === 1) continue;
    txs.push(await send(`expand ${p.name} row ${r}`, { address: STORE, abi: storeAbi, functionName: "expandRow", args: [p.id, BigInt(r)], gas: 9_000_000n, account: deployer, chain: aevum }));
  }
  const [, , , ready] = await info(p.id as Hex);
  console.log(`${p.name} keyId ${p.id} ready=${ready}`);
}
// QID_ADAPTER reuses an adapter already deployed by an earlier run.
const dep = process.env.QID_ADAPTER ? null : await send("deploy QidMLDSAAdapter", { deploy: true });
if (dep) txs.push(dep);
const adapter = (process.env.QID_ADAPTER ?? dep!.contractAddress) as Hex;

// Real check through the adapter (eth_call): verifier key signs a 32-byte digest.
const msg = hexToBytes(keccak256(toHex("ONCE qID fallback check")));
const sig = ml_dsa65.sign(msg, keys.verifier.secretKey);
const bad = sig.slice(); bad[10] ^= 1;
const v = (s: Uint8Array) => client.readContract({ address: adapter, abi: art.abi as Abi, functionName: "verify", args: [toHex(keys.verifier.publicKey), toHex(msg), toHex(s)], gas: 20_000_000n }) as Promise<boolean>;
const [okValid, okBad] = [await v(sig), await v(bad)];
const after = await client.getBalance({ address: deployer.address });
console.log(`adapter ${adapter}: valid=${okValid} tampered=${okBad}; spent ${formatEther(before - after)} tQDAY`);
const readiness = await Promise.all(plan.map(async (p) => ({ name: p.name, keyId: p.id, ready: (await info(p.id as Hex))[3] })));
writeFileSync(path.join(repoRoot, "docs", "evidence", "qid-fallback.json"), JSON.stringify({ store: STORE, adapter, keys: readiness, txs, check: { validSignature: okValid, tamperedSignature: okBad }, spentTQday: formatEther(before - after), at: new Date().toISOString() }, null, 2));
if (!okValid || okBad) { console.log("QID FALLBACK FAIL"); process.exit(1); }
console.log("QID FALLBACK PASS");
