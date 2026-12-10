// POST /api/v1/sms/inbound — SMS relay, MOCK GATEWAY. No real SMS provider is connected: this endpoint takes the webhook body
// a gateway would send, {from, body}, where each SMS body is one "ONCE:<i>/<n>:<base64>" frame of a signed settlement
// authorization (once.offline.encodeFrames with a small chunk size). Frames are collected per sender; when the set is
// complete and its SHA-256 matches, the authorization is relayed exactly like POST /obligations/settle.
// The reply is what the gateway would text back. Every response carries gateway: "mock".
import { z } from "zod";
import { FrameDecoder } from "@once/sdk";
import { json, parseBody, rateLimit } from "@/lib/http";
import { POST as relay } from "../../obligations/settle/route";
export const dynamic = "force-dynamic";

const Body = z.object({ from: z.string().regex(/^\+?[0-9]{6,15}$/), body: z.string().min(1).max(1600) });
const pending = new Map<string, { d: FrameDecoder; at: number }>();
const TTL = 15 * 60_000;

export async function POST(req: Request) {
  const limited = rateLimit(req, "sms", 60);
  if (limited) return limited;
  const b = await parseBody(req, Body);
  if ("res" in b) return b.res;
  for (const [k, v] of pending) if (Date.now() - v.at > TTL) pending.delete(k);
  const entry = pending.get(b.data.from) ?? { d: new FrameDecoder(), at: Date.now() };
  pending.set(b.data.from, entry);
  try {
    if (!entry.d.push(b.data.body)) {
      const p = entry.d.progress;
      return json({ gateway: "mock", reply: `ONCE: got ${p.received} of ${p.total}.` });
    }
    const auth = entry.d.result();
    pending.delete(b.data.from);
    const res = await relay(new Request("http://internal/api/v1/obligations/settle", {
      method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `sms:${b.data.from}` }, body: JSON.stringify(auth),
    }));
    const j = await res.json();
    return json({ gateway: "mock", reply: res.ok ? `ONCE: ${j.status}. Tx ${String(j.txHash).slice(0, 12)}…` : `ONCE: not relayed (${j.error ?? res.status}).`, relay: j }, res.ok ? 200 : res.status);
  } catch (e) {
    pending.delete(b.data.from);
    return json({ gateway: "mock", reply: `ONCE: bad message (${(e as Error).message}). Send all frames again.` }, 400);
  }
}
