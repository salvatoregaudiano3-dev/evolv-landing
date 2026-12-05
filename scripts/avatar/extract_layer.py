#!/usr/bin/env python3
"""Extract one part layer (e.g. hair) from a ChatGPT variant and align it to its master.

ChatGPT edits re-render the whole picture: the face drifts and is rescaled, so a plain
difference with the master selects the entire head. This tool instead:
  1. registers the variant on the master with a similarity transform (scale + shift),
     found by searching the best match of the face region (eyes / nose / mouth);
  2. keeps only the part pixels (hair: dark pixels above the brow line, holes closed, feathered);
  3. writes a full-canvas RGBA WebP aligned to the master, ready for RASTER_PARTS.

Usage (dev only, needs Pillow + numpy):
  python3 -I scripts/avatar/extract_layer.py hair MASTER.png VARIANT.png OUT.webp \
      --eyes 434,439,608,437 [--brow 395] [--report report.json]
`--eyes` are the master pupils (AVATAR_AI_ASSET_LIST.md §2.0). The report gives the transform
and residual face difference: above ~22 the variant is too different and must be regenerated.
"""
import argparse, json
import numpy as np
from PIL import Image, ImageFilter


def load(p):
    return Image.open(p).convert("RGBA")


def gray(im):
    return np.asarray(im.convert("L"), dtype=np.float32)


def warp(im, s, cx, cy, tx, ty):
    """Scale `im` by s around its (cx, cy) and move that point to (tx, ty)."""
    inv = 1 / s
    return im.transform(im.size, Image.AFFINE, (inv, 0, cx - inv * tx, 0, inv, cy - inv * ty), resample=Image.BICUBIC)


def width_at(a, y):
    xs = np.where(a[y, :, 3] > 128)[0]
    return xs.min(), xs.max()


def register(master, variant, eyes):
    m = np.asarray(master)
    v = np.asarray(variant)
    ex, ey = (eyes[0] + eyes[2]) / 2, (eyes[1] + eyes[3]) / 2
    # variant eye row: darkest band (pupils/brows) near the master eye row, searched in the face column
    g = gray(variant)
    col = g[:, int(ex) - 120 : int(ex) + 120].mean(1)
    lo, hi = int(ey) - 120, int(ey) + 60
    vy = lo + int(np.argmin(col[lo:hi]))
    mw = np.subtract(*width_at(m, int(ey))[::-1])
    vw = np.subtract(*width_at(v, vy)[::-1])
    s0 = mw / vw
    vx = sum(width_at(v, vy)) / 2
    mxc = sum(width_at(m, int(ey))) / 2
    # refine: minimise face difference (box from brows to mouth, between the eyes' outer corners)
    gm = gray(master)
    box = (int(eyes[0]) - 40, int(ey) - 30, int(eyes[2]) + 40, int(ey) + 170)
    ref = gm[box[1] : box[3], box[0] : box[2]]
    best = None
    for s in np.linspace(s0 * 0.96, s0 * 1.04, 9):
        for dy in range(-24, 25, 3):
            for dx in range(-12, 13, 3):
                w = warp(variant, s, vx, vy, mxc + dx, ey + dy)
                d = np.abs(gray(w)[box[1] : box[3], box[0] : box[2]] - ref).mean()
                if best is None or d < best[0]:
                    best = (d, s, dx, dy)
    d, s, dx, dy = best
    # fine pass around the best
    for s2 in np.linspace(s * 0.99, s * 1.01, 5):
        for dy2 in range(dy - 2, dy + 3):
            for dx2 in range(dx - 2, dx + 3):
                w = warp(variant, s2, vx, vy, mxc + dx2, ey + dy2)
                d2 = np.abs(gray(w)[box[1] : box[3], box[0] : box[2]] - ref).mean()
                if d2 < best[0]:
                    best = (d2, s2, dx2, dy2)
    d, s, dx, dy = best
    return {"scale": float(s), "from": [float(vx), float(vy)], "to": [float(mxc + dx), float(ey + dy)], "faceDiff": float(d)}


def hair_mask(aligned, brow_y, eyes):
    """Dark pixels above the brows in the face column; at the temples the cut drops to the ear tops,
    with a feathered vertical fade so no straight edge shows."""
    a = np.asarray(aligned).astype(np.int32)
    h, w = a.shape[:2]
    lum = a[..., :3].mean(2)
    xs = np.arange(w)[None, :].astype(np.float32)
    ys = np.arange(h)[:, None].astype(np.float32)
    inner_l, inner_r = eyes[0] - 30, eyes[2] + 30
    # distance outside the face column (0 inside) → the cut line goes from brow_y down to brow_y + 80
    out = np.clip(np.maximum(inner_l - xs, xs - inner_r) / 60, 0, 1)
    cut = brow_y + 80 * out
    fade = np.clip((cut - ys) / 18, 0, 1)  # 18 px vertical feather
    m = ((lum < 80) & (a[..., 3] > 128)).astype(np.uint8) * 255
    im = Image.fromarray(m)
    im = im.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(9))  # close highlight holes
    im = im.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(2.5))  # soft, slightly inset edge
    alpha = np.asarray(im).astype(np.float32) * fade
    return np.minimum(alpha, a[..., 3]).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("part", choices=["hair"])
    ap.add_argument("master")
    ap.add_argument("variant")
    ap.add_argument("out")
    ap.add_argument("--eyes", required=True)
    ap.add_argument("--brow", type=int, default=None)
    ap.add_argument("--report")
    a = ap.parse_args()
    eyes = [float(x) for x in a.eyes.split(",")]
    master, variant = load(a.master), load(a.variant)
    if master.size != variant.size:
        raise SystemExit(f"canvas mismatch {variant.size} vs {master.size}")
    t = register(master, variant, eyes)
    aligned = warp(variant, t["scale"], *t["from"], *t["to"])
    brow = a.brow or int(min(eyes[1], eyes[3]) - 44)
    alpha = hair_mask(aligned, brow, eyes)
    layer = np.asarray(aligned).copy()
    layer[..., 3] = alpha
    layer[alpha == 0, :3] = 0
    Image.fromarray(layer, "RGBA").save(a.out, "WEBP", quality=88, method=6)
    t.update({"brow": brow, "coverage": float((alpha > 0).mean())})
    print(json.dumps(t, indent=2))
    if a.report:
        json.dump(t, open(a.report, "w"), indent=2)


if __name__ == "__main__":
    main()
