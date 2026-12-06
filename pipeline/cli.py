"""Command line entry point: `python -m pipeline.cli <command>`."""

from __future__ import annotations

import argparse
import time
from collections import Counter

from pipeline.io import feed_path, read_jsonl_zst, resolve_data_dir, supplement_path


def cmd_smoke(series_id: str) -> int:
    """Stream one series and its supplement; print counts only. Writes nothing to disk."""
    data_dir = resolve_data_dir()
    start = time.perf_counter()
    envelopes = 0
    types: Counter[str] = Counter()
    for env in read_jsonl_zst(feed_path(data_dir, series_id)):
        envelopes += 1
        types.update(e["type"] for e in env["events"])
    feed_s = time.perf_counter() - start

    casts = 0
    in_grid = 0
    quality: Counter[str] = Counter()
    sup = supplement_path(data_dir, series_id)
    if sup.exists():
        for row in read_jsonl_zst(sup):
            casts += 1
            in_grid += bool(row.get("in_grid"))
            quality[row.get("quality", "?")] += 1

    print(f"series {series_id}: {envelopes} envelopes, {sum(types.values())} events, "
          f"{len(types)} event types, streamed in {feed_s:.1f}s")
    print(f"supplement: {casts} casts, {in_grid} in_grid, quality={dict(quality)}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pipeline.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    smoke = sub.add_parser("smoke", help="stream one series and print counts")
    smoke.add_argument("series_id", nargs="?", default="2748743")
    args = parser.parse_args(argv)
    if args.command == "smoke":
        return cmd_smoke(args.series_id)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
