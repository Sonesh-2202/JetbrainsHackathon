// Types for the aggregate JSON written by `python -m pipeline.cli build` (docs/aggregate-format.md).
// Only the fields the style tile reads are typed here. The data layer in step 3 types the rest.

export type Side = "attacker" | "defender";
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

export interface TeamMapEntry {
  rounds: Record<Side, number>;
  utility: UtilityRow[];
  /** Keys: "side|agent|class|window". Values: [cell, count] pairs on the 24 x 24 grid. */
  grids: Record<string, CellEntry[]>;
}

export interface TeamFile {
  team_id: string;
  name: string;
  mode: string;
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
  };
  maps: Record<string, TeamMapEntry>;
}

export interface Site {
  number: number;
  /** Normalized map position, 0..1. v counts from the bottom of the map. */
  u: number;
  v: number;
  plants: number;
}

export interface MapGeo {
  /** [min_x, min_y, max_x, max_y] in game units. */
  bounds: [number, number, number, number];
  /** Silhouette grid size (128). Walkable cells are row * bins + col, row 0 at the bottom. */
  bins: number;
  walkable: number[];
  walkable_share: number;
  sites: Site[];
  snapshots: number;
  plants: number;
}

export type MapsFile = Record<string, MapGeo>;

export interface IndexFile {
  code_version: string;
  cache_key: string;
  thresholds: { low_sample_rounds: number; wilson_z: number; grid_bins: number };
  teams: { team_id: string; name: string; mode: string; file: string; rounds: number; series: number }[];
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
