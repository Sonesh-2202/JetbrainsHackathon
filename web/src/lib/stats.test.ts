// Run with: npm test (node --test). Real-data checks read web/public/data and are skipped when it is absent.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isLowSample, share, wilsonInterval } from "./stats.ts";

const here = dirname(fileURLToPath(import.meta.url));
const teamPath = join(here, "..", "..", "public", "data", "teams", "52324.json");
const round4 = (x: number): number => Math.round(x * 1e4) / 1e4;

test("empty denominator gives the full interval and no share", () => {
  assert.deepEqual(wilsonInterval(0, 0), [0, 1]);
  assert.equal(share(0, 0), null);
});

test("interval contains the observed share and stays inside [0, 1]", () => {
  for (const [s, n] of [
    [0, 5],
    [5, 5],
    [14, 18],
    [1, 141],
  ] as const) {
    const [lo, hi] = wilsonInterval(s, n);
    const p = s / n;
    assert.ok(lo <= p && p <= hi, `${s}/${n}`);
    assert.ok(lo >= 0 && hi <= 1);
  }
});

test("low-sample rule is strict below the threshold", () => {
  assert.equal(isLowSample(7, 8), true);
  assert.equal(isLowSample(8, 8), false);
});

test("matches every stored utility and operator interval in the export", (t) => {
  if (!existsSync(teamPath)) {
    t.skip("web/public/data not built; run npm run data:sync");
    return;
  }
  const team = JSON.parse(readFileSync(teamPath, "utf-8"));
  let checked = 0;
  for (const body of Object.values<any>(team.maps)) {
    for (const row of body.utility) {
      const [lo, hi] = wilsonInterval(row.rounds_with, row.rounds_available);
      assert.equal(round4(lo), row.wilson[0], `low ${row.side} ${row.agent} ${row.class}`);
      assert.equal(round4(hi), row.wilson[1], `high ${row.side} ${row.agent} ${row.class}`);
      checked += 1;
    }
    for (const row of body.utility_by_class) {
      const [lo, hi] = wilsonInterval(row.rounds_with, row.rounds_available);
      assert.equal(round4(lo), row.wilson[0]);
      assert.equal(round4(hi), row.wilson[1]);
      checked += 1;
    }
    for (const side of Object.values<any>(body.operator)) {
      const [lo, hi] = wilsonInterval(side.bought, side.rounds);
      assert.equal(round4(lo), side.wilson[0]);
      assert.equal(round4(hi), side.wilson[1]);
      checked += 1;
    }
  }
  assert.ok(checked > 100, `only ${checked} intervals checked`);
});
