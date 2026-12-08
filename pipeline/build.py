"""One-command aggregate build: pass 1 (maps), pass 2 (subject teams), merge, export.

Every per-series result is cached under `cache/` (gitignored) so an interrupted or repeated build
resumes. The export writes JSON to `out_dir` (default scratch/aggregates, gitignored until the
organizers answer open question 2 about publishing binned data).
"""

from __future__ import annotations

import json
import time
from collections import defaultdict
from collections.abc import Iterable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pipeline.aggregate import (
    CODE_VERSION,
    artifact_digest,
    cache_key,
    merge_series,
    new_team,
    process_series,
    rate_identity_errors,
)
from pipeline.config import Thresholds
from pipeline.index import GameRow, load_val_games
from pipeline.io import feed_path
from pipeline.mapdata import (
    MapArtifacts,
    build_artifacts,
    save_artifacts,
    scan_series,
    serialize_artifact,
)
from pipeline.rates import BY_RATE_KEYS, EXCL_1HZ, RATES
from pipeline.stats import is_low_sample, share, wilson_interval

SELF_TEAMS = {"79": "Cloud9", "3429": "Cloud9 GC"}
SIDES = ("attacker", "defender")


def _pass1_task(args: tuple[str, str, frozenset[str], int]) -> dict[str, Any]:
    data_dir, series_id, valid_ids, bins = args
    return scan_series(Path(data_dir), series_id, set(valid_ids), bins)


def _pass2_task(args: tuple[Any, ...]) -> dict[str, Any]:
    data_dir, series_id, classes, thresholds, artifacts, teams, valid_ids, game_info = args
    return process_series(
        Path(data_dir),
        series_id,
        classes,
        thresholds,
        artifacts,
        teams,
        valid_ids,
        game_info,
    )


@dataclass
class BuildReport:
    series_pass1: int = 0
    series_pass2: int = 0
    cached_pass1: int = 0
    cached_pass2: int = 0
    seconds_pass1: float = 0.0
    seconds_pass2: float = 0.0
    teams: list[str] | None = None


def _read_cache(path: Path) -> dict[str, Any] | None:
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return None


def _write_cache(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload), encoding="utf-8")
    tmp.replace(path)


def _run(tasks: list[Any], fn: Any, workers: int) -> Iterable[Any]:
    if workers <= 1:
        for task in tasks:
            yield fn(task)
        return
    with ProcessPoolExecutor(max_workers=workers) as pool:
        yield from pool.map(fn, tasks, chunksize=2)


def build(
    data_dir: Path,
    out_dir: Path,
    cache_dir: Path,
    teams: list[str],
    thresholds: Thresholds,
    classes: dict[str, str],
    workers: int = 1,
    log: Any = print,
) -> BuildReport:
    """Run both passes for the given subject team IDs and export JSON to `out_dir`."""
    report = BuildReport(teams=teams)
    games = load_val_games(data_dir)
    valid_games = [g for g in games if g.session_valid]
    valid_ids = frozenset(g.game_id for g in valid_games)
    game_info = {g.game_id: (g.patch, g.started_at) for g in valid_games}
    names = _team_names(games)
    series_all = sorted(
        {g.series_id for g in games if feed_path(data_dir, g.series_id).exists()}, key=int
    )

    # ---- pass 1: silhouettes and plants, all series ---------------------------------------
    bins = thresholds.silhouette_bins
    pass1_dir = cache_dir / f"pass1_bins{bins}"
    scans: list[dict[str, Any]] = []
    todo: list[str] = []
    for sid in series_all:
        cached = _read_cache(pass1_dir / f"{sid}.json")
        if cached is None:
            todo.append(sid)
        else:
            scans.append(cached)
            report.cached_pass1 += 1
    started = time.perf_counter()
    tasks = [(str(data_dir), sid, valid_ids, bins) for sid in todo]
    for sid, scan in zip(todo, _run(tasks, _pass1_task, workers), strict=True):
        _write_cache(pass1_dir / f"{sid}.json", scan)
        scans.append(scan)
        report.series_pass1 += 1
    report.seconds_pass1 = time.perf_counter() - started
    log(
        f"pass 1: {report.series_pass1} scanned, {report.cached_pass1} from cache, "
        f"{report.seconds_pass1:.1f}s"
    )

    artifacts = build_artifacts(scans, thresholds)
    save_artifacts(out_dir / "maps.json", artifacts, thresholds)
    digest = artifact_digest(artifacts)

    # ---- pass 2: subject teams --------------------------------------------------------------
    subject = frozenset(teams)
    team_series = sorted(
        {g.series_id for g in valid_games if g.team1_id in subject or g.team2_id in subject},
        key=int,
    )
    key = cache_key(thresholds, teams, digest)
    pass2_dir = cache_dir / f"pass2_{key}"
    partials: list[dict[str, Any]] = []
    todo2: list[str] = []
    for sid in team_series:
        cached = _read_cache(pass2_dir / f"{sid}.json")
        if cached is None:
            todo2.append(sid)
        else:
            partials.append(cached)
            report.cached_pass2 += 1
    started = time.perf_counter()
    tasks2 = [
        (str(data_dir), sid, classes, thresholds, artifacts, subject, valid_ids, game_info)
        for sid in todo2
    ]
    for sid, partial in zip(todo2, _run(tasks2, _pass2_task, workers), strict=True):
        _write_cache(pass2_dir / f"{sid}.json", partial)
        partials.append(partial)
        report.series_pass2 += 1
    report.seconds_pass2 = time.perf_counter() - started
    log(
        f"pass 2: {len(team_series)} series for {len(teams)} teams, "
        f"{report.series_pass2} computed, {report.cached_pass2} from cache, "
        f"{report.seconds_pass2:.1f}s"
    )

    merged = merge_series(partials)
    _log_rates(merged, log)
    errors = rate_identity_errors(merged)
    for team in sorted(errors):
        log(f"identity {team}: {'PASS' if not errors[team] else 'FAIL'}")
    failed = {team: found[:3] for team, found in errors.items() if found}
    if failed:
        raise RuntimeError(f"rate identity failed, nothing exported. First errors: {failed}")
    export(out_dir, merged, artifacts, thresholds, names, teams, key)
    return report


def _log_rates(merged: dict[str, Any], log: Any) -> None:
    series_by_rate = {r: 0 for r in RATES}
    for rate in merged["series_rates"].values():
        series_by_rate[rate] += 1
    log(
        f"series by rate: {series_by_rate}; mixed casts: {merged['mixed_casts']} "
        f"(over {len(merged['series_rates'])} series)"
    )


def _team_names(games: list[GameRow]) -> dict[str, str]:
    names: dict[str, str] = {}
    for g in games:
        names.setdefault(g.team1_id, g.team1_name)
        names.setdefault(g.team2_id, g.team2_name)
    return names


def _sparse(grid: dict[str, int]) -> list[list[int]]:
    return sorted(([int(cell), n] for cell, n in grid.items()), key=lambda c: c[0])


def export(
    out_dir: Path,
    merged: dict[str, Any],
    artifacts: dict[str, MapArtifacts],
    thresholds: Thresholds,
    names: dict[str, str],
    teams: list[str],
    cache_key_value: str,
) -> None:
    """Write one JSON per team plus an index. Binned counts with denominators and Wilson bounds."""
    teams_dir = out_dir / "teams"
    teams_dir.mkdir(parents=True, exist_ok=True)
    index: dict[str, Any] = {
        "code_version": CODE_VERSION,
        "cache_key": cache_key_value,
        "thresholds": thresholds.__dict__,
        "maps_file": "maps.json",
        "maps_dir": "maps",
        "maps_meta_file": "maps_meta.json",
        "landing_file": "landing.json",
        "teams": [],
    }
    exported_payloads: dict[str, dict[str, Any]] = {}
    for team in teams:
        data = merged["teams"].get(team)
        if data is None:
            continue
        payload = export_team(
            team,
            names.get(team, team),
            data,
            merged,
            thresholds,
            rates=merged["rates"].get(team),
        )
        exported_payloads[team] = payload
        path = teams_dir / f"{team}.json"
        path.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
        coverage = payload["coverage"]
        # Summary for the scout list, so it needs no team file. Maps ranked by complete rounds.
        ranked_maps = sorted(
            payload["maps"], key=lambda m: -sum(payload["maps"][m]["rounds"].values())
        )
        index["teams"].append(
            {
                "team_id": team,
                "name": payload["name"],
                "mode": payload["mode"],
                "file": f"teams/{team}.json",
                "rounds": coverage["rounds"],
                "series": coverage["series"],
                "games": coverage["games"],
                "casts": coverage["casts"],
                "casts_1hz": coverage["casts_by_rate"]["1hz"],
                "low_rate_share": coverage["low_rate_share"],
                "maps": ranked_maps,
                "started_min": coverage["started_min"],
                "started_max": coverage["started_max"],
            }
        )
    (out_dir / "index.json").write_text(json.dumps(index, indent=1), encoding="utf-8")
    write_landing_summary(out_dir / "landing.json", exported_payloads, artifacts, thresholds)


def write_landing_summary(
    path: Path,
    exported_payloads: dict[str, dict[str, Any]],
    artifacts: dict[str, MapArtifacts],
    thresholds: Thresholds,
    *,
    hero_team: str = "52324",
    hero_map: str = "haven",
    mirror_team: str = "79",
    mirror_map: str = "lotus",
) -> None:
    """Write a lightweight `landing.json` containing only the hero and mirror snippets."""
    hero_payload = exported_payloads.get(hero_team)
    hero_body = hero_payload["maps"].get(hero_map) if hero_payload else None
    hero_1hz = (
        hero_payload.get("by_rate", {}).get("1hz", {}).get("maps", {}).get(hero_map)
        if hero_payload
        else None
    )
    hero_geo = artifacts.get(hero_map)

    mirror_payload = exported_payloads.get(mirror_team)
    mirror_body = mirror_payload["maps"].get(mirror_map) if mirror_payload else None
    mirror_top = None
    if mirror_body:
        candidates = [
            row
            for row in mirror_body.get("utility", [])
            if row.get("side") == "defender" and row.get("class") == "placeable"
        ]
        if candidates:
            mirror_top = max(candidates, key=lambda r: r.get("rounds_with", 0))

    landing = {
        "thresholds": thresholds.__dict__,
        "hero": (
            {
                "team_id": hero_team,
                "name": hero_payload["name"],
                "map": hero_map,
                "geo": serialize_artifact(hero_geo, thresholds, include_walkable=True),
                "body": hero_body,
                "one_hz_body": hero_1hz,
            }
            if hero_payload and hero_body and hero_geo
            else None
        ),
        "mirror": (
            {
                "team_id": mirror_team,
                "name": mirror_payload["name"],
                "map": mirror_map,
                "top": mirror_top,
            }
            if mirror_payload
            else None
        ),
    }
    path.write_text(json.dumps(landing, separators=(",", ":")), encoding="utf-8")


def export_team(
    team: str,
    name: str,
    data: dict[str, Any],
    merged: dict[str, Any],
    thresholds: Thresholds,
    rates: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Shape one team's merged counts into the JSON the web app reads.

    `data` holds the all-rate totals. `rates` holds the subsets from merge_series, keyed "1hz",
    "5hz", "unknown" and "excl_1hz". A missing subset counts as empty.
    """
    z = thresholds.wilson_z
    low_n = thresholds.low_sample_rounds
    subsets = {key: (rates or {}).get(key) or new_team() for key in (*RATES, EXCL_1HZ)}
    casts_total = data.get("casts_total", 0)
    low_rate = data.get("low_rate_casts", 0)
    low_lo, low_hi = wilson_interval(low_rate, casts_total, z)

    team_rounds = sum(data["rounds"].values())  # one count per round this team played
    patches = sorted(p for p in data.get("patch_games", {}) if p)
    return {
        "team_id": team,
        "name": name,
        "mode": "self" if team in SELF_TEAMS else "opponent",
        "coverage": {
            "series": data.get("series", 0),
            "games": len(data.get("games", {})),
            "rounds": team_rounds,
            "casts": casts_total,
            "low_rate_casts": low_rate,
            "low_rate_share": share(low_rate, casts_total),
            "low_rate_wilson": [round(low_lo, 4), round(low_hi, 4)],
            "series_by_rate": {r: subsets[r].get("series", 0) for r in RATES},
            "rounds_by_rate": {r: sum(subsets[r]["rounds"].values()) for r in RATES},
            "casts_by_rate": _casts_by_rate(data),
            "patches": patches,
            "started_min": data.get("started_min"),
            "started_max": data.get("started_max"),
            "note": "Rounds count each complete round once per team on its side. Low-rate casts "
            "come from 1 Hz movement samples (VCT Americas 2025).",
        },
        "maps": build_maps(data, z, low_n),
        "by_rate": {key: {"maps": build_maps(subsets[key], z, low_n)} for key in BY_RATE_KEYS},
    }


def _casts_by_rate(data: dict[str, Any]) -> dict[str, int]:
    """Team casts by each cast's own rate, summed over maps and sides."""
    counts = dict.fromkeys(RATES, 0)
    for key, n in data.get("casts_by_rate", {}).items():
        counts[key.rsplit("|", 1)[1]] += n
    return counts


def _rate_counts(data: dict[str, Any], map_names: set[str]) -> dict[str, dict[str, Any]]:
    """Per map: casts by the cast's own rate, casts by side, and rounds by side and series rate.

    Every rate key is always present (0 when empty), so the rates of one map add up to its total.
    """

    def zero_rates() -> dict[str, int]:
        return dict.fromkeys(RATES, 0)

    casts: dict[str, dict[str, int]] = defaultdict(zero_rates)
    casts_side: dict[str, dict[str, dict[str, int]]] = defaultdict(lambda: defaultdict(zero_rates))
    rounds: dict[str, dict[str, dict[str, int]]] = defaultdict(lambda: defaultdict(zero_rates))
    for key, n in data.get("casts_by_rate", {}).items():
        map_name, side, rate = key.split("|")
        casts[map_name][rate] += n
        casts_side[map_name][side][rate] += n
        map_names.add(map_name)
    for key, n in data.get("rounds_by_rate", {}).items():
        map_name, side, rate = key.split("|")
        rounds[map_name][side][rate] += n
        map_names.add(map_name)

    out: dict[str, dict[str, Any]] = {}
    for map_name in sorted(map_names):
        sides = sorted(set(SIDES) | set(casts_side[map_name]) | set(rounds[map_name]))
        out[map_name] = {
            "casts": dict(casts[map_name]),
            "casts_by_side": {side: dict(casts_side[map_name][side]) for side in sides},
            "rounds": {side: dict(rounds[map_name][side]) for side in sides},
        }
    return out


def build_maps(data: dict[str, Any], z: float, low_n: int) -> dict[str, Any]:
    """Per-map blocks from one set of counts.

    The all-rate maps and each rate subset are built here, so they always have the same keys.
    """
    maps: dict[str, Any] = {}

    def map_block(map_name: str) -> dict[str, Any]:
        return maps.setdefault(
            map_name,
            {
                "rounds": {},
                "utility": [],
                "utility_by_class": [],
                "grids": {},
                "landing_estimate": {},
                "operator": {},
                "hold_grids": {},
                "hold_mode": {},
            },
        )

    for key, n in data["rounds"].items():
        map_name, side = key.split("|")
        map_block(map_name)["rounds"][side] = n

    for key, n in data["casts"].items():
        block = map_block(key.split("|")[0])
        block["casts"] = block.get("casts", 0) + n

    casts_by_base: dict[str, int] = {}
    for key, n in data["casts"].items():
        parts = key.split("|")
        base = "|".join(parts[:4])
        casts_by_base[base] = casts_by_base.get(base, 0) + n

    for key, with_n in data["rounds_with"].items():
        map_name, side, agent, cls = key.split("|")
        available = data["rounds"].get(f"{map_name}|{side}", 0)
        lo, hi = wilson_interval(with_n, available, z)
        map_block(map_name)["utility"].append(
            {
                "side": side,
                "agent": agent,
                "class": cls,
                "rounds_with": with_n,
                "rounds_available": available,
                "share": share(with_n, available),
                "wilson": [round(lo, 4), round(hi, 4)],
                "low_sample": is_low_sample(available, low_n),
                "casts": casts_by_base.get(key, 0),
                "landing_estimates": data["landing_total"].get(key, 0),
                "landing_clipped": data["landing_clipped"].get(key, 0),
            }
        )
    for key, with_n in data["rounds_with_class"].items():
        map_name, side, cls = key.split("|")
        available = data["rounds"].get(f"{map_name}|{side}", 0)
        lo, hi = wilson_interval(with_n, available, z)
        map_block(map_name)["utility_by_class"].append(
            {
                "side": side,
                "class": cls,
                "rounds_with": with_n,
                "rounds_available": available,
                "share": share(with_n, available),
                "wilson": [round(lo, 4), round(hi, 4)],
                "low_sample": is_low_sample(available, low_n),
            }
        )

    for key, grid in data["grid"].items():
        map_name, rest = key.split("|", 1)
        map_block(map_name)["grids"][rest] = _sparse(grid)
    for key, grid in data["landing"].items():
        map_name, rest = key.split("|", 1)
        map_block(map_name)["landing_estimate"][rest] = _sparse(grid)

    for key, bought in data["op_bought"].items():
        map_name, side = key.split("|")
        rounds_n = data["rounds"].get(key, 0)
        lo, hi = wilson_interval(bought, rounds_n, z)
        holders = [
            {"player": parts[2], "agent": parts[3], "rounds": n}
            for k, n in data["op_holder"].items()
            for parts in [k.split("|")]
            if parts[0] == map_name and parts[1] == side
        ]
        handoff_targets = [
            {"player": parts[2], "agent": parts[3], "count": n}
            for k, n in data.get("op_handoff_target", {}).items()
            for parts in [k.split("|")]
            if parts[0] == map_name and parts[1] == side
        ]
        map_block(map_name)["operator"].setdefault(side, {}).update(
            {
                "rounds": rounds_n,
                "bought": bought,
                "buy_rate": share(bought, rounds_n),
                "wilson": [round(lo, 4), round(hi, 4)],
                "low_sample": is_low_sample(rounds_n, low_n),
                "handoffs_in_round": data["op_handoff_round"].get(key, 0),
                "handoffs_between_rounds": data["op_handoff_between"].get(key, 0),
                "holders": sorted(holders, key=lambda h: -h["rounds"]),
                "handoff_targets": sorted(handoff_targets, key=lambda h: -h["count"]),
            }
        )
    for key, grid in data["hold_grid"].items():
        map_name, rest = key.split("|", 1)
        map_block(map_name)["hold_grids"][rest] = _sparse(grid)
    for key, n in data["hold_mode"].items():
        map_name, window, mode = key.split("|")
        block = map_block(map_name)["hold_mode"].setdefault(window, {"forward": 0, "passive": 0})
        block[mode] = n
    for block in maps.values():
        for counts in block["hold_mode"].values():
            total = counts["forward"] + counts["passive"]
            lo, hi = wilson_interval(counts["forward"], total, z)
            counts.update(
                {
                    "samples": total,
                    "share_forward": share(counts["forward"], total),
                    "wilson_forward": [round(lo, 4), round(hi, 4)],
                    "low_sample": is_low_sample(total, low_n),
                }
            )

    for map_name, rate_counts in _rate_counts(data, set(maps)).items():
        map_block(map_name)["rate_counts"] = rate_counts
    return maps
