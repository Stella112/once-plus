// pnpm probe:all — runs P1–P6, prints PASS/FAIL per probe, writes tools/probe/results.json.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { p1, p2, p3, p4, p5, p6 } from "./probes.ts";
import type { ProbeResult } from "./lib.ts";

const replacer = (_k: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);
const results: ProbeResult[] = [];
for (const [id, fn] of [["P1", p1], ["P2", p2], ["P3", p3], ["P4", p4], ["P5", p5], ["P6", p6]] as const) {
  try {
    results.push(await fn());
  } catch (e) {
    results.push({ id, title: "probe crashed", status: "FAIL", facts: {}, notes: [e instanceof Error ? e.message.split("\n")[0] : String(e)] });
  }
  const r = results.at(-1)!;
  console.log(`\n[${r.status}] ${r.id} — ${r.title}`);
  console.log(JSON.stringify(r.facts, replacer, 2));
  for (const n of r.notes) console.log(`  note: ${n}`);
}
const out = { ranAt: new Date().toISOString(), results };
writeFileSync(path.join(import.meta.dirname, "results.json"), JSON.stringify(out, replacer, 2));
console.log("\nSUMMARY: " + results.map((r) => `${r.id}=${r.status}`).join("  "));
const gate = ["P1", "P2", "P3"].every((id) => results.find((r) => r.id === id)?.status === "PASS");
console.log(`T0 GATE (P1, P2, P3-live): ${gate ? "PASS" : "FAIL"}`);
process.exit(gate ? 0 : 1);
