"""Tests for Phase 2: statistics, geometry, landing, Operator, artifacts, pass 2 and export.

Every feed here is synthetic and hand-made. The shapes follow docs/data-notes.md.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from pipeline.aggregate import merge_counts, merge_series, process_series
from pipeline.build import export_team, write_landing_summary
from pipeline.config import Thresholds, load_thresholds
from pipeline.geometry import (
    Center,
    cell_index,
    cluster_points,
    nearest_center,
    silhouette_cells,
    time_bucket,
    zone_band,
    zone_label,
)
from pipeline.landing import estimate_landing
from pipeline.mapdata import MapArtifacts, build_artifacts, save_artifacts
from pipeline.operator import OperatorTracker, classify_hold, holders_in_state
from pipeline.stats import is_low_sample, share, wilson_interval
from pipeline.utility import load_ability_classes

zstd = None
try:  # same import rule as pipeline/io.py and tests/test_io.py
    from compression import zstd  # type: ignore[no-redef]
except ImportError:  # pragma: no cover
    import zstandard as zstd  # type: ignore[no-redef]

BOUNDS = (-100.0, -50.0, 100.0, 50.0)
GAME = "game-p2"
T1, T2 = "team-one", "team-two"
SERIES = "900001"


# ---------- statistics ----------


def test_wilson_known_value_14_of_18() -> None:
    low, high = wilson_interval(14, 18, z=1.96)
    assert low == pytest.approx(0.548, abs=0.002)
    assert high == pytest.approx(0.910, abs=0.002)


def test_wilson_edges() -> None:
    assert wilson_interval(0, 0) == (0.0, 1.0)
    low, high = wilson_interval(0, 10)
    assert low == pytest.approx(0.0, abs=1e-9) and high == pytest.approx(0.278, abs=0.002)
    low, high = wilson_interval(10, 10)
    assert high == pytest.approx(1.0, abs=1e-9) and low == pytest.approx(0.722, abs=0.002)
    with pytest.raises(ValueError):
        wilson_interval(3, 2)


def test_share_and_low_sample() -> None:
    assert share(14, 18) == pytest.approx(14 / 18)
    assert share(1, 0) is None
    assert is_low_sample(7, 8) and not is_low_sample(8, 8)


# ---------- geometry ----------


def test_time_bucket_names_follow_edges() -> None:
    assert time_bucket(-3) == "pre-round"
    assert time_bucket(5) == "0-20s"
    assert time_bucket(25) == "20-40s"
    assert time_bucket(45) == "40s+"
    assert time_bucket(5, edges=(10, 30)) == "0-10s"
    assert time_bucket(20, edges=(10, 30)) == "10-30s"
    assert time_bucket(31, edges=(10, 30)) == "30s+"


def test_cluster_points_finds_two_sites_and_drops_noise() -> None:
    site_a = [(0.30 + 0.001 * i, 0.60) for i in range(30)]
    site_b = [(0.80, 0.20 + 0.001 * i) for i in range(20)]
    noise = [(0.5, 0.5), (0.52, 0.49)]
    centers = cluster_points(site_a + site_b + noise, radius=0.05, min_points=5)
    assert len(centers) == 2
    assert centers[0].count == 30 and centers[1].count == 20  # largest first
    assert centers[0].u == pytest.approx(0.3145, abs=0.01)


def test_cluster_points_rejects_non_positive_radius() -> None:
    with pytest.raises(ValueError):
        cluster_points([(0.1, 0.1)], radius=0.0, min_points=1)


def test_silhouette_threshold_and_cell_index() -> None:
    cells = silhouette_cells({1: 2, 2: 3, 3: 10}, min_count=3)
    assert cells == frozenset({2, 3})
    assert cell_index(0.0, 0.0, 4) == 0
    assert cell_index(0.99, 0.99, 4) == 15
    assert cell_index(1.5, 0.5, 4) is None


def test_nearest_center_and_zone_names() -> None:
    centers = [Center(0.2, 0.2, 10), Center(0.8, 0.8, 5)]
    idx, dist = nearest_center(0.75, 0.8, centers)  # type: ignore[misc]
    assert idx == 1 and dist == pytest.approx(0.05)
    assert nearest_center(0.5, 0.5, []) is None
    assert zone_band(0.05, near=0.12, mid=0.25) == "near"
    assert zone_band(0.2, near=0.12, mid=0.25) == "mid"
    assert zone_band(0.4, near=0.12, mid=0.25) == "far"
    assert zone_label(2, "mid") == "site-2 mid"


# ---------- landing ----------


def _walkable_left_half(bins: int) -> frozenset[int]:
    return frozenset(r * bins + c for r in range(bins) for c in range(bins // 2))


def test_landing_stops_at_wall_and_is_labelled_estimate() -> None:
    bins = 10
    # Cast at x=-50 (u=0.25), aim along +x. Walkable cells cover u < 0.5, so the ray stops there.
    est = estimate_landing(-50.0, 0.0, 1.0, 0.0, 1000.0, BOUNDS, _walkable_left_half(bins), bins)
    assert est.clipped is True
    assert est.estimate is True
    assert 0.45 <= est.u < 0.5
    assert est.v == pytest.approx(0.5)


def test_landing_inside_reach_is_not_clipped() -> None:
    bins = 10
    # Aim straight up (+y) with a short reach; everything stays walkable.
    walkable = frozenset(range(bins * bins))
    est = estimate_landing(0.0, 0.0, 0.0, 1.0, 20.0, BOUNDS, walkable, bins)
    assert est.clipped is False
    assert est.u == pytest.approx(0.5)
    assert est.v == pytest.approx(0.7, abs=0.02)  # 20 units up from v=0.5 in a 100-unit map


def test_landing_without_aim_or_reach_returns_cast_point() -> None:
    est = estimate_landing(50.0, 0.0, 0.0, 0.0, 1000.0, BOUNDS, None, 10)
    assert (est.u, est.v) == pytest.approx((0.75, 0.5))
    assert est.clipped is False
    est = estimate_landing(50.0, 0.0, 1.0, 0.0, 0.0, BOUNDS, None, 10)
    assert est.u == pytest.approx(0.75)


def test_landing_start_outside_silhouette_is_flagged() -> None:
    est = estimate_landing(90.0, 0.0, 1.0, 0.0, 10.0, BOUNDS, _walkable_left_half(10), 10)
    assert est.start_walkable is False


# ---------- operator ----------


def _state_with_operator(holder: str, team: str, game: str = GAME) -> dict[str, Any]:
    players_t1 = [
        {"id": "p1", "inventory": {"items": [{"id": "operator", "quantity": 1}]}},
        {"id": "p2", "inventory": {"items": [{"id": "classic", "quantity": 1}]}},
    ]
    players_t2 = [{"id": "p3", "inventory": {"items": [{"id": "vandal", "quantity": 1}]}}]
    if holder == "p3":
        players_t2[0]["inventory"]["items"].append({"id": "operator", "quantity": 1})
        players_t1[0]["inventory"]["items"] = []
    return {
        "games": [
            {
                "id": game,
                "teams": [
                    {"id": T1, "players": players_t1},
                    {"id": T2, "players": players_t2},
                ],
            }
        ]
    }


def test_holders_in_state_reads_operator_quantity() -> None:
    state = _state_with_operator("p1", T1)
    assert holders_in_state(state, GAME) == {"p1": T1}
    assert holders_in_state(_state_with_operator("p3", T2), GAME) == {"p3": T2}
    assert holders_in_state(state, "other-game") == {}


def test_tracker_counts_handoffs_and_ignores_same_player() -> None:
    tracker = OperatorTracker()
    start = tracker.start_round({"p1": T1}, [T1, T2])
    assert start == {T1: "p1", T2: None}
    tracker.drop(T1, "p1")
    assert tracker.holder[T1] is None
    assert tracker.pick_up(T1, "p2") is True  # passed to someone else
    assert tracker.pick_up(T1, "p2") is False  # same player again
    tracker.start_round({}, [T1, T2])
    assert tracker.pick_up(T2, "p3") is False  # no previous holder this round


def test_classify_hold_threshold() -> None:
    assert classify_hold(0.1, 0.2) == "forward"
    assert classify_hold(0.3, 0.2) == "passive"


# ---------- artifacts ----------


def _scan(name: str, cells: dict[str, int], plants: list[list[float]], bounds: list[float]) -> dict:
    return {
        "series_id": "s",
        "events": 1,
        "maps": {
            name: {
                "bounds": bounds,
                "snapshots": sum(cells.values()),
                "cells": cells,
                "plants": plants,
            }
        },
        "unmapped_snapshot_events": 0,
    }


def test_build_artifacts_merges_scans_and_finds_sites() -> None:
    thresholds = Thresholds(
        low_sample_rounds=8,
        wilson_z=1.96,
        window_edges=(20.0, 40.0),
        grid_bins=24,
        silhouette_bins=128,
        silhouette_min_count=3,
        site_cluster_radius=0.05,
        site_min_plants=3,
        site_band_near=0.12,
        site_band_mid=0.25,
        forward_max_distance=0.2,
        rate_threshold_ms=1000,
        validation_min_casts=30,
        landing_reach_units={"smoke": 1000.0},
    )
    scans = [
        _scan("lotus", {"5": 2, "6": 4}, [[0.2, 0.3], [0.21, 0.3]], list(BOUNDS)),
        _scan("lotus", {"5": 2, "7": 5}, [[0.2, 0.31], [0.8, 0.8]], list(BOUNDS)),
    ]
    artifacts = build_artifacts(scans, thresholds)
    lotus = artifacts["lotus"]
    assert lotus.walkable == frozenset({5, 6, 7})  # merged totals 4, 4 and 5, all >= 3
    assert lotus.snapshots == 13
    assert lotus.plants == 4
    assert len(lotus.sites) == 1  # only the cluster with >= 3 plants survives


def test_load_thresholds_shipped_config_is_valid() -> None:
    thresholds = load_thresholds()
    assert thresholds.grid_bins == 24
    assert thresholds.window_edges == (20.0, 40.0)
    assert set(thresholds.landing_reach_units) == {"smoke", "flash", "recon"}


# ---------- merge ----------


def test_merge_counts_sums_nested_and_keeps_strings() -> None:
    a = {"rounds": {"lotus|attacker": 2}, "grid": {"k": {"5": 1}}, "series": 1}
    b = {
        "rounds": {"lotus|attacker": 3, "ascent|defender": 1},
        "grid": {"k": {"5": 4}},
        "series": 1,
    }
    merged = merge_counts({}, a)
    merge_counts(merged, b)
    assert merged["rounds"] == {"lotus|attacker": 5, "ascent|defender": 1}
    assert merged["grid"] == {"k": {"5": 5}}
    assert merged["series"] == 2


def test_merge_series_takes_min_and_max_dates() -> None:
    partial_a = _partial(
        "1",
        {
            "79": {
                "rounds": {"lotus|attacker": 4},
                "started_min": "2025-03-01",
                "started_max": "2025-03-02",
            }
        },
    )
    partial_b = _partial(
        "2",
        {
            "79": {
                "rounds": {"lotus|defender": 3},
                "started_min": "2025-02-01",
                "started_max": "2025-02-20",
            }
        },
    )
    merged = merge_series([partial_a, partial_b])
    team = merged["teams"]["79"]
    assert team["started_min"] == "2025-02-01"
    assert team["started_max"] == "2025-03-02"
    assert sum(team["rounds"].values()) == 7


def _partial(series_id: str, teams: dict[str, dict]) -> dict[str, Any]:
    return {
        "series_id": series_id,
        "games": ["g" + series_id],
        "game_patches": ["12.00"],
        "rounds": 0,
        "events": 10,
        "first_at": f"2025-01-0{series_id}T00:00:00Z",
        "casts_joined": 0,
        "series_rate": "1hz",
        "mixed_casts": 0,
        "teams": teams,
    }


# ---------- end to end on a synthetic feed ----------


def _envelope(seq: int, at: str, *events: dict) -> dict:
    return {"id": f"env-{seq}", "occurredAt": at, "sequenceNumber": seq, "events": list(events)}


def _event(eid: str, etype: str, actor: dict, target: dict, **extra: object) -> dict:
    return {"id": eid, "type": etype, "actor": actor, "target": target, **extra}


def _map_block() -> dict[str, Any]:
    return {
        "name": "lotus",
        "bounds": {"min": {"x": -100.0, "y": -50.0}, "max": {"x": 100.0, "y": 50.0}},
    }


def _full_state(sides: dict[str, str], holders: dict[str, str]) -> dict[str, Any]:
    teams = []
    for team_id in (T1, T2):
        players = []
        for pid, owner in (("p1", T1), ("p2", T1), ("p3", T2)):
            if owner != team_id:
                continue
            items = [{"id": "operator", "quantity": 1}] if holders.get(pid) == team_id else []
            players.append(
                {
                    "id": pid,
                    "position": {"x": 0.0, "y": 0.0},
                    "character": {"id": "jett", "name": "Jett"} if pid == "p1" else {"id": "sova"},
                    "inventory": {"items": items},
                }
            )
        teams.append({"id": team_id, "players": players})
    segment = {
        "id": "round-1",
        "sequenceNumber": 1,
        "teams": [{"id": tid, "side": side} for tid, side in sides.items()],
    }
    return {
        "id": SERIES,
        "games": [{"id": GAME, "map": _map_block(), "segments": [segment], "teams": teams}],
    }


def _write_synthetic_series(data_dir: Path) -> None:
    sides = {T1: "attacker", T2: "defender"}
    holders = {"p1": T1}
    gid = GAME
    delta = {"id": SERIES, "games": [{"id": gid}]}
    envelopes = [
        _envelope(
            1,
            "2025-01-01T12:00:00.000Z",
            _event(
                "gsr",
                "game-started-round",
                {"type": "game", "id": gid},
                {"type": "round", "id": "round-1", "state": {"sequenceNumber": 1}},
            ),
        ),
        _envelope(
            2,
            "2025-01-01T12:00:00.000Z",
            _event(
                "rsf",
                "round-started-freezetime",
                {"type": "round", "id": "round-1"},
                {"type": "freezetime", "id": "freezetime-1"},
                includesFullState=True,
                seriesState=_full_state(sides, holders),
                seriesStateDelta=delta,
            ),
        ),
        _envelope(
            3,
            "2025-01-01T12:00:05.000Z",
            _event(
                "ref",
                "round-ended-freezetime",
                {"type": "round", "id": "round-1"},
                {"type": "freezetime", "id": "freezetime-1"},
                includesFullState=True,
                seriesState=_full_state(sides, holders),
                seriesStateDelta=delta,
            ),
        ),
        _envelope(
            4,
            "2025-01-01T12:00:10.000Z",
            _event(
                "cast",
                "player-used-ability",
                {"type": "player", "id": "p1", "state": {"teamId": T1, "side": "attacker"}},
                {"type": "ability", "id": "cloudburst"},
                seriesStateDelta=delta,
            ),
        ),
        _envelope(
            5,
            "2025-01-01T12:00:15.000Z",
            _event(
                "drop",
                "player-dropped-item",
                {"type": "player", "id": "p1", "state": {"teamId": T1}},
                {"type": "item", "id": "operator"},
                seriesStateDelta=delta,
            ),
        ),
        _envelope(
            6,
            "2025-01-01T12:00:18.000Z",
            _event(
                "pick",
                "player-pickedUp-item",
                {"type": "player", "id": "p2", "state": {"teamId": T1}},
                {"type": "item", "id": "operator"},
                seriesStateDelta=delta,
            ),
        ),
        _envelope(
            7,
            "2025-01-01T12:00:40.000Z",
            _event(
                "won",
                "team-won-round",
                {"type": "team", "id": T1},
                {
                    "type": "round",
                    "id": "round-1",
                    "stateDelta": {"teams": [{"id": T1, "won": True, "winType": "timeExpired"}]},
                },
                seriesStateDelta=delta,
            ),
            _event(
                "ger",
                "game-ended-round",
                {"type": "game", "id": gid},
                {"type": "round", "id": "round-1"},
                seriesStateDelta=delta,
            ),
        ),
    ]
    feed = data_dir / "val" / f"events_{SERIES}_grid.jsonl.zst"
    feed.parent.mkdir(parents=True, exist_ok=True)
    with zstd.open(feed, "wt", encoding="utf-8") as f:
        for env in envelopes:
            f.write(json.dumps(env) + "\n")
    supp_row = {
        "series_id": SERIES,
        "game_id": gid,
        "grid_event_id": "cast",
        "in_grid": True,
        "occurred_at": "2025-01-01T12:00:10.000Z",
        "player_id": "p1",
        "ability": "cloudburst",
        "slot": "GRENADE",
        "charges_consumed": 1,
        "frame_before": {"offset_ms": -100},
        "frame_after": {"offset_ms": 100},
        "interpolated": {
            "position": {"x": -50.0, "y": 0.0, "z": 0.0},
            "view": {"x": 1.0, "y": 0.0, "z": 0.0},
        },
        "quality": "ok",
    }
    supp = data_dir / "val-ability-supplements" / f"{SERIES}.jsonl.zst"
    supp.parent.mkdir(parents=True, exist_ok=True)
    with zstd.open(supp, "wt", encoding="utf-8") as f:
        f.write(json.dumps(supp_row) + "\n")


def test_process_series_end_to_end_on_synthetic_feed(tmp_path: Path) -> None:
    _write_synthetic_series(tmp_path)
    thresholds = load_thresholds()
    classes = load_ability_classes()
    walkable = frozenset(range(thresholds.silhouette_bins * thresholds.silhouette_bins))
    artifacts = {
        "lotus": MapArtifacts(
            name="lotus",
            bounds=BOUNDS,
            bins=thresholds.silhouette_bins,
            walkable=walkable,
            sites=[],
            snapshots=0,
            plants=0,
        )
    }
    partial = process_series(
        tmp_path,
        SERIES,
        classes,
        thresholds,
        artifacts,
        frozenset({T1, T2}),
        {GAME},
        {GAME: ("12.00", "2025-01-01T12:00:00Z")},
    )
    assert partial["rounds"] == 1
    team = partial["teams"][T1]
    assert team["rounds"] == {"lotus|attacker": 1}
    assert team["games"] == {GAME: 1}
    assert team["patch_games"] == {"12.00": 1}
    # The cast: Jett (p1) used cloudburst, class smoke, 5 s after the live start.
    assert team["casts"] == {"lotus|attacker|jett|smoke|0-20s|p1": 1}
    assert team["rounds_with"] == {"lotus|attacker|jett|smoke": 1}
    assert team["rounds_with_class"] == {"lotus|attacker|smoke": 1}
    assert sum(team["landing_total"].values()) == 1
    assert team["landing_clipped"] == {
        "lotus|attacker|jett|smoke": 1
    }  # map edge is 150 units away, reach 1000
    # Operator: p1 holds at the live start, passes it to p2 after a drop.
    assert team["op_bought"] == {"lotus|attacker": 1}
    assert team["op_holder"] == {"lotus|attacker|p1|jett": 1}
    assert team["op_handoff_round"] == {"lotus|attacker": 1}
    assert team["op_handoff_target"] == {"lotus|attacker|p2|sova": 1}


def test_full_state_mid_round_operator_handoff_without_item_events(tmp_path: Path) -> None:
    """When item events only cover spike, full-state round-end snapshots still detect handoffs."""
    sides = {T1: "attacker", T2: "defender"}
    state_start = _full_state(sides, {"p1": T1})
    state_end = _full_state(sides, {"p2": T1})
    delta = {"id": "900002", "games": [{"id": "game-fs"}]}
    envelopes = [
        _envelope(
            1,
            "2025-01-01T12:00:00.000Z",
            _event(
                "gsr",
                "game-started-round",
                {"type": "game", "id": "game-fs"},
                {"type": "round", "id": "round-1", "state": {"sequenceNumber": 1}},
                seriesStateDelta=delta,
            ),
        ),
        _envelope(
            2,
            "2025-01-01T12:00:00.000Z",
            _event(
                "rsf",
                "round-started-freezetime",
                {"type": "round", "id": "round-1"},
                {"type": "freezetime", "id": "freezetime-1"},
                includesFullState=True,
                seriesState=state_start,
                seriesStateDelta=delta,
            ),
        ),
        _envelope(
            3,
            "2025-01-01T12:00:05.000Z",
            _event(
                "ref",
                "round-ended-freezetime",
                {"type": "round", "id": "round-1"},
                {"type": "freezetime", "id": "freezetime-1"},
                includesFullState=True,
                seriesState=state_start,
                seriesStateDelta=delta,
            ),
        ),
        _envelope(
            4,
            "2025-01-01T12:00:40.000Z",
            _event(
                "won",
                "team-won-round",
                {"type": "team", "id": T1},
                {
                    "type": "round",
                    "id": "round-1",
                    "stateDelta": {"teams": [{"id": T1, "won": True, "winType": "timeExpired"}]},
                },
                seriesStateDelta=delta,
            ),
            _event(
                "ger",
                "game-ended-round",
                {"type": "game", "id": "game-fs"},
                {"type": "round", "id": "round-1"},
                includesFullState=True,
                seriesState=state_end,
                seriesStateDelta=delta,
            ),
        ),
    ]
    # Replace game id inside state_start/end to match game-fs
    for st in (state_start, state_end):
        st["games"][0]["id"] = "game-fs"
    feed = tmp_path / "val" / "events_900002_grid.jsonl.zst"
    feed.parent.mkdir(parents=True, exist_ok=True)
    with zstd.open(feed, "wt", encoding="utf-8") as f:
        for env in envelopes:
            f.write(json.dumps(env) + "\n")
    thresholds = load_thresholds()
    classes = load_ability_classes()
    walkable = frozenset(range(thresholds.silhouette_bins * thresholds.silhouette_bins))
    artifacts = {
        "lotus": MapArtifacts(
            name="lotus",
            bounds=BOUNDS,
            bins=thresholds.silhouette_bins,
            walkable=walkable,
            sites=[],
            snapshots=0,
            plants=0,
        )
    }
    partial = process_series(
        tmp_path,
        "900002",
        classes,
        thresholds,
        artifacts,
        frozenset({T1, T2}),
        {"game-fs"},
        {"game-fs": ("12.00", "2025-01-01T12:00:00Z")},
    )
    team = partial["teams"][T1]
    assert team["op_bought"] == {"lotus|attacker": 1}
    assert team["op_handoff_round"] == {"lotus|attacker": 1}
    assert team["op_handoff_target"] == {"lotus|attacker|p2|sova": 1}
    # The defending team is not a subject team for this test's own data, but its round counts.
    assert partial["teams"][T2]["rounds"] == {"lotus|defender": 1}


def test_export_team_wilson_and_operator_fields() -> None:
    thresholds = load_thresholds()
    data = {
        "rounds": {"lotus|attacker": 18},
        "casts": {"lotus|attacker|jett|smoke|0-20s|p1": 5},
        "rounds_with": {"lotus|attacker|jett|smoke": 14},
        "rounds_with_class": {},
        "grid": {"lotus|attacker|jett|smoke|0-20s": {"100": 3}},
        "landing": {},
        "landing_total": {"lotus|attacker|jett|smoke": 14},
        "landing_clipped": {"lotus|attacker|jett|smoke": 2},
        "op_bought": {"lotus|attacker": 9},
        "op_handoff_round": {},
        "op_handoff_between": {},
        "op_holder": {"lotus|attacker|p1|jett": 9},
        "hold_grid": {},
        "hold_mode": {"lotus|40s+|forward": 3, "lotus|40s+|passive": 9},
        "low_rate_casts": 0,
        "casts_total": 5,
        "games": {GAME: 1},
        "patch_games": {"12.00": 1},
        "series": 1,
    }
    merged = {"patches": ["12.00"], "first_at": None}
    payload = export_team(T1, "Team One", data, merged, thresholds)
    util = payload["maps"]["lotus"]["utility"][0]
    assert util["rounds_with"] == 14 and util["rounds_available"] == 18
    assert util["share"] == pytest.approx(14 / 18)
    assert util["wilson"][0] == pytest.approx(0.548, abs=0.01)
    assert util["low_sample"] is False
    assert util["landing_clipped"] == 2
    op = payload["maps"]["lotus"]["operator"]["attacker"]
    assert op["buy_rate"] == pytest.approx(0.5)
    assert op["holders"] == [{"player": "p1", "agent": "jett", "rounds": 9}]
    mode = payload["maps"]["lotus"]["hold_mode"]["40s+"]
    assert mode["samples"] == 12 and mode["share_forward"] == pytest.approx(0.25)
    assert payload["coverage"]["series"] == 1
    assert payload["coverage"]["rounds"] == 18
    assert payload["mode"] == "opponent"


def test_save_artifacts_splits_maps_and_meta(tmp_path: Path) -> None:
    thresholds = load_thresholds()
    artifacts = {
        "haven": MapArtifacts(
            name="haven",
            bounds=BOUNDS,
            bins=thresholds.silhouette_bins,
            walkable=frozenset({1, 2, 3}),
            sites=[Center(0.5, 0.5, 10)],
            snapshots=50,
            plants=10,
        )
    }
    save_artifacts(tmp_path / "maps.json", artifacts, thresholds)
    full = json.loads((tmp_path / "maps.json").read_text(encoding="utf-8"))
    single = json.loads((tmp_path / "maps" / "haven.json").read_text(encoding="utf-8"))
    meta = json.loads((tmp_path / "maps_meta.json").read_text(encoding="utf-8"))
    assert single == full["haven"]
    assert "walkable" not in meta["haven"]
    assert meta["haven"]["sites"] == full["haven"]["sites"]
    assert meta["haven"]["zones"] == full["haven"]["zones"]


def test_write_landing_summary_extracts_hero_and_mirror(tmp_path: Path) -> None:
    thresholds = load_thresholds()
    artifacts = {
        "haven": MapArtifacts(
            name="haven",
            bounds=BOUNDS,
            bins=thresholds.silhouette_bins,
            walkable=frozenset({1, 2}),
            sites=[],
            snapshots=10,
            plants=0,
        )
    }
    exported = {
        "52324": {
            "name": "FlyQuest Red",
            "maps": {"haven": {"rounds": {"defender": 10}, "utility": [], "grids": {}}},
            "by_rate": {"1hz": {"maps": {}}},
        },
        "79": {
            "name": "Cloud9",
            "maps": {
                "lotus": {
                    "utility": [
                        {"side": "defender", "class": "placeable", "rounds_with": 12},
                        {"side": "defender", "class": "placeable", "rounds_with": 71},
                    ]
                }
            },
        },
    }
    out = tmp_path / "landing.json"
    write_landing_summary(out, exported, artifacts, thresholds)
    landing = json.loads(out.read_text(encoding="utf-8"))
    assert landing["hero"]["team_id"] == "52324"
    assert landing["hero"]["geo"]["walkable"] == [1, 2]
    assert landing["hero"]["body"]["rounds"] == {"defender": 10}
    assert landing["mirror"]["team_id"] == "79"
    assert landing["mirror"]["top"]["rounds_with"] == 71
