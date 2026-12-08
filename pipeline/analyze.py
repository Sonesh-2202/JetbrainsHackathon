"""Per-series analysis: replay, rounds and utility casts for one GRID series.

The feed is streamed twice (reversal plan, then rounds + cast index together) so full game states
are never held in memory together. A 1 GB uncompressed series stays within a few hundred MB.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from pipeline.io import feed_path, read_jsonl_zst, supplement_path
from pipeline.replay import ReplayPlan, effective_events, plan_replay
from pipeline.rounds import Round, RoundBuilder
from pipeline.utility import Cast, FeedCast, JoinStats, feed_cast_from_event, join_casts


@dataclass
class SeriesAnalysis:
    series_id: str
    plan: ReplayPlan
    rounds: list[Round] = field(default_factory=list)
    casts: list[Cast] = field(default_factory=list)
    join: JoinStats = field(default_factory=JoinStats)
    has_supplement: bool = False
    # Rounds dropped because their game is not a valid GRID session (or is not in meta/games.csv).
    rounds_outside_valid_games: int = 0


def analyze_series(
    data_dir: Path,
    series_id: str,
    classes: dict[str, str],
    valid_game_ids: set[str] | None = None,
) -> SeriesAnalysis:
    """Analyze one series. If `valid_game_ids` is given, games outside it are dropped."""
    feed = feed_path(data_dir, series_id)
    plan = plan_replay(read_jsonl_zst(feed))
    supplement = supplement_path(data_dir, series_id)
    has_supplement = supplement.exists()

    builder = RoundBuilder(series_id)
    feed_casts: dict[str, FeedCast] = {}
    for envelope, event in effective_events(read_jsonl_zst(feed), plan):
        builder.feed(envelope, event)
        if has_supplement:
            fc = feed_cast_from_event(event)
            if fc is not None:
                feed_casts[fc.grid_event_id] = fc

    rounds = builder.finalize()
    dropped = 0
    if valid_game_ids is not None:
        kept_rounds = [r for r in rounds if r.game_id in valid_game_ids]
        dropped = len(rounds) - len(kept_rounds)
        rounds = kept_rounds

    result = SeriesAnalysis(
        series_id=series_id,
        plan=plan,
        rounds=rounds,
        has_supplement=has_supplement,
        rounds_outside_valid_games=dropped,
    )
    if has_supplement:
        result.casts, result.join = join_casts(
            read_jsonl_zst(supplement), feed_casts, rounds, classes, valid_game_ids
        )
    return result
