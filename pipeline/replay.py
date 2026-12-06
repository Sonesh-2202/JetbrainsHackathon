"""Event replay: cancels reversed events (`!` types) and yields the effective event stream.

Rule (docs/data-notes.md): a `!` event undoes the most recent un-reversed event with the same
(base type, actor id, target id). Both the reversal and the event it undoes are dropped.
The plan is built in a first streaming pass that keeps only IDs and keys, so no full state
is held in memory. A second pass then applies the plan.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from typing import Any

Envelope = dict[str, Any]
Event = dict[str, Any]
ReplayKey = tuple[str, str | None, str | None]


def base_type(event_type: str) -> str:
    """`series-!started-game` -> `series-started-game`."""
    return event_type.replace("!", "")


def is_reversal(event_type: str) -> bool:
    return "!" in event_type


def replay_key(event: Event) -> ReplayKey:
    actor = event.get("actor") or {}
    target = event.get("target") or {}
    return (base_type(event["type"]), actor.get("id"), target.get("id"))


@dataclass
class ReplayPlan:
    """IDs to drop, plus counts for the validation report."""

    cancelled: set[str] = field(default_factory=set)
    reversals: int = 0
    orphan_reversals: int = 0
    # Games that GRID started and then rolled back (`series-!started-game`). Their events are
    # reversed too, and they never appear in meta/games.csv.
    rolled_back_games: set[str] = field(default_factory=set)


def plan_replay(envelopes: Iterable[Envelope]) -> ReplayPlan:
    """First pass: match each reversal to the latest un-reversed event with the same key."""
    plan = ReplayPlan()
    open_events: dict[ReplayKey, list[str]] = defaultdict(list)
    for envelope in envelopes:
        for event in envelope["events"]:
            if not is_reversal(event["type"]):
                open_events[replay_key(event)].append(event["id"])
                continue
            plan.reversals += 1
            stack = open_events.get(replay_key(event))
            if stack:
                plan.cancelled.add(stack.pop())
                plan.cancelled.add(event["id"])
                if base_type(event["type"]) == "series-started-game":
                    plan.rolled_back_games.add(event["target"]["id"])
            else:
                # Left in the stream: an unmatched reversal is a data oddity to report, not hide.
                plan.orphan_reversals += 1
    return plan


def effective_events(
    envelopes: Iterable[Envelope], plan: ReplayPlan
) -> Iterator[tuple[Envelope, Event]]:
    """Second pass: yield (envelope, event) pairs that survive the plan, in stream order."""
    for envelope in envelopes:
        for event in envelope["events"]:
            if event["id"] not in plan.cancelled:
                yield envelope, event


def game_id_of(event: Event) -> str | None:
    """Game ID for an event, read from its state delta, falling back to the full state."""
    delta_games = (event.get("seriesStateDelta") or {}).get("games") or []
    if delta_games and delta_games[0].get("id"):
        return delta_games[0]["id"]
    state_games = (event.get("seriesState") or {}).get("games") or []
    if state_games:
        return state_games[-1].get("id")
    return None
