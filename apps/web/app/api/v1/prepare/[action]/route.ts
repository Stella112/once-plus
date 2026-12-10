// POST /api/v1/prepare/:action — generic form of every prepare endpoint. Returns an UNSIGNED transaction.
import { fail } from "@/lib/http";
import { prepareHandler, schemas, type Action } from "@/lib/prepare";
export const dynamic = "force-dynamic";
export async function POST(req: Request, ctx: { params: Promise<{ action: string }> }) {
  const action = (await ctx.params).action as Action;
  if (!(action in schemas)) return fail(404, `unknown action; one of: ${Object.keys(schemas).join(", ")}`);
  return prepareHandler(req, action);
}
