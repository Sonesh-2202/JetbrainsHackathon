"""Sampling rate of casts and series, and the additivity rule for rate subsets.

GRID's movement samples arrive about every 200 ms (5 Hz) in most events, and about every
1000 ms (1 Hz) in VCT Americas 2025 (docs/data-notes.md). The frame gap of a cast is the spacing
of the two samples around it.

- A cast is "1hz" when its gap is at least the threshold, "5hz" when it is below, and "unknown"
  when it has no gap.
- A series takes the rate of the median gap of its casts. A series with no gaps is "unknown".
- A cast is "mixed" when its own rate differs from its series rate.

Every series belongs to exactly one subset, so subset counts add up to the all-rate totals.
"""

from __future__ import annotations

import statistics
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

RATE_1HZ = "1hz"
RATE_5HZ = "5hz"
RATE_UNKNOWN = "unknown"
RATES: tuple[str, ...] = (RATE_1HZ, RATE_5HZ, RATE_UNKNOWN)
EXCL_1HZ = "excl_1hz"
# Subsets exported under `by_rate`. The unknown subset is not exported; it only feeds excl_1hz.
BY_RATE_KEYS: tuple[str, ...] = (RATE_1HZ, RATE_5HZ, EXCL_1HZ)


def cast_rate(gap_ms: int | None, threshold_ms: int) -> str:
    """Rate of one cast from its frame gap. Gaps at or above the threshold are 1 Hz."""
    if gap_ms is None:
        return RATE_UNKNOWN
    return RATE_1HZ if gap_ms >= threshold_ms else RATE_5HZ


def series_rate(gaps: Iterable[int | None], threshold_ms: int) -> str:
    """Rate of a series: the median of its known frame gaps, compared with the threshold."""
    known = [g for g in gaps if g is not None]
    if not known:
        return RATE_UNKNOWN
    return RATE_1HZ if statistics.median(known) >= threshold_ms else RATE_5HZ


def mixed_count(gaps: Iterable[int | None], rate: str, threshold_ms: int) -> int:
    """Number of casts with a known gap whose own rate differs from the series rate `rate`."""
    return sum(1 for g in gaps if g is not None and cast_rate(g, threshold_ms) != rate)


def _is_count(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def additivity_errors(
    whole: Mapping[str, Any], parts: Sequence[Mapping[str, Any]], path: str = ""
) -> list[str]:
    """Check that every numeric value in `whole` equals the sum of the same value in `parts`.

    Nested dicts are compared key by key, and a key missing from one side counts as 0. Strings
    and lists are not counts and are skipped. Returns one message per mismatch, empty when the
    identity holds.
    """
    errors: list[str] = []
    keys: set[str] = set(whole)
    for part in parts:
        keys.update(part)
    for key in sorted(keys, key=str):
        here = f"{path}/{key}" if path else str(key)
        value = whole.get(key)
        part_values = [part.get(key) for part in parts]
        if isinstance(value, dict) or any(isinstance(v, dict) for v in part_values):
            errors.extend(
                additivity_errors(
                    value if isinstance(value, dict) else {},
                    [v if isinstance(v, dict) else {} for v in part_values],
                    here,
                )
            )
        elif _is_count(value) or any(_is_count(v) for v in part_values):
            total = sum(v for v in part_values if _is_count(v))
            whole_value = value if _is_count(value) else 0
            if whole_value != total:
                errors.append(f"{here}: whole={whole_value} parts={total}")
    return errors
