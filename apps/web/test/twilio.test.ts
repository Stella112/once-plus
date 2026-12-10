import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { twilioSignatureValid } = await import("../lib/twilio");

// Signature built independently from Twilio's documented scheme: base64(HMAC-SHA1(token, url + sorted key+value pairs)).
const sign = (token: string, url: string, p: Record<string, string>) =>
  createHmac("sha1", token).update(url + Object.keys(p).sort().map((k) => k + p[k]).join("")).digest("base64");

describe("Twilio webhook signature", () => {
  const url = "https://once.example/api/v1/sms/inbound", token = "test-token";
  const params = { From: "+2348000000000", Body: "ONCE:1/2:abc", To: "+15550000000" };
  it("accepts a correct signature", () => {
    expect(twilioSignatureValid(token, url, params, sign(token, url, params))).toBe(true);
  });
  it("rejects a tampered body, another URL, another token and a missing header", () => {
    const s = sign(token, url, params);
    expect(twilioSignatureValid(token, url, { ...params, Body: "ONCE:1/2:xyz" }, s)).toBe(false);
    expect(twilioSignatureValid(token, url + "?x=1", params, s)).toBe(false);
    expect(twilioSignatureValid("other", url, params, s)).toBe(false);
    expect(twilioSignatureValid(token, url, params, null)).toBe(false);
  });
});
