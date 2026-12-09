"""Load tunable thresholds and assumptions from config/thresholds.yaml."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

THRESHOLDS_FILE = Path(__file__).resolve().parent.parent / "config" / "thresholds.yaml"
CALLOUTS_FILE = Path(__file__).resolve().parent.parent / "config" / "callouts.yaml"


@dataclass(frozen=True)
class Thresholds:
    low_sample_rounds: int
    wilson_z: float
    window_edges: tuple[float, ...]
    grid_bins: int
    silhouette_bins: int
    silhouette_min_count: int
    site_cluster_radius: float
    site_min_plants: int
    site_band_near: float
    site_band_mid: float
    forward_max_distance: float
    rate_threshold_ms: int
    validation_min_casts: int
    landing_reach_units: dict[str, float] = field(default_factory=dict)
    eco_max_loadout: int = 8000
    half_max_loadout: int = 17000
    include_round_refs: bool = False
    max_round_refs: int = 12


def _section(config: dict[str, Any], name: str) -> dict[str, Any]:
    value = config.get(name)
    if not isinstance(value, dict):
        raise ValueError(f"thresholds.yaml: missing section {name!r}")
    return value


def parse_thresholds(config: dict[str, Any]) -> Thresholds:
    sample = _section(config, "sample")
    windows = _section(config, "time_windows")
    geometry = _section(config, "geometry")
    operator = _section(config, "operator")
    landing = _section(config, "landing")
    sampling = _section(config, "sampling")
    economy = config.get("economy") or {}
    export_cfg = config.get("export") or {}
    edges = tuple(float(e) for e in windows["window_edges"])
    if list(edges) != sorted(edges) or len(edges) != 2:
        raise ValueError("window_edges must be two ascending numbers, e.g. [20, 40]")
    rate_threshold_ms = int(sampling["rate_threshold_ms"])
    validation_min_casts = int(sampling["validation_min_casts"])
    if rate_threshold_ms <= 0 or validation_min_casts <= 0:
        raise ValueError("sampling.rate_threshold_ms and validation_min_casts must be positive")
    eco_max = int(economy.get("eco_max_loadout", 8000))
    half_max = int(economy.get("half_max_loadout", 17000))
    if eco_max < 0 or half_max <= eco_max:
        raise ValueError("economy thresholds must satisfy 0 <= eco_max_loadout < half_max_loadout")
    return Thresholds(
        low_sample_rounds=int(sample["low_sample_rounds"]),
        wilson_z=float(sample["wilson_z"]),
        window_edges=edges,
        grid_bins=int(geometry["grid_bins"]),
        silhouette_bins=int(geometry["silhouette_bins"]),
        silhouette_min_count=int(geometry["silhouette_min_count"]),
        site_cluster_radius=float(geometry["site_cluster_radius"]),
        site_min_plants=int(geometry["site_min_plants"]),
        site_band_near=float(geometry["site_band_near"]),
        site_band_mid=float(geometry["site_band_mid"]),
        forward_max_distance=float(operator["forward_max_distance"]),
        rate_threshold_ms=rate_threshold_ms,
        validation_min_casts=validation_min_casts,
        landing_reach_units={str(k): float(v) for k, v in landing["reach_units"].items()},
        eco_max_loadout=eco_max,
        half_max_loadout=half_max,
        include_round_refs=bool(export_cfg.get("include_round_refs", False)),
        max_round_refs=max(1, int(export_cfg.get("max_round_refs", 12))),
    )


def load_thresholds(path: Path = THRESHOLDS_FILE) -> Thresholds:
    with path.open(encoding="utf-8") as f:
        return parse_thresholds(yaml.safe_load(f) or {})


def load_callouts(path: Path = CALLOUTS_FILE) -> dict[str, dict[str, str]]:
    """Load optional per-map site callout overrides (e.g. `site-1` -> `A`)."""
    if not path.exists():
        return {}
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    maps = raw.get("maps") or {}
    return {
        str(map_name).lower(): {str(k): str(v) for k, v in labels.items()}
        for map_name, labels in maps.items()
        if isinstance(labels, dict)
    }
