# Validation

Aggregate checks only. Counts are shown, and no per-event rows or coordinates are committed.

## Rounds, reversals and session validity (60-series sample)

Command: `python -m pipeline.cli validate --sample 60`. It samples 60 of the 856 VALORANT series with feeds, spread evenly across the index.

| Check | Result |
|---|---|
| Valid VALORANT games in the sample (`session_valid = True`) | 132 in feed, 132 in `meta/games.csv` |
| Games whose round wins equal the official per-game score | **132 / 132** |
| Rounds derived | 2,661 (2,660 with a live start and a winner) |
| Overtime rounds (round 25 and later) | 37 |
| Complete rounds without exactly one attacker and one defender | 0 |
| Reversal (`!`) events matched to an earlier event | 724 |
| Orphan reversals (no earlier match) | 0 |
| Rolled-back games (reversed `series-started-game` events) | 9 |
| Rounds dropped because the game is not a valid session | 289 |
| Utility casts dropped because the game is not a valid session | 8,914 |
| Map name mismatches against `meta/games.csv` | 0 |
| Incomplete rounds (live start but no winner recorded) | 1 (series 2833547, round 20) |

A separate 10-series sample (different spacing) gave 21 / 21 games matching the score, 441 rounds, and 2 incomplete rounds, both in series 2773235 (rounds 14 and 19). See `docs/data-notes.md`, "Phase 1 observations".

### Rolled-back games

The 9 rolled-back games never appear in `meta/games.csv`. Before the replay, the same 60 series had 232 ability casts from those games. After the replay, none remain. This count came from a one-off scratch script that is not committed. The committed check reports the 9 rolled-back games and the score match.

## Utility join

Series 2748743 (smoke case): 2,018 supplement rows, 1,851 kept. 159 rows have `in_grid` false, and 8 rows have a quality other than `ok`. Every `in_grid` row found an effective feed event.

Across the 60-series sample, 285 `in_grid` supplement rows point to feed events that the replay cancelled. The reversal (`!`) events remove those casts, so they are excluded.

## Cloud9 (team 79) on Lotus, both sides (first heatmap)

Command: `python -m pipeline.cli heatmap --team 79 --map lotus --bins 12`

- 4,963 cast positions over 289 rounds on Lotus where Cloud9 played (denominator).
- 2,799 of those casts (56%) come from 1 Hz movement samples. The UI must show this flag.
- Output: `scratch/heatmap_c9_lotus_both.json` and `.png` (gitignored). The PNG is a visual check only, and the coordinate frame is not verified against the in-game minimap.

## Ability class check

Command: `python -m pipeline.cli ability-check --sample 60`. Full table: `docs/ability-class-check.md`.

- 87,337 utility casts with an `ok` position in valid games, across 106 ability slugs.
- The placeable rule (at least 100 casts, buy-phase share at least 0.40, top-cell share at least 0.30) matches the `placeable` classes in `config/abilities.yaml` for every slug.
- Two slugs sit just under the placeable rule and need human review: `nanoswarm` (top-cell share 0.300, rounded) and `poison-cloud` (buy-phase share 0.39).
- The check does not test the recon, smoke and flash classes. Those labels are still proposed from slug names.

## Phase 2: aggregates (Dec 2026)

Command: `python -m pipeline.cli build --workers 16` (also `make data`). Pass 1 scanned all 856 series in 315 s. Pass 2 processed the 111 series that contain the six demo teams in 151 s. Both passes use 16 workers and cache per series, so a rerun only re-exports.

### Independent check (Phase 2 gate)

`python scripts/verify_aggregates.py --team 79 --map lotus`. It recomputes numbers from the raw feed with its own reversal rule, round rules and join. It shares no logic with `pipeline/aggregate.py`.

| Value (Cloud9, Lotus) | Independent | Aggregate | Agree |
|---|---:|---:|:---:|
| Rounds, attacker side | 155 | 155 | yes |
| Rounds, defender side | 134 | 134 | yes |
| Operator bought, attacker | 2 | 2 | yes |
| Operator bought, defender | 2 | 2 | yes |
| Utility casts joined, all sides and agents | 4,963 | 4,963 | yes |
| Plant events on Lotus, valid games, all 856 series | 4,862 | 4,862 | yes |
| Wilson 95% low, Brimstone smoke, attacker side | 0.0747 | 0.0747 | yes |
| Wilson 95% high, same row | 0.1761 | 0.1761 | yes |

8 of 8 agree. The Wilson row uses the first smoke row in the Cloud9 Lotus table.

### Coverage cross-check

Each team's round total in the aggregate equals the sum of valid round scores in `meta/games.csv`: Cloud9 961, Cloud9 GC 442, G2 Esports 1,534, Sentinels 1,520, MIBR (1) 1,187, FlyQuest Red 1,313. Series counts match the data notes (Cloud9 19, Cloud9 GC 9).

### Bomb-site clustering sweep

Clusters with at least 20 plants, by clustering radius (normalized map units):

| Map | Plants | r = 0.05 | r = 0.10 | r = 0.15 | r = 0.20 (chosen) |
|---|---:|---:|---:|---:|---:|
| Lotus | 4,862 | 14 | 7 | 3 | 3 |
| Haven | 5,731 | (not run) | 4 | 3 | 3 |
| Ascent | 2,320 | (not run) | 5 | 3 | 2 |
| Split | 2,994 | (not run) | 4 | 3 | 2 |
| Other 9 maps | 48 to 2,458 | (not run) | 1 to 4 | 2 | 2 |

At 0.20, Lotus and Haven give 3 clusters and every other map gives 2. This is a judgment from the sweep, not a fitted value. Human review is needed (open question 13). The in-game layout is not in the data, so the labels cannot be checked against it here.

Lotus sites at 0.20: `site-1` 1,965 plants, `site-2` 1,928, `site-3` 969. The sites are numbered by plant count, not A/B/C.

### Visual check (not committed)

`scratch/phase2_lotus_check.png` shows the walkable silhouette (47% of the 128 x 128 grid), the three sites, Cloud9's cast grid and its landing estimates. The silhouette has the broad outline of a map with walls and voids, and the three sites sit where the plant clusters are. The brightest cast cell (263 casts, one 24 x 24 cell) is attacker utility: Viper placeables and smokes, Omen smokes, and pre-round Cypher and Deadlock placements. This was checked against the data only, not map art, so its location in the game is not confirmed.

### Operator buy rates (observed)

From the exported aggregates, over all maps of valid games: Cloud9 10.6% (102 of 961 rounds), Cloud9 GC 17.6% (78 of 442), Sentinels 6.6% (101 of 1,520), G2 Esports 18.5% (284 of 1,534), FlyQuest Red 16.5% (216 of 1,313), MIBR (1) 20.7% (246 of 1,187).

Cloud9 on Lotus is 4 of 289 rounds. Every freezetime-end snapshot in the 13 Cloud9 Lotus series is a full state with inventories, so missing snapshots do not explain it. Cloud9's item mix in those series does not place the Operator among its top eight items. These are observed rates, not a claim about strategy.

### Output size

`scratch/aggregates/`: `maps.json` 515 KB, six team files 0.1 to 0.5 MB each, `index.json` 1.4 KB. Total 2.8 MB, which is far below the payload budget in the build spec.

### Known limits carried into the UI

- Landing reach (smoke and flash 1,000 units, recon 1,500 units) is an assumption. Every landing is labelled as an estimate.
- Hold-mode shares use event snapshots as the denominator, not rounds.
- 2,799 of 4,963 Cloud9 Lotus casts come from 1 Hz samples (VCT Americas 2025). The UI must flag them.

## Tests

- `pytest`: 59 passed (synthetic fixtures only; `tests/test_pipeline_core.py`, `tests/test_phase2.py`, `tests/test_io.py`).
- `ruff check pipeline scripts tests`: clean.
- `scripts/check_no_data.py --history`: prints nothing. A scan of all 72 history object names found no data files, data repo paths, `docs_user/` paths, root `AGENTS.md`, or workspace files.
