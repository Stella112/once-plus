import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Address, Hex } from "viem";
import { addressesFromDeployment, type DeploymentFile, type OnceAddresses } from "@once/sdk";

/** Public (non-secret) deployment facts handed to client components. */
export interface PublicDeployment {
  network: "aevum" | "local";
  chainId: number;
  startBlock: string;
  addresses: OnceAddresses;
  carrierId: Hex;
  exporterIdentity: Hex;
  explorer: string | null;
  feeReserve?: Address;
}
export function publicDeployment(): PublicDeployment {
  const network = process.env.ONCE_NETWORK === "local" ? "local" : "aevum";
  const d = JSON.parse(readFileSync(path.join(process.env.ONCE_REPO_ROOT ?? path.resolve(process.cwd(), "..", ".."), "deployments", `${network}.json`), "utf8")) as DeploymentFile;
  return {
    network, chainId: d.chainId, startBlock: String(d.startBlock), addresses: addressesFromDeployment(d),
    carrierId: d.carrierId, exporterIdentity: d.exporterIdentity,
    explorer: network === "aevum" ? "https://explorer-test.qday.info" : null,
  };
}
