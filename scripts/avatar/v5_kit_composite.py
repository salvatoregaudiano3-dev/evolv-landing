"""Composite the plans of v5_kit_check.ts with the real files and measure head/hair registration in pixels.

usage: python3 -I scripts/avatar/v5_kit_composite.py <rgba dir> <public/avatar/raster> <tmp dir>
Writes <tmp>/composite.json and <tmp>/sheet_{bust,full}.jpg (hair + beard over every build, for a visual check).
The head layer is the head rectangle of the shipped bust master (written to <tmp>/{g}_head.png)."""
import json, sys
import numpy as np
from PIL import Image

RGBA, PUB, TMP = sys.argv[1:4]
measure = json.load(open(f"{TMP}/measure.json"))
plans = json.load(open(f"{TMP}/plans.json"))
for g in "mf":
    x, y, w, h = measure[g]["headRect"]
    Image.open(f"{PUB}/{g}/bust_base.webp").convert("RGBA").crop((x - 256, y, x - 256 + w, y + h)).save(f"{TMP}/{g}_head.png")

def path(src):
    name = src.rsplit("/", 1)[1]
    if "/v5-test/" in src:
        return f"{TMP}/{name}" if name.endswith("_head.png") else f"{RGBA}/{name}"
    return f"{PUB}/{src.split('/avatar/raster/', 1)[1]}"

def draw(canvas, layer):
    im = Image.open(path(layer["src"])).convert("RGBA")
    b = layer["box"]; T = layer.get("transform") or [1, 0, 0, 1, 0, 0]
    # layer px (u, v) -> bust px -> canvas px; PIL wants canvas -> layer px
    L = np.array([[b["w"] / im.width, 0, b["x"]], [0, b["h"] / im.height, b["y"]], [0, 0, 1]])
    A = np.array([[T[0], T[2], T[4]], [T[1], T[3], T[5]], [0, 0, 1]])
    inv = np.linalg.inv(A @ L)
    out = im.transform(canvas.size, Image.AFFINE, tuple(inv[:2].reshape(-1)), resample=Image.BILINEAR)
    canvas.alpha_composite(out)

res = []
sheets = {"bust": [], "full": []}
for p in plans:
    if p["look"] not in ("master", "slickBeard"):
        continue
    W, H = p["plan"]["canvas"]["w"], p["plan"]["canvas"]["h"]
    body = np.asarray(Image.open(path(p["plan"]["layers"][0]["src"])).convert("RGBA")).astype(np.float32)
    canvas = Image.new("RGBA", (W, H))
    for l in p["plan"]["layers"]:
        if l["id"] == "head" or p["look"] == "slickBeard":
            if l["id"] != "base":
                draw(canvas, l)
    if p["look"] == "master":
        # head layer alone vs the body image: mean abs RGB difference where both are opaque, and best integer shift
        c = np.asarray(canvas).astype(np.float32)
        m = c[..., 3] > 250
        ys, xs = np.nonzero(m)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        best = None
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                bb = body[y0 + dy:y1 + dy, x0 + dx:x1 + dx]
                mm = m[y0:y1, x0:x1] & (bb[..., 3] > 250)
                e = float(np.abs(bb[..., :3] - c[y0:y1, x0:x1, :3]).mean(-1)[mm].mean())
                if best is None or e < best[0]:
                    best = (e, dx, dy)
        e0 = float(np.abs(body[y0:y1, x0:x1, :3] - c[y0:y1, x0:x1, :3]).mean(-1)[m[y0:y1, x0:x1] & (body[y0:y1, x0:x1, 3] > 250)].mean())
        res.append({"g": p["g"], "view": p["view"], "build": p["build"], "meanAbsAtPlan": round(e0, 2), "bestShift": [best[1], best[2]], "meanAbsAtBest": round(best[0], 2)})
    else:
        if p["g"] == "m":
            base = Image.open(path(p["plan"]["layers"][0]["src"])).convert("RGBA")
            full = Image.new("RGBA", (W, H), (235, 235, 235, 255)); full.alpha_composite(base); full.alpha_composite(canvas)
            crop = (500, 60, 1036, 760) if p["view"] == "bust" else (380, 140, 640, 440)
            sheets[p["view"]].append(full.crop(crop).convert("RGB").resize((268, 350)))
for v, ims in sheets.items():
    s = Image.new("RGB", (268 * len(ims), 350))
    for i, im in enumerate(ims):
        s.paste(im, (268 * i, 0))
    s.save(f"{TMP}/sheet_{v}.jpg", quality=85)
json.dump(res, open(f"{TMP}/composite.json", "w"), indent=1)
for r in res:
    print(r)
