// Screenshot and load check for the style tile. Uses the installed Microsoft Edge through
// playwright-core, so no browser download is needed. Output goes to scratch/design (gitignored).
// Usage: start `npm run dev` in web/, then `node scripts/screenshot.mjs`.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(webRoot, "..", "scratch", "design");
const url = process.env.TILE_URL ?? "http://127.0.0.1:5173/";
const widths = [390, 1280];
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: "msedge", headless: true });
const report = {};

for (const width of widths) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => consoleErrors.push(String(err)));

  await page.goto(url, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForSelector("canvas[role=img]", { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);

  const overflowPx = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  const text = await page.innerText("body");
  const expected = ["88 / 141", "62%", "54–70%", "109 casts", "73 casts per cell", "grid total 109 equals row casts 109"];
  const textChecks = Object.fromEntries(expected.map((needle) => [needle, text.includes(needle)]));
  const fonts = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === "loaded").map((f) => `${f.family} ${f.weight}`),
  );

  const file = join(outDir, `style-tile-${width}.png`);
  await page.screenshot({ path: file, fullPage: true });
  report[`${width}px`] = { screenshot: file, horizontalOverflowPx: overflowPx, consoleErrors, textChecks, fontsLoaded: fonts };
  await page.close();
}

await browser.close();
const reportPath = join(outDir, "style-tile-report.json");
writeFileSync(reportPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
