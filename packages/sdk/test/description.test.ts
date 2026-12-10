// The product description's SDK sample, run as written (one `once` client per party) on an anvil fork of Aevum.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { startLocal, type LocalNet } from "../../../tools/anvil/local.ts";
import { addressesFromDeployment, aevumTestnet, createOnce, pqSignerFromSeed } from "../src/index.ts";

let net: LocalNet;
beforeAll(async () => { net = await startLocal(8552); }, 240_000);
afterAll(async () => { await net?.stop(); });

describe("product description SDK sample", () => {
  it("verify → openClaim → contribute → offline sign → relay → five payouts", async () => {
    const pc = createPublicClient({ chain: aevumTestnet, transport: http(net.url) });
    const as = (k: Hex) => createOnce({ chainId: 44005, publicClient: pc as never, addresses: addressesFromDeployment(net.deployment), startBlock: BigInt(net.deployment.startBlock),
      wallet: createWalletClient({ account: privateKeyToAccount(k), chain: aevumTestnet, transport: http(net.url) }) });
    const [carrier, exporter, lenderA, lenderB, lenderC, importer, relayer] =
      [net.keys.carrier, net.keys.exporter, net.keys.lenderA, net.keys.lenderB, net.keys.lenderC, net.keys.importer, net.keys.relayer].map(as);

    // carrier registers BL-4471 (setup for the sample)
    const t = (await pc.getBlock()).timestamp;
    const bundle = await carrier.documents.sign({ carrierId: net.deployment.carrierId, blNumber: "BL-4471", documentHash: carrier.documents.hashContent({ cargo: "cocoa" }),
      exporterIdentity: net.deployment.exporterIdentity, importer: privateKeyToAccount(net.keys.importer).address, amount: 1_000_000n, verifyDeadline: t + 86_400n, version: 1, sigDeadline: t + 3600n },
      pqSignerFromSeed(net.seeds.carrier));
    await carrier.obligations.create(bundle);

    // ---- the sample from the description ----
    const once = exporter;
    const doc = await once.documents.verify(bundle);
    const claim = await once.finance.openClaim({ shipmentId: doc.id, target: "0.70", repayment: "0.735" });
    await lenderA.finance.contribute({ shipmentId: doc.id, amount: "0.40" });
    await lenderB.finance.contribute({ shipmentId: doc.id, amount: "0.20" });
    await lenderC.finance.contribute({ shipmentId: doc.id, amount: "0.10" });
    await carrier.settlement.confirmDelivery(doc.id);
    const auth = await importer.offline.sign({ shipmentId: doc.id, amount: "1.00" }); // importer, offline
    const receipt = await relayer.settlement.relay(auth); // when back online
    console.log(receipt.distributions); // five payouts
    // -----------------------------------------

    expect(doc.ecdsaOk && doc.pqOk).toBe(true);
    expect(claim.receipt.status).toBe("success");
    expect(receipt.distributions.map((d) => d.amount)).toEqual([420_000n, 210_000n, 105_000n, 10_000n, 255_000n]);
    expect(receipt.controlTo?.toLowerCase()).toBe(privateKeyToAccount(net.keys.importer).address.toLowerCase());
  }, 240_000);

  it("lender terms (ML-DSA-65) recorded by hash; cancel; refund eligibility; quote; resolve", async () => {
    const pc = createPublicClient({ chain: aevumTestnet, transport: http(net.url) });
    const as = (k: Hex) => createOnce({ chainId: 44005, publicClient: pc as never, addresses: addressesFromDeployment(net.deployment), startBlock: BigInt(net.deployment.startBlock),
      wallet: createWalletClient({ account: privateKeyToAccount(k), chain: aevumTestnet, transport: http(net.url) }) });
    const [carrier, exporter, lenderA] = [net.keys.carrier, net.keys.exporter, net.keys.lenderA].map(as);
    const t = (await pc.getBlock()).timestamp;
    const mk = async (bl: string) => {
      const d = await carrier.documents.sign({ carrierId: net.deployment.carrierId, blNumber: bl, documentHash: carrier.documents.hashContent({ bl }),
        exporterIdentity: net.deployment.exporterIdentity, importer: privateKeyToAccount(net.keys.importer).address, amount: 1_000_000n, verifyDeadline: t + 86_400n, version: 1, sigDeadline: t + 3600n },
        pqSignerFromSeed(net.seeds.carrier));
      await carrier.obligations.create(d);
      return carrier.documents.shipmentId(net.deployment.carrierId, bl);
    };
    const a = await mk("BL-T1");
    await exporter.finance.openClaim({ shipmentId: a, target: "0.70", repayment: "0.735" });
    const pq = pqSignerFromSeed("0x" + "11".repeat(32) as Hex);
    const r = await lenderA.finance.contribute({ shipmentId: a, amount: "0.40", terms: pq });
    expect(lenderA.finance.verifyTerms(r.terms!)).toBe(true);
    const info = await lenderA.finance.inspect(a);
    expect(info.contributions[0].termsHash).toBe(r.terms!.termsHash);
    const q = await exporter.settlement.quote(a);
    expect(q).toBeTruthy();
    await expect(exporter.obligations.cancel(a)).rejects.toThrow();

    const b = await mk("BL-T2");
    expect((await exporter.refunds.checkEligibility(b)).eligible).toBe(false); // nothing escrowed
    await exporter.obligations.cancel(b);
    expect((await exporter.obligations.inspect(b)).shipment?.stateName).toBe("Refunded");
    const id = await exporter.identities.resolve(net.deployment.exporterIdentity);
    expect(id.exists && !id.frozen).toBe(true);
  }, 240_000);
});
