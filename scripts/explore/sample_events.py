"""Exploration: show the first instance of selected event types, trimmed."""
import json
import sys

from pipeline.io import feed_path, read_jsonl_zst, resolve_data_dir

D = resolve_data_dir()
sid, wanted = sys.argv[1], sys.argv[2].split(",")
limit = int(sys.argv[3]) if len(sys.argv) > 3 else 1
seen = {}

def trim(o, depth=0):
    if isinstance(o, dict):
        if depth > 3: return "{...}"
        return {k: trim(v, depth+1) for k, v in o.items() if k not in ("statePath","damageDealtSources","damageDealtTargets","killAssistsReceivedFromPlayer","teamkillAssistsReceivedFromPlayer","objectives","multikills","unitKills")}
    if isinstance(o, list):
        return [trim(x, depth+1) for x in o[:2]] + (["...+%d" % (len(o)-2)] if len(o) > 2 else [])
    return o

for env in read_jsonl_zst(feed_path(D, sid)):
    for e in env["events"]:
        t = e["type"]
        if t in wanted and seen.get(t, 0) < limit:
            seen[t] = seen.get(t, 0) + 1
            out = {"occurredAt": env["occurredAt"], "type": t, "includesFullState": e.get("includesFullState"),
                   "actor": trim(e["actor"]), "target": trim(e["target"]),
                   "seriesStateDelta": trim(e.get("seriesStateDelta"))}
            print(json.dumps(out)[:int(sys.argv[4]) if len(sys.argv) > 4 else 2500]); print()
