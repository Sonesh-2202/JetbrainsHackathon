"""Independent check of exported aggregates (Phase 2 gate).

Recomputes a few numbers for one subject team on one map with a separate, deliberately simple code
path. It reads the raw feed line by line and applies its own reversal rule, round rules and join.
It shares no logic with pipeline/aggregate.py, so agreement is evidence and not a re-run.
Valid games are taken from meta/games.csv (session_valid == True).

Prints counts only. Exit code 0 when every compared value agrees.

    python scripts/verify_aggregates.py --team 79 --map lotus
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

from pipeline.io import feed_path, read_jsonl_zst, resolve_data_dir, supplement_path  # noqa: E402


def _time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def cancelled_ids(envelopes: list[dict[str, Any]]) -> set[str]:
    """Own reversal rule: a `!` event cancels the latest open event with the same key."""
    open_by_key: dict[tuple[Any, ...], list[str]] = defaultdict(list)
    dead: set[str] = set()
    for env in envelopes:
        for ev in env["events"]:
            key = (
                ev["type"].replace("!", ""),
                (ev.get("actor") or {}).get("id"),
                (ev.get("target") or {}).get("id"),
            )
            if "!" in ev["type"]:
                stack = open_by_key.get(key)
                if stack:
                    dead.add(stack.pop())
                    dead.add(ev["id"])
            else:
                open_by_key[key].append(ev["id"])
    return dead


def read_effective(path: Path) -> list[dict[str, Any]]:
    envelopes = list(read_jsonl_zst(path))
    dead = cancelled_ids(envelopes)
    out = []
    for env in envelopes:
        events = [ev for ev in env["events"] if ev["id"] not in dead]
        if events:
            out.append({**env, "events": events})
    return out


def _game_of(ev: dict[str, Any]) -> str | None:
    delta_games = (ev.get("seriesStateDelta") or {}).get("games") or []
    return delta_games[0]["id"] if delta_games else None


def _series_facts(args: tuple[str, str, str, frozenset[str], frozenset[str]]) -> dict[str, Any]:
    """Rounds (with sides, operator holders, winners) and joined casts for one series."""
    data_dir, series_id, map_name, valid_games, team_ids = args
    feed = Path(data_dir) / "val" / f"events_{series_id}_grid.jsonl.zst"
    envelopes = read_effective(feed)
    rounds: dict[tuple[str, str], dict[str, Any]] = {}
    game_map: dict[str, str] = {}
    freezetime_start: dict[tuple[str, str], datetime] = {}
    feed_casts: dict[str, dict[str, Any]] = {}

    for env in envelopes:
        at = _time(env["occurredAt"])
        for ev in env["events"]:
            state = ev.get("seriesState") or {}
            for g in state.get("games") or []:
                if (g.get("map") or {}).get("name"):
                    game_map[g["id"]] = g["map"]["name"]
            gid = _game_of(ev)
            actor = ev.get("actor") or {}
            target = ev.get("target") or {}
            etype = ev["type"]

            if etype == "round-started-freezetime":
                rid = actor.get("id")
                freezetime_start[(gid, rid)] = at
                if ev.get("includesFullState"):
                    for g in state.get("games") or []:
                        if g["id"] != gid:
                            continue
                        for seg in g.get("segments") or []:
                            if seg.get("id") == rid:
                                rec = rounds.setdefault((gid, rid), {})
                                rec["sides"] = {
                                    t["id"]: t["side"]
                                    for t in seg.get("teams") or []
                                    if t.get("side")
                                }
            elif etype == "round-ended-freezetime":
                rid = actor.get("id")
                rec = rounds.setdefault((gid, rid), {})
                rec["live"] = at
                if ev.get("includesFullState"):
                    holders: set[str] = set()
                    for g in state.get("games") or []:
                        if g["id"] != gid:
                            continue
                        for team in g.get("teams") or []:
                            for p in team.get("players") or []:
                                for item in (p.get("inventory") or {}).get("items") or []:
                                    if (
                                        item.get("id") == "operator"
                                        and (item.get("quantity") or 0) > 0
                                    ):
                                        holders.add(team["id"])
                    rec["holders"] = holders
            elif etype == "team-won-round" and target.get("stateDelta"):
                for t in target["stateDelta"].get("teams") or []:
                    if t.get("won") is True:
                        rounds.setdefault((gid, target["id"]), {})["winner"] = t["id"]
            elif etype == "game-ended-round":
                rounds.setdefault((gid, target.get("id")), {})["end"] = at
            elif etype == "player-used-ability":
                feed_casts[ev["id"]] = ev

    valid_rounds = {
        key: rec
        for key, rec in rounds.items()
        if key[0] in valid_games and game_map.get(key[0]) == map_name
    }

    joined = 0
    plants = 0
    for env in envelopes:
        for ev in env["events"]:
            if ev["type"] == "player-completed-plantBomb":
                gid = _game_of(ev)
                if gid in valid_games and game_map.get(gid) == map_name:
                    plants += 1

    supp = supplement_path(Path(data_dir), series_id)
    if supp.exists():
        for row in read_jsonl_zst(supp):
            if not row.get("in_grid") or row.get("quality") != "ok":
                continue
            ev = feed_casts.get(row.get("grid_event_id") or "")
            if ev is None:
                continue
            team = (ev["actor"].get("state") or {}).get("teamId")
            gid = _game_of(ev)
            if team not in team_ids or gid not in valid_games or game_map.get(gid) != map_name:
                continue
            at = _time(row["occurred_at"])
            for (rgid, rid), rec in valid_rounds.items():
                if rgid != gid or "live" not in rec or "end" not in rec:
                    continue
                start = freezetime_start.get((rgid, rid))
                if start is None or not (start <= at <= rec["end"]):
                    continue
                if team in (rec.get("sides") or {}):
                    joined += 1
                break

    return {"rounds": valid_rounds, "joined_casts": joined, "plants": plants}


def _plants_for_series(args: tuple[str, str, str, frozenset[str]]) -> int:
    data_dir, series_id, map_name, valid_games = args
    path = feed_path(Path(data_dir), series_id)
    if not path.exists():
        return 0
    count = 0
    game_map: dict[str, str] = {}
    for env in read_effective(path):
        for ev in env["events"]:
            for g in (ev.get("seriesState") or {}).get("games") or []:
                if (g.get("map") or {}).get("name"):
                    game_map[g["id"]] = g["map"]["name"]
            gid = _game_of(ev)
            if (
                ev["type"] == "player-completed-plantBomb"
                and gid in valid_games
                and game_map.get(gid) == map_name
            ):
                count += 1
    return count


def _wilson(k: int, n: int) -> tuple[float, float]:
    """Hand formula, written out again here on purpose (not imported from pipeline.stats)."""
    z = 1.96
    if n == 0:
        return 0.0, 1.0
    p = k / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return max(0.0, centre - half), min(1.0, centre + half)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--team", default="79")
    parser.add_argument("--map", default="lotus")
    parser.add_argument("--aggregates", default=str(PROJECT_ROOT / "scratch" / "aggregates"))
    parser.add_argument("--workers", type=int, default=16)
    args = parser.parse_args()

    data_dir = resolve_data_dir()
    valid_games: set[str] = set()
    all_series: set[str] = set()
    team_series: set[str] = set()
    with (data_dir / "meta" / "games.csv").open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            if row["title"] != "val" or row["session_valid"] != "True":
                continue
            valid_games.add(row["game_id"])
            all_series.add(row["series_id"])
            if args.team in (row["team1_id"], row["team2_id"]) and row["map"] == args.map:
                team_series.add(row["series_id"])
    valid_frozen = frozenset(valid_games)
    print(f"team {args.team} on {args.map}: {len(team_series)} series with valid games")

    facts = [
        _series_facts((str(data_dir), s, args.map, valid_frozen, frozenset({args.team})))
        for s in sorted(team_series, key=int)
    ]
    rounds_attack = rounds_defense = bought_attack = bought_defense = 0
    joined_total = 0
    for fact in facts:
        joined_total += fact["joined_casts"]
        for rec in fact["rounds"].values():
            if "live" not in rec or "winner" not in rec:
                continue  # complete rounds only, as in the pipeline denominators
            side = (rec.get("sides") or {}).get(args.team)
            if side is None:
                continue
            if side == "attacker":
                rounds_attack += 1
                bought_attack += args.team in rec.get("holders", set())
            else:
                rounds_defense += 1
                bought_defense += args.team in rec.get("holders", set())

    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        plant_counts = list(
            pool.map(
                _plants_for_series,
                [(str(data_dir), s, args.map, valid_frozen) for s in sorted(all_series, key=int)],
                chunksize=8,
            )
        )
    plants_total = sum(plant_counts)

    exported = json.loads(
        (Path(args.aggregates) / "teams" / f"{args.team}.json").read_text(encoding="utf-8")
    )
    maps_meta = json.loads((Path(args.aggregates) / "maps.json").read_text(encoding="utf-8"))
    block = exported["maps"][args.map]
    checks: list[tuple[str, Any, Any]] = [
        ("rounds, attacker side", rounds_attack, block["rounds"].get("attacker", 0)),
        ("rounds, defender side", rounds_defense, block["rounds"].get("defender", 0)),
        (
            "operator bought, attacker",
            bought_attack,
            block["operator"].get("attacker", {}).get("bought", 0),
        ),
        (
            "operator bought, defender",
            bought_defense,
            block["operator"].get("defender", {}).get("bought", 0),
        ),
        ("utility casts joined, all sides and agents", joined_total, block["casts"]),
        (
            "plant events on map, valid games, all series",
            plants_total,
            maps_meta[args.map]["plants"],
        ),
    ]
    smoke = [r for r in block["utility"] if r["class"] == "smoke" and r["side"] == "attacker"]
    if smoke:
        row = smoke[0]
        lo, hi = _wilson(row["rounds_with"], row["rounds_available"])
        checks.append(
            (f"Wilson low, {row['agent']} smoke, attacker", round(lo, 4), row["wilson"][0])
        )
        checks.append(
            (f"Wilson high, {row['agent']} smoke, attacker", round(hi, 4), row["wilson"][1])
        )

    failures = 0
    for name, mine, theirs in checks:
        ok = mine == theirs or (isinstance(mine, float) and abs(mine - theirs) < 1e-3)
        failures += not ok
        print(f"{'OK  ' if ok else 'FAIL'} {name}: independent={mine} aggregate={theirs}")
    print(f"{len(checks) - failures} of {len(checks)} agree")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
