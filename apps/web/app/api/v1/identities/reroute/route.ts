// POST /api/v1/identities/reroute — prepare a Reroute step. Body {step:"request"|"approve"|"execute"|"cancel", ...}.
// request: {id, newPayout, sigDeadline, recoveryPublicKey, recoverySignature} (recovery authority's ML-DSA-65 signature).
import { fail } from "@/lib/http";
import { prepareHandler } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const body = (await req.clone().json().catch(() => null)) as { step?: string } | null;
  const step = body?.step ?? "request";
  if (!["request", "approve", "execute", "cancel"].includes(step)) return fail(400, "step must be request, approve, execute or cancel");
  return prepareHandler(req, `${step}-reroute` as "request-reroute");
}
