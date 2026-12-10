import { defineChain, type Address, type Hex } from "viem";
import type { OnceAddresses } from "./client.ts";

/** QDay Aevum testnet (chain 44005; legacy txs; HTTPS RPC only). Verified in docs/VERIFICATION.md P1. */
export const aevumTestnet = defineChain({
  id: 44005,
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc-test.qday.info"] } },
  blockExplorers: { default: { name: "Aevum Explorer", url: "https://explorer-test.qday.info" } },
  testnet: true,
});

/** Shape of deployments/<network>.json written by tools/deploy/deploy.ts. */
export interface DeploymentFile {
  chainId: number;
  startBlock: number;
  tUSD8: Address;
  carrierId: Hex;
  exporterIdentity: Hex;
  contracts: Record<"OnceRegistry" | "PaymentIdentity" | "OnceFinance" | "OnceSettlement" | "EthActMLDSA65Adapter", { address: Address }> & { OnceMetered?: { address: Address }; OncePurchases?: { address: Address }; OnceMilestones?: { address: Address } };
}

export function addressesFromDeployment(d: DeploymentFile): OnceAddresses {
  return {
    registry: d.contracts.OnceRegistry.address,
    identity: d.contracts.PaymentIdentity.address,
    finance: d.contracts.OnceFinance.address,
    settlement: d.contracts.OnceSettlement.address,
    tUSD8: d.tUSD8,
    ...(d.contracts.OnceMetered ? { metered: d.contracts.OnceMetered.address } : {}),
    ...(d.contracts.OncePurchases ? { purchases: d.contracts.OncePurchases.address } : {}),
    ...(d.contracts.OnceMilestones ? { milestones: d.contracts.OnceMilestones.address } : {}),
  };
}
