"use client";
import { useState } from "react";
import { ATTACKS, runAttack, type AttackId, type AttackResult } from "@once/sdk";
import type { PublicDeployment } from "@/lib/deployment";
import { OnceProvider, useOnce } from "@/lib/client";

// Live buttons: same code as the evidence runner (packages/sdk/src/attacks.ts). They need the browser demo keys
// (testnet only). The "relayer" here is a funded demo lender wallet: the server's relayer key never reaches the browser.
function Lab({ delivered, claimedShipmentId }: { delivered?: string; claimedShipmentId: `0x${string}` }) {
  const { dep, publicClient, wallet, pq, hasDemoKeys, txUrl } = useOnce();
  const [res, setRes] = useState<Record<string, AttackResult | string>>({});
  const go = async (id: AttackId) => {
    const w = { carrier: wallet("carrier"), exporterPayout: wallet("exporterNew") ?? wallet("exporter"), impostor: wallet("lenderB"), relayer: wallet("lenderC"), wrongImporter: wallet("lenderA") };
    const carrierPq = pq("carrier");
    if (Object.values(w).some((x) => !x) || !carrierPq) { setRes((r) => ({ ...r, [id]: "Demo keys missing: set NEXT_PUBLIC_DEMO_* (testnet only)." })); return; }
    setRes((r) => ({ ...r, [id]: "Sending…" }));
    try {
      const out = await runAttack({ publicClient, chainId: dep.chainId, addresses: dep.addresses, carrierId: dep.carrierId, exporterIdentity: dep.exporterIdentity,
        claimedBl: "BL4471", claimedShipmentId, deliveredShipmentId: delivered as `0x${string}` | undefined, wallets: w as never, carrierPq }, id);
      setRes((r) => ({ ...r, [id]: out }));
    } catch (e) { setRes((r) => ({ ...r, [id]: `Could not send: ${(e as Error).message.split("\n")[0]}` })); }
  };
  return (
    <table className="tbl" data-testid="attack-live">
      <thead><tr><th>Attack</th><th></th><th>Result</th></tr></thead>
      <tbody>{ATTACKS.map((a) => {
        const r = res[a.id];
        return <tr key={a.id}><td>{a.title}</td>
          <td><button disabled={!hasDemoKeys} onClick={() => go(a.id)}>Try it on testnet</button></td>
          <td>{typeof r === "string" ? r : r ? <>{r.blocked ? "Blocked" : "NOT BLOCKED"}: <code>{r.errorName}</code> {txUrl(r.txHash) && <a href={txUrl(r.txHash)!} target="_blank">tx</a>}</> : "—"}</td></tr>;
      })}</tbody>
    </table>
  );
}

export function AttackLab({ dep, delivered, claimedShipmentId }: { dep: PublicDeployment; delivered?: string; claimedShipmentId: `0x${string}` }) {
  return <OnceProvider dep={dep}><Lab delivered={delivered} claimedShipmentId={claimedShipmentId} /></OnceProvider>;
}
