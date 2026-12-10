// POST /api/v1/obligations/cancel — prepare: cancel an obligation that never had a claim (exporter only).
import { prepareHandler } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export const POST = (req: Request) => prepareHandler(req, "cancel");
