import { shipmentIdOf } from "@once/sdk";
import { publicDeployment } from "@/lib/deployment";
import { attackRuns } from "@/lib/evidence";
import { AttackLab } from "@/components/attack-lab";
export const dynamic = "force-dynamic";
const E = "https://explorer-test.qday.info";

export default function Attacks() {
  const dep = publicDeployment();
  const ev = attackRuns();
  const last = ev?.runs.at(-1);
  return (
    <main className="page">
      <h1>Attack lab</h1>
      <p className="badge warn">Staged attacks on testnet</p>
      <p>Each attempt is a real transaction against the deployed contracts, sent with a fixed gas limit so it is mined as a revert. The error name is the contract&apos;s own.</p>
      <h2>Recorded run{last ? ` (${last.at})` : ""}</h2>
      {last ? (
        <table className="tbl" data-testid="attack-evidence">
          <thead><tr><th>Attack</th><th>Result</th><th>Error</th><th>Gas</th><th>Transaction</th></tr></thead>
          <tbody>{last.results.map((r) => <tr key={r.id}><td>{r.title}</td><td>{r.blocked ? "Blocked (reverted)" : "NOT BLOCKED"}</td><td><code>{r.errorName}</code></td><td>{r.gasUsed}</td>
            <td><a href={`${E}/tx/${r.txHash}`} target="_blank">{r.txHash.slice(0, 12)}…</a></td></tr>)}</tbody>
        </table>
      ) : <p>No recorded run yet (<code>pnpm attacks:aevum</code>).</p>}
      <h2>Try it yourself</h2>
      <AttackLab dep={dep} delivered={ev?.deliveredShipment?.id} claimedShipmentId={shipmentIdOf(dep.carrierId, "BL4471")} />
    </main>
  );
}
