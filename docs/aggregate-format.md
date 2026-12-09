# Aggregate format

Written by `python -m pipeline.cli build` (or `make data`). The files hold binned counts, denominators and text only. No per-event rows and no per-player tracks.

## Files

| File | Contents |
|---|---|
| `index.json` | Build version, cache key, the thresholds used (including `rate_threshold_ms`, `validation_min_casts`, and economy thresholds), `semi_placeable` slug list, and one entry per team (name, mode, round and series counts). |
| `maps.json` | Per map: bounds, the walkable silhouette (cell list on a 128 x 128 grid), bomb sites (`site-N`, with plant counts and optional `callout` from `config/callouts.yaml`), and site-relative zone labels for a 24 x 24 grid. |
| `maps/{map}.json` | Single-map split of `maps.json` so map views lazy-load only the active map's walkable silhouette. |
| `maps_meta.json` | All maps without `walkable` cell arrays, used by the briefing view for zone/site metadata. |
| `landing.json` | Lightweight summary for the landing page (FlyQuest Red Haven hero slice, Haven geometry, Cloud9 Lotus top placeable row). |
| `teams/{team_id}.json` | Per team: coverage, then per map the utility, Operator and hold-position aggregates (all sampling rates), then `by_rate` subsets (see below). |
| `validation_sampling.json` | The 1 Hz vs 5 Hz comparison per team, map and side, with its summary. Written by `scripts/validate_sampling.py`. |

## Grids

Each grid is a sparse list of `[cell, count]` pairs. The cell index is `row * grid_bins + col`, with `grid_bins` = 24 and row 0 at the bottom (v near 0). Positions are normalized to each map's bounds.

## Keys

Keys in a team file are `|`-separated.

- `grids["side|agent|class|window"]`: cast positions.
- `slug_grids["side|agent|slug|window"]`: cast positions split by specific ability slug.
- `player_grids["side|player|agent|class|window"]`: cast positions split by player ID.
- `landing_estimate["side|agent|class|window"]`: estimated landing points. **Estimates**, not ground truth. See `landing_clipped` below.
- `hold_grids["side|window"]`: where the Operator holder stood, sampled at events during the live round.

`class` is `placeable`, `recon`, `smoke`, `flash`, `other` or `ultimate`. `window` is `pre-round`, `0-20s`, `20-40s` or `40s+`, measured from the live start of the round.

## Utility rows

`maps[map].utility` has one row per `(side, agent, class)`:

- `rounds_available`: complete rounds that the team played on that side on that map. This is the denominator. It is the same for every row of that side and map.
- `rounds_with`: distinct rounds with at least one such cast.
- `share`, `wilson`: `rounds_with / rounds_available` and its 95% Wilson interval.
- `low_sample`: true when `rounds_available` is below `sample.low_sample_rounds` in `config/thresholds.yaml`.
- `casts`: total casts in the row. `landing_estimates` and `landing_clipped` count the estimated landings and how many stopped at a wall or the map edge.

`utility_by_class` has the same fields without the agent. `utility_by_slug` splits rows further by `slug` and tags `semi_placeable` (configured in `config/abilities.yaml`). `utility_by_player` splits rows by `player` ID (resolved to handles via `teams/{team_id}.json`'s `players` lookup map, populated from `meta/players.csv` with feed fallback).

## Timing, economy, plant sites, and patches

- `maps[map].timing_stats["side|class"]`: `casts`, `p25`, `median`, `p75` (seconds from live start, clamped to `[-45, 160]`), `pre_round` count, and `pre_round_share`.
- `maps[map].economy[side][tier]`: `eco` (`<= 8000` loadoutValue), `half` (`<= 17000`), and `full` (`> 17000`) at freezetime end, with `rounds`, `wins`, `win_rate`, `op_bought`, and `op_rate`.
- `maps[map].plant_sites`: attacking round plant counts and win rates per `site-N`.
- `maps[map].patches[patch]`: per-patch `rounds`, `op_bought`, and `class_rounds`.

## Operator

`maps[map].operator[side]`:

- `rounds`, `bought`, `buy_rate`, `wilson`, `low_sample`: a round counts as bought when a team member holds an Operator at the freezetime end (live start).
- `handoffs_in_round`: pick-ups of an Operator by a player other than the last holder in the same round.
- `handoffs_between_rounds`: the holder at the start of a round differs from the holder at the end of the previous round in the same game.
- `holders`: `{player, agent, rounds}` for each player who held it. `player` is the feed's player ID (display handles live in `teams/{team_id}.json` `players`).
- `handoff_targets`: `{player, agent, count}` for each player who picked up the Operator during an in-round handoff.

`maps[map].operator_impact[side]` compares round outcomes with and without an Operator at freezetime end (`with_op_rounds`, `with_op_wins`, `with_op_win_rate`, `with_op_wilson`, and the corresponding `without_op_*` fields).

## Hold modes

`maps[map].hold_mode[window]` counts defender hold samples that have a defended site, split into `forward` and `passive`. A sample is forward when its distance to the planted site centre is below `operator.forward_max_distance`. The denominator is the number of **samples** (event snapshots), not rounds. `samples`, `share_forward` and `wilson_forward` are included. `maps[map].hold_by_site["site-N"]` breaks down those same defender hold samples by nearest planted site.

## Sampling rate

Every series has one sampling rate. It comes from the median frame gap of the series' casts:

- `1hz` when the median gap is at least `sampling.rate_threshold_ms` (1000 ms). This is the 1 Hz movement feed.
- `5hz` when the median is below the threshold (about 200 ms).
- `unknown` when no cast in the series has a gap.

Every cast takes the rate of its series. The rate is not taken from the cast's own gap. A 1 Hz series has gaps that spread around 1000 ms, so a per-cast cut mislabels casts. In the full build, 27,750 casts (25.7% of the casts in 1 Hz series) have a gap below 1000 ms and still belong to a 1 Hz series. No 5 Hz series has a cast at or above 1000 ms.

`mixed_casts` counts casts whose own gap class differs from their series rate. It is summed over the build and printed in the build log. Its value is a diagnostic only.

## By rate

`by_rate` has three subsets, `1hz`, `5hz` and `excl_1hz` (5 Hz plus unknown). Each subset has a `maps` object. Its keys match the top-level `maps` exactly, and it is built by the same code from the subset's counts. A subset holds only the series of its rate.

The subsets add up exactly:

- For every count in every map, `all = 1hz + excl_1hz`.
- `excl_1hz = 5hz + unknown`. The unknown subset is not exported; in the current build it holds no series.

The web app's "Exclude 1 Hz data" toggle reads `by_rate.excl_1hz`.

## Rate counts

`maps[map].rate_counts` splits the map's totals by rate. Keys are `1hz`, `5hz` and `unknown`:

- `casts`: all casts on this map, by series rate. Adds up to `casts`.
- `casts_by_side.{attacker|defender}`: the same casts by side. Adds up to `casts`.
- `rounds.{attacker|defender}`: complete rounds on this map, by the rate of their series. Adds up to `rounds`.

## Coverage

`teams[].coverage` contains: `series`, `games`, `rounds` (complete rounds counted once per round on the team's side), `casts`, `low_rate_casts` and its share with a Wilson interval (casts from 1 Hz series), `patches`, and the earliest and latest game start dates. Three rate keys are added, each `{1hz, 5hz, unknown}`:

- `series_by_rate`: series count by rate.
- `rounds_by_rate`: complete rounds by rate.
- `casts_by_rate`: the team's casts by rate. `casts_by_rate.1hz` equals `low_rate_casts`.

## Limits

- Landing points use an assumed reach (`landing.reach_units` in `config/thresholds.yaml`). The feed has no landing data.
- Positions are snapshots at events (median 1.6 s apart), so the silhouette and hold grids are occupancy estimates.
- Site numbers come from plant counts (`site-1` is the busiest). They are not A/B/C labels.
- The 1 Hz and 5 Hz series come from different matches. Compare them with `validation_sampling.json` and the limits in `docs/validation.md` before reading a difference as a sampling effect.
