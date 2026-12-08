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
- Phase 1 counted 2,799 of 4,963 casts from 1 Hz samples, using a per-cast gap rule. That rule is superseded. The series rule in the phase 3 build gives 3714 of 4963 Cloud9 casts on Lotus at 1 Hz (all maps, all sides, full build). The UI must show this flag.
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

## Sampling validation (1 Hz vs 5 Hz)

Question: at the 24 x 24 bin size, do 1 Hz and 5 Hz samples place casts in the same cells? Source: `scratch/aggregates/validation_sampling.json`, written by `scripts/validate_sampling.py`. Counts and shares only; no coordinates are committed.

### Method

- Each cast takes the sampling rate of its series (median frame gap at least 1000 ms is 1 Hz). See `docs/aggregate-format.md`, Sampling rate.
- For each team with casts at both rates, and each map and side where both subsets have at least 30 casts, the 1 Hz and 5 Hz cast counts are compared over the 576 cells of the 24 x 24 grid. All agents, classes and time windows for that side are summed.
- Metrics: Pearson r between the two share vectors; total variation distance (TVD = half the sum of absolute share differences); overlap of the 10 hottest cells; whether the hottest cell matches.
- Null: the pooled two-sample null. If the rate does not change placement, both samples come from the pooled distribution. The script draws 500 pairs from it (seed 20261206) with the same sizes, and reports the mean and 95th percentile (nearest rank) of their TVD. Ratio = observed TVD / mean null TVD.

### Results

Pairs tested: 38. Pairs with enough casts at both rates: 37. Median r 0.7641, median TVD 0.3863, median ratio 1.2678, median top-10 overlap 0.5.

32 of 37 pairs have a TVD above the 95th percentile of the null. A TVD above the null p95 means the two rates place casts more differently than two samples from one distribution would.

| Team | Map | Side | n 1 Hz | n 5 Hz | r | TVD | Null p95 | Ratio | Top-10 overlap | Hottest cell agrees |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|:---:|
| Cloud9 | haven | attacker | 1007 | 601 | 0.8161 | 0.3037 | 0.2733 | 1.2292 | 0.8 | no |
| Cloud9 | haven | defender | 681 | 486 | 0.7017 | 0.3771 | 0.3108 | 1.347 | 0.3 | no |
| Cloud9 | icebox | attacker | 276 | 339 | 0.7378 | 0.4515 | 0.3706 | 1.3745 | 0.4 | yes |
| Cloud9 | icebox | defender | 333 | 360 | 0.7956 | 0.3863 | 0.3385 | 1.2866 | 0.5 | yes |
| Cloud9 | lotus | attacker | 2104 | 671 | 0.7939 | 0.3481 | 0.2543 | 1.509 | 0.5 | yes |
| Cloud9 | lotus | defender | 1610 | 578 | 0.7891 | 0.3553 | 0.286 | 1.3585 | 0.6 | no |
| G2 Esports | ascent | attacker | 2675 | 226 | 0.7061 | 0.448 | 0.3711 | 1.3274 | 0.2 | yes |
| G2 Esports | ascent | defender | 1691 | 201 | 0.6838 | 0.4245 | 0.3585 | 1.309 | 0.3 | no |
| G2 Esports | corrode | attacker | 572 | 198 | 0.7134 | 0.4691 | 0.3893 | 1.3337 | 0.5 | no |
| G2 Esports | corrode | defender | 452 | 177 | 0.4297 | 0.57 | 0.4119 | 1.531 | 0.2 | no |
| G2 Esports | haven | attacker | 1943 | 677 | 0.732 | 0.334 | 0.2462 | 1.485 | 0.4 | no |
| G2 Esports | haven | defender | 2060 | 544 | 0.5932 | 0.3943 | 0.2698 | 1.5967 | 0.4 | no |
| G2 Esports | icebox | attacker | 413 | 317 | 0.6925 | 0.42 | 0.3421 | 1.3732 | 0.4 | no |
| G2 Esports | icebox | defender | 262 | 458 | 0.8303 | 0.4037 | 0.3459 | 1.3103 | 0.7 | no |
| G2 Esports | lotus | attacker | 1431 | 746 | 0.8821 | 0.3134 | 0.2512 | 1.3689 | 0.6 | yes |
| G2 Esports | lotus | defender | 1717 | 888 | 0.9098 | 0.2742 | 0.242 | 1.2394 | 0.7 | yes |
| G2 Esports | split | attacker | 1362 | 448 | 0.8132 | 0.3369 | 0.2976 | 1.2555 | 0.5 | no |
| G2 Esports | split | defender | 881 | 428 | 0.8417 | 0.3294 | 0.2916 | 1.2565 | 0.4 | yes |
| Sentinels | ascent | attacker | 711 | 139 | 0.7517 | 0.4054 | 0.4357 | 1.0316 | 0.3 | yes |
| Sentinels | ascent | defender | 808 | 199 | 0.7339 | 0.4137 | 0.3628 | 1.2678 | 0.5 | no |
| Sentinels | bind | attacker | 175 | 198 | 0.67 | 0.4761 | 0.3897 | 1.4059 | 0.6 | no |
| Sentinels | bind | defender | 131 | 132 | 0.7237 | 0.4381 | 0.4075 | 1.2612 | 0.4 | yes |
| Sentinels | corrode | attacker | 274 | 410 | 0.7229 | 0.3934 | 0.3728 | 1.1751 | 0.5 | no |
| Sentinels | corrode | defender | 387 | 397 | 0.7155 | 0.3808 | 0.3398 | 1.2535 | 0.5 | no |
| Sentinels | icebox | attacker | 547 | 731 | 0.8962 | 0.2875 | 0.2529 | 1.2657 | 0.7 | yes |
| Sentinels | icebox | defender | 303 | 624 | 0.8297 | 0.3626 | 0.3291 | 1.221 | 0.4 | yes |
| Sentinels | lotus | attacker | 1436 | 883 | 0.9205 | 0.2594 | 0.2391 | 1.1878 | 0.9 | yes |
| Sentinels | lotus | defender | 1921 | 919 | 0.9055 | 0.2624 | 0.2286 | 1.256 | 0.7 | yes |
| Sentinels | split | attacker | 1402 | 285 | 0.7442 | 0.4072 | 0.3473 | 1.2942 | 0.5 | no |
| Sentinels | split | defender | 1443 | 366 | 0.8874 | 0.296 | 0.3006 | 1.0903 | 0.5 | yes |
| Sentinels | sunset | attacker | 373 | 1357 | 0.79 | 0.3466 | 0.3028 | 1.2547 | 0.6 | no |
| Sentinels | sunset | defender | 446 | 1332 | 0.7429 | 0.3587 | 0.2935 | 1.3483 | 0.4 | no |
| MIBR (1) | haven | attacker | 921 | 152 | 0.7641 | 0.4149 | 0.4153 | 1.1079 | 0.6 | yes |
| MIBR (1) | haven | defender | 848 | 20 | low n | | | | | |
| MIBR (1) | icebox | attacker | 871 | 152 | 0.8431 | 0.3852 | 0.4053 | 1.0561 | 0.6 | yes |
| MIBR (1) | icebox | defender | 1005 | 82 | 0.7959 | 0.4801 | 0.5081 | 1.0461 | 0.6 | no |
| MIBR (1) | sunset | attacker | 237 | 277 | 0.772 | 0.4418 | 0.4022 | 1.2282 | 0.6 | yes |
| MIBR (1) | sunset | defender | 406 | 324 | 0.586 | 0.4415 | 0.3564 | 1.374 | 0.2 | no |

### Limits

- The rate is confounded with event, opponent and patch. The 1 Hz series and the 5 Hz series are different matches, so a difference can come from the matches, not the sampling. This is an observational check, not a controlled experiment.
- The pooled null models sampling noise only. It does not model tactical differences between matches.
- A 1 Hz track is coarser, so cast positions from 1 Hz series carry more interpolation error. The check cannot separate that error from the confounds above.
- Practical reading: agreement is moderate. Treat 1 Hz-heavy cells as less certain, and show the 1 Hz share beside every number. The app offers an Exclude 1 Hz data toggle for this reason.

## Phase 4: curated insight cross-check against raw feeds

Command: `.venv\Scripts\python.exe scripts\verify_insights.py`. It streams the raw `.jsonl.zst` feeds and ability supplements independently (no shared logic with `pipeline/aggregate.py`, `pipeline/rounds.py`, or `pipeline/utility.py`), applies its own `!`-reversal stack and `session_valid == True` filter from `meta/games.csv`, and re-derives six curated insights across four team-map pairs.

| # | Insight | Independent raw count | Exported aggregate | Agree |
|---|---|---:|---:|:---:|
| 1 | FlyQuest Red Haven def Viper placeable (rounds + 95% Wilson) | 88 / 141 (`[0.5419, 0.6998]`) | 88 / 141 (`[0.5419, 0.6998]`) | yes |
| 2 | FlyQuest Red Haven def placeable buy-phase timing | 426 / 489 | 426 / 489 | yes |
| 3 | FlyQuest Red Haven def Operator bought at freezetime end | 45 / 141 | 45 / 141 | yes |
| 4 | Cloud9 Pearl def Operator mid-round handoffs (`includesFullState` live snapshots) | 8 | 8 | yes |
| 5 | Cloud9 Lotus def Vyse placeable (self-scout) | 71 / 134 | 71 / 134 | yes |
| 6 | G2 Esports Lotus def Omen smoke (rounds + 95% Wilson) | 120 / 146 (`[0.7519, 0.8755]`) | 120 / 146 (`[0.7519, 0.8755]`) | yes |

8 of 8 checks (including the two Wilson intervals) agree exactly.

Note on mid-round Operator handoffs: inspecting 12 FlyQuest Red Haven series showed 0 `player-pickedUp-item` / `player-dropped-item` events with `target.id == "operator"` (those events only fire for `spike` in the VALORANT feed). Mid-round handoffs are therefore detected from live-round `includesFullState` inventory snapshots (`player-completed-plantBomb`, `game-ended-round`) when the freezetime-end holder no longer carries `operator` and a teammate does.

## Tests

- `pytest`: 90 passed (synthetic fixtures only; `tests/test_pipeline_core.py`, `tests/test_phase2.py`, `tests/test_io.py`, `tests/test_rates.py`, `tests/test_sampling.py`).
- `npm test` (`web/`): 12 passed (`stats.test.ts`, `selectors.test.ts`, `insights.test.ts`).
- `ruff check pipeline scripts tests` & `ruff format --check`: clean.
- `scripts/check_no_data.py --history`: prints nothing (clean).
