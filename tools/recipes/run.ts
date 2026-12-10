// pnpm recipes:aevum — live runs of the roadmap recipes on the deployed v3 contracts:
//  4. Shared purchasing: three funders (importer, lender A, lender B) each sign ONE EIP-3009 authorization; the relayer submits;
//     target met; the confirmer (deployer) confirms delivery; the seller is paid via the Waterfall. A second purchase misses its
//     target before expiry and lender C is refunded.
//  5. Milestones: the importer escrows 3 × 0.010000 tUSD8 with one signature; the verifier ML-DSA-signs milestones 0 and 1
//     (checked on-chain); both tranches go to the exporter identity's payout; after the final deadline the unreleased
//     tranche returns to the importer.
// Writes docs/evidence/recipes.json (read by /recipes). Every figure comes from receipts and balance reads.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createWalletClient, formatUnits, hexToBytes, http, keccak256, parseSignature, stringToHex, toHex, type Abi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ADDR, RPC_URL, aevum, client, repoRoot } from "../probe/lib.ts";

const dep = JSON.parse(readFileSync(path.join(repoRoot, "deployments", "aevum.json"), "utf8"));
const art = (n: string) => JSON.parse(readFileSync(path.join(repoRoot, "contracts", "out", `${n}.sol`, `${n}.json`), "utf8")).abi as Abi;
const PUR = { address: dep.contracts.OncePurchases.address as Hex, abi: art("OncePurchases") };
const MS = { address: dep.contracts.OnceMilestones.address as Hex, abi: art("OnceMilestones") };
const erc20 = [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ type: "uint256" }] }] as const;
const idAbi = [{ type: "function", name: "payoutOf", stateMutability: "view", inputs: [{ name: "id", type: "bytes32" }], outputs: [{ type: "address" }] }] as const;
const acct = (v: string) => privateKeyToAccount(process.env[v] as Hex);
const W = { deployer: acct("DEPLOYER_PK"), importer: acct("IMPORTER_PK"), relayer: acct("RELAYER_PK"), lenderA: acct("LENDER_A_PK"), lenderB: acct("LENDER_B_PK"), lenderC: acct("LENDER_C_PK") };
const verifier = ml_dsa65.keygen(hexToBytes(process.env.VERIFIER_MLDSA_SEED as Hex));
const gasPrice = await client.getGasPrice();
const wal = (a: typeof W.deployer) => createWalletClient({ account: a, chain: aevum, transport: http(RPC_URL, { timeout: 60_000 }) });
const bal = (a: Hex) => client.readContract({ address: ADDR.tUSD8 as Hex, abi: erc20, functionName: "balanceOf", args: [a] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const chainNow = async () => (await client.getBlock()).timestamp;
const sellerId = dep.exporterIdentity as Hex;
const seller = await client.readContract({ address: dep.contracts.PaymentIdentity.address, abi: idAbi, functionName: "payoutOf", args: [sellerId] });
const fee = W.deployer.address;

async function tx(label: string, from: typeof W.deployer, c: { address: Hex; abi: Abi }, fn: string, args: unknown[], gas?: bigint) {
  for (let i = 0; ; i++) {
    try {
      const hash = await wal(from).writeContract({ ...c, functionName: fn, args, type: "legacy", gasPrice, ...(gas ? { gas } : {}) } as never);
      const rc = await client.waitForTransactionReceipt({ hash, timeout: 300_000 });
      console.log(`${label}: ${rc.status} ${hash}`);
      if (rc.status !== "success") throw new Error(`${label} reverted`);
      return { action: label, hash, status: rc.status as string };
    } catch (e) {
      if (i >= 4 || String(e).includes("reverted")) throw e;
      console.log(`${label}: retry ${i + 1} (${String(e).slice(0, 80)})`);
      await sleep(5_000 * (i + 1));
    }
  }
}
async function auth(from: typeof W.deployer, to: Hex, value: bigint, nonce: Hex) {
  const validBefore = (await chainNow()) + 3600n;
  const sig = await from.signTypedData({
    domain: { name: "tUSD8", version: "2", chainId: 44005, verifyingContract: ADDR.tUSD8 as Hex },
    types: { ReceiveWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
    primaryType: "ReceiveWithAuthorization", message: { from: from.address, to, value, validAfter: 0n, validBefore, nonce },
  });
  const { v, r, s } = parseSignature(sig);
  return { validAfter: 0n, validBefore, v: Number(v), r, s };
}

// ---------------------------------------------------------------- recipe 4: shared purchasing
const funders = [[W.importer, 15_000n], [W.lenderA, 10_000n], [W.lenderB, 5_000n]] as const;
for (const [w, a] of funders) if ((await bal(w.address)) < a) throw new Error(`${w.address} holds less than ${formatUnits(a, 6)} tUSD8`);
const TARGET = 30_000n;
const b0 = { seller: await bal(seller), fee: await bal(fee) };
const steps4: { action: string; hash: Hex; status: string }[] = [];
let t = await chainNow();
const openP = await tx("open purchase (confirmer = deployer)", W.deployer, PUR, "open", [sellerId, TARGET, t + 1800n, t + 3600n, 10]);
steps4.push(openP);
const rcP = await client.getTransactionReceipt({ hash: openP.hash });
const pid = rcP.logs.find((l) => l.address.toLowerCase() === PUR.address.toLowerCase())!.topics[1] as Hex;
const gasBefore = await client.getBalance({ address: W.importer.address });
for (const [w, a] of funders) {
  const att = keccak256(stringToHex(`${pid}:${w.address}:${Date.now()}`));
  const nonce = (await client.readContract({ ...PUR, functionName: "authorizationNonce", args: [pid, w.address, a, att] })) as Hex;
  steps4.push(await tx(`contribute ${formatUnits(a, 6)} from ${w.address.slice(0, 8)}… (signed by the funder, relayed)`, W.relayer, PUR, "contribute", [pid, w.address, a, att, await auth(w, PUR.address, a, nonce)]));
}
steps4.push(await tx("confirm delivery → Waterfall", W.deployer, PUR, "confirm", [pid]));
const d4 = { seller: (await bal(seller)) - b0.seller, fee: (await bal(fee)) - b0.fee };
const ok4 = d4.seller === 29_700n && d4.fee === 300n;
console.log(`purchase paid: seller +${formatUnits(d4.seller, 6)} fee +${formatUnits(d4.fee, 6)} ${ok4 ? "PASS" : "MISMATCH"}`);

// missed target → refund
const c0 = await bal(W.lenderC.address);
if (c0 < 5_000n) throw new Error("lender C holds less than 0.005 tUSD8");
t = await chainNow();
const openM = await tx("open purchase that will miss its target (expiry 60 s)", W.deployer, PUR, "open", [sellerId, 50_000n, t + 60n, t + 120n, 10]);
const pid2 = (await client.getTransactionReceipt({ hash: openM.hash })).logs.find((l) => l.address.toLowerCase() === PUR.address.toLowerCase())!.topics[1] as Hex;
const attC = keccak256(stringToHex(`${pid2}:C`));
const nC = (await client.readContract({ ...PUR, functionName: "authorizationNonce", args: [pid2, W.lenderC.address, 5_000n, attC] })) as Hex;
const contribC = await tx("contribute 0.005 from lender C", W.relayer, PUR, "contribute", [pid2, W.lenderC.address, 5_000n, attC, await auth(W.lenderC, PUR.address, 5_000n, nC)]);
while ((await chainNow()) <= t + 60n) await sleep(10_000);
const refC = await tx("refund after the missed target", W.relayer, PUR, "refund", [pid2]);
const okR = (await bal(W.lenderC.address)) === c0;
console.log(`missed-target refund: lender C back to start ${okR ? "PASS" : "MISMATCH"}`);

// ---------------------------------------------------------------- recipe 5: milestones
const mid = keccak256(stringToHex(`MILESTONES-${Date.now()}`));
const amts = [10_000n, 10_000n, 10_000n];
const vk = keccak256(toHex(verifier.publicKey));
const vks = [vk, vk, vk];
const i0 = await bal(W.importer.address), s0 = await bal(seller), f0 = await bal(fee);
t = await chainNow();
const fd = t + 240n;
const mNonce = (await client.readContract({ ...MS, functionName: "authorizationNonce", args: [mid, W.importer.address, sellerId, amts, vks, fd] })) as Hex;
const steps5 = [await tx("open milestones: importer escrows 0.03 with one signature (relayed)", W.relayer, MS, "open", [mid, W.importer.address, sellerId, amts, vks, fd, await auth(W.importer, MS.address, 30_000n, mNonce)])];
for (const i of [0n, 1n]) {
  const dl = (await chainNow()) + 600n;
  const digest = (await client.readContract({ ...MS, functionName: "milestoneDigest", args: [mid, i, dl] })) as Hex;
  const sig = toHex(ml_dsa65.sign(hexToBytes(digest), verifier.secretKey));
  steps5.push(await tx(`release milestone ${i} (verifier ML-DSA-65 signature checked on-chain)`, W.relayer, MS, "release", [mid, i, dl, toHex(verifier.publicKey), sig], 8_000_000n));
}
while ((await chainNow()) <= fd) await sleep(10_000);
steps5.push(await tx("refundRemaining after the final deadline", W.relayer, MS, "refundRemaining", [mid]));
const d5 = { seller: (await bal(seller)) - s0, fee: (await bal(fee)) - f0, importer: (await bal(W.importer.address)) - i0 };
const ok5 = d5.seller === 19_800n && d5.fee === 200n && d5.importer === -20_000n;
const gasAfter = await client.getBalance({ address: W.importer.address });
console.log(`milestones: seller +${formatUnits(d5.seller, 6)} fee +${formatUnits(d5.fee, 6)} importer ${formatUnits(d5.importer, 6)} ${ok5 ? "PASS" : "MISMATCH"}; importer tQDAY ${gasBefore} → ${gasAfter}`);

const out = {
  network: "aevum", ranAt: new Date().toISOString(), deployment: dep.deployedAt,
  runs: [
    { recipe: "shared-purchasing", title: "Recipe 4 · Shared purchasing (three co-buyers, one signature each)", id: pid, steps: steps4,
      payouts: [{ label: "Fee reserve (1%)", recipient: fee, amount: String(d4.fee) }, { label: "Seller (exporter identity payout)", recipient: seller, amount: String(d4.seller) }],
      note: `Funders: importer 0.015, lender A 0.010, lender B 0.005. Missed-target purchase ${pid2}: lender C contributed (${contribC.hash}) and was refunded (${refC.hash}). Checks: ${ok4 && okR ? "match" : "MISMATCH"}.` },
    { recipe: "milestones", title: "Recipe 5 · Milestone payments (3 × 0.010000, two released, one refunded)", id: mid, steps: steps5,
      payouts: [{ label: "Fee reserve (1% of released)", recipient: fee, amount: String(d5.fee) }, { label: "Payee (exporter identity payout)", recipient: seller, amount: String(d5.seller) }, { label: "Refunded to payer", recipient: W.importer.address, amount: String(d5.importer + 30_000n) }],
      note: `The payer (importer) held ${gasBefore} tQDAY before and ${gasAfter} after: it signed, the relayer paid gas. Checks: ${ok5 ? "match" : "MISMATCH"}.` },
  ],
};
writeFileSync(path.join(repoRoot, "docs", "evidence", "recipes.json"), JSON.stringify(out, null, 2) + "\n");
console.log(ok4 && okR && ok5 ? "RECIPES PASS" : "RECIPES CHECK");
