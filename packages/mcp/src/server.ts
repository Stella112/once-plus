#!/usr/bin/env node
// ONCE MCP server (stdio). Read tools are open; write tools need an ML-DSA-signed agent mandate (scope, max amount,
// expiry), checked here and recorded by hash in data/mandates/ledger.jsonl. The agent never holds user keys:
// write tools return unsigned transactions / typed data, or relay an authorization the user already signed.
//
// Env: ONCE_NETWORK=aevum|local, ONCE_RPC_URL (local), RELAYER_PK (relay only; read by name from repo .env on aevum),
//      ONCE_MANDATE_KEYS="<mldsaPkHash>:<principalAddress>,..." (ML-DSA keys allowed to sign mandates, bound to principals).
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createPublicClient, createWalletClient, http, keccak256, stringToBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  addressesFromDeployment, aevumTestnet, checkMandate, mandateHash, createOnce, explainError, MandateError, receiveWithAuthorizationTypes,
  tusd8Domain, type DeploymentFile, type MandateScope, type SignedAuthorization, type SignedMandate,
} from "@once/sdk";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const network = process.env.ONCE_NETWORK === "local" ? "local" : "aevum";
const rpcUrl = network === "local" ? (process.env.ONCE_RPC_URL ?? "http://127.0.0.1:8545") : (process.env.AEVUM_RPC_URL ?? "https://rpc-test.qday.info");
const dep = JSON.parse(readFileSync(path.join(repoRoot, "deployments", `${network}.json`), "utf8")) as DeploymentFile;
const secret = (name: "RELAYER_PK") => process.env[name] || (network === "aevum" && existsSync(path.join(repoRoot, ".env")) ? parse(readFileSync(path.join(repoRoot, ".env")))[name] : undefined);

const pc = createPublicClient({ chain: aevumTestnet, transport: http(rpcUrl) });
const relayerPk = secret("RELAYER_PK") as Hex | undefined;
const relayer = relayerPk ? createWalletClient({ account: privateKeyToAccount(relayerPk), chain: aevumTestnet, transport: http(rpcUrl) }) : undefined;
const once = createOnce({ chainId: dep.chainId, publicClient: pc as never, addresses: addressesFromDeployment(dep), startBlock: BigInt(dep.startBlock), wallet: relayer });

const trusted: Record<string, Address> = Object.fromEntries(
  (process.env.ONCE_MANDATE_KEYS ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => { const [h, a] = x.split(":"); return [h.toLowerCase(), a as Address]; }),
);
const ledgerDir = path.join(repoRoot, "data", "mandates");
function record(entry: Record<string, unknown>) {
  mkdirSync(ledgerDir, { recursive: true });
  appendFileSync(path.join(ledgerDir, `ledger-${network}.jsonl`), JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
}

const text = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2) }] });
const fail = (msg: string, code = "Error") => ({ isError: true, content: [{ type: "text" as const, text: JSON.stringify({ error: msg, code }) }] });
const hex32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/);
const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const mandateSchema = z.object({
  mandate: z.object({
    v: z.literal("once.mandate.v1"), agent: z.string().min(1).max(128), principal: addr, chainId: z.number().int(),
    scope: z.array(z.enum(["request_financing", "prepare_settlement", "relay_authorized_settlement"])).min(1),
    maxAmount: z.string().regex(/^\d+$/), expiry: z.number().int(), nonce: hex32,
  }),
  publicKey: z.string().regex(/^0x[0-9a-fA-F]+$/), signature: z.string().regex(/^0x[0-9a-fA-F]+$/),
}).describe("ML-DSA-65-signed agent mandate (once.mandate.v1)");

/** Run a write tool under a mandate: check, record by hash (also refusals), then act. */
async function underMandate(tool: MandateScope, sm: unknown, amount: bigint, principal: Address | undefined, act: () => Promise<unknown>) {
  const now = Number((await pc.getBlock()).timestamp);
  let h: Hex | undefined;
  try {
    h = checkMandate(sm as SignedMandate, { scope: tool, amount, chainId: dep.chainId, now, principal }, trusted);
  } catch (e) {
    const code = e instanceof MandateError ? e.code : "BadMandate";
    record({ tool, outcome: "refused", code, mandateHash: (() => { try { return mandateHash((sm as SignedMandate).mandate); } catch { return null; } })() });
    return fail((e as Error).message, code);
  }
  try {
    const out = await act();
    record({ tool, outcome: "ok", mandateHash: h, amount: amount.toString(), agent: (sm as SignedMandate).mandate.agent });
    return text({ mandateHash: h, ...(out as object) });
  } catch (e) {
    const x = explainError(e);
    record({ tool, outcome: "failed", mandateHash: h, code: x.name });
    return fail(x.message, x.name);
  }
}

const server = new McpServer({ name: "once", version: "0.1.0" });

server.registerTool("verify_obligation", {
  title: "Verify a ONCE obligation",
  description: "Read a shipment's on-chain obligation: state, document hash, importer, amount, claim, escrow, BL controller and waterfall preview. Read-only.",
  inputSchema: { shipmentId: hex32.optional(), bl: z.string().optional().describe("BL number (uses the deployment's demo carrier)") },
}, async ({ shipmentId, bl }) => {
  const id = (shipmentId ?? (bl ? once.documents.shipmentId(dep.carrierId, bl) : undefined)) as Hex | undefined;
  if (!id) return fail("give shipmentId or bl");
  const o = await once.obligations.get(id);
  if (!o.exists) return fail("No shipment with this id.", "UnknownShipment");
  const b = await pc.getBlock();
  return text({ ...o, lastVerifiedOnChain: { block: b.number, time: new Date(Number(b.timestamp) * 1000).toISOString() } });
});

server.registerTool("get_claim", {
  title: "Get financing claim",
  description: "Read the financing claim and lender contributions for a shipment. Read-only.",
  inputSchema: { shipmentId: hex32 },
}, async ({ shipmentId }) => {
  const [claim, contributions] = await Promise.all([once.finance.claim(shipmentId as Hex), once.finance.contributions(shipmentId as Hex)]);
  return claim.exists ? text({ claim, contributions }) : fail("This shipment has no financing claim.", "NoClaim");
});

server.registerTool("get_receipt", {
  title: "Get settlement receipt",
  description: "Find the settlement transaction for a shipment (≤1,000-block log windows) and return its decoded distributions. Read-only.",
  inputSchema: { shipmentId: hex32 },
}, async ({ shipmentId }) => {
  const r = await once.receipts.find(shipmentId as Hex);
  if (!r) return fail("No settlement found for this shipment.", "NoReceipt");
  const fin = await once.finality.status(r.txHash).then((f) => f.status).catch(() => "Unknown");
  return text({ receipt: once.receipts.json(r), digest: once.receipts.digest(r), finality: fin });
});

server.registerTool("request_financing", {
  title: "Request financing (prepare)",
  description: "Prepare an UNSIGNED openClaim transaction for the exporter to sign. Needs a mandate with scope request_financing; target counts against maxAmount; the mandate principal must be the exporter's current payout wallet.",
  inputSchema: {
    mandate: mandateSchema, shipmentId: hex32, target: z.string().regex(/^\d+$/), repayment: z.string().regex(/^\d+$/),
    expiryMinutes: z.number().int().min(1).max(60 * 24 * 30), maxContributors: z.number().int().min(1).max(20),
  },
}, async (a) => {
  const s = await once.documents.get(a.shipmentId as Hex);
  if (s.state === 0) return fail("No shipment with this id.", "UnknownShipment");
  const payout = await once.identities.payoutOf(s.exporterIdentity);
  if (!payout) return fail("Payouts are frozen while a payout change (Reroute) is pending.", "IdentityFrozen");
  return underMandate("request_financing", a.mandate, BigInt(a.target), payout, async () => {
    const expiry = (await pc.getBlock()).timestamp + BigInt(a.expiryMinutes * 60);
    const tx = once.finance.prepareOpenClaim({ shipmentId: a.shipmentId as Hex, target: BigInt(a.target), repayment: BigInt(a.repayment), expiry, maxContributors: a.maxContributors });
    return { signer: payout, tx, note: "Unsigned. The exporter signs and sends it with their own wallet (legacy tx on Aevum)." };
  });
});

server.registerTool("prepare_settlement", {
  title: "Prepare settlement (typed data)",
  description: "Return the EIP-3009 ReceiveWithAuthorization typed data the importer must sign to settle (or escrow) a shipment, plus the waterfall preview. Needs a mandate with scope prepare_settlement whose principal is the importer.",
  inputSchema: { mandate: mandateSchema, shipmentId: hex32, kind: z.enum(["settle", "deposit"]).default("settle"), validMinutes: z.number().int().min(1).max(1440).default(60) },
}, async (a) => {
  const s = await once.documents.get(a.shipmentId as Hex);
  if (s.state === 0) return fail("No shipment with this id.", "UnknownShipment");
  return underMandate("prepare_settlement", a.mandate, s.amount, s.importer, async () => {
    const attemptId = keccak256(stringToBytes(`${a.shipmentId}:${a.kind}:${Date.now()}`));
    const validBefore = (await pc.getBlock()).timestamp + BigInt(a.validMinutes * 60);
    const nonce = once.settlement.nonce({ shipmentId: a.shipmentId as Hex, version: s.version, payer: s.importer, amount: s.amount, attemptId });
    const preview = a.kind === "settle" ? await once.settlement.previewWaterfall(a.shipmentId as Hex).catch(() => null) : null;
    return {
      typedData: {
        domain: tusd8Domain(dep.chainId, dep.tUSD8), types: receiveWithAuthorizationTypes, primaryType: "ReceiveWithAuthorization",
        message: { from: s.importer, to: once.addresses.settlement, value: s.amount, validAfter: 0n, validBefore, nonce },
      },
      binding: { chainId: dep.chainId, token: dep.tUSD8, settlement: once.addresses.settlement, shipmentId: a.shipmentId, version: s.version, attemptId },
      kind: a.kind === "deposit" ? "once.deposit.v1" : "once.settle.v1",
      waterfallPreview: preview,
      note: "The importer signs typedData with their own wallet, then passes {binding, kind, from, to, value, validAfter, validBefore, nonce, v, r, s} to relay_authorized_settlement.",
    };
  });
});

server.registerTool("relay_authorized_settlement", {
  title: "Relay an importer-signed settlement",
  description: "Submit an importer-signed EIP-3009 authorization through the relayer (gas only). Needs a mandate with scope relay_authorized_settlement whose principal is the payer. The contract re-derives the nonce, so the relayer cannot change who is paid.",
  inputSchema: {
    mandate: mandateSchema,
    authorization: z.object({
      kind: z.enum(["once.settle.v1", "once.deposit.v1"]),
      binding: z.object({ chainId: z.number().int(), token: addr, settlement: addr, shipmentId: hex32, version: z.number().int(), attemptId: hex32 }),
      from: addr, to: addr, value: z.string().regex(/^\d+$/), validAfter: z.string().regex(/^\d+$/), validBefore: z.string().regex(/^\d+$/),
      nonce: hex32, v: z.number().int(), r: hex32, s: hex32,
    }),
  },
}, async (a) => {
  if (!relayer) return fail("relayer not configured on this server", "NoRelayer");
  const auth = a.authorization as unknown as SignedAuthorization;
  if (auth.binding.settlement.toLowerCase() !== once.addresses.settlement.toLowerCase() || auth.to.toLowerCase() !== once.addresses.settlement.toLowerCase())
    return fail("authorization is not for this ONCE settlement contract", "WrongContract");
  const expected = once.settlement.nonce({ shipmentId: auth.binding.shipmentId, version: auth.binding.version, payer: auth.from, amount: BigInt(auth.value), attemptId: auth.binding.attemptId });
  if (expected !== auth.nonce) return fail("nonce does not match the obligation binding", "BadNonce");
  return underMandate("relay_authorized_settlement", a.mandate, BigInt(auth.value), auth.from, async () => {
    const { hash } = auth.kind === "once.deposit.v1" ? await once.settlement.deposit(auth) : await once.settlement.settle(auth);
    const receipt = auth.kind === "once.settle.v1" ? once.receipts.json(await once.receipts.fromTx(hash)) : null;
    return { status: auth.kind === "once.settle.v1" ? "Payment confirmed" : "Escrow deposit confirmed", hash, receipt };
  });
});

await server.connect(new StdioServerTransport());
console.error(`once-mcp ready (${network}, ${Object.keys(trusted).length} mandate key(s), relayer ${relayer ? "on" : "off"})`);
