// Records the narrated demo video's picture: one scene per narration clip, with a caption bar. Writes the raw recording and
// scene start offsets (ms from recording start) to docs/video/build/. ffmpeg then lays each clip at its offset.
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";

const root = path.resolve(import.meta.dirname, "../../..");
const out = path.join(root, "docs", "video", "build");
const base = process.env.BASE ?? "http://localhost:3000";
const scenes = JSON.parse(readFileSync(path.join(root, "docs", "video", "narration.json"), "utf8")) as { id: string; page: string; text: string }[];
const dur = Object.fromEntries(readFileSync(path.join(out, "durations.txt"), "utf8").trim().split("\n").map((l) => { const [k, v] = l.split(" "); return [k, Number(v) * 1000]; }));
const TITLES: Record<string, string> = {
  s1: "ONCE · Pay right. Pay once.", s2: "Real demo run on Aevum testnet (recording)", s3: "One transaction, five payouts", s4: "Public verify: no wallet, no login",
  s5: "Attack lab: real frauds, all reverted", s6: "One engine, five recipes", s7: "Proof table and live health", s8: "github.com/Stella112/once-plus",
};

const caption = async (p: Page, t: string) => p.evaluate((t) => {
  let el = document.getElementById("__cap");
  if (!el) { el = document.createElement("div"); el.id = "__cap"; Object.assign(el.style, { position: "fixed", left: "0", right: "0", bottom: "0", padding: "14px 24px", background: "rgba(17,17,17,.92)", color: "#fff", font: "400 26px Georgia, \"Palatino Linotype\", serif", zIndex: "99999", letterSpacing: "-.01em" }); document.body.appendChild(el); }
  el.textContent = t;
  document.querySelectorAll("nextjs-portal").forEach((n) => ((n as HTMLElement).style.display = "none"));
}, t);
const scrollFor = async (p: Page, ms: number) => {
  const h = await p.evaluate(() => document.body.scrollHeight - window.innerHeight);
  const steps = Math.max(1, Math.floor(ms / 250));
  for (let i = 1; i <= steps; i++) { await p.evaluate((y) => window.scrollTo({ top: y }), Math.max(0, (h * i) / steps)); await p.waitForTimeout(250); }
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: out, size: { width: 1280, height: 720 } } });
const t0 = Date.now();
const page = await ctx.newPage();
const marks: Record<string, number> = {};
for (const s of scenes) {
  await page.goto(base + s.page, { waitUntil: "networkidle", timeout: 120_000 }).catch(() => {});
  await caption(page, TITLES[s.id]);
  marks[s.id] = Date.now() - t0;
  const ms = dur[s.id] + 900;
  if (s.id === "s2") { await page.waitForTimeout(ms); await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight })); }
  else if (s.id === "s7") { await scrollFor(page, ms / 2); await page.goto(base + "/health", { waitUntil: "networkidle" }).catch(() => {}); await caption(page, TITLES.s7); await page.waitForTimeout(ms / 2 - 300); }
  else if (s.id === "s1" || s.id === "s8") { await page.waitForTimeout(ms * 0.4); await scrollFor(page, ms * 0.6); }
  else await scrollFor(page, ms);
}
marks.end = Date.now() - t0;
const video = page.video()!;
await ctx.close();
await browser.close();
renameSync(await video.path(), path.join(out, "raw.webm"));
writeFileSync(path.join(out, "marks.json"), JSON.stringify(marks, null, 2));
console.log("recorded", marks);
