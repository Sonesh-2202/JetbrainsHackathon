"""Pass 1 over the corpus: walkable-area silhouettes and bomb sites, per map.

- Walkable area: every player position snapshot in an effective event is counted in its map's
  grid. Cells with at least `silhouette_min_count` snapshots are walkable. Snapshots are sampled
  at events, so this is an occupancy estimate, not a tick-level track (docs/data-notes.md).
- Bomb sites: `player-completed-plantBomb` positions (the planter's position) are clustered per
  map. Clusters with enough plants become sites, numbered by plant count (site-1 is the busiest).
  Numbers are data-derived, not A/B/C. A human can label them in config/callouts later.

Output per series is a small JSON-able dict. It holds binned counts and plant points only.
"""

from __future__ import annotations

import json
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pipeline.config import Thresholds
from pipeline.geometry import (
    Bounds,
    Center,
    cell_center,
    cell_index,
    cluster_points,
    nearest_center,
    normalize,
    zone_band,
    zone_label,
)
from pipeline.io import feed_path, read_jsonl_zst
from pipeline.replay import effective_events, game_id_of, plan_replay

PLANT_EVENT = "player-completed-plantBomb"


def _bounds_tuple(game_map: dict[str, Any]) -> Bounds | None:
    bounds = game_map.get("bounds") or {}
    if not bounds or not game_map.get("name"):
        return None
    return (
        float(bounds["min"]["x"]),
        float(bounds["min"]["y"]),
        float(bounds["max"]["x"]),
        float(bounds["max"]["y"]),
    )


def scan_series(
    data_dir: Path,
    series_id: str,
    valid_game_ids: set[str],
    silhouette_bins: int,
) -> dict[str, Any]:
    """Count position snapshots and plant points for one series (valid games only)."""
    feed = feed_path(data_dir, series_id)
    plan = plan_replay(read_jsonl_zst(feed))
    game_map: dict[str, tuple[str, Bounds]] = {}
    cells: dict[str, Counter[int]] = defaultdict(Counter)
    bounds_by_map: dict[str, Bounds] = {}
    plants: dict[str, list[list[float]]] = defaultdict(list)
    snapshots: Counter[str] = Counter()
    unmapped = 0
    events = 0

    for _envelope, event in effective_events(read_jsonl_zst(feed), plan):
        events += 1
        state = event.get("seriesState") or {}
        for game in state.get("games") or []:
            bounds = _bounds_tuple(game.get("map") or {})
            if bounds is not None and game.get("id"):
                name = game["map"]["name"]
                game_map[game["id"]] = (name, bounds)
                bounds_by_map.setdefault(name, bounds)

        game_id = game_id_of(event)
        if game_id is None or game_id not in valid_game_ids:
            continue

        if event["type"] == PLANT_EVENT and game_id in game_map:
            name, bounds = game_map[game_id]
            actor_state = (event.get("actor") or {}).get("state") or {}
            pos = (actor_state.get("game") or {}).get("position")
            if pos:
                u, v = normalize(float(pos["x"]), float(pos["y"]), bounds)
                plants[name].append([u, v])

        for game in state.get("games") or []:
            if game.get("id") != game_id:
                continue
            if game_id not in game_map:
                unmapped += 1
                continue
            name, bounds = game_map[game_id]
            for team in game.get("teams") or []:
                for player in team.get("players") or []:
                    pos = player.get("position")
                    if not pos:
                        continue
                    u, v = normalize(float(pos["x"]), float(pos["y"]), bounds)
                    cell = cell_index(u, v, silhouette_bins)
                    if cell is None:
                        continue
                    cells[name][cell] += 1
                    snapshots[name] += 1

    names = set(cells) | set(plants) | set(snapshots)
    return {
        "series_id": series_id,
        "events": events,
        "maps": {
            name: {
                "bounds": list(bounds_by_map[name]) if name in bounds_by_map else None,
                "snapshots": snapshots[name],
                "cells": {str(c): n for c, n in sorted(cells[name].items())},
                "plants": plants[name],
            }
            for name in sorted(names)
        },
        "unmapped_snapshot_events": unmapped,
    }


@dataclass
class MapArtifacts:
    name: str
    bounds: Bounds
    bins: int  # silhouette grid size
    walkable: frozenset[int]
    sites: list[Center]
    snapshots: int
    plants: int

    @property
    def walkable_share(self) -> float:
        return len(self.walkable) / (self.bins * self.bins)


def build_artifacts(scans: list[dict[str, Any]], thresholds: Thresholds) -> dict[str, MapArtifacts]:
    """Merge series scans and derive walkable cells and sites for every map."""
    cells: dict[str, Counter[int]] = defaultdict(Counter)
    plants: dict[str, list[tuple[float, float]]] = defaultdict(list)
    snapshots: Counter[str] = Counter()
    bounds: dict[str, Bounds] = {}
    for scan in scans:
        for name, data in scan["maps"].items():
            if data["bounds"] is not None:
                bounds.setdefault(name, tuple(data["bounds"]))  # type: ignore[arg-type]
            snapshots[name] += data["snapshots"]
            for cell, n in data["cells"].items():
                cells[name][int(cell)] += n
            plants[name].extend((float(u), float(v)) for u, v in data["plants"])

    artifacts: dict[str, MapArtifacts] = {}
    for name in sorted(bounds):
        walkable = frozenset(
            c for c, n in cells[name].items() if n >= thresholds.silhouette_min_count
        )
        centers = cluster_points(
            plants[name], thresholds.site_cluster_radius, thresholds.site_min_plants
        )
        artifacts[name] = MapArtifacts(
            name=name,
            bounds=bounds[name],
            bins=thresholds.silhouette_bins,
            walkable=walkable,
            sites=centers,
            snapshots=snapshots[name],
            plants=len(plants[name]),
        )
    return artifacts


def zone_labels(artifact: MapArtifacts, grid_bins: int, near: float, mid: float) -> list[str]:
    """Site-relative zone name for every grid cell (row-major). Empty for non-walkable cells.

    Names are site-N near|mid|far with N from the site numbering. They are not callouts.
    """
    labels: list[str] = []
    for index in range(grid_bins * grid_bins):
        u, v = cell_center(index, grid_bins)
        silhouette_cell = cell_index(u, v, artifact.bins)
        if (
            silhouette_cell is None
            or silhouette_cell not in artifact.walkable
            or not artifact.sites
        ):
            labels.append("")
            continue
        nearest = nearest_center(u, v, artifact.sites)
        assert nearest is not None
        site_index, distance = nearest
        labels.append(zone_label(site_index + 1, zone_band(distance, near, mid)))
    return labels


def serialize_artifact(
    artifact: MapArtifacts,
    thresholds: Thresholds,
    *,
    include_walkable: bool = True,
    callouts: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Serialize one map's geometry and site-relative zone labels for JSON export."""
    sites_payload: list[dict[str, Any]] = []
    for i, c in enumerate(artifact.sites):
        site_key = f"site-{i + 1}"
        entry: dict[str, Any] = {
            "number": i + 1,
            "u": round(c.u, 4),
            "v": round(c.v, 4),
            "plants": c.count,
        }
        if callouts and site_key in callouts:
            entry["callout"] = callouts[site_key]
        sites_payload.append(entry)
    payload: dict[str, Any] = {
        "bounds": list(artifact.bounds),
        "bins": artifact.bins,
        "walkable_share": round(artifact.walkable_share, 4),
        "sites": sites_payload,
        "snapshots": artifact.snapshots,
        "plants": artifact.plants,
        "zones": {
            "grid_bins": thresholds.grid_bins,
            "labels": zone_labels(
                artifact,
                thresholds.grid_bins,
                thresholds.site_band_near,
                thresholds.site_band_mid,
            ),
        },
    }
    if include_walkable:
        payload["walkable"] = sorted(artifact.walkable)
    return payload


def save_artifacts(
    path: Path,
    artifacts: dict[str, MapArtifacts],
    thresholds: Thresholds,
    callouts: dict[str, dict[str, str]] | None = None,
) -> None:
    """Write combined `maps.json`, per-map `maps/<map>.json`, and lightweight `maps_meta.json`."""
    full_payload = {
        name: serialize_artifact(
            a,
            thresholds,
            include_walkable=True,
            callouts=(callouts or {}).get(name.lower()),
        )
        for name, a in artifacts.items()
    }
    meta_payload = {
        name: serialize_artifact(
            a,
            thresholds,
            include_walkable=False,
            callouts=(callouts or {}).get(name.lower()),
        )
        for name, a in artifacts.items()
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(full_payload, separators=(",", ":")), encoding="utf-8")
    (path.parent / "maps_meta.json").write_text(
        json.dumps(meta_payload, separators=(",", ":")), encoding="utf-8"
    )
    maps_dir = path.parent / "maps"
    maps_dir.mkdir(parents=True, exist_ok=True)
    for name, map_data in full_payload.items():
        (maps_dir / f"{name}.json").write_text(
            json.dumps(map_data, separators=(",", ":")), encoding="utf-8"
        )


def load_artifacts(path: Path) -> dict[str, MapArtifacts]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    out: dict[str, MapArtifacts] = {}
    for name, a in raw.items():
        out[name] = MapArtifacts(
            name=name,
            bounds=tuple(a["bounds"]),  # type: ignore[arg-type]
            bins=int(a["bins"]),
            walkable=frozenset(int(c) for c in a["walkable"]),
            sites=[Center(u=s["u"], v=s["v"], count=s["plants"]) for s in a["sites"]],
            snapshots=int(a["snapshots"]),
            plants=int(a["plants"]),
        )
    return out
