// Shared builder for "prepare" endpoints: validate the body, return an UNSIGNED transaction {chainId,to,data,value}.
// The caller signs with its own wallet; the server never holds a user spending key.
import { z } from "zod";
import { toUnits } from "@once/sdk";
import { server } from "@/lib/server";
import { address, fail, hex32, hexAny, json, parseBody, rateLimit, uint } from "@/lib/http";
import { authSchema, toAuth } from "@/lib/schemas";

const H = (s: string) => s as `0x${string}`;
/** Amount: base units ("700000") or a decimal tUSD8 string ("0.70"). */
export const amount = z.union([z.string().regex(/^\d+(\.\d{1,6})?$/), z.number().nonnegative()])
  .transform((v) => (typeof v === "string" && !v.includes(".") ? BigInt(v) : toUnits(String(v))));
const documentSchema = z.object({
  message: z.object({
    carrierId: hex32, blNumber: z.string().min(1).max(64), documentHash: hex32, exporterIdentity: hex32, importer: address,
    amount: uint, verifyDeadline: uint, version: z.number().int().min(1), sigDeadline: uint,
  }),
  ecdsaSignature: hexAny, pqPublicKey: hexAny, pqSignature: hexAny, ciphertextHash: hex32.optional(),
});
const toDoc = (d: z.infer<typeof documentSchema>) => ({
  message: { ...d.message, carrierId: H(d.message.carrierId), documentHash: H(d.message.documentHash), exporterIdentity: H(d.message.exporterIdentity), importer: H(d.message.importer) },
  digest: "0x" as `0x${string}`, ecdsaSignature: H(d.ecdsaSignature), pqPublicKey: H(d.pqPublicKey), pqSignature: H(d.pqSignature),
});
export { documentSchema, toDoc };

export const schemas = {
  "register-document": documentSchema,
  "register-identity": z.object({ id: hex32, payout: address, recoveryPkHash: hex32, approver: address }),
  "open-claim": z.object({ shipmentId: hex32, target: amount, repayment: amount, expiry: uint, maxContributors: z.number().int().min(1).max(10) }),
  approve: z.object({ amount }),
  contribute: z.object({ shipmentId: hex32, amount, termsHash: hex32.optional() }),
  "confirm-delivery": z.object({ shipmentId: hex32, sigDeadline: uint, carrierSignature: hexAny }),
  settle: authSchema,
  deposit: authSchema,
  release: z.object({ shipmentId: hex32 }),
  "open-dispute": z.object({ shipmentId: hex32 }),
  "withdraw-expired": z.object({ shipmentId: hex32 }),
  "request-reroute": z.object({ id: hex32, newPayout: address, sigDeadline: uint, recoveryPublicKey: hexAny, recoverySignature: hexAny }),
  "approve-reroute": z.object({ id: hex32 }),
  "execute-reroute": z.object({ id: hex32 }),
  "cancel-reroute": z.object({ id: hex32 }),
  refund: z.object({ shipmentId: hex32, sigDeadline: uint.optional(), verifierPublicKey: hexAny.optional(), verifierSignature: hexAny.optional() }),
  cancel: z.object({ shipmentId: hex32 }),
} as const;
export type Action = keyof typeof schemas;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function build(action: Action, d: any) {
  const { once } = server();
  switch (action) {
    case "register-document": return once.documents.prepareRegister(toDoc(d), d.ciphertextHash);
    case "register-identity": return once.identities.prepareRegister(d);
    case "open-claim": return once.finance.prepareOpenClaim(d);
    case "approve": return once.finance.prepareApprove(d.amount);
    case "contribute": return once.finance.prepareContribute(d.shipmentId, d.amount, d.termsHash);
    case "confirm-delivery": return once.settlement.prepareConfirmDelivery(d.shipmentId, d.sigDeadline, d.carrierSignature);
    case "settle": return once.settlement.prepareSettle(toAuth(d));
    case "deposit": return once.settlement.prepareDeposit(toAuth(d));
    case "release": return once.settlement.prepareRelease(d.shipmentId);
    case "open-dispute": return once.obligations.prepareOpenDispute(d.shipmentId);
    case "withdraw-expired": return once.finance.prepareWithdrawExpired(d.shipmentId);
    case "request-reroute": return once.identities.prepareRequestReroute(d);
    case "approve-reroute": return once.identities.prepareApproveReroute(d.id);
    case "execute-reroute": return once.identities.prepareExecuteReroute(d.id);
    case "cancel-reroute": return once.identities.prepareCancelReroute(d.id);
    case "refund":
      return once.refunds.prepareRefund(d.verifierSignature
        ? { shipmentId: d.shipmentId, sigDeadline: d.sigDeadline ?? 0n, verifierPublicKey: d.verifierPublicKey, verifierSignature: d.verifierSignature }
        : { shipmentId: d.shipmentId, sigDeadline: 0n, verifierPublicKey: "0x", verifierSignature: "0x" });
    case "cancel": return once.obligations.prepareCancel(d.shipmentId);
  }
}

/** POST handler for one prepare action. `extra` may return additional unsigned txs (e.g. the approve before contribute). */
export async function prepareHandler(req: Request, action: Action, extra?: (d: any) => Record<string, unknown>) {
  const limited = rateLimit(req, "prepare", 60);
  if (limited) return limited;
  const b = await parseBody(req, schemas[action]);
  if ("res" in b) return b.res;
  const tx = build(action, b.data);
  if (!tx) return fail(400, "cannot prepare");
  return json({ action, tx, ...(extra ? extra(b.data) : {}) });
}
