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
