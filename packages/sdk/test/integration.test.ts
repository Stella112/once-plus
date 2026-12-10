// SDK vs deployed contracts on an anvil fork of Aevum (real tUSD8 + real ML-DSA verifier).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPublicClient, createWalletClient, http, keccak256, stringToBytes, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { startLocal, type LocalNet } from "../../../tools/anvil/local.ts";
import { blDocument,
  addressesFromDeployment, aevumTestnet, authorizationNonce, createOnce, deliveryDigest, documentDigest, failureDigest,
  onceRegistryAbi, onceSettlementAbi, paymentIdentityAbi, pqSignerFromSeed, rerouteDigest, shipmentIdOf, type Once,
} from "../src/index.ts";

let net: LocalNet;
let once: Once;
let pc: ReturnType<typeof createPublicClient>;
const chainId = 44005;

beforeAll(async () => {
  net = await startLocal(8548);
  pc = createPublicClient({ chain: aevumTestnet, transport: http(net.url) });
  once = createOnce({ chainId, publicClient: pc as never, addresses: addressesFromDeployment(net.deployment) });
}, 300_000);
afterAll(() => net?.stop());

const A = () => addressesFromDeployment(net.deployment);
const read = (address: Hex, abi: readonly unknown[], functionName: string, args: unknown[]) =>
  pc.readContract({ address, abi: abi as never, functionName, args } as never) as Promise<any>;

describe("SDK digests equal the contracts' own", () => {
  it("Document digest + shipmentId", async () => {
    const m = {
      carrierId: net.deployment.carrierId, blNumber: "BL4471", documentHash: keccak256(stringToBytes("doc")), exporterIdentity: net.deployment.exporterIdentity,
      importer: privateKeyToAccount(net.keys.importer).address, amount: 1_000_000n, verifyDeadline: 1_900_000_000n, version: 1, sigDeadline: 1_800_000_000n,
    };
    expect(documentDigest(chainId, A().registry, m)).toBe(await read(A().registry, onceRegistryAbi, "documentDigest", [m]));
    expect(shipmentIdOf(m.carrierId, "BL4471")).toBe(await read(A().registry, onceRegistryAbi, "shipmentIdOf", [m.carrierId, "BL4471"]));
  });
  it("Delivery / Failure / Reroute digests", async () => {
    const id = keccak256(stringToBytes("s"));
    expect(deliveryDigest(chainId, A().settlement, { shipmentId: id, version: 3, sigDeadline: 77n })).toBe(await read(A().settlement, onceSettlementAbi, "deliveryDigest", [id, 3, 77n]));
    expect(failureDigest(chainId, A().settlement, { shipmentId: id, version: 3, sigDeadline: 77n })).toBe(await read(A().settlement, onceSettlementAbi, "failureDigest", [id, 3, 77n]));
    const np = privateKeyToAccount(net.keys.exporterNew).address;
    expect(rerouteDigest(chainId, A().identity, { id, newPayout: np, nonce: 5n, sigDeadline: 9n })).toBe(await read(A().identity, paymentIdentityAbi, "rerouteDigest", [id, np, 5n, 9n]));
  });
  it("EIP-3009 nonce equals OnceSettlement.authorizationNonce", async () => {
    const p = { shipmentId: keccak256(stringToBytes("x")), version: 2, payer: privateKeyToAccount(net.keys.importer).address, amount: 123_456n, attemptId: keccak256(stringToBytes("a")) };
    expect(authorizationNonce({ chainId, settlement: A().settlement, ...p })).toBe(
      await read(A().settlement, onceSettlementAbi, "authorizationNonce", [p.shipmentId, p.version, p.payer, p.amount, p.attemptId]),
    );
  });
});

describe("SDK writes against the fork", () => {
  it("registers a document with real ML-DSA, previews the waterfall like the contract", async () => {
    const carrier = createWalletClient({ account: privateKeyToAccount(net.keys.carrier), chain: aevumTestnet, transport: http(net.url) });
    const pq = pqSignerFromSeed(net.seeds.carrier);
    const t = (await pc.getBlock()).timestamp;
    const content = blDocument({ amount: "500000", blNumber: "BL1001", carrierId: net.deployment.carrierId, exporterIdentity: net.deployment.exporterIdentity, importer: privateKeyToAccount(net.keys.importer).address,
      cargo: { description: "Cocoa beans", grossWeightKg: "25000", hsCode: "180100", quantity: "400", unit: "bags" }, consignee: "Importer Ltd", shipper: "Exporter Ltd",
      issueDate: "2026-12-10", portOfLoading: "NGAPP", portOfDischarge: "NLRTM", vessel: "MV Example", voyage: "042W" });
    const signed = await once.documents.sign({
      carrierId: net.deployment.carrierId, blNumber: content.blNumber, documentHash: once.documents.hashContent(content),
      exporterIdentity: net.deployment.exporterIdentity, importer: privateKeyToAccount(net.keys.importer).address,
      amount: 500_000n, verifyDeadline: t + 86_400n, version: 1, sigDeadline: t + 3600n,
    }, pq, { wallet: carrier });
    const v = await once.documents.verify(signed, { ecdsaSigner: carrier.account.address, mldsaPkHash: pq.publicKeyHash });
    expect(v).toMatchObject({ ecdsaOk: true, pqOk: true, digestOk: true, status: "Document signature valid" });
    const { receipt } = await once.documents.register(signed, undefined, { wallet: carrier });
    expect(receipt.status).toBe("success");
    const id = once.documents.shipmentId(net.deployment.carrierId, "bl-1001");
    expect((await once.documents.get(id)).stateName).toBe("Registered");
    const local = await once.settlement.previewWaterfall(id);
    const [, , fee, exp] = await read(A().settlement, onceSettlementAbi, "previewWaterfall", [id, 500_000n]);
    expect([local.fee, local.exporter]).toEqual([fee, exp]);
  }, 120_000);

  it("explains a revert in plain language", async () => {
    const exporter = createWalletClient({ account: privateKeyToAccount(net.keys.importer), chain: aevumTestnet, transport: http(net.url) });
    const id = once.documents.shipmentId(net.deployment.carrierId, "BL1001");
    const err = await once.finance.openClaim({ shipmentId: id, target: 100n, repayment: 110n, expiry: 4_000_000_000n, maxContributors: 1 }, { wallet: exporter }).catch((e) => e);
    expect(once.explainError(err)).toEqual({ name: "NotExporter", message: "Only the exporter's current payout wallet can open financing." });
  }, 60_000);
});
