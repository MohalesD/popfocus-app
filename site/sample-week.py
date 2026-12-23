"""Makes one believable, made-up week and saves what PopFocus's Claude connector answers about it.
   python3 site/sample-week.py <popfocus binary> <empty data folder>   writes site/claude-data.json"""
import csv, json, os, pathlib, subprocess, sys
exe, data = sys.argv[1], pathlib.Path(sys.argv[2])
log = data / "log"; log.mkdir(parents=True, exist_ok=True)
C = {"cove-hotel": "Cove Hotel", "juno-foods": "Juno Foods", "north-clinic": "North Clinic", "personal": "Personal"}
T = {"retainer": "Retainer", "build": "Build", "recruiting": "Recruiting", "admin": "Admin"}
A, S = "attended", "supervising"
WEEK = {  # day: start, end, client, type, mode, task, source
 "2026-12-14": [("09:02", "10:16", "cove-hotel", "retainer", A, "Handbook edits"), ("10:16", "11:30", "juno-foods", "build", A, "Menu sync spec"), ("11:30", "12:44", "north-clinic", "build", S, "Agent builds intake form"), ("13:30", "15:45", "cove-hotel", "retainer", A, "Holiday pay policy"), ("15:45", "17:20", "juno-foods", "recruiting", A, "Line cook screens")],
 "2026-12-15": [("08:55", "11:40", "cove-hotel", "build", S, "Agent builds onboarding portal"), ("11:40", "12:30", "cove-hotel", "retainer", A, "Call with the GM"), ("14:05", "16:50", "juno-foods", "build", A, "Menu sync, first pass"), ("16:50", "17:30", "north-clinic", "admin", A, "Contract review")],
 "2026-12-16": [("09:10", "12:15", "north-clinic", "build", S, "Agent tests intake form"), ("13:00", "15:10", "cove-hotel", "build", A, "Onboarding portal fixes"), ("15:10", "17:40", "juno-foods", "build", S, "Agent builds menu sync")],
 "2026-12-17": [("09:00", "10:30", "cove-hotel", "retainer", A, "Exit interview prep"), ("12:10", "14:20", "juno-foods", "recruiting", A, "Offer letters"), ("14:20", "16:05", "cove-hotel", "build", S, "Agent builds onboarding portal"), ("16:05", "16:35", "personal", "admin", A, "Dentist")],
 "2026-12-18": [("09:05", "11:20", "cove-hotel", "retainer", A, "Handbook, final read"), ("11:20", "12:35", "juno-foods", "build", A, "Menu sync handoff"), ("13:20", "14:30", "north-clinic", "build", A, "Intake form launch")],
}
head = "date,start_iso,end_iso,planned_min,elapsed_min,paused_min,status,client,client_id,work_type,type_id,project,billable,lane,mode,task,source,user,app_version".split(",")
mins = lambda t: int(t[:2]) * 60 + int(t[3:])
with open(log / "popfocus-time-log.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(head)
    for d, rows in WEEK.items():
        for a, b, c, t, m, task in rows:
            w.writerow([d, f"{d}T{a}:00-05:00", f"{d}T{b}:00-05:00", "", f"{mins(b) - mins(a)}.0", "0.0", "switched", C[c], c, T[t], t, "", "", "", m, task, "timer", "You", "0.7.0"])
json.dump({"user": "You", "log_folder": str(log), "quick": []}, open(data / "config.json", "w"))
json.dump({"items": [{"id": i, "kind": "client", "name": n, "excluded": i == "personal"} for i, n in C.items()] + [{"id": i, "kind": "type", "name": n} for i, n in T.items()]}, open(data / "taxonomy.json", "w"))
R = {"from": "2026-12-14", "to": "2026-12-18"}
ASK = {"week": ("friday_close", {"week_of": "2026-12-14"}), "gaps": ("friday_close", {"week_of": "2026-12-14"}), "agents": ("friday_close", {"week_of": "2026-12-14"}), "invoice": ("entries", {**R, "client": "Cove Hotel"})}
msgs = [{"jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "page", "version": "1"}}}]
msgs += [{"jsonrpc": "2.0", "id": i + 1, "method": "tools/call", "params": {"name": n, "arguments": a}} for i, (n, a) in enumerate(ASK.values())]
r = subprocess.run([exe, "--mcp"], input="\n".join(map(json.dumps, msgs)) + "\n", text=True, capture_output=True, timeout=20, env={**os.environ, "POPFOCUS_DATA": str(data)})
out = [json.loads(x)["result"] for x in r.stdout.splitlines()][1:]
assert len(out) == len(ASK) and not any(x.get("isError") for x in out), r.stdout + r.stderr
json.dump({k: {"tool": n, "args": a, "got": o["structuredContent"]} for (k, (n, a)), o in zip(ASK.items(), out)}, open(pathlib.Path(__file__).with_name("claude-data.json"), "w"), indent=1)
print("site/claude-data.json written")
