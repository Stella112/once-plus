// pnpm --filter @once/tools exec tsx metered/ticks.ts — verified-tick mode on Aevum (the description's worked example).
// The importer (0 tQDAY) signs ONE authorization for 5 ticks × 0.010000 tUSD8; the relayer opens it. The verifier
// ML-DSA-signs ticks 0 and 1 (checked on-chain) and fails tick 2; anyone then refunds the rest.
// Expected: seller 0.019800, fee 0.000200, payer net −0.020000 (paid 0.050000, refunded 0.030000).
import { readFileSync, appendFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createWalletClient, formatUnits, hexToBytes, http, keccak256, parseSignature, stringToHex, toHex, type Abi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ADDR, RPC_URL, aevum, client, repoRoot } from "../probe/lib.ts";

const E = "https://explorer-test.qday.info";
const dep = JSON.parse(readFileSync(path.join(repoRoot, "deployments", "aevum.json"), "utf8"));
const abi = JSON.parse(readFileSync(path.join(repoRoot, "contracts", "out", "OnceMetered.sol", "OnceMetered.json"), "utf8")).abi as Abi;
const C = { address: dep.contracts.OnceMetered.address as Hex, abi };
const erc20 = [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] }] as const;
const idAbi = [{ type: "function", name: "payoutOf", stateMutability: "view", inputs: [{ name: "id", type: "bytes32" }], outputs: [{ type: "address" }] }] as const;
const acct = (v: string) => privateKeyToAccount(process.env[v] as Hex);
const importer = acct("IMPORTER_PK"), relayer = acct("RELAYER_PK"), deployer = acct("DEPLOYER_PK");
const verifier = ml_dsa65.keygen(hexToBytes(process.env.VERIFIER_MLDSA_SEED as Hex));
const vpk = toHex(verifier.publicKey);
const gasPrice = await client.getGasPrice();
const w = createWalletClient({ account: relayer, chain: aevum, transport: http(RPC_URL, { timeout: 120_000 }) });
const bal = (a: Hex) => client.readContract({ address: ADDR.tUSD8 as Hex, abi: erc20, functionName: "balanceOf", args: [a] });
const sellerId = dep.exporterIdentity as Hex;
const seller = await client.readContract({ address: dep.contracts.PaymentIdentity.address, abi: idAbi, functionName: "payoutOf", args: [sellerId] });
const fee = (dep.feeReserve ?? deployer.address) as Hex;
const L = (h: Hex) => `[${h.slice(0, 10)}…](${E}/tx/${h})`;

const send = async (functionName: string, args: unknown[], gas: bigint) => {
  const hash = await w.writeContract({ ...C, functionName, args, gas, gasPrice, type: "legacy" } as never);
  const r = await client.waitForTransactionReceipt({ hash, timeout: 300_000 });
  console.log(`${functionName} ${r.status} gas ${r.gasUsed} ${E}/tx/${hash}`);
  if (r.status !== "success") throw new Error(`${functionName} reverted`);
  return { hash, gasUsed: r.gasUsed.toString() };
};

const id = keccak256(stringToHex(`TICKS-${Date.now()}`));
const TICK = 10_000n, N = 5, PER = 1800n, pkHash = keccak256(vpk);
const nonce = (await client.readContract({ ...C, functionName: "tickAuthorizationNonce", args: [id, importer.address, sellerId, TICK, N, PER, pkHash] })) as Hex;
const validBefore = BigInt(Math.floor(Date.now() / 1000) + 3600);
const sig = await importer.signTypedData({
  domain: { name: "tUSD8", version: "2", chainId: 44005, verifyingContract: ADDR.tUSD8 as Hex },
  types: { ReceiveWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
  primaryType: "ReceiveWithAuthorization",
  message: { from: importer.address, to: C.address, value: TICK * BigInt(N), validAfter: 0n, validBefore, nonce },
});
const { v, r, s } = parseSignature(sig);
const watch = { seller, fee, payer: importer.address } as Record<string, Hex>;
const before: Record<string, bigint> = {};
for (const [k, a] of Object.entries(watch)) before[k] = await bal(a);
const g0 = await client.getBalance({ address: importer.address });

const txs: Record<string, { hash: Hex; gasUsed: string }> = {};
txs.open = await send("openTicks", [id, importer.address, sellerId, TICK, N, PER, pkHash, { validAfter: 0n, validBefore, v: Number(v), r, s }], 600_000n);
const signTick = async (fn: "tickDigest" | "tickFailDigest", i: number) => {
  const sigDeadline = BigInt(Math.floor(Date.now() / 1000) + 1200);
  const digest = (await client.readContract({ ...C, functionName: fn, args: [id, i, sigDeadline] })) as Hex;
  return { sigDeadline, sig: toHex(ml_dsa65.sign(hexToBytes(digest), verifier.secretKey)) };
};
for (const i of [0, 1]) { const t = await signTick("tickDigest", i); txs[`release${i}`] = await send("releaseTick", [id, i, t.sigDeadline, vpk, t.sig], 6_000_000n); }
{ const t = await signTick("tickFailDigest", 2); txs.halt = await send("halt", [id, 2, t.sigDeadline, vpk, t.sig], 6_000_000n); }
txs.refund = await send("refundRemaining", [id], 300_000n);

const deltas: Record<string, string> = {};
for (const [k, a] of Object.entries(watch)) deltas[k] = formatUnits((await bal(a)) - before[k], 6);
const ok = deltas.seller === "0.0198" && deltas.fee === "0.0002" && deltas.payer === "-0.02" && g0 === 0n;
console.log(deltas, ok ? "TICKS PASS" : "TICKS CHECK");
writeFileSync(path.join(repoRoot, "docs", "evidence", "metered-ticks.json"), JSON.stringify({ contract: C.address, id, ticks: N, tickAmount: TICK.toString(), payerTQday: g0.toString(), txs, deltas, ok, at: new Date().toISOString() }, null, 2));
appendFileSync(path.join(repoRoot, "docs", "EVIDENCE.md"), `\n## T6.5: verified-tick session (${new Date().toISOString()}, \`tools/metered/ticks.ts\`)\n\nOnceMetered [${C.address}](${E}/address/${C.address}) · session \`${id}\` · 5 ticks × 0.010000 tUSD8 · payer holds ${g0} tQDAY; the relayer submitted everything.\n\n- open ${L(txs.open.hash)} · tick 0 released ${L(txs.release0.hash)} (ML-DSA checked on-chain, gas ${txs.release0.gasUsed}) · tick 1 released ${L(txs.release1.hash)} · tick 2 failed (halt) ${L(txs.halt.hash)} · refund ${L(txs.refund.hash)}\n- balance deltas: seller ${deltas.seller} · fee reserve ${deltas.fee} · payer ${deltas.payer} (paid 0.050000, refunded 0.030000). Expected seller 0.019800, fee 0.000200: **${ok ? "match" : "MISMATCH"}**.\n`);
if (!ok) process.exit(1);
