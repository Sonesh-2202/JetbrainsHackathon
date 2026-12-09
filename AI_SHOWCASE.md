# AI Workflow Showcase — Building Skyline Scout

> Bonus Prize Submission: **Best AI-Powered Workflow Story** (distilled from the continuous session log in [`AI_SHOWCASE_LOG.md`](AI_SHOWCASE_LOG.md)).

Skyline Scout was built end-to-end through tight human-agent feedback loops: writing count-only probes over ~160 GB of uncompressed GRID feeds, validating every assumption against independent verification scripts, and profiling the static web build in real headless Edge runs. Below are four concrete engineering challenges where AI-assisted iteration—combined with automated verification—caught non-obvious data bugs and delivered order-of-magnitude gains.

---

## Story 1: Reconstructing VALORANT Rounds, `!`-Reversals, and Freezetime Semantics

- **The challenge:** GRID VALORANT feeds emit live-edited streams where abandoned maps and mis-fired events are undone by `!`-prefixed reversal events (`series-!started-game`, etc.) carrying *brand-new* event IDs, and `meta/games.csv` `side` lists only the **end-of-game** side.
- **How AI accelerated discovery:** Count-only exploration scripts (`scripts/explore/`) scanned 76 series across 39 events in 19 s with 8 workers, revealing:
  - A LIFO cancellation stack keyed by `(base_type, actor_id, target_id)` matched all 3,340 reversals in the sample (0 orphans).
  - `round-started-freezetime` and `round-ended-freezetime` swap `actor` (round) and `target` (freezetime segment) compared to every other round event.
  - ~20% of ability casts occur during buy phase (`time_in_round < 0`), where Sentinel traps are placed.
- **Verification:** `pipeline.cli validate --sample 60` matched **132 / 132** official `meta/games.csv` scores (2,661 rounds, 724 reversals matched, 0 orphans, 9 rolled-back games cleanly removed).

---

## Story 2: Catching Silent Zeroes in Operator Mid-Round Handoffs

- **What AI got wrong first:** Initial Operator tracking (`pipeline/operator.py`) relied on `player-pickedUp-item` and `player-dropped-item` events with `target.id == "operator"`. Unit tests passed on synthetic fixtures—yet when the real aggregates exported, `handoffs_in_round` was `0` across all six teams.
- **How it was caught & fixed:** Querying 12 FlyQuest Red Haven series revealed that `player-pickedUp-item` in real GRID VALORANT feeds **only fires for `spike`** (140 pickups in series `2792964`), never for `operator` (`0` events).
- **Resolution:** Updated `pipeline/aggregate.py` to infer mid-round Operator handoffs from `includesFullState` live-round inventory snapshots (`player-completed-plantBomb`, `game-ended-round`) whenever the starting holder changes. Rebuilding Pass 2 surfaced real handoffs (e.g., Cloud9 Pearl defense: 8; FlyQuest Red Haven defense: 6), verified 8/8 against raw `.jsonl.zst` streams by `scripts/verify_insights.py`.

---

## Story 3: Enforcing Rate Additivity (`1 Hz` vs `5 Hz`) & Catching `operator_impact` Drift

- **What AI got wrong first:**
  1. An early sub-agent classified sampling rate per individual cast gap (`>= 1000 ms`). Because 1 Hz series jitter around 1,000 ms, that misclassified **27,750 casts** (25.7%) as 5 Hz. Moving classification to the **series** median gap fixed the identity.
  2. When adding `operator_impact` (win rates with vs without Operator) across 12 teams in Phase A, `scripts/verify_rates.py` immediately flagged mismatches on 8 teams (`all=46` vs `1hz+excl_1hz=21`). Why? When a team bought 0 Operators in its `1hz` subset on a map, `operator[side]` wasn't emitted for that subset, dropping `without_op_rounds`.
- **Resolution:** Moved `operator_impact` to a map-level block iterated over `rounds` rather than `op_bought`. `scripts/verify_rates.py` then passed **12 / 12 teams** (checking up to 77,031 additive values per team).
- **Throughput gain:** Combining `RoundBuilder`, `feed_cast_from_event`, Operator state, economy, and hold snapshots into a single effective-event pass cut Pass 2 `.jsonl.zst` streaming from 3 passes down to 2, processing **182 series across 12 teams in 59.3 s**.

---

## Story 4: Dropping Mobile LCP from `4.0 s` to `0.8 s` & Fixing Contrast via Browser QA

- **The challenge:** The first web build hit a **4.0 s Mobile LCP** (failing the 2.5 s gate) because `LandingView` fetched `52324.json`, `79.json`, and all 13 map silhouettes (`~560 KB` gzipped) before painting, and `BriefingView` initially rendered 300+ insights at `53,740 px` page height.
- **Fixes verified by automated QA:**
  - Split `maps.json` into lazy-loaded per-map `maps/<map>.json` (~42 KB) + `maps_meta.json`, exported a `landing.json` hero slice, preloaded `Big Shoulders Display 900` with metric-matched fallback, and dynamically imported GSAP/Lenis on the landing route only.
  - **Lighthouse Mobile** jumped from `85 / 98 / 100 (LCP 4.0 s, CLS 0.096)` to **`100 / 98 / 100 (LCP 0.8 s, CLS 0)`**.
  - When upgrading `PrintView.tsx` to a 2-column A4 Scouting Dossier, `web/scripts/qa-screens.mjs` (`axe-core`) caught 4 serious `color-contrast` violations where CSS-module-scoped `.print .label` missed global `.label`. Switching to `.print :global(.label)` brought all **65 route × viewport checks** (`390`, `768`, `1280x720`, `1280`, `1920` px) to **0 console errors, 0 overflow, and 0 serious accessibility violations**.

---

## Honest Summary: What AI Got Wrong (and How Our Safeguards Caught It)

| Mistake | How It Was Caught | Fix |
|---|---|---|
| Ability class guesses (`arc-rose`, `barrier-mesh`, `barrier-orb` marked placeable) | Data-driven buy-phase & top-cell check (`pipeline/classcheck.py`) | Moved non-placeables out; moved `toxic-screen` (`98%` buy phase) in |
| Assumed `player-pickedUp-item` fires for `operator` | Zero mid-round handoffs in real export (`insights.test.ts` + feed probe) | Added `includesFullState` inventory snapshot diffing |
| Per-cast 1 Hz cut misclassified 27,750 casts | Sub-agent audit & `verify_rates.py` additivity check | Switched to series-level median gap classification |
| `operator_impact` missing in `1hz` subsets with 0 Op buys | `scripts/verify_rates.py` (`46 != 21`) | Keyed `operator_impact` by `rounds` at map level |
| Duplicate `{mapStrip}` & `.print .label` contrast gap | Code review & `axe-core` in `qa-screens.mjs` | Removed duplicates; added `.print :global(.label)` |
