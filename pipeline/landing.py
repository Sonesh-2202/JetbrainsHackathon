"""Estimated landing points for thrown or fired utility. Always an ESTIMATE, never ground truth.

Method: start at the cast position and walk along the horizontal aim direction (the `view`
vector without its vertical part) in game units. Stop at the reach limit, at the map boundary,
or at the first cell outside the walkable silhouette. The landing is the last walkable point.
The reach is an assumption from config/thresholds.yaml, not something the feed measures.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from pipeline.geometry import Bounds, cell_index, normalize


@dataclass(frozen=True)
class LandingEstimate:
    u: float
    v: float
    clipped: bool  # True when the ray stopped before the reach (wall or boundary)
    start_walkable: bool  # False when the cast position itself is outside the silhouette
    estimate: bool = True  # always True; kept on the record so exports cannot drop the label


def estimate_landing(
    x: float,
    y: float,
    view_x: float,
    view_y: float,
    reach_units: float,
    bounds: Bounds,
    walkable: frozenset[int] | None,
    bins: int,
) -> LandingEstimate:
    """Project the aim ray and clip it to the walkable silhouette.

    `walkable` is a set of flat cell indices (see geometry.silhouette_cells). If it is None, only
    the map boundary limits the ray.
    """
    if reach_units < 0:
        raise ValueError("reach_units must be >= 0")
    start_u, start_v = normalize(x, y, bounds)
    start_cell = cell_index(start_u, start_v, bins)
    start_walkable = walkable is None or (start_cell is not None and start_cell in walkable)

    length = math.hypot(view_x, view_y)
    if length == 0.0 or reach_units == 0.0:
        return LandingEstimate(start_u, start_v, clipped=False, start_walkable=start_walkable)

    dx, dy = view_x / length, view_y / length
    min_x, min_y, max_x, max_y = bounds
    # Step at most a quarter of the smaller grid cell in game units, so no cell is skipped.
    cell_units = min(max_x - min_x, max_y - min_y) / bins
    step = max(cell_units / 4.0, 1.0)
    last_u, last_v = start_u, start_v
    travelled = 0.0
    clipped = False
    while travelled < reach_units:
        travelled = min(travelled + step, reach_units)
        px = x + dx * travelled
        py = y + dy * travelled
        u, v = normalize(px, py, bounds)
        if not (0.0 <= u <= 1.0 and 0.0 <= v <= 1.0):
            clipped = True
            break
        cell = cell_index(u, v, bins)
        if walkable is not None and (cell is None or cell not in walkable):
            clipped = True
            break
        last_u, last_v = u, v
    else:
        clipped = False
    return LandingEstimate(last_u, last_v, clipped=clipped, start_walkable=start_walkable)
