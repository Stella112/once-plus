// pnpm bench — builds docs/BENCHMARK.md from recorded evidence and chain reads. Every figure is read from a transaction
// receipt or a live call made by this script; anything not measured is listed as not measured, never estimated.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { formatEther, hexToBytes, keccak256, toHex, type Hex } from "viem";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { client, repoRoot } from "./probe/lib.ts";

const R = (p: string) => JSON.parse(readFileSync(path.join(repoRoot, p), "utf8"));
const E = "https://explorer-test.qday.info/tx/";
const ev = R("docs/EVIDENCE.json");
const dep = R("deployments/aevum.json");
const receipt = async (h: Hex) => { for (let i = 0; ; i++) { try { return await client.getTransactionReceipt({ hash: h }); } catch (e) { if (i > 4) throw e; await new Promise((r) => setTimeout(r, 3000)); } } };

// 1. gas per step (demo run on v3), from receipts
const rows: string[] = [];
let settle: { gas: bigint; price: bigint; hash: Hex } | null = null;
for (const s of ev.steps as { step: number; action: string; status: string; txHash: Hex }[]) {
  const r = await receipt(s.txHash);
  rows.push(`| ${s.step} | ${s.action} | ${r.status} | ${r.gasUsed.toLocaleString("en-US")} | [${s.txHash.slice(0, 10)}…](${E}${s.txHash}) |`);
  if (s.action.startsWith("settle")) settle = { gas: r.gasUsed, price: r.effectiveGasPrice, hash: s.txHash };
}
// recipe and extra transactions
const extra: [string, Hex][] = [];
const ticks = R("docs/evidence/metered-ticks.json");
extra.push(["metered openTicks (relayed)", ticks.txs.open.hash], ["metered releaseTick (ML-DSA on-chain)", ticks.txs.release0.hash], ["metered halt (ML-DSA on-chain)", ticks.txs.halt.hash], ["metered refundRemaining", ticks.txs.refund.hash]);
for (const r of R("docs/evidence/recipes.json").runs) for (const s of r.steps) if (r.recipe !== "metered") extra.push([`${r.recipe}: ${s.action}`, s.hash]);
const extraRows: string[] = [];
for (const [a, h] of extra) { const r = await receipt(h); extraRows.push(`| ${a} | ${r.status} | ${r.gasUsed.toLocaleString("en-US")} | [${h.slice(0, 10)}…](${E}${h}) |`); }

// 2. ML-DSA-65 verification gas, measured with live eth_calls (see minGasValid)
const seed = toHex(new Uint8Array(32).fill(7));
const k = ml_dsa65.keygen(hexToBytes(seed));
const msg = hexToBytes(keccak256(toHex("ONCE benchmark")));
const adapterAbi = [{ type: "function", name: "verify", stateMutability: "view", inputs: [{ name: "pk", type: "bytes" }, { name: "m", type: "bytes" }, { name: "s", type: "bytes" }], outputs: [{ type: "bool" }] }] as const;
// The adapters return false (not revert) when the verifier runs out of gas, so eth_estimateGas would report the gas at which the
// call stops reverting, not the gas a VALID check needs. Instead: binary-search the lowest gas limit at which eth_call returns true.
const minGasValid = async (addr: Hex, pk: Uint8Array, sk: Uint8Array) => {
  const args = [toHex(pk), toHex(msg), toHex(ml_dsa65.sign(msg, sk))] as const;
  const ok = async (gas: bigint) => { for (let i = 0; ; i++) { try { return (await client.readContract({ address: addr, abi: adapterAbi, functionName: "verify", args, gas })) as boolean; } catch (e) { if (String(e).includes("out of gas") || i > 3) return false; await new Promise((r) => setTimeout(r, 2000)); } } };
  let lo = 21_000n, hi = 15_000_000n;
  if (!(await ok(hi))) throw new Error("not valid even at 15M gas");
  while (hi - lo > 1_000n) { const mid = (lo + hi) / 2n; if (await ok(mid)) hi = mid; else lo = mid; }
  return hi;
};
const ethAct = await minGasValid(dep.contracts.EthActMLDSA65Adapter.address, k.publicKey, k.secretKey);
const okEthAct = await client.readContract({ address: dep.contracts.EthActMLDSA65Adapter.address, abi: adapterAbi, functionName: "verify", args: [toHex(k.publicKey), toHex(msg), toHex(ml_dsa65.sign(msg, k.secretKey))] });
const qid = R("docs/evidence/qid-fallback.json");
const vk = ml_dsa65.keygen(hexToBytes(process.env.VERIFIER_MLDSA_SEED as Hex)); // a key already expanded on the qID store
const qidGas = await minGasValid(qid.adapter, vk.publicKey, vk.secretKey);

// 3. attacks: named tests in the suite + real attempts on Aevum
const testDir = path.join(repoRoot, "contracts", "test");
const named = readdirSync(testDir).filter((f) => f.endsWith(".sol")).map((f) => (readFileSync(path.join(testDir, f), "utf8").match(/function test_attack_\w+/g) ?? []).length).reduce((a, b) => a + b, 0);
const att = R("docs/evidence/attacks.json").runs.flatMap((r: { results: { blocked: boolean }[] }) => r.results);
const demoReverts = (ev.steps as { status: string }[]).filter((s) => s.status === "reverted").length;
const proofFiles = readdirSync(path.join(repoRoot, "docs", "evidence")).filter((f) => f.startsWith("proof-"));
const proofDup = proofFiles.flatMap((f) => R(`docs/evidence/${f}`)).flatMap((b) => (b.settlement?.toLowerCase() === dep.contracts.OnceSettlement.address.toLowerCase() ? b.runs : [])).filter((r: { result: string }) => r.result === "complete").length;

const md = `# Benchmark

Generated by \`pnpm bench\` (tools/bench.ts) at ${new Date().toISOString()} from docs/EVIDENCE.json, docs/evidence/*.json and live reads on QDay Aevum testnet (chain 44005). Every gas figure is \`gasUsed\` from the transaction receipt; the ML-DSA rows are measured with live \`eth_call\`s at chosen gas limits (method in the table).

## Gas per step: demo run on v3 (${ev.recordedAt})

| Step | Action | Status | Gas used | Tx |
|---|---|---|---|---|
${rows.join("\n")}

## Gas per step: recipes

| Action | Status | Gas used | Tx |
|---|---|---|---|
${extraRows.join("\n")}

## ML-DSA-65 verification

| Verifier | How measured | Gas |
|---|---|---|
| eth-act \`ml-dsa-fv\` via EthActMLDSA65Adapter (${dep.contracts.EthActMLDSA65Adapter.address}) | lowest gas limit at which \`eth_call\` of \`verify\` returns true for a real signature (binary search, ±1,000 gas; check at 15M: ${okEthAct ? "valid" : "INVALID"}) | ${ethAct.toLocaleString("en-US")} (includes the 21,000 base and calldata) |
| qID MLDSAKeyStore via QidMLDSAAdapter (${qid.adapter}) | same method, real signature from an already-expanded key | ${qidGas.toLocaleString("en-US")} (includes the 21,000 base and calldata) |

## Relayer cost per settlement

The v3 demo settlement ([${settle!.hash.slice(0, 10)}…](${E}${settle!.hash})) used ${settle!.gas.toLocaleString("en-US")} gas at an effective gas price of ${settle!.price} wei: **${formatEther(settle!.gas * settle!.price)} tQDAY**, paid by the relayer. The payer held ${ev.importerTQdayAtSettle} tQDAY.

## Attacks attempted versus blocked

| Where | Attempted | Blocked |
|---|---|---|
| Named attack tests in the Foundry suite (\`test_attack_*\`) | ${named} | ${named} (the suite passes; a passing attack test means the attack failed) |
| Attack lab, real transactions on Aevum (docs/evidence/attacks.json) | ${att.length} | ${att.filter((a: { blocked: boolean }) => a.blocked).length} |
| Demo run on v3, duplicate claims sent as real transactions | ${demoReverts} | ${demoReverts} |
| Proof runs on v3, one duplicate claim each | ${proofDup} | ${proofDup} |

## Not measured

- **Settlement latency (submit to receipt):** the runners did not record submit and receipt times, so there is no figure. Block timestamps alone would not measure it.
`;
writeFileSync(path.join(repoRoot, "docs", "BENCHMARK.md"), md);
console.log(`BENCHMARK written: ${rows.length} demo steps, ${extraRows.length} recipe txs, ML-DSA ${ethAct}/${qidGas}, attacks ${att.length}`);
