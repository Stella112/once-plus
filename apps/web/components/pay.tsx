"use client";
// /pay/[shipmentId]: the payer sees amount, payee identity and the Waterfall preview, signs ONE EIP-3009 authorization,
// and the relayer submits it. "One signature. No gas." shows only if the payer's tQDAY balance, read at signing time, is 0.
import { useEffect, useState } from "react";
import { keccak256, stringToBytes, type Hex } from "viem";
import { OnceProvider, useOnce } from "@/lib/client";
import type { PublicDeployment } from "@/lib/deployment";
import { fmt } from "@/components/panels";
import { ngnRate } from "@/lib/ngn";

const EXPLORER = "https://explorer-test.qday.info";
type Ob = Awaited<ReturnType<ReturnType<typeof useOnce>["once"]["obligations"]["get"]>>;

function Amt({ v }: { v: bigint | undefined | null }) {
  return <span>{fmt(v)}</span>;
}

function Pay({ id }: { id: Hex }) {
  const { once, wallet } = useOnce();
  const [o, setO] = useState<Ob | null>(null);
  const [payee, setPayee] = useState<string | null>(null);
  const [gasBal, setGasBal] = useState<bigint | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [tx, setTx] = useState<Hex | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const refresh = async () => {
    const x = await once.obligations.get(id);
    setO(x);
    if (x.exists) { const r = await once.identities.resolve(x.shipment.exporterIdentity); setPayee(r.payout ?? "frozen (reroute pending)"); }
  };
  useEffect(() => { refresh().catch((e) => setErr(String(e))); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const pay = async () => {
    setErr(null);
    try {
      const w = wallet("importer");
      if (!w || !o?.exists) throw new Error("payer wallet and an obligation are needed");
      const s = o.shipment;
      const bal = await once.publicClient.getBalance({ address: w.account!.address }); // read at signing time
      setGasBal(bal);
      const auth = await once.offline.sign({
        wallet: w, kind: "once.settle.v1", shipmentId: id, version: s.version, amount: s.amount,
        attemptId: keccak256(stringToBytes(`${id}:pay:${Date.now()}`)), validBefore: BigInt(Math.floor(Date.now() / 1000) + 3600),
      });
      setStatus("Signed — awaiting settlement");
      const r = await fetch("/api/v1/obligations/settle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(auth) });
      const b0 = (await r.json()) as { txHash?: Hex; error?: string; message?: string };
      const b = { hash: b0.txHash, error: b0.message ?? b0.error };
      if (!r.ok || !b.hash) throw new Error(b.error ?? `relay failed (${r.status})`);
      const rc = await once.publicClient.getTransactionReceipt({ hash: b.hash });
      if (rc.status !== "success") throw new Error("relayed transaction reverted");
      setTx(b.hash);
      setStatus("Payment confirmed");
      await refresh();
    } catch (e) { setErr((e as Error).message); setStatus(null); }
  };

  if (err && !o) return <p className="err">{err}</p>;
  if (!o) return <p>Reading the obligation from Aevum…</p>;
  if (!o.exists) return <p data-testid="pay-missing">No obligation with this id.</p>;
  const s = o.shipment, wf = o.waterfall;
  return (
    <section className="panel wide" data-testid="pay-page">
      <h1>Pay obligation <code>{id.slice(0, 10)}…</code></h1>
      <table><tbody>
        <tr><td>Amount</td><td data-testid="pay-amount"><Amt v={s.amount} /></td></tr>
        <tr><td>Payee identity</td><td><code>{s.exporterIdentity}</code> → {payee}</td></tr>
        <tr><td>State</td><td data-testid="pay-state">{s.stateName}</td></tr>
      </tbody></table>
      {wf && <>
        <h3>Where the money goes (Waterfall preview)</h3>
        <ul data-testid="pay-waterfall">
          {wf.lenders.map((l, i) => <li key={i}>Lender <code>{l.lender.slice(0, 10)}…</code>: <Amt v={l.amount} /></li>)}
          <li>Fee reserve: <Amt v={wf.fee} /></li>
          <li>Exporter: <Amt v={wf.exporter} /></li>
        </ul></>}
      {ngnRate !== null && <p className="muted">₦ figures use an illustrative rate ({ngnRate} NGN per USD), not a live quote.</p>}
      {s.stateName === "Delivered" && !tx && <button data-testid="pay-sign" onClick={pay}>Sign once and pay</button>}
      {s.stateName !== "Delivered" && !tx && <p className="muted">Payment opens once the carrier confirms delivery (state Delivered).</p>}
      {status && <p data-testid="pay-status"><b>{status}</b></p>}
      {gasBal === 0n && <p className="badge ok" data-testid="no-gas-badge">One signature. No gas.</p>}
      {gasBal !== null && gasBal > 0n && <p className="muted">Payer tQDAY balance at signing: {gasBal.toString()} wei (badge shown only at zero).</p>}
      {tx && <p>Settlement tx <a href={`${EXPLORER}/tx/${tx}`}>{tx.slice(0, 12)}…</a> · <a href={`/receipts/${id}`}>receipt</a> · <a href={`/verify/${id}`}>public verify</a></p>}
      {err && <p className="err">{err}</p>}
    </section>);
}

export function PayPage({ dep, id }: { dep: PublicDeployment; id: Hex }) {
  return <OnceProvider dep={dep}><main className="wrap"><Pay id={id} /></main></OnceProvider>;
}
