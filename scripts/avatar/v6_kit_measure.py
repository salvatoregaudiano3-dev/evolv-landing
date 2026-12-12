"""usage: python3 -I scripts/avatar/v6_kit_measure.py <rgba dir> <public/avatar/raster> <tmp>/measure.json

V6 variant of v5_kit_measure.py (same head measurements, same output keys, so v5_kit_composite.py reads it), plus the
three V6 changes of the body images:
  - chest line: last opaque row of every wide bust and the largest alpha below BUST chest line (bust_canvas.CHEST_Y);
  - head outline: above the chin, alpha of the bust vs alpha of the shipped bust master moved by +256 (pixels whose
    alpha differs by more than 32 levels; the pale ring around the hair should be gone);
  - full figures: opaque width per row band below the neck (the narrowed builds show up here).
Run it at nice 19 while other image jobs run: it is single-threaded numpy/OpenCV."""
import json, sys, os
import numpy as np, cv2
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bust_canvas import CHEST_Y  # noqa: E402

RGBA, PUB, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
BUILDS = {"m": ["very-slim","slim","medium","athletic","muscular","stocky","full","very-full"],
          "f": ["very-slim","slim","medium","athletic","muscular","curvy","full","very-full"]}
HEADR = {"m": (330, 140, 700, 660), "f": (340, 110, 700, 740)}
# chin of the shipped bust masters (head space, raster-manifest anchors)
CHIN = {"m": 700, "f": 788}
res = {}
for g in "mf":
    pubim = np.asarray(Image.open(f"{PUB}/{g}/bust_base.webp").convert("RGBA"))
    pub = pubim.astype(np.float32)
    x0,y0,x1,y1 = HEADR[g]
    tpl = pub[y0:y1, x0:x1]
    res[g] = {"headRect": [x0+256, y0, x1-x0, y1-y0]}
    for b in BUILDS[g]:
        a = np.asarray(Image.open(f"{RGBA}/{g}_wbust_{b}.png")).astype(np.float32)
        best = None
        for dy in range(-8, 9):
            for dx in range(-8, 9):
                s = a[y0+dy:y1+dy, x0+256+dx:x1+256+dx]
                m = (s[..., 3] > 250) & (tpl[..., 3] > 250)
                e = np.abs(s[..., :3] - tpl[..., :3]).max(-1)[m].mean()
                if best is None or e < best[0]: best = (e, dx, dy)
        al = a[..., 3]
        rows = np.nonzero((al > 0).any(1))[0]
        # head outline above the chin: bust alpha vs master alpha at +256 (outside the head space the master is 0)
        ref = np.zeros((CHIN[g], al.shape[1]), np.float32)
        ref[:, 256:256+1024] = pub[:CHIN[g], :, 3]
        diff = np.abs(al[:CHIN[g]] - ref)
        res[g][f"bust:{b}"] = {"dx": best[1], "dy": best[2], "meanAbs": round(float(best[0]), 2),
                               "lastOpaqueRow": int(rows.max()), "maxAlphaBelowChest": int(al[CHEST_Y:].max()),
                               "outlineDiffPx": int((diff > 32).sum()), "outlineDiffMax": int(diff.max())}
        f = np.asarray(Image.open(f"{RGBA}/{g}_full_{b}.png")).astype(np.float32)
        fg = cv2.cvtColor(f[..., :3], cv2.COLOR_RGB2GRAY)
        tg = cv2.cvtColor(tpl[..., :3], cv2.COLOR_RGB2GRAY)
        tm = (tpl[..., 3] > 250).astype(np.float32)
        bestf = None
        for s in np.arange(0.30, 0.52, 0.0025):
            w, h = int(round((x1-x0)*s)), int(round((y1-y0)*s))
            t = cv2.resize(tg, (w, h), interpolation=cv2.INTER_AREA); mk = cv2.resize(tm, (w, h), interpolation=cv2.INTER_AREA)
            mk = (mk > 0.99).astype(np.float32)
            r = cv2.matchTemplate(fg[:700], t, cv2.TM_SQDIFF, mask=mk)
            _, _, loc, _ = cv2.minMaxLoc(r)
            v = r[loc[1], loc[0]] / mk.sum()
            if bestf is None or v < bestf[0]: bestf = (float(v), float(s), loc, w, h)
        v, s, (lx, ly), w, h = bestf
        sx, sy = w/(x1-x0), h/(y1-y0)
        A = [sx, 0, 0, sy, lx - sx*(x0+256), ly - sy*y0]
        fa = f[..., 3] > 127
        # opaque width (max - min column) in three bands below the head: shoulders/chest, waist, thighs
        widths = {}
        for name, (r0, r1) in {"y500-700": (500, 700), "y800-1000": (800, 1000), "y1100-1300": (1100, 1300)}.items():
            cols = np.nonzero(fa[r0:r1].any(0))[0]
            widths[name] = int(cols.max() - cols.min() + 1) if cols.size else 0
        res[g][f"full:{b}"] = {"scale": round(s, 4), "loc": [int(lx), int(ly)], "affine": [round(q, 4) for q in A], "rmsGrey": round(v**0.5, 2), "bandWidth": widths}
        print(g, b, res[g][f"bust:{b}"], res[g][f"full:{b}"], flush=True)
for g in "mf":
    for k in [k for k in res[g] if ":" in k]:
        view, b = k.split(":")
        a = np.asarray(Image.open(f"{RGBA}/{g}_{'wbust' if view=='bust' else 'full'}_{b}.png"))[..., 3]
        ys, xs = np.nonzero(a > 0)
        x0, y0 = (xs.min()//4)*4, (ys.min()//4)*4
        x1, y1 = -(-(xs.max()+1)//4)*4, -(-(ys.max()+1)//4)*4
        res[g][k]["box"] = [int(x0), int(y0), int(min(x1, a.shape[1]) - x0), int(min(y1, a.shape[0]) - y0)]
        res[g][k]["size"] = [a.shape[1], a.shape[0]]
json.dump(res, open(OUT, "w"), indent=1)
