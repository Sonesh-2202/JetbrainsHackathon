// Pure selectors: turn a team file into the numbers a view shows. Counts come from the export.
// Intervals are recomputed here with the same Wilson formula the pipeline uses, so the 1 Hz toggle
// can change n and the interval together.
import { countCells, type CellCounts } from "./casts.ts";
import type { CellEntry, MapBody, MapGeo, RateCounts, Side, TeamFile, UtilityRow } from "./data.ts";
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

