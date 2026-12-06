# Skyline Scout

A visual VALORANT scouting tool for Cloud9 coaches: where opponents place their utility, how they use the Operator, and how sure we are ("14 / 18 rounds"). Built for the Cloud9 x JetBrains Sky's The Limit Hackathon 2026, Category 1.

Status: the data pipeline works on the GRID starter data (rounds, utility casts, validation against official scores). The web app and live demo come later.

## Data is not included

This repository contains code, docs and aggregate results only. The GRID match data is licensed for the hackathon and is never committed here. To rebuild the results, get the official starter repo and point the pipeline at it:

```bash
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
cd stl-hackathon-2026-grid-starter && git sparse-checkout set val val-ability-supplements meta
```

The pipeline looks for the data in `$STL_DATA_DIR`, then `./stl-hackathon-2026-grid-starter`, then `../stl-hackathon-2026-grid-starter`. All of these locations are gitignored.

## Quick start

```bash
python -m venv .venv
.venv/bin/pip install -e ".[dev]"          # Windows: .venv\Scripts\pip
.venv/bin/python scripts/install_hooks.py  # pre-push data-leak check
.venv/bin/python -m pytest -q
.venv/bin/python -m pipeline.cli smoke 2748743   # streams one series, prints counts only
```

Python 3.14+ reads `.zst` with the standard library. Older versions install `zstandard` automatically.

### Pipeline commands (need the data repo)

```bash
.venv/bin/python -m pipeline.cli validate --sample 60          # rounds vs official per-game scores
.venv/bin/python -m pipeline.cli heatmap --team 79 --map lotus # binned casts, written to scratch/
.venv/bin/python -m pipeline.cli ability-check --sample 60     # writes docs/ability-class-check.md
.venv/bin/python -m pipeline.cli build --workers 16            # aggregates for the demo teams (make data)
```

The build writes JSON to `scratch/aggregates/` (gitignored). The format is in `docs/aggregate-format.md`. Caches live in `cache/`, so a rerun only re-exports.

Command output is counts only. Files go to the gitignored `scratch/` folder, except the generated doc in `docs/`.

## Data safety

`scripts/check_no_data.py --history` fails if any data file, extract or copy of the metadata tables has ever been committed. It runs as a git pre-push hook.

## License

Code: MIT (see `LICENSE`). Match data provided by GRID. VALORANT is a trademark of Riot Games, Inc. This project is not endorsed by Riot Games.
