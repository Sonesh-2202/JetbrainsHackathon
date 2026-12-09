// Real-data checks for the insight engine. Skipped when web/public/data is not built.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { MapsFile, TeamFile } from "./data.ts";
import { generateInsights, generateInsightsForPatch } from "./insights.ts";

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, "..", "..", "public", "data");
const read = <T>(path: string): T | null => (existsSync(join(dataDir, path)) ? (JSON.parse(readFileSync(join(dataDir, path), "utf-8")) as T) : null);

test("FlyQuest Red: a Viper placeable insight carries the tile's numbers", (t) => {
  const team = read<TeamFile>("teams/52324.json");
  const maps = read<MapsFile>("maps.json");
  if (!team || !maps) return t.skip("web/public/data not built");
  const items = generateInsights(team, maps, 8);
  const viper = items.find((i) => i.id === "utility|52324|haven|defender|viper|placeable");
  assert.ok(viper, "viper insight present");
  assert.equal(viper.count, 88);
  assert.equal(viper.of, 141);
  assert.ok(items.length >= 5, `only ${items.length} insights`);
});

test("every insight is internally consistent and carries its reason", (t) => {
  const team = read<TeamFile>("teams/52324.json");
  const maps = read<MapsFile>("maps.json");
  if (!team || !maps) return t.skip("web/public/data not built");
  for (const i of generateInsights(team, maps, 8)) {
    assert.ok(i.count <= i.of, i.id);
    assert.ok(i.wilson[0] <= i.share + 1e-9 && i.share <= i.wilson[1] + 1e-9, i.id);
    assert.ok(i.caveat.length > 0, i.id);
    if (i.kind === "timing" || i.kind === "concentration" || i.kind === "operator" || i.kind === "hold" || i.kind === "avoided") {
      assert.ok(i.option && i.option.length > 0, `${i.id} needs an option to test`);
    }
  }
});

test("hold and handoff insights are generated with valid denominators", (t) => {
  const team = read<TeamFile>("teams/52324.json");
  const maps = read<MapsFile>("maps.json");
  if (!team || !maps) return t.skip("web/public/data not built");
  const items = generateInsights(team, maps, 8);
  const holds = items.filter((i) => i.kind === "hold");
  assert.ok(holds.length > 0, "hold insights generated");
  for (const h of holds) {
    assert.equal(h.side, "defender");
    assert.ok(h.count <= h.of && h.of > 0);
  }
  const handoffs = items.filter((i) => i.kind === "handoff");
  assert.ok(handoffs.length > 0, "handoff insights generated when mid-round handoffs exist");
  for (const hf of handoffs) {
    assert.ok(hf.count <= hf.of && hf.of > 0);
  }
});

test("ranking puts sampled insights first, ordered by the interval lower bound", (t) => {
  const team = read<TeamFile>("teams/79.json");
  const maps = read<MapsFile>("maps.json");
  if (!team || !maps) return t.skip("web/public/data not built");
  const items = generateInsights(team, maps, 8);
  const firstLow = items.findIndex((i) => i.lowSample);
  if (firstLow >= 0) {
    assert.ok(items.slice(firstLow).every((i) => i.lowSample), "low-sample items come last");
  }
  const sampled = items.filter((i) => !i.lowSample);
  for (let k = 1; k < sampled.length; k += 1) {
    assert.ok(sampled[k - 1].score >= sampled[k].score - 1e-12, "descending by score");
  }
  assert.ok(items.length > 0, "Cloud9 has self-scouting insights");
});

test("op_impact and site_skew insights carry options and handles", (t) => {
  const team = read<TeamFile>("teams/52324.json");
  const maps = read<MapsFile>("maps.json");
  if (!team || !maps) return t.skip("web/public/data not built");
  const items = generateInsights(team, maps, 8);
  const opImpacts = items.filter((i) => i.kind === "op_impact");
  assert.ok(opImpacts.length > 0, "op_impact generated");
  for (const item of opImpacts) {
    assert.ok(item.option && item.option.length > 0);
    assert.ok(item.count <= item.of);
  }
  const siteSkews = items.filter((i) => i.kind === "site_skew");
  for (const item of siteSkews) {
    assert.ok(item.option && item.option.length > 0);
    assert.ok(item.count <= item.of);
  }
});

test("roundRefs VOD drill-down and patch-scoped insights", (t) => {
  const team = read<TeamFile>("teams/52324.json");
  const maps = read<MapsFile>("maps.json");
  if (!team || !maps) return t.skip("web/public/data not built");
  const items = generateInsights(team, maps, 8);
  const withRefs = items.filter((i) => i.roundRefs && i.roundRefs.length > 0);
  assert.ok(withRefs.length > 0, "VOD roundRefs attached to top patterns when include_round_refs is true");
  for (const item of withRefs) {
    for (const ref of item.roundRefs ?? []) {
      assert.ok(typeof ref.series_id === "string" && ref.series_id.length > 0);
      assert.ok(ref.game_number >= 1 && ref.round_number >= 1);
    }
  }
  const patches = team.coverage.patches;
  if (patches.length > 0) {
    const pItems = generateInsightsForPatch(team, maps, 8, patches[0]);
    assert.ok(pItems.length > 0, "patch-scoped insights generated");
  }
});
