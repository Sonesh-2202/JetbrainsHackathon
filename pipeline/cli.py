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
from pipeline.classcheck import (
    GRID_BINS,
    MIN_CASTS_PER_MAP,
    PLACEABLE_MIN_BUY_SHARE,
    PLACEABLE_MIN_CASTS,
    PLACEABLE_MIN_TOP_SHARE,
    TOP_CELLS,
    is_placeable_by_data,
    profile_slugs,
)
from pipeline.config import load_thresholds
from pipeline.geometry import bin_points
from pipeline.index import GameRow, games_for_team, load_val_games, series_ids
from pipeline.io import feed_path, read_jsonl_zst, resolve_data_dir, supplement_path
from pipeline.rates import RATE_1HZ, cast_rate
from pipeline.utility import load_ability_classes
from pipeline.validate import ValidationReport

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SCRATCH = PROJECT_ROOT / "scratch"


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


def _sample_series(data_dir: Path, games: list[GameRow], sample: int) -> tuple[list[str], int]:
    """Pick `sample` series spread evenly across the index. Returns (chosen, available count)."""
    available = [s for s in series_ids(games) if feed_path(data_dir, s).exists()]
    if not available:
        raise SystemExit("no VALORANT feeds found in the data repo")
    step = max(1, len(available) // sample)
    return available[::step][:sample], len(available)


def cmd_validate(sample: int) -> int:
    """Run the round/score check on `sample` valid series spread across the index."""
    data_dir = resolve_data_dir()
    games, valid_ids = _valid_val_games(data_dir)
    chosen, available_count = _sample_series(data_dir, games, sample)
    classes = load_ability_classes()
    report = ValidationReport()
    for series_id in chosen:
        series_games = [g for g in games if g.series_id == series_id and g.session_valid]
        analysis = analyze_series(data_dir, series_id, classes, valid_ids)
        report.merge_series(analysis, series_games)
    print(f"sampled {len(chosen)} of {available_count} available series")
    for line in report.summary_lines():
        print(line)
    for line in report.mismatches[:20]:
        print("MISMATCH", line)
    return 0 if not report.mismatches and report.rounds_bad_sides == 0 else 1


def cmd_ability_check(sample: int) -> int:
    """Profile every ability slug (buy-phase share, spot concentration) and write a doc."""
    data_dir = resolve_data_dir()
    games, valid_ids = _valid_val_games(data_dir)
    chosen, available_count = _sample_series(data_dir, games, sample)
    classes = load_ability_classes()
    casts = []
    for series_id in chosen:
        casts.extend(analyze_series(data_dir, series_id, classes, valid_ids).casts)
    profiles = profile_slugs(casts)

    lines = [
        "# Ability class check",
        "",
        "Generated by `python -m pipeline.cli ability-check`. Counts and shares only, "
        "no coordinates.",
        "",
        f"Sample: {len(chosen)} of {available_count} available series, {len(casts)} utility casts "
        "with an `ok` position in valid games.",
        "",
        "- **Buy-phase share**: share of casts before the round's live start (time in round < 0).",
        f"- **Top-cell share**: share of casts in the {TOP_CELLS} busiest cells of a "
        f"{GRID_BINS} x {GRID_BINS} grid, per map, pooled over maps with at least "
        f"{MIN_CASTS_PER_MAP} casts. High values mean the same few spots are used again and again.",
        "- Class is the one in `config/abilities.yaml`. `other` means not listed.",
        f"- **Placeable rule**: at least {PLACEABLE_MIN_CASTS} casts, buy-phase share at least "
        f"{PLACEABLE_MIN_BUY_SHARE}, top-cell share at least {PLACEABLE_MIN_TOP_SHARE}.",
        "",
        "| Slug | Class (config) | Casts | Maps | Buy-phase share | Top-cell share "
        "| Placeable rule |",
        "|---|---|---:|---:|---:|---:|---|",
    ]
    disagree: list[str] = []
    for p in profiles:
        top = "n/a" if p.top_cell_share is None else f"{p.top_cell_share:.3f}"
        cls = classes.get(p.slug, "other")
        rule = "yes" if is_placeable_by_data(p) else "no"
        lines.append(
            f"| `{p.slug}` | {cls} | {p.casts} | {p.maps} | "
            f"{p.pre_round_share:.3f} | {top} | {rule} |"
        )
        if (cls == "placeable") != is_placeable_by_data(p):
            disagree.append(p.slug)
    lines += [
        "",
        "Config and rule disagree on: "
        + (", ".join(f"`{s}`" for s in disagree) or "nothing")
        + ".",
    ]
    out = PROJECT_ROOT / "docs" / "ability-class-check.md"
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(
        f"wrote {out.relative_to(PROJECT_ROOT)} for {len(profiles)} slugs from {len(casts)} casts"
    )
    return 0


def cmd_heatmap(team_id: str, map_name: str, side: str | None, bins: int, out_name: str) -> int:
    """Binned cast positions for one team on one map. Writes JSON (and PNG if matplotlib exists)."""
    data_dir = resolve_data_dir()
    games, valid_ids = _valid_val_games(data_dir)
    classes = load_ability_classes()
    team_games = [g for g in games_for_team(games, team_id) if g.map_name == map_name]
    rate_threshold_ms = load_thresholds().rate_threshold_ms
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
            if cast_rate(cast.frame_gap_ms, rate_threshold_ms) == RATE_1HZ:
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


DEMO_TEAMS = (
    # Cloud9 & Cloud9 GC (self) + VCT Americas & Game Changers opponents
    "79,3429,96,1079,81,97,337,1611,281,52324,55261,55796"
)


def cmd_build(teams: list[str], out: str, cache: str, workers: int) -> int:
    """Build the aggregates for the given team IDs. Output is binned counts and text only."""
    from pipeline.build import build

    data_dir = resolve_data_dir()
    out_dir = (PROJECT_ROOT / out) if not Path(out).is_absolute() else Path(out)
    cache_dir = PROJECT_ROOT / cache
    thresholds = load_thresholds()
    classes = load_ability_classes()
    report = build(
        data_dir,
        out_dir,
        cache_dir,
        teams,
        thresholds,
        classes,
        workers=workers,
    )
    print(
        f"wrote aggregates for {len(teams)} teams to {out_dir.relative_to(PROJECT_ROOT)}"
        if out_dir.is_relative_to(PROJECT_ROOT)
        else f"wrote aggregates to {out_dir}"
    )
    print(
        f"series: pass 1 {report.series_pass1} computed + {report.cached_pass1} cached; "
        f"pass 2 {report.series_pass2} computed + {report.cached_pass2} cached"
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pipeline.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    smoke = sub.add_parser("smoke", help="stream one series and print counts")
    smoke.add_argument("series_id", nargs="?", default="2748743")
    rounds = sub.add_parser("rounds", help="derive rounds for one series and check the score")
    rounds.add_argument("series_id")
    abc = sub.add_parser("ability-check", help="profile ability slugs for the class config")
    abc.add_argument("--sample", type=int, default=60)
    val = sub.add_parser("validate", help="round/score check on a sample of series")
    val.add_argument("--sample", type=int, default=10)
    build = sub.add_parser("build", help="build aggregate JSON for teams (resumable)")
    build.add_argument("--teams", default=DEMO_TEAMS, help="comma-separated team IDs")
    build.add_argument("--out", default="scratch/aggregates")
    build.add_argument("--cache", default="cache")
    build.add_argument("--workers", type=int, default=8)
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
    if args.command == "build":
        return cmd_build(
            [x for x in args.teams.split(",") if x], args.out, args.cache, args.workers
        )
    if args.command == "ability-check":
        return cmd_ability_check(args.sample)
    if args.command == "validate":
        return cmd_validate(args.sample)
    if args.command == "heatmap":
        out = args.out or f"heatmap_{args.team}_{args.map_name}_{args.side or 'both'}.json"
        return cmd_heatmap(args.team, args.map_name.lower(), args.side, args.bins, out)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
