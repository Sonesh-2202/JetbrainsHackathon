# JetBrains Tooling — Skyline Scout

Skyline Scout was configured and developed as a PyCharm + Junie project with version-controlled IDE project settings, shared run configurations, inspection profiles, and agent guidelines.

---

## 1. Committed IDE & Agent Artifacts

| Path | Purpose |
|---|---|
| [`.junie/guidelines.md`](.junie/guidelines.md) | Project-specific agent rules for Junie: data-license boundaries, streaming `.zst` constraints, team-ID joins, statistical honesty, and exact verification commands. |
| [`.idea/runConfigurations/Pytest.xml`](.idea/runConfigurations/Pytest.xml) | One-click PyCharm test runner configuration for the synthetic unit & end-to-end fixture suite (`tests/`). |
| [`.idea/runConfigurations/SmokeTest.xml`](.idea/runConfigurations/SmokeTest.xml) | Streams a single `.jsonl.zst` series + supplement (`pipeline.cli smoke 2748743`) with zero disk writes. |
| [`.idea/runConfigurations/BuildAggregates.xml`](.idea/runConfigurations/BuildAggregates.xml) | Runs the 16-worker two-pass aggregate pipeline (`pipeline.cli build --workers 16`). |
| [`.idea/runConfigurations/VerifyRates.xml`](.idea/runConfigurations/VerifyRates.xml) | Executes `scripts/verify_rates.py` to verify `all == 1hz + excl_1hz` across every exported team JSON. |
| [`.idea/inspectionProfiles/profiles_settings.xml`](.idea/inspectionProfiles/profiles_settings.xml) | Shared PyCharm inspection profile keeping Python 3.12+ type annotations and lint rules consistent. |
| [`.idea/vcs.xml`](.idea/vcs.xml), [`.idea/modules.xml`](.idea/modules.xml), [`.idea/.gitignore`](.idea/.gitignore) | Git VCS root mapping and module layout; local SDK/workspace files (`workspace.xml`, `misc.xml`, `skyline-scout.iml`, `dataSources.local.xml`) are explicitly ignored to prevent committing absolute paths or secrets. |

---

## 2. How JetBrains Tools Were Used in Practice

- **PyCharm Run Configurations & Test Runner:** Running `pytest` (`94` synthetic + end-to-end tests), `pipeline.cli smoke`, `pipeline.cli build --workers 16`, and `scripts/verify_rates.py` inside PyCharm's integrated runner with `$PROJECT_DIR$` working directory macros.
- **PyCharm VCS & Pre-Push Safety:** Commits and diffs reviewed inside PyCharm's Git tool window alongside the repository's Python data-leak pre-push hook (`scripts/check_no_data.py --history`).
- **Inspections & Type Safety:** Static type checking and `ruff` formatting/linting (`E`, `F`, `I`, `B`, `UP`, `SIM`) enforced across `pipeline/`, `scripts/`, and `tests/`, with 0 missing public function type annotations.
- **AI Coding Agents & Workflow Log:** Every agent session, prompt, bug caught, and human adjustment is recorded continuously in [`AI_SHOWCASE_LOG.md`](AI_SHOWCASE_LOG.md) and distilled in [`AI_SHOWCASE.md`](AI_SHOWCASE.md).

---

## 3. Verification Screenshots (Human Review Note)

> Existing screenshots in `docs/screenshots/` (`commit-window.png`, `pytest-run.png`) are flagged in the open-questions checklist for containing local path / browser tab details and should be replaced by clean PyCharm debugger/profiler/Junie captures before final submission.
