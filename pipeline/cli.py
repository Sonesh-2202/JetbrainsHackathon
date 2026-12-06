"""Command line entry point: `python -m pipeline.cli <command>`.

Commands print aggregate counts only. Files are written only under the gitignored `scratch/`.
"""

from __future__ import annotations

import argparse
import json
import time
from collections import Counter
from pathlib import Path

from pipeline.analyze import SeriesAnalysis, analyze_series
from pipeline.geometry import bin_points
from pipeline.index import GameRow, games_for_team, load_val_games, series_ids
from pipeline.io import feed_path, read_jsonl_zst, resolve_data_dir, supplement_path
from pipeline.utility import load_ability_classes
from pipeline.validate import ValidationReport

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SCRATCH = PROJECT_ROOT / "scratch"
LOW_RATE_GAP_MS = 1000  # VCT Americas 2025 samples arrive about once per second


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
    print(
        f"series {series_id}: {envelopes} envelopes, {sum(types.values())} events, "
        f"{len(types)} event types, streamed in {feed_s:.1f}s"
    )
    print(f"supplement: {casts} casts, {in_grid} in_grid, quality={dict(quality)}")
    return 0


def _valid_val_games(data_dir: Path) -> tuple[list[GameRow], set[str]]:
    games = load_val_games(data_dir)
    return games, {g.game_id for g in games if g.session_valid}


def cmd_rounds(series_id: str) -> int:
    """Derive rounds for one series and print per-game round wins against the official score."""
    data_dir = resolve_data_dir()
    games, valid_ids = _valid_val_games(data_dir)
    classes = load_ability_classes()
    analysis = analyze_series(data_dir, series_id, classes, valid_ids)
    report = ValidationReport()
    series_games = [g for g in games if g.series_id == series_id and g.session_valid]
    report.merge_series(analysis, series_games)
    print(f"series {series_id}: {len(analysis.rounds)} rounds")
    for line in report.summary_lines():
        print(line)
    for line in report.mismatches:
        print("MISMATCH", line)
    if analysis.has_supplement:
        print(
            f"utility join: {analysis.join.kept} kept of {analysis.join.rows} rows; "
            f"excluded: not_in_grid={analysis.join.not_in_grid}, "
            f"no_feed_event={analysis.join.no_feed_event}, "
            f"quality={analysis.join.quality_excluded}, no_round={analysis.join.no_round}"
        )
    return 0


def cmd_validate(sample: int) -> int:
    """Run the round/score check on `sample` valid series spread across the index."""
    data_dir = resolve_data_dir()
    games, valid_ids = _valid_val_games(data_dir)
    available = [s for s in series_ids(games) if feed_path(data_dir, s).exists()]
    if not available:
        raise SystemExit("no VALORANT feeds found in the data repo")
    step = max(1, len(available) // sample)
    chosen = available[::step][:sample]
    classes = load_ability_classes()
    report = ValidationReport()
    for series_id in chosen:
        series_games = [g for g in games if g.series_id == series_id and g.session_valid]
        analysis = analyze_series(data_dir, series_id, classes, valid_ids)
        report.merge_series(analysis, series_games)
    print(f"sampled {len(chosen)} of {len(available)} available series")
    for line in report.summary_lines():
        print(line)
    for line in report.mismatches[:20]:
        print("MISMATCH", line)
    return 0 if not report.mismatches and report.rounds_bad_sides == 0 else 1


def cmd_heatmap(team_id: str, map_name: str, side: str | None, bins: int, out_name: str) -> int:
    """Binned cast positions for one team on one map. Writes JSON (and PNG if matplotlib exists)."""
    data_dir = resolve_data_dir()
    games, valid_ids = _valid_val_games(data_dir)
    classes = load_ability_classes()
    team_games = [g for g in games_for_team(games, team_id) if g.map_name == map_name]
    points: list[tuple[float, float]] = []
    rounds_total = 0
    low_rate_casts = 0
    for series_id in series_ids(team_games):
        analysis: SeriesAnalysis = analyze_series(data_dir, series_id, classes, valid_ids)
        own_rounds = [
            r
            for r in analysis.rounds
            if r.map_name == map_name
            and team_id in r.sides
            and (side is None or r.sides[team_id] == side)
        ]
        rounds_total += len(own_rounds)
        for cast in analysis.casts:
            if cast.team_id != team_id or cast.map_name != map_name:
                continue
            if side is not None and cast.side != side:
                continue
            points.append((cast.u, cast.v))
            if cast.frame_gap_ms is not None and cast.frame_gap_ms >= LOW_RATE_GAP_MS:
                low_rate_casts += 1
    grid = bin_points(points, bins)
    SCRATCH.mkdir(exist_ok=True)
    payload = {
        "team_id": team_id,
        "map": map_name,
        "side": side,
        "bins": bins,
        "casts_in_bins": sum(map(sum, grid)),
        "casts_total": len(points),
        "rounds_denominator": rounds_total,
        "low_rate_casts": low_rate_casts,
        "grid_row0_is_v_bottom": True,
        "counts": grid,
    }
    out = SCRATCH / out_name
    out.write_text(json.dumps(payload, indent=1), encoding="utf-8")
    print(
        f"wrote {out.name}: {payload['casts_in_bins']} casts over {rounds_total} rounds, "
        f"{low_rate_casts} from 1 Hz samples"
    )
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        print("matplotlib not installed; skipped PNG")
        return 0
    fig, ax = plt.subplots(figsize=(6, 6))
    ax.imshow(grid, origin="lower", extent=(0, 1, 0, 1), cmap="magma")
    ax.set_title(f"team {team_id} {map_name} casts ({side or 'both sides'})")
    fig.savefig(SCRATCH / out_name.replace(".json", ".png"), dpi=120)
    plt.close(fig)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pipeline.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    smoke = sub.add_parser("smoke", help="stream one series and print counts")
    smoke.add_argument("series_id", nargs="?", default="2748743")
    rounds = sub.add_parser("rounds", help="derive rounds for one series and check the score")
    rounds.add_argument("series_id")
    val = sub.add_parser("validate", help="round/score check on a sample of series")
    val.add_argument("--sample", type=int, default=10)
    heat = sub.add_parser("heatmap", help="binned cast positions for one team on one map")
    heat.add_argument("--team", required=True, help="numeric team ID, e.g. 79 for Cloud9")
    heat.add_argument("--map", required=True, dest="map_name")
    heat.add_argument("--side", choices=["attacker", "defender"], default=None)
    heat.add_argument("--bins", type=int, default=12)
    heat.add_argument("--out", default=None)
    args = parser.parse_args(argv)
    if args.command == "smoke":
        return cmd_smoke(args.series_id)
    if args.command == "rounds":
        return cmd_rounds(args.series_id)
    if args.command == "validate":
        return cmd_validate(args.sample)
    if args.command == "heatmap":
        out = args.out or f"heatmap_{args.team}_{args.map_name}_{args.side or 'both'}.json"
        return cmd_heatmap(args.team, args.map_name.lower(), args.side, args.bins, out)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
