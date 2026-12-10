import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { json, rateLimit, parseBody, hex32 } from "../lib/http";
import { authSchema } from "../lib/schemas";
import { z } from "zod";

describe("api helpers", () => {
  it("serialises bigint as decimal strings", async () => {
    expect(await json({ a: 123n }).json()).toEqual({ a: "123" });
  });
  it("rate limits per key + ip", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "9.9.9.9" } });
    for (let i = 0; i < 3; i++) expect(rateLimit(req, "t", 3)).toBeNull();
    expect(rateLimit(req, "t", 3)?.status).toBe(429);
    expect(rateLimit(new Request("http://x", { headers: { "x-forwarded-for": "1.1.1.1" } }), "t", 3)).toBeNull();
  });
  it("rejects bad bodies with issues", async () => {
    const r = await parseBody(new Request("http://x", { method: "POST", body: '{"id":"0x12"}' }), z.object({ id: hex32 }));
    expect("res" in r && r.res.status).toBe(400);
    const nj = await parseBody(new Request("http://x", { method: "POST", body: "nope" }), z.object({}));
    expect("res" in nj && nj.res.status).toBe(400);
  });
  it("auth schema requires the obligation binding", () => {
    expect(authSchema.safeParse({ from: "0x" + "1".repeat(40) }).success).toBe(false);
  });
});

describe("AI document reading", () => {
  it("is off (501, manual form) without LLM_API_KEY", async () => {
    delete process.env.LLM_API_KEY;
    process.env.ONCE_NETWORK = "local";
    const { POST } = await import("../app/api/v1/documents/extract/route");
    const r = await POST(new Request("http://x/api/v1/documents/extract", { method: "POST", body: new FormData() }));
    expect(r.status).toBe(501);
    expect(await r.json()).toMatchObject({ enabled: false });
  });
});
