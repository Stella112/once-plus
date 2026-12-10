import { demoEvidence } from "@/lib/evidence";
import { Replay } from "@/components/replay";
export const dynamic = "force-dynamic";
export default function ReplayPage() {
  const ev = demoEvidence();
  return (
    <main className="page">
      <h1>Replay</h1>
      <p>For when the testnet is slow: this plays back the recorded demo run from <code>docs/EVIDENCE.json</code>. Every row links to its real transaction.</p>
      {ev ? <Replay steps={ev.steps} recordedAt={ev.recordedAt} deltas={ev.settlementDeltas} /> : <p>No recording found.</p>}
    </main>
  );
}
