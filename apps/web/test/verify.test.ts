import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { json, rateLimit, parseBody, hex32 } from "../lib/http";
import { authSchema } from "../lib/schemas";
import { z } from "zod";
process.env.ONCE_NETWORK = "aevum";

describe("public verify (live Aevum reads)", () => {
  process.env.ONCE_NETWORK = "aevum";
  const settled = "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b"; // BL4471, v2 demo
  const get = (u: string) => new Request(u, { headers: { "x-forwarded-for": "8.8.8.8" } });
  it("GET /verify/:id returns chain-read JSON with open CORS", async () => {
    const { GET } = await import("../app/api/v1/verify/[id]/route");
    const r = await GET(get("http://x"), { params: Promise.resolve({ id: settled }) });
    expect(r.status).toBe(200);
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    const j = await r.json();
    expect(j).toMatchObject({ id: settled, recipe: "trade-finance", state: "Settled", claimExists: true, raised: "700000", target: "700000", exporterIdentityFrozen: false });
    expect(Number(j.lastVerifiedBlock)).toBeGreaterThan(5342140);
  }, 60_000);
  it("GET /verify?carrier=&bl= normalizes the BL number to the same id", async () => {
    const { GET } = await import("../app/api/v1/verify/route");
    const carrier = "0xfe1cdf99c9b8f742eba45aa2dd1458a5d630c9f5ec53fdd10cf4610dfd8958be";
    const r = await GET(get(`http://x/api/v1/verify?carrier=${carrier}&bl=bl-4471`));
    expect(r.status).toBe(200);
    expect((await r.json()).id).toBe(settled);
  }, 60_000);
  it("rejects a malformed id and 404s an unknown one", async () => {
    const { GET } = await import("../app/api/v1/verify/[id]/route");
    expect((await GET(get("http://x"), { params: Promise.resolve({ id: "0x12" }) })).status).toBe(400);
    expect((await GET(get("http://x"), { params: Promise.resolve({ id: "0x" + "00".repeat(31) + "01" }) })).status).toBe(404);
  }, 60_000);
});
