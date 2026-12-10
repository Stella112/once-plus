// POST /api/v1/obligations — prepare: create an obligation by registering the carrier-signed BL (ECDSA + ML-DSA-65).
import { prepareHandler } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export const POST = (req: Request) => prepareHandler(req, "register-document");
