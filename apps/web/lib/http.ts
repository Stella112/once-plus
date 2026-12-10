import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, chainApiError, CODE_BY_STATUS } from "./errors";

/** JSON with bigint → decimal string. */
export function json(body: unknown, status = 200) {
  return new NextResponse(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), {
    status, headers: { "content-type": "application/json" },
  });
}
/** Error response in the described format: {error: <code>, message, ...extra}. */
export const fail = (status: number, message: string, extra: Record<string, unknown> = {}) => apiError(status, CODE_BY_STATUS[status] ?? "invalid_input", message, extra);

export const hex32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "expected 0x + 64 hex chars");
export const hexAny = z.string().regex(/^0x([0-9a-fA-F]{2})*$/, "expected 0x-prefixed hex");
export const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "expected an address");
export const uint = z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]).transform((v) => BigInt(v));

/** Validate a request body with zod; returns data or a 400 response. */
export async function parseBody<T extends z.ZodType>(req: Request, schema: T): Promise<{ data: z.infer<T> } | { res: NextResponse }> {
  let raw: unknown;
  try { raw = await req.json(); } catch { return { res: fail(400, "body must be JSON") }; }
  const r = schema.safeParse(raw);
  if (!r.success) return { res: fail(400, "invalid request", { issues: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }) };
  return { data: r.data };
}
export function parseParam<T extends z.ZodType>(value: unknown, schema: T): { data: z.infer<T> } | { res: NextResponse } {
  const r = schema.safeParse(value);
  return r.success ? { data: r.data } : { res: fail(400, "invalid path parameter", { issues: r.error.issues.map((i) => i.message) }) };
}
export const chainError = (e: unknown) => chainApiError(e);

// ---- in-memory token bucket (per IP). Good enough for a single demo instance.
const buckets = new Map<string, { tokens: number; at: number }>();
export function rateLimit(req: Request, key: string, perMinute: number): NextResponse | null {
  const ip = (req.headers.get("x-forwarded-for") ?? "local").split(",")[0].trim();
  const k = `${key}:${ip}`;
  const now = Date.now();
  const b = buckets.get(k) ?? { tokens: perMinute, at: now };
  b.tokens = Math.min(perMinute, b.tokens + ((now - b.at) / 60_000) * perMinute);
  b.at = now;
  if (b.tokens < 1) { buckets.set(k, b); return fail(429, "rate limited; try again shortly"); }
  b.tokens -= 1;
  buckets.set(k, b);
  return null;
}
