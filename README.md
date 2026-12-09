# Skyline Scout

A visual VALORANT & Game Changers scouting platform for Cloud9 coaches: where opponents place utility, how they buy and hold the Operator, how teams compare head-to-head on a map, and how confident we should be—backed by raw denominators (`88 / 141 rounds`), 95% Wilson intervals, 1 Hz sampling flags, and data-grounded counter-play options.

Built for **Category 1** (and the **Best AI-Powered Workflow Story** bonus) of the **Cloud9 x JetBrains Sky's The Limit Hackathon 2026**.

- **Live Demo:** *(deploy `web/dist/` and paste URL before final submission)*
- **Demo Video (<= 3:00):** *(upload to YouTube and paste URL before final submission — script in [`docs/video-script.md`](docs/video-script.md))*
- **Methodology:** [`METHODOLOGY.md`](METHODOLOGY.md) · **JetBrains Tooling:** [`TOOLING.md`](TOOLING.md) · **AI Workflow Case Study:** [`AI_SHOWCASE.md`](AI_SHOWCASE.md)

---

## Core Capabilities

- **Utility Placement Explorer (`#/app/:team/:map/utility`):** Interactive `24 x 24` heatmaps over data-derived `128 x 128` walkable silhouettes with hover/click cell inspection, cast vs. aim-projected landing (`ESTIMATE`), time-window replay (`pre-round`, `0-20s`, `20-40s`, `40s+`), and filters for **side**, **agent**, **class**, **semi-placeable** (`nanoswarm`, `poison-cloud`), **specific ability slug**, **player handle**, and **1 Hz exclusion**.
- **Operator, Economy & Site Profiler (`#/app/:team/:map/operator`):** Tracks Operator buy rates, round outcome win-rate impact (with vs. without Operator), economy tier splits (`Eco <= 8k`, `Half 8k-17k`, `Full > 17k`), player holders and mid-round handoffs, and defender hold heatmaps (`forward` vs. `passive` by time window and planted site).
- **Head-to-Head Matchup Compare (`#/app/:teamA/vs/:teamB/:map`):** Side-by-side Cloud9 vs. Opponent heatmaps, shared map selector, and tactical delta table (shortcut `6`).
- **Self-Scouting Mirror (`#/app/mirror/:team`):** Runs the identical pipeline and UI on **Cloud9 (`79`)** and **Cloud9 GC (`3429`)** in the sky palette (`"ARE WE PREDICTABLE?"`).
- **Ranked Briefing & A4 Coaching Dossier (`#/app/:team/briefing`, `#/print/:team`):** Ranks insights by Wilson lower bound, surfaces data-backed counter-play options with caveats, exports Markdown briefings to clipboard, and prints a 2-column A4 landscape scouting dossier.

---

## Built with JetBrains

Skyline Scout commits its JetBrains IDE and Junie configuration under [`.idea/`](.idea/) and [`.junie/guidelines.md`](.junie/guidelines.md):

- **PyCharm Run Configurations:** Ready-to-run configs for [`Pytest`](.idea/runConfigurations/Pytest.xml), [`SmokeTest`](.idea/runConfigurations/SmokeTest.xml), [`BuildAggregates`](.idea/runConfigurations/BuildAggregates.xml) (`--workers 16`), and [`VerifyRates`](.idea/runConfigurations/VerifyRates.xml).
- **Inspections & Quality Gates:** Shared PyCharm inspection profile paired with `ruff` lint/format checks, 0 missing public type annotations, and a pre-push data-leak check hook (`scripts/check_no_data.py --history`).
- **Continuous AI Showcase Log:** Full tool/agent workflow documented in [`TOOLING.md`](TOOLING.md), [`AI_SHOWCASE.md`](AI_SHOWCASE.md), and [`AI_SHOWCASE_LOG.md`](AI_SHOWCASE_LOG.md).

---

## Data Is Not Included

This repository contains code, hand-made synthetic test fixtures ([`tests/fixtures/`](tests/fixtures/)), and documentation only. Licensed GRID match feeds are never committed. To rebuild aggregates from your own clone of the starter repo:

```bash
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
cd stl-hackathon-2026-grid-starter && git sparse-checkout set val val-ability-supplements meta
```

Point the pipeline at your clone via `STL_DATA_DIR`, or place it at `./stl-hackathon-2026-grid-starter` or `../stl-hackathon-2026-grid-starter` (all gitignored).

---

## 60-Second Quick Start (No Licensed Data Required)

```bash
python -m venv .venv
.venv/bin/pip install -e ".[dev]"          # Windows: .venv\Scripts\pip install -e ".[dev]"
.venv/bin/python scripts/install_hooks.py  # pre-push data-leak check
.venv/bin/python -m pytest -q              # runs 94 unit + synthetic end-to-end fixture tests
.venv/bin/python -m ruff check pipeline scripts tests
```

Python 3.14+ reads `.zst` via stdlib `compression.zstd`; Python 3.12–3.13 installs `zstandard` automatically.

---

## Rebuilding Aggregates & Running the Web App

Set `STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter` (PowerShell: `$env:STL_DATA_DIR = "C:\path\to\stl-hackathon-2026-grid-starter"`), then run:

```bash
# 1. Stream one series or validate rounds vs official scores
.venv/bin/python -m pipeline.cli smoke 2748743
.venv/bin/python -m pipeline.cli validate --sample 60

# 2. Build aggregates for the 12 demo teams (or a subset via --teams 79,52324)
.venv/bin/python -m pipeline.cli build --workers 16
.venv/bin/python scripts/verify_rates.py

# 3. Sync aggregates into the static web app, run JS tests, build, and preview
cd web
npm install
npm run data:sync
npm test
npm run contrast
npm run build
npm run preview
```

On Windows PowerShell, use `.venv\Scripts\python.exe`. Aggregates write to `scratch/aggregates/` (gitignored) and sync to `web/public/data/` (gitignored); see [`docs/aggregate-format.md`](docs/aggregate-format.md).

---

## Data Safety & License

`scripts/check_no_data.py --history` fails if any `.zst`, `.jsonl`, `.parquet`, `.sqlite`, `.duckdb`, `meta/*.csv`, or data repo path has ever been committed, and runs automatically as a git pre-push hook and in [GitHub Actions CI](.github/workflows/ci.yml).

Code: **MIT** (see [`LICENSE`](LICENSE)). Match data provided by GRID. VALORANT and League of Legends are trademarks of Riot Games, Inc. This project is not endorsed by Riot Games.
