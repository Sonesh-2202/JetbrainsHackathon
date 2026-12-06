"""Map coordinates and time-in-round helpers. Pure functions, no I/O."""

from __future__ import annotations

from collections.abc import Iterable

Bounds = tuple[float, float, float, float]  # min_x, min_y, max_x, max_y

# Buckets used in the insight and Operator views (docs/data-notes.md, CHECKLIST section 3).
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


def time_bucket(seconds_in_round: float) -> str:
    """Bucket a time measured from the live start of the round. Negative values are buy phase."""
    if seconds_in_round < 0:
        return "pre-round"
    if seconds_in_round < 20:
        return "0-20s"
    if seconds_in_round < 40:
        return "20-40s"
    return "40s+"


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
