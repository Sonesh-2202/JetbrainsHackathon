"""Pass 2: per-series aggregates for subject teams, then merge and export.

For one series this module:
1. analyzes rounds, replay and utility casts (pipeline.analyze);
2. streams the effective events once more for Operator possession, handoffs, hold positions
   and the agent of each player (from the `character` field in the feed state);
3. returns small count dictionaries. Nothing per event is kept.

Counts from different series add up, because each round belongs to exactly one series. Merging
is therefore plain summation, including the distinct-round counts.
"""

from __future__ import annotations

import hashlib
import json
import math
import statistics
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pipeline.analyze import analyze_series
from pipeline.config import Thresholds
from pipeline.geometry import cell_index, normalize, time_bucket
from pipeline.io import feed_path, read_jsonl_zst
from pipeline.landing import estimate_landing
from pipeline.mapdata import PLANT_EVENT, MapArtifacts
from pipeline.operator import OPERATOR_ITEM, OperatorTracker, classify_hold, holders_in_state
from pipeline.rates import (
    EXCL_1HZ,
    RATE_1HZ,
    RATE_5HZ,
    RATE_UNKNOWN,
    RATES,
    additivity_errors,
    mixed_count,
    series_rate,
)
from pipeline.replay import effective_events, game_id_of
from pipeline.rounds import Round, parse_time
from pipeline.utility import Cast

# phase4-2: detect mid-round Operator handoffs via includesFullState snapshots too.
CODE_VERSION = "phase4-2"
PARTIAL_KEYS = (
    "rounds",
    "rounds_by_rate",
    "games",
    "patch_games",
    "casts",
    "casts_by_rate",
    "rounds_with",
    "rounds_with_class",
    "grid",
    "landing",
    "landing_total",
    "landing_clipped",
    "op_bought",
    "op_handoff_round",
    "op_handoff_between",
    "op_handoff_target",
    "op_holder",
    "hold_grid",
    "hold_mode",
)


def new_team() -> dict[str, Any]:
    """An empty per-team count object with every key that partials and merges use."""
    return {key: {} for key in PARTIAL_KEYS} | {"low_rate_casts": 0, "casts_total": 0}


def _bump(bucket: dict[str, int], key: str, n: int = 1) -> None:
    bucket[key] = bucket.get(key, 0) + n


def _bump_cell(grids: dict[str, dict[str, int]], key: str, cell: int) -> None:
    grid = grids.setdefault(key, {})
    _bump(grid, str(cell))


def _round_number(round_id: str | None) -> int | None:
    if not round_id or "-" not in round_id:
        return None
    try:
        return int(round_id.split("-", 1)[1])
    except ValueError:
        return None


def _player_position(
    state: dict[str, Any], game_id: str, player_id: str
) -> tuple[float, float] | None:
    for game in state.get("games") or []:
        if game.get("id") != game_id:
            continue
        for team in game.get("teams") or []:
            for player in team.get("players") or []:
                if player.get("id") == player_id and player.get("position"):
                    pos = player["position"]
                    return float(pos["x"]), float(pos["y"])
    return None


@dataclass
class _Sample:
    game_id: str
    number: int
    team: str
    map_name: str
    side: str
    window: str
    u: float
    v: float


def process_series(
    data_dir: Path,
    series_id: str,
    classes: dict[str, str],
    thresholds: Thresholds,
    artifacts: dict[str, MapArtifacts],
    subject_teams: frozenset[str],
    valid_game_ids: set[str],
    game_info: dict[str, tuple[str, str]],
) -> dict[str, Any]:
    """Aggregate one series for the subject teams. Returns a JSON-able partial.

    `game_info` maps game ID to (patch, started_at) from meta/games.csv.
    """
    edges = thresholds.window_edges
    bins = thresholds.grid_bins
    analysis = analyze_series(data_dir, series_id, classes, valid_game_ids)
    rounds = analysis.rounds
    complete = [r for r in rounds if r.complete]
    round_by_key = {(r.game_id, r.number): r for r in rounds}
    feed = feed_path(data_dir, series_id)

    # The series rate uses every cast in the series, not only the subject teams' casts.
    threshold = thresholds.rate_threshold_ms
    gaps = [c.frame_gap_ms for c in analysis.casts if c.frame_gap_ms is not None]
    rate = series_rate(gaps, threshold)
    mixed = mixed_count(gaps, rate, threshold)
    gap_median = statistics.median(gaps) if gaps else None

    teams: dict[str, dict[str, Any]] = {t: new_team() for t in sorted(subject_teams)}
    # Round denominators: every complete round counts once for each subject team on its side.
    team_games: dict[str, set[str]] = defaultdict(set)
    for r in complete:
        for team, side in r.sides.items():
            if team in teams and r.map_name:
                key = f"{r.map_name}|{side}"
                _bump(teams[team]["rounds"], key)
                _bump(teams[team]["rounds_by_rate"], f"{key}|{rate}")
                team_games[team].add(r.game_id)
    for team, game_ids in team_games.items():
        data = teams[team]
        data["series"] = 1
        starts = []
        for game_id in game_ids:
            patch, started = game_info.get(game_id, ("", ""))
            _bump(data["games"], game_id)
            _bump(data["patch_games"], patch)
            if started:
                starts.append(started)
        if starts:
            data["started_min"] = min(starts)
            data["started_max"] = max(starts)

    # ---- pass over effective events: characters, Operator, plants, hold positions ----------
    characters: dict[str, str] = {}
    event_count = 0
    first_at: str | None = None
    tracker = OperatorTracker()
    active: Round | None = None
    prev_end: dict[tuple[str, str], str | None] = {}
    plant_site: dict[tuple[str, int], int] = {}
    op_holders: list[tuple[str, str, str, str, str]] = []  # team, map, side, player, game|round
    op_handoff_pickups: list[tuple[str, str, str, str]] = []  # team, map, side, player
    samples: list[_Sample] = []

    for envelope, event in effective_events(read_jsonl_zst(feed), analysis.plan):
        event_count += 1
        if first_at is None:
            first_at = envelope["occurredAt"]
        etype = event["type"]
        state = event.get("seriesState") or {}
        game_id = game_id_of(event)
        for game in state.get("games") or []:
            for team in game.get("teams") or []:
                for player in team.get("players") or []:
                    character = player.get("character")
                    if character and player.get("id") and player["id"] not in characters:
                        characters[player["id"]] = (
                            character.get("id") if isinstance(character, dict) else str(character)
                        )

        if etype == "round-started-freezetime":
            active = None
            continue

        if etype == "round-ended-freezetime":
            active = None
            number = _round_number((event.get("actor") or {}).get("id"))
            round_obj = round_by_key.get((game_id or "", number or -1))
            if round_obj is None or not round_obj.complete or not event.get("includesFullState"):
                continue
            holders = holders_in_state(state, round_obj.game_id)
            teams_in_round = list(round_obj.sides)
            start = tracker.start_round(holders, teams_in_round)
            active = round_obj
            map_name = round_obj.map_name or "?"
            for team in teams_in_round:
                side = round_obj.sides[team]
                key = f"{map_name}|{side}"
                previous = prev_end.get((round_obj.game_id, team))
                holder = start.get(team)
                if team in teams:
                    if holder is not None:
                        _bump(teams[team]["op_bought"], key)
                        op_holders.append((team, map_name, side, holder, round_obj.game_id))
                    if previous is not None and holder is not None and previous != holder:
                        _bump(teams[team]["op_handoff_between"], key)
            continue

        if active is not None and event.get("includesFullState") and game_id == active.game_id:
            live_holders = holders_in_state(state, active.game_id)
            for team, side in active.sides.items():
                team_holders = sorted(p for p, tid in live_holders.items() if tid == team)
                current = tracker.holder.get(team)
                if not team_holders:
                    if current is not None:
                        tracker.drop(team, current)
                elif current is not None and current not in team_holders:
                    new_holder = team_holders[0]
                    if tracker.pick_up(team, new_holder) and team in teams:
                        map_name = active.map_name or "?"
                        _bump(teams[team]["op_handoff_round"], f"{map_name}|{side}")
                        op_handoff_pickups.append((team, map_name, side, new_holder))

        if etype == "game-ended-round":
            number = _round_number((event.get("target") or {}).get("id"))
            round_obj = round_by_key.get((game_id or "", number or -1))
            if round_obj is not None and active is not None and active is round_obj:
                for team in round_obj.sides:
                    prev_end[(round_obj.game_id, team)] = tracker.holder.get(team)
                active = None
            continue

        target_id = (event.get("target") or {}).get("id")
        if etype in ("player-pickedUp-item", "player-dropped-item") and target_id == OPERATOR_ITEM:
            if active is not None:
                actor = event.get("actor") or {}
                team = (actor.get("state") or {}).get("teamId")
                player = actor.get("id")
                if team and player:
                    if etype == "player-pickedUp-item":
                        if tracker.pick_up(team, player) and team in teams:
                            side = active.sides.get(team, "?")
                            map_name = active.map_name or "?"
                            _bump(
                                teams[team]["op_handoff_round"],
                                f"{map_name}|{side}",
                            )
                            op_handoff_pickups.append((team, map_name, side, player))
                    else:
                        tracker.drop(team, player)
            continue

        if etype == PLANT_EVENT and active is not None and active.bounds is not None:
            actor_state = (event.get("actor") or {}).get("state") or {}
            pos = (actor_state.get("game") or {}).get("position")
            art = artifacts.get(active.map_name or "")
            if pos and art is not None and art.sites:
                u, v = normalize(float(pos["x"]), float(pos["y"]), active.bounds)
                nearest = min(
                    range(len(art.sites)),
                    key=lambda i: math.hypot(u - art.sites[i].u, v - art.sites[i].v),
                )
                plant_site.setdefault((active.game_id, active.number), nearest)

        if active is not None and active.live_start is not None and game_id == active.game_id:
            now = parse_time(envelope["occurredAt"])
            if now >= active.live_start and (active.end is None or now <= active.end):
                elapsed = (now - active.live_start).total_seconds()
                window = time_bucket(elapsed, edges)
                for team, side in active.sides.items():
                    holder = tracker.holder.get(team)
                    if holder is None:
                        continue
                    pos = _player_position(state, active.game_id, holder)
                    if pos is None or active.bounds is None:
                        continue
                    u, v = normalize(pos[0], pos[1], active.bounds)
                    samples.append(
                        _Sample(
                            game_id=active.game_id,
                            number=active.number,
                            team=team,
                            map_name=active.map_name or "?",
                            side=side,
                            window=window,
                            u=u,
                            v=v,
                        )
                    )

    # ---- Operator holders and handoff targets, now that characters are known ----------------
    for team, map_name, side, player, _game in op_holders:
        if team in teams:
            agent = characters.get(player, "unknown")
            _bump(teams[team]["op_holder"], f"{map_name}|{side}|{player}|{agent}")
    for team, map_name, side, player in op_handoff_pickups:
        if team in teams:
            agent = characters.get(player, "unknown")
            _bump(teams[team]["op_handoff_target"], f"{map_name}|{side}|{player}|{agent}")

    # ---- hold positions and forward/passive labels ----------------------------------------
    for s in samples:
        if s.team not in teams:
            continue
        cell = cell_index(s.u, s.v, bins)
        if cell is None:
            continue
        _bump_cell(teams[s.team]["hold_grid"], f"{s.map_name}|{s.side}|{s.window}", cell)
        if s.side != "defender":
            continue
        site_index = plant_site.get((s.game_id, s.number))
        art = artifacts.get(s.map_name)
        if site_index is None or art is None or not art.sites:
            continue
        center = art.sites[site_index]
        distance = math.hypot(s.u - center.u, s.v - center.v)
        mode = classify_hold(distance, thresholds.forward_max_distance)
        _bump(teams[s.team]["hold_mode"], f"{s.map_name}|{s.window}|{mode}")

    # ---- utility casts ---------------------------------------------------------------------
    rounds_seen: dict[tuple[str, str], set[tuple[str, int]]] = defaultdict(set)
    rounds_seen_class: dict[tuple[str, str], set[tuple[str, int]]] = defaultdict(set)
    for cast in analysis.casts:
        team = cast.team_id or ""
        if team not in teams or cast.map_name is None or cast.side is None:
            continue
        _emit_cast(
            cast,
            teams[team],
            characters,
            artifacts,
            thresholds,
            bins,
            edges,
            rounds_seen,
            rounds_seen_class,
            team,
            rate,
        )

    for (team, key), round_keys in rounds_seen.items():
        if team in teams:
            _bump(teams[team]["rounds_with"], key, len(round_keys))
    for (team, key), round_keys in rounds_seen_class.items():
        if team in teams:
            _bump(teams[team]["rounds_with_class"], key, len(round_keys))

    coverage_games = sorted({r.game_id for r in rounds})
    return {
        "series_id": series_id,
        "games": coverage_games,
        "game_patches": sorted(
            {game_info[g][0] for g in coverage_games if game_info.get(g, ("", ""))[0]}
        ),
        "rounds": len(complete),
        "events": event_count,
        "first_at": first_at,
        "casts_joined": analysis.join.kept,
        "series_rate": rate,
        "gap_median_ms": gap_median,
        "casts_with_gap": len(gaps),
        "mixed_casts": mixed,
        "teams": teams,
    }


def _emit_cast(
    cast: Cast,
    team_data: dict[str, Any],
    characters: dict[str, str],
    artifacts: dict[str, MapArtifacts],
    thresholds: Thresholds,
    bins: int,
    edges: tuple[float, ...],
    rounds_seen: dict[tuple[str, str], set[tuple[str, int]]],
    rounds_seen_class: dict[tuple[str, str], set[tuple[str, int]]],
    team: str,
    rate: str,
) -> None:
    """Count one utility cast. `rate` is the sampling rate of the cast's series.

    The rate belongs to the series, not to the cast: a cast's own frame gap jitters around the
    series spacing (a 1 Hz series has gaps below 1000 ms too), so a per-cast cut mislabels casts.
    """
    agent = characters.get(cast.player_id or "", "unknown")
    window = time_bucket(cast.time_in_round, edges)
    base = f"{cast.map_name}|{cast.side}|{agent}|{cast.ability_class}"
    round_key = (cast.game_id, cast.round_number)
    team_data["casts_total"] += 1
    if rate == RATE_1HZ:
        team_data["low_rate_casts"] += 1
    _bump(team_data["casts_by_rate"], f"{cast.map_name}|{cast.side}|{rate}")
    _bump(team_data["casts"], f"{base}|{window}|{cast.player_id or 'unknown'}")
    cell = cell_index(cast.u, cast.v, bins)
    if cell is not None:
        _bump_cell(team_data["grid"], f"{base}|{window}", cell)
    rounds_seen[(team, base)].add(round_key)
    rounds_seen_class[(team, f"{cast.map_name}|{cast.side}|{cast.ability_class}")].add(round_key)

    reach = thresholds.landing_reach_units.get(cast.ability_class)
    art = artifacts.get(cast.map_name or "")
    if reach is None or art is None or cast.view_x is None or cast.view_y is None:
        return
    est = estimate_landing(
        cast.x,
        cast.y,
        cast.view_x,
        cast.view_y,
        reach,
        art.bounds,
        art.walkable,
        art.bins,
    )
    _bump(team_data["landing_total"], base)
    if est.clipped:
        _bump(team_data["landing_clipped"], base)
    landing_cell = cell_index(est.u, est.v, bins)
    if landing_cell is not None:
        _bump_cell(team_data["landing"], f"{base}|{window}", landing_cell)


# ---- merge ------------------------------------------------------------------------------------


def merge_counts(target: dict[str, Any], source: dict[str, Any]) -> dict[str, Any]:
    """Add nested count dictionaries in place. Integers are summed; dicts are merged by key."""
    for key, value in source.items():
        if isinstance(value, dict):
            merge_counts(target.setdefault(key, {}), value)
        elif isinstance(value, (int, float)):
            target[key] = target.get(key, 0) + value
        elif isinstance(value, list):
            target.setdefault(key, [])
            target[key].extend(value)
        else:
            target[key] = value
    return target


_DATE_KEYS = ("started_min", "started_max")


def _add_team(target: dict[str, Any], source: dict[str, Any]) -> None:
    """Add one team's counts into `target`. Start dates keep the earliest min and latest max."""
    merge_counts(target, {k: v for k, v in source.items() if k not in _DATE_KEYS})
    if source.get("started_min"):
        target["started_min"] = min(
            target.get("started_min") or source["started_min"], source["started_min"]
        )
    if source.get("started_max"):
        target["started_max"] = max(
            target.get("started_max") or source["started_max"], source["started_max"]
        )


def merge_series(partials: Iterable[dict[str, Any]]) -> dict[str, Any]:
    """Merge series partials into per-team totals, per-rate subsets, and coverage.

    `teams[team]` holds the all-rate totals. `rates[team]` holds one subset per series rate
    ("1hz", "5hz", "unknown"), each summing only the series of that rate. `excl_1hz` is built
    afterwards as 5hz plus unknown. Each series goes into exactly one subset, so the subsets add
    up to the totals (see `rate_identity_errors`).
    """
    merged: dict[str, Any] = {
        "series": [],
        "games": 0,
        "rounds": 0,
        "events": 0,
        "casts_joined": 0,
        "first_at": None,
        "patches": set(),
        "teams": {},
        "rates": {},
        "series_rates": {},
        "mixed_casts": 0,
    }
    for partial in partials:
        series_id = partial["series_id"]
        rate = partial["series_rate"]
        if rate not in RATES:
            raise ValueError(f"series {series_id}: unknown series_rate {rate!r}")
        merged["series"].append(series_id)
        merged["series_rates"][series_id] = rate
        merged["mixed_casts"] += partial["mixed_casts"]
        merged["games"] += len(partial["games"])
        merged["rounds"] += partial["rounds"]
        merged["events"] += partial["events"]
        merged["casts_joined"] += partial["casts_joined"]
        if partial["first_at"] and (
            merged["first_at"] is None or partial["first_at"] < merged["first_at"]
        ):
            merged["first_at"] = partial["first_at"]
        merged["patches"].update(partial["game_patches"])
        for team, data in partial["teams"].items():
            _add_team(merged["teams"].setdefault(team, new_team()), data)
            subsets = merged["rates"].setdefault(team, {r: new_team() for r in RATES})
            _add_team(subsets[rate], data)
    for subsets in merged["rates"].values():
        excl = new_team()
        _add_team(excl, subsets[RATE_5HZ])
        _add_team(excl, subsets[RATE_UNKNOWN])
        subsets[EXCL_1HZ] = excl
    merged["patches"] = sorted(merged["patches"])
    merged["series"] = sorted(merged["series"], key=int)
    return merged


def rate_identity_errors(merged: dict[str, Any]) -> dict[str, list[str]]:
    """Per team, the additivity mismatches between totals and rate subsets. Empty means it holds.

    Checks every numeric value and nested count key: all == 1hz + excl_1hz, and
    excl_1hz == 5hz + unknown.
    """
    errors: dict[str, list[str]] = {}
    for team, total in merged["teams"].items():
        subsets = merged["rates"][team]
        found = additivity_errors(total, [subsets[RATE_1HZ], subsets[EXCL_1HZ]])
        found += additivity_errors(
            subsets[EXCL_1HZ], [subsets[RATE_5HZ], subsets[RATE_UNKNOWN]], "excl_1hz"
        )
        errors[team] = found
    return errors


def cache_key(thresholds: Thresholds, teams: Iterable[str], artifact_digest: str) -> str:
    """Stable key so a cached series result is reused only when inputs match."""
    payload = json.dumps(
        {
            "version": CODE_VERSION,
            "teams": sorted(teams),
            "artifacts": artifact_digest,
            "thresholds": thresholds.__dict__,
        },
        sort_keys=True,
        default=str,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def artifact_digest(artifacts: dict[str, MapArtifacts]) -> str:
    payload = json.dumps(
        {
            name: {
                "walkable": sorted(a.walkable),
                "sites": [(c.u, c.v) for c in a.sites],
                "bounds": a.bounds,
            }
            for name, a in sorted(artifacts.items())
        },
        sort_keys=True,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]
