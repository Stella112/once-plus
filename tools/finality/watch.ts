// Read-only: poll the finality of an Aevum tx (default: the demo settlement) and record every state transition.
// Usage: tsx finality/watch.ts [txHash] [maxMinutes]. Writes docs/evidence/finality-watch.json as it goes.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createPublicClient, http, type Hex } from "viem";
import { aevumTestnet, finalityStatus } from "@once/sdk";
import { repoRoot } from "../probe/lib.ts";

const demo = JSON.parse(readFileSync(path.join(repoRoot, "docs", "evidence", "demo-run.json"), "utf8"));
const tx = (process.argv[2] || demo.steps.find((s: { action: string; status: string }) => /settle/i.test(s.action) && s.status === "success").hash) as Hex;
const maxMin = Number(process.argv[3] || 240);
const pc = createPublicClient({ chain: aevumTestnet, transport: http("https://rpc-test.qday.info") });
const out = path.join(repoRoot, "docs", "evidence", process.env.FINALITY_OUT ?? "finality-watch.json");
const rec: { tx: Hex; startedAt: string; samples: unknown[]; transitions: { at: string; status: string; batch: string; virtualBatch: string; verifiedBatch: string }[] } =
  { tx, startedAt: new Date().toISOString(), samples: [], transitions: [] };
let last = "";
const t0 = Date.now();
for (;;) {
  try {
    const s = await finalityStatus(pc as never, tx);
    const row = { at: new Date().toISOString(), status: s.status, batch: String(s.batch), virtualBatch: String(s.virtualBatch), verifiedBatch: String(s.verifiedBatch) };
    rec.samples.push(row);
    if (rec.samples.length > 400) rec.samples.splice(1, 1);
    if (s.status !== last) { rec.transitions.push(row); last = s.status; console.log(`${row.at} ${s.status} batch=${row.batch} virtual=${row.virtualBatch} verified=${row.verifiedBatch}`); }
    writeFileSync(out, JSON.stringify(rec, null, 2) + "\n");
    if (s.status === "ZkVerified") { console.log("ZK-VERIFIED reached"); break; }
  } catch (e) { console.log("poll error", (e as Error).message.split("\n")[0]); }
  if (Date.now() - t0 > maxMin * 60_000) { console.log("watch timeout"); break; }
  await new Promise((r) => setTimeout(r, 60_000));
}
