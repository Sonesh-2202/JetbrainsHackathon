// Real-data checks for the selectors. Skipped when web/public/data is not built.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  bodyForPatch,
  cellCounts,
  filteredCellCounts,
  filteredRowView,
  formatSeconds,
  metaShiftDeltas,
  patchesForMap,
  patchRowView,
  playerLabel,
  playerSignatureHabits,
  rowView,
  siteNameForKey,
  zoneLabelText,
  type RateMode,
} from "./selectors.ts";
import type { MapsFile, TeamFile } from "./data.ts";

const here = dirname(fileURLToPath(import.meta.url));
const load = (id: string): TeamFile | null => {
  const path = join(here, "..", "..", "public", "data", "teams", `${id}.json`);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf-8")) as TeamFile) : null;
};

test("the approved tile pattern: Viper placeable, Haven, defense (FlyQuest Red)", (t) => {
  const team = load("52324");
  if (!team) return t.skip("web/public/data not built");
  const row = rowView(team, "haven", "all", "defender", "viper", "placeable", 8);
  assert.equal(row.count, 88);
  assert.equal(row.of, 141);
  assert.equal(row.casts, 109);
  const body = team.maps.haven;
  const counts = cellCounts(body, "cast", "defender", "viper", "placeable", "all");
  assert.equal(counts.total, 109, "grid total equals row casts");
  assert.equal(counts.max, 73, "hottest cell");
  assert.equal(counts.cells.size, 21, "cells with casts");
  assert.ok(Math.abs(row.wilson[0] - 0.5419) < 1e-4 && Math.abs(row.wilson[1] - 0.6998) < 1e-4);
});

test("Exclude 1 Hz: every row's rounds split exactly into the 1 Hz part and the rest", (t) => {
  const team = load("79");
  if (!team) return t.skip("web/public/data not built");
  const body = team.maps.lotus;
  let checked = 0;
  for (const row of body.utility) {
    const all = rowView(team, "lotus", "all" satisfies RateMode, row.side, row.agent, row.class, 8);
    const excl = rowView(team, "lotus", "excl1hz", row.side, row.agent, row.class, 8);
    assert.equal(all.count, excl.count + all.oneHz, `${row.side} ${row.agent} ${row.class}: rounds`);
    assert.equal(all.of, excl.of + all.oneHzOf, `${row.side}: denominator`);
    checked += 1;
  }
  assert.ok(checked > 10, `only ${checked} rows checked`);
});

test("class-level rows also split exactly (distinct rounds per class)", (t) => {
  const team = load("79");
  if (!team) return t.skip("web/public/data not built");
  for (const row of team.maps.lotus.utility_by_class) {
    const all = rowView(team, "lotus", "all", row.side, null, row.class, 8);
    const excl = rowView(team, "lotus", "excl1hz", row.side, null, row.class, 8);
    assert.equal(all.count, excl.count + all.oneHz, `${row.side} ${row.class}`);
  }
});

test("the 1 Hz share on Cloud9 is series-based (75.8 percent of casts)", (t) => {
  const team = load("79");
  if (!team) return t.skip("web/public/data not built");
  const share = team.coverage.casts_by_rate["1hz"] / team.coverage.casts;
  assert.ok(Math.abs(share - 0.758) < 0.001, `share ${share}`);
  assert.equal(team.coverage.low_rate_casts, team.coverage.casts_by_rate["1hz"]);
});

test("Phase A selectors resolve handles, slugs, and formatting", (t) => {
  const team = load("79");
  if (!team) return t.skip("web/public/data not built");
  assert.ok(team.players && Object.keys(team.players).length > 0);
  const [pid, handle] = Object.entries(team.players)[0];
  assert.equal(playerLabel(team, pid), handle);
  assert.equal(formatSeconds(-6), "-0:06");
  assert.equal(formatSeconds(24), "0:24");

  const body = team.maps.lotus;
  const slugRow = body.utility_by_slug?.[0];
  if (slugRow) {
    const counts = filteredCellCounts(body, "cast", slugRow.side, {
      agent: slugRow.agent,
      cls: slugRow.class,
      slug: slugRow.slug,
      player: null,
      window: "all",
    });
    assert.equal(counts.total, slugRow.casts);
    const rv = filteredRowView(team, "lotus", "all", slugRow.side, slugRow.agent, slugRow.class, slugRow.slug, null, 8);
    assert.equal(rv.count, slugRow.rounds_with);
  }
});

test("patch filter, meta-shift deltas, player signature habits, and A/B/C callouts", (t) => {
  const team = load("96");
  const mapsPath = join(here, "..", "..", "public", "data", "maps.json");
  const maps = existsSync(mapsPath) ? (JSON.parse(readFileSync(mapsPath, "utf-8")) as MapsFile) : null;
  if (!team || !maps) return t.skip("web/public/data not built");

  const havenGeo = maps.haven;
  assert.equal(siteNameForKey(havenGeo, "site-1"), "C SITE");
  assert.equal(siteNameForKey(havenGeo, "site-2"), "A SITE");
  assert.equal(siteNameForKey(havenGeo, "site-3"), "B SITE");
  assert.equal(zoneLabelText(havenGeo, "site-1 near"), "C SITE NEAR");

  const lotusBody = team.maps.lotus;
  const patches = patchesForMap(lotusBody);
  assert.ok(patches.length >= 2, "G2 Lotus has multiple patches");
  const p0 = patches[0];
  const pLast = patches[patches.length - 1];
  const pBody = bodyForPatch(team, "lotus", "all", p0);
  assert.ok(pBody && pBody.rounds.defender > 0);
  const rvPatch = patchRowView(team, "lotus", "all", p0, "defender", null, "placeable", null, null, 8);
  assert.equal(rvPatch.of, pBody.rounds.defender);

  const shifts = metaShiftDeltas(lotusBody, p0, pLast, 8);
  assert.ok(shifts.length > 0, "meta-shift deltas computed");
  const habits = playerSignatureHabits(team, "lotus", 8);
  assert.ok(habits.length > 0 && habits[0].handle !== habits[0].player, "player habits resolve handles");
});
