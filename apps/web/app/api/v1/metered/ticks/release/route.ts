import { z } from "zod";
import { server } from "@/lib/server";
import { fail, hexAny as hex, hex32, json, parseBody, uint } from "@/lib/http";
export const dynamic = "force-dynamic";
/** POST /api/v1/metered/ticks/release — prepare (unsigned tx): {id, tick, sigDeadline, verifierPk, verifierSig}. Anyone may
 *  submit it; the contract checks the pinned verifier's ML-DSA signature over EIP-712 Tick(id, index, version, sigDeadline). */
export async function POST(req: Request) {
  const b = await parseBody(req, z.object({ id: hex32, tick: z.number().int().min(0).max(9), sigDeadline: uint, verifierPk: hex, verifierSig: hex }));
  if ("res" in b) return b.res;
  const { once } = server();
  if (!once.addresses.metered) return fail(404, "OnceMetered is not deployed on this network.");
  const d = b.data;
  return json({ tx: { ...once.metered.prepareReleaseTick({ id: d.id as `0x${string}`, index: d.tick, sigDeadline: d.sigDeadline, verifierPk: d.verifierPk as `0x${string}`, verifierSig: d.verifierSig as `0x${string}` }), gas: "6000000" } });
}
