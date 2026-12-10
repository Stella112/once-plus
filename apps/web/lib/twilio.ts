// Twilio inbound-SMS webhook support for the SMS relay (a Twilio trial account's free number can receive SMS).
// Request signature (X-Twilio-Signature): base64(HMAC-SHA1(authToken, url + concatenated sorted POST params)), per Twilio's
// published webhook security scheme. Without TWILIO_AUTH_TOKEN the route does not accept Twilio-format requests.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export function twilioSignatureValid(authToken: string, url: string, params: Record<string, string>, signature: string | null): boolean {
  if (!signature) return false;
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const expected = createHmac("sha1", authToken).update(Buffer.from(data, "utf8")).digest("base64");
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const twiml = (reply: string) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?><Response><Message>${esc(reply)}</Message></Response>`, { headers: { "content-type": "text/xml" } });
