import { z } from "zod";
import { server } from "@/lib/server";
import { fail, hex32, json, parseBody } from "@/lib/http";
export const dynamic = "force-dynamic";
/** POST /api/v1/metered/stop — prepare (unsigned tx): stop a session; the payer or the seller's payout signs it. */
export async function POST(req: Request) {
  const b = await parseBody(req, z.object({ id: hex32 }));
  if ("res" in b) return b.res;
  const { once } = server();
  if (!once.addresses.metered) return fail(404, "OnceMetered is not deployed on this network.");
  return json({ tx: once.metered.prepareStop(b.data.id as `0x${string}`) });
}
