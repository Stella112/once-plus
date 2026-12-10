// Register the ONCE agent in Aevum's ERC-8004 Identity Registry. PLAN by default (no tx). `--send` broadcasts ONE
// legacy tx from DEPLOYER on Aevum testnet (public, on shared infrastructure; run only with the human's OK).
import { createPublicClient, createWalletClient, decodeEventLog, http, toHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { aevumTestnet, erc8004IdentityAbi, ERC8004_IDENTITY_REGISTRY_AEVUM, prepareErc8004Register } from "@once/sdk";
import { appendFileSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "../probe/lib.ts";

const card = {
  name: "ONCE settlement agent",
  description: "MCP tools for ONCE trade-finance obligations on QDay Aevum testnet: verify obligations, prepare financing and settlement, relay importer-signed settlements under ML-DSA-signed mandates. Testnet only.",
  services: [{ name: "MCP", endpoint: "stdio:once-mcp (packages/mcp)", version: "0.1.0" }],
};
const agentURI = `data:application/json;base64,${Buffer.from(JSON.stringify(card)).toString("base64")}`;
const tx = prepareErc8004Register(agentURI);
console.log(`registry ${ERC8004_IDENTITY_REGISTRY_AEVUM}\nagent card ${JSON.stringify(card)}\ncalldata ${tx.data.length / 2 - 1} bytes`);
if (!process.argv.includes("--send")) { console.log("PLAN ONLY (pass --send to broadcast)"); process.exit(0); }
const pk = process.env.DEPLOYER_PK as Hex | undefined;
if (!pk) throw new Error("DEPLOYER_PK missing from .env");
const pc = createPublicClient({ chain: aevumTestnet, transport: http() });
const w = createWalletClient({ account: privateKeyToAccount(pk), chain: aevumTestnet, transport: http() });
const hash = await w.sendTransaction({ ...tx, type: "legacy", gasPrice: await pc.getGasPrice() });
const r = await pc.waitForTransactionReceipt({ hash });
const ev = r.logs.flatMap((l) => { try { return [decodeEventLog({ abi: erc8004IdentityAbi, ...l })]; } catch { return []; } }).find((e) => e.eventName === "Registered");
const agentId = (ev?.args as { agentId?: bigint } | undefined)?.agentId;
const owner = agentId !== undefined ? await pc.readContract({ address: ERC8004_IDENTITY_REGISTRY_AEVUM, abi: erc8004IdentityAbi, functionName: "ownerOf", args: [agentId] }) : null;
console.log(`status ${r.status} tx ${hash} agentId ${agentId} owner ${owner}`);
appendFileSync(path.join(repoRoot, "docs", "EVIDENCE.md"), `\n## ERC-8004 registration (${new Date().toISOString()})\n\nAgent "ONCE settlement agent" registered in the ERC-8004 Identity Registry \`${ERC8004_IDENTITY_REGISTRY_AEVUM}\`: tx \`${hash}\` (status ${r.status}, gas ${r.gasUsed}), agentId **${agentId}**, ownerOf → \`${owner}\` (DEPLOYER). Card (data: URI): \`${toHex(JSON.stringify(card)).slice(0, 18)}…\`.\n`);
