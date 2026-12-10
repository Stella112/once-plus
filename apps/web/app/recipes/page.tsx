// Recipes on one engine: the refund scene (Remedi) lives in the dashboard; the cards below are real recipe runs recorded by
// `pnpm recipes:aevum`, each re-checked live through the public verify function.
import { recipeRuns } from "@/lib/evidence";
import { verifyObligation } from "@/lib/verify";
export const dynamic = "force-dynamic";
const E = "https://explorer-test.qday.info";
const fmt = (u: string) => (Number(u) / 1e6).toFixed(6);
export default async function Recipes() {
  const r = recipeRuns();
  const live = r ? await Promise.all(r.runs.map((x) => verifyObligation(x.id as `0x${string}`).catch(() => null))) : [];
  return (
    <main className="wrap" style={{ padding: 24 }}>
      <h1>Recipes</h1>
      <p>One engine, five recipes. Trade finance and refunds run in the <a href="/demo">dashboard</a>; metered payments, shared purchasing and milestone payments run on their own small contracts that reuse the same payment identity, fee reserve, one-signature authorization, Waterfall and verify route.</p>
      {!r ? <p data-testid="recipes-missing">No recipe runs recorded for this network yet.</p> : r.runs.map((x, i) => (
        <section key={x.id} className="panel wide" data-testid={`recipe-${x.recipe}`}>
          <h2>{x.title}</h2>
          <p>Obligation <a href={`/verify/${x.id}`}><code>{x.id.slice(0, 12)}…</code></a> · live state: <b data-testid={`recipe-state-${x.recipe}`}>{String((live[i] as { state?: string } | null)?.state ?? "unavailable")}</b> · recipe field: <code>{String((live[i] as { recipe?: string } | null)?.recipe ?? "?")}</code></p>
          <table className="receipt"><thead><tr><th>Payout</th><th>Recipient</th><th>tUSD8</th></tr></thead>
            <tbody>{x.payouts.map((p, j) => <tr key={j} data-testid={`recipe-payout-${x.recipe}`}><td>{p.label}</td><td><code>{p.recipient.slice(0, 10)}…</code></td><td>{fmt(p.amount)}</td></tr>)}</tbody></table>
          <ul>{x.steps.map((s, j) => <li key={j}>{s.action}: <a href={`${E}/tx/${s.hash}`} target="_blank" rel="noreferrer"><code>{s.hash.slice(0, 10)}…</code></a> ({s.status})</li>)}</ul>
          {x.note && <p className="muted">{x.note}</p>}
        </section>))}
      <p><a href="/demo">← dashboard</a></p>
    </main>);
}
