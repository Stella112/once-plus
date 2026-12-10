// Veil ciphertext store: data/veil/<ciphertextHash>.json. Content-addressed: the server recomputes the hash and rejects
// mismatches, so it can store but never alter an envelope. Only the hash goes on-chain. The server cannot decrypt.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { veilHash, VEIL_ALG, VEIL_VERSION, type VeilEnvelope } from "@once/sdk";
import { server } from "@/lib/server";
import { fail, hex32, hexAny, json, parseParam, rateLimit } from "@/lib/http";
export const dynamic = "force-dynamic";

const envelope = z.object({
  v: z.literal(VEIL_VERSION), alg: z.literal(VEIL_ALG), iv: hexAny, ciphertext: hexAny,
  recipients: z.array(z.object({ party: z.string().min(1).max(64), x25519: hexAny, ephemeral: hexAny, kemCiphertext: hexAny, wrapIv: hexAny, wrappedKey: hexAny })).min(1).max(32),
}).strict();
// ONCE_DATA_DIR: writable storage for Veil envelopes (on Vercel only /tmp is writable, and it is not persistent).
const dir = () => path.join(process.env.ONCE_DATA_DIR ?? path.join(server().repoRoot, "data"), "veil");

export async function GET(_req: Request, ctx: { params: Promise<{ hash: string }> }) {
  const p = parseParam((await ctx.params).hash, hex32);
  if ("res" in p) return p.res;
  try {
    return new Response(await readFile(path.join(dir(), `${(p.data as string).toLowerCase()}.json`), "utf8"), { headers: { "content-type": "application/json" } });
  } catch {
    return fail(404, "No Veil document with this hash.");
  }
}

export async function PUT(req: Request, ctx: { params: Promise<{ hash: string }> }) {
  const limited = rateLimit(req, "veil", 30);
  if (limited) return limited;
  const p = parseParam((await ctx.params).hash, hex32);
  if ("res" in p) return p.res;
  const raw = await req.text();
  if (raw.length > 512 * 1024) return fail(413, "Veil envelope too large (512 KB max).");
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return fail(400, "body must be JSON"); }
  const e = envelope.safeParse(body);
  if (!e.success) return fail(400, "invalid Veil envelope", { issues: e.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
  const h = veilHash(e.data as VeilEnvelope);
  if (h.toLowerCase() !== (p.data as string).toLowerCase()) return fail(400, "ciphertextHash does not match the envelope", { computed: h });
  await mkdir(dir(), { recursive: true });
  await writeFile(path.join(dir(), `${h.toLowerCase()}.json`), JSON.stringify(e.data));
  return json({ ciphertextHash: h, stored: true }, 201);
}
