// Frame capture for the motion review: viewport screenshots of the landing page at fixed points
// along the pinned replay (progress 0.1, 0.5, 0.9) and at the hero. Output in scratch/design/qa.
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(webRoot, "..", "scratch", "design", "qa");
const base = process.env.QA_URL ?? "http://127.0.0.1:4173/";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(`${base}#/`, { waitUntil: "networkidle" });
await page.evaluate(() => sessionStorage.setItem("skyline-boot-seen", "1"));
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(1800);
await page.screenshot({ path: join(outDir, "landing-frame-hero.png") });

const top = await page.evaluate(() => {
  const el = document.getElementById("replay");
  return el ? el.getBoundingClientRect().top + window.scrollY : 0;
});
const range = 1.5 * 900;
for (const p of [0.1, 0.5, 0.9]) {
  await page.evaluate((y) => window.scrollTo(0, y), top + p * range);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(outDir, `landing-frame-replay-${Math.round(p * 100)}.png`) });
}
await browser.close();
console.log(`frames written; page errors: ${errors.length}`);
