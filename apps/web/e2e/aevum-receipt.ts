// Read-only: screenshot the live Aevum receipt page (demo shipment) after verifying the PQ signature in the browser.
// Usage: tsx e2e/aevum-receipt.ts <baseUrl> <shipmentId> <outName>
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
const [base, sid, name] = process.argv.slice(2);
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "docs", "screens", `${name}.png`);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
const p = await ctx.newPage();
await p.goto(`${base}/receipts/${sid}`);
await p.getByTestId("verify-attestation").waitFor({ timeout: 120_000 });
await p.waitForFunction(() => !document.querySelector('[data-testid="finality"]')?.textContent?.includes("…"), null, { timeout: 60_000 });
await ctx.setOffline(true);
await p.getByTestId("verify-attestation").click();
await p.getByTestId("attestation-result").waitFor();
await ctx.setOffline(false);
console.log("finality:", await p.getByTestId("finality").textContent(), "|", await p.getByTestId("attestation-result").textContent(), "|", await p.getByTestId("pq-final").textContent());
await p.screenshot({ path: out, fullPage: true });
console.log("saved", out);
await b.close();
