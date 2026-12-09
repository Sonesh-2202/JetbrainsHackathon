"""One-command aggregate build: pass 1 (maps), pass 2 (subject teams), merge, export.

Every per-series result is cached under `cache/` (gitignored) so an interrupted or repeated build
resumes. The export writes JSON to `out_dir` (default scratch/aggregates, gitignored until the
organizers answer open question 2 about publishing binned data).
"""

from __future__ import annotations

import json
import math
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
from pipeline.config import Thresholds, load_callouts
from pipeline.index import GameRow, load_val_games, load_val_players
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
from pipeline.utility import load_semi_placeables

SELF_TEAMS = {"79": "Cloud9", "3429": "Cloud9 GC"}
SIDES = ("attacker", "defender")


def _pass1_task(args: tuple[str, str, frozenset[str], int]) -> dict[str, Any]:
    data_dir, series_id, valid_ids, bins = args
    return scan_series(Path(data_dir), series_id, set(valid_ids), bins)


def _pass2_task(args: tuple[Any, ...]) -> dict[str, Any]:
    data_dir, series_id, classes, thresholds, artifacts, teams, valid_ids, game_info, gnums = args
    return process_series(
        Path(data_dir),
        series_id,
        classes,
        thresholds,
        artifacts,
        teams,
        valid_ids,
        game_info,
        game_numbers=gnums,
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
    game_numbers = {g.game_id: g.game_number for g in valid_games}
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
    callouts = load_callouts()
    save_artifacts(out_dir / "maps.json", artifacts, thresholds, callouts=callouts)
    digest = artifact_digest(artifacts)
    csv_players = load_val_players(data_dir)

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
        (
            str(data_dir),
            sid,
            classes,
            thresholds,
            artifacts,
            subject,
            valid_ids,
            game_info,
            game_numbers,
        )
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
    export(
        out_dir,
        merged,
        artifacts,
        thresholds,
        names,
        teams,
        key,
        player_names=csv_players,
        callouts=callouts,
    )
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
    *,
    player_names: dict[str, str] | None = None,
    callouts: dict[str, dict[str, str]] | None = None,
) -> None:
    """Write one JSON per team plus an index. Binned counts with denominators and Wilson bounds."""
    teams_dir = out_dir / "teams"
    teams_dir.mkdir(parents=True, exist_ok=True)
    semi_placeable = load_semi_placeables()
    index: dict[str, Any] = {
        "code_version": CODE_VERSION,
        "cache_key": cache_key_value,
        "thresholds": thresholds.__dict__,
        "semi_placeable": list(semi_placeable),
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
            player_names=player_names,
            semi_placeable=frozenset(semi_placeable),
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
    write_landing_summary(
        out_dir / "landing.json",
        exported_payloads,
        artifacts,
        thresholds,
        callouts=callouts,
    )


def _slim_landing_body(body: dict[str, Any] | None) -> dict[str, Any] | None:
    if body is None:
        return None
    return {
        "rounds": body.get("rounds", {}),
        "casts": body.get("casts", 0),
        "utility": body.get("utility", []),
        "utility_by_class": body.get("utility_by_class", []),
        "grids": {
            k: v
            for k, v in body.get("grids", {}).items()
            if "|placeable|" in k and k.startswith("defender|")
        },
        "landing_estimate": {},
        "operator": {},
        "hold_grids": {},
        "hold_mode": {},
        "rate_counts": body.get("rate_counts", {}),
    }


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
    callouts: dict[str, dict[str, str]] | None = None,
) -> None:
    """Write a lightweight `landing.json` containing only the hero and mirror snippets."""
    hero_payload = exported_payloads.get(hero_team)
    hero_body = _slim_landing_body(hero_payload["maps"].get(hero_map)) if hero_payload else None
    hero_1hz = _slim_landing_body(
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
                "geo": serialize_artifact(
                    hero_geo,
                    thresholds,
                    include_walkable=True,
                    callouts=(callouts or {}).get(hero_map.lower()),
                ),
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


def _hist_percentile(hist: dict[str, int], q: float) -> int | None:
    total = sum(hist.values())
    if total <= 0:
        return None
    target = max(1, math.ceil(q * total))
    acc = 0
    for sec in sorted(int(k) for k in hist):
        acc += hist[str(sec)]
        if acc >= target:
            return sec
    return None


def _referenced_players(data: dict[str, Any]) -> set[str]:
    pids: set[str] = set()
    for key in data.get("op_holder", {}):
        parts = key.split("|")
        if len(parts) >= 3:
            pids.add(parts[2])
    for key in data.get("op_handoff_target", {}):
        parts = key.split("|")
        if len(parts) >= 3:
            pids.add(parts[2])
    for key in data.get("rounds_with_player", {}):
        parts = key.split("|")
        if len(parts) >= 3:
            pids.add(parts[2])
    return pids


def export_team(
    team: str,
    name: str,
    data: dict[str, Any],
    merged: dict[str, Any],
    thresholds: Thresholds,
    rates: dict[str, dict[str, Any]] | None = None,
    *,
    player_names: dict[str, str] | None = None,
    semi_placeable: frozenset[str] = frozenset(),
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

    feed_names = data.get("player_names") or {}
    csv_names = player_names or {}
    players = {
        pid: csv_names.get(pid) or feed_names.get(pid) or pid
        for pid in sorted(_referenced_players(data))
        if pid != "unknown"
    }

    team_rounds = sum(data["rounds"].values())  # one count per round this team played
    patches = sorted(p for p in data.get("patch_games", {}) if p)
    return {
        "team_id": team,
        "name": name,
        "mode": "self" if team in SELF_TEAMS else "opponent",
        "players": players,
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
        "maps": build_maps(
            data,
            z,
            low_n,
            semi_placeable=semi_placeable,
            include_round_refs=thresholds.include_round_refs,
            max_round_refs=thresholds.max_round_refs,
        ),
        "by_rate": {
            key: {
                "maps": build_maps(
                    subsets[key],
                    z,
                    low_n,
                    semi_placeable=semi_placeable,
                    include_round_refs=thresholds.include_round_refs,
                    max_round_refs=thresholds.max_round_refs,
                )
            }
            for key in BY_RATE_KEYS
        },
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


def build_maps(
    data: dict[str, Any],
    z: float,
    low_n: int,
    *,
    semi_placeable: frozenset[str] = frozenset(),
    include_round_refs: bool = False,
    max_round_refs: int = 12,
) -> dict[str, Any]:
    """Per-map blocks from one set of counts.

    The all-rate maps and each rate subset are built here, so they always have the same keys.
    """
    maps: dict[str, Any] = {}

    def map_block(map_name: str) -> dict[str, Any]:
        block = {
            "rounds": {},
            "utility": [],
            "utility_by_class": [],
            "utility_by_slug": [],
            "utility_by_player": [],
            "grids": {},
            "slug_grids": {},
            "player_grids": {},
            "landing_estimate": {},
            "timing_stats": {},
            "economy": {},
            "plant_sites": [],
            "patches": {},
            "operator": {},
            "operator_impact": {},
            "hold_grids": {},
            "hold_mode": {},
            "hold_by_site": {},
        }
        if include_round_refs:
            block["round_refs"] = {}
        return maps.setdefault(map_name, block)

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
    for key, with_n in data.get("rounds_with_slug", {}).items():
        map_name, side, agent, cls, slug = key.split("|")
        available = data["rounds"].get(f"{map_name}|{side}", 0)
        lo, hi = wilson_interval(with_n, available, z)
        map_block(map_name)["utility_by_slug"].append(
            {
                "side": side,
                "agent": agent,
                "class": cls,
                "slug": slug,
                "semi_placeable": slug in semi_placeable,
                "rounds_with": with_n,
                "rounds_available": available,
                "share": share(with_n, available),
                "wilson": [round(lo, 4), round(hi, 4)],
                "low_sample": is_low_sample(available, low_n),
                "casts": data.get("casts_slug", {}).get(key, 0),
            }
        )
    for key, with_n in data.get("rounds_with_player", {}).items():
        map_name, side, player_id, agent, cls = key.split("|")
        available = data["rounds"].get(f"{map_name}|{side}", 0)
        lo, hi = wilson_interval(with_n, available, z)
        map_block(map_name)["utility_by_player"].append(
            {
                "side": side,
                "player": player_id,
                "agent": agent,
                "class": cls,
                "rounds_with": with_n,
                "rounds_available": available,
                "share": share(with_n, available),
                "wilson": [round(lo, 4), round(hi, 4)],
                "low_sample": is_low_sample(available, low_n),
                "casts": data.get("casts_player", {}).get(key, 0),
            }
        )

    for key, grid in data["grid"].items():
        map_name, rest = key.split("|", 1)
        map_block(map_name)["grids"][rest] = _sparse(grid)
    for key, grid in data.get("slug_grid", {}).items():
        map_name, rest = key.split("|", 1)
        map_block(map_name)["slug_grids"][rest] = _sparse(grid)
    for key, grid in data.get("player_grid", {}).items():
        map_name, rest = key.split("|", 1)
        map_block(map_name)["player_grids"][rest] = _sparse(grid)
    for key, grid in data["landing"].items():
        map_name, rest = key.split("|", 1)
        map_block(map_name)["landing_estimate"][rest] = _sparse(grid)

    for key, hist in data.get("timing_hist", {}).items():
        map_name, side, cls = key.split("|")
        total = sum(hist.values())
        pre = sum(n for sec, n in hist.items() if int(sec) < 0)
        map_block(map_name)["timing_stats"][f"{side}|{cls}"] = {
            "casts": total,
            "p25": _hist_percentile(hist, 0.25),
            "median": _hist_percentile(hist, 0.50),
            "p75": _hist_percentile(hist, 0.75),
            "pre_round": pre,
            "pre_round_share": share(pre, total),
        }

    for key, r_count in data.get("econ_rounds", {}).items():
        map_name, side, tier = key.split("|")
        wins = data.get("econ_wins", {}).get(key, 0)
        op_b = data.get("econ_op_bought", {}).get(key, 0)
        econ_side = map_block(map_name)["economy"].setdefault(side, {})
        econ_side[tier] = {
            "rounds": r_count,
            "wins": wins,
            "win_rate": share(wins, r_count),
            "op_bought": op_b,
            "op_rate": share(op_b, r_count),
        }

    plant_by_map: dict[str, dict[str, int]] = defaultdict(dict)
    for key, n in data.get("plant_sites", {}).items():
        map_name, site_id = key.split("|")
        plant_by_map[map_name][site_id] = n
    for map_name, sites in plant_by_map.items():
        total_plants = sum(sites.values())
        block = map_block(map_name)
        for site_id, n in sorted(sites.items()):
            wins = data.get("plant_site_wins", {}).get(f"{map_name}|{site_id}", 0)
            block["plant_sites"].append(
                {
                    "site": site_id,
                    "plants": n,
                    "share": share(n, total_plants),
                    "wins": wins,
                    "win_rate": share(wins, n),
                }
            )

    def _new_patch_block() -> dict[str, Any]:
        return {
            "rounds": {},
            "op_bought": {},
            "class_rounds": {},
            "utility": [],
            "grids": {},
        }

    for key, n in data.get("patch_rounds", {}).items():
        map_name, patch, side = key.split("|")
        p_block = map_block(map_name)["patches"].setdefault(patch, _new_patch_block())
        p_block["rounds"][side] = n
    for key, n in data.get("patch_op_bought", {}).items():
        map_name, patch, side = key.split("|")
        p_block = map_block(map_name)["patches"].setdefault(patch, _new_patch_block())
        p_block["op_bought"][side] = n
    for key, n in data.get("patch_class_rounds", {}).items():
        map_name, patch, side, cls = key.split("|")
        p_block = map_block(map_name)["patches"].setdefault(patch, _new_patch_block())
        p_block["class_rounds"][f"{side}|{cls}"] = n
    for key, with_n in data.get("patch_utility_rounds", {}).items():
        map_name, patch, side, agent, cls = key.split("|")
        p_block = map_block(map_name)["patches"].setdefault(patch, _new_patch_block())
        available = data.get("patch_rounds", {}).get(f"{map_name}|{patch}|{side}", 0)
        lo, hi = wilson_interval(with_n, available, z)
        p_block["utility"].append(
            {
                "side": side,
                "agent": agent,
                "class": cls,
                "rounds_with": with_n,
                "rounds_available": available,
                "share": share(with_n, available),
                "wilson": [round(lo, 4), round(hi, 4)],
                "low_sample": is_low_sample(available, low_n),
                "casts": data.get("patch_casts", {}).get(key, 0),
            }
        )
    for key, grid in data.get("patch_grid", {}).items():
        map_name, patch, rest = key.split("|", 2)
        p_block = map_block(map_name)["patches"].setdefault(patch, _new_patch_block())
        p_block["grids"][rest] = _sparse(grid)

    op_win_data = data.get("op_win", {})
    for key in data["rounds"]:
        map_name, side = key.split("|")
        w_won = op_win_data.get(f"{key}|with_op|won", 0)
        w_lost = op_win_data.get(f"{key}|with_op|lost", 0)
        wo_won = op_win_data.get(f"{key}|without_op|won", 0)
        wo_lost = op_win_data.get(f"{key}|without_op|lost", 0)
        w_tot = w_won + w_lost
        wo_tot = wo_won + wo_lost
        if w_tot > 0 or wo_tot > 0:
            w_lo, w_hi = wilson_interval(w_won, w_tot, z)
            wo_lo, wo_hi = wilson_interval(wo_won, wo_tot, z)
            map_block(map_name)["operator_impact"][side] = {
                "with_op_rounds": w_tot,
                "with_op_wins": w_won,
                "with_op_win_rate": share(w_won, w_tot),
                "with_op_wilson": [round(w_lo, 4), round(w_hi, 4)],
                "without_op_rounds": wo_tot,
                "without_op_wins": wo_won,
                "without_op_win_rate": share(wo_won, wo_tot),
                "without_op_wilson": [round(wo_lo, 4), round(wo_hi, 4)],
            }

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
    for key, n in data.get("hold_site_mode", {}).items():
        map_name, site_id, mode = key.split("|")
        s_block = map_block(map_name)["hold_by_site"].setdefault(
            site_id, {"forward": 0, "passive": 0}
        )
        s_block[mode] = n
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
        for counts in block["hold_by_site"].values():
            total = counts["forward"] + counts["passive"]
            counts.update(
                {
                    "samples": total,
                    "share_forward": share(counts["forward"], total),
                }
            )

    for map_name, rate_counts in _rate_counts(data, set(maps)).items():
        map_block(map_name)["rate_counts"] = rate_counts
    if include_round_refs:
        for key, refs in data.get("round_refs", {}).items():
            map_name, rest = key.split("|", 1)
            unique = {
                (str(r["series_id"]), int(r["game_number"]), int(r["round_number"])) for r in refs
            }
            ordered = sorted(unique, key=lambda x: (int(x[0]), x[1], x[2]))[:max_round_refs]
            if ordered:
                map_block(map_name).setdefault("round_refs", {})[rest] = [
                    {"series_id": sid, "game_number": gnum, "round_number": rnum}
                    for sid, gnum, rnum in ordered
                ]
    return maps
