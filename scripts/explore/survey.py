"""Exploration survey across a stratified sample of VALORANT series. Prints aggregate counts only.

Usage: python scripts/explore/survey.py [per_event] [workers]
"""

from __future__ import annotations

import csv
import random
import statistics
import sys
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor

from pipeline.io import feed_path, read_jsonl_zst, resolve_data_dir, supplement_path

D = resolve_data_dir()


def load_rosters() -> dict[tuple[str, str], str]:
    with open(D / "meta" / "rosters.csv", encoding="utf-8", newline="") as f:
        return {
            (r["game_id"], r["player_id"]): r["character_name"]
            for r in csv.DictReader(f)
            if r["title"] == "val"
        }


ROSTERS = load_rosters()


def survey(sid: str) -> dict:
    out = {
        "types": Counter(), "agent_ability": Counter(), "sup_ability_slot": Counter(),
        "quality": Counter(), "in_grid": Counter(), "charges": Counter(), "frame_gap": [],
        "joined": 0, "used": 0, "pos_changed": 0, "pos_total": 0, "events_per_live_round": [],
        "freeze_to_end_s": [], "missing_char": 0,
    }
    sup = {}
    sp = supplement_path(D, sid)
    if sp.exists():
        for r in read_jsonl_zst(sp):
            out["sup_ability_slot"][(r.get("ability"), r.get("slot"))] += 1
            out["quality"][r.get("quality")] += 1
            out["in_grid"][r.get("in_grid")] += 1
            out["charges"][r.get("charges_consumed")] += 1
            fb, fa = r.get("frame_before"), r.get("frame_after")
            if fb and fa:
                out["frame_gap"].append(fa["offset_ms"] - fb["offset_ms"])
            if r.get("grid_event_id"):
                sup[r["grid_event_id"]] = r

    last_pos: dict[str, tuple[float, float]] = {}
    live = False
    live_events = 0
    freeze_end_t = None
    from datetime import datetime

    def ts(s: str) -> float:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()

    for env in read_jsonl_zst(feed_path(D, sid)):
        for e in env["events"]:
            t = e["type"]
            out["types"][t] += 1
            if t == "round-ended-freezetime":
                live, live_events, freeze_end_t = True, 0, ts(env["occurredAt"])
            elif t == "game-ended-round" and live:
                live = False
                out["events_per_live_round"].append(live_events)
                if freeze_end_t is not None:
                    out["freeze_to_end_s"].append(ts(env["occurredAt"]) - freeze_end_t)
            if live:
                live_events += 1
            games = (e.get("seriesStateDelta") or {}).get("games") or []
            gid = games[0]["id"] if games else None
            if t == "player-used-ability":
                out["used"] += 1
                out["joined"] += e["id"] in sup
                char = ROSTERS.get((gid, e["actor"]["id"]))
                if char is None:
                    out["missing_char"] += 1
                out["agent_ability"][(char, e["target"]["id"])] += 1
            ss = e.get("seriesState") or {}
            for g in ss.get("games", [])[-1:]:
                for team in g.get("teams", []):
                    for p in team.get("players", []):
                        pos = p.get("position")
                        if pos is None:
                            continue
                        xy = (pos["x"], pos["y"])
                        if live and p["id"] in last_pos:
                            out["pos_total"] += 1
                            out["pos_changed"] += last_pos[p["id"]] != xy
                        last_pos[p["id"]] = xy
    return out


def main() -> None:
    per_event = int(sys.argv[1]) if len(sys.argv) > 1 else 2
    workers = int(sys.argv[2]) if len(sys.argv) > 2 else 8
    with open(D / "val" / "series.csv", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    by_event = defaultdict(list)
    for r in rows:
        by_event[r["event"]].append(r["series_id"])
    rng = random.Random(7)
    sample = [s for ev in sorted(by_event) for s in rng.sample(by_event[ev], min(per_event, len(by_event[ev])))]
    print(f"sample: {len(sample)} series from {len(by_event)} events")

    agg = defaultdict(Counter)
    lists = defaultdict(list)
    scalars = Counter()
    with ProcessPoolExecutor(workers) as ex:
        for res in ex.map(survey, sample):
            for k, v in res.items():
                if isinstance(v, Counter):
                    agg[k].update(v)
                elif isinstance(v, list):
                    lists[k].extend(v)
                else:
                    scalars[k] += v

    print("== event types ==")
    for t, c in sorted(agg["types"].items()):
        print(f"  {c:8d} {t}")
    print("== scalars ==", dict(scalars))
    print("== supplement quality ==", dict(agg["quality"]))
    print("== in_grid ==", dict(agg["in_grid"]), "charges_consumed", dict(agg["charges"]))
    gaps = lists["frame_gap"]
    print("== frame gap ms: median", statistics.median(gaps), "p90", sorted(gaps)[int(len(gaps) * .9)])
    epr = lists["events_per_live_round"]
    print("== events per live round: median", statistics.median(epr), "min", min(epr), "max", max(epr))
    fe = lists["freeze_to_end_s"]
    print("== freeze end -> round end s: median", round(statistics.median(fe), 1), "max", round(max(fe), 1))
    print("== supplement (ability, slot) ==")
    for (a, s), c in sorted(agg["sup_ability_slot"].items(), key=lambda kv: (str(kv[0][0]), str(kv[0][1]))):
        print(f"  {c:7d} {a} {s}")
    print("== (agent, ability) from GRID feed ==")
    for (ch, ab), c in sorted(agg["agent_ability"].items(), key=lambda kv: (str(kv[0][0]), -kv[1])):
        print(f"  {c:7d} {ch} {ab}")


if __name__ == "__main__":
    main()
