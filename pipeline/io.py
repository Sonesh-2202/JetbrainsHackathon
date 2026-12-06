"""Streaming I/O for the GRID starter data. Never decompresses to disk."""

from __future__ import annotations

import io
import json
import os
import sys
from collections.abc import Iterator
from pathlib import Path
from typing import Any

if sys.version_info >= (3, 14):
    from compression import zstd as _zstd

    def _open_zst_text(path: Path) -> io.TextIOBase:
        return _zstd.open(path, "rt", encoding="utf-8")
else:  # pragma: no cover - exercised only on Python < 3.14
    import zstandard as _zstd

    def _open_zst_text(path: Path) -> io.TextIOBase:
        return _zstd.open(path, "rt", encoding="utf-8")


DATA_DIR_NAME = "stl-hackathon-2026-grid-starter"
PROJECT_ROOT = Path(__file__).resolve().parent.parent


def resolve_data_dir(env: dict[str, str] | None = None) -> Path:
    """Locate the data repo: $STL_DATA_DIR, then a nested folder (gitignored), then a sibling.

    The project keeps a sparse checkout nested at ./stl-hackathon-2026-grid-starter; judges can
    instead clone it beside the project or point STL_DATA_DIR anywhere.
    """
    env = os.environ if env is None else env
    if env.get("STL_DATA_DIR"):
        path = Path(env["STL_DATA_DIR"]).expanduser()
        if not path.is_dir():
            raise FileNotFoundError(f"STL_DATA_DIR does not exist: {path}")
        return path
    for candidate in (PROJECT_ROOT / DATA_DIR_NAME, PROJECT_ROOT.parent / DATA_DIR_NAME):
        if candidate.is_dir():
            return candidate
    raise FileNotFoundError(
        f"Data repo not found. Clone {DATA_DIR_NAME} next to this project or set STL_DATA_DIR."
    )


def read_jsonl_zst(path: Path | str) -> Iterator[dict[str, Any]]:
    """Yield one parsed JSON object per line of a .jsonl.zst file, streaming."""
    with _open_zst_text(Path(path)) as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


def feed_path(data_dir: Path, series_id: str) -> Path:
    return data_dir / "val" / f"events_{series_id}_grid.jsonl.zst"


def supplement_path(data_dir: Path, series_id: str) -> Path:
    return data_dir / "val-ability-supplements" / f"{series_id}.jsonl.zst"
