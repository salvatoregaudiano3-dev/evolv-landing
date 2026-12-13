"""Mock V7.1 asset folder (same schema as compose_v71.assets) for testing the preview without the real assets.

Bases are symlinks to the V6 RGBA bases, except the 4 medium bases which get a small warm shift (so the V6/V7 compare
has something to show). Layers are flat semi-transparent coloured shapes placed from the base alpha.

usage: make_mock_v71.py V6RGBA OUT
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw

BUILDS = {"m": ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"],
          "f": ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"]}
CANVAS = {"full": (1024, 2048), "wbust": (1536, 1536)}


def head_box(a, view):
    ys, xs = np.where(a > 128)
    y0 = ys.min()
    hh = int((ys.max() - y0) * (0.13 if view == "full" else 0.42))
    band = a[y0:y0 + hh] > 128
    cx = int(np.where(band)[1].mean())
    return cx, int(y0), hh


def shape(out, rel, view, kind, rgba, box_fn):
    W, H = CANVAS[view]
    x, y, w, h = [int(v) for v in box_fn]
    x, y = max(0, x) // 4 * 4, max(0, y) // 4 * 4
    w, h = min(W - x, w) // 4 * 4, min(H - y, h) // 4 * 4
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if kind == "ellipse":
        d.ellipse([0, 0, w - 1, h - 1], fill=rgba)
    else:
        d.rounded_rectangle([0, 0, w - 1, h - 1], radius=min(w, h) // 6, fill=rgba)
    im.save(os.path.join(out, rel))
    return [x, y, w, h]


def main(v6, out):
    for sub in ("bases", "layers", "eyes", "tones"):
        os.makedirs(os.path.join(out, sub), exist_ok=True)
    J = {"version": "v7.1-mock", "canvas": {k: list(v) for k, v in CANVAS.items()}, "chestY": 1300, "bases": {}, "split": {},
         "headAffine": {}, "layers": [], "eyes": [], "tones": {}}
    for g, bl in BUILDS.items():
        for v in CANVAS:
            for b in bl:
                n = f"{g}_{v}_{b}"
                dst = os.path.join(out, "bases", n + ".png")
                src = os.path.join(v6, n + ".png")
                if os.path.lexists(dst):
                    os.remove(dst)
                if b == "medium":
                    a = np.asarray(Image.open(src).convert("RGBA")).astype(np.int16)
                    a[..., 0] += 18; a[..., 2] -= 12
                    Image.fromarray(a.clip(0, 255).astype(np.uint8), "RGBA").save(dst)
                    for t, (dr, dg, db) in {"light": (30, 22, 18), "deep": (-70, -60, -50)}.items():
                        a2 = a.copy(); a2[..., 0] += dr; a2[..., 1] += dg; a2[..., 2] += db
                        Image.fromarray(a2.clip(0, 255).astype(np.uint8), "RGBA").save(os.path.join(out, "tones", f"{n}~{t}.png"))
                        J["tones"].setdefault(n, {})[t] = f"tones/{n}~{t}.png"
                else:
                    os.symlink(src, dst)
                J["bases"].setdefault(g, {}).setdefault(v, {})[b] = f"bases/{n}.png"
        # head layers: on the bust canvas and the full canvas, from the medium base
        hb = {v: head_box(np.asarray(Image.open(os.path.join(v6, f"{g}_{v}_medium.png")))[..., 3], v) for v in CANVAS}
        heads = {"hair_b": ("rect", (90, 60, 30, 230), lambda cx, y0, h: (cx - .42 * h, y0 - .08 * h, .84 * h, .30 * h)),
                 "hair_c": ("ellipse", (40, 30, 20, 230), lambda cx, y0, h: (cx - .48 * h, y0 - .1 * h, .96 * h, .45 * h)),
                 "hair_a~chestnut": ("rect", (150, 75, 40, 170), lambda cx, y0, h: (cx - .38 * h, y0, .76 * h, .2 * h)),
                 "hair_b~chestnut": ("rect", (160, 80, 40, 230), lambda cx, y0, h: (cx - .42 * h, y0 - .08 * h, .84 * h, .30 * h)),
                 "hair_b~honey": ("rect", (200, 160, 90, 230), lambda cx, y0, h: (cx - .42 * h, y0 - .08 * h, .84 * h, .30 * h)),
                 "hair_c~honey": ("ellipse", (210, 170, 95, 230), lambda cx, y0, h: (cx - .48 * h, y0 - .1 * h, .96 * h, .45 * h)),
                 "eyes_green": ("rect", (40, 170, 60, 200), lambda cx, y0, h: (cx - .25 * h, y0 + .38 * h, .5 * h, .08 * h)),
                 "eyes_blue": ("rect", (50, 110, 220, 200), lambda cx, y0, h: (cx - .25 * h, y0 + .38 * h, .5 * h, .08 * h)),
                 "glasses": ("rect", (10, 10, 10, 150), lambda cx, y0, h: (cx - .3 * h, y0 + .34 * h, .6 * h, .14 * h))}
        if g == "m":
            heads["beard_1"] = ("ellipse", (60, 40, 30, 120), lambda cx, y0, h: (cx - .3 * h, y0 + .6 * h, .6 * h, .35 * h))
            heads["beard_2"] = ("ellipse", (50, 35, 25, 220), lambda cx, y0, h: (cx - .3 * h, y0 + .6 * h, .6 * h, .38 * h))
        slots = {"hair": "hairFront", "eyes": "eyes", "glasses": "headAcc", "beard": "beard"}
        for lid, (kind, col, fn) in heads.items():
            slot = slots[lid.split("_")[0]]
            safe = f"{g}_head_{lid}"
            sub = "eyes" if slot == "eyes" else "layers"
            box = shape(out, f"{sub}/{safe}.png", "wbust", kind, col, fn(*hb["wbust"]))
            fbox = shape(out, f"{sub}/{safe}@full.png", "full", kind, col, fn(*hb["full"]))
            rec = {"id": lid, "g": g, "slot": slot, "space": "wbust", "build": None, "src": f"{sub}/{safe}.png", "box": box,
                   "full": {"src": f"{sub}/{safe}@full.png", "box": fbox}}
            if lid == "hair_b":  # per-tone variant of one layer (schema test)
                rec["tones"] = {"deep": {"main": {"src": f"layers/{safe}~deep.png", "box": box},
                                         "full": {"src": f"layers/{safe}@full~deep.png", "box": fbox}}}
                shape(out, f"layers/{safe}~deep.png", "wbust", kind, (20, 20, 20, 240), fn(*hb["wbust"]))
                shape(out, f"layers/{safe}@full~deep.png", "full", kind, (20, 20, 20, 240), fn(*hb["full"]))
            J["layers"].append(rec)
        # body layers, medium only
        a = np.asarray(Image.open(os.path.join(v6, f"{g}_full_medium.png")))[..., 3]
        ys, xs = np.where(a > 128)
        y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
        Hf = y1 - y0
        body = [("top_white", "top", "full", (235, 235, 230, 255), (x0 + 60, y0 + .15 * Hf, x1 - x0 - 120, .3 * Hf)),
                ("top_olive", "top", "full", (95, 105, 50, 255), (x0 + 60, y0 + .15 * Hf, x1 - x0 - 120, .3 * Hf)),
                ("top_white", "top", "wbust", (235, 235, 230, 255), (300, 1000, 936, 300)),
                ("top_olive", "top", "wbust", (95, 105, 50, 255), (300, 1000, 936, 300)),
                ("bottom_jeans", "bottom", "full", (60, 90, 150, 255), (x0 + 150, y0 + .42 * Hf, x1 - x0 - 300, .5 * Hf)),
                ("bottom_joggers", "bottom", "full", (170, 170, 170, 255), (x0 + 150, y0 + .42 * Hf, x1 - x0 - 300, .5 * Hf)),
                ("shoes_white", "shoes", "full", (250, 250, 250, 255), (x0 + 170, y1 - 40, x1 - x0 - 340, 60)),
                ("shoes_run", "shoes", "full", (20, 20, 20, 255), (x0 + 170, y1 - 40, x1 - x0 - 340, 60)),
                ("watch", "bodyAcc", "full", (10, 10, 10, 255), (x0 + 40, y0 + .45 * Hf, 50, 40))]
        for lid, slot, v, col, bb in body:
            safe = f"{g}_{v}_{lid}"
            box = shape(out, f"layers/{safe}.png", v, "rect", col, bb)
            J["layers"].append({"id": lid, "g": g, "slot": slot, "space": v, "build": "medium", "src": f"layers/{safe}.png", "box": box})
    json.dump(J, open(os.path.join(out, "assets.json"), "w"), indent=1)
    print(len(J["layers"]), "layers")


if __name__ == "__main__":
    main(os.path.abspath(sys.argv[1]), sys.argv[2])
