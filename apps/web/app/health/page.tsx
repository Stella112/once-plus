import { health } from "../api/v1/health/route";
export const dynamic = "force-dynamic";
export default async function HealthPage() {
  const h = await health();
  return (
    <main className="page">
      <h1>Health</h1>
      <p data-testid="health-rpc">RPC {h.rpcOk ? "OK" : "NOT ANSWERING"} · chain {h.chainId ?? "—"} · latest block {h.latestBlock?.toString() ?? "—"} · read at {h.time}</p>
      <table className="tbl"><thead><tr><th>Contract</th><th>Address</th><th>Has code</th></tr></thead>
        <tbody>{h.contracts.map((c) => <tr key={c.address}><td>{c.name}</td><td><a href={`https://explorer-test.qday.info/address/${c.address}`}>{c.address}</a></td><td>{c.hasCode === null ? "unknown" : c.hasCode ? "yes" : "NO"}</td></tr>)}</tbody></table>
      <p>JSON: <a href="/api/v1/health">/api/v1/health</a></p>
    </main>
  );
}
