"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Hex } from "viem";
import type { OnceReceipt } from "@once/sdk";
import { OnceProvider, useAddressBook, useOnce } from "@/lib/client";
import type { PublicDeployment } from "@/lib/deployment";
import { fmt } from "./panels";

function Inner({ shipmentId }: { shipmentId: Hex }) {
  const { once, txUrl, offline } = useOnce();
  const book = useAddressBook();
  const [r, setR] = useState<OnceReceipt | null | undefined>(undefined);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [fin, setFin] = useState<string>("…");
  useEffect(() => {
    if (offline) return;
    once.receipts.find(shipmentId).then(async (x) => {
      setR(x);
      if (!x) return;
      setVerified((await once.receipts.verify(x)).onchainMatch);
      const f = (await (await fetch(`/api/v1/finality/${x.txHash}`)).json()) as { status: string };
      setFin(f.status === "Unknown" ? "finality n/a (local fork: no zkEVM batch RPC)" : f.status);
    }).catch(() => setR(null));
  }, [once, shipmentId, offline]);
  const link = (h: Hex, text: string) => (txUrl(h) ? <a href={txUrl(h)!} target="_blank" rel="noreferrer">{text}</a> : <code title="local fork, no explorer">{text}</code>);
  if (r === undefined) return <p>Loading receipt…</p>;
  if (r === null) return <p data-testid="no-receipt">No settlement found for this shipment yet.</p>;
  return (
    <div data-testid="receipt">
      <p className="big"><b data-testid="amount-in">{fmt(r.amountIn)}</b> in → <b>{r.distributions.length}</b> distributions → BL control to <b data-testid="control-to">{book[r.controlTo?.toLowerCase() ?? ""] ?? r.controlTo}</b></p>
      <p>Tx {link(r.txHash, r.txHash)} · block {r.blockNumber.toString()} · via {r.via} ·{" "}
        <span className={`badge fin-${fin}`} data-testid="finality">{fin}</span>{" "}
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
        </tbody>
      </table>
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
