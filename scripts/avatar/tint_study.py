#!/usr/bin/env python3
"""Can colour variants (skin tones, hair colours) be produced by TINTING the approved masters, or does each colour
need its own render? Measured on the two real masters (art/avatar/masters/*), which happen to show two ADJACENT
catalogue swatches for skin (m "warm" #C99270, f "beige" #D3A07C) and for hair (m "espresso" #2E2019,
f "darkbrown" #3D2A1E): one master is tinted towards the other's colour and compared with the real render.

  python3 -I scripts/avatar/tint_study.py            # → scripts/avatar/reports/tint_study.json (deterministic)

Follow-up (Dec 2026): scripts/avatar/colour.py re-measures with masks and a second method (AVATAR_COLOUR.md).
Note: the HSL/Lab "best case" numbers below tint towards the REAL target render's mean; with only the catalogue
swatch as target (what a runtime/build tint has), the dark-hair tint errs 4–8 mean band ΔE because the two
renders measure the same colour although their swatches differ (colour.py hair_validation).

Methods (what a runtime tint can do):
  hsl       shift mean hue / saturation / lightness of the region to the target (CSS-filter-like)
  multiply  per-channel gain target / source mean (a multiply layer: what canvas/Skia tints do cheaply)
  lab       Reinhard mean/std transfer in CIELAB (best case for a tint: matches the target's own contrast)
Metrics:
  bandDE    mean CIEDE76 between tinted and real render, per luminance decile band (shadow → highlight): the
            error a tint leaves on a real neighbouring tone. `baseline` = untinted source vs target.
  hueSpread hue difference (deg) between shadow and highlight bands. Semi-realistic skin/hair shifts hue with
            shading (warm shadows, desaturated highlights); a tint that keeps one hue loses it.
  far tones (no real render to compare with): tint to the catalogue extremes and report RGB clipping (%),
            distinct 8-bit levels left in the region (banding) and highlight/mean luminance (sheen).
Masks: skin = cheek and neck patches located from the anchors, kept where the pixel is opaque and skin-coloured;
hair = the crown above the brows, opaque and dark. Patches are small on purpose (no eyes, lips, brows, fabric).
"""
import json, os, sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import views  # noqa: E402

OUT = os.path.join(HERE, "reports", "tint_study.json")
FAR_SKIN = {"porcelain": "#F6DCC9", "deep": "#4E2F1F", "ebony": "#3E2519"}
FAR_HAIR = {"copper": "#9A5232", "sand": "#C9A877", "platinum": "#DCCFB8", "silver": "#A7A6A3"}


def hex_rgb(h):
    return np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], np.float64)


def srgb_to_lin(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(c, 0, 1)
    return 255.0 * np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
WHITE = M @ np.ones(3)


def rgb_to_lab(rgb):
    xyz = srgb_to_lin(rgb) @ M.T / WHITE
    f = np.where(xyz > (6 / 29) ** 3, np.cbrt(xyz), xyz / (3 * (6 / 29) ** 2) + 4 / 29)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def lab_to_rgb(lab):
    fy = (lab[..., 0] + 16) / 116
    f = np.stack([fy + lab[..., 1] / 500, fy, fy - lab[..., 2] / 200], -1)
    xyz = np.where(f > 6 / 29, f ** 3, 3 * (6 / 29) ** 2 * (f - 4 / 29)) * WHITE
    return lin_to_srgb(xyz @ np.linalg.inv(M).T)


def rgb_to_hsl(rgb):
    c = rgb / 255.0
    mx, mn = c.max(-1), c.min(-1)
    l = (mx + mn) / 2
    d = mx - mn
    s = np.where(d == 0, 0, d / np.maximum(1e-9, 1 - np.abs(2 * l - 1)))
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    h = np.where(mx == r, ((g - b) / np.maximum(d, 1e-9)) % 6, np.where(mx == g, (b - r) / np.maximum(d, 1e-9) + 2, (r - g) / np.maximum(d, 1e-9) + 4))
    return np.stack([np.where(d == 0, 0, h * 60), s, l], -1)


def hsl_to_rgb(hsl):
    h, s, l = hsl[..., 0], np.clip(hsl[..., 1], 0, 1), np.clip(hsl[..., 2], 0, 1)
    c = (1 - np.abs(2 * l - 1)) * s
    x = c * (1 - np.abs((h / 60) % 2 - 1))
    m = l - c / 2
    z = np.zeros_like(h)
    k = (h // 60).astype(int) % 6
    rgb = np.select([k[..., None] == i for i in range(6)], [np.stack(t, -1) for t in [(c, x, z), (x, c, z), (z, c, x), (z, x, c), (x, z, c), (c, z, x)]])
    return (rgb + m[..., None]) * 255


def patch_pixels(img, rects, keep):
    a = np.asarray(img.convert("RGBA")).astype(np.float64)
    out = []
    for x0, y0, x1, y1 in rects:
        p = a[int(y0) : int(y1), int(x0) : int(x1)].reshape(-1, 4)
        out.append(p)
    p = np.concatenate(out)
    p = p[p[:, 3] >= 250][:, :3]  # masters are ~253 opaque (build_parts normalises ≥ 250 to 255)
    return p[keep(p)]


def skin_pixels(img, anc):
    io = abs(anc["eyeR"][0] - anc["eyeL"][0])
    r = 0.14 * io
    cheeks = [(e[0] - r, e[1] + 0.45 * io - r, e[0] + r, e[1] + 0.45 * io + r) for e in (anc["eyeL"], anc["eyeR"])]
    ny = (anc["chin"][1] + anc["neck"][1]) / 2
    neck = [(anc["neck"][0] - 0.25 * io, ny - 0.2 * io, anc["neck"][0] + 0.25 * io, ny + 0.2 * io)]

    def keep(p):
        r_, g_, b_ = p[:, 0], p[:, 1], p[:, 2]
        return (r_ > g_) & (g_ > b_) & (r_ - b_ > 25) & (r_ > 90)

    return patch_pixels(img, cheeks + neck, keep)


def hair_pixels(img, anc):
    io = abs(anc["eyeR"][0] - anc["eyeL"][0])
    y1 = min(anc["eyeL"][1], anc["eyeR"][1]) - 0.75 * io
    rect = [(anc["eyeL"][0] - 0.3 * io, anc["top"][1] + 0.08 * io, anc["eyeR"][0] + 0.3 * io, y1)]

    def keep(p):
        return rgb_to_lab(p)[:, 0] < 40

    return patch_pixels(img, rect, keep)


def tint(src, target_mean_rgb, target_px, method):
    """Tint pixels `src` (N×3 sRGB) towards a colour. `target_px` (real pixels of the target) only for `lab` stds."""
    if method == "hsl":
        h, t = rgb_to_hsl(src), rgb_to_hsl(target_mean_rgb[None])[0]
        m = h.mean(0)
        h = h + np.array([t[0] - m[0], t[1] - m[1], t[2] - m[2]])
        h[:, 0] %= 360
        return np.clip(hsl_to_rgb(h), 0, 255)
    if method == "multiply":
        gain = srgb_to_lin(target_mean_rgb) / srgb_to_lin(src).mean(0)
        return np.clip(lin_to_srgb(srgb_to_lin(src) * gain), 0, 255)
    lab, tl = rgb_to_lab(src), rgb_to_lab(target_mean_rgb[None])[0]
    std = rgb_to_lab(target_px).std(0) if target_px is not None else lab.std(0)
    out = (lab - lab.mean(0)) / np.maximum(lab.std(0), 1e-6) * std + tl
    return np.clip(lab_to_rgb(out), 0, 255)


def bands(px, n=5):
    """Mean Lab of `n` luminance bands (equal pixel counts, shadow → highlight)."""
    lab = rgb_to_lab(px)
    order = np.argsort(lab[:, 0], kind="stable")
    return [lab[i].mean(0) for i in np.array_split(order, n)]


def band_de(a, b):
    return [round(float(np.linalg.norm(x - y)), 2) for x, y in zip(bands(a), bands(b))]


def hue_spread(px):
    bs = bands(px)
    d = np.degrees(np.arctan2(bs[0][2], bs[0][1]) - np.arctan2(bs[-1][2], bs[-1][1]))
    return round(float((d + 180) % 360 - 180), 2)  # wrapped: near-grey colours have unstable hue


def quality(px):
    q = np.round(px).astype(int)
    lab = rgb_to_lab(px)
    return {
        "clipPct": round(float(((q <= 0) | (q >= 255)).any(1).mean() * 100), 2),
        "levelsL": int(len(np.unique(np.round(lab[:, 0])))),
        "uniqueRGB": int(len(np.unique(q, axis=0))),
        "sheen": round(float(np.percentile(lab[:, 0], 99) / max(lab[:, 0].mean(), 1e-6)), 3),
        "stdL": round(float(lab[:, 0].std()), 2),
    }


def compare(src, dst, far):
    """src/dst: real pixels of two renders of adjacent colours. Tint src → dst's mean colour, compare with dst."""
    tgt = dst.mean(0)
    res = {
        "pixels": [int(len(src)), int(len(dst))],
        "deltaE_means": round(float(np.linalg.norm(rgb_to_lab(src.mean(0)[None]) - rgb_to_lab(tgt[None]))), 2),
        "real": {"source": {"hueSpread": hue_spread(src), **quality(src)}, "target": {"hueSpread": hue_spread(dst), **quality(dst)}},
        "baseline_bandDE": band_de(src, dst),
        "methods": {},
    }
    for m in ("hsl", "multiply", "lab"):
        t = tint(src, tgt, dst, m)
        de = band_de(t, dst)
        res["methods"][m] = {"bandDE": de, "meanBandDE": round(float(np.mean(de)), 2), "maxBandDE": max(de), "hueSpread": hue_spread(t), **quality(t)}
    res["far"] = {}
    for name, hx in far.items():
        res["far"][name] = {m: {"hueSpread": hue_spread(t), **quality(t)} for m in ("hsl", "multiply", "lab") for t in [tint(src, hex_rgb(hx), None, m)]}
    return res


def main():
    masters = views.load(HERE)
    img, anc = {}, {}
    for g in views.GENDERS:
        v = views.view_of(masters, g)
        img[g], anc[g] = Image.open(v["master"]), v["anchors"]
    out = {
        "_doc": "Generated by scripts/avatar/tint_study.py (see its docstring). m → f: the male master tinted to the female master's colour, compared with the real female render. CIEDE76; bands = 5 luminance quintiles shadow → highlight.",
        "skin": {"source": "m warm #C99270", "target": "f beige #D3A07C", **compare(skin_pixels(img["m"], anc["m"]), skin_pixels(img["f"], anc["f"]), FAR_SKIN)},
        "hair": {"source": "m espresso #2E2019", "target": "f darkbrown #3D2A1E", **compare(hair_pixels(img["m"], anc["m"]), hair_pixels(img["f"], anc["f"]), FAR_HAIR)},
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(out, f, indent=2)
        f.write("\n")
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
