"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Hex } from "viem";
import { verifyReceiptAttestation, type OnceReceipt, type ReceiptAttestation, type Finality } from "@once/sdk";
import { OnceProvider, useAddressBook, useOnce } from "@/lib/client";
import type { PublicDeployment } from "@/lib/deployment";
import { fmt } from "./panels";

function Inner({ shipmentId }: { shipmentId: Hex }) {
  const { once, txUrl, offline } = useOnce();
  const book = useAddressBook();
  const [r, setR] = useState<OnceReceipt | null | undefined>(undefined);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [fin, setFin] = useState<string>("…");
  const [att, setAtt] = useState<ReceiptAttestation | null>(null);
  const [check, setCheck] = useState<ReturnType<typeof verifyReceiptAttestation> | null>(null);
  const pinned = process.env.NEXT_PUBLIC_ATTESTOR_PK_HASH as Hex | undefined;
  // Finality is re-read every 20 s so the badge moves Sequenced → Virtual → ZkVerified while the page is open.
  useEffect(() => {
    if (!r || offline) return;
    const tick = () => fetch(`/api/v1/finality/${r.txHash}`).then((x) => x.json()).then((f: { status: string }) => setFin(f.status)).catch(() => {});
    tick();
    const t = setInterval(tick, 20_000);
    return () => clearInterval(t);
  }, [r, offline]);
  useEffect(() => {
    if (!r || offline || att) return;
    fetch(`/api/v1/receipts/${shipmentId}/attestation`).then((x) => (x.ok ? x.json() : null)).then((j) => j && setAtt(j.attestation)).catch(() => {});
  }, [r, offline, att, shipmentId]);
  /** Pure local check: no network is used (works with the Offline toggle on). */
  const verifyLocal = () => {
    if (!att || !r) return;
    const c = verifyReceiptAttestation(att, { expectedPkHash: pinned, finality: fin as Finality });
    const same = JSON.stringify(att.receipt) === JSON.stringify(once.receipts.json(r));
    setCheck({ ...c, signatureOk: c.signatureOk && same, pqFinal: c.pqFinal && same });
  };
  useEffect(() => {
    if (offline || r) return;
    once.receipts.find(shipmentId).then(async (x) => {
      setR(x);
      if (!x) return;
      setVerified((await once.receipts.verify(x)).onchainMatch);
    }).catch(() => setR(null));
  }, [once, shipmentId, offline, r]);
  const finLabel = fin === "Unknown" ? "finality n/a (local fork: no zkEVM batch RPC)" : fin === "ZkVerified" ? "Abelian ZK-verified" : fin;
  const link = (h: Hex, text: string) => (txUrl(h) ? <a href={txUrl(h)!} target="_blank" rel="noreferrer">{text}</a> : <code title="local fork, no explorer">{text}</code>);
  if (r === undefined) return <p>Loading receipt…</p>;
  if (r === null) return <p data-testid="no-receipt">No settlement found for this shipment yet.</p>;
  return (
    <div data-testid="receipt">
      <p className="big"><b data-testid="amount-in">{fmt(r.amountIn)}</b> in → <b>{r.distributions.length}</b> distributions → BL control to <b data-testid="control-to">{book[r.controlTo?.toLowerCase() ?? ""] ?? r.controlTo}</b></p>
      <p>Tx {link(r.txHash, r.txHash)} · block {r.blockNumber.toString()} · via {r.via} ·{" "}
        <span className={`badge fin-${fin}`} data-testid="finality">{finLabel}</span>{" "}
        <span className={`badge ${verified ? "good" : "bad"}`} data-testid="receipt-verified">{verified === null ? "checking" : verified ? "re-verified on-chain" : "MISMATCH"}</span></p>
      <table className="receipt">
        <thead><tr><th>#</th><th>Kind</th><th>Recipient</th><th>Amount</th><th>Event (log index)</th></tr></thead>
        <tbody>
          {r.distributions.map((d) => (
            <tr key={d.logIndex} data-testid="distribution">
              <td>{d.index.toString()}</td><td>{d.kind}</td><td title={d.recipient}>{book[d.recipient.toLowerCase()] ?? (d.kind === "FeeReserve" ? "Fee reserve" : d.recipient)}</td>
              <td>{fmt(d.amount)}</td><td>{link(r.txHash, `log #${d.logIndex}`)}</td>
            </tr>
          ))}
          {r.controlTo && <tr data-testid="control-row"><td>—</td><td>BL control</td><td title={r.controlTo}>{book[r.controlTo.toLowerCase()] ?? r.controlTo}</td><td>ERC-721 moved</td><td>{link(r.txHash, "ControlTransferred")}</td></tr>}
        </tbody>
      </table>
      <section className="attest" data-testid="attestation">
        <h3>Post-quantum receipt</h3>
        {!att ? <p className="muted">No attestor signature yet.</p> : (
          <>
            <p className="muted">Attestor ML-DSA-65 key hash <code>{att.attestor.publicKeyHash.slice(0, 18)}…</code> {pinned ? (pinned.toLowerCase() === att.attestor.publicKeyHash.toLowerCase() ? "(matches pinned)" : "(DOES NOT match pinned)") : "(not pinned: trust on first use)"} · signed {att.signedAt}</p>
            <button type="button" data-testid="verify-attestation" onClick={verifyLocal}>Verify signature in this browser</button>{" "}
            {check && <span className={`badge ${check.signatureOk ? "good" : "bad"}`} data-testid="attestation-result">{check.signatureOk ? "ML-DSA-65 receipt signature valid (verified locally, no network)" : "receipt signature INVALID"}</span>}{" "}
            {check?.signatureOk && <span className={`badge ${check.pqFinal ? "good" : "warn"}`} data-testid="pq-final">{check.pqFinal ? "PQ-final" : `not PQ-final yet: batch is ${finLabel}, needs ZkVerified`}</span>}
          </>
        )}
        <p className="muted">Post-quantum signatures on the decisions that matter; ECDSA still carries transactions until QDay Phase 2.</p>
      </section>
    </div>
  );
}

export function ReceiptView({ dep, shipmentId }: { dep: PublicDeployment; shipmentId: Hex }) {
  return (
    <OnceProvider dep={dep}>
      <main className="page">
        <p><Link href="/">← dashboard</Link></p>
        <h1>Settlement receipt</h1>
        <p className="muted"><code>{shipmentId}</code></p>
        <Inner shipmentId={shipmentId} />
      </main>
    </OnceProvider>
  );
}
