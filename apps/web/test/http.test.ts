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

describe("described REST endpoints (prepare → unsigned tx)", () => {
  process.env.ONCE_NETWORK = "aevum";
  const id = "0x" + "ab".repeat(32);
  const post = (body: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": "7.7.7.7" } });
  it("POST /obligations/finance accepts decimal amounts", async () => {
    const { POST } = await import("../app/api/v1/obligations/finance/route");
    const r = await POST(post({ shipmentId: id, target: "0.70", repayment: "0.735", expiry: 1900000000, maxContributors: 10 }));
    const j = await r.json();
    expect(r.status).toBe(200);
    expect(j.tx.to).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(j.tx.data).toContain((700000).toString(16).padStart(64, "0"));
  });
  it("POST /obligations/contribute returns the approve tx too and takes a terms hash", async () => {
    const { POST } = await import("../app/api/v1/obligations/contribute/route");
    const j = await (await POST(post({ shipmentId: id, amount: "0.40", termsHash: id }))).json();
    expect(j.tx.data.length).toBeGreaterThan(j.approve.data.length);
  });
  it("POST /identities/reroute validates the step", async () => {
    const { POST } = await import("../app/api/v1/identities/reroute/route");
    expect((await POST(post({ step: "steal", id }))).status).toBe(400);
    expect((await POST(post({ step: "approve", id }))).status).toBe(200);
  });
  it("POST /identities, /obligations/refund, /obligations/cancel prepare txs", async () => {
    const ids = await import("../app/api/v1/identities/route");
    expect((await ids.POST(post({ id, payout: "0x" + "1".repeat(40), recoveryPkHash: id, approver: "0x" + "2".repeat(40) }))).status).toBe(200);
    const rf = await import("../app/api/v1/obligations/refund/route");
    expect((await rf.POST(post({ shipmentId: id }))).status).toBe(200);
    const c = await import("../app/api/v1/obligations/cancel/route");
    expect((await c.POST(post({ shipmentId: id }))).status).toBe(200);
  });
});

