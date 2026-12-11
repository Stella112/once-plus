import Link from "next/link";
import "./landing.css";
import { attackRuns, demoEvidence, proofBatches, recipeRuns } from "@/lib/evidence";
import { LiveCard, type CardEvent } from "@/components/live-card";
export const dynamic = "force-dynamic";
const TX = "https://explorer-test.qday.info/tx/";
const BL4471 = "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b";

export default function Landing() {
  const ev = demoEvidence();
  const find = (p: string) => ev?.steps.find((s) => s.action.startsWith(p))?.txHash;
  const events: CardEvent[] = [
    { kind: "ok", title: "Carrier signs the bill of lading", detail: "ECDSA + ML-DSA-65, both checked on-chain", result: "registered", tx: find("registerDocument BL4471 (") },
    { kind: "ok", title: "Three lenders fund one claim", detail: "0.40 + 0.20 + 0.10 = 0.70 target", result: "financed", tx: ev?.steps.filter((s) => s.action.includes("contribute")).at(-1)?.txHash },
    { kind: "no", title: "Same BL, altered vessel", detail: "a second claim on the same shipment", result: "rejected", tx: find("registerDocument BL4471 with altered") },
    { kind: "ok", title: "Lost wallet replaced", detail: "recovery key + approver + 60 s delay", result: "rerouted", tx: find("executeReroute") },
    { kind: "ok", title: "Buyer signs once, pays no gas", detail: "a relayer submits; one settlement", result: "settled", tx: find("settle") },
  ];
  const split = [{ label: "Lender A", amount: "0.420" }, { label: "Lender B", amount: "0.210" }, { label: "Lender C", amount: "0.105" }, { label: "Fee", amount: "0.010" }, { label: "Exporter", amount: "0.255" }];
  const proofs = proofBatches().flatMap((b) => b.runs).filter((r) => r.result === "complete");
  const attacks = attackRuns()?.runs.at(-1)?.results ?? [];
  const recipes = recipeRuns()?.runs.length ?? 0;
  return (
    <div className="lp">
      <nav className="nav">
        <Link href="/" className="logo"><i>1</i>once</Link>
        <span className="sp" />
        <a className="l" href="#how">How it works</a>
        <a className="l" href="#catches">What it stops</a>
        <a className="l" href="#proof">Proof</a>
        <Link className="pill dark sm" href="/demo">Open dashboard</Link>
      </nav>

      <header className="hero">
        <h1 className="serif">A shipment shouldn&apos;t be financeable <em>twice</em>.</h1>
        <p className="lead">ONCE turns a shipment, invoice or order into an on-chain agreement: one financing claim, ever; payouts to an identity that can&apos;t be silently redirected; every lender, fee and seller paid in one transaction.</p>
        <div className="cta">
          <Link className="pill dark" href="/demo">Try the live demo</Link>
          <a className="pill light" href="#proof">See real transactions</a>
        </div>
        <div className="fine">Live on QDay Aevum testnet · settled in tUSD8 · no sign-up to verify</div>
        <LiveCard events={events} split={split} />
      </header>

      <section id="how">
        <span className="eyebrow">How it works</span>
        <h2 className="serif">Pay right. Pay once.</h2>
        <p className="sub">Three guarantees, enforced by contracts rather than by trusting each party&apos;s own records.</p>
        <div className="steps">
          <div className="step"><div className="n">01</div><h3 className="serif">One claim</h3><p>A shipment is identified by carrier and BL number, not by its contents. Change the vessel and it is still the same shipment, so a second claim reverts.</p></div>
          <div className="step"><div className="n">02</div><h3 className="serif">Right recipient</h3><p>Payouts go to a payment identity. Changing the wallet needs an ML-DSA recovery key, an independent approver and a delay, and payouts freeze meanwhile.</p></div>
          <div className="step"><div className="n">03</div><h3 className="serif">One settlement</h3><p>The buyer signs one tUSD8 authorization and needs no gas. One transaction pays lenders first, then the fee, then the seller, and hands over document control.</p></div>
        </div>
      </section>

      <section id="catches">
        <span className="eyebrow">What it stops</span>
        <h2 className="serif">Real frauds, sent to the real contracts</h2>
        <p className="sub">Each attempt below was a transaction on Aevum testnet. Every one was mined as a revert with the contract&apos;s own error.</p>
        <div className="catch">
          {attacks.map((a) => (
            <div className="c" key={a.id}><div className="x">✕</div><div><b>{a.title}</b><span>Blocked · <code>{a.errorName}</code> · <a href={TX + a.txHash} target="_blank" rel="noreferrer">view tx</a></span></div></div>
          ))}
          <div className="c"><div className="x">✕</div><div><b>Duplicate financing, payee switches, replays, underpayment</b><span>27 named attack tests in the Foundry suite, plus fuzz and invariant tests. <Link href="/attacks">Open the attack lab</Link></span></div></div>
        </div>
      </section>

      <section id="proof">
        <span className="eyebrow">Proof</span>
        <h2 className="serif">Every number links to the chain</h2>
        <p className="sub">Complete runs on the current contracts: a fresh shipment, three lenders, a rejected duplicate, and a settlement for a buyer holding zero gas.</p>
        <div className="stats">
          <div><b className="serif">{proofs.length}</b><span>complete proof runs</span></div>
          <div><b className="serif">{attacks.filter((a) => a.blocked).length}/{attacks.length}</b><span>live attacks blocked</span></div>
          <div><b className="serif">5</b><span>payouts in one transaction</span></div>
          <div><b className="serif">{recipes}</b><span>live recipe runs</span></div>
        </div>
        <div className="tw"><table className="proof">
          <thead><tr><th>#</th><th>Shipment</th><th>Duplicate claim</th><th>Settlement</th><th>Buyer gas</th></tr></thead>
          <tbody>{proofs.map((r) => (
            <tr key={r.shipmentId}><td>{r.n}</td><td>{r.bl}</td><td><a href={TX + r.duplicate} target="_blank" rel="noreferrer">{r.duplicate.slice(0, 10)}…</a> reverted</td><td><a href={TX + r.settle} target="_blank" rel="noreferrer">{r.settle.slice(0, 10)}…</a></td><td>{r.payerGasBefore} tQDAY</td></tr>
          ))}</tbody>
        </table></div>
      </section>

      <section>
        <span className="eyebrow">One engine</span>
        <h2 className="serif">Trade finance is the first recipe</h2>
        <p className="sub">The same primitives, SDK and API run every recipe.</p>
        <div className="recipes">
          <div><b>Trade finance</b><span>Pooled lenders, one claim, one settlement</span><br /><em>Live on testnet</em></div>
          <div><b>Refunds</b><span>Failed, unfinanced orders refund the buyer</span><br /><em>Live on testnet</em></div>
          <div><b>Metered</b><span>Pay for time used, or per verified tick</span><br /><em>Live on testnet</em></div>
          <div><b>Shared purchasing</b><span>Several buyers fund one purchase</span><br /><em>Live on testnet</em></div>
          <div><b>Milestones</b><span>Release funds as a verifier signs off</span><br /><em>Live on testnet</em></div>
        </div>
      </section>

      <div className="close">
        <h2 className="serif" style={{ fontSize: "clamp(32px,4.4vw,54px)", margin: "0 0 18px" }}>Check any obligation. No login.</h2>
        <div className="cta">
          <Link className="pill dark" href={`/verify/${BL4471}`}>Verify BL-4471</Link>
          <Link className="pill light" href="/replay">Watch the replay</Link>
        </div>
      </div>

      <footer>
        <span>Post-quantum signatures on the decisions that matter; ECDSA still carries transactions until QDay Phase 2. Testnet only.</span>
        <span className="sp" style={{ flex: 1 }} />
        <Link href="/recipes">Recipes</Link><Link href="/proof">Proof table</Link><Link href="/attacks">Attack lab</Link><Link href="/health">Health</Link>
        <a href="https://github.com/Stella112/once-plus">GitHub</a>
      </footer>
    </div>
  );
}
