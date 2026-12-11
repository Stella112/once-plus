// The payer signs ONE tUSD8 authorization (no gas, works offline) and a relayer submits it. Run: pnpm example:pay <shipmentId>
// Needs IMPORTER_PK in the environment (testnet key) and a ONCE relayer (default http://localhost:3000).
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { addressesFromDeployment, aevumTestnet, createOnce } from "@once/sdk";

const dep = JSON.parse(readFileSync(new URL("../../deployments/aevum.json", import.meta.url), "utf8"));
const wallet = createWalletClient({ account: privateKeyToAccount(process.env.IMPORTER_PK as Hex), chain: aevumTestnet, transport: http() });
const once = createOnce({ chainId: 44005, addresses: addressesFromDeployment(dep), wallet, publicClient: createPublicClient({ chain: aevumTestnet, transport: http() }) as never });

const shipmentId = process.argv[2] as Hex;
const s = await once.documents.get(shipmentId);
const auth = await once.offline.sign({ shipmentId, amount: s.amount, version: s.version }); // one signature, no gas
const r = await once.offline.relay(process.env.ONCE_API ?? "http://localhost:3000", auth);
console.log(r.status, `https://explorer-test.qday.info/tx/${r.hash}`);
