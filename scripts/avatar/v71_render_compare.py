"""Compares the Chromium renders of v71_render.mjs with (a) the delivered V7.1 base (master looks: does head-over-body,
drawn by the engine plan in a real renderer, give back the base?) and (b) an independent numpy compositor working from
the same published files and the same plan (every plan: order, boxes and transforms agree?).

  python3 -I scripts/avatar/v71_render_compare.py <out dir of v71_import.py> <assets dir> [--sheet]

Differences are premultiplied RGBA, 0–255 levels, over the pixels where either image has alpha > 0. Regions of a base:
head (rows above rampTop), band (rampTop…rampBottom), body (below). Writes <out>/render/compare.json.
"""
import json, sys, os, sys
import numpy as np
import cv2
from PIL import Image

OUT, ASSETS = sys.argv[1], sys.argv[2]
SHEET = "--sheet" in sys.argv
CANVAS = {"bust": (1536, 1536), "full": (1024, 2048)}


def rgba(p):
    return np.asarray(Image.open(p).convert("RGBA"))


def prem(a):
    a = a.astype(np.float32)
    return np.concatenate([a[..., :3] * a[..., 3:] / 255.0, a[..., 3:]], -1)


def layer_on_canvas(l, size):
    W, H = size
    im = prem(rgba(OUT + "/public" + l["src"]))
    b = l["box"]
    if not l.get("transform"):
        out = np.zeros((H, W, 4), np.float32)
        out[b["y"]:b["y"] + b["h"], b["x"]:b["x"] + b["w"]] = im
        return out
    a_, b_, c_, d_, e_, f_ = l["transform"]
    s = abs(a_ * d_ - b_ * c_) ** 0.5
    src = cv2.GaussianBlur(im, (0, 0), 0.42 / s) if s < 1 else im
    # box placement (x, y) then the affine, in continuous coordinates → index coordinates for OpenCV
    A = np.array([[a_, c_, a_ * b["x"] + c_ * b["y"] + e_], [b_, d_, b_ * b["x"] + d_ * b["y"] + f_]], np.float64)
    A[:, 2] += 0.5 * (A[:, 0] + A[:, 1]) - 0.5
    return cv2.warpAffine(src, A, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)


def stats(d, mask):
    if not mask.any():
        return None
    v = d[mask]
    return {"max": round(float(v.max()), 1), "mean": round(float(v.mean()), 3), "p99": round(float(np.percentile(v, 99)), 1), "px": int(mask.sum()), "pxOver8": int((v > 8).sum())}


plans = json.load(open(f"{OUT}/engine/plans.json"))
assets = json.load(open(f"{ASSETS}/assets.json"))
if isinstance(assets.get("bases"), dict):  # production assets.json (compose_v71): the importer's own converter
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import v71_import
    assets = v71_import.from_production(assets)
res = {"vsReference": {}, "vsBase": {}}
for p in plans:
    fn = f"{OUT}/render/" + p["id"].replace("/", "__").replace(":", "=").replace("#", "") + ".png"
    if not os.path.exists(fn):
        continue
    size = (p["canvas"]["w"], p["canvas"]["h"])
    rend = prem(rgba(fn))
    ref = np.zeros((size[1], size[0], 4), np.float32)
    for l in p["layers"]:
        L = layer_on_canvas(l, size)
        ref = L + ref * (1 - L[..., 3:] / 255.0)
    d = np.abs(rend - ref).max(-1)
    m = (rend[..., 3] > 0) | (ref[..., 3] > 0)
    res["vsReference"][p["id"]] = stats(d, m)
    if p["look"] == "split":
        bse = next((b for b in assets["bases"] if b["gender"] == p["g"] and b["view"] == p["view"] and b["build"] == p["build"] and b["tone"] == p["tone"]), None)
        if bse:
            src = bse["src"] if os.path.isabs(bse["src"]) else os.path.join(ASSETS, bse["src"])
            B = prem(rgba(src))
            d = np.abs(rend - B).max(-1)
            m = (rend[..., 3] > 0) | (B[..., 3] > 0)
            rows = np.arange(size[1])[:, None]
            rT, rB = bse["rampTop"], bse["rampBottom"]
            res["vsBase"][p["id"]] = {"all": stats(d, m), "head": stats(d, m & (rows < rT)), "band": stats(d, m & (rows >= rT) & (rows < rB)), "body": stats(d, m & (rows >= rB)),
                                      "alphaMax": round(float(np.abs(rend[..., 3] - B[..., 3]).max()), 1)}
            if SHEET and p["build"] == "medium":
                vis = np.clip(d * 8, 0, 255).astype(np.uint8)
                Image.fromarray(vis).save(fn.replace(".png", ".diffx8.png"))
json.dump(res, open(f"{OUT}/render/compare.json", "w"), indent=1)
for k, v in res["vsBase"].items():
    print("vs base", k, {r: (v[r]["max"], v[r]["mean"], v[r]["p99"]) if v[r] else None for r in ("all", "head", "band", "body")}, "alphaMax", v["alphaMax"])
worst = sorted(((v["max"], v["mean"], k) for k, v in res["vsReference"].items() if v), reverse=True)[:8]
print("vs reference compositor, worst by max:", worst)
for view in ("bust", "full"):
    vs = [v for k, v in res["vsReference"].items() if v and f"/{view}/" in k]
    print(f"vs reference compositor, {view}: plans {len(vs)}, max of max {max(v['max'] for v in vs)}, mean of means {round(float(np.mean([v['mean'] for v in vs])), 3)}, max p99 {max(v['p99'] for v in vs)}")
print("vs reference, mean of means:", round(float(np.mean([v["mean"] for v in res["vsReference"].values() if v])), 3), "plans", len(res["vsReference"]))
