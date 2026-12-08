"""End-to-end pipeline build test backed by the hand-made fixture in tests/fixtures/."""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any

from pipeline.build import build
from pipeline.config import load_thresholds
from pipeline.utility import load_ability_classes

try:
    from compression import zstd  # Python 3.14+
except ImportError:  # pragma: no cover
    import zstandard as zstd  # type: ignore[no-redef]

FIXTURE_PATH = Path(__file__).parent / "fixtures" / "synthetic_dataset.json"


def _make_state(
    game_id: str,
    map_name: str,
    bounds: dict[str, Any],
    round_num: int,
    sides: dict[str, str],
    op_holder: str | None,
    plant_pos: tuple[float, float] | None = None,
) -> dict[str, Any]:
    players_alpha = [
        {
            "id": "p-alpha-1",
            "position": {"x": 38.0, "y": 8.0},
            "character": {"id": "jett"},
            "inventory": {"items": [{"id": "operator", "quantity": 1}]}
            if op_holder == "p-alpha-1"
            else {"items": []},
        },
        {
            "id": "p-alpha-2",
            "position": {"x": 20.0, "y": 5.0},
            "character": {"id": "cypher"},
            "inventory": {"items": [{"id": "operator", "quantity": 1}]}
            if op_holder == "p-alpha-2"
            else {"items": []},
        },
    ]
    bx, by = plant_pos if plant_pos else (-30.0, 0.0)
    players_beta = [
        {
            "id": "p-beta-1",
            "position": {"x": bx, "y": by},
            "character": {"id": "jett"},
            "inventory": {"items": []},
        }
    ]
    segment = {
        "id": f"round-{round_num}",
        "sequenceNumber": round_num,
        "teams": [{"id": tid, "side": side} for tid, side in sides.items()],
    }
    return {
        "id": "990001",
        "games": [
            {
                "id": game_id,
                "map": {"name": map_name, "bounds": bounds},
                "segments": [segment],
                "teams": [
                    {"id": "team-alpha", "players": players_alpha},
                    {"id": "team-beta", "players": players_beta},
                ],
            }
        ],
    }


def _materialize_fixture(data_dir: Path) -> None:
    raw = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
    meta_dir = data_dir / "meta"
    meta_dir.mkdir(parents=True, exist_ok=True)
    fields = [
        "title",
        "series_id",
        "game_id",
        "game_number",
        "team1_id",
        "team1_name",
        "team1_score",
        "team2_id",
        "team2_name",
        "team2_score",
        "winner_team_id",
        "map",
        "patch",
        "started_at",
        "session_valid",
    ]
    with (meta_dir / "games.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        for g in raw["games"]:
            writer.writerow(
                {
                    **g,
                    "title": "val",
                    "game_number": 1,
                    "winner_team_id": g["team1_id"],
                    "session_valid": str(g["session_valid"]),
                }
            )
    with (meta_dir / "series.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["series_id", "title"])
        writer.writeheader()
        writer.writerow({"series_id": "990001", "title": "val"})

    game = raw["games"][0]
    gid = game["game_id"]
    bounds = raw["bounds"]
    delta = {"id": "990001", "games": [{"id": gid}]}
    envelopes: list[dict[str, Any]] = []
    supp_rows: list[dict[str, Any]] = []
    seq = 1

    def push(at: str, *events: dict[str, Any]) -> None:
        nonlocal seq
        envelopes.append(
            {"id": f"env-{seq}", "occurredAt": at, "sequenceNumber": seq, "events": list(events)}
        )
        seq += 1

    for r in raw["series_990001"]["rounds"]:
        n = r["number"]
        rid = f"round-{n}"
        sides = r["sides"]
        start_state = _make_state(gid, game["map"], bounds, n, sides, r["alpha_op_start"])
        end_state = _make_state(
            gid,
            game["map"],
            bounds,
            n,
            sides,
            r["alpha_op_end"],
            plant_pos=(r["plant"]["x"], r["plant"]["y"]),
        )
        push(
            r["freeze_at"],
            {
                "id": f"gsr-{n}",
                "type": "game-started-round",
                "actor": {"type": "game", "id": gid},
                "target": {"type": "round", "id": rid, "state": {"sequenceNumber": n}},
                "seriesStateDelta": delta,
            },
            {
                "id": f"rsf-{n}",
                "type": "round-started-freezetime",
                "actor": {"type": "round", "id": rid},
                "target": {"type": "freezetime", "id": f"freezetime-{n}"},
                "includesFullState": True,
                "seriesState": start_state,
                "seriesStateDelta": delta,
            },
        )
        # Extra position snapshots at start of live round so silhouette min_count=3 is satisfied
        push(
            r["live_at"],
            {
                "id": f"ref-{n}",
                "type": "round-ended-freezetime",
                "actor": {"type": "round", "id": rid},
                "target": {"type": "freezetime", "id": f"freezetime-{n}"},
                "includesFullState": True,
                "seriesState": start_state,
                "seriesStateDelta": delta,
            },
        )
        for c in r["casts"]:
            push(
                c["at"],
                {
                    "id": c["event_id"],
                    "type": "player-used-ability",
                    "actor": {
                        "type": "player",
                        "id": c["player"],
                        "state": {"teamId": c["team"], "side": c["side"]},
                    },
                    "target": {"type": "ability", "id": c["ability"]},
                    "seriesState": start_state,
                    "seriesStateDelta": delta,
                },
            )
            half = c["gap_ms"] // 2
            supp_rows.append(
                {
                    "series_id": "990001",
                    "game_id": gid,
                    "grid_event_id": c["event_id"],
                    "in_grid": True,
                    "occurred_at": c["at"],
                    "player_id": c["player"],
                    "ability": c["ability"],
                    "slot": c["slot"],
                    "charges_consumed": 1,
                    "frame_before": {"offset_ms": -half},
                    "frame_after": {"offset_ms": c["gap_ms"] - half},
                    "interpolated": {
                        "position": {"x": c["x"], "y": c["y"], "z": 0.0},
                        "view": {"x": c["vx"], "y": c["vy"], "z": 0.0},
                    },
                    "quality": "ok",
                }
            )
        p = r["plant"]
        push(
            p["at"],
            {
                "id": f"plant-{n}",
                "type": "player-completed-plantBomb",
                "actor": {
                    "type": "player",
                    "id": p["player"],
                    "state": {"game": {"position": {"x": p["x"], "y": p["y"]}}},
                },
                "target": {"type": "objective", "id": "plantBomb"},
                "includesFullState": True,
                "seriesState": end_state,
                "seriesStateDelta": delta,
            },
        )
        push(
            r["end_at"],
            {
                "id": f"won-{n}",
                "type": "team-won-round",
                "actor": {"type": "team", "id": r["winner"]},
                "target": {
                    "type": "round",
                    "id": rid,
                    "stateDelta": {
                        "teams": [{"id": r["winner"], "won": True, "winType": "opponentEliminated"}]
                    },
                },
                "seriesStateDelta": delta,
            },
            {
                "id": f"ger-{n}",
                "type": "game-ended-round",
                "actor": {"type": "game", "id": gid},
                "target": {"type": "round", "id": rid},
                "includesFullState": True,
                "seriesState": end_state,
                "seriesStateDelta": delta,
            },
        )

    feed = data_dir / "val" / "events_990001_grid.jsonl.zst"
    feed.parent.mkdir(parents=True, exist_ok=True)
    with zstd.open(feed, "wt", encoding="utf-8") as f:
        for env in envelopes:
            f.write(json.dumps(env) + "\n")
    supp = data_dir / "val-ability-supplements" / "990001.jsonl.zst"
    supp.parent.mkdir(parents=True, exist_ok=True)
    with zstd.open(supp, "wt", encoding="utf-8") as f:
        for row in supp_rows:
            f.write(json.dumps(row) + "\n")


def test_end_to_end_build_from_synthetic_fixture(tmp_path: Path) -> None:
    data_dir = tmp_path / "data"
    out_dir = tmp_path / "out"
    cache_dir = tmp_path / "cache"
    _materialize_fixture(data_dir)

    thresholds = load_thresholds()
    classes = load_ability_classes()
    report = build(
        data_dir,
        out_dir,
        cache_dir,
        ["team-alpha", "team-beta"],
        thresholds,
        classes,
        workers=1,
        log=lambda _msg: None,
    )
    assert report.series_pass1 == 1 and report.series_pass2 == 1

    index = json.loads((out_dir / "index.json").read_text(encoding="utf-8"))
    assert {t["team_id"] for t in index["teams"]} == {"team-alpha", "team-beta"}
    assert (out_dir / "maps" / "lotus.json").exists()
    assert (out_dir / "maps_meta.json").exists()
    assert (out_dir / "landing.json").exists()

    alpha = json.loads((out_dir / "teams" / "team-alpha.json").read_text(encoding="utf-8"))
    lotus = alpha["maps"]["lotus"]
    assert lotus["rounds"] == {"defender": 2}
    assert lotus["utility"][0]["rounds_with"] == 1
    assert lotus["utility"][0]["rounds_available"] == 2
    assert lotus["operator"]["defender"]["bought"] == 1
    assert lotus["operator"]["defender"]["handoffs_in_round"] == 1
    assert lotus["operator"]["defender"]["handoff_targets"] == [
        {"player": "p-alpha-2", "agent": "cypher", "count": 1}
    ]
