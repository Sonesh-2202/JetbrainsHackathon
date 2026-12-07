"""Sampling check: do 1 Hz and 5 Hz casts land in the same places on a map?

Inputs are cast counts over the grid cells of one team, map and side. A cell index is
row * bins + col, with row 0 at the bottom. Everything here is pure: no file or network access.

This tests whether the two sampling rates place casts in the same cells. It is not a controlled
experiment. The 1 Hz and 5 Hz casts come from different events, opponents and patches
(docs/validation.md, "Sampling validation (1 Hz vs 5 Hz)").
"""

from __future__ import annotations

import math
import random
import statistics
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from itertools import accumulate
from typing import Any

BASELINE_SEED = 20261206
BASELINE_DRAWS = 500
TOP_K = 10
SIDES = ("attacker", "defender")
STATUS_OK = "ok"
STATUS_LOW_N = "low_n"
STATUS_NO_VARIANCE = "no_variance"


def side_counts(grids: Mapping[str, Sequence[Sequence[int]]], side: str, n_cells: int) -> list[int]:
    """Sum the sparse cast grids of one side over agent, class and window into one vector.

    Grid keys are "side|agent|class|window" and values are [cell, count] pairs.
    """
    counts = [0] * n_cells
    for key, pairs in grids.items():
        if key.split("|", 1)[0] != side:
            continue
        for cell, n in pairs:
            counts[int(cell)] += int(n)
    return counts


def probabilities(counts: Sequence[int]) -> list[float]:
    total = sum(counts)
    if total <= 0:
        raise ValueError("cannot normalize an empty count vector")
    return [c / total for c in counts]


def pearson_r(x: Sequence[float], y: Sequence[float]) -> float | None:
    """Pearson correlation over all cells. None when either vector has no variance."""
    if len(x) != len(y) or len(x) < 2:
        raise ValueError("need two vectors of the same length with at least 2 cells")
    n = len(x)
    mean_x = sum(x) / n
    mean_y = sum(y) / n
    sxy = sum((a - mean_x) * (b - mean_y) for a, b in zip(x, y, strict=True))
    sxx = sum((a - mean_x) ** 2 for a in x)
    syy = sum((b - mean_y) ** 2 for b in y)
    if sxx <= 1e-12 or syy <= 1e-12:
        return None
    return sxy / math.sqrt(sxx * syy)


def total_variation(p: Sequence[float], q: Sequence[float]) -> float:
    """Total variation distance: half the L1 distance between two probability vectors."""
    return 0.5 * sum(abs(a - b) for a, b in zip(p, q, strict=True))


def top_cells(counts: Sequence[int], k: int = TOP_K) -> list[int]:
    """Indices of the k largest counts. Ties go to the lower cell index."""
    order = sorted(range(len(counts)), key=lambda i: (-counts[i], i))
    return order[:k]


def top_overlap(c1: Sequence[int], c5: Sequence[int], k: int = TOP_K) -> float:
    """Share of the top-k cells of c1 that are also in the top-k cells of c5.

    With 576 cells the denominator is k. The min() only matters for very short vectors.
    """
    denominator = min(k, len(c1), len(c5))
    return len(set(top_cells(c1, k)) & set(top_cells(c5, k))) / denominator


def hottest_cell(counts: Sequence[int]) -> int:
    return top_cells(counts, 1)[0]


def _draw_counts(rng: random.Random, cumulative: list[float], n: int) -> list[int]:
    counts = [0] * len(cumulative)
    cells = range(len(cumulative))
    for cell in rng.choices(cells, cum_weights=cumulative, k=n):
        counts[cell] += 1
    return counts


def pooled_tvd_baseline(
    c1: Sequence[int], c5: Sequence[int], draws: int = BASELINE_DRAWS, seed: int = BASELINE_SEED
) -> list[float]:
    """Null distribution of the TVD between two samples that share one true distribution.

    If the sampling rate does not change where casts land, both the 1 Hz and the 5 Hz casts come
    from the pooled distribution. This draws `sum(c1)` casts and `sum(c5)` casts from the pooled
    distribution `draws` times and returns each pair's TVD. The generator is seeded, so the same
    inputs always give the same list.
    """
    n1, n5 = sum(c1), sum(c5)
    if min(n1, n5) < 1:
        raise ValueError("baseline needs at least one cast on each side")
    pooled = [a + b for a, b in zip(c1, c5, strict=True)]
    total = sum(pooled)
    cumulative = list(accumulate(x / total for x in pooled))
    rng = random.Random(seed)
    out: list[float] = []
    for _ in range(draws):
        a = _draw_counts(rng, cumulative, n1)
        b = _draw_counts(rng, cumulative, n5)
        out.append(total_variation(probabilities(a), probabilities(b)))
    return out


def nearest_rank(values: Iterable[float], q: float) -> float:
    """The value at rank ceil(q * N) of the sorted list (nearest-rank percentile)."""
    ordered = sorted(values)
    rank = max(1, math.ceil(q * len(ordered)))
    return ordered[rank - 1]


@dataclass(frozen=True)
class PairMetrics:
    status: str
    n_1hz: int
    n_5hz: int
    pearson_r: float | None = None
    tvd: float | None = None
    baseline_tvd_mean: float | None = None
    baseline_tvd_p95: float | None = None
    ratio: float | None = None
    top10_overlap: float | None = None
    hottest_cell_agrees: bool | None = None


def compare_pair(
    c1: Sequence[int],
    c5: Sequence[int],
    min_casts: int,
    draws: int = BASELINE_DRAWS,
    seed: int = BASELINE_SEED,
    k: int = TOP_K,
) -> PairMetrics:
    """Compare the 1 Hz cell counts `c1` with the 5 Hz cell counts `c5`.

    Status is "low_n" (no metrics) when either side has fewer than `min_casts` casts.
    `ratio` is the TVD divided by the mean of the pooled two-sample null (see
    `pooled_tvd_baseline`). A ratio near 1 means the 1 Hz and 5 Hz placements differ about as much
    as two samples from one distribution would.
    """
    n1, n5 = sum(c1), sum(c5)
    if min(n1, n5) < max(min_casts, 1):
        return PairMetrics(STATUS_LOW_N, n1, n5)
    p1, p5 = probabilities(c1), probabilities(c5)
    r = pearson_r(p1, p5)
    if r is None:
        return PairMetrics(STATUS_NO_VARIANCE, n1, n5)
    tvd = total_variation(p1, p5)
    baseline = pooled_tvd_baseline(c1, c5, draws, seed)
    mean = statistics.fmean(baseline)
    return PairMetrics(
        status=STATUS_OK,
        n_1hz=n1,
        n_5hz=n5,
        pearson_r=r,
        tvd=tvd,
        baseline_tvd_mean=mean,
        baseline_tvd_p95=nearest_rank(baseline, 0.95),
        ratio=tvd / mean if mean > 0 else None,
        top10_overlap=top_overlap(c1, c5, k),
        hottest_cell_agrees=hottest_cell(c1) == hottest_cell(c5),
    )


@dataclass(frozen=True)
class PairRow:
    team_id: str
    team_name: str
    map_name: str
    side: str
    metrics: PairMetrics


def pair_rows(
    team_id: str,
    team_name: str,
    maps_1hz: Mapping[str, Any],
    maps_5hz: Mapping[str, Any],
    n_cells: int,
    min_casts: int,
) -> list[PairRow]:
    """One row per (map, side) where both rate subsets have at least one cast.

    `maps_*` are the `maps` objects of the 1 Hz and 5 Hz subsets (by_rate in the team file).
    """
    rows: list[PairRow] = []
    for map_name in sorted(set(maps_1hz) | set(maps_5hz)):
        grids_1 = maps_1hz.get(map_name, {}).get("grids", {})
        grids_5 = maps_5hz.get(map_name, {}).get("grids", {})
        for side in SIDES:
            c1 = side_counts(grids_1, side, n_cells)
            c5 = side_counts(grids_5, side, n_cells)
            if sum(c1) == 0 or sum(c5) == 0:
                continue
            metrics = compare_pair(c1, c5, min_casts)
            rows.append(PairRow(team_id, team_name, map_name, side, metrics))
    return rows


def _round4(value: float | None) -> float | None:
    return None if value is None else round(value, 4)


def row_to_dict(row: PairRow) -> dict[str, Any]:
    """Output shape of one validation row. Floats are rounded to 4 decimals."""
    m = row.metrics
    return {
        "team_id": row.team_id,
        "team_name": row.team_name,
        "map": row.map_name,
        "side": row.side,
        "status": m.status,
        "n_1hz": m.n_1hz,
        "n_5hz": m.n_5hz,
        "pearson_r": _round4(m.pearson_r),
        "tvd": _round4(m.tvd),
        "baseline_tvd_mean": _round4(m.baseline_tvd_mean),
        "baseline_tvd_p95": _round4(m.baseline_tvd_p95),
        "ratio": _round4(m.ratio),
        "top10_overlap": _round4(m.top10_overlap),
        "hottest_cell_agrees": m.hottest_cell_agrees,
    }


def summarize(rows: Sequence[PairRow]) -> dict[str, Any]:
    """pairs_tested counts every row. pairs_ok counts rows with status ok. Medians use ok rows."""
    ok = [r.metrics for r in rows if r.metrics.status == STATUS_OK]

    def median(values: Iterable[float | None]) -> float | None:
        present = [v for v in values if v is not None]
        return _round4(statistics.median(present)) if present else None

    return {
        "pairs_tested": len(rows),
        "pairs_ok": len(ok),
        "median_r": median(m.pearson_r for m in ok),
        "median_tvd": median(m.tvd for m in ok),
        "median_ratio": median(m.ratio for m in ok),
        "median_top10_overlap": median(m.top10_overlap for m in ok),
    }
