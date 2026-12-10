// Naira display: only when the human sets NEXT_PUBLIC_DEMO_NGN_PER_USD (an illustrative rate). Never fetched, never invented.
const RATE = Number(process.env.NEXT_PUBLIC_DEMO_NGN_PER_USD ?? "");
export const ngnRate = Number.isFinite(RATE) && RATE > 0 ? RATE : null;
/** "≈ ₦X" for a tUSD8 base-unit amount (1 tUSD8 treated as 1 USD for illustration), or null if no rate is set. */
export const ngn = (units: bigint | null | undefined) =>
  ngnRate === null || units == null ? null : `≈ ₦${((Number(units) / 1e6) * ngnRate).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
