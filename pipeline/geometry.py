"""Map coordinates, silhouettes, bomb sites and zones. Pure functions, no I/O.

All positions are normalized to the unit square using the map bounds. Cells are indexed as
`row * bins + col`, with row 0 at v near 0 (the bottom of the normalized frame).
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

Bounds = tuple[float, float, float, float]  # min_x, min_y, max_x, max_y

# Default round-time buckets (seconds from the live start). The configured edges come from
# config/thresholds.yaml; these match the shipped defaults.
DEFAULT_WINDOW_EDGES = (20.0, 40.0)
TIME_BUCKETS = ("pre-round", "0-20s", "20-40s", "40s+")


def normalize(x: float, y: float, bounds: Bounds) -> tuple[float, float]:
    """Map game coordinates into the unit square using the map bounds. Points outside stay
    outside (values below 0 or above 1), so callers can count and drop them."""
    min_x, min_y, max_x, max_y = bounds
    span_x = max_x - min_x
    span_y = max_y - min_y
    if span_x <= 0 or span_y <= 0:
        raise ValueError(f"degenerate map bounds: {bounds}")
    return (x - min_x) / span_x, (y - min_y) / span_y


def inside_unit_square(u: float, v: float) -> bool:
    return 0.0 <= u <= 1.0 and 0.0 <= v <= 1.0


def time_bucket(seconds_in_round: float, edges: Sequence[float] = DEFAULT_WINDOW_EDGES) -> str:
    """Bucket a time measured from the live start of the round. Negative values are buy phase.
    Names follow the edges: with the defaults (20, 40) they are 0-20s, 20-40s and 40s+."""
    if seconds_in_round < 0:
        return "pre-round"
    first, second = edges[0], edges[1]
    if seconds_in_round < first:
        return f"0-{first:g}s"
    if seconds_in_round < second:
        return f"{first:g}-{second:g}s"
    return f"{second:g}s+"


def bin_points(points: Iterable[tuple[float, float]], bins: int) -> list[list[int]]:
    """Count points on a `bins` x `bins` grid over the unit square. Row 0 is the bottom (v near 0).
    Points outside the unit square are skipped, because the caller should already have
    flagged them."""
    if bins < 1:
        raise ValueError("bins must be >= 1")
    grid = [[0] * bins for _ in range(bins)]
    for u, v in points:
        if not inside_unit_square(u, v):
            continue
        col = min(int(u * bins), bins - 1)
        row = min(int(v * bins), bins - 1)
        grid[row][col] += 1
    return grid


def cell_index(u: float, v: float, bins: int) -> int | None:
    """Flat cell index for a normalized point, or None when the point is outside the square."""
    if not inside_unit_square(u, v):
        return None
    col = min(int(u * bins), bins - 1)
    row = min(int(v * bins), bins - 1)
    return row * bins + col


def cell_center(index: int, bins: int) -> tuple[float, float]:
    """Normalized centre of a flat cell index."""
    row, col = divmod(index, bins)
    return (col + 0.5) / bins, (row + 0.5) / bins


def silhouette_cells(counts: Mapping[int, int], min_count: int) -> frozenset[int]:
    """Walkable cells: every cell with at least `min_count` position snapshots."""
    return frozenset(cell for cell, n in counts.items() if n >= min_count)


@dataclass(frozen=True)
class Center:
    u: float
    v: float
    count: int


def cluster_points(
    points: Iterable[tuple[float, float]], radius: float, min_points: int
) -> list[Center]:
    """Leader clustering in normalized units. Each point joins the nearest existing centre within
    `radius`, or starts a new one. Centres are running means. Clusters with fewer than
    `min_points` points are dropped. Output is sorted by count, largest first, and ties are broken
    by position, so the result is deterministic for a given input order."""
    if radius <= 0:
        raise ValueError("radius must be positive")
    sums: list[list[float]] = []  # [sum_u, sum_v, count]
    for u, v in sorted(points):
        best: int | None = None
        best_d = radius
        for i, (su, sv, n) in enumerate(sums):
            d = math.hypot(u - su / n, v - sv / n)
            if d <= best_d:
                best, best_d = i, d
        if best is None:
            sums.append([u, v, 1.0])
        else:
            sums[best][0] += u
            sums[best][1] += v
            sums[best][2] += 1.0
    centers = [
        Center(u=su / n, v=sv / n, count=int(n)) for su, sv, n in sums if int(n) >= min_points
    ]
    return sorted(centers, key=lambda c: (-c.count, c.u, c.v))


def nearest_center(u: float, v: float, centers: Sequence[Center]) -> tuple[int, float] | None:
    """Index and distance of the closest centre, or None when there are no centres."""
    if not centers:
        return None
    best_i = min(range(len(centers)), key=lambda i: math.hypot(u - centers[i].u, v - centers[i].v))
    c = centers[best_i]
    return best_i, math.hypot(u - c.u, v - c.v)


def zone_band(distance: float, near: float, mid: float) -> str:
    """Distance band from a site centre: near, mid or far (normalized units)."""
    if distance < near:
        return "near"
    if distance < mid:
        return "mid"
    return "far"


def zone_label(site_number: int, band: str) -> str:
    """Coach-readable zone name relative to a site. Site numbers are data-derived (1 = most plants),
    not A/B/C, until a human labels them in config/callouts."""
    return f"site-{site_number} {band}"
