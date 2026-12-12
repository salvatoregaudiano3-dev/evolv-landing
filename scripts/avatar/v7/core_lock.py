"""V7 identity core lock: the master's inner face (brows, eyes, nose, mouth) placed into a unified render.

Alignment: multi-scale normalised cross-correlation of the master's eye–mouth box over the render (no face
model: insightface is non-commercial). Colour: Lab mean/std of the core matched to the render's own face skin.
Blend: feathered ellipse well inside the face outline, so the jaw, ears, hairline and neck stay the render's.

usage: core_lock.py RENDER.png MASTER_RGBA.webp G OUT.png
"""
import json, sys
import numpy as np
import cv2
from PIL import Image
sys.path.insert(0, __file__.rsplit("/", 2)[0])
import pilot as P  # anchors_of (eyes, mouth, chin of the master)


def main(render_p, master_p, g, out_p, feather=0.18):
    R = np.asarray(Image.open(render_p).convert("RGB")).astype(np.float32)
    Mi = Image.open(master_p).convert("RGBA")
    M = np.asarray(Mi).astype(np.float32)
    an = P.anchors_of(g, M)
    el, er, mo = np.array(an["eyeL"]), np.array(an["eyeR"]), np.array(an["mouth"])
    io = abs(er[0] - el[0])
    cx = (el[0] + er[0]) / 2
    x0, x1 = int(cx - 1.05 * io), int(cx + 1.05 * io)
    y0, y1 = int(min(el[1], er[1]) - 0.55 * io), int(mo[1] + 0.35 * io)
    tmpl = cv2.cvtColor(M[y0:y1, x0:x1, :3].astype(np.uint8), cv2.COLOR_RGB2GRAY)
    img = cv2.cvtColor(R.astype(np.uint8), cv2.COLOR_RGB2GRAY)
    best = (-1, None, None)
    for s in np.linspace(0.25, 1.6, 120):
        t = cv2.resize(tmpl, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        if t.shape[0] >= img.shape[0] or t.shape[1] >= img.shape[1] or t.shape[0] < 20:
            continue
        r = cv2.matchTemplate(img, t, cv2.TM_CCOEFF_NORMED)
        _, v, _, loc = cv2.minMaxLoc(r)
        if v > best[0]:
            best = (v, s, loc)
    score, s, (lx, ly) = best
    # master -> render: p' = s * (p - (x0, y0)) + (lx, ly)
    A = np.array([[s, 0, lx - s * x0], [0, s, ly - s * y0]], np.float32)
    Mw = cv2.warpAffine(M, A, (R.shape[1], R.shape[0]), flags=cv2.INTER_LANCZOS4)
    c = A @ np.array([cx, (min(el[1], er[1]) + mo[1]) / 2, 1])
    rx, ry = 1.0 * io * s, 1.05 * (mo[1] - min(el[1], er[1]) + 0.5 * io) * s
    yy, xx = np.mgrid[0:R.shape[0], 0:R.shape[1]]
    d = np.sqrt(((xx - c[0]) / rx) ** 2 + ((yy - c[1]) / ry) ** 2)
    w = np.clip((1 - d) / feather, 0, 1) * (Mw[..., 3] / 255)
    from skimage.color import rgb2lab, lab2rgb
    Lr, Lm = rgb2lab(R / 255), rgb2lab(np.clip(Mw[..., :3], 0, 255) / 255)
    ring = (d > 1.0) & (d < 1.35)
    core = d < 1.0
    Lm2 = Lm - Lm[core].mean(0) + Lr[core].mean(0)  # Lab mean shift of the master core to the render core
    out = lab2rgb(Lr * (1 - w[..., None]) + Lm2 * w[..., None]) * 255
    Image.fromarray(out.round().clip(0, 255).astype(np.uint8)).save(out_p)
    print(json.dumps({"matchScore": round(float(score), 3), "scale": round(float(s), 4), "centre": [round(float(v), 1) for v in c]}))


if __name__ == "__main__":
    main(*sys.argv[1:5])
