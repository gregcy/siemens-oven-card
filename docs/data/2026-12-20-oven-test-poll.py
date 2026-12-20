import json, os, time, urllib.request, datetime, sys
tok = os.environ["SUPERVISOR_TOKEN"]
req = lambda: urllib.request.Request("http://supervisor/core/api/states", headers={"Authorization": "Bearer " + tok})
seen = {}
while True:
    try:
        data = json.load(urllib.request.urlopen(req(), timeout=10))
    except Exception as e:
        print(datetime.datetime.now().isoformat(timespec="seconds"), "ERR", e, flush=True); time.sleep(2); continue
    now = datetime.datetime.now().isoformat(timespec="seconds")
    for s in data:
        e = s["entity_id"]
        if "kitchen_siemens_oven" not in e and "hb676g5s6" not in e:
            continue
        if e.startswith("button.") or "wifi" in e:
            continue
        key = (s["state"], s["last_updated"])
        if seen.get(e) != key:
            seen[e] = key
            print(now, e, repr(s["state"]), "lu=" + s["last_updated"][11:19], "lc=" + s["last_changed"][11:19], flush=True)
    time.sleep(2)
