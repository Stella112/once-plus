// POST /api/v1/obligations/contribute — prepare: contribute (optionally with the lender's ML-DSA terms hash); also returns the approve tx.
import { build, prepareHandler } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export const POST = (req: Request) => prepareHandler(req, "contribute", (d) => ({ approve: build("approve", { amount: d.amount }) }));
