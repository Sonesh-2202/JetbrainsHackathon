"""Tests for replay, rounds, utility join and geometry using hand-made synthetic events only.

Nothing here is derived from licensed data. The shapes mirror docs/data-notes.md.
"""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from pipeline.geometry import bin_points, normalize, time_bucket
from pipeline.replay import effective_events, plan_replay
from pipeline.rounds import OVERTIME_FIRST_ROUND, extract_rounds
from pipeline.utility import (
    Cast,
    FeedCast,
    classify,
    index_feed_casts,
    join_casts,
    load_ability_classes,
)

GAME = "game-1"
T_A, T_B = "team-a", "team-b"
BOUNDS = {"min": {"x": -100.0, "y": -50.0}, "max": {"x": 100.0, "y": 50.0}}


def env(seq: int, at: str, *events: dict) -> dict:
    return {"id": f"env-{seq}", "occurredAt": at, "sequenceNumber": seq, "events": list(events)}


def ev(eid: str, etype: str, actor: dict, target: dict, **extra: object) -> dict:
    return {"id": eid, "type": etype, "actor": actor, "target": target, **extra}


def freezetime_full(round_id: str, sides: dict[str, str], number: int) -> dict:
    segment = {
        "id": round_id,
        "sequenceNumber": number,
        "teams": [{"id": tid, "side": side} for tid, side in sides.items()],
    }
    game = {"id": GAME, "map": {"name": "Lotus", "bounds": BOUNDS}, "segments": [segment]}
    return {"id": "series-1", "games": [game]}


def one_round(number: int, t0: int, winner: str, sides: dict[str, str]) -> list[dict]:
    """Synthetic round `number`, starting at second `t0` of 2025-01-01 12:00."""
    rid = f"round-{number}"
    base = f"2025-01-01T12:00:{t0:02d}.000Z"
    live = f"2025-01-01T12:00:{t0 + 5:02d}.000Z"
    end = f"2025-01-01T12:00:{t0 + 40:02d}.000Z"
    game_actor = {"type": "game", "id": GAME}
    return [
        env(
            number * 10,
            base,
            ev(
                f"gsr-{number}",
                "game-started-round",
                game_actor,
                {"type": "round", "id": rid, "state": {"sequenceNumber": number}},
            ),
        ),
        env(
            number * 10 + 1,
            base,
            ev(
                f"rsf-{number}",
                "round-started-freezetime",
                {"type": "round", "id": rid},
                {"type": "freezetime", "id": f"freezetime-{number}"},
                includesFullState=True,
                seriesState=freezetime_full(rid, sides, number),
                seriesStateDelta={"id": "series-1", "games": [{"id": GAME}]},
            ),
        ),
        env(
            number * 10 + 2,
            live,
            ev(
                f"ref-{number}",
                "round-ended-freezetime",
                {"type": "round", "id": rid},
                {"type": "freezetime", "id": f"freezetime-{number}"},
                seriesStateDelta={"id": "series-1", "games": [{"id": GAME}]},
            ),
        ),
        env(
            number * 10 + 3,
            end,
            ev(
                f"won-{number}",
                "team-won-round",
                {"type": "team", "id": winner},
                {
                    "type": "round",
                    "id": rid,
                    "stateDelta": {
                        "teams": [{"id": winner, "won": True, "winType": "timeExpired"}]
                    },
                },
                seriesStateDelta={"id": "series-1", "games": [{"id": GAME}]},
            ),
            ev(
                f"ger-{number}",
                "game-ended-round",
                game_actor,
                {"type": "round", "id": rid},
                seriesStateDelta={"id": "series-1", "games": [{"id": GAME}]},
            ),
        ),
    ]


# ---------- replay ----------


def _cast_event(eid: str, player: str, ability: str) -> dict:
    return ev(
        eid,
        "player-used-ability",
        {"type": "player", "id": player, "state": {"teamId": T_A}},
        {"type": "ability", "id": ability},
        seriesStateDelta={"id": "series-1", "games": [{"id": GAME}]},
    )


def _reverse(eid: str, player: str, ability: str) -> dict:
    return ev(
        eid,
        "player-!used-ability",
        {"type": "player", "id": player},
        {"type": "ability", "id": ability},
    )


def test_reversal_cancels_latest_matching_event() -> None:
    envelopes = [
        env(1, "t", _cast_event("c1", "p1", "trapwire")),
        env(2, "t", _cast_event("c2", "p1", "trapwire")),
        env(3, "t", _reverse("r1", "p1", "trapwire")),
    ]
    plan = plan_replay(envelopes)
    assert plan.cancelled == {"c2", "r1"}
    assert plan.reversals == 1 and plan.orphan_reversals == 0
    kept = [e["id"] for _, e in effective_events(envelopes, plan)]
    assert kept == ["c1"]


def test_reversal_with_different_key_is_orphan() -> None:
    envelopes = [
        env(1, "t", _cast_event("c1", "p1", "trapwire")),
        env(2, "t", _reverse("r1", "p2", "trapwire")),
    ]
    plan = plan_replay(envelopes)
    assert plan.cancelled == set()
    assert plan.orphan_reversals == 1


def test_two_reversals_unwind_in_stack_order() -> None:
    envelopes = [
        env(1, "t", _cast_event("c1", "p1", "trapwire")),
        env(2, "t", _cast_event("c2", "p1", "trapwire")),
        env(3, "t", _reverse("r1", "p1", "trapwire")),
        env(4, "t", _reverse("r2", "p1", "trapwire")),
    ]
    plan = plan_replay(envelopes)
    assert plan.cancelled == {"c1", "c2", "r1", "r2"}


# ---------- rounds ----------


def test_round_fields_from_lifecycle_events() -> None:
    envelopes = one_round(1, 0, T_A, {T_A: "attacker", T_B: "defender"})
    plan = plan_replay(envelopes)
    rounds = extract_rounds("series-1", effective_events(envelopes, plan))
    assert len(rounds) == 1
    r = rounds[0]
    assert r.number == 1 and r.game_id == GAME and r.map_name == "Lotus"
    assert r.sides == {T_A: "attacker", T_B: "defender"}
    assert r.winner_id == T_A and r.win_type == "timeExpired"
    assert r.bounds == (-100.0, -50.0, 100.0, 50.0)
    assert (r.live_start - r.freezetime_start).total_seconds() == 5
    assert r.complete and not r.overtime


def test_overtime_flag_starts_at_round_25() -> None:
    envelopes = one_round(OVERTIME_FIRST_ROUND, 0, T_B, {T_A: "defender", T_B: "attacker"})
    plan = plan_replay(envelopes)
    (r,) = extract_rounds("series-1", effective_events(envelopes, plan))
    assert r.overtime


def test_round_without_winner_is_incomplete() -> None:
    envelopes = one_round(2, 0, T_A, {T_A: "attacker", T_B: "defender"})
    envelopes = [
        e for e in envelopes if not any(x["type"] == "team-won-round" for x in e["events"])
    ]
    plan = plan_replay(envelopes)
    (r,) = extract_rounds("series-1", effective_events(envelopes, plan))
    assert r.winner_id is None and not r.complete


def test_reversed_round_start_is_dropped() -> None:
    envelopes = one_round(1, 0, T_A, {T_A: "attacker", T_B: "defender"})
    rev = ev(
        "gsr-rev",
        "game-!started-round",
        {"type": "game", "id": GAME},
        {"type": "round", "id": "round-1", "state": {"sequenceNumber": 1}},
    )
    envelopes.append(env(99, "2025-01-01T12:00:59.000Z", rev))
    plan = plan_replay(envelopes)
    assert {"gsr-1", "gsr-rev"} <= plan.cancelled


# ---------- utility ----------


CLASSES = {"trapwire": "placeable", "toxic-screen": "smoke"}


def _supp(
    eid: str,
    quality: str = "ok",
    in_grid: bool = True,
    at: str = "2025-01-01T12:00:10.000Z",
    x: float = 0.0,
    y: float = 0.0,
    slot: str = "ABILITY_1",
) -> dict:
    return {
        "grid_event_id": eid,
        "in_grid": in_grid,
        "occurred_at": at,
        "slot": slot,
        "quality": quality,
        "interpolated": {"position": {"x": x, "y": y, "z": 0.0}}
        if quality != "missing_both"
        else None,
    }


def test_join_keeps_ok_rows_and_counts_exclusions() -> None:
    envelopes = one_round(1, 0, T_A, {T_A: "attacker", T_B: "defender"})
    cast_env = env(
        50,
        "2025-01-01T12:00:10.000Z",
        _cast_event("c-ok", "p1", "trapwire"),
        _cast_event("c-gap", "p1", "toxic-screen"),
        _cast_event("c-nogrid", "p1", "trapwire"),
        _cast_event("c-ult", "p2", "trapwire"),
        _cast_event("c-pre", "p1", "spycam"),
    )
    envelopes.append(cast_env)
    plan = plan_replay(envelopes)
    rounds = extract_rounds("series-1", effective_events(envelopes, plan))
    feed = index_feed_casts(effective_events(envelopes, plan))
    rows = [
        _supp("c-ok", x=0.0, y=0.0),
        _supp("c-gap", quality="gap_exceeded"),
        _supp("c-nogrid", in_grid=False),
        _supp("c-ult", x=50.0, y=-25.0, slot="ULTIMATE"),
        _supp("c-missing", at="2025-01-01T12:00:10.000Z"),  # not in the feed: no_feed_event
        _supp(
            "c-pre", at="2025-01-01T12:00:02.000Z", x=-100.0, y=-50.0, slot="GRENADE"
        ),  # buy phase
    ]
    casts, stats = join_casts(rows, feed, rounds, CLASSES)
    assert stats.rows == 6
    assert stats.not_in_grid == 1
    assert stats.quality_excluded == 1
    assert stats.no_feed_event == 1
    assert stats.kept == 3
    by_ability = {(c.ability, c.slot): c for c in casts}
    ok = by_ability[("trapwire", "ABILITY_1")]
    assert ok.ability_class == "placeable"
    assert ok.side == "attacker" and ok.round_number == 1
    assert ok.time_in_round == pytest.approx(5.0)  # cast at :10, live start at :05
    ult = [c for c in casts if c.slot == "ULTIMATE"][0]
    assert (
        ult.ability_class == "ultimate"
        and ult.u == pytest.approx(0.75)
        and ult.v == pytest.approx(0.25)
    )


def test_time_in_round_sign_is_negative_in_buy_phase() -> None:
    envelopes = one_round(1, 0, T_A, {T_A: "attacker", T_B: "defender"})
    envelopes.append(env(50, "2025-01-01T12:00:02.000Z", _cast_event("c-pre", "p1", "trapwire")))
    plan = plan_replay(envelopes)
    rounds = extract_rounds("series-1", effective_events(envelopes, plan))
    feed = index_feed_casts(effective_events(envelopes, plan))
    casts, _ = join_casts([_supp("c-pre", at="2025-01-01T12:00:02.000Z")], feed, rounds, CLASSES)
    assert len(casts) == 1
    # freezetime starts at :00, live start at :05, cast at :02 -> -3 s
    assert casts[0].time_in_round == pytest.approx(-3.0)


def test_classify_uses_ultimate_slot_then_config() -> None:
    assert classify("trapwire", "ULTIMATE", CLASSES) == "ultimate"
    assert classify("trapwire", "ABILITY_1", CLASSES) == "placeable"
    assert classify("unknown-slug", "GRENADE", CLASSES) == "other"
    assert classify(None, "GRENADE", CLASSES) == "other"


def test_shipped_ability_config_has_no_duplicate_slugs() -> None:
    mapping = load_ability_classes()
    assert mapping["trapwire"] == "placeable"
    assert mapping["toxic-screen"] == "placeable"  # corrected by the data check
    assert len(mapping) == len(set(mapping))


def test_index_feed_casts_reads_player_team_and_slug() -> None:
    envelopes = [env(1, "t", _cast_event("c1", "p9", "spycam"))]
    feed = index_feed_casts(effective_events(envelopes, plan_replay(envelopes)))
    assert feed["c1"] == FeedCast(
        grid_event_id="c1", game_id=GAME, player_id="p9", team_id=T_A, ability="spycam"
    )


# ---------- geometry ----------


def test_normalize_maps_bounds_to_unit_square() -> None:
    assert normalize(-100.0, -50.0, (-100.0, -50.0, 100.0, 50.0)) == (0.0, 0.0)
    assert normalize(100.0, 50.0, (-100.0, -50.0, 100.0, 50.0)) == (1.0, 1.0)
    u, v = normalize(150.0, 0.0, (-100.0, -50.0, 100.0, 50.0))
    assert u > 1.0 and v == 0.5


@pytest.mark.parametrize(
    ("seconds", "bucket"),
    [(-3.0, "pre-round"), (0.0, "0-20s"), (19.9, "0-20s"), (20.0, "20-40s"), (40.0, "40s+")],
)
def test_time_bucket_edges(seconds: float, bucket: str) -> None:
    assert time_bucket(seconds) == bucket


def test_bin_points_counts_and_skips_outside() -> None:
    grid = bin_points([(0.0, 0.0), (0.99, 0.99), (1.0, 1.0), (1.5, 0.5)], bins=2)
    assert grid == [[1, 0], [0, 2]]
    with pytest.raises(ValueError):
        bin_points([], bins=0)


def test_rolled_back_game_is_recorded_and_its_casts_are_reversed() -> None:
    start = ev(
        "start-rb",
        "series-started-game",
        {"type": "series", "id": "series-1"},
        {"type": "game", "id": "game-rb"},
    )
    rollback = ev(
        "rb-1",
        "series-!started-game",
        {"type": "series", "id": "series-1"},
        {"type": "game", "id": "game-rb"},
    )
    envelopes = [env(1, "t", start), env(2, "t", rollback)]
    plan = plan_replay(envelopes)
    assert plan.rolled_back_games == {"game-rb"}
    assert plan.cancelled == {"start-rb", "rb-1"}


def test_join_counts_casts_from_invalid_sessions_separately() -> None:
    envelopes = one_round(1, 0, T_A, {T_A: "attacker", T_B: "defender"})
    envelopes.append(env(50, "2025-01-01T12:00:10.000Z", _cast_event("c-ok", "p1", "trapwire")))
    plan = plan_replay(envelopes)
    rounds = extract_rounds("series-1", effective_events(envelopes, plan))
    feed = index_feed_casts(effective_events(envelopes, plan))
    rows = [_supp("c-ok")]
    casts, stats = join_casts(rows, feed, rounds, CLASSES, valid_game_ids={"some-other-game"})
    assert casts == []
    assert stats.invalid_session == 1 and stats.no_round == 0 and stats.kept == 0
    casts, stats = join_casts(rows, feed, rounds, CLASSES, valid_game_ids={GAME})
    assert len(casts) == 1 and stats.invalid_session == 0


def _synthetic_cast(slug: str, u: float, v: float, time_in_round: float, map_name: str) -> Cast:
    return Cast(
        series_id="s",
        game_id="g",
        round_number=1,
        team_id=T_A,
        side="attacker",
        player_id="p",
        ability=slug,
        slot="ABILITY_1",
        ability_class="other",
        time_in_round=time_in_round,
        x=0.0,
        y=0.0,
        u=u,
        v=v,
        map_name=map_name,
        frame_gap_ms=200,
    )


def test_profile_separates_repeated_setup_from_spread_casts() -> None:
    from pipeline.classcheck import profile_slugs

    casts = []
    for _ in range(40):  # same spot every round, in the buy phase
        casts.append(_synthetic_cast("trapwire", 0.31, 0.62, -4.0, "lotus"))
    for i in range(40):  # spread over the map, mid-round
        casts.append(
            _synthetic_cast("dash", (i % 10) / 10 + 0.05, (i // 10) / 4 + 0.05, 25.0, "lotus")
        )
    by_slug = {p.slug: p for p in profile_slugs(casts)}
    assert by_slug["trapwire"].pre_round_share == pytest.approx(1.0)
    assert by_slug["trapwire"].top_cell_share == pytest.approx(1.0)
    assert by_slug["dash"].pre_round_share == pytest.approx(0.0)
    assert by_slug["dash"].top_cell_share is not None and by_slug["dash"].top_cell_share < 0.5


def test_timestamps_are_utc_aware() -> None:
    from pipeline.rounds import parse_time

    assert parse_time("2025-01-16T21:56:54.707Z").tzinfo == UTC
    assert parse_time("2025-01-16T21:56:54.707Z") == datetime(
        2025, 1, 16, 21, 56, 54, 707000, tzinfo=UTC
    )
