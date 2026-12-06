# Data notes (observed facts only)

Status: **no data inspected yet.** Exploration is waiting for the human to confirm the AI tool's training/retention opt-out (AGENTS.md rule 10).

## Local data layout (observed 2026-12-06, from directory listing only)
- Data repo location: `<project>/stl-hackathon-2026-grid-starter` (nested, gitignored). Preferred: sibling folder. `pipeline.io.resolve_data_dir` checks `STL_DATA_DIR`, then the sibling folder, then the nested one.
- Checkout type: full clone (not sparse). Folders: `val/` (858 files, 813 MB), `val-ability-supplements/` (857 files, 161 MB), `meta/` (6 files, 5.3 MB), `lol/` (746 files, not used).
- Python 3.15.2: `compression.zstd` available, so no `zstandard` dependency is needed.

## Documented (from the data repo's README, not yet verified against the data)
- Supplement joins on `grid_event_id` == `events[].id` of `player-used-ability`; `in_grid=false` rows have no GRID event.
- Supplement `quality` values: `ok`, `gap_exceeded`, `missing_after`, `missing_before`, `missing_both`.
- VCT Americas 2025 (Kickoff, Stage 1, Stage 2) movement is sampled at 1 Hz.
- Invalidated series: `2855902`. Two-session VALORANT files: `2855006`, `2890336`.

## To fill in during exploration
Event type counts, seriesState shape, rounds/segments, sides/halves/OT, freezetime markers, map.bounds, ability slugs per agent, weapon IDs (Operator string), plant positions, Cloud9 / Cloud9 GC team IDs and series counts.
