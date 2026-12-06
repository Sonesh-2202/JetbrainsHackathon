"""Exploration: how many players carry a position in each event's seriesState; inventory item shape."""
import json
import sys
from collections import Counter

from pipeline.io import feed_path, read_jsonl_zst, resolve_data_dir

D = resolve_data_dir(); sid = sys.argv[1]
pos_counts = Counter(); by_type = {}; inv_example = None; item_ids = Counter(); seen_inv = 0
for env in read_jsonl_zst(feed_path(D, sid)):
    for e in env["events"]:
        ss = e.get("seriesState") or {}
        n = 0
        for g in ss.get("games", [])[-1:]:
            for t in g.get("teams", []):
                for p in t.get("players", []):
                    if "position" in p: n += 1
                    for it in (p.get("inventory") or {}).get("items", []):
                        if e.get("includesFullState"): item_ids[it.get("id")] += 1
                        if inv_example is None: inv_example = it
        pos_counts[n] += 1
        by_type.setdefault(e["type"], Counter())[n] += 1
print("players-with-position per event:", sorted(pos_counts.items()))
for t, c in sorted(by_type.items()): print(f"  {t}: {dict(c)}")
print("inventory item example:", json.dumps(inv_example))
print("item ids in full states:", item_ids.most_common())
