// Types for the aggregate JSON written by `python -m pipeline.cli build` (docs/aggregate-format.md).
// Every count here comes from the export. Nothing is computed in this file except by the caller.

export type Side = "attacker" | "defender";
export type Rate = "1hz" | "5hz" | "unknown";
export type RateCounts = Record<Rate, number>;
export type SubsetKey = "1hz" | "5hz" | "excl_1hz";
export type Wilson = readonly [number, number];
export type CellEntry = readonly [cell: number, count: number];

export interface UtilityRow {
  side: Side;
  agent: string;
  class: string;
  rounds_with: number;
  rounds_available: number;
  share: number;
  wilson: Wilson;
  low_sample: boolean;
  casts: number;
  landing_estimates: number;
  landing_clipped: number;
}

export interface UtilityClassRow {
  side: Side;
  class: string;
  rounds_with: number;
  rounds_available: number;
  share: number;
  wilson: Wilson;
  low_sample: boolean;
}

export interface UtilitySlugRow {
  side: Side;
  agent: string;
  class: string;
  slug: string;
  semi_placeable: boolean;
  rounds_with: number;
  rounds_available: number;
  share: number;
  wilson: Wilson;
  low_sample: boolean;
  casts: number;
}

export interface UtilityPlayerRow {
  side: Side;
  player: string;
  agent: string;
  class: string;
  rounds_with: number;
  rounds_available: number;
  share: number;
  wilson: Wilson;
  low_sample: boolean;
  casts: number;
}

export interface TimingStats {
  casts: number;
  p25: number | null;
  median: number | null;
  p75: number | null;
  pre_round: number;
  pre_round_share: number | null;
}

export interface EconomyTierStats {
  rounds: number;
  wins: number;
  win_rate: number | null;
  op_bought: number;
  op_rate: number | null;
}

export interface PlantSiteRow {
  site: string;
  plants: number;
  share: number | null;
  wins: number;
  win_rate: number | null;
}

export interface PatchSummary {
  rounds: Partial<Record<Side, number>>;
  op_bought: Partial<Record<Side, number>>;
  class_rounds: Record<string, number>;
  utility?: UtilityRow[];
  grids?: Record<string, CellEntry[]>;
}

export interface RoundRef {
  series_id: string;
  game_number: number;
  round_number: number;
}

export interface OperatorImpact {
  with_op_rounds: number;
  with_op_wins: number;
  with_op_win_rate: number | null;
  with_op_wilson: Wilson;
  without_op_rounds: number;
  without_op_wins: number;
  without_op_win_rate: number | null;
  without_op_wilson: Wilson;
}

export interface HoldSiteMode {
  forward: number;
  passive: number;
  samples: number;
  share_forward: number | null;
}

export interface OperatorHolder {
  player: string;
  agent: string;
  rounds: number;
}

export interface OperatorHandoffTarget {
  player: string;
  agent: string;
  count: number;
}

export interface OperatorSide {
  rounds: number;
  bought: number;
  buy_rate: number;
  wilson: Wilson;
  low_sample: boolean;
  handoffs_in_round: number;
  handoffs_between_rounds: number;
  holders: OperatorHolder[];
  handoff_targets?: OperatorHandoffTarget[];
}

export interface HoldMode {
  forward: number;
  passive: number;
  samples: number;
  share_forward: number | null;
  wilson_forward: Wilson | null;
  low_sample: boolean;
}

/** One map of one team, for one sampling subset. Same shape in `maps` and in `by_rate`. */
export interface MapBody {
  rounds: Record<Side, number>;
  utility: UtilityRow[];
  utility_by_class: UtilityClassRow[];
  utility_by_slug?: UtilitySlugRow[];
  utility_by_player?: UtilityPlayerRow[];
  grids: Record<string, CellEntry[]>;
  slug_grids?: Record<string, CellEntry[]>;
  player_grids?: Record<string, CellEntry[]>;
  landing_estimate: Record<string, CellEntry[]>;
  timing_stats?: Record<string, TimingStats>;
  economy?: Partial<Record<Side, Record<string, EconomyTierStats>>>;
  plant_sites?: PlantSiteRow[];
  patches?: Record<string, PatchSummary>;
  operator: Partial<Record<Side, OperatorSide>>;
  operator_impact?: Partial<Record<Side, OperatorImpact>>;
  hold_grids: Record<string, CellEntry[]>;
  hold_mode: Record<string, HoldMode>;
  hold_by_site?: Record<string, HoldSiteMode>;
  round_refs?: Record<string, RoundRef[]>;
  casts: number;
  rate_counts: {
    casts: RateCounts;
    casts_by_side: Record<Side, RateCounts>;
    rounds: Record<Side, RateCounts>;
  };
}

export interface TeamFile {
  team_id: string;
  name: string;
  mode: "self" | "opponent";
  players?: Record<string, string>;
  coverage: {
    series: number;
    games: number;
    rounds: number;
    casts: number;
    low_rate_casts: number;
    low_rate_share: number;
    low_rate_wilson: Wilson;
    patches: string[];
    started_min: string;
    started_max: string;
    note: string;
    series_by_rate: RateCounts;
    rounds_by_rate: RateCounts;
    casts_by_rate: RateCounts;
  };
  maps: Record<string, MapBody>;
  by_rate: Record<SubsetKey, { maps: Record<string, MapBody> }>;
}

export interface Site {
  number: number;
  /** Normalized map position, 0..1. v counts from the bottom of the map. */
  u: number;
  v: number;
  plants: number;
  callout?: string;
}

export interface MapGeo {
  /** [min_x, min_y, max_x, max_y] in game units (1 unit = 1 cm). */
  bounds: [number, number, number, number];
  /** Silhouette grid size (128). Walkable cells are row * bins + col, row 0 at the bottom. */
  bins: number;
  walkable: number[];
  walkable_share: number;
  sites: Site[];
  snapshots: number;
  plants: number;
  /** Site-relative zone labels on the 24 x 24 grid ("site-2 near", "site-2 mid", or empty). */
  zones?: { grid_bins: number; labels: string[] };
}

export type MapsFile = Record<string, MapGeo>;

export interface LandingFile {
  thresholds: IndexFile["thresholds"];
  hero: {
    team_id: string;
    name: string;
    map: string;
    geo: MapGeo;
    body: MapBody;
    one_hz_body: MapBody | null;
  } | null;
  mirror: {
    team_id: string;
    name: string;
    map: string;
    top: UtilityRow | null;
  } | null;
}

export interface IndexFile {
  code_version: string;
  cache_key: string;
  semi_placeable?: string[];
  thresholds: {
    low_sample_rounds: number;
    wilson_z: number;
    grid_bins: number;
    window_edges: number[];
    forward_max_distance: number;
    rate_threshold_ms: number;
    validation_min_casts: number;
    landing_reach_units: Record<string, number>;
    include_round_refs?: boolean;
    max_round_refs?: number;
  };
  teams: {
    team_id: string;
    name: string;
    mode: string;
    file: string;
    rounds: number;
    series: number;
    games: number;
    casts: number;
    casts_1hz: number;
    low_rate_share: number;
    /** Map names, most complete rounds first. */
    maps: string[];
    started_min: string;
    started_max: string;
  }[];
}

export interface ValidationRow {
  team_id: string;
  team_name: string;
  map: string;
  side: Side;
  status: "ok" | "low_n" | "no_variance";
  n_1hz: number;
  n_5hz: number;
  pearson_r: number | null;
  tvd: number | null;
  baseline_tvd_mean: number | null;
  baseline_tvd_p95: number | null;
  ratio: number | null;
  top10_overlap: number | null;
  hottest_cell_agrees: boolean | null;
}

export interface ValidationFile {
  min_casts: number;
  rows: ValidationRow[];
  summary: {
    pairs_tested: number;
    pairs_ok: number;
    median_r: number | null;
    median_tvd: number | null;
    median_ratio: number | null;
    median_top10_overlap: number | null;
  };
}

/** Fetches one file from web/public/data (produced by `npm run data:sync`). */
export async function fetchJson<T>(path: string): Promise<T> {
  const url = `${import.meta.env.BASE_URL}data/${path}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Could not load ${path} (HTTP ${res.status}). Run npm run data:sync first.`);
  }
  return (await res.json()) as T;
}
