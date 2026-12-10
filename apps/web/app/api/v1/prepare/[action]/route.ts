// POST /api/v1/prepare/:action — returns an UNSIGNED transaction {chainId,to,data,value}. The caller signs with its own wallet.
import { z } from "zod";
import { server } from "@/lib/server";
import { address, fail, hex32, hexAny, json, parseBody, rateLimit, uint } from "@/lib/http";
import { authSchema, toAuth } from "@/lib/schemas";
export const dynamic = "force-dynamic";

const H = (s: string) => s as `0x${string}`;
const schemas = {
  "register-document": z.object({
    message: z.object({
      carrierId: hex32, blNumber: z.string().min(1).max(64), documentHash: hex32, exporterIdentity: hex32, importer: address,
      amount: uint, verifyDeadline: uint, version: z.number().int().min(1), sigDeadline: uint,
    }),
    ecdsaSignature: hexAny, pqPublicKey: hexAny, pqSignature: hexAny, ciphertextHash: hex32.optional(),
  }),
  "open-claim": z.object({ shipmentId: hex32, target: uint, repayment: uint, expiry: uint, maxContributors: z.number().int().min(1).max(20) }),
  approve: z.object({ amount: uint }),
  contribute: z.object({ shipmentId: hex32, amount: uint }),
  "confirm-delivery": z.object({ shipmentId: hex32, sigDeadline: uint, carrierSignature: hexAny }),
  settle: authSchema,
  deposit: authSchema,
  release: z.object({ shipmentId: hex32 }),
  "open-dispute": z.object({ shipmentId: hex32 }),
  "withdraw-expired": z.object({ shipmentId: hex32 }),
} as const;
type Action = keyof typeof schemas;

export async function POST(req: Request, ctx: { params: Promise<{ action: string }> }) {
  const limited = rateLimit(req, "prepare", 60);
  if (limited) return limited;
  const action = (await ctx.params).action as Action;
  if (!(action in schemas)) return fail(404, `unknown action; one of: ${Object.keys(schemas).join(", ")}`);
  const b = await parseBody(req, schemas[action]);
  if ("res" in b) return b.res;
  const { once } = server();
  const d = b.data as any;
  const tx = (() => {
    switch (action) {
      case "register-document":
        return once.documents.prepareRegister({ message: { ...d.message, carrierId: H(d.message.carrierId), documentHash: H(d.message.documentHash), exporterIdentity: H(d.message.exporterIdentity), importer: H(d.message.importer) }, digest: "0x", ecdsaSignature: H(d.ecdsaSignature), pqPublicKey: H(d.pqPublicKey), pqSignature: H(d.pqSignature) }, d.ciphertextHash);
      case "open-claim": return once.finance.prepareOpenClaim(d);
      case "approve": return once.finance.prepareApprove(d.amount);
      case "contribute": return once.finance.prepareContribute(d.shipmentId, d.amount);
      case "confirm-delivery": return once.settlement.prepareConfirmDelivery(d.shipmentId, d.sigDeadline, d.carrierSignature);
      case "settle": return once.settlement.prepareSettle(toAuth(d));
      case "deposit": return once.settlement.prepareDeposit(toAuth(d));
      case "release": return once.settlement.prepareRelease(d.shipmentId);
      case "open-dispute": return once.obligations.prepareOpenDispute(d.shipmentId);
      case "withdraw-expired": return once.finance.prepareWithdrawExpired(d.shipmentId);
    }
  })();
  return json({ action, tx });
}
