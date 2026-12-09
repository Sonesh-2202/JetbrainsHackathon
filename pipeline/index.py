"""Index of VALORANT series and games from the data repo's meta tables. Teams are matched by ID."""

from __future__ import annotations

import csv
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class GameRow:
    series_id: str
    game_id: str
    game_number: int
    map_name: str
    team1_id: str
    team2_id: str
    team1_score: int
    team2_score: int
    winner_team_id: str | None
    session_valid: bool
    patch: str = ""
    started_at: str = ""
    team1_name: str = ""
    team2_name: str = ""


def load_val_games(data_dir: Path) -> list[GameRow]:
    """All VALORANT games in meta/games.csv. Rows are returned as they appear in the file."""
    rows: list[GameRow] = []
    with (data_dir / "meta" / "games.csv").open(encoding="utf-8", newline="") as f:
        for raw in csv.DictReader(f):
            if raw["title"] != "val":
                continue
            rows.append(
                GameRow(
                    series_id=raw["series_id"],
                    game_id=raw["game_id"],
                    game_number=int(raw["game_number"]),
                    map_name=raw["map"],
                    team1_id=raw["team1_id"],
                    team2_id=raw["team2_id"],
                    team1_score=int(raw["team1_score"] or 0),
                    team2_score=int(raw["team2_score"] or 0),
                    winner_team_id=raw["winner_team_id"] or None,
                    session_valid=raw["session_valid"] == "True",
                    patch=raw.get("patch", ""),
                    started_at=raw.get("started_at", ""),
                    team1_name=raw["team1_name"],
                    team2_name=raw["team2_name"],
                )
            )
    return rows


def games_for_team(games: list[GameRow], team_id: str, *, valid_only: bool = True) -> list[GameRow]:
    """Games where `team_id` played, matched on the numeric team ID, never on the name."""
    return [
        g
        for g in games
        if team_id in (g.team1_id, g.team2_id) and (g.session_valid or not valid_only)
    ]


def series_ids(games: list[GameRow]) -> list[str]:
    return sorted({g.series_id for g in games}, key=int)


def load_val_players(data_dir: Path) -> dict[str, str]:
    """Map VALORANT player IDs to display handles from `meta/players.csv`."""
    path = data_dir / "meta" / "players.csv"
    if not path.exists():
        return {}
    players: dict[str, str] = {}
    with path.open(encoding="utf-8", newline="") as f:
        for raw in csv.DictReader(f):
            if raw.get("title") != "val":
                continue
            pid = (raw.get("player_id") or "").strip()
            name = (raw.get("name") or "").strip()
            if pid and name:
                players[pid] = name
    return players
