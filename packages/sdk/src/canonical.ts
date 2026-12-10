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

/** Cargo block of a once.bl.v1 document. Quantities are strings. */
export interface BlCargo { description: string; grossWeightKg: string; hsCode: string; quantity: string; unit: string }

/**
 * Canonical bill of lading, schema "once.bl.v1" (keys sorted, UTF-8, no whitespace; documentHash = keccak256 of these bytes).
 * Amounts are strings in tUSD8 base units.
 */
export interface BillOfLadingContent {
  amount: string;
  blNumber: string;
  cargo: BlCargo;
  carrierId: Hex;
  consignee: string;
  currency: "tUSD8";
  exporterIdentity: Hex;
  importer: Hex;
  issueDate: string;
  portOfDischarge: string;
  portOfLoading: string;
  schema: "once.bl.v1";
  shipper: string;
  vessel: string;
  voyage: string;
}

/** Build a once.bl.v1 document (normalizes the BL number, fixes schema and currency). */
export function blDocument(p: Omit<BillOfLadingContent, "schema" | "currency" | "amount"> & { amount: bigint | string }): BillOfLadingContent {
  return {
    amount: typeof p.amount === "bigint" ? p.amount.toString() : p.amount,
    blNumber: normalizeBl(p.blNumber),
    cargo: { description: p.cargo.description, grossWeightKg: p.cargo.grossWeightKg, hsCode: p.cargo.hsCode, quantity: p.cargo.quantity, unit: p.cargo.unit },
    carrierId: p.carrierId, consignee: p.consignee, currency: "tUSD8", exporterIdentity: p.exporterIdentity, importer: p.importer,
    issueDate: p.issueDate, portOfDischarge: p.portOfDischarge, portOfLoading: p.portOfLoading, schema: "once.bl.v1",
    shipper: p.shipper, vessel: p.vessel, voyage: p.voyage,
  };
}

/** keccak256 of the canonical JSON of the document content. */
export function documentHash(content: BillOfLadingContent | Record<string, unknown>): Hex {
  // Any object hashes canonically; ONCE documents use blDocument() (once.bl.v1).
  return keccak256(stringToBytes(canonicalJson(content)));
}

/** Normalise a BL number: uppercase, keep only A–Z and 0–9 (e.g. "bl-4471" → "BL4471"). 1–64 chars. */
export function normalizeBl(bl: string): string {
  const n = bl.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (n.length === 0 || n.length > 64) throw new RangeError(`BL number must normalise to 1–64 chars, got "${n}"`);
  return n;
}
