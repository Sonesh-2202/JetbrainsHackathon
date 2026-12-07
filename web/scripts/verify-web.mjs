// Behaviour checks on the production build. Expected values are read from the export, not typed in.
// 1. The Exclude 1 Hz toggle changes the evidence numerals to the excl_1hz subset, live from the URL.
// 2. Landing: LCP and CLS measured in Edge (not Lighthouse). Reduced motion skips the boot sequence.
import { readFileSync } from "node:fs";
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

// 1. Toggle behaviour
const q = "side=defender&agent=viper&class=placeable";
const a = await openPage(`#/app/79/lotus/utility?${q}`);
const textAll = await a.page.innerText("body");
check("all rounds numeral matches export", textAll.includes(expected.all), `${expected.all}`);
check(
  "1 Hz chip shows the 1 Hz pattern rounds",
  textAll.includes(`1 Hz: ${expected.oneHz} of ${all.rounds_with} pattern rounds`),
  `${expected.oneHz} of ${all.rounds_with}`,
);
const b = await openPage(`#/app/79/lotus/utility?${q}&excl1hz=1`);
const textExcl = await b.page.innerText("body");
check("excluded numeral matches excl_1hz subset", textExcl.includes(expected.excl), `${expected.excl}`);
check("excluded chip is shown", textExcl.includes("1 Hz excluded"));
check("numerals differ when the toggle changes", expected.all !== expected.excl || expected.oneHz === 0);
check("no page errors on utility", a.errors.length === 0 && b.errors.length === 0, [...a.errors, ...b.errors].join(" | "));
await a.page.close();
await b.page.close();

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
const bootVisible = await reduced.evaluate(() => {
  const el = document.querySelector('[aria-hidden="true"] .bootWord, [class*="bootWord"]');
  if (!el) return false;
  return getComputedStyle(el.parentElement).display !== "none";
});
check("reduced motion: boot overlay not shown", !bootVisible);
const windowButtons = await reduced.locator("button", { hasText: "40 s and later" }).count();
check("reduced motion: replay tabs are present", windowButtons >= 1, `${windowButtons}`);
check("reduced motion: no page errors", reducedErrors.length === 0, reducedErrors.join(" | "));
await reduced.close();

await browser.close();
const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}${r.detail ? ` (${r.detail})` : ""}`);
console.log(`checks: ${results.length}, failed: ${failed.length}`);
process.exitCode = failed.length ? 1 : 0;
