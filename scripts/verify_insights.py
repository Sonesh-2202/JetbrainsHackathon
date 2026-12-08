"""Independent raw-feed verification of curated Phase 4 insights.

Streams raw `.jsonl.zst` series and supplement files with a minimal, standalone code path
(sharing no logic with `pipeline/aggregate.py`, `pipeline/rounds.py`, or `pipeline/utility.py`)
to re-derive 6 curated insights from raw events and verify they match the exported aggregates.

Prints aggregate counts only. Exit code 0 when every check passes.

    .venv\\Scripts\\python.exe scripts\\verify_insights.py
"""

from __future__ import annotations

import csv
import json
import math
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime
from pathlib import Path
from typing import Any

import yaml

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

from pipeline.io import feed_path, read_jsonl_zst, resolve_data_dir, supplement_path  # noqa: E402


def _time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _cancelled_ids(envelopes: list[dict[str, Any]]) -> set[str]:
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


def _game_of(ev: dict[str, Any]) -> str | None:
    games = (ev.get("seriesStateDelta") or {}).get("games") or []
    return games[0]["id"] if games else None


def _wilson(k: int, n: int) -> tuple[float, float]:
    if n == 0:
        return 0.0, 1.0
    z = 1.96
    p = k / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return round(max(0.0, centre - half), 4), round(min(1.0, centre + half), 4)


def _load_ability_map() -> dict[str, str]:
    raw = yaml.safe_load((PROJECT_ROOT / "config" / "abilities.yaml").read_text(encoding="utf-8"))
    out: dict[str, str] = {}
    for cls, slugs in (raw.get("classes") or {}).items():
        for slug in slugs:
            out[slug] = cls
    return out


def _op_holders(state: dict[str, Any], game_id: str) -> dict[str, str]:
    holders: dict[str, str] = {}
    for game in state.get("games") or []:
        if game.get("id") != game_id:
            continue
        for team in game.get("teams") or []:
            tid = team.get("id")
            for p in team.get("players") or []:
                for item in (p.get("inventory") or {}).get("items") or []:
                    if item.get("id") == "operator" and int(item.get("quantity") or 0) > 0:
                        holders[p["id"]] = tid
    return holders


def _scan_one_series(
    args: tuple[str, str, str, str, frozenset[str], dict[str, str]],
) -> dict[str, Any]:
    """Re-derive counts for one series of (team, map)."""
    data_dir_str, sid, team_id, map_name, valid_games, ability_map = args
    data_dir = Path(data_dir_str)
    total_rounds = {"attacker": 0, "defender": 0}
    op_bought = {"attacker": 0, "defender": 0}
    op_handoffs = {"attacker": 0, "defender": 0}
    handoff_targets: dict[tuple[str, str, str], int] = defaultdict(int)
    placeable_casts = {"attacker": 0, "defender": 0}
    placeable_buy_phase = {"attacker": 0, "defender": 0}
    rounds_with: dict[tuple[str, str, str], set[tuple[str, str]]] = defaultdict(set)

    feed = feed_path(data_dir, sid)
    if not feed.exists():
        return {
            "rounds": total_rounds,
            "op_bought": op_bought,
            "op_handoffs": op_handoffs,
            "handoff_targets": {},
            "placeable_casts": placeable_casts,
            "placeable_buy_phase": placeable_buy_phase,
            "rounds_with": {},
        }
    envelopes = list(read_jsonl_zst(feed))
    dead = _cancelled_ids(envelopes)

    game_map: dict[str, str] = {}
    chars: dict[str, str] = {}
    rounds: dict[tuple[str, str], dict[str, Any]] = {}
    casts_by_id: dict[str, dict[str, Any]] = {}

    for env in envelopes:
        at = _time(env["occurredAt"])
        for ev in env["events"]:
            if ev["id"] in dead:
                continue
            state = ev.get("seriesState") or {}
            for g in state.get("games") or []:
                if (g.get("map") or {}).get("name"):
                    game_map[g["id"]] = g["map"]["name"]
                for t in g.get("teams") or []:
                    for p in t.get("players") or []:
                        ch = p.get("character")
                        if ch and p.get("id") and p["id"] not in chars:
                            chars[p["id"]] = ch.get("id") if isinstance(ch, dict) else str(ch)

            gid = _game_of(ev)
            et = ev["type"]
            actor = ev.get("actor") or {}
            target = ev.get("target") or {}

            if et == "round-started-freezetime":
                rid = actor.get("id")
                rec = rounds.setdefault((gid or "", rid or ""), {})
                rec["freeze"] = at
                if ev.get("includesFullState"):
                    for g in state.get("games") or []:
                        if g.get("id") != gid:
                            continue
                        for seg in g.get("segments") or []:
                            if seg.get("id") == rid:
                                rec["sides"] = {
                                    t["id"]: t["side"]
                                    for t in seg.get("teams") or []
                                    if t.get("side")
                                }
            elif et == "round-ended-freezetime":
                rid = actor.get("id")
                rec = rounds.setdefault((gid or "", rid or ""), {})
                rec["live"] = at
                if ev.get("includesFullState"):
                    holders = _op_holders(state, gid or "")
                    rec["op_start"] = any(t == team_id for t in holders.values())
            elif et == "team-won-round" and target.get("stateDelta"):
                for t in target["stateDelta"].get("teams") or []:
                    if t.get("won") is True:
                        rounds.setdefault((gid or "", target.get("id") or ""), {})["winner"] = t[
                            "id"
                        ]
            elif et == "player-used-ability":
                casts_by_id[ev["id"]] = ev
            elif et == "game-ended-round":
                rid = target.get("id")
                rounds.setdefault((gid or "", rid or ""), {})["end"] = at

    complete_rounds: dict[tuple[str, str], dict[str, Any]] = {}
    for (gid, rid), rec in rounds.items():
        if gid not in valid_games or game_map.get(gid) != map_name:
            continue
        if "live" not in rec or "winner" not in rec or "freeze" not in rec:
            continue
        side = (rec.get("sides") or {}).get(team_id)
        if side not in ("attacker", "defender"):
            continue
        complete_rounds[(gid, rid)] = rec
        total_rounds[side] += 1
        if rec.get("op_start"):
            op_bought[side] += 1

    for side, player_id in _scoped_handoffs(
        envelopes, dead, complete_rounds, valid_games, game_map, map_name, team_id
    ):
        op_handoffs[side] += 1
        handoff_targets[(side, player_id, chars.get(player_id, "unknown"))] += 1

    supp = supplement_path(data_dir, sid)
    if supp.exists():
        by_game_rounds: dict[str, list[tuple[str, dict[str, Any]]]] = defaultdict(list)
        for (gid, rid), rec in complete_rounds.items():
            by_game_rounds[gid].append((rid, rec))
        for row in read_jsonl_zst(supp):
            if not row.get("in_grid") or row.get("quality") != "ok":
                continue
            ev = casts_by_id.get(row.get("grid_event_id") or "")
            if ev is None:
                continue
            actor_state = (ev.get("actor") or {}).get("state") or {}
            if actor_state.get("teamId") != team_id:
                continue
            gid = _game_of(ev) or ""
            if gid not in valid_games or game_map.get(gid) != map_name:
                continue
            at = _time(row["occurred_at"])
            matched_round = None
            for rid, rec in by_game_rounds.get(gid, []):
                end = rec.get("end")
                if rec["freeze"] <= at and (end is None or at <= end):
                    matched_round = (rid, rec)
                    break
            if matched_round is None:
                continue
            rid, rec = matched_round
            side = rec["sides"][team_id]
            player_id = (ev.get("actor") or {}).get("id") or ""
            agent = chars.get(player_id, "unknown")
            slug = (ev.get("target") or {}).get("id") or ""
            slot = row.get("slot") or ""
            cls = "ultimate" if slot == "ULTIMATE" else ability_map.get(slug, "other")
            rounds_with[(side, agent, cls)].add((gid, rid))
            if cls == "placeable":
                placeable_casts[side] += 1
                if at < rec["live"]:
                    placeable_buy_phase[side] += 1

    return {
        "rounds": total_rounds,
        "op_bought": op_bought,
        "op_handoffs": op_handoffs,
        "handoff_targets": dict(handoff_targets),
        "placeable_casts": placeable_casts,
        "placeable_buy_phase": placeable_buy_phase,
        "rounds_with": {k: len(v) for k, v in rounds_with.items()},
    }


def _scan_team_map(
    data_dir: Path,
    team_id: str,
    map_name: str,
    valid_games: frozenset[str],
    series_ids: list[str],
    ability_map: dict[str, str],
) -> dict[str, Any]:
    total_rounds = {"attacker": 0, "defender": 0}
    op_bought = {"attacker": 0, "defender": 0}
    op_handoffs = {"attacker": 0, "defender": 0}
    handoff_targets: dict[tuple[str, str, str], int] = defaultdict(int)
    placeable_casts = {"attacker": 0, "defender": 0}
    placeable_buy_phase = {"attacker": 0, "defender": 0}
    rounds_with: dict[tuple[str, str, str], int] = defaultdict(int)

    tasks = [
        (str(data_dir), sid, team_id, map_name, valid_games, ability_map) for sid in series_ids
    ]
    with ProcessPoolExecutor(max_workers=16) as pool:
        for res in pool.map(_scan_one_series, tasks, chunksize=2):
            for s in ("attacker", "defender"):
                total_rounds[s] += res["rounds"][s]
                op_bought[s] += res["op_bought"][s]
                op_handoffs[s] += res["op_handoffs"][s]
                placeable_casts[s] += res["placeable_casts"][s]
                placeable_buy_phase[s] += res["placeable_buy_phase"][s]
            for k, v in res["handoff_targets"].items():
                handoff_targets[k] += v
            for k, v in res["rounds_with"].items():
                rounds_with[k] += v

    return {
        "rounds": total_rounds,
        "op_bought": op_bought,
        "op_handoffs": op_handoffs,
        "handoff_targets": dict(handoff_targets),
        "placeable_casts": placeable_casts,
        "placeable_buy_phase": placeable_buy_phase,
        "rounds_with": dict(rounds_with),
    }


def _scoped_handoffs(
    envelopes: list[dict[str, Any]],
    dead: set[str],
    complete_rounds: dict[tuple[str, str], dict[str, Any]],
    valid_games: frozenset[str],
    game_map: dict[str, str],
    map_name: str,
    team_id: str,
) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    active_key: tuple[str, str] | None = None
    active_holder: str | None = None
    for env in envelopes:
        for ev in env["events"]:
            if ev["id"] in dead:
                continue
            gid = _game_of(ev) or ""
            et = ev["type"]
            actor = ev.get("actor") or {}
            target = ev.get("target") or {}
            state = ev.get("seriesState") or {}
            if et == "round-started-freezetime":
                active_key = None
                active_holder = None
            elif et == "round-ended-freezetime":
                key = (gid, actor.get("id") or "")
                if key in complete_rounds and ev.get("includesFullState"):
                    active_key = key
                    holders = _op_holders(state, gid)
                    th = sorted(p for p, t in holders.items() if t == team_id)
                    active_holder = th[0] if th else None
                continue
            if (
                active_key
                and active_key[0] == gid
                and ev.get("includesFullState")
                and gid in valid_games
                and game_map.get(gid) == map_name
            ):
                holders = _op_holders(state, gid)
                th = sorted(p for p, t in holders.items() if t == team_id)
                if not th:
                    active_holder = None
                elif active_holder is not None and active_holder not in th:
                    active_holder = th[0]
                    side = complete_rounds[active_key]["sides"][team_id]
                    out.append((side, active_holder))
            if et == "game-ended-round" and active_key == (gid, target.get("id") or ""):
                active_key = None
                active_holder = None
    return out


def main() -> int:
    data_dir = resolve_data_dir()
    ability_map = _load_ability_map()
    agg_dir = PROJECT_ROOT / "scratch" / "aggregates"

    valid_games: set[str] = set()
    team_map_series: dict[tuple[str, str], set[str]] = defaultdict(set)
    with (data_dir / "meta" / "games.csv").open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            if row["title"] != "val" or row["session_valid"] != "True":
                continue
            valid_games.add(row["game_id"])
            for col in ("team1_id", "team2_id"):
                team_map_series[(row[col], row["map"])].add(row["series_id"])

    valid_frozen = frozenset(valid_games)
    targets = [
        ("52324", "haven"),
        ("79", "lotus"),
        ("79", "pearl"),
        ("96", "lotus"),
    ]
    scans = {
        (tid, mp): _scan_team_map(
            data_dir,
            tid,
            mp,
            valid_frozen,
            sorted(team_map_series[(tid, mp)], key=int),
            ability_map,
        )
        for tid, mp in targets
    }
    exports = {
        tid: json.loads((agg_dir / "teams" / f"{tid}.json").read_text(encoding="utf-8"))
        for tid, _ in targets
    }

    checks: list[tuple[str, Any, Any]] = []

    # 1. FlyQuest Red Haven defense: Viper placeable utility
    fq = scans[("52324", "haven")]
    fq_exp = exports["52324"]["maps"]["haven"]
    fq_viper = next(
        r
        for r in fq_exp["utility"]
        if r["side"] == "defender" and r["agent"] == "viper" and r["class"] == "placeable"
    )
    checks.append(
        (
            "1. FlyQuest Red Haven def Viper placeable (rounds)",
            (fq["rounds_with"][("defender", "viper", "placeable")], fq["rounds"]["defender"]),
            (fq_viper["rounds_with"], fq_viper["rounds_available"]),
        )
    )
    checks.append(
        (
            "1b. FlyQuest Red Haven def Viper placeable Wilson",
            list(
                _wilson(
                    fq["rounds_with"][("defender", "viper", "placeable")],
                    fq["rounds"]["defender"],
                )
            ),
            fq_viper["wilson"],
        )
    )

    # 2. FlyQuest Red Haven defense: placeable buy-phase timing
    exp_buy = sum(
        n
        for k, n in fq_exp["grids"].items()
        for parts in [k.split("|")]
        if parts[0] == "defender" and parts[2] == "placeable" and parts[3] == "pre-round"
        for _, n in [x for x in fq_exp["grids"][k]]
    )
    exp_placeable_total = sum(
        n
        for k, cells in fq_exp["grids"].items()
        for parts in [k.split("|")]
        if parts[0] == "defender" and parts[2] == "placeable"
        for _, n in cells
    )
    checks.append(
        (
            "2. FlyQuest Red Haven def placeable buy-phase timing",
            (fq["placeable_buy_phase"]["defender"], fq["placeable_casts"]["defender"]),
            (exp_buy, exp_placeable_total),
        )
    )

    # 3. FlyQuest Red Haven defense: Operator buy rate
    fq_op = fq_exp["operator"]["defender"]
    checks.append(
        (
            "3. FlyQuest Red Haven def Operator bought",
            (fq["op_bought"]["defender"], fq["rounds"]["defender"]),
            (fq_op["bought"], fq_op["rounds"]),
        )
    )

    # 4. Cloud9 Pearl defense: Operator mid-round handoffs
    c9p = scans[("79", "pearl")]
    c9p_op = exports["79"]["maps"]["pearl"]["operator"]["defender"]
    checks.append(
        (
            "4. Cloud9 Pearl def Operator mid-round handoffs",
            c9p["op_handoffs"]["defender"],
            c9p_op["handoffs_in_round"],
        )
    )

    # 5. Cloud9 self-scout Lotus defense: Vyse placeable
    c9l = scans[("79", "lotus")]
    c9l_vyse = next(
        r
        for r in exports["79"]["maps"]["lotus"]["utility"]
        if r["side"] == "defender" and r["agent"] == "vyse" and r["class"] == "placeable"
    )
    checks.append(
        (
            "5. Cloud9 Lotus def Vyse placeable",
            (c9l["rounds_with"][("defender", "vyse", "placeable")], c9l["rounds"]["defender"]),
            (c9l_vyse["rounds_with"], c9l_vyse["rounds_available"]),
        )
    )

    # 6. G2 Esports Lotus defense: Omen smoke
    g2l = scans[("96", "lotus")]
    g2l_omen = next(
        r
        for r in exports["96"]["maps"]["lotus"]["utility"]
        if r["side"] == "defender" and r["agent"] == "omen" and r["class"] == "smoke"
    )
    checks.append(
        (
            "6. G2 Esports Lotus def Omen smoke",
            (g2l["rounds_with"][("defender", "omen", "smoke")], g2l["rounds"]["defender"]),
            (g2l_omen["rounds_with"], g2l_omen["rounds_available"]),
        )
    )
    checks.append(
        (
            "6b. G2 Esports Lotus def Omen smoke Wilson",
            list(
                _wilson(
                    g2l["rounds_with"][("defender", "omen", "smoke")], g2l["rounds"]["defender"]
                )
            ),
            g2l_omen["wilson"],
        )
    )

    failures = 0
    for label, mine, theirs in checks:
        ok = mine == theirs
        failures += not ok
        print(f"{'OK  ' if ok else 'FAIL'} {label}: independent={mine} export={theirs}")
    print(f"{len(checks) - failures} of {len(checks)} checks agree")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
