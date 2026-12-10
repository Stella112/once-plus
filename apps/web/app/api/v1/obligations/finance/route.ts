// POST /api/v1/obligations/finance — prepare: open the shipment's one financing claim (amounts "0.70" or base units).
import { prepareHandler } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export const POST = (req: Request) => prepareHandler(req, "open-claim");
