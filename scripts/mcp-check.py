"""Asks the built app about a made-up log over --mcp, starting from a 0.2 config."""
import datetime as dt, json, os, subprocess, sys, tempfile

exe = sys.argv[1] if len(sys.argv) > 1 else "src-tauri/target/debug/popfocus"
D = tempfile.mkdtemp()
os.mkdir(D + "/log")
json.dump({"user": "Mo", "log_folder": D + "/log", "quick": [{"client_id": "marlow", "type_id": "build", "mode": "attended"}]}, open(D + "/config.json", "w"))
json.dump({"items": [{"id": "marlow", "kind": "client", "name": "MARLOW"}, {"id": "build", "kind": "type", "name": "Build"}]}, open(D + "/taxonomy.json", "w"))
H = "date,start_iso,end_iso,planned_min,elapsed_min,paused_min,status,client,client_id,work_type,type_id,project,billable,lane,mode,task,source,user,app_version\n"
t = dt.date.today(); m = t - dt.timedelta(days=t.weekday())
open(D + "/log/poprouser-time-log.csv", "w").write(H + f"{m},{m}T09:00:00-05:00,{m}T10:30:00-05:00,,90.0,0.0,completed,MARLOW,marlow,Build,build,,,,attended,memo,timer,Mo,0.4.0\n")
call = lambda i, n, a={}: {"jsonrpc": "2.0", "id": i, "method": "tools/call", "params": {"name": n, "arguments": a}}
msgs = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}},
        {"jsonrpc": "2.0", "method": "notifications/initialized"}, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}, call(3, "friday_close"), call(4, "entries"), call(5, "now")]
r = subprocess.run([exe, "--mcp"], input="\n".join(map(json.dumps, msgs)) + "\n", text=True, capture_output=True, timeout=20, env={**os.environ, "POPFOCUS_DATA": D, "DISPLAY": ""})
out = [json.loads(x) for x in r.stdout.splitlines()]
assert [x["id"] for x in out] == [1, 2, 3, 4, 5], (r.stdout, r.stderr)
assert [x["name"] for x in out[1]["result"]["tools"]] == ["hours", "entries", "friday_close", "now"]
week = out[2]["result"]["structuredContent"]
assert week["total_hours"] == 1.5 and week["by_client"] == [{"name": "MARLOW", "hours": 1.5}], week
assert out[3]["result"]["structuredContent"]["entries"][0]["task"] == "memo"
assert out[4]["result"]["structuredContent"]["running"] is None
print("Claude connector: all checks passed; data dir", D)
