// Check any ONCE obligation on Aevum testnet: no wallet, no login. Run: pnpm example:verify [shipmentId]
import { readFileSync } from "node:fs";
import { createPublicClient, http, type Hex } from "viem";
import { addressesFromDeployment, aevumTestnet, createOnce } from "@once/sdk";

const dep = JSON.parse(readFileSync(new URL("../../deployments/aevum.json", import.meta.url), "utf8"));
const once = createOnce({ chainId: 44005, addresses: addressesFromDeployment(dep), startBlock: BigInt(dep.startBlock),
  publicClient: createPublicClient({ chain: aevumTestnet, transport: http() }) as never });

const id = (process.argv[2] ?? "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b") as Hex; // BL-4471
const v = await once.obligations.verify(id);
console.log(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x), 2));
