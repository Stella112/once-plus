import { BaseError, ContractFunctionRevertedError, decodeErrorResult, type Hex } from "viem";
import { onceFinanceAbi, onceRegistryAbi, onceSettlementAbi, paymentIdentityAbi } from "./abi.ts";

/** Plain-language messages for every ONCE custom error. */
export const ERROR_MESSAGES: Record<string, string> = {
  NotAdmin: "Only the protocol admin can do this.",
  NotModule: "Only a ONCE module can change shipment state.",
  ModulesAlreadySet: "The modules are already wired.",
  ZeroAddress: "An address or key hash was empty.",
  CarrierExists: "This carrier is already registered.",
  UnknownCarrier: "This carrier is not registered with ONCE.",
  CarrierInactive: "This carrier is currently deactivated.",
  BadBlNumber: "The BL number may only contain A–Z and 0–9 (1–64 characters).",
  SignatureExpired: "The signature has expired. Ask the signer for a fresh one.",
  BadEcdsaSignature: "The ECDSA signature does not match the expected signer.",
  BadPqKey: "The post-quantum public key is not the one pinned for this party.",
  BadPqSignature: "The post-quantum (ML-DSA) signature is invalid.",
  ShipmentExists: "This shipment is already registered. A BL can carry only one record in ONCE.",
  UnknownShipment: "No shipment with this id.",
  BadDocument: "The document is incomplete (importer, amount or deadline missing).",
  BadVersion: "An amendment needs a higher version number.",
  BadAmendment: "Amendments cannot change importer, amount or exporter.",
  BadTransition: "This action is not allowed in the shipment's current state.",
  BadState: "This action is not allowed in the shipment's current state.",
  ControlLocked: "BL control can only move at settlement.",
  IdentityExists: "This payment identity already exists.",
  UnknownIdentity: "No payment identity with this id.",
  IdentityFrozen: "Payouts are frozen while a payout change (Reroute) is pending.",
  ReroutePending: "A payout change is already pending.",
  NoPendingReroute: "There is no pending payout change.",
  NotApprover: "Only the route approver can do this.",
  NotApproved: "The payout change has not been approved yet.",
  DelayNotPassed: "The payout-change safety delay has not passed yet.",
  BadPayout: "The new payout address is invalid or unchanged.",
  NotExporter: "Only the exporter's current payout wallet can open financing.",
  ClaimExists: "This shipment already had a financing claim. One claim, ever.",
  NoClaim: "This shipment has no financing claim.",
  BadTerms: "Financing terms are invalid (repayment must exceed target and fit within the invoice).",
  ClaimExpiredError: "The financing window has closed.",
  NotExpired: "The financing window is still open.",
  ZeroAmount: "Amount must be greater than zero.",
  OverTarget: "This contribution would exceed the financing target.",
  TooManyContributors: "The claim already has the maximum number of lenders.",
  NothingToWithdraw: "You have nothing to withdraw from this claim.",
  FeeTooHigh: "Fee is above the 10% cap.",
  AlreadyEscrowed: "Payment is already escrowed for this shipment.",
  NoEscrow: "No escrowed payment for this shipment.",
  PaymentNotReceived: "The token transfer did not arrive in full.",
  Underpaid: "The payment does not cover repayment plus fee.",
  NotArbiter: "Only the arbiter can resolve disputes.",
  NotParty: "Only the importer or a lender can open a dispute.",
  TooEarly: "A dispute can only be opened after the verification deadline.",
  ReentrancyGuardReentrantCall: "Re-entrant call blocked.",
};

const ALL_ABIS = [...onceRegistryAbi, ...paymentIdentityAbi, ...onceFinanceAbi, ...onceSettlementAbi].filter((x) => x.type === "error");

/** Extract a ONCE error name + plain-language message from any viem error or revert data. */
export function explainError(err: unknown): { name: string; message: string } {
  let data: Hex | undefined;
  if (err instanceof BaseError) {
    const rev = err.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (rev?.data?.errorName) {
      const name = rev.data.errorName;
      return { name, message: ERROR_MESSAGES[name] ?? rev.shortMessage };
    }
    if (rev?.reason) return { name: "Revert", message: rev.reason };
    const withData = err.walk((e) => typeof (e as { data?: unknown }).data === "string") as { data?: Hex } | null;
    data = withData?.data;
  } else if (typeof err === "string" && err.startsWith("0x")) data = err as Hex;
  if (data && data.length >= 10) {
    try {
      const d = decodeErrorResult({ abi: ALL_ABIS, data });
      return { name: d.errorName, message: ERROR_MESSAGES[d.errorName] ?? d.errorName };
    } catch {
      /* fall through */
    }
  }
  const msg = err instanceof Error ? ((err as BaseError).shortMessage ?? err.message) : String(err);
  return { name: "Unknown", message: msg.split("\n")[0] };
}
