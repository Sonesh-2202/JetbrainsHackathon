# AI showcase log

Running log for the "Best AI-Powered Workflow Story" bonus. One entry per session: prompt → result → what the human changed. `AI_SHOWCASE.md` is written from this log in Phase 6.

## 2026-12-06 · Phase 0 setup · Kiro (IDE agent)

**Prompt:** the AGENT_PROMPT.md kickoff message: read the rules and the build spec, then run Phase 0.

**Result:**
- Read AGENTS.md, HACKATHON_README.md, ANTI_SLOP_SITE_PROMPT.md, CHECKLIST_README.md, the build spec, and the data repo's README, AGENTS.md, LICENSE.md and supplement README.
- Found two layout differences from the spec: the data repo is a full clone (it includes `lol/`) and it sits **inside** the project folder instead of beside it. The agent didn't move 1.3 GB of the user's files. It made the code accept either location (`STL_DATA_DIR`, then sibling, then nested), relied on `.gitignore` to keep the nested copy out of git, and flagged the issue to the human.
- Created the scaffold: `.gitignore` (AGENTS.md patterns plus copies of `meta/` and `series.csv`), MIT `LICENSE`, `pyproject.toml`, `Makefile`, the `pipeline/io.py` streaming reader using the stdlib `compression.zstd` (Python 3.15.2), and the `pipeline.cli smoke` command.
- Leak check: wrote `scripts/check_no_data.py` in Python because the machine has no `bash` or `make` on PATH, plus a `sh` wrapper used as the pre-push hook. Verified that Git for Windows' bundled `sh` runs the hook.
- 13 unit tests on hand-made synthetic zstd fixtures. Ruff is clean.
- **Paused before streaming any licensed data.** AGENTS.md rule 10 requires the human to confirm that training/retention opt-out is on for the AI tool first.

**Human changes:** none yet.

## 2026-12-06 · Phase 0 exploration · Kiro (IDE agent)

**Prompt (human):** "Explore the data… keep the data in the project folder, sparse it and remove lol… move the agent prompts and reference docs to docs_user and gitignore them… push once the first phase is done."

**Result:**
- Recorded the human's opt-out confirmation in the private agent rules, so the agent won't ask again for this tool.
- Made the data checkout sparse, keeping `val`, `val-ability-supplements` and `meta`. Moved the reference docs to a gitignored `docs_user/`. They had already been committed in the first local commit, so the agent removed them from the unpushed history with `git filter-branch` before any push. It also added `docs_user/` to the leak check so they can't be pushed by accident.
- Wrote count-only exploration scripts (`scripts/explore/`) and ran them across 76 series in parallel (19 s). Findings that change the design:
  - **There is no movement stream.** Positions come only as snapshots on events, refreshed every 1.6 s at the median. Operator "hold position" analysis has to be built on these snapshots.
  - **The side column in `meta/games.csv` is the final side**, not the starting one. Using it would have mislabeled half of all rounds. The agent caught this by comparing round-by-round segment sides in a 40-round overtime game.
  - **The `!` reversals carry new IDs.** A LIFO rule on (type, actor, target) matched all 3,340 reversals in the sample.
  - About 20% of ability casts happen in the buy phase.
  - The supplement has an undocumented `PASSIVE` slot (Astra stars).
  - Cloud9's own VCT data is all 1 Hz.
- Visual check: cast density and plant clusters plotted in the `map.bounds` frame for 3 maps. 0 of 25,950 casts fall outside bounds.

**What the AI was unsure about (left for the human):** the ability classes (placeable/recon/smoke/flash) come from slug names. They are marked *proposed* and get a data check in Phase 1. Minimap mirroring is unverified.

**Human changes:** chose the nested data layout and private docs folder.
