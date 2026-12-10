// POST /api/v1/sms/inbound — SMS relay. Two gateways:
//  - Twilio (free trial number): form-encoded webhook {From, Body}, accepted only when TWILIO_AUTH_TOKEN is set and the
//    X-Twilio-Signature checks out; the reply goes back as TwiML. Optional TWILIO_WEBHOOK_URL = the exact public URL Twilio calls.
//  - MOCK GATEWAY (default; labelled gateway: "mock"): JSON {from, body}.
// Each SMS body is one "ONCE:<i>/<n>:<base64>" frame of a signed settlement
// authorization (once.offline.encodeFrames with a small chunk size). Frames are collected per sender; when the set is
// complete and its SHA-256 matches, the authorization is relayed exactly like POST /obligations/settle.
// The reply is what the gateway would text back. Every response carries gateway: "mock".
import { z } from "zod";
import { FrameDecoder } from "@once/sdk";
import { json, parseBody, rateLimit } from "@/lib/http";
import { POST as relay } from "../../obligations/settle/route";
import { serverSecret } from "@/lib/server";
import { twilioSignatureValid, twiml } from "@/lib/twilio";
import { fail } from "@/lib/http";
export const dynamic = "force-dynamic";

const Body = z.object({ from: z.string().regex(/^\+?[0-9]{6,15}$/), body: z.string().min(1).max(1600) });
const pending = new Map<string, { d: FrameDecoder; at: number }>();
const TTL = 15 * 60_000;

export async function POST(req: Request) {
  const limited = rateLimit(req, "sms", 60);
  if (limited) return limited;
  if ((req.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded")) {
    const token = serverSecret("TWILIO_AUTH_TOKEN");
    if (!token) return fail(501, "Twilio gateway not configured (TWILIO_AUTH_TOKEN).");
    const params = Object.fromEntries(new URLSearchParams(await req.text())) as Record<string, string>;
    const url = process.env.TWILIO_WEBHOOK_URL ?? req.url;
    if (!twilioSignatureValid(token, url, params, req.headers.get("x-twilio-signature"))) return fail(403, "bad Twilio signature");
    const p = Body.safeParse({ from: params.From ?? "", body: params.Body ?? "" });
    if (!p.success) return twiml("ONCE: bad message.");
    const r = await handle(p.data.from, p.data.body);
    return twiml(r.reply);
  }
  const b = await parseBody(req, Body);
  if ("res" in b) return b.res;
  const r = await handle(b.data.from, b.data.body);
  return json({ gateway: "mock", ...r.payload }, r.status);
}

async function handle(from: string, text: string): Promise<{ reply: string; status: number; payload: Record<string, unknown> }> {
  const b = { data: { from, body: text } };
  for (const [k, v] of pending) if (Date.now() - v.at > TTL) pending.delete(k);
  const entry = pending.get(b.data.from) ?? { d: new FrameDecoder(), at: Date.now() };
  pending.set(b.data.from, entry);
  try {
    if (!entry.d.push(b.data.body)) {
      const p = entry.d.progress;
      const reply = `ONCE: got ${p.received} of ${p.total}.`;
      return { reply, status: 200, payload: { reply } };
    }
    const auth = entry.d.result();
    pending.delete(b.data.from);
    const res = await relay(new Request("http://internal/api/v1/obligations/settle", {
      method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `sms:${b.data.from}` }, body: JSON.stringify(auth),
    }));
    const j = await res.json();
    const reply = res.ok ? `ONCE: ${j.status}. Tx ${String(j.txHash).slice(0, 12)}…` : `ONCE: not relayed (${j.error ?? res.status}).`;
    return { reply, status: res.ok ? 200 : res.status, payload: { reply, relay: j } };
  } catch (e) {
    pending.delete(b.data.from);
    const reply = `ONCE: bad message (${(e as Error).message}). Send all frames again.`;
    return { reply, status: 400, payload: { reply } };
  }
}
