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

## Tests

- `pytest`: 38 passed (synthetic fixtures only; `tests/test_pipeline_core.py`, `tests/test_io.py`).
- `ruff check pipeline scripts tests`: clean.
- `scripts/check_no_data.py --history`: prints nothing. A scan of all 72 history object names found no data files, data repo paths, `docs_user/` paths, root `AGENTS.md`, or workspace files.
