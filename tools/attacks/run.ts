// pnpm attacks:aevum — the Attack lab as evidence: five real fraud attempts on Aevum, each mined as a reverted transaction.
// Prepares one Delivered shipment (registered by the carrier, delivery confirmed) for the wrong-importer attempt, reusing it
// if docs/evidence/attacks.json already names one. Writes docs/evidence/attacks.json (read by /attacks and /proof).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, http, keccak256, stringToHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ATTACKS, addressesFromDeployment, createOnce, pqSignerFromSeed, runAttack, type AttackCtx } from "@once/sdk";
import { ADDR, RPC_URL, aevum, repoRoot } from "../probe/lib.ts";

const dep = JSON.parse(readFileSync(path.join(repoRoot, "deployments", "aevum.json"), "utf8"));
const out = path.join(repoRoot, "docs", "evidence", "attacks.json");
const prev = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
const transport = http(RPC_URL, { timeout: 120_000 });
const publicClient = createPublicClient({ chain: aevum, transport });
const wc = (k: string) => createWalletClient({ account: privateKeyToAccount(process.env[k] as Hex), chain: aevum, transport });
const W = { carrier: wc("CARRIER_PK"), exporterPayout: wc("EXPORTER_NEW_PK"), impostor: wc("LENDER_B_PK"), relayer: wc("RELAYER_PK"), wrongImporter: wc("LENDER_A_PK") };
const carrierPq = pqSignerFromSeed(process.env.CARRIER_MLDSA_SEED as Hex);
const A = { registry: dep.contracts.OnceRegistry.address, finance: dep.contracts.OnceFinance.address, settlement: dep.contracts.OnceSettlement.address, identity: dep.contracts.PaymentIdentity.address, tUSD8: ADDR.tUSD8 as Hex };
const once = createOnce({ chainId: 44005, addresses: addressesFromDeployment(dep), publicClient: publicClient as never, wallet: W.carrier });
const claimedBl = "BL4471";
const claimedShipmentId = once.documents.shipmentId(dep.carrierId, claimedBl);

let delivered = prev.deliveredShipment as { bl: string; id: Hex; registerTx: Hex; deliveryTx: Hex } | undefined;
if (!delivered || (await once.documents.get(delivered.id)).stateName !== "Delivered") {
  const bl = `ATKDEL${Date.now().toString(36).toUpperCase()}`;
  const t = BigInt(Math.floor(Date.now() / 1000));
  const d = await once.documents.sign({ carrierId: dep.carrierId, blNumber: bl, documentHash: keccak256(stringToHex(`attack-lab delivered ${bl}`)), exporterIdentity: dep.exporterIdentity,
    importer: privateKeyToAccount(process.env.IMPORTER_PK as Hex).address, amount: 10_000n,
    verifyDeadline: t + 86_400n * 30n, version: 1, sigDeadline: t + 3600n }, carrierPq, { wallet: W.carrier });
  const reg = await once.documents.register(d, undefined, { wallet: W.carrier, gas: 6_000_000n });
  const id = once.documents.shipmentId(dep.carrierId, bl);
  const del = await once.settlement.confirmDelivery(id, { wallet: W.carrier });
  delivered = { bl, id, registerTx: reg.hash, deliveryTx: del.hash };
  console.log(`prepared Delivered shipment ${bl} ${id} (register ${reg.hash}, delivery ${del.hash})`);
}

const ctx: AttackCtx = { publicClient: publicClient as never, chainId: 44005, addresses: A, carrierId: dep.carrierId, exporterIdentity: dep.exporterIdentity, claimedBl, claimedShipmentId, deliveredShipmentId: delivered.id, wallets: W as never, carrierPq };
const results = [];
for (const a of ATTACKS) {
  const r = await runAttack(ctx, a.id);
  console.log(`${r.blocked ? "BLOCKED" : "NOT BLOCKED"} ${a.id}: ${r.errorName} · ${r.status} · gas ${r.gasUsed} · https://explorer-test.qday.info/tx/${r.txHash}`);
  results.push(r);
}
const runs = [...(prev.runs ?? []), { at: new Date().toISOString(), results }];
writeFileSync(out, JSON.stringify({ network: "aevum", settlement: A.settlement, deliveredShipment: delivered, runs }, null, 2));
const all = results.every((r) => r.blocked);
console.log(all ? `ATTACKS PASS: ${results.length}/${results.length} blocked` : "ATTACKS FAIL");
if (!all) process.exit(1);
