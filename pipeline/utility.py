"""Utility casts: join the ability supplement to GRID cast events, assign rounds, and classify.

Join keys (supplement README): `grid_event_id` = GRID `player-used-ability` event ID. Only rows
with `in_grid` true and `quality == "ok"` give a position. Other rows are counted in JoinStats so
the validation report shows what was dropped and why.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

import yaml

from pipeline.geometry import normalize
from pipeline.replay import game_id_of
from pipeline.rounds import Envelope, Event, Round, parse_time

ABILITY_CLASS_FILE = Path(__file__).resolve().parent.parent / "config" / "abilities.yaml"
ULTIMATE_SLOT = "ULTIMATE"


@dataclass(frozen=True)
class FeedCast:
    """A GRID `player-used-ability` event, reduced to the fields the join needs."""

    grid_event_id: str
    game_id: str | None
    player_id: str | None
    team_id: str | None
    ability: str | None


@dataclass(frozen=True)
class Cast:
    series_id: str
    game_id: str
    round_number: int
    team_id: str | None
    side: str | None
    player_id: str | None
    ability: str | None
    slot: str
    ability_class: str
    time_in_round: float  # seconds from the round's live start; negative = buy phase
    x: float
    y: float
    u: float  # x normalized to the map bounds
    v: float  # y normalized to the map bounds
    map_name: str | None
    frame_gap_ms: int | None  # spacing of the movement samples around the cast (1000 = 1 Hz)
    view_x: float | None = None  # horizontal aim direction, unit length
    view_y: float | None = None


@dataclass
class JoinStats:
    rows: int = 0
    not_in_grid: int = 0
    no_feed_event: int = 0
    quality_excluded: int = 0
    invalid_session: int = 0  # game whose GRID session is not valid (session_valid false)
    no_round: int = 0
    no_bounds: int = 0
    kept: int = 0
    by_quality: dict[str, int] = field(default_factory=dict)


def load_ability_classes(path: Path = ABILITY_CLASS_FILE) -> dict[str, str]:
    """Map each listed ability slug to its class name."""
    with path.open(encoding="utf-8") as f:
        config = yaml.safe_load(f) or {}
    mapping: dict[str, str] = {}
    for class_name, slugs in (config.get("classes") or {}).items():
        for slug in slugs:
            if slug in mapping:
                raise ValueError(f"ability {slug!r} listed in two classes")
            mapping[slug] = class_name
    return mapping


def load_semi_placeables(path: Path = ABILITY_CLASS_FILE) -> tuple[str, ...]:
    """Return sorted ability slugs tagged as semi-placeable in `config/abilities.yaml`."""
    with path.open(encoding="utf-8") as f:
        config = yaml.safe_load(f) or {}
    return tuple(sorted(str(s) for s in (config.get("semi_placeable") or [])))


def classify(ability: str | None, slot: str, classes: dict[str, str]) -> str:
    if slot == ULTIMATE_SLOT:
        return "ultimate"
    return classes.get(ability or "", "other")


def feed_cast_from_event(event: Event) -> FeedCast | None:
    """Extract a `FeedCast` from a `player-used-ability` event, or None for other event types."""
    if event["type"] != "player-used-ability":
        return None
    actor = event.get("actor") or {}
    state = actor.get("state") or {}
    target = event.get("target") or {}
    return FeedCast(
        grid_event_id=event["id"],
        game_id=game_id_of(event),
        player_id=actor.get("id"),
        team_id=state.get("teamId"),
        ability=target.get("id"),
    )


def index_feed_casts(effective: Iterable[tuple[Envelope, Event]]) -> dict[str, FeedCast]:
    """Index the effective `player-used-ability` events by their event ID."""
    casts: dict[str, FeedCast] = {}
    for _envelope, event in effective:
        fc = feed_cast_from_event(event)
        if fc is not None:
            casts[fc.grid_event_id] = fc
    return casts


def _frame_gap_ms(row: dict[str, Any]) -> int | None:
    before, after = row.get("frame_before"), row.get("frame_after")
    if not before or not after:
        return None
    return int(after["offset_ms"]) - int(before["offset_ms"])


def _horizontal_view(interpolated: dict[str, Any]) -> tuple[float | None, float | None]:
    view = interpolated.get("view") or {}
    if "x" not in view or "y" not in view:
        return None, None
    vx, vy = float(view["x"]), float(view["y"])
    length = (vx * vx + vy * vy) ** 0.5
    if length == 0.0:
        return None, None
    return vx / length, vy / length


def find_round(rounds: list[Round], at: datetime) -> Round | None:
    """The round whose freezetime start to round end contains `at`. Casts between rounds are
    not matched."""
    for round_obj in rounds:
        if (
            round_obj.freezetime_start
            and round_obj.end
            and (round_obj.freezetime_start <= at <= round_obj.end)
        ):
            return round_obj
    return None


def join_casts(
    supplement_rows: Iterable[dict[str, Any]],
    feed: dict[str, FeedCast],
    rounds: list[Round],
    classes: dict[str, str],
    valid_game_ids: set[str] | None = None,
) -> tuple[list[Cast], JoinStats]:
    """Join supplement rows to feed casts and rounds. Returns the kept casts and the counts.

    If `valid_game_ids` is given, casts from any other game are counted as invalid_session and
    dropped, so GRID's session validity flag is honored.
    """
    stats = JoinStats()
    rounds_by_game: dict[str, list[Round]] = {}
    for round_obj in rounds:
        rounds_by_game.setdefault(round_obj.game_id, []).append(round_obj)

    kept: list[Cast] = []
    for row in supplement_rows:
        stats.rows += 1
        stats.by_quality[row.get("quality", "?")] = (
            stats.by_quality.get(row.get("quality", "?"), 0) + 1
        )
        if not row.get("in_grid") or not row.get("grid_event_id"):
            stats.not_in_grid += 1
            continue
        feed_cast = feed.get(row["grid_event_id"])
        if feed_cast is None or feed_cast.game_id is None:
            stats.no_feed_event += 1
            continue
        if valid_game_ids is not None and feed_cast.game_id not in valid_game_ids:
            stats.invalid_session += 1
            continue
        if row.get("quality") != "ok" or row.get("interpolated") is None:
            stats.quality_excluded += 1
            continue

        at = parse_time(row["occurred_at"])
        round_obj = find_round(rounds_by_game.get(feed_cast.game_id, []), at)
        if round_obj is None or round_obj.live_start is None:
            stats.no_round += 1
            continue
        if round_obj.bounds is None:
            stats.no_bounds += 1
            continue

        interp = row["interpolated"]["position"]
        x, y = float(interp["x"]), float(interp["y"])
        view_x, view_y = _horizontal_view(row["interpolated"])
        u, v = normalize(x, y, round_obj.bounds)
        slot = row.get("slot", "")
        kept.append(
            Cast(
                series_id=round_obj.series_id,
                game_id=feed_cast.game_id,
                round_number=round_obj.number,
                team_id=feed_cast.team_id,
                side=round_obj.sides.get(feed_cast.team_id or ""),
                player_id=feed_cast.player_id,
                ability=feed_cast.ability,
                slot=slot,
                ability_class=classify(feed_cast.ability, slot, classes),
                time_in_round=(at - round_obj.live_start).total_seconds(),
                x=x,
                y=y,
                u=u,
                v=v,
                map_name=round_obj.map_name,
                frame_gap_ms=_frame_gap_ms(row),
                view_x=view_x,
                view_y=view_y,
            )
        )
    stats.kept = len(kept)
    return kept, stats
