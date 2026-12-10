// POST /api/v1/obligations/contribute — prepare: {shipmentId, amount} → unsigned contribute tx, plus the approve tx and,
// when `lender` is given, EIP-2612 permit typed data (sign it and use contribute(shipmentId, amount, deadline, v, r, s)).
import { build, permitTypedData, prepareHandler } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export const POST = (req: Request) => prepareHandler(req, "contribute", async (d) => ({
  approve: build("approve", { amount: d.amount }),
  ...(d.lender ? { permit: await permitTypedData(d.lender, d.amount, d.deadline) } : {}),
}));
