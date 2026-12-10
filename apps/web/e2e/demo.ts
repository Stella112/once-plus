// pnpm --filter @once/web e2e — the ONCE demo in a real browser (Playwright/Chromium) against an anvil fork of Aevum.
// Builds the dashboard with anvil's PUBLIC dev keys as NEXT_PUBLIC_DEMO_* (fork only), starts it, clicks through every
// panel including offline sign → online relay, and saves screenshots to docs/screens/.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Locator, type Page } from "playwright";
import { privateKeyToAccount } from "viem/accounts";
import { startLocal } from "../../../tools/anvil/local.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "..");
const screens = path.resolve(web, "..", "..", "docs", "screens");
mkdirSync(screens, { recursive: true });
const PORT = 3005;
const base = `http://127.0.0.1:${PORT}`;

const net = await startLocal(8545);
const k = net.keys;
const env = {
  ...process.env,
  NEXT_DIST_DIR: ".next-e2e", ONCE_NETWORK: "local", ONCE_LOCAL_RPC_URL: net.url, RELAYER_PK: k.relayer, ATTESTOR_MLDSA_SEED: net.seeds.attestor,
  NEXT_PUBLIC_DEMO_CARRIER_PK: k.carrier, NEXT_PUBLIC_DEMO_EXPORTER_PK: k.exporter, NEXT_PUBLIC_DEMO_EXPORTER_NEW_PK: k.exporterNew,
  NEXT_PUBLIC_DEMO_LENDER_A_PK: k.lenderA, NEXT_PUBLIC_DEMO_LENDER_B_PK: k.lenderB, NEXT_PUBLIC_DEMO_LENDER_C_PK: k.lenderC,
  NEXT_PUBLIC_DEMO_IMPORTER_PK: k.importer, NEXT_PUBLIC_DEMO_ROUTE_APPROVER_PK: k.approver,
  NEXT_PUBLIC_DEMO_CARRIER_MLDSA_SEED: net.seeds.carrier, NEXT_PUBLIC_DEMO_RECOVERY_MLDSA_SEED: net.seeds.recovery,
  NEXT_PUBLIC_DEMO_VERIFIER_MLDSA_SEED: net.seeds.verifier,
};
let server: ReturnType<typeof spawn> | undefined;
let ok = false;
const shots: string[] = [];

async function waitText(l: Locator, text: string | RegExp, timeout = 90_000) {
  const t0 = Date.now();
  for (;;) {
    const s = (await l.textContent({ timeout: 5_000 }).catch(() => "")) ?? "";
    if (typeof text === "string" ? s.includes(text) : text.test(s)) return s;
    if (Date.now() - t0 > timeout) throw new Error(`timeout waiting for ${text} in ${await l.evaluate((e) => e.outerHTML.slice(0, 300)).catch(() => "?")} (last: ${s}) · page errors: ${await l.page().locator(".status.bad, .err, [data-testid=log]").allTextContents().then((x) => x.join(" | ").slice(0, 600)).catch(() => "?")}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}
/** Click an action button and wait until the activity log's newest line is its result. */
async function act(page: Page, testId: string, expectOk: string) {
  const before = await page.getByTestId("log-latest").textContent().catch(() => "");
  await page.getByTestId(testId).click();
  const latest = page.getByTestId("log-latest");
  const t0 = Date.now();
  for (;;) {
    const s = (await latest.textContent().catch(() => "")) ?? "";
    if (s && s !== before) {
      const cls = await latest.getAttribute("class");
      if (cls === "err" && !expectOk.startsWith("!")) throw new Error(`${testId} failed: ${s}`);
      if (s.includes(expectOk.replace(/^!/, ""))) return s;
    }
    if (Date.now() - t0 > 120_000) throw new Error(`${testId}: no result (last log: ${s})`);
    await new Promise((r) => setTimeout(r, 250));
  }
}
async function shot(page: Page, name: string) {
  const f = path.join(screens, `${String(shots.length + 1).padStart(2, "0")}-${name}.png`);
  await page.screenshot({ path: f, fullPage: true });
  shots.push(path.basename(f));
  console.log(`  screenshot ${path.basename(f)}`);
}
const step = (s: string) => console.log(`[web-e2e] ${s}`);

try {
  step("building dashboard with fork-only demo keys");
  const b = spawnSync("npx", ["next", "build"], { cwd: web, env, encoding: "utf8", shell: true });
  if (b.status !== 0) throw new Error(`build failed\n${b.stdout}\n${b.stderr}`);
  server = spawn("npx", ["next", "start", "-p", String(PORT)], { cwd: web, env, shell: true, stdio: "ignore" });
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/api/v1/health`)).ok) break; } catch { /* starting */ }
    if (i > 120) throw new Error("server did not start");
    await new Promise((r) => setTimeout(r, 500));
  }

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("  pageerror:", e.message));
  await page.goto(base);
  await waitText(page.getByTestId("panel-importer"), "Carrier keys: cached");
  await waitText(page.getByTestId("state"), "not registered");

  const tick = async (sec: number) => { for (const [m, p] of [["evm_increaseTime", [sec]], ["evm_mine", []]] as const) await fetch(net.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: p }) }); };
  const np = privateKeyToAccount(k.exporterNew).address;
  await page.getByTestId("bl-input").fill("BL-4471");

  step("1 carrier: AI reads the BL (advisory; manual form without LLM_API_KEY), Veil encrypts, ECDSA + ML-DSA-65 sign, register");
  await page.getByTestId("ai-file").setInputFiles({ name: "bl-4471.png", mimeType: "image/png", buffer: Buffer.from("89504e470d0a1a0a", "hex") });
  const ai = await waitText(page.getByTestId("ai-result"), /Advisory only|manual form/);
  if (ai.includes("Advisory only")) await page.getByTestId("ai-apply").click();
  console.log(`  AI reading: ${ai.includes("Advisory only") ? "fields proposed and applied" : "off → manual form"}`);
  await act(page, "carrier-sign", "Carrier signed document");
  await page.getByTestId("doc-qr").waitFor();
  await act(page, "carrier-register", "Registered BL4471");
  await waitText(page.getByTestId("state"), "Registered");
  await waitText(page.getByTestId("veil-sealed"), "exporter, lenderA, lenderB, lenderC, importer, verifier");
  await shot(page, "registered");

  step("2 lenders A/B/C sign terms (ML-DSA-65) and fund 0.40 / 0.20 / 0.10 → target met, advance to the exporter");
  await act(page, "exporter-open-claim", "Financing claim opened");
  for (const l of ["lenderA", "lenderB", "lenderC"]) { await act(page, `${l}-contribute`, "contributed"); await page.getByTestId(`${l}-terms`).waitFor(); }
  await waitText(page.getByTestId("state"), "Financed");
  await waitText(page.getByTestId("advance"), "0.700 tUSD8");
  await shot(page, "funded-advance-paid");

  step("3 a second claim: same BL number with an altered vessel → rejected on-chain; a second claim on the shipment → rejected");
  await act(page, "carrier-altered", "altered vessel: rejected on-chain");
  await act(page, "exporter-second-claim", "Second financing claim: rejected on-chain");
  await shot(page, "altered-vessel-claim-rejected");

  step("4 the exporter's lost wallet is replaced: recovery ML-DSA request → approve → 60 s delay → execute");
  await act(page, "reroute-request", "Reroute requested");
  await waitText(page.getByTestId("payout"), "FROZEN");
  await act(page, "reroute-approve", "Reroute approved");
  await shot(page, "reroute-pending-frozen");
  await tick(61);
  await act(page, "reroute-execute", "Reroute executed");
  await waitText(page.getByTestId("payout"), `${np.slice(0, 6)}…${np.slice(-4)}`);
  await act(page, "carrier-deliver", "Delivery confirmed");
  await waitText(page.getByTestId("state"), "Delivered");

  step("5 Wi-Fi off: scan the BL → Document signature valid; importer signs the payment as a QR → Signed — awaiting settlement; relay queued");
  const docFrames = JSON.parse((await page.getByTestId("doc-qr").getAttribute("data-frames"))!) as string[];
  await page.getByTestId("offline-toggle").check();
  await ctx.setOffline(true);
  await waitText(page.getByTestId("net-status"), "Offline");
  await page.getByTestId("importer-scan-paste").fill(docFrames.join("\n"));
  await page.getByTestId("importer-scan-load").click();
  await waitText(page.getByTestId("doc-check"), "Document signature valid");
  await act(page, "importer-sign", "Importer signed payment authorization");
  await waitText(page.getByTestId("pay-status"), "Signed — awaiting settlement");
  await page.getByTestId("auth-qr").waitFor();
  if ((await page.textContent("body"))!.includes("Payment confirmed")) throw new Error('"Payment confirmed" shown before relay');
  await page.getByTestId("importer-relay").click();
  await waitText(page.getByTestId("importer-relay"), "Queued");
  await shot(page, "offline-signed-awaiting-settlement");

  step("6 Wi-Fi on: the queued payment relays → one tx, five payouts (exporter's NEW wallet), BL control to the importer");
  await ctx.setOffline(false);
  await page.getByTestId("offline-toggle").uncheck();
  await waitText(page.getByTestId("net-status"), "Online");
  await waitText(page.getByTestId("pay-status"), "Payment confirmed", 120_000);
  await waitText(page.getByTestId("state"), "Settled");
  await shot(page, "payment-confirmed");
  for (const p of ["importer", "lenderA"]) {
    await page.getByTestId(`veil-open-${p}`).click();
    await waitText(page.getByTestId(`veil-view-${p}`), "consignee: Rotterdam Foods BV");
  }
  await page.getByTestId("veil-open-approver").click();
  await waitText(page.getByTestId("veil-view-approver"), "not a party");
  await shot(page, "veil-party-vs-non-party");
  await page.getByTestId("importer-receipt").click();
  await page.getByTestId("receipt").waitFor({ timeout: 60_000 });
  const rows = await page.getByTestId("distribution").allTextContents();
  const want = ["0.420", "0.210", "0.105", "0.010", "0.255"];
  if (rows.length !== 5 || !want.every((w, i) => rows[i].includes(`${w} tUSD8`))) throw new Error(`receipt rows: ${rows.join(" | ")}`);
  if (!rows[4].includes("Exporter (new payout)")) throw new Error(`exporter payout did not go to the new wallet: ${rows[4]}`);
  await waitText(page.getByTestId("amount-in"), "1.000 tUSD8");
  await waitText(page.getByTestId("control-to"), "Importer");
  await page.getByTestId("control-row").waitFor();
  await waitText(page.getByTestId("receipt-verified"), "re-verified on-chain");
  await page.getByTestId("verify-attestation").waitFor({ timeout: 60_000 });
  await ctx.setOffline(true);
  await page.getByTestId("verify-attestation").click();
  await waitText(page.getByTestId("attestation-result"), "receipt signature valid (verified locally, no network)");
  await waitText(page.getByTestId("pq-final"), "not PQ-final yet");
  await ctx.setOffline(false);
  await shot(page, "receipt");

  step("7 BL-4472 (0.20 tUSD8, escrowed, unfinanced) fails verification → importer refunded");
  await page.goto(base);
  await page.getByTestId("bl-input").fill("BL-4472");
  await waitText(page.getByTestId("state"), "not registered");
  await act(page, "carrier-sign", "Carrier signed document");
  await act(page, "carrier-register", "Registered BL4472");
  const f2 = JSON.parse((await page.getByTestId("doc-qr").getAttribute("data-frames"))!) as string[];
  await page.getByTestId("importer-scan-paste").fill(f2.join("\n"));
  await page.getByTestId("importer-scan-load").click();
  await waitText(page.getByTestId("doc-check"), "Document signature valid");
  await act(page, "importer-sign", "Importer signed");
  await act(page, "importer-relay", "Escrow deposit relayed");
  await waitText(page.getByTestId("escrow"), "0.200 tUSD8");
  await act(page, "verifier-refund", "escrow refunded");
  await waitText(page.getByTestId("state"), "Refunded");
  await shot(page, "remedi-refunded");

  step("public verify (no wallet) + pay page: same chain data as GET /api/v1/verify");
  const h = await (await page.request.get(`${base}/api/v1/health`)).json();
  const carrierId = h.carrierId ?? h.deployment?.carrierId;
  for (const [bl, state, recipe] of [["BL-4471", "Settled", "trade-finance"], ["bl4472", "Refunded", "refunds"]] as const) {
    const v = await (await page.request.get(`${base}/api/v1/verify?carrier=${carrierId}&bl=${bl}`)).json();
    if (v.state !== state || v.recipe !== recipe || !v.attestorSignature) throw new Error(`verify ${bl}: ${JSON.stringify(v).slice(0, 300)}`);
    await page.goto(`${base}/verify/${v.id}`);
    await waitText(page.getByTestId("verify-state"), state);
    if (bl === "BL-4471") {
      await shot(page, "verify-page");
      await page.goto(`${base}/pay/${v.id}`);
      await waitText(page.getByTestId("pay-state"), "Settled");
      await shot(page, "pay-page");
    }
  }

  step("8 PWA: service worker active, app shell cached");
  const sw = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return { active: !!reg.active, caches: await caches.keys() };
  });
  if (!sw.active || !sw.caches.includes("once-shell-v1") || !sw.caches.includes("once-carrier-keys-v1")) throw new Error(`service worker: ${JSON.stringify(sw)}`);
  console.log(`  service worker active, caches ${sw.caches.join(", ")}`);
  await browser.close();
  ok = true;
} catch (e) {
  console.error(e);
} finally {
  if (server?.pid) spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  net.stop();
}
console.log(ok ? `WEB E2E PASS (${shots.length} screenshots in docs/screens/)` : "WEB E2E FAIL");
process.exit(ok ? 0 : 1);
