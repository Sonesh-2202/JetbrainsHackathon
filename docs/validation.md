# Validation

Aggregate checks only. Counts are shown, and no per-event rows or coordinates are committed.

## Phase 1: rounds, reversals and utility join (2026-12-06)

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
| Map name mismatches against `meta/games.csv` | 0 |
| Incomplete rounds (live start but no winner recorded) | 1 (series 2833547, round 20) |

A separate 10-series sample (different spacing) gave 21 / 21 games matching the score, 441 rounds, and 2 incomplete rounds, both in series 2773235 (rounds 14 and 19). See `docs/data-notes.md`, "Rounds without a winner".

### Utility join on the one-series smoke case

Series 2748743: 2,018 supplement rows. 1,851 kept. 159 rows have `in_grid` false, and 8 rows have a quality other than `ok`. Every `in_grid` row found its feed event.

### Cloud9 (team 79) on Lotus, both sides (first heatmap)

Command: `python -m pipeline.cli heatmap --team 79 --map lotus --bins 12`

- 4,963 cast positions over 289 rounds on Lotus where Cloud9 played (denominator).
- 2,799 of those casts (56%) come from 1 Hz movement samples. The UI must show this flag.
- Output: `scratch/heatmap_c9_lotus_both.json` and `.png` (gitignored). The PNG is a visual check only, and the coordinate frame is not verified against the in-game minimap.

## Tests

- `pytest`: 35 passed (synthetic fixtures only; `tests/test_pipeline_core.py`, `tests/test_io.py`).
- `ruff check pipeline scripts tests`: clean.
- `scripts/check_no_data.py --history`: prints nothing.
