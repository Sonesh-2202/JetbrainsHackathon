// Pure selectors: turn a team file into the numbers a view shows. Counts come from the export.
// Intervals are recomputed here with the same Wilson formula the pipeline uses, so the 1 Hz toggle
// can change n and the interval together.
import { countCells, type CellCounts } from "./casts.ts";
import type { CellEntry, MapBody, MapGeo, RateCounts, Side, Site, TeamFile, UtilityClassRow, UtilityRow } from "./data.ts";
import { isLowSample, share, wilsonInterval } from "./stats.ts";

export const WINDOWS = ["pre-round", "0-20s", "20-40s", "40s+"] as const;
export type WindowKey = (typeof WINDOWS)[number];
export type WindowFilter = "all" | WindowKey;
export type RateMode = "all" | "excl1hz";
export const SIDES: Side[] = ["attacker", "defender"];
export const SIDE_LABEL: Record<Side, string> = { attacker: "ATTACK", defender: "DEFENSE" };
export const WINDOW_LABEL: Record<WindowKey, string> = {
  "pre-round": "Buy phase",
  "0-20s": "0 to 20 s",
  "20-40s": "20 to 40 s",
  "40s+": "40 s and later",
};

export function zeroRates(): RateCounts {
  return { "1hz": 0, "5hz": 0, unknown: 0 };
}

export function emptyBody(): MapBody {
  return {
    rounds: { attacker: 0, defender: 0 },
    utility: [],
    utility_by_class: [],
    grids: {},
    landing_estimate: {},
    operator: {},
    hold_grids: {},
    hold_mode: {},
    casts: 0,
    rate_counts: {
      casts: zeroRates(),
      casts_by_side: { attacker: zeroRates(), defender: zeroRates() },
      rounds: { attacker: zeroRates(), defender: zeroRates() },
    },
  };
}

/** The map body for the chosen rate mode. "excl1hz" reads the exported excl_1hz subset. */
export function bodyFor(team: TeamFile, map: string, mode: RateMode): MapBody | null {
  if (mode === "all") {
    return team.maps[map] ?? null;
  }
  return team.by_rate.excl_1hz.maps[map] ?? null;
}

export function oneHzBody(team: TeamFile, map: string): MapBody | null {
  return team.by_rate["1hz"].maps[map] ?? null;
}

/** Map names with the most complete rounds first. */
export function mapsByRounds(team: TeamFile): string[] {
  return Object.keys(team.maps).sort((a, b) => totalRounds(team.maps[b]) - totalRounds(team.maps[a]));
}

export function totalRounds(body: MapBody): number {
  return body.rounds.attacker + body.rounds.defender;
}

export function agentsFor(body: MapBody, side: Side): string[] {
  const agents = new Set<string>();
  for (const row of body.utility) {
    if (row.side === side) {
      agents.add(row.agent);
    }
  }
  return [...agents].sort();
}

export function classesFor(body: MapBody, side: Side): string[] {
  const classes = new Set<string>();
  for (const row of body.utility_by_class) {
    if (row.side === side) {
      classes.add(row.class);
    }
  }
  return [...classes].sort();
}

/** Evidence for one row (one agent and class, or a whole class when agent is null). */
export interface RowView {
  /** Rounds with at least one such cast, in the chosen rate mode. */
  count: number;
  /** Complete rounds on this side and map, in the chosen rate mode. */
  of: number;
  /** Casts in the chosen rate mode. */
  casts: number;
  /** Of `count`, the rounds whose series is 1 Hz. Zero in excl1hz mode. */
  oneHz: number;
  /** Of `of`, the complete rounds whose series is 1 Hz. Zero in excl1hz mode. */
  oneHzOf: number;
  share: number | null;
  wilson: readonly [number, number];
  lowSample: boolean;
}

export function rowView(
  team: TeamFile,
  map: string,
  mode: RateMode,
  side: Side,
  agent: string | null,
  cls: string,
  lowSampleBelow: number,
): RowView {
  const body = bodyFor(team, map, mode);
  const one = mode === "all" ? oneHzBody(team, map) : null;
  let count = 0;
  let casts = 0;
  let of = body?.rounds[side] ?? 0;
  let oneHz = 0;
  let oneHzOf = 0;
  if (body) {
    if (agent === null) {
      const row = body.utility_by_class.find((r) => r.side === side && r.class === cls);
      count = row?.rounds_with ?? 0;
      casts = body.utility.filter((r) => r.side === side && r.class === cls).reduce((s, r) => s + r.casts, 0);
      oneHz = one?.utility_by_class.find((r) => r.side === side && r.class === cls)?.rounds_with ?? 0;
    } else {
      const row: UtilityRow | undefined = body.utility.find(
        (r) => r.side === side && r.agent === agent && r.class === cls,
      );
      count = row?.rounds_with ?? 0;
      casts = row?.casts ?? 0;
      oneHz = one?.utility.find((r) => r.side === side && r.agent === agent && r.class === cls)?.rounds_with ?? 0;
    }
  }
  if (one) {
    oneHzOf = one.rounds[side] ?? 0;
  }
  if (of < count) {
    throw new RangeError(`pattern rounds ${count} exceed denominator ${of}`);
  }
  const [lo, hi] = wilsonInterval(count, of);
  return {
    count,
    of,
    casts,
    oneHz,
    oneHzOf,
    share: share(count, of),
    wilson: [lo, hi],
    lowSample: isLowSample(of, lowSampleBelow),
  };
}

/** Cell counts for one selection. Keys are "side|agent|class|window". */
export function cellCounts(
  body: MapBody,
  kind: "cast" | "landing",
  side: Side,
  agent: string | null,
  cls: string | null,
  window: WindowFilter,
): CellCounts {
  const grids: Record<string, readonly CellEntry[]> = kind === "cast" ? body.grids : body.landing_estimate;
  return countCells(grids, (key) => {
    const [s, a, c, w] = key.split("|");
    return s === side && (agent === null || a === agent) && (cls === null || c === cls) && (window === "all" || w === window);
  });
}

/** Casts per time window for the scrubber. */
export function windowTotals(
  body: MapBody,
  side: Side,
  agent: string | null,
  cls: string | null,
): Record<WindowKey, number> {
  const out = Object.fromEntries(WINDOWS.map((w) => [w, 0])) as Record<WindowKey, number>;
  for (const w of WINDOWS) {
    out[w] = cellCounts(body, "cast", side, agent, cls, w).total;
  }
  return out;
}

/** Share of the casts in one selection that come from 1 Hz series, from the 1 Hz subset grids. */
export function oneHzCellShare(
  team: TeamFile,
  map: string,
  side: Side,
  agent: string | null,
  cls: string | null,
  window: WindowFilter,
): Map<number, number> {
  const full = bodyFor(team, map, "all");
  const one = oneHzBody(team, map);
  const out = new Map<number, number>();
  if (!full || !one) {
    return out;
  }
  const total = cellCounts(full, "cast", side, agent, cls, window).cells;
  const hz1 = cellCounts(one, "cast", side, agent, cls, window).cells;
  for (const [cell, n] of total) {
    const k = hz1.get(cell) ?? 0;
    if (n > 0 && k > 0) {
      out.set(cell, k / n);
    }
  }
  return out;
}

/** Bin size in metres (1 unit = 1 cm) for the 24 x 24 grid of one map. */
export function binSizeMetres(geo: MapGeo, gridBins: number): { width: number; height: number } {
  const [minX, minY, maxX, maxY] = geo.bounds;
  return { width: (maxX - minX) / gridBins / 100, height: (maxY - minY) / gridBins / 100 };
}

/** The rate composition of a team's coverage, as shares of the team's series, rounds or casts. */
export function rateShare(counts: RateCounts): number {
  const total = counts["1hz"] + counts["5hz"] + counts.unknown;
  return total > 0 ? counts["1hz"] / total : 0;
}

/** Resolve a player ID to their display handle (`meta/players.csv` + feed fallback). */
export function playerLabel(team: TeamFile | null | undefined, playerId: string): string {
  return team?.players?.[playerId] ?? playerId;
}

/** Format a site ID (`site-1`) or `Site` object with optional human-verified callout (`A SITE`). */
export function siteLabel(site: Pick<Site, "number" | "callout">): string {
  return site.callout ? `${site.callout} SITE` : `SITE ${site.number}`;
}

/** Format a site key like `"site-1"` against map metadata. */
export function siteNameForKey(geo: MapGeo | null | undefined, siteKey: string): string {
  const num = Number(siteKey.replace(/^site-/, ""));
  const found = geo?.sites.find((s) => s.number === num);
  return found ? siteLabel(found) : siteKey.toUpperCase().replace("-", " ");
}

/** Format a 24 x 24 zone label (`"site-2 near"`) with verified A/B/C callout when available. */
export function zoneLabelText(geo: MapGeo | null | undefined, label: string): string {
  if (!label) return "";
  const [sitePart, band] = label.split(" ");
  if (!sitePart.startsWith("site-")) return label.toUpperCase();
  const siteText = siteNameForKey(geo, sitePart);
  return band ? `${siteText} ${band.toUpperCase()}` : siteText;
}

/** Format seconds in round (including negative buy-phase offsets like `-6` -> `-0:06`). */
export function formatSeconds(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return "n/a";
  const sign = sec < 0 ? "-" : "";
  const abs = Math.abs(Math.round(sec));
  const m = Math.floor(abs / 60);
  const s = abs % 60;
  return `${sign}${m}:${String(s).padStart(2, "0")}`;
}

export function slugsFor(
  body: MapBody,
  side: Side,
  agent: string | null,
  cls: string | null,
  semiSlugs: readonly string[] = [],
): string[] {
  const slugs = new Set<string>();
  for (const row of body.utility_by_slug ?? []) {
    if (row.side !== side) continue;
    if (agent !== null && row.agent !== agent) continue;
    if (cls === "semi-placeable") {
      if (!semiSlugs.includes(row.slug)) continue;
    } else if (cls !== null && row.class !== cls) {
      continue;
    }
    slugs.add(row.slug);
  }
  return [...slugs].sort();
}

export function playersFor(
  body: MapBody,
  side: Side,
  agent: string | null,
  cls: string | null,
): string[] {
  const players = new Set<string>();
  for (const row of body.utility_by_player ?? []) {
    if (row.side !== side) continue;
    if (agent !== null && row.agent !== agent) continue;
    if (cls !== null && cls !== "semi-placeable" && row.class !== cls) continue;
    players.add(row.player);
  }
  return [...players].sort();
}

export interface GridFilterOptions {
  agent: string | null;
  cls: string | null;
  slug: string | null;
  player: string | null;
  window: WindowFilter;
  semiSlugs?: readonly string[];
}

/** Filtered cell counts supporting class, semi-placeable, specific ability slug, and player filters. */
export function filteredCellCounts(
  body: MapBody,
  kind: "cast" | "landing",
  side: Side,
  opts: GridFilterOptions,
): CellCounts {
  const { agent, cls, slug, player, window, semiSlugs = [] } = opts;
  if (kind === "landing") {
    return cellCounts(body, "landing", side, agent, cls === "semi-placeable" ? null : cls, window);
  }
  if (cls === "semi-placeable" && body.slug_grids) {
    return countCells(body.slug_grids, (key) => {
      const [s, a, sl, w] = key.split("|");
      return (
        s === side &&
        (agent === null || a === agent) &&
        (slug !== null ? sl === slug : semiSlugs.includes(sl)) &&
        (window === "all" || w === window)
      );
    });
  }
  if (slug !== null && body.slug_grids) {
    return countCells(body.slug_grids, (key) => {
      const [s, a, sl, w] = key.split("|");
      return s === side && (agent === null || a === agent) && sl === slug && (window === "all" || w === window);
    });
  }
  if (player !== null && body.player_grids) {
    return countCells(body.player_grids, (key) => {
      const [s, p, a, c, w] = key.split("|");
      return (
        s === side &&
        p === player &&
        (agent === null || a === agent) &&
        (cls === null || c === cls) &&
        (window === "all" || w === window)
      );
    });
  }
  return cellCounts(body, "cast", side, agent, cls === "semi-placeable" ? null : cls, window);
}

export function filteredOneHzCellShare(
  team: TeamFile,
  map: string,
  side: Side,
  opts: GridFilterOptions,
): Map<number, number> {
  const full = bodyFor(team, map, "all");
  const one = oneHzBody(team, map);
  const out = new Map<number, number>();
  if (!full || !one) return out;
  const total = filteredCellCounts(full, "cast", side, opts).cells;
  const hz1 = filteredCellCounts(one, "cast", side, opts).cells;
  for (const [cell, n] of total) {
    const k = hz1.get(cell) ?? 0;
    if (n > 0 && k > 0) out.set(cell, k / n);
  }
  return out;
}

/** Evidence row supporting class, semi-placeable, specific ability slug, and player filters. */
export function filteredRowView(
  team: TeamFile,
  map: string,
  mode: RateMode,
  side: Side,
  agent: string | null,
  cls: string,
  slug: string | null,
  player: string | null,
  lowSampleBelow: number,
  semiSlugs: readonly string[] = [],
): RowView {
  if (slug === null && player === null && cls !== "semi-placeable") {
    return rowView(team, map, mode, side, agent, cls, lowSampleBelow);
  }
  const body = bodyFor(team, map, mode);
  const one = mode === "all" ? oneHzBody(team, map) : null;
  const of = body?.rounds[side] ?? 0;
  const oneHzOf = one?.rounds[side] ?? 0;

  const pickMetrics = (src: MapBody | null): { count: number; casts: number } => {
    if (!src) return { count: 0, casts: 0 };
    if (slug !== null && src.utility_by_slug) {
      const matching = src.utility_by_slug.filter(
        (r) => r.side === side && r.slug === slug && (agent === null || r.agent === agent),
      );
      if (matching.length === 1) return { count: matching[0].rounds_with, casts: matching[0].casts };
      return {
        count: Math.min(src.rounds[side] ?? 0, matching.reduce((s, r) => s + r.rounds_with, 0)),
        casts: matching.reduce((s, r) => s + r.casts, 0),
      };
    }
    if (cls === "semi-placeable" && src.utility_by_slug) {
      const matching = src.utility_by_slug.filter(
        (r) => r.side === side && semiSlugs.includes(r.slug) && (agent === null || r.agent === agent),
      );
      // Distinct rounds across two slugs is bounded by [max, sum]; show max single-slug rounds when pooled across agents.
      return {
        count: matching.reduce((m, r) => Math.max(m, r.rounds_with), 0),
        casts: matching.reduce((s, r) => s + r.casts, 0),
      };
    }
    if (player !== null && src.utility_by_player) {
      const matching = src.utility_by_player.filter(
        (r) => r.side === side && r.player === player && r.class === cls && (agent === null || r.agent === agent),
      );
      if (matching.length === 1) return { count: matching[0].rounds_with, casts: matching[0].casts };
      return {
        count: matching.reduce((m, r) => Math.max(m, r.rounds_with), 0),
        casts: matching.reduce((s, r) => s + r.casts, 0),
      };
    }
    return { count: 0, casts: 0 };
  };

  const main = pickMetrics(body);
  const hz1 = pickMetrics(one);
  const [lo, hi] = wilsonInterval(main.count, of);
  return {
    count: main.count,
    of,
    casts: main.casts,
    oneHz: hz1.count,
    oneHzOf,
    share: share(main.count, of),
    wilson: [lo, hi],
    lowSample: isLowSample(of, lowSampleBelow),
  };
}

/** Sort VALORANT patch strings (`"10.07"`, `"11.00"`, `"12.11"`) ascending numerically. */
export function sortPatches(patches: Iterable<string>): string[] {
  const key = (p: string): [number, number] => {
    const [maj, min] = p.split(".").map((n) => Number.parseInt(n, 10));
    return [Number.isFinite(maj) ? maj : 0, Number.isFinite(min) ? min : 0];
  };
  return [...new Set(patches)].sort((a, b) => {
    const [am, an] = key(a);
    const [bm, bn] = key(b);
    return am !== bm ? am - bm : an - bn;
  });
}

export function patchesForMap(body: MapBody | null): string[] {
  return sortPatches(Object.keys(body?.patches ?? {}));
}

/** Construct a MapBody scoped to a single patch (for patch-filtered heatmaps and insights). */
export function bodyForPatch(
  team: TeamFile,
  map: string,
  mode: RateMode,
  patch: string | "all",
  lowSampleBelow = 8,
): MapBody | null {
  const base = bodyFor(team, map, mode);
  if (!base || patch === "all") return base;
  const p = base.patches?.[patch];
  if (!p) return null;
  const roundsAtt = p.rounds.attacker ?? 0;
  const roundsDef = p.rounds.defender ?? 0;
  const rounds = { attacker: roundsAtt, defender: roundsDef };
  const utilityByClass: UtilityClassRow[] = Object.entries(p.class_rounds).map(([k, roundsWith]) => {
    const [s, cls] = k.split("|");
    const side = (s === "attacker" ? "attacker" : "defender") as Side;
    const avail = rounds[side];
    return {
      side,
      class: cls,
      rounds_with: roundsWith,
      rounds_available: avail,
      share: share(roundsWith, avail) ?? 0,
      wilson: wilsonInterval(roundsWith, avail),
      low_sample: isLowSample(avail, lowSampleBelow),
    };
  });
  const operator: MapBody["operator"] = {};
  for (const side of SIDES) {
    const avail = rounds[side];
    const bought = p.op_bought[side] ?? 0;
    if (avail > 0) {
      operator[side] = {
        rounds: avail,
        bought,
        buy_rate: share(bought, avail) ?? 0,
        wilson: wilsonInterval(bought, avail),
        low_sample: isLowSample(avail, lowSampleBelow),
        handoffs_in_round: 0,
        handoffs_between_rounds: 0,
        holders: [],
      };
    }
  }
  const grids = p.grids ?? {};
  const casts = Object.values(grids).reduce(
    (sum, entries) => sum + entries.reduce((s, [, n]) => s + n, 0),
    0,
  );
  return {
    rounds,
    utility: p.utility ?? [],
    utility_by_class: utilityByClass,
    grids,
    landing_estimate: {},
    operator,
    hold_grids: {},
    hold_mode: {},
    casts,
    rate_counts: {
      casts: zeroRates(),
      casts_by_side: { attacker: zeroRates(), defender: zeroRates() },
      rounds: { attacker: zeroRates(), defender: zeroRates() },
    },
  };
}

/** Evidence row supporting optional patch filtering alongside agent/class/slug/player filters. */
export function patchRowView(
  team: TeamFile,
  map: string,
  mode: RateMode,
  patch: string | "all",
  side: Side,
  agent: string | null,
  cls: string,
  slug: string | null,
  player: string | null,
  lowSampleBelow: number,
  semiSlugs: readonly string[] = [],
): RowView {
  if (patch === "all") {
    return filteredRowView(team, map, mode, side, agent, cls, slug, player, lowSampleBelow, semiSlugs);
  }
  const pBody = bodyForPatch(team, map, mode, patch, lowSampleBelow);
  const onePatch = mode === "all" ? bodyForPatch(team, map, "all", patch, lowSampleBelow) : null;
  const oneRaw = mode === "all" ? team.by_rate["1hz"].maps[map]?.patches?.[patch] : undefined;
  const of = pBody?.rounds[side] ?? 0;
  const oneHzOf = oneRaw?.rounds[side] ?? 0;
  let count = 0;
  let casts = 0;
  let oneHz = 0;
  if (pBody) {
    if (agent === null) {
      const cRow = pBody.utility_by_class.find((r) => r.side === side && r.class === cls);
      count = cRow?.rounds_with ?? 0;
      casts = pBody.utility.filter((r) => r.side === side && r.class === cls).reduce((s, r) => s + r.casts, 0);
      oneHz = oneRaw?.class_rounds[`${side}|${cls}`] ?? 0;
    } else {
      const aRow = pBody.utility.find((r) => r.side === side && r.agent === agent && r.class === cls);
      count = aRow?.rounds_with ?? 0;
      casts = aRow?.casts ?? 0;
      const oneRow = oneRaw?.utility?.find((r) => r.side === side && r.agent === agent && r.class === cls);
      oneHz = oneRow?.rounds_with ?? 0;
    }
  }
  if (!onePatch && mode === "all") {
    oneHz = 0;
  }
  return {
    count,
    of,
    casts,
    oneHz,
    oneHzOf,
    share: share(count, of),
    wilson: wilsonInterval(count, of),
    lowSample: isLowSample(of, lowSampleBelow),
  };
}

export interface MetaShiftRow {
  side: Side;
  label: string;
  agent: string | null;
  cls: string;
  baseCount: number;
  baseOf: number;
  baseShare: number;
  baseWilson: readonly [number, number];
  targetCount: number;
  targetOf: number;
  targetShare: number;
  targetWilson: readonly [number, number];
  deltaPp: number;
  lowSample: boolean;
}

/** Compare two patches (e.g. earliest vs latest) across utility setups and Operator buy rates. */
export function metaShiftDeltas(
  body: MapBody,
  basePatch: string,
  targetPatch: string,
  lowSampleBelow: number,
): MetaShiftRow[] {
  const base = body.patches?.[basePatch];
  const target = body.patches?.[targetPatch];
  if (!base || !target || basePatch === targetPatch) return [];

  const rows: MetaShiftRow[] = [];
  const keys = new Set<string>();
  const baseMap = new Map<string, UtilityRow>();
  const targetMap = new Map<string, UtilityRow>();
  for (const r of base.utility ?? []) {
    const k = `${r.side}|${r.agent}|${r.class}`;
    keys.add(k);
    baseMap.set(k, r);
  }
  for (const r of target.utility ?? []) {
    const k = `${r.side}|${r.agent}|${r.class}`;
    keys.add(k);
    targetMap.set(k, r);
  }
  for (const k of keys) {
    const [s, agent, cls] = k.split("|");
    if (cls === "other" || cls === "ultimate") continue;
    const side = (s === "attacker" ? "attacker" : "defender") as Side;
    const baseOf = base.rounds[side] ?? 0;
    const targetOf = target.rounds[side] ?? 0;
    if (baseOf <= 0 || targetOf <= 0) continue;
    const bCount = baseMap.get(k)?.rounds_with ?? 0;
    const tCount = targetMap.get(k)?.rounds_with ?? 0;
    const bShare = bCount / baseOf;
    const tShare = tCount / targetOf;
    rows.push({
      side,
      label: `${agent.toUpperCase()} ${cls}`,
      agent,
      cls,
      baseCount: bCount,
      baseOf,
      baseShare: bShare,
      baseWilson: wilsonInterval(bCount, baseOf),
      targetCount: tCount,
      targetOf,
      targetShare: tShare,
      targetWilson: wilsonInterval(tCount, targetOf),
      deltaPp: tShare - bShare,
      lowSample: baseOf < lowSampleBelow || targetOf < lowSampleBelow,
    });
  }
  for (const side of SIDES) {
    const baseOf = base.rounds[side] ?? 0;
    const targetOf = target.rounds[side] ?? 0;
    if (baseOf <= 0 || targetOf <= 0) continue;
    const bCount = base.op_bought[side] ?? 0;
    const tCount = target.op_bought[side] ?? 0;
    if (bCount === 0 && tCount === 0) continue;
    const bShare = bCount / baseOf;
    const tShare = tCount / targetOf;
    rows.push({
      side,
      label: "Operator buy rate",
      agent: null,
      cls: "operator",
      baseCount: bCount,
      baseOf,
      baseShare: bShare,
      baseWilson: wilsonInterval(bCount, baseOf),
      targetCount: tCount,
      targetOf,
      targetShare: tShare,
      targetWilson: wilsonInterval(tCount, targetOf),
      deltaPp: tShare - bShare,
      lowSample: baseOf < lowSampleBelow || targetOf < lowSampleBelow,
    });
  }
  return rows.sort((a, b) => {
    if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
    return Math.abs(b.deltaPp) - Math.abs(a.deltaPp);
  });
}

export interface PlayerHabit {
  player: string;
  handle: string;
  map: string;
  side: Side;
  agent: string;
  cls: string;
  roundsWith: number;
  roundsAvailable: number;
  casts: number;
  share: number;
  wilson: readonly [number, number];
  score: number;
  lowSample: boolean;
}

/** Rank top per-player signature utility habits (excluding generic other/ultimate noise). */
export function playerSignatureHabits(team: TeamFile, mapFilter: string | "all", minN: number): PlayerHabit[] {
  const habits: PlayerHabit[] = [];
  const coreClasses = new Set(["placeable", "recon", "smoke", "flash"]);
  for (const [map, body] of Object.entries(team.maps)) {
    if (mapFilter !== "all" && map !== mapFilter) continue;
    for (const row of body.utility_by_player ?? []) {
      if (!coreClasses.has(row.class) || row.rounds_with <= 0 || row.rounds_available <= 0) continue;
      const w = wilsonInterval(row.rounds_with, row.rounds_available);
      habits.push({
        player: row.player,
        handle: playerLabel(team, row.player),
        map,
        side: row.side,
        agent: row.agent,
        cls: row.class,
        roundsWith: row.rounds_with,
        roundsAvailable: row.rounds_available,
        casts: row.casts,
        share: row.rounds_with / row.rounds_available,
        wilson: w,
        score: w[0],
        lowSample: row.rounds_available < minN,
      });
    }
  }
  return habits.sort((a, b) => {
    if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
    if (b.score !== a.score) return b.score - a.score;
    return b.casts - a.casts;
  });
}

