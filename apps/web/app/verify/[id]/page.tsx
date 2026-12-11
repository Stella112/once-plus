// Public verification page: no wallet, no login. Renders exactly the JSON from GET /api/v1/verify/:id.
import { verifyObligation } from "@/lib/verify";
export const dynamic = "force-dynamic";
const EXPLORER = "https://explorer-test.qday.info";
const tusd = (v: unknown) => (typeof v === "string" && /^\d+$/.test(v) ? (Number(v) / 1e6).toFixed(3) + " tUSD8" : String(v));

export default async function Verify({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^0x[0-9a-fA-F]{64}$/.test(id)) return <main style={{ padding: 24 }}><h1>Invalid obligation id</h1></main>;
  const d = await verifyObligation(id as `0x${string}`);
  const rows: [string, React.ReactNode][] = d.exists ? [
    ["Recipe", String(d.recipe)], ["State", <b key="s" data-testid="verify-state">{String(d.state)}</b>],
    ["Carrier", String(d.carrierId)], ["Document version", String(d.version)], ["Document hash", String(d.documentHash)],
    ["Financing claim exists", d.claimExists ? "yes (one claim, ever)" : "no"],
    ["Raised / target", `${tusd(d.raised)} / ${tusd(d.target)}`],
    ["Claim expiry", d.claimExists ? new Date(Number(d.expiry) * 1000).toISOString() : "—"],
    ["Exporter payment identity frozen", d.exporterIdentityFrozen ? "yes (reroute pending)" : "no"],
    ["BL controller (protocol-level document control)", <a key="c" href={`${EXPLORER}/address/${d.controller}`}>{String(d.controller)}</a>],
    ["Last verified on-chain", `block ${d.lastVerifiedBlock} · ${d.lastVerifiedAt}`],
    ["Attestor signature", d.attestorSignature ? "ML-DSA-65 over this JSON (see the API response)" : "not configured"],
  ] : [];
  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: 24, fontFamily: "system-ui" }}>
      <h1>Verify an obligation</h1>
      <p>Public check, no login. Every field is read from QDay Aevum testnet (chain 44005); refreshed at most every 15 s. Same data as <a href={`/api/v1/verify/${id}`}><code>GET /api/v1/verify/{id.slice(0, 10)}…</code></a>.</p>
      <p><code>{id}</code></p>
      {!d.exists ? <p data-testid="verify-state"><b>No obligation with this id.</b> Last verified on-chain: block {String(d.lastVerifiedBlock)}.</p> : (
        <table style={{ borderCollapse: "collapse", width: "100%" }}><tbody>
          {rows.map(([k, v]) => <tr key={k}><td style={{ padding: "6px 8px", borderBottom: "1px solid var(--line)", color: "var(--mut)" }}>{k}</td><td style={{ padding: "6px 8px", borderBottom: "1px solid var(--line)", wordBreak: "break-all" }}>{v}</td></tr>)}
        </tbody></table>)}
      <p style={{ color: "var(--mut)", fontSize: 13 }}>Amounts and addresses on Aevum are public. Duplicate prevention applies within ONCE only.</p>
    </main>);
}
