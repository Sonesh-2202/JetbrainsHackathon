"""Check the rate identities on the exported team files (scratch/aggregates/teams).

For every map, each numeric count in the all-rate maps must equal the 1hz subset plus the
excl_1hz subset. Derived fields (shares, Wilson bounds, low-sample flags) are skipped because they
do not add up. The export also must satisfy these sums:
- rate_counts: the three rates add up to the map's existing casts and rounds.
- coverage: series_by_rate, rounds_by_rate and casts_by_rate add up to the coverage totals, and
  casts_by_rate["1hz"] equals low_rate_casts.

The unknown subset is not exported, so excl_1hz == 5hz + unknown is checked at build time
(pipeline.build stops before export if it fails).

Prints PASS or FAIL per team and the number of values compared. Prints no data values.
Exit code 1 if any team fails.

    python scripts/verify_rates.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
AGG_DIR = PROJECT_ROOT / "scratch" / "aggregates"
UTILITY_FIELDS = ("rounds_with", "casts", "landing_estimates", "landing_clipped")
SLUG_FIELDS = ("rounds_with", "casts")
PLAYER_FIELDS = ("rounds_with", "casts")
CLASS_FIELDS = ("rounds_with",)
OPERATOR_FIELDS = ("bought", "handoffs_in_round", "handoffs_between_rounds")


def flatten_counts(maps: dict[str, Any]) -> dict[str, int]:
    """Every additive count in `maps` under a unique path string.

    A row with no counts in a subset is not written there, so a missing row means 0.
    Denominators (`rounds_available`, operator `rounds`) are left out here and checked by
    `denominator_errors`. Shares, Wilson bounds and flags do not add up and are also left out.
    """
    out: dict[str, int] = {}
    for map_name, block in maps.items():
        base = map_name
        for side, n in block.get("rounds", {}).items():
            out[f"{base}|rounds|{side}"] = n
        if "casts" in block:
            out[f"{base}|casts"] = block["casts"]
        for row in block.get("utility", []):
            key = f"{base}|utility|{row['side']}|{row['agent']}|{row['class']}"
            for field in UTILITY_FIELDS:
                out[f"{key}|{field}"] = row[field]
        for row in block.get("utility_by_class", []):
            key = f"{base}|utility_by_class|{row['side']}|{row['class']}"
            for field in CLASS_FIELDS:
                out[f"{key}|{field}"] = row[field]
        for row in block.get("utility_by_slug", []):
            key = (
                f"{base}|utility_by_slug|{row['side']}|{row['agent']}|{row['class']}|{row['slug']}"
            )
            for field in SLUG_FIELDS:
                out[f"{key}|{field}"] = row[field]
        for row in block.get("utility_by_player", []):
            key = (
                f"{base}|utility_by_player|{row['side']}|{row['player']}|"
                f"{row['agent']}|{row['class']}"
            )
            for field in PLAYER_FIELDS:
                out[f"{key}|{field}"] = row[field]
        for name in ("grids", "slug_grids", "player_grids", "landing_estimate", "hold_grids"):
            for rest, pairs in block.get(name, {}).items():
                for cell, n in pairs:
                    out[f"{base}|{name}|{rest}|cell{cell}"] = n
        for key, stats in block.get("timing_stats", {}).items():
            out[f"{base}|timing|{key}|casts"] = stats["casts"]
            out[f"{base}|timing|{key}|pre_round"] = stats["pre_round"]
        for side, tiers in block.get("economy", {}).items():
            for tier, counts in tiers.items():
                for field in ("rounds", "wins", "op_bought"):
                    out[f"{base}|economy|{side}|{tier}|{field}"] = counts[field]
        for row in block.get("plant_sites", []):
            out[f"{base}|plant_sites|{row['site']}|plants"] = row["plants"]
            out[f"{base}|plant_sites|{row['site']}|wins"] = row["wins"]
        for patch, p_block in block.get("patches", {}).items():
            for side, n in p_block.get("rounds", {}).items():
                out[f"{base}|patches|{patch}|rounds|{side}"] = n
            for side, n in p_block.get("op_bought", {}).items():
                out[f"{base}|patches|{patch}|op_bought|{side}"] = n
            for key, n in p_block.get("class_rounds", {}).items():
                out[f"{base}|patches|{patch}|class_rounds|{key}"] = n
            for row in p_block.get("utility", []):
                key = f"{base}|patches|{patch}|utility|{row['side']}|{row['agent']}|{row['class']}"
                out[f"{key}|rounds_with"] = row["rounds_with"]
                out[f"{key}|casts"] = row["casts"]
            for rest, pairs in p_block.get("grids", {}).items():
                for cell, n in pairs:
                    out[f"{base}|patches|{patch}|grids|{rest}|cell{cell}"] = n
        for side, op in block.get("operator", {}).items():
            for field in OPERATOR_FIELDS:
                out[f"{base}|operator|{side}|{field}"] = op[field]
            for holder in op.get("holders", []):
                key = f"{base}|operator|{side}|holder|{holder['player']}|{holder['agent']}"
                out[key] = holder["rounds"]
        for side, impact in block.get("operator_impact", {}).items():
            for field in (
                "with_op_rounds",
                "with_op_wins",
                "without_op_rounds",
                "without_op_wins",
            ):
                out[f"{base}|operator_impact|{side}|{field}"] = impact[field]
        for window, counts in block.get("hold_mode", {}).items():
            for mode in ("forward", "passive"):
                out[f"{base}|hold_mode|{window}|{mode}"] = counts[mode]
        for site_id, counts in block.get("hold_by_site", {}).items():
            for mode in ("forward", "passive"):
                out[f"{base}|hold_by_site|{site_id}|{mode}"] = counts[mode]
        rate_counts = block.get("rate_counts", {})
        for rate, n in rate_counts.get("casts", {}).items():
            out[f"{base}|rate_counts|casts|{rate}"] = n
        for kind in ("casts_by_side", "rounds"):
            for side, rates in rate_counts.get(kind, {}).items():
                for rate, n in rates.items():
                    out[f"{base}|rate_counts|{kind}|{side}|{rate}"] = n
    return out


def denominator_errors(maps: dict[str, Any], label: str) -> list[str]:
    """Within one payload: every row's denominator equals that map's rounds for the side."""
    errors: list[str] = []
    for map_name, block in maps.items():
        rounds = block.get("rounds", {})
        for row in block.get("utility", []):
            if row["rounds_available"] != rounds.get(row["side"], 0):
                errors.append(f"{label} {map_name} utility {row['side']} rounds_available")
        for row in block.get("utility_by_class", []):
            if row["rounds_available"] != rounds.get(row["side"], 0):
                errors.append(f"{label} {map_name} utility_by_class {row['side']}")
        for side, op in block.get("operator", {}).items():
            if op["rounds"] != rounds.get(side, 0):
                errors.append(f"{label} {map_name} operator {side} rounds")
        for patch, p_block in block.get("patches", {}).items():
            p_rounds = p_block.get("rounds", {})
            for row in p_block.get("utility", []):
                if row["rounds_available"] != p_rounds.get(row["side"], 0):
                    errors.append(f"{label} {map_name} patch {patch} utility {row['side']}")
    return errors


def rate_sum_errors(maps: dict[str, Any]) -> list[str]:
    """Within one export: rate_counts must add up to the existing per-map totals."""
    errors: list[str] = []
    for map_name, block in maps.items():
        rc = block.get("rate_counts")
        if rc is None:
            errors.append(f"{map_name}: rate_counts missing")
            continue
        if sum(rc["casts"].values()) != block.get("casts", 0):
            errors.append(f"{map_name}: rate_counts.casts != casts")
        for side in set(rc["rounds"]) | set(block.get("rounds", {})):
            if sum(rc["rounds"].get(side, {}).values()) != block.get("rounds", {}).get(side, 0):
                errors.append(f"{map_name}: rate_counts.rounds.{side} != rounds.{side}")
        by_side_total = sum(sum(rates.values()) for rates in rc["casts_by_side"].values())
        if by_side_total != sum(rc["casts"].values()):
            errors.append(f"{map_name}: casts_by_side does not add up to casts")
    return errors


def team_errors(payload: dict[str, Any]) -> tuple[list[str], int]:
    total = flatten_counts(payload["maps"])
    one = flatten_counts(payload["by_rate"]["1hz"]["maps"])
    excl = flatten_counts(payload["by_rate"]["excl_1hz"]["maps"])
    keys = set(total) | set(one) | set(excl)
    errors = [
        f"{key}: all={total.get(key, 0)} 1hz+excl={one.get(key, 0) + excl.get(key, 0)}"
        for key in sorted(keys)
        if total.get(key, 0) != one.get(key, 0) + excl.get(key, 0)
    ]
    errors += rate_sum_errors(payload["maps"])
    for label, maps in (
        ("all", payload["maps"]),
        ("1hz", payload["by_rate"]["1hz"]["maps"]),
        ("5hz", payload["by_rate"]["5hz"]["maps"]),
        ("excl_1hz", payload["by_rate"]["excl_1hz"]["maps"]),
    ):
        errors += denominator_errors(maps, label)
    coverage = payload["coverage"]
    by_rate_series = coverage["series_by_rate"]
    if sum(by_rate_series.values()) != coverage["series"]:
        errors.append("coverage.series_by_rate does not add up to coverage.series")
    if sum(coverage["rounds_by_rate"].values()) != coverage["rounds"]:
        errors.append("coverage.rounds_by_rate does not add up to coverage.rounds")
    if sum(coverage["casts_by_rate"].values()) != coverage["casts"]:
        errors.append("coverage.casts_by_rate does not add up to coverage.casts")
    if coverage["casts_by_rate"]["1hz"] != coverage["low_rate_casts"]:
        errors.append("coverage.casts_by_rate.1hz != coverage.low_rate_casts")
    return errors, len(keys)


def main() -> int:
    index = json.loads((AGG_DIR / "index.json").read_text(encoding="utf-8"))
    failed = 0
    for entry in index["teams"]:
        payload = json.loads((AGG_DIR / entry["file"]).read_text(encoding="utf-8"))
        errors, compared = team_errors(payload)
        status = "PASS" if not errors else "FAIL"
        failed += bool(errors)
        print(f"team {payload['team_id']} {payload['name']}: {status} ({compared} values)")
        for message in errors[:5]:
            print(f"    {message}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
