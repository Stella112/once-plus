"use client";
import { useEffect, useState } from "react";
import type { EvidenceStep } from "@/lib/evidence";

const SCENE: Record<number, string> = { 1: "Carrier registers BL-4471", 2: "Three lenders fund one claim", 3: "Second claim with an altered vessel is rejected", 4: "Lost wallet replaced through Reroute", 5: "Delivery confirmed; importer signs offline", 6: "One transaction, five payouts", 7: "BL-4472 fails verification; importer refunded" };

export function Replay({ steps, recordedAt, deltas }: { steps: EvidenceStep[]; recordedAt: string; deltas: Record<string, string> }) {
  const [n, setN] = useState(0);
  const [playing, setPlaying] = useState(true);
  useEffect(() => { if (!playing || n >= steps.length) return; const t = setTimeout(() => setN((x) => x + 1), 1500); return () => clearTimeout(t); }, [n, playing, steps.length]);
  return (
    <div>
      <p className="badge warn" data-testid="replay-label">Recording of a real run on {recordedAt.slice(0, 10)} ({recordedAt.slice(11, 16)} UTC). Nothing on this page is sent to the chain.</p>
      <div className="row">
        <button onClick={() => setPlaying((p) => !p)}>{playing ? "Pause" : "Play"}</button>
        <button onClick={() => { setN(0); setPlaying(true); }}>Restart</button>
        <button onClick={() => setN(steps.length)}>Show all</button>
      </div>
      <ol className="replay">
        {steps.slice(0, n).map((s, i) => (
          <li key={i} className={s.status === "reverted" ? "reverted" : ""}>
            <strong>{(i === 0 || steps[i - 1].step !== s.step) && SCENE[s.step] ? `${s.step}. ${SCENE[s.step]}: ` : ""}</strong>
            {s.action} · <em>{s.status === "reverted" ? "reverted (as intended)" : "success"}</em> · gas {s.gasUsed.toLocaleString("en-US")} ·{" "}
            <a href={`https://explorer-test.qday.info/tx/${s.txHash}`} target="_blank">{s.txHash.slice(0, 12)}…</a>
          </li>
        ))}
      </ol>
      {n >= steps.length && <p data-testid="replay-payouts">Settlement payouts (on-chain balance changes): lender A {deltas.lenderA} · lender B {deltas.lenderB} · lender C {deltas.lenderC} · fee reserve {deltas.feeReserve} · exporter (new wallet) {deltas.exporterNew} tUSD8.</p>}
    </div>
  );
}
