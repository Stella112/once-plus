// Captures the README screenshots from the live site and the Aevum explorer. Run: npx tsx e2e/readme-shots.ts [baseUrl]
import { chromium, type Page } from "playwright";
const base = process.argv[2] ?? "https://once-plus.vercel.app";
const out = new URL("../../../docs/screens/readme/", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
const BL = "0x311da938e31cc88cf85b00f0e4fd9d3ba15ec70cea4c9e958896be216e5f4e0b";
const X = "https://explorer-test.qday.info/tx/";
const SETTLE = "0x06708e93afdedf01c2fc798f715082620262fa2513d37620f8ad3ad5dab69ffa";
const DUP = "0x994869aa3996a1c6c24b08d176d4b1603af06a1689e79dfba35c7f7e2886f4e5";
const hideDev = (p: Page) => p.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((n) => ((n as HTMLElement).style.display = "none")));
const shots: { name: string; url: string; wait?: number; scrollTo?: string; fullHeight?: number; before?: (p: Page) => Promise<void> }[] = [
  { name: "01-landing", url: base + "/", wait: 9000 },
  { name: "02-explorer-settlement", url: X + SETTLE, wait: 8000, fullHeight: 1500 },
  { name: "03-receipt", url: `${base}/receipts/${BL}`, wait: 7000, before: async (p) => { await p.getByRole("button", { name: /Verify signature/i }).click({ timeout: 8000 }).catch(() => {}); await p.waitForTimeout(3000); } },
  { name: "04-explorer-duplicate-reverted", url: X + DUP, wait: 8000 },
  { name: "05-attack-lab", url: base + "/attacks", wait: 5000 },
  { name: "06-verify", url: `${base}/verify/${BL}`, wait: 6000 },
  { name: "07-recipes", url: base + "/recipes", wait: 5000 },
  { name: "08-dashboard", url: base + "/demo", wait: 7000 },
  { name: "09-proof", url: base + "/proof", wait: 5000 },
];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const only = process.argv[3]?.split(",");
for (const s of shots.filter((x) => !only || only.some((o) => x.name.startsWith(o)))) {
  await p.goto(s.url, { waitUntil: "domcontentloaded", timeout: 90_000 }).catch(() => {});
  await p.waitForTimeout(s.wait ?? 4000);
  await hideDev(p);
  if (s.before) await s.before(p);
  if (s.fullHeight) await p.setViewportSize({ width: 1440, height: s.fullHeight });
  await p.screenshot({ path: out + s.name + ".png" });
  if (s.fullHeight) await p.setViewportSize({ width: 1440, height: 900 });
  console.log("ok", s.name);
}
await b.close();
