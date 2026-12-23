"""Writes THIRD_PARTY_LICENSES.txt: the license of every Rust crate in the Windows app."""
import json, pathlib, subprocess, sys
root = pathlib.Path(__file__).resolve().parent.parent
T = "x86_64-pc-windows-msvc"
m = json.loads(subprocess.check_output(["cargo", "metadata", "--format-version", "1", "--filter-platform", T, "--manifest-path", root / "src-tauri/Cargo.toml"]))
pk, nodes = {p["id"]: p for p in m["packages"]}, {n["id"]: n for n in m["resolve"]["nodes"]}
# Only what ends up in the app: normal dependencies, not build tools or test helpers.
seen, todo = set(), [m["resolve"]["root"]]
while todo:
    i = todo.pop()
    if i in seen: continue
    seen.add(i)
    if any("proc-macro" in t["kind"] for t in pk[i]["targets"]): continue
    todo += [d["pkg"] for d in nodes[i]["deps"] if any(k["kind"] is None for k in d["dep_kinds"])]
texts, bare = {}, []
for i in sorted(seen, key=lambda i: pk[i]["name"]):
    p = pk[i]
    if not p["source"]: continue
    d = pathlib.Path(p["manifest_path"]).parent
    fs = sorted(f for f in d.iterdir() if f.is_file() and f.name.upper().startswith(("LICENSE", "LICENCE", "COPYING", "NOTICE", "UNLICENSE")))
    label = f'{p["name"]} {p["version"]} ({p["license"] or "see text"})'
    if not fs: bare.append(f'{label}, {p["repository"] or ""}, by {", ".join(p["authors"]) or "its contributors"}')
    for f in fs: texts.setdefault(f.read_text("utf-8", "replace").strip(), []).append(label)
kinds = sorted({pk[i]["license"] or "?" for i in seen if pk[i]["source"]})
if any("GPL" in k and " OR " not in k for k in kinds): sys.exit(f"A license here needs a person to look at it: {kinds}")
out = ["PopFocus is made with the work below. Thank you to everyone who wrote it.\n", "Atkinson Hyperlegible, Copyright 2020 Braille Institute of America, Inc.\n" + (root / "public/fonts/OFL-Atkinson.txt").read_text("utf-8").strip()]
out += ["\n".join(sorted(set(n))) + "\n\n" + t for t, n in texts.items()]
if bare: out.append("These name a license but ship no text of it:\n" + "\n".join(bare))
(root / "THIRD_PARTY_LICENSES.txt").write_text(("\n\n" + "=" * 78 + "\n\n").join(out) + "\n", "utf-8")
print(len(seen), "crates,", len(texts), "texts,", len(bare), "without text;", kinds)
