"""Data-leak check. Prints offending tracked files and exits 1; prints nothing and exits 0 if clean.

Usage:
  python scripts/check_no_data.py            # files tracked in the index
  python scripts/check_no_data.py --history  # every path ever committed on any ref
"""

from __future__ import annotations

import re
import subprocess
import sys

# Same pattern as the README pre-push check, plus copies of the data repo's index/meta tables.
FORBIDDEN = re.compile(
    r"\.(zst|jsonl|parquet|sqlite|duckdb)$"
    r"|stl-hackathon-2026-grid-starter"
    r"|(^|/)(series|tournaments|teams|players|characters|games|rosters)\.csv$"
    # Private reference docs are never pushed.
    r"|^docs_user/|^AGENTS\.md$",
    re.IGNORECASE,
)


def tracked_paths(history: bool) -> list[str]:
    if history:
        cmd = ["git", "log", "--all", "--name-only", "--pretty=format:"]
    else:
        cmd = ["git", "ls-files"]
    out = subprocess.run(cmd, capture_output=True, text=True, check=True).stdout
    return sorted({p.strip() for p in out.splitlines() if p.strip()})


def find_leaks(paths: list[str]) -> list[str]:
    return [p for p in paths if FORBIDDEN.search(p)]


def main(argv: list[str]) -> int:
    leaks = find_leaks(tracked_paths(history="--history" in argv))
    for p in leaks:
        print(p)
    return 1 if leaks else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
