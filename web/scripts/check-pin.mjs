// DOM check for the pinned replay: at each scroll position, is the replay pinned, and which window is active?
import { chromium } from "playwright-core";

const base = process.env.QA_URL ?? "http://127.0.0.1:4173/";
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`${base}#/`, { waitUntil: "networkidle" });
await page.evaluate(() => sessionStorage.setItem("skyline-boot-seen", "1"));
await page.reload({ waitUntil: "networkidle" });
await page.waitForSelector("#replay", { timeout: 20000 });
await page.waitForTimeout(1500);
const top = await page.evaluate(() => document.getElementById("replay").getBoundingClientRect().top + window.scrollY);
for (const p of [0, 0.25, 0.5, 0.75, 1]) {
  await page.evaluate((y) => window.scrollTo(0, y), top + p * 1350);
  await page.waitForTimeout(1200);
  const state = await page.evaluate(() => {
    const replay = document.getElementById("replay");
    const on = [...document.querySelectorAll("li")].findIndex((li) => li.className.includes("counterOn"));
    const rect = replay.getBoundingClientRect();
    const pin = replay.parentElement?.classList.contains("pin-spacer") ? "pinned" : "not pinned";
    return { pin, sectionTop: Math.round(rect.top), activeCounter: on };
  });
  console.log(`progress ${p}: ${JSON.stringify(state)}`);
}
await browser.close();
