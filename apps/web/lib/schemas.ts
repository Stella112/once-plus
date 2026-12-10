import { z } from "zod";
import type { SignedAuthorization } from "@once/sdk";
import { address, hex32, hexAny } from "./http";

const dec = z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]).transform(String);
/** A SignedAuthorization as produced by once.offline.sign / decoded from QR frames. */
export const authSchema = z.object({
  kind: z.enum(["once.settle.v1", "once.deposit.v1"]).default("once.settle.v1"),
  binding: z.object({ chainId: z.number().int(), token: address, settlement: address, shipmentId: hex32, version: z.number().int().min(1), attemptId: hex32 }),
  from: address, to: address, value: dec, validAfter: dec, validBefore: dec, nonce: hex32,
  v: z.number().int().min(27).max(28), r: hex32, s: hex32, signature: hexAny.optional(),
});
export const toAuth = (d: z.infer<typeof authSchema>) => d as unknown as SignedAuthorization;
