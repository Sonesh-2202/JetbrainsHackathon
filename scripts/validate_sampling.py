"""Sampling validation on the built export: do 1 Hz and 5 Hz casts land in the same places?

Reads scratch/aggregates/index.json and the team files it lists (written by
`python -m pipeline.cli build`). For each team with casts at both rates, it compares the two
subsets on every (map, side) where both have casts.
Output: scratch/aggregates/validation_sampling.json. Prints counts and summary numbers only.

This is not a controlled experiment. See docs/validation.md, "Sampling validation (1 Hz vs 5 Hz)".

    python scripts/validate_sampling.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

from pipeline.config import load_thresholds  # noqa: E402
from pipeline.sampling import pair_rows, row_to_dict, summarize  # noqa: E402

AGG_DIR = PROJECT_ROOT / "scratch" / "aggregates"
OUT_FILE = AGG_DIR / "validation_sampling.json"


def _cast_total(maps: dict[str, Any]) -> int:
    return sum(block.get("casts", 0) for block in maps.values())


def main() -> int:
    thresholds = load_thresholds()
    n_cells = thresholds.grid_bins * thresholds.grid_bins
    min_casts = thresholds.validation_min_casts
    index = json.loads((AGG_DIR / "index.json").read_text(encoding="utf-8"))

    rows = []
    teams_with_both: list[str] = []
    for entry in index["teams"]:
        payload = json.loads((AGG_DIR / entry["file"]).read_text(encoding="utf-8"))
        maps_1hz = payload["by_rate"]["1hz"]["maps"]
        maps_5hz = payload["by_rate"]["5hz"]["maps"]
        if _cast_total(maps_1hz) == 0 or _cast_total(maps_5hz) == 0:
            continue
        teams_with_both.append(payload["team_id"])
        rows += pair_rows(
            payload["team_id"], payload["name"], maps_1hz, maps_5hz, n_cells, min_casts
        )

    summary = summarize(rows)
    result = {
        "min_casts": min_casts,
        "rows": [row_to_dict(row) for row in rows],
        "summary": summary,
    }
    OUT_FILE.write_text(json.dumps(result, indent=1), encoding="utf-8")
    print(f"teams with casts at both rates: {len(teams_with_both)}")
    print(f"pairs tested {summary['pairs_tested']}, ok {summary['pairs_ok']}")
    print(f"summary: {summary}")
    print(f"wrote {OUT_FILE.relative_to(PROJECT_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
