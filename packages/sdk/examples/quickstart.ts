// pnpm sdk:quickstart — read-only: look up the live BL4471 obligation and verify its receipt on Aevum testnet.
import { createPublicClient, http } from "viem";
import { readFileSync } from "node:fs";
import { addressesFromDeployment, aevumTestnet, createOnce } from "../src/index.ts";

const deployment = JSON.parse(readFileSync(new URL("../../../deployments/aevum.json", import.meta.url), "utf8"));
const once = createOnce({
  chainId: 44005,
  publicClient: createPublicClient({ chain: aevumTestnet, transport: http() }) as never,
  addresses: addressesFromDeployment(deployment),
  startBlock: BigInt(deployment.startBlock),
});

const id = "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b" as const; // BL4471
const s = await once.documents.get(id);
console.log("state", s.stateName, "amount", s.amount);
const receipt = await once.receipts.find(id);
for (const d of receipt!.distributions) console.log(d.kind, d.recipient, d.amount);
console.log("finality", await once.finality.status(receipt!.txHash));
