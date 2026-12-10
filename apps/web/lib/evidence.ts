// Reads the evidence files the runners write (docs/evidence/*.json). Server-only; nothing here is invented: if a file is
// missing the page says so.
import "server-only";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { server } from "@/lib/server";

const dir = () => path.join(server().repoRoot, "docs", "evidence");
export interface ProofRun { n: number; bl: string; shipmentId: string; register: string; claim: string; duplicate: string; settle: string; block: string; payerGasBefore: string; payerGasAfter: string; result: string }
/** Every proof batch for the current deployment, newest last. Only runs marked "complete" count. */
export function proofBatches(): { file: string; ranAt: string; deployment?: string; runs: ProofRun[] }[] {
  if (!existsSync(dir())) return [];
  const settlement = server().once.addresses.settlement.toLowerCase();
  return readdirSync(dir()).filter((f) => /^proof-.*\.json$/.test(f)).map((f) => ({ file: f, ...JSON.parse(readFileSync(path.join(dir(), f), "utf8")) }))
    .filter((b) => String(b.settlement ?? "").toLowerCase() === settlement) // batches without a settlement field predate v3
    .sort((a, b) => String(a.ranAt).localeCompare(String(b.ranAt)));
}
export interface RecipeRun { recipe: string; title: string; id: string; steps: { action: string; hash: string; status: string }[]; payouts: { label: string; recipient: string; amount: string }[]; note?: string }
export function recipeRuns(): { ranAt: string; runs: RecipeRun[] } | null {
  const f = path.join(dir(), "recipes.json");
  if (!existsSync(f)) return null;
  const j = JSON.parse(readFileSync(f, "utf8"));
  return String(j.network ?? "aevum") === server().network ? j : null;
}

export type AttackRow = { id: string; title: string; errorName: string; txHash: string; status: string; gasUsed: string; block: string; blocked: boolean };
/** docs/evidence/attacks.json, written by `pnpm attacks:aevum`. */
export function attackRuns(): { deliveredShipment?: { bl: string; id: string }; runs: { at: string; results: AttackRow[] }[] } | null {
  const f = path.join(dir(), "attacks.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
}

export type EvidenceStep = { step: number; action: string; status: string; gasUsed: number; txHash: string };
/** docs/EVIDENCE.json: the v3 demo run, machine-readable (read by /replay and the benchmark). */
export function demoEvidence(): { recordedAt: string; shipment: { bl: string; id: string }; steps: EvidenceStep[]; settlementDeltas: Record<string, string> } | null {
  const f = path.join(server().repoRoot, "docs", "EVIDENCE.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
}
