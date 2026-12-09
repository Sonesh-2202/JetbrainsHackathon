# Junie Guidelines — Skyline Scout

## Project overview
Skyline Scout is a visual VALORANT scouting tool for Cloud9 coaches (Cloud9 x JetBrains Sky's The Limit Hackathon 2026, Category 1).
- `pipeline/`: Python 3.12+ streaming parser and aggregate builder over GRID `.jsonl.zst` feeds.
- `web/`: Static Vite + React + TypeScript application consuming binned aggregate JSON only.
- `config/`: Tunable statistical thresholds (`thresholds.yaml`), ability classes (`abilities.yaml`), and optional site callouts (`callouts.yaml`).

## Hard constraints
1. **Never commit licensed data or extracts.** No `.zst`, `.jsonl`, `.parquet`, `.sqlite`, `.duckdb`, `cache/`, `stl-hackathon-2026-grid-starter/`, or copies of `meta/` tables.
2. **Stream `.zst` feeds; never decompress to disk.**
3. **Always join teams by numeric ID**, handle `!`-reversed events and rolled-back games, and respect supplement `quality` flags.
4. **Statistical honesty:** Every proportion carries its denominator and 95% Wilson interval; low-sample rows (`< 8` rounds) are flagged; 1 Hz series (VCT Americas 2025) are flagged and toggleable; landing projections are clipped to the walkable silhouette and labeled `ESTIMATE`.
5. **No Riot assets** (logos, agent portraits, ability icons, official map art, or brand hexes).

## Verification commands before finishing any task
```bash
.venv/bin/python -m pytest -q
.venv/bin/python -m ruff check pipeline scripts tests
.venv/bin/python -m ruff format --check pipeline scripts tests
.venv/bin/python scripts/check_no_data.py --history
cd web && npm test && npm run contrast && npm run build
```
