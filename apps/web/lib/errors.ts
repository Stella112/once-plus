// The described API errors: {error: <code>, message, ...}.
// 400 invalid_input · 404 not_found · 409 state_conflict (names the contract error) · 422 signature_invalid ·
// 429 rate_limited · 502 chain_unavailable.
import { NextResponse } from "next/server";
import { explainError } from "@once/sdk";

export type ApiErrorCode = "invalid_input" | "not_found" | "state_conflict" | "signature_invalid" | "rate_limited" | "chain_unavailable" | "not_enabled" | "payload_too_large" | "unsupported_media_type" | "forbidden";
export const CODE_BY_STATUS: Record<number, ApiErrorCode> = {
  400: "invalid_input", 403: "forbidden", 404: "not_found", 409: "state_conflict", 413: "payload_too_large", 415: "unsupported_media_type",
  422: "signature_invalid", 429: "rate_limited", 501: "not_enabled", 502: "chain_unavailable", 503: "chain_unavailable",
};
export function apiError(status: number, code: ApiErrorCode, message: string, extra: Record<string, unknown> = {}) {
  return new NextResponse(JSON.stringify({ error: code, message, ...extra }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), {
    status, headers: { "content-type": "application/json" },
  });
}
const SIG_ERRORS = new Set(["BadEcdsaSignature", "BadPqSignature", "PqKeyMismatch", "BadSignature", "InvalidSignature", "ECDSAInvalidSignature", "ECDSAInvalidSignatureLength", "ECDSAInvalidSignatureS"]);
/** Map a chain/simulation error to 409 state_conflict (contract error named), 422 signature_invalid or 502 chain_unavailable. */
export function chainApiError(e: unknown) {
  const msg = (e as Error)?.message ?? String(e);
  if (/fetch failed|ECONNREFUSED|ETIMEDOUT|HTTP request failed|timed out|ENOTFOUND/i.test(msg)) return apiError(502, "chain_unavailable", "The Aevum RPC did not answer.");
  const x = explainError(e);
  if (SIG_ERRORS.has(x.name) || /signature/i.test(x.name) || /invalid signature/i.test(x.message)) return apiError(422, "signature_invalid", x.message, { contractError: x.name });
  return apiError(409, "state_conflict", x.message, { contractError: x.name });
}
