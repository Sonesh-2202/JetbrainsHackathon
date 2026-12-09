// Behaviour checks on the production build. Expected values are read from the export, not typed in.
// 1. Exclude 1 Hz toggle changes the evidence numerals to excl_1hz; Shell shows team coverage.
// 2. Filter changes (side, agent, map switcher) respond in < 200 ms.
// 3. Landing: LCP and CLS measured in Edge. Reduced motion shows replay tabs without boot overlay.
// 4. 1280x720 video-resolution viewport check + Print PDF generation check.
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const base = process.env.QA_URL ?? "http://127.0.0.1:4173/";
const team = JSON.parse(readFileSync(join(webRoot, "public", "data", "teams", "79.json"), "utf-8"));

const all = team.maps.lotus.utility.find((r) => r.side === "defender" && r.agent === "viper" && r.class === "placeable");
const excl = team.by_rate.excl_1hz.maps.lotus.utility.find(
  (r) => r.side === "defender" && r.agent === "viper" && r.class === "placeable",
);
const exclDenominator = team.by_rate.excl_1hz.maps.lotus.rounds.defender;
const oneHz = team.by_rate["1hz"].maps.lotus.utility.find(
  (r) => r.side === "defender" && r.agent === "viper" && r.class === "placeable",
);
const expected = {
  all: `${all.rounds_with} / ${all.rounds_available}`,
  excl: excl ? `${excl.rounds_with} / ${exclDenominator}` : `0 / ${exclDenominator}`,
  oneHz: oneHz ? oneHz.rounds_with : 0,
};
if (!excl) console.log("note: no excl_1hz row for viper placeable on lotus; expecting 0");

const browser = await chromium.launch({ channel: "msedge", headless: true });
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok, detail });

async function openPage(hash, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${base}${hash}`, { waitUntil: "networkidle" });
  await page.waitForSelector("canvas[role=img]", { timeout: 15000 });
  await page.waitForTimeout(400);
  return { page, errors };
}

// 1. Toggle behaviour & Shell coverage strip & filter latency (< 200 ms)
const q = "side=defender&agent=viper&class=placeable";
const a = await openPage(`#/app/79/lotus/utility?${q}`);
const textAll = await a.page.innerText("body");
check("all rounds numeral matches export", textAll.includes(expected.all), `${expected.all}`);
check(
  "1 Hz chip shows the 1 Hz pattern rounds",
  textAll.includes(`1 Hz: ${expected.oneHz} of ${all.rounds_with} pattern rounds`),
  `${expected.oneHz} of ${all.rounds_with}`,
);
check("Shell top bar shows team name and coverage rounds", textAll.includes("CLOUD9") && textAll.includes("series") && textAll.includes("rounds"));

const t0 = performance.now();
await a.page.getByRole("button", { name: "Attack" }).click();
await a.page.waitForFunction(() => document.body.innerText.includes("ATTACK"));
const sideFilterMs = Math.round(performance.now() - t0);
check("side filter responds under 200 ms", sideFilterMs < 200, `${sideFilterMs} ms`);

const t1 = performance.now();
await a.page.getByRole("button", { name: "Colour-blind ramp" }).click();
await a.page.waitForFunction(() => window.location.hash.includes("cb=1"));
const cbFilterMs = Math.round(performance.now() - t1);
check("colour-blind ramp toggle responds under 200 ms", cbFilterMs < 200, `${cbFilterMs} ms`);

const b = await openPage(`#/app/79/lotus/utility?${q}&excl1hz=1`);
const textExcl = await b.page.innerText("body");
check("excluded numeral matches excl_1hz subset", textExcl.includes(expected.excl), `${expected.excl}`);
check("excluded chip is shown", textExcl.includes("1 Hz excluded"));
check("numerals differ when the toggle changes", expected.all !== expected.excl || expected.oneHz === 0);
check("no page errors on utility", a.errors.length === 0 && b.errors.length === 0, [...a.errors, ...b.errors].join(" | "));
await a.page.close();
await b.page.close();

// 1a2. Patch filter & Meta-shift check on G2 Lotus
const patchPage = await openPage("#/app/96/lotus/utility?side=attacker&class=placeable", 1280);
const tPatch = performance.now();
await patchPage.page.locator('[aria-label="Patch filter"] button', { hasText: "11.00" }).click();
await patchPage.page.waitForFunction(() => window.location.hash.includes("patch=11.00"));
const patchMs = Math.round(performance.now() - tPatch);
const patchText = await patchPage.page.innerText("body");
check("patch filter responds under 200 ms", patchMs < 200, `${patchMs} ms`);
check("patch filter and meta-shift table render on utility", patchText.includes("PATCH 11.00") && patchText.includes("META-SHIFT"));
check("verified A / B / C site callouts render on utility", patchText.includes("A SITE") && patchText.includes("C SITE"));
await patchPage.page.close();

// 1b. Operator colour-blind ramp + map switcher + player handles + 1280x720 viewport check
const opPage = await openPage("#/app/52324/haven/operator", 1280);
await opPage.page.setViewportSize({ width: 1280, height: 720 });
await opPage.page.waitForTimeout(200);
const opOverflow = await opPage.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const opText = await opPage.page.innerText("body");
check("operator 1280x720 has zero overflow", opOverflow === 0, `${opOverflow} px`);
check("operator has map switcher and colour-blind toggle", opText.includes("Colour-blind ramp") && opText.includes("lotus"));
check("operator shows economy tiers and round outcome impact", opText.includes("With Operator") && opText.includes("Full (> 17k)"));
check("no page errors on operator", opPage.errors.length === 0, opPage.errors.join(" | "));
await opPage.page.close();

// 1b2. Matchup compare & Briefing VOD/Player checks
const vsPage = await openPage("#/app/79/vs/96/lotus", 1280);
const vsText = (await vsPage.page.innerText("body")).toLowerCase();
check("matchup compares Cloud9 vs G2 Esports on lotus with A/B/C sites", vsText.includes("cloud9") && vsText.includes("g2 esports") && vsText.includes("head-to-head metrics") && (vsText.includes("a site") || vsText.includes("c site")));
check("no page errors on matchup", vsPage.errors.length === 0, vsPage.errors.join(" | "));
await vsPage.page.close();

const briefPage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const briefErrors = [];
briefPage.on("pageerror", (e) => briefErrors.push(String(e)));
briefPage.on("console", (m) => m.type() === "error" && briefErrors.push(m.text()));
await briefPage.goto(`${base}#/app/52324/briefing`, { waitUntil: "networkidle" });
await briefPage.waitForSelector("h1", { timeout: 10000 });
await briefPage.waitForTimeout(400);
const briefText = await briefPage.innerText("body");
const vodCount = await briefPage.locator("details summary", { hasText: "VOD rounds" }).count();
check("briefing renders player habits, meta-shift, and collapsible VOD rounds", briefText.includes("PLAYER SIGNATURE HABITS") && vodCount > 0 && briefErrors.length === 0, `vod=${vodCount}`);
await briefPage.close();

// 1b3. End-to-end click navigation from Landing -> Scout Select -> Utility map -> Operator watch
const navPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const navErrors = [];
navPage.on("pageerror", (e) => navErrors.push(String(e)));
navPage.on("console", (m) => m.type() === "error" && navErrors.push(m.text()));
await navPage.goto(`${base}#/`, { waitUntil: "networkidle" });
await navPage.getByRole("link", { name: "Open the scouting board" }).click();
await navPage.waitForSelector("table", { timeout: 10000 });
await navPage.locator('nav[aria-label="Modules"] a', { hasText: "Utility map" }).click();
await navPage.waitForFunction(() => window.location.hash.includes("/utility"));
await navPage.waitForSelector("canvas[role=img]", { timeout: 10000 });
await navPage.locator('nav[aria-label="Modules"] a', { hasText: "Operator watch" }).click();
await navPage.waitForFunction(() => window.location.hash.includes("/operator"));
await navPage.waitForFunction(() => document.querySelector("h1")?.innerText.includes("OPERATOR"));
await navPage.locator('nav[aria-label="Modules"] a', { hasText: "Scout select" }).click();
await navPage.waitForSelector("table", { timeout: 10000 });
await navPage.locator('nav[aria-label="Modules"] a', { hasText: "Operator watch" }).click();
await navPage.waitForFunction(() => window.location.hash.includes("/operator"));
check("sidebar Utility map & Operator watch navigation works from Scout Select", navErrors.length === 0, navErrors.join(" | "));
await navPage.close();

// 1c. Print view PDF export check
const outQaDir = resolve(webRoot, "..", "scratch", "design", "qa");
mkdirSync(outQaDir, { recursive: true });
const printPage = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const printErrors = [];
printPage.on("pageerror", (e) => printErrors.push(String(e)));
await printPage.goto(`${base}#/print/52324`, { waitUntil: "networkidle" });
await printPage.waitForSelector("table", { timeout: 10000 });
const pdfPath = join(outQaDir, "print-52324.pdf");
await printPage.pdf({ path: pdfPath, format: "A4", landscape: true, printBackground: true });
const pdfSize = statSync(pdfPath).size;
check("print view exports non-empty PDF", pdfSize > 5000 && printErrors.length === 0, `${pdfSize} bytes`);
await printPage.close();

const printVsPage = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const printVsErrors = [];
printVsPage.on("pageerror", (e) => printVsErrors.push(String(e)));
await printVsPage.goto(`${base}#/print/79/vs/96`, { waitUntil: "networkidle" });
await printVsPage.waitForSelector("table", { timeout: 10000 });
const printVsText = (await printVsPage.innerText("body")).toLowerCase();
const vsPdfPath = join(outQaDir, "print-79-vs-96.pdf");
await printVsPage.pdf({ path: vsPdfPath, format: "A4", landscape: true, printBackground: true });
const vsPdfSize = statSync(vsPdfPath).size;
check("matchup print dossier renders shared deltas, Op holders, and exports PDF", vsPdfSize > 5000 && printVsErrors.length === 0 && printVsText.includes("shared map deltas") && printVsText.includes("operator holders"), `${vsPdfSize} bytes`);
await printVsPage.close();

// 2. Landing: vitals and reduced motion
const landing = await openPage("#/", 1280);
await landing.page.waitForTimeout(1500);
const vitals = await landing.page.evaluate(
  () =>
    new Promise((resolveVitals) => {
      let lcp = 0;
      let cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) lcp = e.startTime;
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
      setTimeout(() => resolveVitals({ lcpMs: Math.round(lcp), cls: Number(cls.toFixed(4)) }), 800);
    }),
);
check("landing LCP under 2.5 s (Edge, not Lighthouse)", vitals.lcpMs > 0 && vitals.lcpMs < 2500, `${vitals.lcpMs} ms`);
check("landing CLS under 0.1", vitals.cls < 0.1, `${vitals.cls}`);
check("landing has no page errors", landing.errors.length === 0, landing.errors.join(" | "));
await landing.page.close();

const reduced = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await reduced.emulateMedia({ reducedMotion: "reduce" });
const reducedErrors = [];
reduced.on("pageerror", (e) => reducedErrors.push(String(e)));
await reduced.goto(`${base}#/`, { waitUntil: "networkidle" });
await reduced.waitForTimeout(600);
const windowButtons = await reduced.locator("button", { hasText: "40 s and later" }).count();
check("reduced motion: replay tabs are present", windowButtons >= 1, `${windowButtons}`);
check("reduced motion: no page errors", reducedErrors.length === 0, reducedErrors.join(" | "));
await reduced.close();

await browser.close();
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.detail ? ` (${r.detail})` : ""}`);
console.log(`checks: ${results.length}, failed: ${failed.length}`);
process.exitCode = failed.length ? 1 : 0;
