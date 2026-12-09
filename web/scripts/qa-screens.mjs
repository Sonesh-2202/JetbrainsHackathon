// Screenshot, console, overflow and axe-core check for every route at 390, 768, 1280 and 1920 px.
// Runs against the production build (npm run build, then npm run preview). Uses installed Edge.
// Output goes to scratch/design/qa (gitignored until open question 2 is answered).
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(webRoot, "..", "scratch", "design", "qa");
const base = process.env.QA_URL ?? "http://127.0.0.1:4173/";
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const viewports = [
  [390, 900, "390"],
  [768, 900, "768"],
  [1280, 720, "1280x720"],
  [1280, 900, "1280"],
  [1920, 900, "1920"],
];
const routes = [
  ["landing", "#/", 1600],
  ["scout", "#/app", 600],
  ["utility", "#/app/52324/haven/utility?side=defender&class=placeable", 600],
  ["utility-excl1hz", "#/app/52324/haven/utility?side=defender&excl1hz=1", 600],
  ["utility-estimate", "#/app/52324/haven/utility?view=estimate&class=placeable", 600],
  ["operator", "#/app/52324/haven/operator", 600],
  ["mirror", "#/app/mirror/79?map=lotus", 600],
  ["method", "#/method", 600],
  ["print", "#/print/52324", 600],
  ["print-matchup", "#/print/79/vs/96", 600],
  ["styleguide", "#/styleguide", 600],
  ["credits", "#/credits", 600],
  ["briefing", "#/app/52324/briefing", 800],
  ["matchup", "#/app/79/vs/96/lotus", 800],
];

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: "msedge", headless: true });
const report = [];

for (const [width, height, label] of viewports) {
  for (const [name, hash, wait] of routes) {
    const page = await browser.newPage({ viewport: { width, height } });
    const consoleErrors = [];
    page.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(m.text());
    });
    page.on("pageerror", (e) => consoleErrors.push(String(e)));
    await page.goto(`${base}${hash}`, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(wait);
    const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.addScriptTag({ content: axeSource });
    const violations = await page.evaluate(async () => {
      const result = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa"] });
      return result.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
    });
    const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    const file = join(outDir, `${name}-${label}.png`);
    await page.screenshot({ path: file, fullPage: true });
    report.push({ route: name, width, height, label, overflowPx, consoleErrors, seriousViolations: serious, allViolations: violations.length, screenshot: file });
    await page.close();
  }
}

await browser.close();
writeFileSync(join(outDir, "qa-report.json"), JSON.stringify(report, null, 2));
const failing = report.filter((r) => r.consoleErrors.length || r.overflowPx > 0 || r.seriousViolations.length);
console.log(`routes checked: ${report.length}; failing: ${failing.length}`);
for (const r of failing) {
  console.log(JSON.stringify({ route: r.route, width: r.width, overflowPx: r.overflowPx, errors: r.consoleErrors.length, serious: r.seriousViolations }));
}
