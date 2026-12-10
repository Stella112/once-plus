// Proof table: every completed run of `pnpm proof` on the current deployment, with transactions, block and explorer links,
// plus the reverted duplicate-claim attack in each run. Counts only runs marked complete.
import { proofBatches } from "@/lib/evidence";
export const dynamic = "force-dynamic";
const E = "https://explorer-test.qday.info";
const L = ({ h }: { h: string }) => <a href={`${E}/tx/${h}`} target="_blank" rel="noreferrer"><code>{h.slice(0, 10)}…</code></a>;
export default function Proof() {
  const batches = proofBatches();
  const runs = batches.flatMap((b) => b.runs.map((r) => ({ ...r, ranAt: b.ranAt })));
  const done = runs.filter((r) => r.result === "complete");
  return (
    <main className="wrap" style={{ padding: 24 }}>
      <h1>Proof table</h1>
      <p><b data-testid="proof-count">{done.length}</b> completed full flows on QDay Aevum testnet (chain 44005) with the current contracts. Each run: a fresh shipment, one claim funded by three lenders, a duplicate claim sent as a real transaction (reverted), delivery, and a settlement relayed for a payer holding 0 tQDAY. Source: <code>docs/evidence/proof-*.json</code>, written by <code>pnpm proof</code>.</p>
      {runs.length === 0 ? <p>No proof runs recorded for this deployment yet.</p> : (
        <table className="receipt" data-testid="proof-table"><thead><tr><th>#</th><th>shipmentId</th><th>Claim</th><th>Duplicate claim (reverted)</th><th>Settle</th><th>Block</th><th>Payer tQDAY before/after</th><th>Result</th></tr></thead>
          <tbody>{runs.map((r, i) => (
            <tr key={i} data-testid="proof-row"><td>{i + 1}</td><td><a href={`/verify/${r.shipmentId}`}><code>{r.shipmentId.slice(0, 10)}…</code></a></td><td><L h={r.claim} /></td><td><L h={r.duplicate} /></td><td><L h={r.settle} /></td><td>{r.block}</td><td>{r.payerGasBefore} / {r.payerGasAfter}</td><td>{r.result}</td></tr>
          ))}</tbody></table>)}
      <p><a href="/demo">← dashboard</a></p>
    </main>);
}
