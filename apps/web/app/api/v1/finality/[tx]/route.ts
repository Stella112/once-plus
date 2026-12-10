import { server } from "@/lib/server";
import { hex32, json, parseParam } from "@/lib/http";
export const dynamic = "force-dynamic";
export async function GET(_req: Request, ctx: { params: Promise<{ tx: string }> }) {
  const p = parseParam((await ctx.params).tx, hex32);
  if ("res" in p) return p.res;
  try {
    return json(await server().once.finality.status(p.data as `0x${string}`));
  } catch {
    return json({ status: "Unknown", note: "this RPC does not expose zkevm_* batch methods (e.g. local anvil)" });
  }
}
