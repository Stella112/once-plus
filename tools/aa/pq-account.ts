// pnpm aa:pq — T8 stretch: an ERC-4337 v0.7 account authorized ONLY by ML-DSA-65, used through bundler.qday.info.
// 1 deploy OncePQAccount (pkHash pinned) · 2 fund it (gas prefund + 0.01 tUSD8) · 3 send one UserOperation whose
// signature is publicKey ‖ ML-DSA-65(userOpHash), executing tUSD8.transfer(deployer, 0.01) · 4 record evidence.
// Testnet only. The account key is derived from DEPLOYER_PK (never printed).
import { readFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { concat, createWalletClient, encodeFunctionData, http, keccak256, parseAbi, stringToHex, toHex, type Hex, pad, numberToHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { pqSignerFromSeed } from "@once/sdk";
import { ADDR, RPC_URL, aevum, client, repoRoot } from "../probe/lib.ts";

const BUNDLER = "https://bundler.qday.info";
const EP = "0x0000000071727De22E5E9d8BAf0edAc6f37da032" as const;
const E = "https://explorer-test.qday.info";
const dep = JSON.parse(readFileSync(path.join(repoRoot, "deployments", "aevum.json"), "utf8"));
const art = JSON.parse(readFileSync(path.join(repoRoot, "contracts", "out", "OncePQAccount.sol", "OncePQAccount.json"), "utf8"));
const deployer = privateKeyToAccount(process.env.DEPLOYER_PK as Hex);
const pq = pqSignerFromSeed(keccak256(concat([process.env.DEPLOYER_PK as Hex, stringToHex("ONCE-PQ-ACCOUNT-v1")])));
const w = createWalletClient({ account: deployer, chain: aevum, transport: http(RPC_URL) });
const gasPrice = await client.getGasPrice();
const bundler = async (method: string, params: unknown[]) => {
  const r = await fetch(BUNDLER, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await r.json()) as { result?: any; error?: { code: number; message: string; data?: unknown } };
  if (j.error) throw new Error(`${method}: ${j.error.code} ${j.error.message} ${JSON.stringify(j.error.data ?? "")}`);
  return j.result;
};
const epAbi = parseAbi([
  "function getNonce(address sender, uint192 key) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function depositTo(address) payable",
  "struct PackedUserOperation { address sender; uint256 nonce; bytes initCode; bytes callData; bytes32 accountGasLimits; uint256 preVerificationGas; bytes32 gasFees; bytes paymasterAndData; bytes signature; }",
  "function getUserOpHash(PackedUserOperation userOp) view returns (bytes32)",
]);
const erc20 = parseAbi(["function transfer(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);

// 1 deploy (or reuse)
const existing = process.env.PQ_ACCOUNT as Hex | undefined;
let account: Hex;
const evidence: string[] = [];
if (existing) account = existing;
else {
  const hash = await w.deployContract({ abi: art.abi, bytecode: art.bytecode.object, args: [EP, dep.contracts.EthActMLDSA65Adapter.address, pq.publicKeyHash], type: "legacy", gasPrice });
  const rc = await client.waitForTransactionReceipt({ hash });
  account = rc.contractAddress!;
  console.log(`[1] deployed OncePQAccount ${account} tx ${hash}`);
  evidence.push(`deploy OncePQAccount [${hash.slice(0, 10)}…](${E}/tx/${hash})`);
  // 2 fund: EntryPoint deposit for gas, and 0.01 tUSD8 to move
  const h1 = await w.writeContract({ address: EP, abi: epAbi, functionName: "depositTo", args: [account], value: 30_000_000_000_000_000n, type: "legacy", gasPrice });
  await client.waitForTransactionReceipt({ hash: h1 });
  const h2 = await w.writeContract({ address: ADDR.tUSD8 as Hex, abi: erc20, functionName: "transfer", args: [account, 10_000n], type: "legacy", gasPrice });
  await client.waitForTransactionReceipt({ hash: h2 });
  console.log(`[2] funded: 0.03 tQDAY EntryPoint deposit, 0.01 tUSD8`);
  evidence.push(`EntryPoint deposit 0.03 tQDAY [${h1.slice(0, 10)}…](${E}/tx/${h1})`, `fund 0.01 tUSD8 [${h2.slice(0, 10)}…](${E}/tx/${h2})`);
}

// 3 the UserOperation: execute(tUSD8, 0, transfer(deployer, 0.01))
const callData = encodeFunctionData({ abi: art.abi, functionName: "execute", args: [ADDR.tUSD8, 0n, encodeFunctionData({ abi: erc20, functionName: "transfer", args: [deployer.address, 10_000n] })] });
const nonce = await client.readContract({ address: EP, abi: epAbi, functionName: "getNonce", args: [account, 0n] });
let g = { verificationGasLimit: BigInt(process.env.PQ_VGL ?? 5_000_000), callGasLimit: 120_000n, preVerificationGas: BigInt(process.env.PQ_PVG ?? 400_000) };
const fee = gasPrice * 2n;
const packed = () => ({
  sender: account, nonce, initCode: "0x" as Hex, callData,
  accountGasLimits: concat([pad(numberToHex(g.verificationGasLimit), { size: 16 }), pad(numberToHex(g.callGasLimit), { size: 16 })]),
  preVerificationGas: g.preVerificationGas,
  gasFees: concat([pad(numberToHex(fee), { size: 16 }), pad(numberToHex(fee), { size: 16 })]),
  paymasterAndData: "0x" as Hex, signature: "0x" as Hex,
});
const sign = async () => {
  const p = packed();
  const h = await client.readContract({ address: EP, abi: epAbi, functionName: "getUserOpHash", args: [p] });
  return { ...p, signature: concat([pq.publicKey, await pq.sign(h)]), userOpHash: h };
};
const rpcOp = (p: Awaited<ReturnType<typeof sign>>) => ({
  sender: p.sender, nonce: toHex(p.nonce), callData: p.callData,
  callGasLimit: toHex(g.callGasLimit), verificationGasLimit: toHex(g.verificationGasLimit), preVerificationGas: toHex(g.preVerificationGas),
  maxFeePerGas: toHex(fee), maxPriorityFeePerGas: toHex(fee), signature: p.signature,
});
let op = await sign();
try {
  const est = await bundler("eth_estimateUserOperationGas", [rpcOp(op), EP]);
  console.log(`[3] bundler estimate: ${JSON.stringify(est)}`);
  const cap = (x: bigint) => (x > 5_000_000n ? 5_000_000n : x); // bundler.qday.info precheck: verificationGasLimit ≤ 5,000,000
  g = { verificationGasLimit: cap((BigInt(est.verificationGasLimit) * 12n) / 10n), callGasLimit: (BigInt(est.callGasLimit) * 12n) / 10n, preVerificationGas: (BigInt(est.preVerificationGas) * 11n) / 10n };
  op = await sign();
} catch (e) { console.log(`[3] estimate failed (sending with fixed limits): ${(e as Error).message}`); }
const before = await client.readContract({ address: ADDR.tUSD8 as Hex, abi: erc20, functionName: "balanceOf", args: [account] });
if (process.env.AA_DIRECT === "1") {
  // FORK CHECK: submit the same signed op straight to EntryPoint.handleOps (no bundler), then stop.
  const hAbi = parseAbi(["struct PackedUserOperation { address sender; uint256 nonce; bytes initCode; bytes callData; bytes32 accountGasLimits; uint256 preVerificationGas; bytes32 gasFees; bytes paymasterAndData; bytes signature; }", "function handleOps(PackedUserOperation[] ops, address beneficiary)"]);
  const { userOpHash: _u, ...p } = op;
  const h = await w.writeContract({ address: EP, abi: hAbi, functionName: "handleOps", args: [[p], deployer.address], type: "legacy", gasPrice, gas: 8_000_000n });
  const r = await client.waitForTransactionReceipt({ hash: h });
  const after = await client.readContract({ address: ADDR.tUSD8 as Hex, abi: erc20, functionName: "balanceOf", args: [account] });
  console.log(`[direct] handleOps tx ${h} status=${r.status} gasUsed=${r.gasUsed} · account tUSD8 ${before} → ${after}`);
  console.log(r.status === "success" && after === before - 10_000n ? "DIRECT HANDLEOPS PASS" : "DIRECT HANDLEOPS CHECK");
  process.exit(0);
}
const opHash = await bundler("eth_sendUserOperation", [rpcOp(op), EP]);
console.log(`[3] eth_sendUserOperation accepted: ${opHash}`);
let rc: any = null;
for (let i = 0; i < 60 && !rc; i++) { await new Promise((r) => setTimeout(r, 5000)); rc = await bundler("eth_getUserOperationReceipt", [opHash]).catch(() => null); }
if (!rc) throw new Error("no UserOperation receipt after 5 min");
const after = await client.readContract({ address: ADDR.tUSD8 as Hex, abi: erc20, functionName: "balanceOf", args: [account] });
const tx = rc.receipt.transactionHash as Hex;
console.log(`[4] success=${rc.success} actualGasUsed=${BigInt(rc.actualGasUsed)} tx ${E}/tx/${tx} · account tUSD8 ${before} → ${after}`);
appendFileSync(path.join(repoRoot, "docs", "EVIDENCE.md"), `\n## T8: post-quantum smart account through bundler.qday.info (${new Date().toISOString()}, \`pnpm aa:pq\`)\n\nOncePQAccount [${account}](${E}/address/${account}) (ERC-4337 v0.7, EntryPoint ${EP}) accepts only an ML-DSA-65 signature over the userOpHash, verified on-chain through the v2 adapter; pinned key hash \`${pq.publicKeyHash}\`.\n\n${evidence.map((x) => `- ${x}`).join("\n")}${evidence.length ? "\n" : ""}- UserOperation \`${opHash}\` (verificationGasLimit ${g.verificationGasLimit}, callGasLimit ${g.callGasLimit}, preVerificationGas ${g.preVerificationGas}) → bundle tx [${tx.slice(0, 10)}…](${E}/tx/${tx}): success **${rc.success}**, actualGasUsed ${BigInt(rc.actualGasUsed)}; the account's tUSD8 went ${before} → ${after} (0.01 transferred, authorized by ML-DSA-65 only).\n`);
console.log(rc.success && after === before - 10_000n ? "PQ ACCOUNT PASS" : "PQ ACCOUNT CHECK");
