"""Tests for streaming I/O and the leak check, using hand-made synthetic data only."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from pipeline.io import read_jsonl_zst, resolve_data_dir

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from check_no_data import find_leaks  # noqa: E402

if sys.version_info >= (3, 14):
    from compression import zstd
else:  # pragma: no cover
    import zstandard as zstd


def _write_zst(path: Path, rows: list[dict]) -> None:
    with zstd.open(path, "wt", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row) + "\n")


def test_read_jsonl_zst_streams_rows(tmp_path: Path) -> None:
    rows = [{"sequenceNumber": i, "events": [{"type": "synthetic-did-thing"}]} for i in range(3)]
    p = tmp_path / "synthetic.jsonl.zst"
    _write_zst(p, rows)
    assert list(read_jsonl_zst(p)) == rows


def test_read_jsonl_zst_skips_blank_lines(tmp_path: Path) -> None:
    p = tmp_path / "blank.jsonl.zst"
    with zstd.open(p, "wt", encoding="utf-8") as f:
        f.write('{"a": 1}\n\n{"a": 2}\n')
    assert [r["a"] for r in read_jsonl_zst(p)] == [1, 2]


def test_resolve_data_dir_prefers_env(tmp_path: Path) -> None:
    assert resolve_data_dir({"STL_DATA_DIR": str(tmp_path)}) == tmp_path


def test_resolve_data_dir_env_missing_raises(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        resolve_data_dir({"STL_DATA_DIR": str(tmp_path / "nope")})


@pytest.mark.parametrize(
    "path",
    [
        "val/events_1_grid.jsonl.zst",
        "cache/x.parquet",
        "out.DUCKDB",
        "stl-hackathon-2026-grid-starter/README.md",
        "meta/games.csv",
        "exports/series.csv",
        "docs_user/CHECKLIST_README.md",
        "AGENTS.md",
    ],
)
def test_leak_check_flags_data(path: str) -> None:
    assert find_leaks([path]) == [path]


@pytest.mark.parametrize(
    "path", ["pipeline/io.py", "web/public/data/heatmap_bins.json", "README.md"]
)
def test_leak_check_allows_code_and_aggregates(path: str) -> None:
    assert find_leaks([path]) == []
