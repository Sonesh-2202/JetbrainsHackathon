# Skyline Scout

A visual VALORANT scouting tool for Cloud9 coaches: where opponents place their utility, how they use the Operator, and how sure we are ("88 / 141 rounds", 95% Wilson intervals, 1 Hz sampling flags, and data-backed counter-play options). Built for the Cloud9 x JetBrains Sky's The Limit Hackathon 2026, Category 1.

## Data is not included

This repository contains code, tests (with hand-made synthetic fixtures in `tests/fixtures/`), and documentation only. The GRID match data is licensed for the hackathon and is never committed here. To rebuild aggregates from your own clone of the starter repo:

```bash
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
cd stl-hackathon-2026-grid-starter && git sparse-checkout set val val-ability-supplements meta
```

Point the pipeline at your clone using `STL_DATA_DIR`, or place the clone at `./stl-hackathon-2026-grid-starter` or `../stl-hackathon-2026-grid-starter`. All of these paths are gitignored.

## Quick start (tests without licensed data)

```bash
python -m venv .venv
.venv/bin/pip install -e ".[dev]"          # Windows: .venv\Scripts\pip install -e ".[dev]"
.venv/bin/python scripts/install_hooks.py  # pre-push data-leak check
.venv/bin/python -m pytest -q              # runs unit + synthetic end-to-end fixture tests
```

Python 3.14+ reads `.zst` with the standard library (`compression.zstd`). Python 3.12–3.13 installs `zstandard` automatically.

## Running on your own clone of the data repo

Set `STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter` (PowerShell: `$env:STL_DATA_DIR = "C:\path\to\stl-hackathon-2026-grid-starter"`), then run:

```bash
# 1. Stream one series or validate rounds vs official scores
.venv/bin/python -m pipeline.cli smoke 2748743
.venv/bin/python -m pipeline.cli validate --sample 60

# 2. Build aggregates for the demo teams (or a subset via --teams 79,52324)
.venv/bin/python -m pipeline.cli build --workers 16 --teams 79,3429,96,1079,81,52324

# 3. Sync aggregates into the static web app, run JS tests, build, and preview
cd web
npm install
npm run data:sync
npm test
npm run build
npm run preview
```

On Windows PowerShell, use `.venv\Scripts\python.exe` instead of `.venv/bin/python`. Aggregates are written to `scratch/aggregates/` (gitignored) and copied into `web/public/data/` (gitignored) by `npm run data:sync`; see `docs/aggregate-format.md`.

## Data safety

`scripts/check_no_data.py --history` fails if any data file, extract, or copy of the metadata tables has ever been committed. It runs as a git pre-push hook.

## License

Code: MIT (see `LICENSE`). Match data provided by GRID. VALORANT is a trademark of Riot Games, Inc. This project is not endorsed by Riot Games.
