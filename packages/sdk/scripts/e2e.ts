// pnpm sdk:e2e — the full ONCE flow through @once/sdk on an anvil fork of Aevum (real tUSD8 + real ML-DSA verifier).
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { startLocal } from "../../../tools/anvil/local.ts";
import { addressesFromDeployment, aevumTestnet, createOnce, pqSignerFromSeed } from "../src/index.ts";

// E2E_STAGE=<dir>: stop after step 5 on port 8545, write auth.json + shipment.json to <dir>, keep anvil alive (for API curl docs).
const stage = process.env.E2E_STAGE;
const net = await startLocal(stage ? 8545 : 8549);
let ok = false;
try {
  const pc = createPublicClient({ chain: aevumTestnet, transport: http(net.url) });
  const W = (k: Hex) => createWalletClient({ account: privateKeyToAccount(k), chain: aevumTestnet, transport: http(net.url) });
  const [carrier, exporter, lA, lB, lC, importer, relayer] = [net.keys.carrier, net.keys.exporter, net.keys.lenderA, net.keys.lenderB, net.keys.lenderC, net.keys.importer, net.keys.relayer].map(W);
  const once = createOnce({ chainId: 44005, publicClient: pc as never, addresses: addressesFromDeployment(net.deployment), startBlock: BigInt(net.deployment.startBlock) });
  const step = (n: number, s: string) => console.log(`[${n}] ${s}`);
  const t = (await pc.getBlock()).timestamp;
  const bl = `BLE2E${Date.now() % 100000}`;
  const pq = pqSignerFromSeed(net.seeds.carrier);

  const content = { blNumber: bl, vessel: "MV E2E", voyage: "7", cargo: "cocoa", portOfLoading: "CIABJ", portOfDischarge: "NLRTM", payeeIdentity: net.deployment.exporterIdentity, amount: "1000000" };
  const doc = await once.documents.sign({ carrierId: net.deployment.carrierId, blNumber: bl, documentHash: once.documents.hashContent(content),
    exporterIdentity: net.deployment.exporterIdentity, importer: importer.account.address, amount: 1_000_000n, verifyDeadline: t + 86_400n, version: 1, sigDeadline: t + 3600n }, pq, { wallet: carrier });
  const v = await once.documents.verify(doc, { ecdsaSigner: carrier.account.address, mldsaPkHash: pq.publicKeyHash });
  if (!v.ecdsaOk || !v.pqOk) throw new Error("offline document verification failed");
  await once.documents.register(doc, undefined, { wallet: carrier });
  const id = once.documents.shipmentId(net.deployment.carrierId, bl);
  step(1, `registered ${bl} (ECDSA + ML-DSA-65) → ${(await once.documents.get(id)).stateName}`);

  await once.finance.openClaim({ shipmentId: id, target: 700_000n, repayment: 735_000n, expiry: t + 7200n, maxContributors: 3 }, { wallet: exporter });
  const second = await once.finance.openClaim({ shipmentId: id, target: 1n, repayment: 2n, expiry: t + 7200n, maxContributors: 1 }, { wallet: exporter }).catch((e) => once.explainError(e));
  step(2, `claim opened; second claim rejected: ${(second as { name?: string }).name}`);
  for (const [w, a] of [[lA, 400_000n], [lB, 200_000n], [lC, 100_000n]] as const) await once.finance.contribute(id, a, { wallet: w });
  step(3, `funded by 3 lenders → ${(await once.documents.get(id)).stateName}`);

  await once.settlement.confirmDelivery(id, { wallet: carrier });
  step(4, `delivery confirmed → ${(await once.documents.get(id)).stateName}`);

  const s = await once.documents.get(id);
  const auth = await once.offline.sign({ wallet: importer, shipmentId: id, version: s.version, amount: s.amount, attemptId: once.settlement.nonce({ shipmentId: id, version: 0, payer: importer.account.address, amount: 0n, attemptId: id }), validBefore: t + 3600n });
  const frames = once.offline.encode(auth);
  const scanned = once.offline.decode<typeof auth>([...frames].reverse());
  step(5, `importer signed offline; ${frames.length} QR frames round-tripped (${once.offline.status.SignedAwaiting})`);
  if (stage) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(`${stage}/auth.json`, JSON.stringify(scanned));
    writeFileSync(`${stage}/shipment.json`, JSON.stringify({ shipmentId: id, relayerKey: net.keys.relayer, exporterIdentity: net.deployment.exporterIdentity }));
    console.log("STAGED");
    await new Promise(() => {}); // keep anvil alive until killed
  }

  const preview = await once.settlement.previewWaterfall(id);
  const { hash } = await once.settlement.settle(scanned, { wallet: relayer });
  const r = await once.receipts.fromTx(hash);
  const expected = [...preview.lenders.map((l) => l.amount), preview.fee, preview.exporter];
  const got = r.distributions.map((d) => d.amount);
  if (got.length !== 5 || got.some((g, i) => g !== expected[i])) throw new Error(`distribution mismatch ${got} vs ${expected}`);
  step(6, `settled by relayer in ONE tx ${hash}: ${r.distributions.map((d) => `${d.kind}=${d.amount}`).join(" ")}`);

  const found = await once.receipts.find(id);
  const check = await once.receipts.verify(found!);
  if (!check.onchainMatch || r.controlTo?.toLowerCase() !== importer.account.address.toLowerCase()) throw new Error("receipt verify failed");
  step(7, `receipt found by log scan and verified; BL control → importer; state ${(await once.documents.get(id)).stateName}`);

  const replay = await once.settlement.settle(scanned, { wallet: relayer }).catch((e) => once.explainError(e));
  step(8, `replay rejected: ${(replay as { name: string }).name}`);
  ok = true;
} finally {
  net.stop();
}
console.log(ok ? "SDK E2E PASS" : "SDK E2E FAIL");
process.exit(ok ? 0 : 1);
