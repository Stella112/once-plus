import Link from "next/link";
import { recipeRuns, proofBatches } from "@/lib/evidence";
export const dynamic = "force-dynamic";

export default function Landing() {
  const proofs = proofBatches().flatMap((b) => b.runs).filter((r) => r.result === "complete").length;
  const recipes = recipeRuns();
  return (
    <main className="page landing">
      <p className="muted">ONCE · programmable payments on QDay Aevum testnet, settled in tUSD8</p>
      <h1>A shipment shouldn&apos;t be financeable twice, and a payment shouldn&apos;t go to the wrong account.</h1>
      <p className="tagline"><b>Pay right. Pay once.</b></p>
      <p>ONCE turns a financial obligation (a shipment, an invoice, an order, a service contract, an AI agent&apos;s purchase) into an on-chain agreement that can be checked, financed, protected, refunded and settled automatically. Trade finance is the first use, not the whole product.</p>
      <h2>Three guarantees</h2>
      <ol className="guarantees">
        <li><b>One claim.</b> A shipment can carry one financing claim, ever, within ONCE. A second claim on the same document is rejected by the contract.</li>
        <li><b>Right recipient.</b> Payouts go to a payment identity, not a fixed wallet. It can&apos;t be silently redirected, even if a wallet is stolen.</li>
        <li><b>One settlement.</b> Every lender, the fee and the seller are paid in one transaction, and document control moves to the buyer in the same step.</li>
      </ol>
      <p>The buyer signs once and needs no gas. Anyone can check any obligation at a public page with no login.</p>
      <h2>Recipes</h2>
      <table className="tbl">
        <thead><tr><th>Recipe</th><th>What it does</th><th>Status</th></tr></thead>
        <tbody>
          <tr><td>Trade finance</td><td>Several lenders fund one shipment and are repaid in one settlement</td><td>Built, live on testnet</td></tr>
          <tr><td>Refunds</td><td>A failed, unfinanced order refunds the buyer automatically</td><td>Built, live on testnet</td></tr>
          <tr><td>Metered payments</td><td>Pay for the time actually used, or per verified tick; unused funds go back</td><td>Built, live on testnet</td></tr>
          <tr><td>Shared purchasing</td><td>Several buyers fund one purchase</td><td>Built, live on testnet (roadmap in the plan, built early)</td></tr>
          <tr><td>Milestone payments</td><td>Funds released as a verifier signs off each milestone</td><td>Built, live on testnet (roadmap in the plan, built early)</td></tr>
        </tbody>
      </table>
      <p className="row">
        <Link className="button" href="/demo" data-testid="try-it">Try it</Link>
        <Link href="/verify/0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b">Check BL-4471</Link>
        <Link href="/proof">Proof table ({proofs} completed runs)</Link>
        <Link href="/recipes">Recipes{recipes ? ` (${recipes.runs.length} live runs)` : ""}</Link>
        <Link href="/attacks">Attack lab</Link>
        <Link href="/replay">Replay</Link>
        <Link href="/health">Health</Link>
      </p>
      <p className="muted">Post-quantum signatures on the decisions that matter; ECDSA still carries transactions until QDay Phase 2. Testnet only: small amounts, no real money.</p>
    </main>
  );
}
