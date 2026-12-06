#!/bin/sh
# Data-leak check (wrapper). Must print nothing. Also used as the git pre-push hook.
cd "$(git rev-parse --show-toplevel)" || exit 1
if [ -x .venv/bin/python ]; then PY=.venv/bin/python
elif [ -x .venv/Scripts/python.exe ]; then PY=.venv/Scripts/python.exe
else PY=python3; command -v "$PY" >/dev/null 2>&1 || PY=python
fi
"$PY" scripts/check_no_data.py --history || {
  echo "data-leak-check: FAILED. Licensed data paths found in git history (listed above). Push blocked." >&2
  exit 1
}
