"use client";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode, useRef } from "react";
import { ngn, ngnRate } from "@/lib/ngn";
import Link from "next/link";
import { formatUnits, keccak256, parseUnits, stringToBytes, type Address, type Hex } from "viem";
import { encodeFrames, normalizeBl, OfflineStatus, shipmentIdOf, VEIL_NOTICE, veilDecryptJson, veilEncrypt, veilHash, type SignedAuthorization, type StateName, type VeilEnvelope, blDocument } from "@once/sdk";
import { docFromWire, docToWire, ROLE_LABEL, useOnce, VEIL_PARTIES, type Role, type VeilParty, type WireDocument } from "@/lib/client";
import { AnimatedQR, FrameScanner } from "./qr";

/** tUSD8 with at least 3 decimals: 1.000, 0.420, 0.105. */
export const fmt = (v: bigint | undefined | null) => {
  if (v === undefined || v === null) return "—";
  const [i, f = ""] = formatUnits(v, 6).split(".");
  const n = ngn(v);
  return `${i}.${f.padEnd(3, "0")} tUSD8${n ? ` (${n})` : ""}`;
};
/** Visible label for the naira figures; null when no illustrative rate is set. */
export const NgnNote = () => (ngnRate === null ? null : <p className="muted" data-testid="ngn-note">₦ figures use an illustrative rate ({ngnRate} NGN per USD) set for the demo, not a live quote.</p>);
const short = (a?: string | null) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");
const nowS = () => BigInt(Math.floor(Date.now() / 1000));

type Obligation = Awaited<ReturnType<ReturnType<typeof useOnce>["once"]["obligations"]["get"]>>;

/** Reads the selected shipment on every tick; records "Last verified on-chain" (block + time). */
function useObligationFetch() {
  const { once, bl, dep, tick, offline } = useOnce();
  const id = useMemo(() => { try { return shipmentIdOf(dep.carrierId, normalizeBl(bl)); } catch { return null; } }, [bl, dep.carrierId]);
  const [o, setO] = useState<Obligation | null>(null);
  const [verified, setVerified] = useState<{ block: bigint; time: Date } | null>(null);
  useEffect(() => {
    if (!id || offline) return;
    let live = true;
    Promise.all([once.obligations.get(id), once.publicClient.getBlock()]).then(([x, b]) => {
      if (!live) return;
      setO(x);
      setVerified({ block: b.number!, time: new Date(Number(b.timestamp) * 1000) });
    }).catch(() => {});
    return () => { live = false; };
  }, [id, once, tick, offline]);
  return { id, o: o && o.exists && id && o.shipmentId === id ? o : null, verified };
}
type ObligationView = ReturnType<typeof useObligationFetch>;
const ObligationCtx = createContext<ObligationView | null>(null);
/** One shared chain read per tick for every panel. */
export function ObligationProvider({ children }: { children: ReactNode }) {
  return <ObligationCtx.Provider value={useObligationFetch()}>{children}</ObligationCtx.Provider>;
}
export function useObligation(): ObligationView {
  const v = useContext(ObligationCtx);
  if (!v) throw new Error("useObligation outside ObligationProvider");
  return v;
}

function Btn({ onClick, children, testId, disabled }: { onClick: () => void; children: React.ReactNode; testId: string; disabled?: boolean }) {
  const { busy, address } = useOnce();
  const viewOnly = !(["carrier", "exporter", "lenderA", "importer"] as Role[]).some((r) => address(r));
  return <button type="button" data-testid={testId} disabled={disabled || !!busy || viewOnly} title={viewOnly ? "Connect a testnet wallet to send this transaction" : undefined} onClick={onClick}>{children}</button>;
}
function KeyBadge({ role }: { role: Role }) {
  const { address, walletSource } = useOnce();
  const a = address(role);
  if (!a) return <span className="badge" title="Connect a testnet wallet to act in this role">View only</span>;
  return <span className="badge key" title={a}>{walletSource === "demo" ? "TESTNET DEMO KEY" : "Injected wallet"} · {short(a)}</span>;
}
function Status({ text, testId, tone = "ok" }: { text: string; testId: string; tone?: "ok" | "wait" | "bad" }) {
  return <p className={`status ${tone}`} data-testid={testId}>{text}</p>;
}

/** Send a transaction that must revert on-chain; resolves with its hash for the log, throws if it succeeded. */
async function expectRevert(p: Promise<{ hash: Hex }>): Promise<{ hash: Hex }> {
  try { await p; } catch (e) {
    const hash = (e as { hash?: Hex }).hash;
    if (hash) return { hash };
    throw new Error(`Rejected: ${(e as Error).message.split("\n")[0]}`);
  }
  throw new Error("expected the contract to reject this, but it succeeded");
}

// ------------------------------------------------------------------ header
export function ObligationHeader() {
  const { bl, setBl, offline, manualOffline, setManualOffline, walletSource, setWalletSource, dep } = useOnce();
  const { id, o, verified } = useObligation();
  const state = o ? (o.shipment.stateName as StateName) : verified ? "not registered yet" : "checking the chain…";
  return (
    <header className="top">
      <div className="brand"><b>ONCE</b><span className="muted"> · {dep.network === "aevum" ? "QDay Aevum testnet (44005)" : "local anvil fork of Aevum"}</span></div>
      <p className="tagline" data-testid="tagline"><b>Pay right. Pay once.</b> One shipment, one financing claim, one settlement. Type a bill of lading number to see its live state.</p>
      <label>Bill of lading <input data-testid="bl-input" value={bl} onChange={(e) => setBl(e.target.value)} size={10} /></label>
      <span data-testid="state" className={`badge ${o ? "good" : ""}`}>{state}</span>
      {id && o && <Link href={`/receipts/${id}`} data-testid="receipt-link">receipt</Link>}
      <span className="muted" data-testid="last-verified">{verified ? `${OfflineStatus.LastVerified}: block ${verified.block} · ${verified.time.toLocaleTimeString()}` : ""}</span>
      <span className="spacer" />
      <select value={walletSource} onChange={(e) => setWalletSource(e.target.value as "demo" | "injected")} aria-label="wallet source">
        <option value="demo">Testnet demo wallets</option>
        <option value="injected">My browser wallet</option>
      </select>
      <label className={`toggle ${offline ? "off" : "on"}`}>
        <input type="checkbox" data-testid="offline-toggle" checked={manualOffline} onChange={(e) => setManualOffline(e.target.checked)} /> Offline
      </label>
      <span className={`badge ${offline ? "bad" : "good"}`} data-testid="net-status">{offline ? "Offline" : "Online"}</span>
    </header>
  );
}

// ------------------------------------------------------------------ carrier
export function CarrierPanel() {
  const { once, dep, bl, setBl, wallet, pq, address, run, saveDoc, docs, veil, veils, saveVeil } = useOnce();
  type AiField = { value: string; sourceText: string; flagged: boolean; reason?: string };
  const [ai, setAi] = useState<{ fields?: Record<string, AiField>; suspicious?: string[]; msg: string } | null>(null);
  const readWithAi = async (file: File) => {
    setAi({ msg: "Reading document…" });
    const fd = new FormData();
    fd.append("file", file);
    const r = await fetch("/api/v1/documents/extract", { method: "POST", body: fd }).catch(() => null);
    const j = r ? ((await r.json()) as { fields?: Record<string, AiField>; suspiciousInstructions?: string[]; message?: string; error?: string; notice?: string }) : null;
    setAi(j?.fields ? { fields: j.fields, suspicious: j.suspiciousInstructions, msg: j.notice ?? "Advisory only." } : { msg: j?.message ?? j?.error ?? "AI reading unavailable. Use the manual form." });
  };
  const { id, o } = useObligation();
  const isRemedi = normalizeBl(bl || "X") === "BL4472";
  const [amount, setAmount] = useState(isRemedi ? "0.2" : "1");
  const [cargo, setCargo] = useState("Cocoa beans");
  const [vessel, setVessel] = useState("MV Atlantic Dawn");
  const [voyage, setVoyage] = useState("042W");
  const [pol, setPol] = useState("NGAPP");
  const [pod, setPod] = useState("NLRTM");
  useEffect(() => setAmount(normalizeBl(bl || "X") === "BL4472" ? "0.2" : "1"), [bl]);
  const n = (() => { try { return normalizeBl(bl); } catch { return null; } })();
  const signed = n ? docs[n] : undefined;
  const frames = useMemo(() => (signed ? encodeFrames({ type: "once.document.v1", doc: signed }) : []), [signed]);

  const sign = () => run("Carrier signed document (ECDSA + ML-DSA-65)", async () => {
    const w = wallet("carrier"), s = pq("carrier"), importer = address("importer");
    if (!w || !s || !importer || !n) throw new Error("carrier wallet, carrier ML-DSA key and importer address are needed");
    const amt = parseUnits(amount, 6);
    const content = blDocument({ amount: amt, blNumber: n!, carrierId: dep.carrierId, exporterIdentity: dep.exporterIdentity, importer, cargo: { description: cargo, grossWeightKg: "25000", hsCode: "180100", quantity: "400", unit: "bags" }, consignee: "Rotterdam Foods BV", shipper: "Lagos Cocoa Exporters Ltd", issueDate: new Date().toISOString().slice(0, 10), portOfLoading: pol, portOfDischarge: pod, vessel: vessel, voyage });
    const t = nowS();
    // Veil: encrypt the full BL contents to every permitted party (browser-side, works offline).
    const recipients = VEIL_PARTIES.map((p) => veil(p)?.publicKey).filter((k): k is NonNullable<typeof k> => !!k);
    if (recipients.length) saveVeil(n, (await veilEncrypt(content, recipients)).envelope);
    const d = await once.documents.sign({ carrierId: dep.carrierId, blNumber: n, documentHash: once.documents.hashContent(content), exporterIdentity: dep.exporterIdentity, importer, amount: amt, verifyDeadline: t + 86_400n, version: 1, sigDeadline: t + 3600n }, s, { wallet: w });
    saveDoc(n, docToWire(d));
  });
  return (
    <section className="panel" data-testid="panel-carrier">
      <h2>Carrier <KeyBadge role="carrier" /></h2>
      <p className="muted">Issues the bill of lading, signed with ECDSA and ML-DSA-65 over one EIP-712 digest. Signing works offline.</p>
      <div className="grid2">
        <label>Vessel <input data-testid="doc-vessel" value={vessel} onChange={(e) => setVessel(e.target.value)} /></label>
        <label>Voyage <input value={voyage} onChange={(e) => setVoyage(e.target.value)} /></label>
        <label>Cargo <input value={cargo} onChange={(e) => setCargo(e.target.value)} /></label>
        <label>Invoice (tUSD8) <input data-testid="doc-amount" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label>Port of loading <input value={pol} onChange={(e) => setPol(e.target.value)} /></label>
        <label>Port of discharge <input value={pod} onChange={(e) => setPod(e.target.value)} /></label>
      </div>
      <div className="row ai">
        <label className="link">AI read BL (advisory) <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" data-testid="ai-file" onChange={(e) => e.target.files?.[0] && readWithAi(e.target.files[0])} /></label>
      </div>
      {ai && (
        <div className="muted" data-testid="ai-result">
          <p>{ai.msg}</p>
          {ai.fields && <>
            <table data-testid="ai-fields"><thead><tr><th>Field</th><th>Value</th><th>Read from</th><th></th></tr></thead><tbody>
              {Object.entries(ai.fields).map(([k, f]) => <tr key={k} className={f.flagged ? "flagged" : ""}><td>{k}</td><td>{f.value || "—"}</td><td><mark>{f.sourceText || "—"}</mark></td><td>{f.flagged ? <span className="badge warn">check: {f.reason}</span> : ""}</td></tr>)}
            </tbody></table>
            {!!ai.suspicious?.length && <p className="badge warn" data-testid="ai-injection">Instructions found inside the document were ignored: {ai.suspicious.map((x) => `"${x}"`).join("; ")}</p>}
            <button type="button" className="link" data-testid="ai-apply" onClick={() => { const fl = ai.fields!; const s = (k: string) => fl[k]?.value || null;
              if (s("blNumber")) setBl(s("blNumber")!); if (s("vessel")) setVessel(s("vessel")!); if (s("voyage")) setVoyage(s("voyage")!); if (s("cargo")) setCargo(s("cargo")!);
              if (s("portOfLoading")) setPol(s("portOfLoading")!); if (s("portOfDischarge")) setPod(s("portOfDischarge")!); if (s("amount")) setAmount(s("amount")!); }}>Apply to form (then check every field)</button>
          </>}
        </div>
      )}
      <div className="row">
        <Btn testId="carrier-sign" onClick={sign}>Sign document</Btn>
        <Btn testId="carrier-register" disabled={!signed || !!o} onClick={() => run(`Registered ${n} (Veil ciphertextHash on-chain)`, async () => {
          const env = veils[n!];
          let ciphertextHash: Hex | undefined;
          if (env) {
            ciphertextHash = veilHash(env);
            const r = await fetch(`/api/v1/veil/${ciphertextHash}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(env) });
            if (!r.ok) throw new Error(((await r.json()) as { error?: string }).error ?? "Veil upload failed");
          }
          return once.documents.register(docFromWire(signed!), ciphertextHash, { wallet: wallet("carrier")! });
        })}>Register on-chain</Btn>
        <Btn testId="carrier-altered" disabled={!o} onClick={() => run("Second claim with the same BL number, altered vessel: rejected on-chain", async () => {
          // same BL number, different vessel → same shipmentId; the registry reverts ShipmentExists.
          const w = wallet("carrier")!, s = pq("carrier")!, importer = address("importer")!, t = nowS(), amt = parseUnits(amount, 6);
          const altered = blDocument({ amount: amt, blNumber: n!, carrierId: dep.carrierId, exporterIdentity: dep.exporterIdentity, importer, cargo: { description: cargo, grossWeightKg: "25000", hsCode: "180100", quantity: "400", unit: "bags" }, consignee: "Rotterdam Foods BV", shipper: "Lagos Cocoa Exporters Ltd", issueDate: new Date().toISOString().slice(0, 10), portOfLoading: pol, portOfDischarge: pod, vessel: vessel + " II", voyage });
          const d = await once.documents.sign({ carrierId: dep.carrierId, blNumber: n!, documentHash: once.documents.hashContent(altered), exporterIdentity: dep.exporterIdentity, importer, amount: amt, verifyDeadline: t + 86_400n, version: 1, sigDeadline: t + 3600n }, s, { wallet: w });
          return expectRevert(once.documents.register(d, undefined, { wallet: w, gas: 6_000_000n }));
        })}>Try altered-vessel claim</Btn>
        <Btn testId="carrier-deliver" disabled={!id || !o} onClick={() => run("Delivery confirmed (carrier ECDSA)", () => once.settlement.confirmDelivery(id!, { wallet: wallet("carrier")! }))}>Confirm delivery</Btn>
      </div>
      {signed && <AnimatedQR frames={frames} testId="doc-qr" label={`Signed BL ${n}`} />}
      {n && veils[n] && <p className="muted" data-testid="veil-sealed">Veil: contents sealed for {veils[n].recipients.map((r) => r.party).join(", ")}. {VEIL_NOTICE}</p>}
    </section>
  );
}

// ------------------------------------------------------------------ exporter
export function ExporterPanel() {
  const { once, dep, wallet, run, tick, offline } = useOnce();
  const { id, o } = useObligation();
  const [payout, setPayout] = useState<Address | null | undefined>(undefined);
  useEffect(() => { if (!offline) once.identities.payoutOf(dep.exporterIdentity).then(setPayout).catch(() => {}); }, [once, dep.exporterIdentity, tick, offline]);
  const open = () => run("Financing claim opened", () => once.finance.openClaim({ shipmentId: id!, target: "0.70", repayment: "0.735", expiry: nowS() + 1800n, maxContributors: 10 }, { wallet: wallet("exporter")! }));
  return (
    <section className="panel" data-testid="panel-exporter">
      <h2>Exporter <KeyBadge role="exporter" /></h2>
      <p>Payment identity payout: <b data-testid="payout">{payout === null ? "FROZEN (Reroute pending)" : short(payout ?? undefined)}</b></p>
      <p className="muted">Demo terms: target 0.70, repayment 0.735, expiry 30 min, max 10 lenders. One claim per shipment, ever.</p>
      <div className="row">
        <Btn testId="exporter-open-claim" disabled={!o} onClick={open}>Open financing claim</Btn>
        <Btn testId="exporter-second-claim" disabled={!o?.claim.exists} onClick={() => run("Second financing claim: rejected on-chain (one claim per shipment, ever)", () =>
          expectRevert(once.finance.openClaim({ shipmentId: id!, target: "0.10", repayment: "0.11" }, { wallet: wallet("exporter")!, gas: 300_000n })))}>Try a second claim</Btn>
      </div>
      {o?.claim.funded && <p data-testid="advance">Advance paid to the exporter&apos;s identity: <b>{fmt(o.claim.target)}</b></p>}
      {o?.waterfall && (
        <table className="mini"><tbody>
          {o.waterfall.lenders.map((l, i) => <tr key={i}><td>Lender {short(l.lender)}</td><td>{fmt(l.amount)}</td></tr>)}
          <tr><td>Fee reserve</td><td>{fmt(o.waterfall.fee)}</td></tr><tr><td>Exporter</td><td>{fmt(o.waterfall.exporter)}</td></tr>
        </tbody></table>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ lenders
export function LenderPanel({ role, def }: { role: "lenderA" | "lenderB" | "lenderC"; def: string }) {
  const { once, wallet, run, address, pq } = useOnce();
  const { id, o } = useObligation();
  const [amt, setAmt] = useState(def);
  const [terms, setTerms] = useState<Hex | null>(null);
  const mine = o?.contributions.find((c) => c.lender.toLowerCase() === address(role)?.toLowerCase());
  return (
    <section className="panel" data-testid={`panel-${role}`}>
      <h2>{ROLE_LABEL[role]} <KeyBadge role={role} /></h2>
      {terms && <p className="muted" data-testid={`${role}-terms`}>Terms signed with ML-DSA-65 · hash on-chain <code>{terms.slice(0, 14)}…</code></p>}
      <p>Claim: {o?.claim.exists ? `${fmt(o.claim.raised)} of ${fmt(o.claim.target)}${o.claim.funded ? " (funded)" : ""}` : "none"} · mine: {fmt(mine?.amount ?? 0n)}</p>
      <div className="row">
        <input value={amt} onChange={(e) => setAmt(e.target.value)} size={8} />
        <Btn testId={`${role}-contribute`} disabled={!o?.claim.exists} onClick={() => run(`${ROLE_LABEL[role]} signed terms (ML-DSA-65) and contributed ${amt}`, async () => {
          const r = await once.finance.contribute({ shipmentId: id!, amount: amt, terms: pq(role) ?? undefined }, { wallet: wallet(role)! });
          if (r.terms) setTerms(r.terms.termsHash);
          return r;
        })}>Sign terms &amp; contribute</Btn>
        <VeilViewer party={role} />
        <Btn testId={`${role}-withdraw`} disabled={!o?.claim.exists} onClick={() => run(`${ROLE_LABEL[role]} withdrew (expired claim)`, () => once.finance.withdrawExpired(id!, { wallet: wallet(role)! }))}>Withdraw if expired</Btn>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ importer
export function ImporterPanel() {
  const { once, dep, bl, wallet, run, offline, docs, auths, saveAuth, carrierKeys } = useOnce();
  const { id, o } = useObligation();
  const n = (() => { try { return normalizeBl(bl); } catch { return null; } })();
  const [doc, setDoc] = useState<WireDocument | null>(null);
  const [check, setCheck] = useState<string | null>(null);
  const [kind, setKind] = useState<SignedAuthorization["kind"]>("once.settle.v1");
  const [confirmed, setConfirmed] = useState<{ hash: Hex } | null>(null);
  useEffect(() => { setDoc(null); setCheck(null); setConfirmed(null); setKind(n === "BL4472" ? "once.deposit.v1" : "once.settle.v1"); }, [n]);
  const auth = n ? auths[n] : undefined;
  // PWA queue: a relay requested while offline is kept (localStorage) and sent when the connection returns.
  const [queued, setQueued] = useState<boolean>(() => typeof window !== "undefined" && !!n && localStorage.getItem(`once:queued:${n}`) === "1");
  const queue = (on: boolean) => { if (n) on ? localStorage.setItem(`once:queued:${n}`, "1") : localStorage.removeItem(`once:queued:${n}`); setQueued(on); };
  const authFile = () => auth && new File([JSON.stringify(auth)], `once-authorization-${n}.json`, { type: "application/json" });
  const download = () => { const f = authFile(); if (!f) return; const u = URL.createObjectURL(f); const a = document.createElement("a"); a.href = u; a.download = f.name; a.click(); URL.revokeObjectURL(u); };
  const share = async () => { const f = authFile(); if (!f) return; const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
    if (nav.canShare?.({ files: [f] })) await nav.share({ files: [f], title: "ONCE payment authorization" }); else download(); };
  const importFile = async (f: File) => { try { const a = JSON.parse(await f.text()) as SignedAuthorization; if (!a.binding?.shipmentId) throw new Error(); saveAuth(n!, a); } catch { setCheck("Not a ONCE authorization file"); } };
  const authFrames = useMemo(() => (auth ? encodeFrames(auth) : []), [auth]);

  const accept = async (payload: unknown) => {
    const p = payload as { type?: string; doc?: WireDocument };
    if (p?.type !== "once.document.v1" || !p.doc) { setCheck("Not a ONCE document QR"); return; }
    setDoc(p.doc);
    if (!carrierKeys) { setCheck("Carrier keys not cached yet: go online once to fetch them"); return; }
    const v = await once.documents.verify(docFromWire(p.doc), carrierKeys);
    setCheck(v.ecdsaOk && v.pqOk ? OfflineStatus.DocumentValid : "Document signature INVALID");
  };
  const sign = () => run("Importer signed payment authorization (EIP-3009, local)", async () => {
    const w = wallet("importer");
    if (!w || !doc) throw new Error("importer wallet and a verified document are needed");
    const m = doc.message;
    const a = await once.offline.sign({
      wallet: w, kind, shipmentId: shipmentIdOf(m.carrierId, m.blNumber), version: m.version, amount: BigInt(m.amount),
      attemptId: keccak256(stringToBytes(`${m.blNumber}:${kind}:${Date.now()}`)), validBefore: nowS() + 3600n,
    });
    saveAuth(m.blNumber, a);
    setConfirmed(null);
  });
  const relay = () => run(kind === "once.deposit.v1" ? "Escrow deposit relayed" : "Settlement relayed (one tx, all payouts)", async () => {
    const r = await fetch("/api/v1/obligations/settle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(auth) });
    const body0 = (await r.json()) as { txHash?: Hex; error?: string; message?: string };
    const body = { hash: body0.txHash, error: body0.message ?? body0.error };
    if (!r.ok || !body.hash) throw new Error(body.error ?? `relay failed (${r.status})`);
    // "Payment confirmed" only after we read the receipt ourselves.
    const rc = await once.publicClient.getTransactionReceipt({ hash: body.hash });
    if (rc.status !== "success") throw new Error("relayed transaction reverted");
    saveAuth(n!, null);
    queue(false);
    setConfirmed({ hash: body.hash });
    return { hash: body.hash };
  });
  // A queued relay keeps trying while online: one attempt can fail on a transient error just after the connection returns.
  // Every 5 s, up to 12 attempts; success clears the queue. A replay cannot double-pay: the contract rejects a used nonce.
  const relaying = useRef(false);
  useEffect(() => {
    if (!queued || offline || !auth) return;
    let stop = false, tries = 0;
    const attempt = async () => {
      if (stop || relaying.current) return;
      relaying.current = true;
      try { await relay(); } finally { relaying.current = false; }
      tries++;
    };
    attempt();
    const t = setInterval(() => { if (tries >= 12) clearInterval(t); else attempt(); }, 5_000);
    return () => { stop = true; clearInterval(t); };
  }, [queued, offline]); // eslint-disable-line react-hooks/exhaustive-deps
  const settledOnChain = o?.shipment.stateName === "Settled";
  return (
    <section className="panel wide" data-testid="panel-importer">
      <h2>Importer <KeyBadge role="importer" /></h2>
      <p className="muted">Scan the carrier&apos;s document QR, check it offline against cached carrier keys, sign the payment offline, relay it when back online.
        Carrier keys: {carrierKeys ? `cached ${new Date(carrierKeys.fetchedAt).toLocaleTimeString()}` : "not cached"}.</p>
      <div className="cols">
        <div>
          <FrameScanner testId="importer-scan" onComplete={accept} />
          {n && docs[n] && !doc && <button type="button" className="link" onClick={() => accept({ type: "once.document.v1", doc: docs[n] })}>use document signed on this device</button>}
          {check && <Status testId="doc-check" text={check} tone={check === OfflineStatus.DocumentValid ? "ok" : "bad"} />}
          {doc && <p className="muted">BL {doc.message.blNumber} · {fmt(BigInt(doc.message.amount))} · v{doc.message.version}</p>}
          <div className="row">
            <select value={kind} onChange={(e) => setKind(e.target.value as SignedAuthorization["kind"])} data-testid="auth-kind">
              <option value="once.settle.v1">Pay on delivery (settle)</option>
              <option value="once.deposit.v1">Escrow deposit</option>
            </select>
            <Btn testId="importer-sign" disabled={check !== OfflineStatus.DocumentValid} onClick={sign}>Sign payment</Btn>
            {offline
              ? <Btn testId="importer-relay" disabled={!auth || queued} onClick={() => queue(true)}>{queued ? "Queued: relays when online" : "Queue relay"}</Btn>
              : <Btn testId="importer-relay" disabled={!auth} onClick={relay}>Relay now</Btn>}
          </div>
          <div className="row">
            <button type="button" className="link" disabled={!auth} data-testid="auth-download" onClick={download}>Save as file</button>
            <button type="button" className="link" disabled={!auth} data-testid="auth-share" onClick={share}>Share (Bluetooth, nearby)</button>
            <label className="link">Load file <input type="file" accept="application/json" data-testid="auth-file" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} /></label>
          </div>
          {auth && !confirmed && <Status testId="pay-status" tone="wait" text={OfflineStatus.SignedAwaiting} />}
          {auth && !confirmed && <p className="muted">No funds have moved. If the importer has no funds, the relay fails and nothing is released.</p>}
          {confirmed && kind === "once.settle.v1" && <Status testId="pay-status" text={OfflineStatus.PaymentConfirmed} />}
          {confirmed && kind === "once.deposit.v1" && <Status testId="pay-status" text="Escrow deposit confirmed on-chain (not yet paid out)" />}
          {settledOnChain && id && <p><Link href={`/receipts/${id}`} data-testid="importer-receipt">View settlement receipt →</Link></p>}
        </div>
        <div>{auth && <AnimatedQR frames={authFrames} testId="auth-qr" label="Signed authorization" />}<VeilViewer party="importer" /></div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ recovery authority
export function RecoveryPanel() {
  const { once, dep, wallet, pq, address, run, tick, offline } = useOnce();
  const [p, setP] = useState<{ newPayout: Address; readyAt: bigint; approved: boolean; active: boolean } | null>(null);
  const [now, setNow] = useState(0n);
  useEffect(() => {
    if (offline) return;
    once.identities.pendingReroute(dep.exporterIdentity).then(setP).catch(() => {});
    once.publicClient.getBlock().then((b) => setNow(b.timestamp)).catch(() => {});
  }, [once, dep.exporterIdentity, tick, offline]);
  const approver = wallet("approver");
  const request = () => run("Reroute requested (recovery ML-DSA-65 signature)", async () => {
    const r = pq("recovery"), to = address("exporterNew");
    if (!r || !to || !approver) throw new Error("recovery ML-DSA key, new payout address and a gas wallet are needed");
    return once.identities.requestReroute({ id: dep.exporterIdentity, newPayout: to, sigDeadline: nowS() + 3600n, recovery: r }, { wallet: approver });
  });
  return (
    <section className="panel" data-testid="panel-recovery">
      <h2>Recovery authority <KeyBadge role="approver" /></h2>
      <p className="muted">Changes the exporter&apos;s payout wallet: an ML-DSA-65 request, then route-approver approval, then a {60}s delay. Payouts are frozen while it is pending.</p>
      <p data-testid="reroute-state">{p?.active ? `Pending → ${short(p.newPayout)} · ${p.approved ? "approved" : "awaiting approval"} · ${now >= p.readyAt ? "delay passed" : `ready in ${p.readyAt - now}s`}` : "No pending Reroute"}</p>
      <div className="row">
        <Btn testId="reroute-request" onClick={request}>Request Reroute → new payout</Btn>
        <Btn testId="reroute-approve" disabled={!p?.active} onClick={() => run("Reroute approved", () => once.identities.approveReroute(dep.exporterIdentity, { wallet: approver! }))}>Approve</Btn>
        <Btn testId="reroute-execute" disabled={!p?.active} onClick={() => run("Reroute executed", () => once.identities.executeReroute(dep.exporterIdentity, { wallet: approver! }))}>Execute</Btn>
        <VeilViewer party="approver" label="Try to open Veil document (not a party)" />
        <Btn testId="reroute-cancel" disabled={!p?.active} onClick={() => run("Reroute cancelled", () => once.identities.cancelReroute(dep.exporterIdentity, { wallet: approver! }))}>Cancel</Btn>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ verifier
export function VerifierPanel() {
  const { once, wallet, pq, run } = useOnce();
  const { id, o } = useObligation();
  return (
    <section className="panel" data-testid="panel-verifier">
      <h2>Verifier <span className="badge key">{pq("verifier") ? "TESTNET DEMO KEY · ML-DSA-65" : "no ML-DSA key"}</span></h2>
      <p className="muted">Attests that a shipment failed (ML-DSA-65). The escrow then goes back to the importer. Submitted with the importer&apos;s gas wallet.</p>
      <p>Escrow: <b data-testid="escrow">{fmt(o?.escrow)}</b></p>
      <Btn testId="verifier-refund" disabled={!o || !o.escrow} onClick={() => run("Failure attested, escrow refunded", async () => {
        const v = pq("verifier");
        if (!v) throw new Error("verifier ML-DSA key is not configured");
        return once.refunds.refund(await once.refunds.attestFailure(id!, v), { wallet: wallet("importer")! });
      })}>Attest failure &amp; refund</Btn>
      <VeilViewer party="verifier" />
    </section>
  );
}

/** Fetch the Veil envelope named by the on-chain ciphertextHash, check the hash, decrypt with this party's key. */
export function VeilViewer({ party, label = "Open Veil document" }: { party: VeilParty; label?: string }) {
  const { veil, offline } = useOnce();
  const { o } = useObligation();
  const [view, setView] = useState<{ ok: boolean; text: string } | null>(null);
  const h = o?.shipment.ciphertextHash;
  const has = !!h && !/^0x0+$/.test(h);
  useEffect(() => setView(null), [h]);
  const open = async () => {
    try {
      const kp = veil(party);
      if (!kp) throw new Error("no Veil key for this party");
      const r = await fetch(`/api/v1/veil/${h}`);
      if (!r.ok) throw new Error("Veil envelope not found");
      const env = (await r.json()) as VeilEnvelope;
      if (veilHash(env) !== h) throw new Error("envelope does not match the on-chain ciphertextHash");
      const c = await veilDecryptJson<Record<string, unknown>>(env, kp);
      setView({ ok: true, text: Object.entries(c).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join("\n") });
    } catch (e) {
      setView({ ok: false, text: (e as Error).message });
    }
  };
  if (!has) return null;
  return (
    <div className="veil" data-testid={`veil-${party}`}>
      <button type="button" className="link" data-testid={`veil-open-${party}`} disabled={offline} onClick={open}>{label}</button>
      {view && <pre className={view.ok ? "veil-ok" : "err"} data-testid={`veil-view-${party}`}>{view.text}</pre>}
    </div>
  );
}

export function ActivityLog() {
  const { log, txUrl, busy } = useOnce();
  return (
    <section className="panel wide" data-testid="activity">
      <h2>Activity {busy && <span className="badge">working: {busy}…</span>}</h2>
      <ul className="log">
        {log.map((l, i) => (
          <li key={i} className={l.level} data-testid={i === 0 ? "log-latest" : undefined}>
            <span className="muted">{l.at.slice(11, 19)}</span> {l.text}
            {l.hash && (txUrl(l.hash) ? <a href={txUrl(l.hash)!} target="_blank" rel="noreferrer"> {l.hash.slice(0, 10)}…</a> : <code> {l.hash.slice(0, 10)}…</code>)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Shown when no role has a wallet (the public site): explains what a visitor can do instead of showing disabled buttons only. */
export function ViewModeBanner() {
  const { address, setWalletSource } = useOnce();
  const { id } = useObligation();
  const roles: Role[] = ["carrier", "exporter", "lenderA", "importer"];
  if (roles.some((r) => address(r))) return null;
  return (
    <section className="viewmode" data-testid="view-mode">
      <div>
        <h2>You&apos;re looking at the live contracts</h2>
        <p>Every panel below reads QDay Aevum testnet in real time. Acting as the carrier, a lender or the buyer sends real transactions, so it needs a testnet wallet. Without one, here is the fastest way to see ONCE work:</p>
      </div>
      <div className="vm-actions">
        <Link className="button" href="/replay">Watch the real run, step by step</Link>
        {id && <Link className="button light" href={`/receipts/${id}`}>One payment, five payouts</Link>}
        <Link className="button light" href="/attacks">5 frauds, all blocked</Link>
        <button type="button" className="link" onClick={() => setWalletSource("injected")}>Connect my browser wallet</button>
      </div>
    </section>
  );
}
