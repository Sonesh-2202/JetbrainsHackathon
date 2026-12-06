"""Proportions with Wilson 95% intervals, and the low-sample flag. Pure functions."""

from __future__ import annotations

import math


def wilson_interval(successes: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """Wilson score interval for a proportion. Returns (low, high); (0, 1) when n is 0."""
    if n < 0 or successes < 0 or successes > n:
        raise ValueError(f"invalid proportion: {successes} of {n}")
    if n == 0:
        return 0.0, 1.0
    p = successes / n
    z2 = z * z
    denom = 1.0 + z2 / n
    centre = (p + z2 / (2.0 * n)) / denom
    half = z * math.sqrt(p * (1.0 - p) / n + z2 / (4.0 * n * n)) / denom
    return max(0.0, centre - half), min(1.0, centre + half)


def is_low_sample(n: int, threshold: int) -> bool:
    """True when the denominator is below the configured minimum (see config/thresholds.yaml)."""
    return n < threshold


def share(successes: int, n: int) -> float | None:
    """successes / n, or None when there is no denominator."""
    return successes / n if n > 0 else None
