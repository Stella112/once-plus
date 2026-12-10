// pnpm demo:aevum — runs the ONCE demo flow on Aevum testnet with real keys and records evidence.
// Steps: 1 register BL4471 · 2 open claim · 3 second claim (expected revert, mined) · 4 three lenders fund
//        5 carrier confirms delivery · 6 importer-signed EIP-3009 settle (relayed) → five payouts
//        7 Remedi BL4472: deposit + verifier ML-DSA failure → refund · 8 Reroute via recovery ML-DSA key
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import {
  createWalletClient, encodeFunctionData, formatUnits, hexToBytes, http, keccak256, parseSignature, toHex,
  type Abi, type Hex, type PrivateKeyAccount,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ADDR, RPC_URL, aevum, client, repoRoot, rpc } from "../probe/lib.ts";
// DEMO_REHEARSAL=1 with AEVUM_RPC_URL pointing at a local anvil fork: same flow, no evidence files written.
const REHEARSAL = process.env.DEMO_REHEARSAL === "1";

const E = "https://explorer-test.qday.info";
const dep = JSON.parse(readFileSync(path.join(repoRoot, "deployments", "aevum.json"), "utf8"));
const abi = (n: string): Abi => JSON.parse(readFileSync(path.join(repoRoot, "contracts", "out", `${n}.sol`, `${n}.json`), "utf8")).abi;
const C = {
  registry: { address: dep.contracts.OnceRegistry.address as Hex, abi: abi("OnceRegistry") },
  identity: { address: dep.contracts.PaymentIdentity.address as Hex, abi: abi("PaymentIdentity") },
  finance: { address: dep.contracts.OnceFinance.address as Hex, abi: abi("OnceFinance") },
  settlement: { address: dep.contracts.OnceSettlement.address as Hex, abi: abi("OnceSettlement") },
  token: { address: ADDR.tUSD8 as Hex, abi: abi("IERC20") },
};
const acct = (v: string) => privateKeyToAccount(process.env[v] as Hex);
const W = {
  deployer: acct("DEPLOYER_PK"), carrier: acct("CARRIER_PK"), exporter: acct("EXPORTER_PK"), exporterNew: acct("EXPORTER_NEW_PK"),
  lenderA: acct("LENDER_A_PK"), lenderB: acct("LENDER_B_PK"), lenderC: acct("LENDER_C_PK"), importer: acct("IMPORTER_PK"),
  approver: acct("ROUTE_APPROVER_PK"), relayer: acct("RELAYER_PK"),
};
const mldsa = (v: string) => ml_dsa65.keygen(hexToBytes(process.env[v] as Hex));
const K = { carrier: mldsa("CARRIER_MLDSA_SEED"), recovery: mldsa("RECOVERY_MLDSA_SEED"), verifier: mldsa("VERIFIER_MLDSA_SEED") };
const pqSign = (k: { secretKey: Uint8Array }, digest: Hex) => toHex(ml_dsa65.sign(hexToBytes(digest), k.secretKey));
const gasPrice = await client.getGasPrice();
const BL = process.env.DEMO_BL ?? "BL4471";
const BL_REMEDI = process.env.DEMO_BL_REMEDI ?? "BL4472";

type Step = { step: string; action: string; from: string; hash: Hex; status: string; gasUsed: string; block: string; note?: string };
const steps: Step[] = [];
const read = (c: { address: Hex; abi: Abi }, functionName: string, args: unknown[] = []) =>
  client.readContract({ ...c, functionName, args } as never) as Promise<any>;

async function tx(step: string, action: string, who: PrivateKeyAccount, c: { address: Hex; abi: Abi }, functionName: string, args: readonly unknown[], opts: { gas?: bigint; expectRevert?: boolean } = {}) {
  const wallet = createWalletClient({ account: who, chain: aevum, transport: http(RPC_URL) });
  const data = encodeFunctionData({ abi: c.abi, functionName, args } as never);
  const hash = await wallet.sendTransaction({ to: c.address, data, type: "legacy", gasPrice, ...(opts.gas ? { gas: opts.gas } : {}) });
  const rc = await client.waitForTransactionReceipt({ hash });
  const s: Step = { step, action, from: who.address, hash, status: rc.status, gasUsed: rc.gasUsed.toString(), block: rc.blockNumber.toString() };
  if (opts.expectRevert) s.note = rc.status === "reverted" ? "expected revert: OK" : "EXPECTED REVERT DID NOT HAPPEN";
  steps.push(s);
  console.log(`[${step}] ${rc.status.padEnd(8)} ${action} gas=${rc.gasUsed} ${E}/tx/${hash}`);
  const ok = opts.expectRevert ? rc.status === "reverted" : rc.status === "success";
  if (!ok) throw new Error(`step ${step} unexpected status ${rc.status}`);
  return rc;
}

async function now() {
  return (await client.getBlock()).timestamp;
}

async function signDoc(bl: string, amount: bigint, version: number) {
  const t = await now();
  const doc = {
    carrierId: dep.carrierId as Hex, blNumber: bl,
    documentHash: keccak256(new TextEncoder().encode(JSON.stringify({ bl, cargo: "cocoa", payee: dep.exporterIdentity, amount: amount.toString(), vessel: "MV DEMO", version }))),
    exporterIdentity: dep.exporterIdentity as Hex, importer: W.importer.address, amount,
    verifyDeadline: t + 7n * 86400n, version, sigDeadline: t + 3600n,
  };
  const digest: Hex = await read(C.registry, "documentDigest", [doc]);
  return { doc, ecdsa: await W.carrier.sign({ hash: digest }), pq: pqSign(K.carrier, digest), digest };
}

async function importerAuth(shipmentId: Hex, attemptId: Hex) {
  const sh = await read(C.registry, "getShipment", [shipmentId]);
  const nonce: Hex = await read(C.settlement, "authorizationNonce", [shipmentId, sh.version, W.importer.address, sh.amount, attemptId]);
  const validBefore = (await now()) + 3600n;
  const sig = await W.importer.signTypedData({
    domain: { name: "tUSD8", version: "2", chainId: 44005, verifyingContract: ADDR.tUSD8 as Hex },
    types: { ReceiveWithAuthorization: [
      { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
      { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }] },
    primaryType: "ReceiveWithAuthorization",
    message: { from: W.importer.address, to: C.settlement.address, value: sh.amount, validAfter: 0n, validBefore, nonce },
  });
  const { v, r, s } = parseSignature(sig);
  return [shipmentId, attemptId, 0n, validBefore, Number(v), r, s] as const;
}

const bal = (a: Hex) => read(C.token, "balanceOf", [a]) as Promise<bigint>;

// ------------------------------------------------------------------ run
const shipmentId: Hex = await read(C.registry, "shipmentIdOf", [dep.carrierId, BL]);
const remediId: Hex = await read(C.registry, "shipmentIdOf", [dep.carrierId, BL_REMEDI]);
for (const [b, id] of [[BL, shipmentId], [BL_REMEDI, remediId]] as const) {
  if (Number(await read(C.registry, "stateOf", [id])) !== 0) throw new Error(`${b} already registered on this deployment; set DEMO_BL / DEMO_BL_REMEDI`);
}
console.log(`ONCE demo on Aevum · ${BL} → ${shipmentId}\n`);

// 1. carrier registers the document (ECDSA + ML-DSA over the same EIP-712 digest)
const d1 = await signDoc(BL, 1_000_000n, 1);
await tx("1", `registerDocument ${BL} (ECDSA + ML-DSA-65)`, W.carrier, C.registry, "registerDocument",
  [d1.doc, d1.ecdsa, toHex(K.carrier.publicKey), d1.pq, keccak256(new TextEncoder().encode("veil-placeholder"))]);

// 2. exporter opens the one financing claim
const expiry = (await now()) + 1800n;
await tx("2", "openClaim target 0.70 repay 0.735 max 10", W.exporter, C.finance, "openClaim", [shipmentId, 700_000n, 735_000n, expiry, 10]);

// 3. a second claim is mined and reverts
await tx("3", "openClaim again (duplicate claim)", W.exporter, C.finance, "openClaim", [shipmentId, 100_000n, 110_000n, expiry, 1], { gas: 300_000n, expectRevert: true });

// 4. three lenders fund; the last contribution pays the exporter 0.70 in the same tx
for (const [name, l, amt] of [["A", W.lenderA, 400_000n], ["B", W.lenderB, 200_000n], ["C", W.lenderC, 100_000n]] as const) {
  await tx("4", `lender ${name} approve ${formatUnits(amt, 6)}`, l, C.token, "approve", [C.finance.address, amt]);
  await tx("4", `lender ${name} contribute ${formatUnits(amt, 6)}`, l, C.finance, "contribute", [shipmentId, amt]);
}

// 5. carrier confirms delivery
const dlDeadline = (await now()) + 3600n;
const sh = await read(C.registry, "getShipment", [shipmentId]);
const delDigest: Hex = await read(C.settlement, "deliveryDigest", [shipmentId, sh.version, dlDeadline]);
await tx("5", "confirmDelivery (carrier ECDSA)", W.carrier, C.settlement, "confirmDelivery", [shipmentId, dlDeadline, await W.carrier.sign({ hash: delDigest })]);

// 6. importer signs EIP-3009 off-line; relayer submits; five payouts in one tx
const watch = { lenderA: W.lenderA.address, lenderB: W.lenderB.address, lenderC: W.lenderC.address, feeReserve: W.deployer.address, exporter: W.exporter.address, importer: W.importer.address };
const before: Record<string, bigint> = {};
for (const [k, a] of Object.entries(watch)) before[k] = await bal(a);
await tx("6", "settle (importer EIP-3009 auth, relayed) → 5 payouts", W.relayer, C.settlement, "settle", await importerAuth(shipmentId, keccak256(new TextEncoder().encode(`${BL}-attempt-1`))));
const deltas: Record<string, string> = {};
for (const [k, a] of Object.entries(watch)) deltas[k] = formatUnits((await bal(a)) - before[k], 6);
const controller: Hex = await read(C.registry, "controllerOf", [shipmentId]);
const expected = { lenderA: "0.42", lenderB: "0.21", lenderC: "0.105", feeReserve: "0.01", exporter: "0.255", importer: "-1" };
const payoutsOk = Object.entries(expected).every(([k, v]) => Number(deltas[k]) === Number(v)) && controller === W.importer.address;
console.log("balance deltas", deltas, "BL controller", controller, payoutsOk ? "PAYOUTS OK" : "PAYOUTS MISMATCH");

// 7. Remedi: BL4472 escrowed, verifier attests failure (ML-DSA), refund
const d2 = await signDoc(BL_REMEDI, 200_000n, 1);
await tx("7", `registerDocument ${BL_REMEDI}`, W.carrier, C.registry, "registerDocument", [d2.doc, d2.ecdsa, toHex(K.carrier.publicKey), d2.pq, keccak256(new TextEncoder().encode("veil-placeholder-2"))]);
await tx("7", "deposit 0.20 escrow (importer auth, relayed)", W.relayer, C.settlement, "deposit", await importerAuth(remediId, keccak256(new TextEncoder().encode(`${BL_REMEDI}-deposit`))));
const fDeadline = (await now()) + 3600n;
const fDigest: Hex = await read(C.settlement, "failureDigest", [remediId, 1, fDeadline]);
const impBeforeRefund = await bal(W.importer.address);
await tx("7", "refund (verifier ML-DSA-65 Failure attestation)", W.relayer, C.settlement, "refund", [remediId, fDeadline, toHex(K.verifier.publicKey), pqSign(K.verifier, fDigest)]);
const refunded = formatUnits((await bal(W.importer.address)) - impBeforeRefund, 6);

// 8. Reroute: recovery key (ML-DSA) requests, approver approves, executes after 60 s
const idn = await read(C.identity, "identityOf", [dep.exporterIdentity]);
const rDeadline = (await now()) + 3600n;
const rDigest: Hex = await read(C.identity, "rerouteDigest", [dep.exporterIdentity, W.exporterNew.address, idn.nonce, rDeadline]);
const rq = await tx("8", "requestReroute (recovery ML-DSA-65) → payouts frozen", W.relayer, C.identity, "requestReroute", [dep.exporterIdentity, W.exporterNew.address, rDeadline, toHex(K.recovery.publicKey), pqSign(K.recovery, rDigest)]);
await tx("8", "approveReroute", W.approver, C.identity, "approveReroute", [dep.exporterIdentity]);
const readyAt = (await client.getBlock({ blockNumber: rq.blockNumber })).timestamp + 60n;
if (REHEARSAL) { await rpc(RPC_URL, "evm_increaseTime", [61]); await rpc(RPC_URL, "evm_mine", []); }
while ((await now()) < readyAt + 1n) await new Promise((r) => setTimeout(r, 5000));
await tx("8", "executeReroute (after 60 s delay)", W.relayer, C.identity, "executeReroute", [dep.exporterIdentity]);
const newPayout: Hex = await read(C.identity, "payoutOf", [dep.exporterIdentity]);

// ------------------------------------------------------------------ evidence
const result = { ranAt: new Date().toISOString(), deploymentCommit: dep.commit, shipmentId, remediId, gasPriceWei: gasPrice.toString(), steps, settlementDeltas: deltas, blController: controller, payoutsOk, remediRefund: refunded, newPayout, rerouteOk: newPayout === W.exporterNew.address };
if (REHEARSAL) { console.log(`\nREHEARSAL ${payoutsOk && result.rerouteOk && refunded === "0.2" ? "PASS" : "CHECK"} (no evidence written)`, JSON.stringify(deltas)); process.exit(0); }
mkdirSync(path.join(repoRoot, "docs", "evidence"), { recursive: true });
writeFileSync(path.join(repoRoot, "docs", "evidence", "demo-run.json"), JSON.stringify(result, null, 2) + "\n");
let md = `\n## Demo run (${result.ranAt}, \`pnpm demo:aevum\`)\n\nShipment ${BL} \`${shipmentId}\` · Remedi ${BL_REMEDI} \`${remediId}\`\n\n| Step | Action | Status | Gas | Tx |\n|---|---|---|---|---|\n`;
for (const s of steps) md += `| ${s.step} | ${s.action}${s.note ? ` (${s.note})` : ""} | ${s.status} | ${Number(s.gasUsed).toLocaleString("en")} | [${s.hash.slice(0, 10)}…](${E}/tx/${s.hash}) |\n`;
md += `\nSettlement balance deltas (tUSD8, read on-chain before/after step 6): ${Object.entries(deltas).map(([k, v]) => `${k} ${v}`).join(" · ")}. BL controller after settlement: ${controller} (importer). **Five payouts ${payoutsOk ? "match" : "DO NOT match"} 0.42 / 0.21 / 0.105 / 0.01 / 0.255.**\n\nRemedi refund to importer: ${refunded} tUSD8. Payout after Reroute: ${newPayout} (EXPORTER_NEW ${result.rerouteOk ? "✓" : "✗"}).\n`;
appendFileSync(path.join(repoRoot, "docs", "EVIDENCE.md"), md);
console.log(`\nDEMO ${payoutsOk && result.rerouteOk && refunded === "0.2" ? "PASS" : "CHECK"} — evidence in docs/EVIDENCE.md and docs/evidence/demo-run.json`);
