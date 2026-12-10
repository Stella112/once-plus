// POST /api/v1/identities — prepare: register a payment identity (payout, recovery ML-DSA key hash, approver).
import { prepareHandler } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export const POST = (req: Request) => prepareHandler(req, "register-identity");
