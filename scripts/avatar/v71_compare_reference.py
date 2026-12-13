"""Engine renders (v71_render.mjs render) vs the production reference compositor compose() of compose_v71.py, for an import
made FROM a production-layout folder (`"version": "v7.1"`). Each plan's look is mapped back to the folder's layer ids through
import_report.json `mapping`; looks the reference cannot express (skin hex without a tone file, full-view head-group layers
without a `full` copy) are skipped and listed. Premultiplied RGBA difference, 0..255.

usage: v71_compare_reference.py <import out dir> <production assets dir> <dir holding compose_v71.py>"""
import json, os, sys
import numpy as np
from PIL import Image

out, assets, cdir = sys.argv[1:4]
sys.path.insert(0, cdir)
sys.path.insert(0, os.path.dirname(cdir))
import compose_v71 as C  # noqa: E402

J = json.load(open(os.path.join(assets, "assets.json")))
R = json.load(open(os.path.join(out, "import_report.json")))
man = json.load(open(os.path.join(out, "manifest.v71.json")))
plans = json.load(open(os.path.join(out, "engine", "plans.json")))
rev = {}  # (g, key, value) → layer id
for k, v in R["mapping"].items():
    g, lid = k.split(":", 1)
    key, val = v.split(" ")[0].split(":", 1)
    rev[(g, key, val)] = lid

slot_of = {r["id"]: r["slot"] for r in J["layers"]}
VIEW = {"bust": "wbust", "full": "full"}


def prem(a):
    a = a.astype(np.float64)
    return np.concatenate([a[..., :3] * a[..., 3:] / 255.0, a[..., 3:]], -1)


part_of = {q["src"]: (q["gender"], q["key"], q["value"]) for q in man["parts"]}
eye_src = {d["src"]: "eyes_" + d["id"] for d in man["derived"]}
rows, skipped = {}, {}
for p in plans:
    # the reference look is what the ENGINE chose to draw (its layers and tone): this compares the pixels of the chain
    # import → manifest → plan → renderer with compose(), not the selection logic (tested by v71_engine_test.ts)
    g, view = p["g"], p["view"]
    ref_look, why = {"tone": p["tone"]}, None
    for L in p["layers"]:
        if L["id"] in ("base", "head"):
            continue
        if L["src"] in eye_src:
            ref_look["eyes"] = eye_src[L["src"]]
            continue
        q = part_of.get(L["src"])
        lid = q and rev.get(q)
        if not lid:
            why = f"layer {L['src']} has no layer id in the folder"
            break
        ref_look[slot_of[lid]] = lid
    if not why and view == "full" and any(slot_of.get(v) in C.HEAD_SLOTS for k, v in ref_look.items() if k != "tone") and not all(
            "full" in r for r in J["layers"] if r["id"] in ref_look.values() and r["slot"] in C.HEAD_SLOTS):
        why = "head-group layer has no full copy in this folder"
    rp = os.path.join(out, "render", p["id"].replace("/", "__").replace(":", "=").replace("#", "") + ".png")
    if why or not os.path.exists(rp):
        skipped[p["id"]] = why or "no render"
        continue
    ref = C.compose(assets, g, VIEW[view], p["build"], ref_look)
    got = np.asarray(Image.open(rp).convert("RGBA"))
    d = np.abs(prem(got) - prem(ref)).max(-1)
    m = (got[..., 3] > 0) | (ref[..., 3] > 0)
    rows[p["id"]] = {"look": ref_look, "max": round(float(d[m].max()), 1), "mean": round(float(d[m].mean()), 3), "p99": round(float(np.percentile(d[m], 99)), 1), "pxOver8": int((d[m] > 8).sum())}
json.dump({"rows": rows, "skipped": skipped}, open(os.path.join(out, "render", "compare_reference.json"), "w"), indent=1)
for v in ("bust", "full"):
    sel = [r for k, r in rows.items() if f"/{v}/" in k]
    if sel:
        print(f"{v}: {len(sel)} looks vs compose(): max {max(r['max'] for r in sel)}, mean <= {max(r['mean'] for r in sel)}, p99 <= {max(r['p99'] for r in sel)}")
print(f"skipped {len(skipped)}: {sorted(set(skipped.values()))}")
