"""Tests for the 1 Hz vs 5 Hz sampling check (pipeline/sampling.py). Synthetic counts only."""

from __future__ import annotations

import math
import statistics

import pytest

from pipeline.sampling import (
    BASELINE_SEED,
    STATUS_LOW_N,
    STATUS_OK,
    compare_pair,
    nearest_rank,
    pair_rows,
    pearson_r,
    pooled_tvd_baseline,
    row_to_dict,
    side_counts,
    summarize,
    top_cells,
    total_variation,
)


def test_three_cell_hand_example_gives_known_metrics() -> None:
    # c1 -> p1 = [0.6, 0.3, 0.1]; c5 -> p5 = [0.2, 0.5, 0.3]. Worked by hand:
    # TVD = 0.5 * (0.4 + 0.2 + 0.2) = 0.4.
    # Pearson r over deviations from the mean 1/3, in thirtieths:
    #   p1 deviations [8, -1, -7]/30, p5 deviations [-4, 5, -1]/30
    #   sum of products = -30/900, sum of squares = 114/900 and 42/900
    #   r = -30 / sqrt(114 * 42) = -0.4336.
    # Top-2 cells: c1 -> {0, 1}, c5 -> {1, 2}, overlap 1 of 2 = 0.5.
    # Hottest cell: c1 -> 0, c5 -> 1, so they disagree.
    metrics = compare_pair([6, 3, 1], [2, 5, 3], min_casts=1, k=2)
    assert metrics.status == STATUS_OK
    assert (metrics.n_1hz, metrics.n_5hz) == (10, 10)
    assert metrics.tvd == pytest.approx(0.4)
    assert metrics.pearson_r == pytest.approx(-30 / math.sqrt(114 * 42))
    assert metrics.pearson_r == pytest.approx(-0.4336, abs=1e-4)
    assert metrics.top10_overlap == pytest.approx(0.5)
    assert metrics.hottest_cell_agrees is False


def test_tvd_and_pearson_basic_values() -> None:
    assert total_variation([0.5, 0.5], [0.5, 0.5]) == 0.0
    assert total_variation([1.0, 0.0], [0.0, 1.0]) == pytest.approx(1.0)
    assert pearson_r([1.0, 2.0, 3.0], [2.0, 4.0, 6.0]) == pytest.approx(1.0)
    assert pearson_r([1.0, 2.0, 3.0], [3.0, 2.0, 1.0]) == pytest.approx(-1.0)
    assert pearson_r([1.0, 1.0, 1.0], [1.0, 2.0, 3.0]) is None  # no variance


def test_top_cells_break_ties_by_lower_index() -> None:
    assert top_cells([4, 4, 1], k=1) == [0]
    assert top_cells([1, 4, 4], k=2) == [1, 2]
    assert top_cells([0, 0, 0], k=2) == [0, 1]


def test_low_n_returns_status_and_no_metrics() -> None:
    c1 = [29] + [0] * 575  # 29 casts is below the minimum of 30
    c5 = [100] + [0] * 575
    metrics = compare_pair(c1, c5, min_casts=30)
    assert metrics.status == STATUS_LOW_N
    assert (metrics.n_1hz, metrics.n_5hz) == (29, 100)
    assert metrics.tvd is None and metrics.pearson_r is None and metrics.ratio is None


def test_ok_pair_ratio_is_tvd_over_baseline_mean() -> None:
    c1 = [10, 20, 30, 40] + [0] * 572
    c5 = [40, 30, 20, 10] + [0] * 572
    metrics = compare_pair(c1, c5, min_casts=30)
    assert metrics.status == STATUS_OK
    assert metrics.ratio == pytest.approx(metrics.tvd / metrics.baseline_tvd_mean)
    assert metrics.baseline_tvd_p95 >= metrics.baseline_tvd_mean
    assert metrics.hottest_cell_agrees is False


def test_baseline_is_reproducible_with_fixed_seed() -> None:
    c1, c5 = [30, 30, 30, 30], [20, 20, 20, 20]
    first = pooled_tvd_baseline(c1, c5)
    second = pooled_tvd_baseline(c1, c5)
    assert len(first) == 500
    assert first == second  # same seed, same draws
    assert pooled_tvd_baseline(c1, c5, seed=BASELINE_SEED + 1) != first
    assert all(0.0 <= value <= 1.0 for value in first)


def test_pooled_baseline_is_near_zero_when_one_distribution_is_identical() -> None:
    # Both samples are drawn from the same pooled distribution, so the null TVD shrinks as n grows.
    small = pooled_tvd_baseline([5, 5, 5, 5], [5, 5, 5, 5])
    large = pooled_tvd_baseline([500, 500, 500, 500], [500, 500, 500, 500])
    assert statistics.fmean(large) < statistics.fmean(small)


def test_nearest_rank_p95_of_500_draws() -> None:
    assert nearest_rank(range(1, 501), 0.95) == 475  # rank ceil(0.95 * 500) = 475


def test_side_counts_sums_agents_classes_and_windows() -> None:
    grids = {
        "attacker|jett|smoke|0-20s": [[0, 2], [5, 1]],
        "attacker|sova|other|40s+": [[0, 3]],
        "defender|jett|smoke|0-20s": [[0, 9]],
    }
    counts = side_counts(grids, "attacker", n_cells=6)
    assert counts == [5, 0, 0, 0, 0, 1]
    assert side_counts(grids, "defender", n_cells=6) == [9, 0, 0, 0, 0, 0]


def test_pair_rows_and_summary_on_synthetic_maps() -> None:
    cells = 4  # a 2 x 2 grid keeps the example small
    maps_1 = {
        "lotus": {
            "grids": {
                "attacker|jett|smoke|0-20s": [[0, 30], [1, 10]],
                "defender|jett|smoke|0-20s": [[2, 5]],  # 5 casts: below min_casts
            }
        }
    }
    maps_5 = {
        "lotus": {
            "grids": {
                "attacker|sova|other|0-20s": [[1, 20], [0, 20]],
                "defender|sova|other|0-20s": [[3, 40]],
            }
        },
        "ascent": {"grids": {"attacker|sova|other|0-20s": [[0, 30]]}},
    }
    rows = pair_rows("77", "Team X", maps_1, maps_5, n_cells=cells, min_casts=30)
    keys = [(r.map_name, r.side, r.metrics.status) for r in rows]
    # lotus attacker: both have casts and both are >= 30, so ok.
    # lotus defender: 1 Hz has 5 casts (low_n). ascent: no 1 Hz casts, so no row.
    assert keys == [
        ("lotus", "attacker", STATUS_OK),
        ("lotus", "defender", STATUS_LOW_N),
    ]
    summary = summarize(rows)
    assert summary["pairs_tested"] == 2
    assert summary["pairs_ok"] == 1
    assert summary["median_tvd"] == row_to_dict(rows[0])["tvd"]
    out = row_to_dict(rows[1])
    assert out["pearson_r"] is None and out["n_1hz"] == 5 and out["n_5hz"] == 40
