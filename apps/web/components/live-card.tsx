"use client";
import { useEffect, useState } from "react";

export type CardEvent = { kind: "ok" | "no"; title: string; detail: string; result: string; tx?: string };
// Steps through events from the recorded Aevum run (docs/EVIDENCE.json); each links to its real transaction.
export function LiveCard({ events, split }: { events: CardEvent[]; split: { label: string; amount: string }[] }) {
  const [n, setN] = useState(1);
  useEffect(() => { const t = setInterval(() => setN((x) => (x >= events.length + 2 ? 1 : x + 1)), 1600); return () => clearInterval(t); }, [events.length]);
  return (
    <div className="card" aria-label="Recorded ONCE run">
      <div className="hd"><span>Shipment BL-4471 · 1.000 tUSD8</span><span>recorded on Aevum testnet</span></div>
      {events.map((e, i) => (
        <div key={i} className={`ev ${i < n ? `on ${e.kind}` : ""}`}>
          <div className="ic">{e.kind === "ok" ? "✓" : "✕"}</div>
          <div className="t"><b>{e.title}</b><span>{e.detail}</span></div>
          <div className="r">{e.result}{e.tx && <> · <a href={`https://explorer-test.qday.info/tx/${e.tx}`} target="_blank" rel="noreferrer">{e.tx.slice(0, 8)}…</a></>}</div>
        </div>
      ))}
      <div className="split" style={{ opacity: n > events.length ? 1 : 0.25, transition: "opacity .45s" }}>
        {split.map((s) => <div key={s.label}><b>{s.amount}</b>{s.label}</div>)}
      </div>
    </div>
  );
}
