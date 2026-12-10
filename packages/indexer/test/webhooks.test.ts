// Webhook receiver test: a real HTTP receiver verifies every ML-DSA-65 signature from the indexer, after a full flow on an anvil fork.
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPublicClient, createWalletClient, http, keccak256, stringToBytes, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { addressesFromDeployment, aevumTestnet, createOnce, pqSignerFromSeed, verifyWebhook, type Finality } from "@once/sdk";
import { startLocal, type LocalNet } from "../../../tools/anvil/local.ts";
import { Indexer, type WebhookPayload } from "../src/indexer.ts";

let net: LocalNet;
let srv: Server;
const got: { body: string; headers: Record<string, string>; verdict: ReturnType<typeof verifyWebhook> }[] = [];
const indexerKey = pqSignerFromSeed(keccak256(stringToBytes("ONCE-LOCAL-INDEXER-SEED")));
let ix: Indexer;
let finalityAnswer: Finality = "Sequenced";
let first: WebhookPayload[] = [];

beforeAll(async () => {
  srv = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => {
      const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)]));
      const verdict = verifyWebhook({ body, headers, publicKey: indexerKey.publicKey });
      got.push({ body, headers, verdict });
      res.writeHead(verdict.ok ? 204 : 401).end();
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const port = (srv.address() as { port: number }).port;

  net = await startLocal(8551);
  const pc = createPublicClient({ chain: aevumTestnet, transport: http(net.url) });
  const W = (k: Hex) => createWalletClient({ account: privateKeyToAccount(k), chain: aevumTestnet, transport: http(net.url) });
  const [carrier, exporter, lA, importer, relayer, approver] = [net.keys.carrier, net.keys.exporter, net.keys.lenderA, net.keys.importer, net.keys.relayer, net.keys.approver].map(W);
  const once = createOnce({ chainId: 44005, publicClient: pc as never, addresses: addressesFromDeployment(net.deployment) });
  const t = (await pc.getBlock()).timestamp;
  const pq = pqSignerFromSeed(net.seeds.carrier);
  const reg = async (bl: string, amount: bigint) => {
    const d = await once.documents.sign({ carrierId: net.deployment.carrierId, blNumber: bl, documentHash: keccak256(stringToBytes(bl)), exporterIdentity: net.deployment.exporterIdentity,
      importer: importer.account.address, amount, verifyDeadline: t + 86_400n, version: 1, sigDeadline: t + 3600n }, pq, { wallet: carrier });
    await once.documents.register(d, undefined, { wallet: carrier });
    return once.documents.shipmentId(net.deployment.carrierId, bl);
  };
  // shipment 1: financed by one lender, delivered, settled
  const s1 = await reg("WH1", 1_000_000n);
  await once.finance.openClaim({ shipmentId: s1, target: 400_000n, repayment: 420_000n, expiry: t + 3600n, maxContributors: 2 }, { wallet: exporter });
  await once.finance.contribute(s1, 400_000n, { wallet: lA });
  await once.settlement.confirmDelivery(s1, { wallet: carrier });
  await once.settlement.settle(await once.settlement.authorize({ shipmentId: s1 }, { wallet: importer }), { wallet: relayer });
  // shipment 2: escrowed, failure attested by the verifier (ML-DSA), refunded
  const s2 = await reg("WH2", 200_000n);
  await once.settlement.deposit(await once.settlement.authorize({ shipmentId: s2, kind: "once.deposit.v1" }, { wallet: importer }), { wallet: relayer });
  await once.refunds.refund(await once.refunds.attestFailure(s2, pqSignerFromSeed(net.seeds.verifier)), { wallet: relayer });
  // payout change: recovery ML-DSA request → approve → delay → execute
  const newPayout = privateKeyToAccount(net.keys.exporterNew).address;
  await once.identities.requestReroute({ id: net.deployment.exporterIdentity, newPayout, sigDeadline: t + 3600n, recovery: pqSignerFromSeed(net.seeds.recovery) }, { wallet: approver });
  await once.identities.approveReroute(net.deployment.exporterIdentity, { wallet: approver });
  for (const [m, p] of [["evm_increaseTime", [61]], ["evm_mine", []]] as const) await pc.request({ method: m as never, params: p as never });
  await once.identities.executeReroute(net.deployment.exporterIdentity, { wallet: approver });

  ix = new Indexer({
    publicClient: pc as never, chainId: 44005, addresses: addressesFromDeployment(net.deployment), startBlock: BigInt(net.deployment.startBlock),
    signer: indexerKey, webhookUrls: [`http://127.0.0.1:${port}/hook`], finality: async () => finalityAnswer,
  });
  first = await ix.pollOnce();
}, 300_000);
afterAll(() => { net?.stop(); srv?.close(); });

describe("indexer webhooks", () => {
  it("emits the lifecycle events, each with a valid ML-DSA-65 X-Once-Signature", () => {
    expect(first.map((p) => p.type)).toEqual(["claim.funded", "settlement.confirmed", "refund.executed", "reroute.requested", "reroute.completed"]);
    expect(got).toHaveLength(5);
    for (const g of got) {
      expect(g.verdict).toEqual({ ok: true });
      expect(g.headers["x-once-signature"].length).toBe(2 + 3309 * 2);
      expect(g.headers["x-once-key-hash"]).toBe(indexerKey.publicKeyHash);
    }
    expect(ix.state.delivered).toBe(5);
  });
  it("settlement.pq_final only once the batch is ZK-verified", async () => {
    expect(await ix.pollOnce()).toEqual([]); // still Sequenced
    finalityAnswer = "ZkVerified";
    const p = await ix.pollOnce();
    expect(p.map((x) => x.type)).toEqual(["settlement.pq_final"]);
    expect(got.at(-1)!.verdict.ok).toBe(true);
    expect(await ix.pollOnce()).toEqual([]); // emitted once
  });
  it("receiver rejects tampered body, wrong key, stale timestamp, missing headers", () => {
    const g = got[1];
    const tampered = g.body.replace(/"amount":"(\d+)"/, (_m, a) => `"amount":"${BigInt(a) + 1n}"`);
    expect(tampered).not.toBe(g.body);
    expect(verifyWebhook({ body: tampered, headers: g.headers, publicKey: indexerKey.publicKey })).toMatchObject({ ok: false, reason: "bad ML-DSA-65 signature" });
    expect(verifyWebhook({ body: g.body, headers: g.headers, publicKey: pqSignerFromSeed(keccak256(stringToBytes("other"))).publicKey }).ok).toBe(false);
    expect(verifyWebhook({ body: g.body, headers: g.headers, publicKey: indexerKey.publicKey, now: Number(g.headers["x-once-timestamp"]) + 3600 })).toMatchObject({ ok: false, reason: "stale or future timestamp (replay protection)" });
    expect(verifyWebhook({ body: g.body, headers: {}, publicKey: indexerKey.publicKey }).ok).toBe(false);
  });
});
