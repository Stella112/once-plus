// Attack lab: real fraud attempts against the deployed contracts. Shared by tools/attacks/run.ts (evidence) and the
// /attacks page (live buttons). Each attack is first simulated to read the custom error name, then sent as a real
// transaction with a fixed gas limit so it is mined as reverted; the result names the error and the tx hash.
import { decodeErrorResult, encodeFunctionData, keccak256, parseSignature, stringToHex, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
import { onceFinanceAbi, onceRegistryAbi, onceSettlementAbi, paymentIdentityAbi } from "./abi.ts";
import { documentDigest, documentTypes, registryDomain, receiveWithAuthorizationTypes, tusd8Domain, type DocumentMessage } from "./eip712.ts";
import type { PqSigner } from "./crypto.ts";

const ALL = [...onceRegistryAbi, ...onceFinanceAbi, ...onceSettlementAbi, ...paymentIdentityAbi] as const;

export type AttackId = "second-claim" | "altered-document" | "forged-carrier" | "early-reroute" | "wrong-importer";
export type AttackResult = { id: AttackId; title: string; errorName: string; txHash: Hex; status: "reverted" | "success"; gasUsed: string; block: string; blocked: boolean };
export type AttackCtx = {
  publicClient: PublicClient;
  chainId: number;
  addresses: { registry: Address; finance: Address; settlement: Address; identity: Address; tUSD8: Address };
  carrierId: Hex;
  exporterIdentity: Hex;
  /** A shipment that already carries a claim (e.g. the demo's BL-4471). */
  claimedBl: string;
  claimedShipmentId: Hex;
  /** A shipment in state Delivered, for the wrong-importer attempt. */
  deliveredShipmentId?: Hex;
  wallets: { carrier: WalletClient; exporterPayout: WalletClient; impostor: WalletClient; relayer: WalletClient; wrongImporter: WalletClient };
  carrierPq: PqSigner;
};

export const ATTACKS: { id: AttackId; title: string; expect: string }[] = [
  { id: "second-claim", title: "Second financing claim on a shipment that already has one", expect: "ClaimExists or BadState" },
  { id: "altered-document", title: "Same BL number with an altered vessel (carrier-signed)", expect: "ShipmentExists" },
  { id: "forged-carrier", title: "Document signed by a key that is not the carrier's", expect: "BadEcdsaSignature" },
  { id: "early-reroute", title: "Execute a payout reroute with no approved, matured request", expect: "a Reroute error" },
  { id: "wrong-importer", title: "Settlement authorized by someone other than the named importer", expect: "a tUSD8 or settlement error" },
];

const nowS = () => BigInt(Math.floor(Date.now() / 1000));

async function fire(ctx: AttackCtx, id: AttackId, w: WalletClient, to: Address, data: Hex, gas: bigint): Promise<AttackResult> {
  const title = ATTACKS.find((a) => a.id === id)!.title;
  let errorName = "none (call did not revert)";
  try {
    await ctx.publicClient.call({ account: w.account!, to, data });
  } catch (e) {
    const raw = (e as { walk?: (f: (x: unknown) => boolean) => unknown }).walk?.((x) => typeof (x as { data?: unknown }).data === "string") as { data?: Hex } | undefined;
    try {
      if (!raw?.data) errorName = "Revert";
      else {
        const d = decodeErrorResult({ abi: ALL, data: raw.data }) as { errorName: string; args?: readonly unknown[] };
        // Error(string) comes from tUSD8 itself (e.g. its EIP-3009 signature check), not from a ONCE custom error
        errorName = d.errorName === "Error" ? `tUSD8: ${String(d.args?.[0] ?? "revert")}` : d.errorName;
      }
    } catch { errorName = raw?.data?.slice(0, 10) ?? "Revert"; }
  }
  const txHash = await w.sendTransaction({ account: w.account!, chain: null, to, data, gas, type: "legacy" } as never);
  const r = await ctx.publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 300_000 });
  return { id, title, errorName, txHash, status: r.status, gasUsed: r.gasUsed.toString(), block: r.blockNumber.toString(), blocked: r.status === "reverted" };
}

async function signDoc(ctx: AttackCtx, signer: WalletClient, bl: string, vessel: string) {
  const t = nowS();
  const message: DocumentMessage = {
    carrierId: ctx.carrierId, blNumber: bl, documentHash: keccak256(stringToHex(`attack-lab ${bl} ${vessel} ${t}`)), exporterIdentity: ctx.exporterIdentity,
    importer: ctx.wallets.wrongImporter.account!.address, amount: 10_000n, verifyDeadline: t + 86_400n, version: 1, sigDeadline: t + 3600n,
  };
  const digest = documentDigest(ctx.chainId, ctx.addresses.registry, message);
  const ecdsa = await signer.signTypedData({ account: signer.account!, domain: registryDomain(ctx.chainId, ctx.addresses.registry), types: documentTypes, primaryType: "Document", message });
  return encodeFunctionData({ abi: onceRegistryAbi, functionName: "registerDocument", args: [message, ecdsa, ctx.carrierPq.publicKey, await ctx.carrierPq.sign(digest), keccak256(stringToHex("attack-lab"))] as never });
}

export async function runAttack(ctx: AttackCtx, id: AttackId): Promise<AttackResult> {
  const W = ctx.wallets, A = ctx.addresses;
  switch (id) {
    case "second-claim":
      return fire(ctx, id, W.exporterPayout, A.finance,
        encodeFunctionData({ abi: onceFinanceAbi, functionName: "openClaim", args: [ctx.claimedShipmentId, 100_000n, 110_000n, nowS() + 1800n, 1] as never }), 300_000n);
    case "altered-document":
      return fire(ctx, id, W.carrier, A.registry, await signDoc(ctx, W.carrier, ctx.claimedBl, `MV Altered ${Date.now()}`), 6_000_000n);
    case "forged-carrier":
      return fire(ctx, id, W.relayer, A.registry, await signDoc(ctx, W.impostor, `ATK${Date.now()}`, "MV Forged"), 6_000_000n);
    case "early-reroute":
      return fire(ctx, id, W.relayer, A.identity, encodeFunctionData({ abi: paymentIdentityAbi, functionName: "executeReroute", args: [ctx.exporterIdentity] as never }), 200_000n);
    case "wrong-importer": {
      if (!ctx.deliveredShipmentId) throw new Error("wrong-importer needs a Delivered shipment");
      const sid = ctx.deliveredShipmentId;
      const sh = (await ctx.publicClient.readContract({ address: A.registry, abi: onceRegistryAbi, functionName: "getShipment", args: [sid] } as never)) as { version: number; amount: bigint };
      const payer = W.wrongImporter.account!.address, attemptId = keccak256(stringToHex(`attack-${Date.now()}`));
      const nonce = (await ctx.publicClient.readContract({ address: A.settlement, abi: onceSettlementAbi, functionName: "authorizationNonce", args: [sid, sh.version, payer, sh.amount, attemptId] } as never)) as Hex;
      const validBefore = nowS() + 3600n;
      const sig = await W.wrongImporter.signTypedData({ account: W.wrongImporter.account!, domain: tusd8Domain(ctx.chainId, A.tUSD8), types: receiveWithAuthorizationTypes, primaryType: "ReceiveWithAuthorization",
        message: { from: payer, to: A.settlement, value: sh.amount, validAfter: 0n, validBefore, nonce } });
      const { v, r, s } = parseSignature(sig);
      return fire(ctx, id, W.relayer, A.settlement, encodeFunctionData({ abi: onceSettlementAbi, functionName: "settle", args: [sid, attemptId, 0n, validBefore, Number(v), r, s] as never }), 400_000n);
    }
  }
}
