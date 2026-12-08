"""usage: python3 -I scripts/avatar/v5_kit_measure.py <rgba dir> <public/avatar/raster> <tmp>/measure.json

Measure where the master head sits in each V5 validation image (bust: translation; full: scale+translation).
Template = head region of the SHIPPED bust master (public/avatar/raster/{g}/bust_base.webp), moved to the wide bust (+256)."""
import json, sys
import numpy as np, cv2
from PIL import Image
RGBA, PUB, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
BUILDS = {"m": ["very-slim","slim","medium","athletic","muscular","stocky","full","very-full"],
          "f": ["very-slim","slim","medium","athletic","muscular","curvy","full","very-full"]}
# head rectangle in head space (x0,y0,x1,y1): from top of hair to just above chin, inside the ears
HEADR = {"m": (330, 140, 700, 660), "f": (340, 110, 700, 740)}
res = {}
for g in "mf":
    pub = np.asarray(Image.open(f"{PUB}/{g}/bust_base.webp").convert("RGBA")).astype(np.float32)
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
        res[g][f"bust:{b}"] = {"dx": best[1], "dy": best[2], "meanAbs": round(float(best[0]), 2)}
        # full figure: scale + translation search (template = head rect, grey, masked)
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
        # affine wide-bust px -> full px: x' = sx*(x - (x0+256)) + lx
        A = [sx, 0, 0, sy, lx - sx*(x0+256), ly - sy*y0]
        res[g][f"full:{b}"] = {"scale": round(s, 4), "loc": [int(lx), int(ly)], "affine": [round(q, 4) for q in A], "rmsGrey": round(v**0.5, 2)}
        print(g, b, res[g][f"bust:{b}"], res[g][f"full:{b}"], flush=True)
# content box of every image (alpha > 0, on the 4 px grid): the body `box` of the test manifest
d = res
for g in "mf":
    for k in [k for k in d[g] if ":" in k]:
        view, b = k.split(":")
        a = np.asarray(Image.open(f"{RGBA}/{g}_{'wbust' if view=='bust' else 'full'}_{b}.png"))[..., 3]
        ys, xs = np.nonzero(a > 0)
        x0, y0 = (xs.min()//4)*4, (ys.min()//4)*4
        x1, y1 = -(-(xs.max()+1)//4)*4, -(-(ys.max()+1)//4)*4
        d[g][k]["box"] = [int(x0), int(y0), int(min(x1, a.shape[1]) - x0), int(min(y1, a.shape[0]) - y0)]
        d[g][k]["size"] = [a.shape[1], a.shape[0]]
json.dump(res, open(OUT, "w"), indent=1)
