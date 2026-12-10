// pnpm proof — repeated full flows on Aevum with fresh shipments and small amounts; writes the Proof table to docs/EVIDENCE.md.
// PROOF_RUNS (default 3). DEMO_REHEARSAL=1 + AEVUM_RPC_URL=<anvil fork> rehearses without writing evidence.
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import {
  createWalletClient, encodeFunctionData, formatUnits, hexToBytes, http, keccak256, parseSignature, toHex,
  type Abi, type Hex, type PrivateKeyAccount,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ADDR, RPC_URL, aevum, client, repoRoot, rpc } from "../probe/lib.ts";
import { blDocument, canonicalJson, documentHash, pqSignerFromSeed, veilEncrypt, veilHash, veilKeypairFromSeed } from "@once/sdk";
import { concat, stringToHex } from "viem";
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
  // Aevum's public RPC drops requests at times: retry the send (only if nothing was broadcast) and wait up to 5 min.
  let hash: Hex | undefined;
  for (let i = 0; !hash; i++) {
    try { hash = await wallet.sendTransaction({ to: c.address, data, type: "legacy", gasPrice, ...(opts.gas ? { gas: opts.gas } : {}) }); }
    catch (e) { if (i >= 4) throw e; console.log(`  retry send (${(e as Error).message.slice(0, 60)})`); await new Promise((r) => setTimeout(r, 5000 * (i + 1))); }
  }
  let rc: Awaited<ReturnType<typeof client.waitForTransactionReceipt>> | undefined;
  for (let i = 0; !rc; i++) {
    try { rc = await client.waitForTransactionReceipt({ hash, timeout: 300_000, pollingInterval: 4_000 }); }
    catch (e) { if (i >= 2) throw e; console.log(`  retry receipt ${hash}`); }
  }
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

const content = (bl: string, amount: bigint, vessel = "MV Atlantic Dawn") => blDocument({
  amount, blNumber: bl, carrierId: dep.carrierId, exporterIdentity: dep.exporterIdentity, importer: W.importer.address,
  cargo: { description: "Cocoa beans", grossWeightKg: "25000", hsCode: "180100", quantity: "400", unit: "bags" },
  consignee: "Rotterdam Foods BV", shipper: "Lagos Cocoa Exporters Ltd", issueDate: new Date().toISOString().slice(0, 10),
  portOfLoading: "NGAPP", portOfDischarge: "NLRTM", vessel, voyage: "042W",
});
async function signDoc(bl: string, amount: bigint, version: number, vessel?: string) {
  const t = await now();
  const doc = {
    carrierId: dep.carrierId as Hex, blNumber: bl,
    documentHash: documentHash(content(bl, amount, vessel)),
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


// ------------------------------------------------------------------ proof runs
// Each run: fresh shipment (≤0.05 tUSD8), one claim funded by 3 lenders, a duplicate claim sent as a real tx (reverts),
// delivery, and settlement relayed for a payer holding ZERO tQDAY. The exporter's receipts are recycled to the importer
// with plain tUSD8 transfers. Only completed runs are counted.
const RUNS = Number(process.env.PROOF_RUNS ?? 3);
const AMT = 50_000n, TARGET = 35_000n, REPAY = 36_750n, CONTRIB = [20_000n, 10_000n, 5_000n];
const payout: Hex = await read(C.identity, "payoutOf", [dep.exporterIdentity]);
const exporterW = [W.exporter, W.exporterNew].find((w) => w.address === payout);
if (!exporterW) throw new Error("exporter identity payout is not a wallet in .env");
type Run = { n: number; bl: string; shipmentId: Hex; register: Hex; claim: Hex; duplicate: Hex; settle: Hex; block: string; payerGasBefore: string; payerGasAfter: string; deltas: Record<string, string>; result: string };
const runs: Run[] = [];
const stamp = Date.now().toString(36).toUpperCase();
for (let n = 1; n <= RUNS; n++) {
  const bl = `PROOF${stamp}R${n}`;
  try {
    const id: Hex = await read(C.registry, "shipmentIdOf", [dep.carrierId, bl]);
    const d = await signDoc(bl, AMT, 1);
    const reg = await tx(`P${n}`, `registerDocument ${bl} (0.05)`, W.carrier, C.registry, "registerDocument", [d.doc, d.ecdsa, toHex(K.carrier.publicKey), d.pq, keccak256(stringToHex(bl))]);
    const expiry = (await now()) + 1800n;
    const cl = await tx(`P${n}`, "openClaim 0.035 → repay 0.03675", exporterW, C.finance, "openClaim", [id, TARGET, REPAY, expiry, 10]);
    const ls = [W.lenderA, W.lenderB, W.lenderC];
    for (let i = 0; i < 3; i++) {
      await tx(`P${n}`, `lender ${"ABC"[i]} approve`, ls[i], C.token, "approve", [C.finance.address, CONTRIB[i]]);
      await tx(`P${n}`, `lender ${"ABC"[i]} contribute ${formatUnits(CONTRIB[i], 6)}`, ls[i], C.finance, "contribute", [id, CONTRIB[i], keccak256(stringToHex(`${bl}:${i}`))]);
    }
    const dup = await tx(`P${n}`, "attack: second openClaim on the same shipment", exporterW, C.finance, "openClaim", [id, 10_000n, 11_000n, expiry, 1], { gas: 300_000n, expectRevert: true });
    const dl = (await now()) + 3600n;
    const delDigest: Hex = await read(C.settlement, "deliveryDigest", [id, 1, dl]);
    await tx(`P${n}`, "confirmDelivery", W.carrier, C.settlement, "confirmDelivery", [id, dl, await W.carrier.sign({ hash: delDigest })]);
    const auth = await importerAuth(id, keccak256(stringToHex(`${bl}-attempt-1`)));
    const watch = { lenderA: W.lenderA.address, lenderB: W.lenderB.address, lenderC: W.lenderC.address, fee: W.deployer.address, exporter: payout, importer: W.importer.address };
    const before: Record<string, bigint> = {};
    for (const [k, a] of Object.entries(watch)) before[k] = await bal(a);
    const g0 = await client.getBalance({ address: W.importer.address });
    const st = await tx(`P${n}`, "settle (relayer pays gas; payer holds 0 tQDAY)", W.relayer, C.settlement, "settle", auth);
    const g1 = await client.getBalance({ address: W.importer.address });
    const deltas: Record<string, string> = {};
    for (const [k, a] of Object.entries(watch)) deltas[k] = formatUnits((await bal(a)) - before[k], 6);
    const exp = { lenderA: "0.021", lenderB: "0.0105", lenderC: "0.00525", fee: "0.0005", exporter: "0.01275", importer: "-0.05" };
    const ok = Object.entries(exp).every(([k, v]) => Number(deltas[k]) === Number(v)) && g0 === 0n && g1 === 0n
      && (await read(C.registry, "controllerOf", [id])) === W.importer.address;
    // recycle: the exporter's advance + share back to the importer (plain transfer)
    await tx(`P${n}`, "recycle 0.04775 exporter → importer", exporterW, C.token, "transfer", [W.importer.address, 47_750n]);
    runs.push({ n, bl, shipmentId: id, register: reg.transactionHash, claim: cl.transactionHash, duplicate: dup.transactionHash, settle: st.transactionHash, block: st.blockNumber.toString(), payerGasBefore: g0.toString(), payerGasAfter: g1.toString(), deltas, result: ok ? "complete" : "CHECK" });
    console.log(`run ${n}: ${ok ? "COMPLETE" : "CHECK"}`, deltas, `payer tQDAY ${g0} → ${g1}`);
  } catch (e) {
    console.log(`run ${n}: FAILED (not counted): ${(e as Error).message.slice(0, 200)}`);
  }
}
const done = runs.filter((r) => r.result === "complete");
if (REHEARSAL) { console.log(`REHEARSAL: ${done.length}/${RUNS} complete (nothing written)`); process.exit(done.length === RUNS ? 0 : 1); }
mkdirSync(path.join(repoRoot, "docs", "evidence"), { recursive: true });
writeFileSync(path.join(repoRoot, "docs", "evidence", `proof-${stamp}.json`), JSON.stringify({ ranAt: new Date().toISOString(), settlement: C.settlement.address, runs, steps }, null, 2) + "\n");
const L = (h: Hex) => `[${h.slice(0, 10)}…](${E}/tx/${h})`;
let md = `\n## Proof runs (${new Date().toISOString()}, \`pnpm proof\`): ${done.length} of ${RUNS} complete\n\nEach run: fresh shipment 0.05 tUSD8, one claim (0.035, repay 0.03675) funded by 3 lenders, a duplicate openClaim sent as a real transaction (reverted), delivery, settlement relayed by RELAYER for an importer holding **0 tQDAY**. Payouts per run: 0.021 / 0.0105 / 0.00525 / 0.0005 / 0.01275.\n\n| Run | shipmentId | Claim tx | Duplicate claim (reverted) | Settle tx | Block | Payer tQDAY before/after | Result |\n|---|---|---|---|---|---|---|---|\n`;
for (const r of runs) md += `| ${r.n} | \`${r.shipmentId.slice(0, 10)}…\` | ${L(r.claim)} | ${L(r.duplicate)} | ${L(r.settle)} | ${r.block} | ${r.payerGasBefore} / ${r.payerGasAfter} | ${r.result} |\n`;
appendFileSync(path.join(repoRoot, "docs", "EVIDENCE.md"), md);
console.log(`PROOF: ${done.length}/${RUNS} complete`);
