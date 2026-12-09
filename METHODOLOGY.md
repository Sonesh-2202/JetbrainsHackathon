# Methodology — Skyline Scout

Skyline Scout converts raw GRID VALORANT event feeds and ability-cast supplements (~160 GB uncompressed across 857 series) into compact, binned, statistically calibrated scouting aggregates. Judges and coaches use the static web app with zero raw data or backend required.

---

## 1. Streaming Replay & Round Extraction

1. **Streamed without disk decompression:** `pipeline/io.py` streams `.jsonl.zst` files line by line using Python 3.14+ stdlib `compression.zstd` (falling back to `zstandard` on Python 3.12–3.13).
2. **Two-pass `!`-reversal and rollback replay (`pipeline/replay.py`):**
   - GRID feeds emit reversal events (`!`, e.g., `series-!started-game`) with their own new event IDs. Pass 1 builds a LIFO cancellation plan keyed by `(base_type, actor_id, target_id)` and discards rolled-back game IDs absent from `meta/games.csv`.
   - `meta/games.csv` `session_valid == False` games (98 across the corpus) are excluded and counted in validation reports.
3. **Per-round sides & time-in-round (`pipeline/rounds.py`):**
   - In `meta/games.csv`, `team{1,2}_side` reflects the side at the **end** of the game, not the start. Per-round sides are therefore read directly from `round-started-freezetime` segment snapshots keyed by `(game_id, round_number)`.
   - `time_in_round` is measured in seconds from `round-ended-freezetime` (live start). Pre-round / buy-phase casts carry negative `time_in_round` (e.g., `-6 s`) and are kept in the `pre-round` window because ~20% of casts—especially Sentinel traps—occur before barriers drop.
   - Only complete rounds (`live_start` and a recorded `winner_id`) enter denominators.

---

## 2. Walkable Map Silhouettes, Bomb Sites & Zones

Because no Riot map images are bundled, maps are reconstructed from observed match data (`pipeline/mapdata.py`, `pipeline/geometry.py`):

- **Walkable silhouette:** Player position snapshots across all 856 effective feeds are normalized into `[0, 1]^2` using `game.map.bounds` and binned onto a `128 x 128` grid (`silhouette_min_count = 3`).
- **Bomb sites:** `player-completed-plantBomb` positions (which carry no site letter in the feed) are leader-clustered per map at `site_cluster_radius = 0.20` (`site_min_plants = 20`), yielding 3 clusters on Lotus and Haven and 2 on all other maps. Sites are numbered `site-1`, `site-2`, `site-3` by plant count unless mapped in `config/callouts.yaml`.
- **Zones:** A `24 x 24` grid labels walkable cells relative to the nearest site (`near < 0.12`, `mid < 0.25`, `far >= 0.25`).

---

## 3. Ability Classification, Landing Estimates & Timing

- **Classes (`config/abilities.yaml`):** `placeable`, `recon`, `smoke`, `flash`, `other`, and `ultimate` (`slot == "ULTIMATE"`). Placeables were verified empirically via `pipeline/classcheck.py` (87,337 casts across 106 slugs: `casts >= 100`, `pre_round_share >= 0.40`, `top_5_cells_share >= 0.30`). Borderline slugs `nanoswarm` and `poison-cloud` are exposed behind an optional `semi-placeable` UI filter.
- **Aim-ray landing estimates (`pipeline/landing.py`):** Because the feed records caster position and 3D `view` vector—not projectile landing coordinates—thrown/fired utility (`smoke` / `flash`: `1,000` units; `recon`: `1,500` units in `config/thresholds.yaml`) is projected horizontally along `view` and clipped at the first non-walkable `128 x 128` cell or map boundary. Every landing view is explicitly labeled **ESTIMATE**.
- **Timing distributions:** Cast timestamps are binned into an additive 1-second histogram (`[-45, 160]` s) per `(map, side, class)` so `p25`, `median`, `p75`, and `pre_round_share` are exact across any merged series subset.

---

## 4. Operator, Economy & Plant-Site Profiling

- **Possession & handoffs (`pipeline/operator.py`, `pipeline/aggregate.py`):** A round counts as bought when a player holds `id == "operator"` (`quantity > 0`) at `round-ended-freezetime`. Because `player-pickedUp-item` fires only for `spike` in real VALORANT feeds (0 `operator` item events across 12 Haven series), mid-round handoffs are detected from live-round `includesFullState` inventory snapshots (`player-completed-plantBomb`, `game-ended-round`) whenever the starting holder changes.
- **Win impact & economy tiers:** Complete rounds are split by team `loadoutValue` at freezetime end (`eco <= 8,000`, `half <= 17,000`, `full > 17,000`) and by Operator presence (`operator_impact`).
- **Defensive hold positions:** Live-round snapshots for the Operator holder are binned into `0-20s`, `20-40s`, and `40s+` windows and classified relative to the planted site (`forward < 0.20`, else `passive`). Hold denominators are **position samples** (median event snapshot interval ~1.6 s), not rounds.

---

## 5. Statistical Rigor & 1 Hz Sampling Validation

- **Confidence intervals & ranking (`pipeline/stats.py`, `web/src/lib/insights.ts`):** Every proportion $p = k / n$ reports its raw denominator and 95% Wilson score interval ($z = 1.96$). Rows with $n < 8$ (`low_sample_rounds`) carry an explicit low-sample warning and are ranked below well-sampled findings. Insights rank by the **Wilson lower bound**, preventing a `3 / 4` fluke from outranking a `60 / 141` tendency.
- **1 Hz vs 5 Hz sampling (`pipeline/rates.py`, `pipeline/sampling.py`):** VCT Americas 2025 series sample player positions at ~1 Hz (`frame_gap >= 1000 ms`) rather than ~5 Hz (~200 ms). Rate is assigned at the **series** level (median frame gap) so `all == 1hz + excl_1hz` holds identically across every exported count (`scripts/verify_rates.py`). Testing 74 `(team, map, side)` pairs (`72` meeting `min_casts = 30`) yielded median Pearson $r = 0.7545$, median TVD $= 0.3997$, and median top-10 cell overlap $= 0.50$. Every view shows its 1 Hz share as a hatched segment and lets coaches toggle **Exclude 1 Hz data** live.

---

## 6. Validation Summary & Known Limits

- **Score accuracy:** `132 / 132` valid games match official `meta/games.csv` scores across a 60-series check (`docs/validation.md`).
- **Independent raw-feed checks:** `scripts/verify_aggregates.py` (`8 / 8` Cloud9 Lotus metrics) and `scripts/verify_insights.py` (`8 / 8` curated insights across FlyQuest Red, Cloud9, and G2 Esports) agree exactly with exported aggregates.
- **Known limits:** (1) Player positions come from event snapshots (~1.6 s median refresh), not tick tracks; (2) data-axis orientation is internally consistent but unverified against official minimaps; (3) landing reach values are configurable assumptions, not measured trajectories; (4) `1 Hz` vs `5 Hz` series come from different tournaments/patches, so rate differences are observational.
