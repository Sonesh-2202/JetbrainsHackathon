"""Exploration: schema of one series (keys and counts only, no raw values dumped)."""
import json
import sys
from collections import Counter

from pipeline.io import feed_path, read_jsonl_zst, resolve_data_dir

D = resolve_data_dir()
sid = sys.argv[1]

def shape(o, depth=0, maxd=4):
    if depth >= maxd: return type(o).__name__
    if isinstance(o, dict): return {k: shape(v, depth+1, maxd) for k, v in o.items()}
    if isinstance(o, list): return [shape(o[0], depth+1, maxd)] if o else []
    return type(o).__name__

types = Counter(); full = None; first_full = None; n = 0
for env in read_jsonl_zst(feed_path(D, sid)):
    n += 1
    for e in env["events"]:
        types[e["type"]] += 1
        if e.get("includesFullState") and e.get("seriesState"):
            full = e["seriesState"]
            if first_full is None and full.get("games"): first_full = e
print("envelopes", n)
for t, c in sorted(types.items()): print(f"  {c:7d} {t}")
g = full["games"][-1]
print("SERIES keys", list(full.keys()))
print("GAME keys", list(g.keys()))
print("GAME.map", json.dumps(g["map"])[:300])
print("GAME.clock", g.get("clock"))
print("SEGMENT[0] shape", json.dumps(shape(g["segments"][0], maxd=3))[:900])
print("TEAM shape", json.dumps(shape(g["teams"][0], maxd=2))[:900])
p = g["teams"][0]["players"][0]
print("PLAYER shape", json.dumps(shape(p, maxd=3))[:1500])

