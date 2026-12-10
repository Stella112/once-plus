// POST /api/v1/obligations/refund — prepare: Remedi refund (verifier ML-DSA failure attestation, or none after the verify deadline).
import { prepareHandler } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export const POST = (req: Request) => prepareHandler(req, "refund");
