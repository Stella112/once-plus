// pnpm mcp:demo — an MCP client drives the ONCE MCP server (stdio) against an anvil fork of Aevum.
// Gate T6: list tools, a read call, prepare calls; plus a relayed settlement and mandate refusals.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createPublicClient, createWalletClient, http, keccak256, parseSignature, stringToBytes, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { addressesFromDeployment, aevumTestnet, createOnce, pqSignerFromSeed, signMandate, type Mandate } from "@once/sdk";
import { startLocal } from "../../../tools/anvil/local.ts";

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const net = await startLocal(8550);
let ok = false;
let client: Client | undefined;
try {
  const pc = createPublicClient({ chain: aevumTestnet, transport: http(net.url) });
  const W = (k: Hex) => createWalletClient({ account: privateKeyToAccount(k), chain: aevumTestnet, transport: http(net.url) });
  const [carrier, exporter, importer] = [net.keys.carrier, net.keys.exporter, net.keys.importer].map(W);
  const once = createOnce({ chainId: 44005, publicClient: pc as never, addresses: addressesFromDeployment(net.deployment), startBlock: BigInt(net.deployment.startBlock) });
  const t = (await pc.getBlock()).timestamp;
  const pq = pqSignerFromSeed(net.seeds.carrier);
  const reg = async (bl: string, amount: bigint) => {
    const d = await once.documents.sign({ carrierId: net.deployment.carrierId, blNumber: bl, documentHash: keccak256(stringToBytes(bl)), exporterIdentity: net.deployment.exporterIdentity,
      importer: importer.account.address, amount, verifyDeadline: t + 86_400n, version: 1, sigDeadline: t + 3600n }, pq, { wallet: carrier });
    await once.documents.register(d, undefined, { wallet: carrier });
    return once.documents.shipmentId(net.deployment.carrierId, bl);
  };
  const s1 = await reg("MCP1", 300_000n);
  await once.settlement.confirmDelivery(s1, { wallet: carrier });
  const s2 = await reg("MCP2", 500_000n);

  // Principals' ML-DSA mandate keys (fork test seeds); the server trusts them only via ONCE_MANDATE_KEYS.
  const impPq = pqSignerFromSeed(keccak256(stringToBytes("ONCE-LOCAL-IMPORTER-MANDATE-SEED")));
  const expPq = pqSignerFromSeed(keccak256(stringToBytes("ONCE-LOCAL-EXPORTER-MANDATE-SEED")));
  const mandate = (principal: Hex, scope: Mandate["scope"], maxAmount: string, expiry = Number(t) + 3600): Mandate =>
    ({ v: "once.mandate.v1", agent: "demo-agent", principal, chainId: 44005, scope, maxAmount, expiry, nonce: keccak256(stringToBytes(`${principal}${scope}${maxAmount}${expiry}`)) });
  const mImp = await signMandate(mandate(importer.account.address, ["prepare_settlement", "relay_authorized_settlement"], "1000000"), impPq);
  const mExp = await signMandate(mandate(exporter.account.address, ["request_financing"], "400000"), expPq);

  const transport = new StdioClientTransport({
    command: "npx", args: ["tsx", "src/server.ts"], cwd: pkg, stderr: "inherit",
    env: { ...(process.env as Record<string, string>), ONCE_NETWORK: "local", ONCE_RPC_URL: net.url, RELAYER_PK: net.keys.relayer,
      ONCE_MANDATE_KEYS: `${impPq.publicKeyHash}:${importer.account.address},${expPq.publicKeyHash}:${exporter.account.address}` },
  });
  client = new Client({ name: "once-demo-client", version: "0.1.0" });
  await client.connect(transport);
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client!.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
    return { isError: !!r.isError, body: JSON.parse(r.content[0].text) };
  };
  const must = (c: { isError: boolean; body: any }, what: string) => { if (c.isError) throw new Error(`${what}: ${JSON.stringify(c.body)}`); return c.body; };

  const tools = await client.listTools();
  console.log(`[1] tools: ${tools.tools.map((x) => x.name).join(", ")}`);

  const v = must(await call("verify_obligation", { bl: "MCP1" }), "verify_obligation");
  console.log(`[2] read verify_obligation MCP1 → state ${v.shipment.stateName}, amount ${v.shipment.amount}, last verified block ${v.lastVerifiedOnChain.block}`);

  const rf = must(await call("request_financing", { mandate: mExp, shipmentId: s2, target: "350000", repayment: "367500", expiryMinutes: 30, maxContributors: 5 }), "request_financing");
  const sent = await exporter.sendTransaction({ to: rf.tx.to, data: rf.tx.data, type: "legacy", gasPrice: await pc.getGasPrice(), chain: null } as never);
  await pc.waitForTransactionReceipt({ hash: sent });
  const claim = must(await call("get_claim", { shipmentId: s2 }), "get_claim");
  console.log(`[3] prepare request_financing (mandate ${rf.mandateHash.slice(0, 10)}…) → unsigned tx signed by exporter → claim target ${claim.claim.target}, open`);

  const ps = must(await call("prepare_settlement", { mandate: mImp, shipmentId: s1 }), "prepare_settlement");
  const m = ps.typedData.message;
  const msg = { ...m, value: BigInt(m.value), validAfter: BigInt(m.validAfter), validBefore: BigInt(m.validBefore) };
  const sig = await importer.signTypedData({ domain: ps.typedData.domain, types: ps.typedData.types, primaryType: "ReceiveWithAuthorization", message: msg });
  const { v: vv, r, s } = parseSignature(sig);
  console.log(`[4] prepare prepare_settlement → typed data (value ${m.value}, nonce ${m.nonce.slice(0, 10)}…), importer signed locally`);

  const auth = { kind: ps.kind, binding: ps.binding, from: m.from, to: m.to, value: m.value, validAfter: m.validAfter, validBefore: m.validBefore, nonce: m.nonce, v: Number(vv), r, s };
  const relayed = must(await call("relay_authorized_settlement", { mandate: mImp, authorization: auth }), "relay");
  console.log(`[5] relay_authorized_settlement → ${relayed.status} tx ${relayed.hash.slice(0, 12)}… ${relayed.receipt.distributions.map((d: any) => `${d.kind}=${d.amount}`).join(" ")}`);

  const rc = must(await call("get_receipt", { shipmentId: s1 }), "get_receipt");
  console.log(`[6] read get_receipt → ${rc.receipt.distributions.length} distributions, digest ${rc.digest.slice(0, 12)}…`);

  const over = await call("prepare_settlement", { mandate: await signMandate(mandate(importer.account.address, ["prepare_settlement"], "1000"), impPq), shipmentId: s2 });
  const expired = await call("prepare_settlement", { mandate: await signMandate(mandate(importer.account.address, ["prepare_settlement"], "9999999", Number(t) - 10), impPq), shipmentId: s2 });
  const scope = await call("request_financing", { mandate: mImp, shipmentId: s2, target: "1", repayment: "2", expiryMinutes: 5, maxContributors: 1 });
  const rogue = pqSignerFromSeed(keccak256(stringToBytes("rogue")));
  const untrusted = await call("prepare_settlement", { mandate: await signMandate(mandate(importer.account.address, ["prepare_settlement"], "9999999"), rogue), shipmentId: s2 });
  const forged = await call("prepare_settlement", { mandate: { ...mImp, mandate: { ...mImp.mandate, maxAmount: "99999999" } }, shipmentId: s2 });
  const refusals = { over, expired, scope, untrusted, forged };
  for (const [k, x] of Object.entries(refusals)) if (!x.isError) throw new Error(`${k} mandate was accepted`);
  console.log(`[7] refused: ${Object.entries(refusals).map(([k, x]) => `${k}=${x.body.code}`).join(" ")}`);

  const ledger = readFileSync(path.resolve(pkg, "..", "..", "data", "mandates", "ledger-local.jsonl"), "utf8").trim().split("\n").slice(-8);
  console.log(`[8] mandate ledger (last ${ledger.length} lines, recorded by hash):\n    ${ledger.join("\n    ")}`);
  ok = true;
} finally {
  await client?.close().catch(() => {});
  net.stop();
}
console.log(ok ? "MCP DEMO PASS" : "MCP DEMO FAIL");
process.exit(ok ? 0 : 1);
