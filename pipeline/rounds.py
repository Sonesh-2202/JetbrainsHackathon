"""Round model: number, per-team side, live start, end, winner, half and overtime.

Sides come from the full state at `round-started-freezetime`, because the feed's per-game
`side` is the side at the END of the game (docs/data-notes.md). Times come from the envelope
`occurredAt` of the lifecycle events.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from pipeline.replay import game_id_of

Envelope = dict[str, Any]
Event = dict[str, Any]

# Rounds 1-24 are regulation. From round 25 on the sides alternate every round (overtime).
OVERTIME_FIRST_ROUND = 25


@dataclass
class Round:
    series_id: str
    game_id: str
    number: int
    map_name: str | None = None
    bounds: tuple[float, float, float, float] | None = None  # min_x, min_y, max_x, max_y
    freezetime_start: datetime | None = None
    live_start: datetime | None = None
    end: datetime | None = None
    sides: dict[str, str] = field(default_factory=dict)
    winner_id: str | None = None
    win_type: str | None = None

    @property
    def overtime(self) -> bool:
        return self.number >= OVERTIME_FIRST_ROUND

    @property
    def complete(self) -> bool:
        """A round counts only when it has a live start and a recorded winner."""
        return self.live_start is not None and self.winner_id is not None


def parse_time(value: str) -> datetime:
    """Parse a GRID UTC timestamp such as `2025-01-16T21:56:54.707Z`."""
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _round_number(event_target: dict[str, Any]) -> int | None:
    state = event_target.get("state") or {}
    number = state.get("sequenceNumber") or event_target.get("stateDelta", {}).get("sequenceNumber")
    if number is None and str(event_target.get("id", "")).startswith("round-"):
        number = int(str(event_target["id"]).split("-", 1)[1])
    return int(number) if number is not None else None


def _find_round_segment(
    state: dict[str, Any], game_id: str, round_id: str
) -> dict[str, Any] | None:
    for game in state.get("games") or []:
        if game.get("id") != game_id:
            continue
        for segment in game.get("segments") or []:
            if segment.get("id") == round_id:
                return segment
    return None


def extract_rounds(series_id: str, effective: Iterable[tuple[Envelope, Event]]) -> list[Round]:
    """Build rounds from effective (reversal-free) events of one series, in stream order."""
    rounds: dict[tuple[str, str], Round] = {}

    def get(game_id: str, round_id: str, number: int | None = None) -> Round:
        key = (game_id, round_id)
        if key not in rounds:
            rounds[key] = Round(series_id=series_id, game_id=game_id, number=number or 0)
        return rounds[key]

    for envelope, event in effective:
        etype = event["type"]
        if etype not in {
            "game-started-round",
            "round-started-freezetime",
            "round-ended-freezetime",
            "team-won-round",
            "game-ended-round",
        }:
            continue
        at = parse_time(envelope["occurredAt"])
        game_id = game_id_of(event)
        target = event.get("target") or {}
        actor = event.get("actor") or {}
        if etype == "game-started-round":
            # The game is the actor and the round is the target. The round number is only
            # stated on this event.
            get(actor["id"], target["id"], _round_number(target))
            continue
        # Freezetime events have the round as actor and the freezetime segment as target.
        # Every other event here has the round as target.
        round_id = actor.get("id") if etype.startswith("round-") else target.get("id")
        if game_id is None or round_id is None:
            continue
        round_obj = get(game_id, round_id)

        if etype == "round-started-freezetime":
            round_obj.freezetime_start = at
            if event.get("includesFullState"):
                state = event.get("seriesState") or {}
                segment = _find_round_segment(state, game_id, round_id)
                if segment is not None:
                    round_obj.number = segment.get("sequenceNumber") or round_obj.number
                    round_obj.sides = {
                        team["id"]: team["side"]
                        for team in segment.get("teams") or []
                        if team.get("side")
                    }
                for game in state.get("games") or []:
                    if game.get("id") == game_id:
                        round_obj.map_name = (game.get("map") or {}).get("name")
                        bounds = (game.get("map") or {}).get("bounds") or {}
                        if bounds:
                            round_obj.bounds = (
                                float(bounds["min"]["x"]),
                                float(bounds["min"]["y"]),
                                float(bounds["max"]["x"]),
                                float(bounds["max"]["y"]),
                            )
        elif etype == "round-ended-freezetime":
            round_obj.live_start = at
        elif etype == "team-won-round":
            for team in (target.get("stateDelta") or {}).get("teams") or []:
                if team.get("won") is True:
                    round_obj.winner_id = team["id"]
                    round_obj.win_type = team.get("winType")
        elif etype == "game-ended-round":
            round_obj.end = at

    ordered = sorted(rounds.values(), key=lambda r: (r.game_id, r.number))
    return [r for r in ordered if r.number > 0]
