"""Install the pre-push hook that runs the data-leak check. Idempotent."""

from __future__ import annotations

import subprocess
from pathlib import Path

HOOK = """#!/bin/sh
# Installed by scripts/install_hooks.py
exec sh scripts/check_no_data.sh
"""


def main() -> int:
    git_dir = subprocess.run(
        ["git", "rev-parse", "--git-path", "hooks"], capture_output=True, text=True, check=True
    ).stdout.strip()
    hook = Path(git_dir) / "pre-push"
    hook.parent.mkdir(parents=True, exist_ok=True)
    hook.write_text(HOOK, encoding="utf-8", newline="\n")
    hook.chmod(0o755)
    print(f"installed {hook}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
