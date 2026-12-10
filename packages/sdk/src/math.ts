import { encodeAbiParameters, keccak256, stringToBytes, type Address, type Hex } from "viem";

export const NONCE_DOMAIN: Hex = keccak256(stringToBytes("ONCE_SETTLEMENT_V1"));

/**
 * EIP-3009 nonce redeemed by OnceSettlement:
 * keccak256(abi.encode(keccak256("ONCE_SETTLEMENT_V1"), chainId, settlement, shipmentId, version, payer, amount, attemptId)).
 */
export function authorizationNonce(p: {
  chainId: number;
  settlement: Address;
  shipmentId: Hex;
  version: number;
  payer: Address;
  amount: bigint;
  attemptId: Hex;
}): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "bytes32" },
        { type: "uint32" }, { type: "address" }, { type: "uint256" }, { type: "bytes32" },
      ],
      [NONCE_DOMAIN, BigInt(p.chainId), p.settlement, p.shipmentId, p.version, p.payer, p.amount, p.attemptId],
    ),
  );
}

export interface WaterfallInput {
  amount: bigint;
  feeBps: bigint;
  /** Present only if the claim was funded. Contributions in on-chain order. */
  claim?: { target: bigint; repayment: bigint; contributions: { lender: Address; amount: bigint }[] };
}
export interface WaterfallOutput {
  lenders: { lender: Address; amount: bigint }[];
  fee: bigint;
  exporter: bigint;
}

export class UnderpaidError extends Error {
  constructor() {
    super("Underpaid: amount < repayment + fee");
  }
}

/** Waterfall preview, identical to OnceSettlement._distribute (floor per lender, dust to exporter). */
export function previewWaterfall({ amount, feeBps, claim }: WaterfallInput): WaterfallOutput {
  const fee = (amount * feeBps) / 10_000n;
  let paid = 0n;
  const lenders: WaterfallOutput["lenders"] = [];
  if (claim) {
    if (amount < claim.repayment + fee) throw new UnderpaidError();
    for (const c of claim.contributions) {
      const pay = (claim.repayment * c.amount) / claim.target;
      lenders.push({ lender: c.lender, amount: pay });
      paid += pay;
    }
  }
  return { lenders, fee, exporter: amount - fee - paid };
}
