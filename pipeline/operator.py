"""Operator possession: holders from inventory snapshots, handoffs, and forward/passive labels.

Facts from docs/data-notes.md: the item id is `operator`, it appears in
`players[].inventory.items[]` with `quantity`, and inventory is authoritative at the
`round-ended-freezetime` snapshot (live start of the round). Pick-ups and drops are the
`player-pickedUp-item` / `player-dropped-item` events with `target.id == "operator"`.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

OPERATOR_ITEM = "operator"


def holders_in_state(state: Mapping[str, Any], game_id: str) -> dict[str, str]:
    """Map player ID to team ID for every player holding an Operator in the given game."""
    holders: dict[str, str] = {}
    for game in state.get("games") or []:
        if game.get("id") != game_id:
            continue
        for team in game.get("teams") or []:
            team_id = team.get("id")
            for player in team.get("players") or []:
                items = (player.get("inventory") or {}).get("items") or []
                for item in items:
                    if item.get("id") == OPERATOR_ITEM and int(item.get("quantity") or 0) > 0:
                        holders[player["id"]] = team_id
    return holders


def classify_hold(distance_to_site: float, forward_max: float) -> str:
    """'forward' when the holder is close to the planted site centre, otherwise 'passive'.
    Both labels are relative to a defended site, so the caller must only use defender samples in
    rounds that have a plant."""
    return "forward" if distance_to_site < forward_max else "passive"


class OperatorTracker:
    """Tracks the holder of the Operator per team within one round.

    `start_round` sets holders from an inventory snapshot. `pick_up` and `drop` follow the item
    events. `pick_up` returns True when the item passes to a different player than the last one
    who held it in this round (a handoff).
    """

    def __init__(self) -> None:
        self.holder: dict[str, str | None] = {}
        self.last_holder: dict[str, str | None] = {}

    def start_round(self, holders: Mapping[str, str], teams: list[str]) -> dict[str, str | None]:
        """Set holders from a snapshot. Returns the team -> holder map at the round start."""
        self.holder = {team: None for team in teams}
        for player, team in holders.items():
            self.holder[team] = player
        self.last_holder = {team: holder for team, holder in self.holder.items()}
        return dict(self.holder)

    def pick_up(self, team: str, player: str) -> bool:
        previous = self.last_holder.get(team)
        handoff = previous is not None and previous != player
        self.holder[team] = player
        self.last_holder[team] = player
        return handoff

    def drop(self, team: str, player: str) -> None:
        if self.holder.get(team) == player:
            self.holder[team] = None
