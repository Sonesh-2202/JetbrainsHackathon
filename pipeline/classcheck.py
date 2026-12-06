"""Data check for the ability classes in config/abilities.yaml.

Placeables (sentinels, traps, turrets) should be cast mostly in the buy phase and should
repeat at the same few spots across rounds. This module measures both for each ability slug,
so the class config can be checked against behavior in the data. It reports only shares and
counts, never coordinates.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass

from pipeline.geometry import bin_points, inside_unit_square
from pipeline.utility import Cast

GRID_BINS = 20  # 20 x 20 cells over each map
TOP_CELLS = 5  # the busiest cells per map
MIN_CASTS_PER_MAP = 20  # below this, a map's concentration is too noisy to count

# Operational rule for "placeable" (set up before or at the start of a round, then reused).
# The thresholds are our choice, set from the first 60-series profile; docs/ability-class-check.md
# shows every slug against this rule.
PLACEABLE_MIN_CASTS = 100
PLACEABLE_MIN_BUY_SHARE = 0.40
PLACEABLE_MIN_TOP_SHARE = 0.30


@dataclass(frozen=True)
class SlugProfile:
    slug: str
    casts: int
    maps: int
    pre_round_share: float  # share of casts with time_in_round < 0 (buy phase)
    top_cell_share: float | None  # share of casts in the TOP_CELLS busiest cells per map
    maps_with_enough_casts: int


def is_placeable_by_data(profile: SlugProfile) -> bool:
    """True when a slug has enough casts, is cast mostly in the buy phase, and repeats spots."""
    return (
        profile.casts >= PLACEABLE_MIN_CASTS
        and profile.pre_round_share >= PLACEABLE_MIN_BUY_SHARE
        and profile.top_cell_share is not None
        and profile.top_cell_share >= PLACEABLE_MIN_TOP_SHARE
    )


def profile_slugs(casts: Iterable[Cast]) -> list[SlugProfile]:
    """Profile every ability slug. Slugs are sorted by cast count, largest first."""
    totals: Counter[str] = Counter()
    pre_round: Counter[str] = Counter()
    by_map: dict[tuple[str, str | None], list[tuple[float, float]]] = defaultdict(list)
    for cast in casts:
        if cast.ability is None:
            continue
        totals[cast.ability] += 1
        if cast.time_in_round < 0:
            pre_round[cast.ability] += 1
        if inside_unit_square(cast.u, cast.v):
            by_map[(cast.ability, cast.map_name)].append((cast.u, cast.v))

    profiles: list[SlugProfile] = []
    for slug, n in totals.most_common():
        top_total = 0
        pooled = 0
        maps_seen = 0
        maps_enough = 0
        for (s, _map_name), points in by_map.items():
            if s != slug:
                continue
            maps_seen += 1
            if len(points) < MIN_CASTS_PER_MAP:
                continue
            maps_enough += 1
            cells = sorted((c for row in bin_points(points, GRID_BINS) for c in row), reverse=True)
            top_total += sum(cells[:TOP_CELLS])
            pooled += len(points)
        profiles.append(
            SlugProfile(
                slug=slug,
                casts=n,
                maps=maps_seen,
                pre_round_share=pre_round[slug] / n,
                top_cell_share=(top_total / pooled) if pooled else None,
                maps_with_enough_casts=maps_enough,
            )
        )
    return profiles
