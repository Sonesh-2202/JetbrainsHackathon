"""Tests for series and cast rates, the 1 Hz / 5 Hz subsets and their additivity.

The feeds are synthetic. Three series are written, one per rate:
- series 701: casts with gaps 1000 and 1000 ms, so the series is 1hz.
- series 702: casts with gaps 200, 200 and 1200 ms, so the series is 5hz. The 1200 ms cast is
  "mixed" (its own rate is 1hz).
- series 703: one cast with no frame pair, so the series is unknown.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from pipeline.aggregate import merge_series, process_series, rate_identity_errors
from pipeline.build import export_team
from pipeline.config import Thresholds, load_thresholds
from pipeline.mapdata import MapArtifacts
from pipeline.rates import (
    BY_RATE_KEYS,
    EXCL_1HZ,
    RATE_1HZ,
    RATE_5HZ,
    RATE_UNKNOWN,
    additivity_errors,
    cast_rate,
    mixed_count,
    series_rate,
)
from pipeline.utility import load_ability_classes

try:
    from compression import zstd  # Python 3.14+
except ImportError:  # pragma: no cover - Python < 3.14
    import zstandard as zstd  # type: ignore[no-redef]

BOUNDS = (-100.0, -50.0, 100.0, 50.0)
T1, T2 = "team-one", "team-two"
SERIES_PLAN = (
    ("701", "game-1hz", [1000, 1000]),
    ("702", "game-5hz", [200, 200, 1200]),
    ("703", "game-unknown", [None]),
)


# ---------- classification ----------


def test_cast_rate_uses_threshold_and_unknown() -> None:
    assert cast_rate(1000, 1000) == RATE_1HZ  # at the threshold counts as 1 Hz
    assert cast_rate(999, 1000) == RATE_5HZ
    assert cast_rate(200, 1000) == RATE_5HZ
    assert cast_rate(None, 1000) == RATE_UNKNOWN
    assert cast_rate(600, 500) == RATE_1HZ  # the threshold comes from config, not a constant


@pytest.mark.parametrize(
    ("gaps", "expected"),
    [
        ([1000, 1000, 200], RATE_1HZ),  # median 1000
        ([200, 200, 1200], RATE_5HZ),  # median 200, one mixed cast
        ([200, 1000], RATE_5HZ),  # median 600
        ([500, 1500], RATE_1HZ),  # median 1000 is at the threshold
        ([], RATE_UNKNOWN),  # no casts
        ([None], RATE_UNKNOWN),  # casts without a gap
        ([None, 200], RATE_5HZ),  # only known gaps count
    ],
)
def test_series_rate_median_rule(gaps: list[int | None], expected: str) -> None:
    assert series_rate(gaps, 1000) == expected


def test_mixed_count_is_casts_whose_own_rate_differs() -> None:
    gaps = [1000, 1000, 200, 1200]
    assert mixed_count(gaps, RATE_1HZ, 1000) == 1  # the 200 ms cast
    assert mixed_count(gaps, RATE_5HZ, 1000) == 3  # the two 1000 ms casts and the 1200 ms one
    assert mixed_count([None, 200], RATE_5HZ, 1000) == 0  # no gap, so not counted as mixed


def test_additivity_errors_reports_each_mismatch() -> None:
    whole = {"a": {"x": 3}, "n": 5, "label": "kept as text"}
    parts = [{"a": {"x": 1}, "n": 2}, {"a": {"x": 1}, "n": 2, "label": "ignored"}]
    errors = additivity_errors(whole, parts)
    assert errors == ["a/x: whole=3 parts=2", "n: whole=5 parts=4"]
    assert additivity_errors({"s": "text"}, [{"s": "other"}]) == []


# ---------- synthetic feeds ----------


def _envelope(seq: int, at: str, *events: dict[str, Any]) -> dict[str, Any]:
    return {"id": f"env-{seq}", "occurredAt": at, "sequenceNumber": seq, "events": list(events)}


def _event(eid: str, etype: str, actor: dict, target: dict, **extra: Any) -> dict[str, Any]:
    return {"id": eid, "type": etype, "actor": actor, "target": target, **extra}


def _state(game_id: str) -> dict[str, Any]:
    sides = {T1: "attacker", T2: "defender"}
    characters = {T1: ("p1", "jett"), T2: ("p2", "sova")}
    teams = [
        {
            "id": team,
            "players": [
                {
                    "id": characters[team][0],
                    "position": {"x": 0.0, "y": 0.0},
                    "character": {"id": characters[team][1]},
                    "inventory": {"items": []},
                }
            ],
        }
        for team in (T1, T2)
    ]
    segment = {
        "id": "round-1",
        "sequenceNumber": 1,
        "teams": [{"id": team, "side": side} for team, side in sides.items()],
    }
    game = {
        "id": game_id,
        "map": {
            "name": "lotus",
            "bounds": {"min": {"x": -100.0, "y": -50.0}, "max": {"x": 100.0, "y": 50.0}},
        },
        "segments": [segment],
        "teams": teams,
    }
    return {"games": [game]}


def _write_series(data_dir: Path, series_id: str, game_id: str, gaps: list[int | None]) -> None:
    state = _state(game_id)
    delta = {"id": series_id, "games": [{"id": game_id}]}
    envelopes = [
        _envelope(
            1,
            "2025-01-01T12:00:00.000Z",
            _event(
                "gsr",
                "game-started-round",
                {"type": "game", "id": game_id},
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
                seriesState=state,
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
                seriesState=state,
                seriesStateDelta=delta,
            ),
        ),
    ]
    rows = []
    for i, gap in enumerate(gaps):
        at = f"2025-01-01T12:00:{10 + i:02d}.000Z"
        event_id = f"cast-{series_id}-{i}"
        envelopes.append(
            _envelope(
                4 + i,
                at,
                _event(
                    event_id,
                    "player-used-ability",
                    {"type": "player", "id": "p1", "state": {"teamId": T1, "side": "attacker"}},
                    {"type": "ability", "id": "cloudburst"},
                    seriesStateDelta=delta,
                ),
            )
        )
        row: dict[str, Any] = {
            "series_id": series_id,
            "game_id": game_id,
            "grid_event_id": event_id,
            "in_grid": True,
            "occurred_at": at,
            "player_id": "p1",
            "ability": "cloudburst",
            "slot": "GRENADE",
            "charges_consumed": 1,
            "interpolated": {
                "position": {"x": -50.0, "y": 0.0, "z": 0.0},
                "view": {"x": 1.0, "y": 0.0, "z": 0.0},
            },
            "quality": "ok",
        }
        if gap is not None:
            row["frame_before"] = {"offset_ms": -(gap // 2)}
            row["frame_after"] = {"offset_ms": gap - gap // 2}
        rows.append(row)
    envelopes.append(
        _envelope(
            4 + len(gaps),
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
                {"type": "game", "id": game_id},
                {"type": "round", "id": "round-1"},
                seriesStateDelta=delta,
            ),
        )
    )

    feed = data_dir / "val" / f"events_{series_id}_grid.jsonl.zst"
    feed.parent.mkdir(parents=True, exist_ok=True)
    with zstd.open(feed, "wt", encoding="utf-8") as f:
        for env in envelopes:
            f.write(json.dumps(env) + "\n")
    supp = data_dir / "val-ability-supplements" / f"{series_id}.jsonl.zst"
    supp.parent.mkdir(parents=True, exist_ok=True)
    with zstd.open(supp, "wt", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row) + "\n")


def _thresholds() -> Thresholds:
    return load_thresholds()


def _partials(data_dir: Path) -> list[dict[str, Any]]:
    thresholds = _thresholds()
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
    partials = []
    for series_id, game_id, gaps in SERIES_PLAN:
        _write_series(data_dir, series_id, game_id, gaps)
        partials.append(
            process_series(
                data_dir,
                series_id,
                classes,
                thresholds,
                artifacts,
                frozenset({T1, T2}),
                {game_id},
                {game_id: ("12.00", "2025-01-01T12:00:00Z")},
            )
        )
    return partials


@pytest.fixture()
def merged(tmp_path: Path) -> dict[str, Any]:
    return merge_series(_partials(tmp_path))


# ---------- pipeline behavior ----------


def test_partials_carry_series_rate_and_mixed_count(tmp_path: Path) -> None:
    partials = {p["series_id"]: p for p in _partials(tmp_path)}
    assert partials["701"]["series_rate"] == RATE_1HZ
    assert partials["702"]["series_rate"] == RATE_5HZ
    assert partials["702"]["gap_median_ms"] == 200
    assert partials["702"]["mixed_casts"] == 1  # the 1200 ms cast in a 5 Hz series
    assert partials["701"]["mixed_casts"] == 0
    assert partials["703"]["series_rate"] == RATE_UNKNOWN
    assert partials["703"]["gap_median_ms"] is None
    assert partials["703"]["mixed_casts"] == 0


def test_subsets_partition_the_totals(merged: dict[str, Any]) -> None:
    total = merged["teams"][T1]
    subsets = merged["rates"][T1]
    assert total["casts_total"] == 6
    assert subsets[RATE_1HZ]["casts_total"] == 2
    assert subsets[RATE_5HZ]["casts_total"] == 3
    assert subsets[RATE_UNKNOWN]["casts_total"] == 1
    assert subsets[EXCL_1HZ]["casts_total"] == 4  # 5hz + unknown
    assert sum(total["rounds"].values()) == 3
    assert sum(subsets[RATE_1HZ]["rounds"].values()) == 1
    assert merged["mixed_casts"] == 1
    assert merged["series_rates"] == {"701": RATE_1HZ, "702": RATE_5HZ, "703": RATE_UNKNOWN}


def test_identity_holds_for_every_count(merged: dict[str, Any]) -> None:
    # all == 1hz + excl_1hz and excl_1hz == 5hz + unknown, for every nested count key.
    assert rate_identity_errors(merged) == {T1: [], T2: []}


def test_identity_check_catches_a_changed_total(merged: dict[str, Any]) -> None:
    merged["teams"][T1]["casts_total"] += 1
    errors = rate_identity_errors(merged)
    assert errors[T1] == ["casts_total: whole=7 parts=6"]
    assert errors[T2] == []


def test_export_rate_counts_add_up_to_existing_totals(merged: dict[str, Any]) -> None:
    payload = export_team(
        T1, "Team One", merged["teams"][T1], merged, _thresholds(), merged["rates"][T1]
    )
    lotus = payload["maps"]["lotus"]
    rate_counts = lotus["rate_counts"]
    # Casts take their series rate: 2 in series 701 (1hz), 3 in 702 (5hz), 1 in 703 (unknown).
    assert rate_counts["casts"] == {RATE_1HZ: 2, RATE_5HZ: 3, RATE_UNKNOWN: 1}
    assert sum(rate_counts["casts"].values()) == lotus["casts"] == 6
    assert sum(rate_counts["casts_by_side"]["attacker"].values()) == 6
    assert rate_counts["casts_by_side"]["defender"] == {RATE_1HZ: 0, RATE_5HZ: 0, RATE_UNKNOWN: 0}
    # Rounds split by series rate: one attacker round in each of the three series.
    assert rate_counts["rounds"]["attacker"] == {RATE_1HZ: 1, RATE_5HZ: 1, RATE_UNKNOWN: 1}
    assert sum(rate_counts["rounds"]["attacker"].values()) == lotus["rounds"]["attacker"] == 3


def test_by_rate_maps_use_same_keys_and_subset_counts(merged: dict[str, Any]) -> None:
    payload = export_team(
        T1, "Team One", merged["teams"][T1], merged, _thresholds(), merged["rates"][T1]
    )
    assert set(payload["by_rate"]) == set(BY_RATE_KEYS)
    top = payload["maps"]["lotus"]
    for key in BY_RATE_KEYS:
        assert set(payload["by_rate"][key]["maps"]["lotus"]) == set(top)
    assert payload["by_rate"][RATE_1HZ]["maps"]["lotus"]["casts"] == 2
    assert payload["by_rate"][RATE_5HZ]["maps"]["lotus"]["casts"] == 3
    assert payload["by_rate"][EXCL_1HZ]["maps"]["lotus"]["casts"] == 4
    # Every cast in the 5 Hz subset takes the 5 Hz rate of its series.
    assert payload["by_rate"][RATE_5HZ]["maps"]["lotus"]["rate_counts"]["casts"] == {
        RATE_1HZ: 0,
        RATE_5HZ: 3,
        RATE_UNKNOWN: 0,
    }


def test_coverage_rate_keys(merged: dict[str, Any]) -> None:
    payload = export_team(
        T1, "Team One", merged["teams"][T1], merged, _thresholds(), merged["rates"][T1]
    )
    coverage = payload["coverage"]
    assert coverage["series_by_rate"] == {RATE_1HZ: 1, RATE_5HZ: 1, RATE_UNKNOWN: 1}
    assert coverage["rounds_by_rate"] == {RATE_1HZ: 1, RATE_5HZ: 1, RATE_UNKNOWN: 1}
    assert coverage["casts_by_rate"] == {RATE_1HZ: 2, RATE_5HZ: 3, RATE_UNKNOWN: 1}
    assert coverage["casts_by_rate"][RATE_1HZ] == coverage["low_rate_casts"] == 2
    assert coverage["casts"] == 6 and coverage["series"] == 3


def test_unknown_subset_is_not_exported(merged: dict[str, Any]) -> None:
    payload = export_team(
        T1, "Team One", merged["teams"][T1], merged, _thresholds(), merged["rates"][T1]
    )
    assert "unknown" not in payload["by_rate"]
