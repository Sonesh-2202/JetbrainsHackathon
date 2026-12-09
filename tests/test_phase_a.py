"""Tests for Phase A enrichments: player handles, slugs, timing, economy, sites, patches."""

from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from pipeline.aggregate import merge_series, process_series
from pipeline.build import export_team
from pipeline.config import load_callouts, load_thresholds
from pipeline.geometry import Center
from pipeline.index import load_val_players
from pipeline.mapdata import MapArtifacts, serialize_artifact
from pipeline.rates import additivity_errors
from pipeline.utility import load_ability_classes, load_semi_placeables

zstd = None
try:
    from compression import zstd  # type: ignore[no-redef]
except ImportError:  # pragma: no cover
    import zstandard as zstd  # type: ignore[no-redef]

BOUNDS = (-100.0, -50.0, 100.0, 50.0)
GAME = "game-pa"
SERIES = "900010"
T1, T2 = "team-one", "team-two"


def _write_zst(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with zstd.open(path, "wt", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row) + "\n")


def test_load_val_players_reads_val_rows_only(tmp_path: Path) -> None:
    meta = tmp_path / "meta"
    meta.mkdir()
    (meta / "players.csv").write_text(
        "title,player_id,name\nlol,10,Faker\nval,101,oxy\nval,102,zekken\n",
        encoding="utf-8",
    )
    assert load_val_players(tmp_path) == {"101": "oxy", "102": "zekken"}
    assert load_val_players(tmp_path / "missing") == {}


def test_load_semi_placeables_and_callouts(tmp_path: Path) -> None:
    semi = load_semi_placeables()
    assert set(semi) == {"nanoswarm", "poison-cloud"}

    cfg = tmp_path / "callouts.yaml"
    cfg.write_text("maps:\n  Haven:\n    site-1: A\n    site-2: C\n", encoding="utf-8")
    callouts = load_callouts(cfg)
    assert callouts == {"haven": {"site-1": "A", "site-2": "C"}}

    art = MapArtifacts(
        name="haven",
        bounds=BOUNDS,
        bins=128,
        walkable=frozenset({1}),
        sites=[Center(0.2, 0.2, 10), Center(0.8, 0.8, 5)],
        snapshots=20,
        plants=15,
    )
    ser = serialize_artifact(art, load_thresholds(), callouts=callouts["haven"])
    assert ser["sites"][0]["callout"] == "A"
    assert ser["sites"][1]["callout"] == "C"


def test_process_series_phase_a_enrichments_and_rate_identity(tmp_path: Path) -> None:
    thresholds = load_thresholds()
    classes = load_ability_classes()
    semi = frozenset(load_semi_placeables())
    artifacts = {
        "lotus": MapArtifacts(
            name="lotus",
            bounds=BOUNDS,
            bins=128,
            walkable=frozenset(range(128 * 128)),
            sites=[Center(0.25, 0.5, 30), Center(0.75, 0.5, 20)],
            snapshots=100,
            plants=50,
        )
    }

    bounds_obj = {
        "min": {"x": BOUNDS[0], "y": BOUNDS[1]},
        "max": {"x": BOUNDS[2], "y": BOUNDS[3]},
    }
    delta = {"games": [{"id": GAME}]}

    def full_state(lv1: int, lv2: int) -> dict[str, Any]:
        return {
            "games": [
                {
                    "id": GAME,
                    "map": {"name": "lotus", "bounds": bounds_obj},
                    "segments": [
                        {
                            "id": "round-1",
                            "sequenceNumber": 1,
                            "teams": [
                                {"id": T1, "side": "attacker"},
                                {"id": T2, "side": "defender"},
                            ],
                        }
                    ],
                    "teams": [
                        {
                            "id": T1,
                            "loadoutValue": lv1,
                            "players": [
                                {
                                    "id": "p1",
                                    "name": "leaf",
                                    "character": {"id": "viper"},
                                    "position": {"x": -50.0, "y": 0.0},
                                    "inventory": {"items": [{"id": "operator", "quantity": 1}]},
                                }
                            ],
                        },
                        {
                            "id": T2,
                            "loadoutValue": lv2,
                            "players": [
                                {
                                    "id": "p2",
                                    "name": "trent",
                                    "character": {"id": "killjoy"},
                                    "position": {"x": 50.0, "y": 0.0},
                                    "inventory": {"items": []},
                                }
                            ],
                        },
                    ],
                }
            ]
        }

    feed_envs = [
        {
            "sequenceNumber": 1,
            "occurredAt": "2025-05-01T10:00:00.000Z",
            "events": [
                {
                    "id": "gsr",
                    "type": "game-started-round",
                    "actor": {"id": GAME},
                    "target": {"id": "round-1", "state": {"sequenceNumber": 1}},
                    "seriesStateDelta": delta,
                },
                {
                    "id": "rsf",
                    "type": "round-started-freezetime",
                    "includesFullState": True,
                    "actor": {"id": "round-1"},
                    "target": {"id": "freezetime-1"},
                    "seriesStateDelta": delta,
                    "seriesState": full_state(21500, 5200),
                },
            ],
        },
        {
            "sequenceNumber": 2,
            "occurredAt": "2025-05-01T10:00:10.000Z",
            "events": [
                {
                    "id": "ref",
                    "type": "round-ended-freezetime",
                    "includesFullState": True,
                    "actor": {"id": "round-1"},
                    "target": {"id": "freezetime-1"},
                    "seriesStateDelta": delta,
                    "seriesState": full_state(21500, 5200),
                }
            ],
        },
        {
            "sequenceNumber": 3,
            "occurredAt": "2025-05-01T10:00:15.000Z",
            "events": [
                {
                    "id": "cast-1",
                    "type": "player-used-ability",
                    "actor": {"id": "p1", "state": {"teamId": T1}},
                    "target": {"id": "poison-cloud"},
                    "seriesStateDelta": delta,
                    "seriesState": full_state(21500, 5200),
                },
                {
                    "id": "cast-2",
                    "type": "player-used-ability",
                    "actor": {"id": "p2", "state": {"teamId": T2}},
                    "target": {"id": "nanoswarm"},
                    "seriesStateDelta": delta,
                    "seriesState": full_state(21500, 5200),
                },
            ],
        },
        {
            "sequenceNumber": 4,
            "occurredAt": "2025-05-01T10:00:35.000Z",
            "events": [
                {
                    "id": "plant-1",
                    "type": "player-completed-plantBomb",
                    "includesFullState": True,
                    "actor": {
                        "id": "p1",
                        "state": {"teamId": T1, "game": {"position": {"x": -50.0, "y": 0.0}}},
                    },
                    "target": {"id": "round-1"},
                    "seriesStateDelta": delta,
                    "seriesState": full_state(21500, 5200),
                }
            ],
        },
        {
            "sequenceNumber": 5,
            "occurredAt": "2025-05-01T10:00:45.000Z",
            "events": [
                {
                    "id": "won-1",
                    "type": "team-won-round",
                    "actor": {"id": T1},
                    "target": {
                        "id": "round-1",
                        "stateDelta": {"teams": [{"id": T1, "won": True, "winType": "bomb"}]},
                    },
                    "seriesStateDelta": delta,
                },
                {
                    "id": "end-1",
                    "type": "game-ended-round",
                    "includesFullState": True,
                    "actor": {"id": GAME},
                    "target": {"id": "round-1"},
                    "seriesStateDelta": delta,
                    "seriesState": full_state(21500, 5200),
                },
            ],
        },
    ]

    supp_rows = [
        {
            "series_id": SERIES,
            "game_id": GAME,
            "grid_event_id": "cast-1",
            "in_grid": True,
            "occurred_at": "2025-05-01T10:00:15.000Z",
            "player_id": "p1",
            "ability": "poison-cloud",
            "slot": "ABILITY_1",
            "charges_consumed": 1,
            "frame_before": {"offset_ms": -100},
            "frame_after": {"offset_ms": 100},
            "interpolated": {
                "position": {"x": -50.0, "y": 0.0, "z": 0.0},
                "view": {"x": 1.0, "y": 0.0, "z": 0.0},
            },
            "quality": "ok",
        },
        {
            "series_id": SERIES,
            "game_id": GAME,
            "grid_event_id": "cast-2",
            "in_grid": True,
            "occurred_at": "2025-05-01T10:00:15.000Z",
            "player_id": "p2",
            "ability": "nanoswarm",
            "slot": "GRENADE",
            "charges_consumed": 1,
            "frame_before": {"offset_ms": -100},
            "frame_after": {"offset_ms": 100},
            "interpolated": {
                "position": {"x": 50.0, "y": 0.0, "z": 0.0},
                "view": {"x": -1.0, "y": 0.0, "z": 0.0},
            },
            "quality": "ok",
        },
    ]

    _write_zst(tmp_path / "val" / f"events_{SERIES}_grid.jsonl.zst", feed_envs)
    _write_zst(tmp_path / "val-ability-supplements" / f"{SERIES}.jsonl.zst", supp_rows)

    p1 = process_series(
        tmp_path,
        SERIES,
        classes,
        thresholds,
        artifacts,
        frozenset({T1, T2}),
        {GAME},
        {GAME: ("11.00", "2025-05-01T10:00:00Z")},
    )
    p2_raw: dict[str, Any] = json.loads(json.dumps(p1))
    p2_raw["series_id"] = "900011"
    p2_raw["series_rate"] = "1hz"

    merged = merge_series([p1, p2_raw])
    assert (
        additivity_errors(
            merged["teams"][T1],
            [merged["rates"][T1]["1hz"], merged["rates"][T1]["excl_1hz"]],
        )
        == []
    )

    payload = export_team(
        T1,
        "Team One",
        merged["teams"][T1],
        merged,
        thresholds,
        rates=merged["rates"][T1],
        player_names={"p1": "leaf_csv"},
        semi_placeable=semi,
    )
    assert payload["players"]["p1"] == "leaf_csv"
    lotus = payload["maps"]["lotus"]
    slug_row = lotus["utility_by_slug"][0]
    assert slug_row["slug"] == "poison-cloud"
    assert slug_row["semi_placeable"] is True
    assert slug_row["rounds_with"] == 2
    assert lotus["utility_by_player"][0]["player"] == "p1"
    assert lotus["economy"]["attacker"]["full"]["rounds"] == 2
    assert lotus["economy"]["attacker"]["full"]["op_bought"] == 2
    assert lotus["plant_sites"][0]["site"] == "site-1"
    assert lotus["plant_sites"][0]["plants"] == 2
    assert lotus["operator_impact"]["attacker"]["with_op_rounds"] == 2
    assert lotus["operator_impact"]["attacker"]["with_op_win_rate"] == pytest.approx(1.0)
    assert lotus["patches"]["11.00"]["rounds"]["attacker"] == 2
    assert lotus["timing_stats"]["attacker|smoke"]["median"] == 5
    patch_util = lotus["patches"]["11.00"]["utility"]
    assert patch_util[0]["agent"] == "viper"
    assert patch_util[0]["rounds_with"] == 2
    assert patch_util[0]["rounds_available"] == 2
    assert "attacker|viper|smoke|0-20s" in lotus["patches"]["11.00"]["grids"]
    assert "utility|attacker|viper|smoke" in lotus["round_refs"]
    ref = lotus["round_refs"]["utility|attacker|viper|smoke"][0]
    assert set(ref) == {"series_id", "game_number", "round_number"}
    assert "operator|attacker" in lotus["round_refs"]

    # When include_round_refs is False, round_refs is omitted from the export.
    no_ref_thresholds = replace(thresholds, include_round_refs=False)
    p_no_ref = process_series(
        tmp_path,
        SERIES,
        classes,
        no_ref_thresholds,
        artifacts,
        frozenset({T1, T2}),
        {GAME},
        {GAME: ("11.00", "2025-05-01T10:00:00Z")},
    )
    merged_no_ref = merge_series([p_no_ref])
    payload_no_ref = export_team(
        T1,
        "Team One",
        merged_no_ref["teams"][T1],
        merged_no_ref,
        no_ref_thresholds,
        rates=merged_no_ref["rates"][T1],
    )
    assert "round_refs" not in payload_no_ref["maps"]["lotus"]


def test_callouts_yaml_covers_all_13_maps() -> None:
    callouts = load_callouts()
    expected = {
        "abyss",
        "ascent",
        "bind",
        "breeze",
        "corrode",
        "fracture",
        "haven",
        "icebox",
        "lotus",
        "pearl",
        "split",
        "summit",
        "sunset",
    }
    assert set(callouts) == expected
    assert callouts["haven"] == {"site-1": "C", "site-2": "A", "site-3": "B"}
    assert callouts["lotus"] == {"site-1": "A", "site-2": "C", "site-3": "B"}
