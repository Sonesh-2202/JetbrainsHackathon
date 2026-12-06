"""Cross-check derived rounds against the official per-game scores in meta/games.csv."""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field

from pipeline.analyze import SeriesAnalysis
from pipeline.index import GameRow


@dataclass
class ValidationReport:
    series: int = 0
    games_in_meta: int = 0
    games_in_feed: int = 0
    games_score_match: int = 0
    rounds: int = 0
    rounds_complete: int = 0
    rounds_overtime: int = 0
    rounds_bad_sides: int = 0
    map_mismatch: int = 0
    orphan_reversals: int = 0
    reversals: int = 0
    rolled_back_games: int = 0
    rounds_outside_valid_games: int = 0
    invalid_session_casts: int = 0
    mismatches: list[str] = field(default_factory=list)

    def merge_series(self, analysis: SeriesAnalysis, games: list[GameRow]) -> None:
        self.series += 1
        self.orphan_reversals += analysis.plan.orphan_reversals
        self.reversals += analysis.plan.reversals
        self.rolled_back_games += len(analysis.plan.rolled_back_games)
        self.rounds_outside_valid_games += analysis.rounds_outside_valid_games
        self.invalid_session_casts += analysis.join.invalid_session
        self.rounds += len(analysis.rounds)
        self.rounds_complete += sum(r.complete for r in analysis.rounds)
        self.rounds_overtime += sum(r.overtime for r in analysis.rounds)
        for r in analysis.rounds:
            if r.complete and sorted(r.sides.values()) != ["attacker", "defender"]:
                self.rounds_bad_sides += 1

        by_game: dict[str, list] = {}
        for r in analysis.rounds:
            by_game.setdefault(r.game_id, []).append(r)

        for game in games:
            self.games_in_meta += 1
            rounds = by_game.get(game.game_id)
            if not rounds:
                continue
            self.games_in_feed += 1
            wins = Counter(r.winner_id for r in rounds if r.complete)
            expected = {game.team1_id: game.team1_score, game.team2_id: game.team2_score}
            observed = {tid: wins.get(tid, 0) for tid in expected}
            if observed == expected:
                self.games_score_match += 1
            else:
                self.mismatches.append(
                    f"series {analysis.series_id} game {game.game_number}: "
                    f"score {expected} vs rounds {observed}"
                )
            if {r.map_name for r in rounds} != {game.map_name}:
                self.map_mismatch += 1

    def summary_lines(self) -> list[str]:
        return [
            f"series checked: {self.series}",
            f"games: {self.games_in_feed} in feed / {self.games_in_meta} in meta",
            f"games whose round wins match the official score: "
            f"{self.games_score_match} / {self.games_in_feed}",
            f"rounds: {self.rounds} derived, {self.rounds_complete} complete "
            f"(with live start and winner), {self.rounds_overtime} overtime",
            f"complete rounds without one attacker and one defender: {self.rounds_bad_sides}",
            f"reversals: {self.reversals} matched, {self.orphan_reversals} orphan",
            f"rolled-back games (reversed series starts): {self.rolled_back_games}",
            f"rounds dropped, game not a valid session: {self.rounds_outside_valid_games}",
            f"utility casts dropped, game not a valid session: {self.invalid_session_casts}",
            f"map name mismatches vs meta: {self.map_mismatch}",
        ]
