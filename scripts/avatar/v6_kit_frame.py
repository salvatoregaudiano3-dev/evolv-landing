"""usage: python3 -I scripts/avatar/v6_kit_frame.py <rgba dir> <tmp dir>

How much of each V6 body falls outside the camera frame the engine gives (report.json `frames` of v6_kit_check.ts):
per wide bust, the share of opaque figure COLUMNS (alpha > 0 anywhere in the column) outside the bust frame
horizontally, the opaque pixels outside it, and the rows outside it vertically. Writes <tmp>/frame.json."""
import json, sys
import numpy as np
from PIL import Image

RGBA, TMP = sys.argv[1:3]
rep = json.load(open(f"{TMP}/report.json"))
BUILDS = {"m": ["very-slim","slim","medium","athletic","muscular","stocky","full","very-full"],
          "f": ["very-slim","slim","medium","athletic","muscular","curvy","full","very-full"]}
out = {}
for g in "mf":
    x0, y0, w, h = map(float, rep["frames"][g]["bust"].split())
    x1, y1 = x0 + w, y0 + h
    for b in BUILDS[g]:
        a = np.asarray(Image.open(f"{RGBA}/{g}_wbust_{b}.png"))[..., 3] > 0
        cols = np.nonzero(a.any(0))[0]
        rows = np.nonzero(a.any(1))[0]
        xs = np.arange(a.shape[1])
        inside_x = (xs >= x0) & (xs < x1)
        ys = np.arange(a.shape[0])
        inside_y = (ys >= y0) & (ys < y1)
        outside_cols = int((~inside_x[cols]).sum())
        outside_px = int(a.sum() - a[np.ix_(inside_y, inside_x)].sum())
        out[f"{g}:{b}"] = {
            "frame": [x0, y0, w, h],
            "figureCols": [int(cols.min()), int(cols.max())],
            "colsOutsidePct": round(100 * outside_cols / cols.size, 1),
            "leftOut": int(max(0, x0 - cols.min())), "rightOut": int(max(0, cols.max() + 1 - x1)),
            "pxOutsidePct": round(100 * outside_px / int(a.sum()), 2),
            "rowsAboveFrame": int(max(0, y0 - rows.min())), "rowsBelowFrame": int(max(0, rows.max() + 1 - y1)),
        }
        print(g, b, out[f"{g}:{b}"], flush=True)
json.dump(out, open(f"{TMP}/frame.json", "w"), indent=1)
