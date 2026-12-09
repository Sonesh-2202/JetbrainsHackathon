# Devpost Submission Pack — Skyline Scout

> Copy-paste ready text for Devpost fields (Category 1 + Bonus Prize: Best AI-Powered Workflow Story).
> Replace `[LIVE_DEMO_URL]` and `[YOUTUBE_VIDEO_URL]` once deployed and uploaded.

---

## Tagline (<= 60 chars)
Visual VALORANT scouting with confidence intervals & anti-strats.

---

## Project Description

### Inspiration
Cloud9 VALORANT and Game Changers coaches spend hours scrubbing VODs before every match to map where opponents place sentinel traps, when they throw recon, and how their primary Operator plays around economy and bomb sites. Raw GRID event feeds (~160 GB uncompressed across 857 series) hold the answers—but raw coordinate heatmaps without denominators, confidence intervals, or sampling-rate caveats can easily mislead a game plan.

### What It Does
**Skyline Scout** turns GRID VALORANT match feeds and ability-cast supplements into an interactive, static scouting board for Cloud9 coaches—no raw data or backend required in the browser:
- **Interactive Utility Explorer:** `24 x 24` binned heatmaps over data-reconstructed `128 x 128` walkable map silhouettes with hover/click cell inspection, time-window replay (`pre-round`, `0-20s`, `20-40s`, `40s+`), cast vs. aim-projected landing (`ESTIMATE`), and filters for **side**, **agent**, **class**, **semi-placeables** (`nanoswarm`, `poison-cloud`), **specific ability slug**, **player handle**, and **1 Hz exclusion**.
- **Operator, Economy & Site Profiler:** Tracks buy rates, round win-rate impact (with vs. without Operator), economy tier splits (`Eco`, `Half`, `Full`), resolved pro player handles (`meta/players.csv`), mid-round handoffs, and defender hold positions (`forward` vs. `passive` by time window and planted site).
- **Head-to-Head Matchup Compare:** Side-by-side comparison of Cloud9 (or Cloud9 GC) against any scouted opponent on shared maps with synchronized heatmaps and a tactical delta table.
- **Self-Scouting Mirror ("Are We Predictable?"):** Runs the exact same analysis on Cloud9 (`79`) and Cloud9 GC (`3429`) in a dedicated sky-blue mode.
- **Ranked Briefing & A4 Coaching Dossier:** Ranks insights by the 95% Wilson lower bound, pairs every anti-strat option with explicit caveats, copies briefings as Markdown, and exports a 2-column A4 landscape scouting dossier.

### How We Built It
- **Streaming Python 3.12+ Pipeline (`pipeline/`):** Streams `.jsonl.zst` files without disk decompression (`compression.zstd` / `zstandard`), resolves `!`-reversal events and rolled-back games, extracts per-round sides from freezetime full states, joins `val-ability-supplements` on `grid_event_id`, projects aim-ray landing estimates clipped to walkable cells, and caches 16-worker parallel builds across 12 VCT Americas & Game Changers teams (182 series in 59.3 s).
- **Static React + TypeScript Frontend (`web/`):** Built with Vite, React 19, TypeScript, OKLCH "Tactical Broadcast" tokens (`cividis` colour-blind ramp included), and self-hosted OFL fonts. Lazy-loads per-map geometry and per-team aggregate JSONs (`0.8 s` Mobile Lighthouse LCP, `0` CLS).

### Built with JetBrains
Skyline Scout includes committed JetBrains project artifacts under `.idea/` and `.junie/guidelines.md`:
- **PyCharm Run Configurations:** Shared configurations for `pytest` (94 unit + synthetic end-to-end tests), `SmokeTest`, `BuildAggregates` (`--workers 16`), and `VerifyRates`.
- **Inspections & Quality Gates:** Shared PyCharm inspection profile aligned with `ruff`, strict public-function type hints, and a pre-push data-leak check (`scripts/check_no_data.py --history`).
- **AI Workflow Documentation:** Continuous session-by-session log in `AI_SHOWCASE_LOG.md` and detailed engineering case studies in `AI_SHOWCASE.md`.

### Challenges & Accomplishments
- Discovered that `player-pickedUp-item` in real GRID VALORANT feeds fires only for `spike`, not `operator`, and pivoted to `includesFullState` live-round snapshot diffing to recover real mid-round Operator handoffs.
- Validated `132 / 132` valid games against official `meta/games.csv` scores, verified `8 / 8` raw-feed insight checks (`scripts/verify_insights.py`), enforced exact `all == 1hz + excl_1hz` rate additivity across all 12 teams (`scripts/verify_rates.py`), and passed `65 / 65` responsive & `axe-core` accessibility checks (`390` to `1920` px).

---

## Methodology Write-Up (Devpost Form)
See [`METHODOLOGY.md`](../METHODOLOGY.md) — summarize in Devpost as:
1. Stream `.jsonl.zst` feeds twice (`plan_replay` LIFO `!`-reversal stack + single unified round/cast/Operator/economy/plant pass), dropping invalid GRID sessions and keeping buy-phase casts (`time_in_round < 0`).
2. Reconstruct `128 x 128` walkable map silhouettes and `24 x 24` zones from observed player snapshots and clustered bomb-plant events (`radius = 0.20`).
3. Project aim-ray landing estimates (`smoke`/`flash = 1,000`, `recon = 1,500` units) clipped to walkable cells and labeled `ESTIMATE`.
4. Quantify uncertainty with 95% Wilson intervals, flag `< 8` round samples, separate `1 Hz` VCT Americas 2025 series (`>= 1000 ms` median gap) with live exclusion toggles, and rank insights by Wilson lower bound.

---

## Bonus Prize Link (Best AI-Powered Workflow Story)
- **URL:** `https://github.com/Sonesh-2202/JetbrainsHackathon/blob/main/AI_SHOWCASE.md` *(update branch/repo URL if needed)*

---

## Remaining Human Steps to Win (Checklist Before Jan 10, 2027)
1. **Replace PII Screenshots (Open Question #10):** Remove/replace `docs/screenshots/commit-window.png` and `pytest-run.png` (which show a local Windows path and browser tab Gmail address) with clean PyCharm + Junie/Air + app screenshots.
2. **Confirm Open Questions #1–#3 on Cloud9 Discord:** Confirm binned aggregate JSON hosting in public demo (`web/public/data` or static hosting deployment) and whether `config/callouts.yaml` A/B/C site labels should be filled in.
3. **PyCharm & Junie Evidence:** Open the project in PyCharm, run `Pytest` / `BuildAggregates` / Junie on a real task, and capture clean screenshots for `TOOLING.md` and the video.
4. **Deploy Static Demo:** Deploy `web/dist/` (e.g., Cloudflare Pages / Netlify / GitHub Pages) once aggregate hosting is cleared, verify logged-out in an incognito browser, and paste URL into `README.md` + Devpost.
5. **Record & Upload Demo Video (`<= 3:00`):** Follow [`docs/video-script.md`](video-script.md), upload Public on YouTube, test logged-out, and submit on Devpost before **Jan 10, 2027**.
