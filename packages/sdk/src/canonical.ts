import { keccak256, stringToBytes, type Hex } from "viem";

/**
 * Canonical JSON used for `documentHash`: object keys sorted (by UTF-16 code unit, i.e. JS default sort),
 * no whitespace, UTF-8. Allowed values: string, boolean, null, safe integers, arrays, plain objects.
 * Amounts must be strings of base units (no floats, no bigint) so every implementation hashes the same bytes.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isSafeInteger(value)) throw new TypeError(`canonicalJson: non-integer or unsafe number ${value}`);
      return String(value);
    case "object": {
      if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
      const keys = Object.keys(value as object).sort();
      return `{${keys
        .map((k) => {
          const v = (value as Record<string, unknown>)[k];
          if (v === undefined) throw new TypeError(`canonicalJson: undefined value at key ${k}`);
          return `${JSON.stringify(k)}:${canonicalJson(v)}`;
        })
        .join(",")}}`;
    }
    default:
      throw new TypeError(`canonicalJson: unsupported type ${typeof value}`);
  }
}

/** Bill-of-lading content covered by `documentHash`. */
export interface BillOfLadingContent {
  blNumber: string;
  vessel: string;
  voyage: string;
  cargo: string;
  portOfLoading: string;
  portOfDischarge: string;
  /** Exporter payment identity (bytes32 hex). */
  payeeIdentity: Hex;
  /** Amount in tUSD8 base units (6 decimals), as a decimal string. */
  amount: string;
  [extra: string]: unknown;
}

/** keccak256 of the canonical JSON of the document content. */
export function documentHash(content: BillOfLadingContent | Record<string, unknown>): Hex {
  return keccak256(stringToBytes(canonicalJson(content)));
}

/** Normalise a BL number: uppercase, keep only A–Z and 0–9 (e.g. "bl-4471" → "BL4471"). 1–64 chars. */
export function normalizeBl(bl: string): string {
  const n = bl.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (n.length === 0 || n.length > 64) throw new RangeError(`BL number must normalise to 1–64 chars, got "${n}"`);
  return n;
}
