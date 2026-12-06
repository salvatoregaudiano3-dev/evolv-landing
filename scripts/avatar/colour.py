#!/usr/bin/env python3
"""Colour derivation from the APPROVED masters (no invented art): eye colour, dark-family hair/brow tints, and the
measurements that say which catalogue colours can be derived and which need their own render.

  python3 -I scripts/avatar/colour.py study                  # measure everything → scripts/avatar/reports/colour/
  python3 -I scripts/avatar/colour.py derive --out DIR       # write derived layers + DIR/derived.json (for build)

Build-time interface (wired by build_parts.py / the orchestrator, not here):

  derive(out_dir, genders=("m", "f"), kinds=("eye", "hair", "brow"), root=REPO) -> list[DerivedLayer]

  DerivedLayer = {"gender", "slot": "eyeColor"|"hairColor"|"browColor", "value": "#RRGGBB", "id": catalogue id,
                  "src": file name in out_dir, "x", "y", "w", "h" (canvas px of the bust master),
                  "over": "base" | "<part key>" (what it is composited over), "derivedFrom": source file,
                  "status": "derived", "metrics": {...}}
  Only colours that PASS their thresholds are written; failures are reported by study() and never emitted.
  Each layer is "source-over" alpha compositing on top of what it was derived from, at (x, y) of the bust canvas:
  RGB = fully recoloured pixels, A = per-pixel recolour weight (mask × exclusions). Lossless WebP.

Method (shared): CIELAB (D65, CIEDE76). Luminance is changed only by a multiplicative gain (so texture, limbal
ring and shading keep their relative contrast); chroma moves to the target with the source's own variation scaled.
Catchlights / specular highlights, sclera, eyelids and lashes are excluded from the weight, not repainted.
"""
import argparse, json, os, sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import views  # noqa: E402

REPORT_DIR = os.path.join(HERE, "reports", "colour")

# Targets (catalogue ids from src/avatar-engine/catalog.ts). 8 eye colours, 12 hair colours.
EYE_TARGETS = {
    "darkbrown": "#3A2418", "brown": "#5A3820", "amber": "#8A5A22", "hazel": "#6E5E2E",
    "green": "#46653F", "blue": "#41618A", "grey": "#6E7377", "black": "#1E1714",
}
HAIR_TARGETS = {
    "jet": "#0F0E0D", "black": "#1E1915", "espresso": "#2E2019", "darkbrown": "#3D2A1E", "brown": "#5A3C28",
    "chestnut": "#6E4430", "auburn": "#7A3A24", "copper": "#9A5232", "ash": "#A08C6E", "sand": "#C9A877",
    "platinum": "#DCCFB8", "silver": "#A7A6A3",
}
# Thresholds (documented in AVATAR_COLOUR.md). Eye: weight outside the iris must not change anything, catchlights
# untouched, texture kept, no clipping. Hair/brow: only near a RENDERED colour (the earlier study's rule) and the
# validation tint (one real render → the other) must stay near JND.
EYE_QA = {"outsideDE": 0.05, "catchlightDE": 0.5, "lumaCorr": 0.9, "lumaStdRatio": [0.5, 2.0], "clipPct": 0.5, "achievedDE": 10.0}
HAIR_QA = {"maxSwatchDE": 7.0, "maxL": 25.0, "validationMeanDE": 2.3, "clipPct": 0.5, "gamutMappedPct": 5.0}

# ───────────── colour maths (sRGB D65 ↔ CIELAB) ─────────────
_M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
_W = _M @ np.ones(3)


def hex_rgb(h):
    return np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], np.float64)


def rgb_hex(c):
    return "#" + "".join(f"{int(round(v)):02X}" for v in np.clip(c, 0, 255))


def rgb_to_lab(rgb):
    c = np.asarray(rgb, np.float64) / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    xyz = lin @ _M.T / _W
    f = np.where(xyz > (6 / 29) ** 3, np.cbrt(xyz), xyz / (3 * (6 / 29) ** 2) + 4 / 29)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def lab_to_rgb(lab, clip=True):
    lab = np.asarray(lab, np.float64)
    fy = (lab[..., 0] + 16) / 116
    f = np.stack([fy + lab[..., 1] / 500, fy, fy - lab[..., 2] / 200], -1)
    xyz = np.where(f > 6 / 29, f ** 3, 3 * (6 / 29) ** 2 * (f - 4 / 29)) * _W
    lin = xyz @ np.linalg.inv(_M).T
    lin_c = np.clip(lin, 0, 1)
    out = 255.0 * np.where(lin_c <= 0.0031308, lin_c * 12.92, 1.055 * lin_c ** (1 / 2.4) - 0.055)
    if clip:
        return out
    return out, ((lin < -1e-4) | (lin > 1 + 1e-4)).any(-1)


def lab_to_rgb_gamut(lab, iters=10):
    """Lab → sRGB keeping L* and hue: out-of-gamut pixels lose chroma (bisection) instead of being clipped per
    channel (which shifts hue/lightness). Returns (rgb, mapped mask)."""
    lab = np.asarray(lab, np.float64)
    rgb, bad = lab_to_rgb(lab, clip=False)
    if not bad.any():
        return rgb, bad
    sub = lab[bad]
    lo, hi = np.zeros(len(sub)), np.ones(len(sub))
    for _ in range(iters):
        mid = (lo + hi) / 2
        t = sub.copy()
        t[:, 1:] *= mid[:, None]
        _, b = lab_to_rgb(t, clip=False)
        hi = np.where(b, mid, hi)
        lo = np.where(b, lo, mid)
    t = sub.copy()
    t[:, 1:] *= lo[:, None]
    rgb[bad] = lab_to_rgb(t)
    return rgb, bad


def hex_lab(h):
    return rgb_to_lab(hex_rgb(h)[None])[0]


def de76(a, b):
    return np.linalg.norm(np.asarray(a, np.float64) - np.asarray(b, np.float64), axis=-1)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def box_blur(a, r=1):
    """Separable box blur, edge-padded (numpy only)."""
    if r <= 0:
        return a
    k = 2 * r + 1
    p = np.pad(a, ((r, r), (r, r)), mode="edge")
    c = np.cumsum(np.pad(p, ((1, 0), (0, 0))), 0)
    p = (c[k:] - c[:-k]) / k
    c = np.cumsum(np.pad(p, ((0, 0), (1, 0))), 1)
    return (c[:, k:] - c[:, :-k]) / k


def min_filter(a, r=1):
    out = a.copy()
    p = np.pad(a, r, mode="edge")
    h, w = a.shape
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out = np.minimum(out, p[r + dy : r + dy + h, r + dx : r + dx + w])
    return out


def bilinear(img, x, y):
    h, w = img.shape
    x = np.clip(x, 0, w - 1.001)
    y = np.clip(y, 0, h - 1.001)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - x0, y - y0
    return (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x0 + 1] * fx * (1 - fy)
            + img[y0 + 1, x0] * (1 - fx) * fy + img[y0 + 1, x0 + 1] * fx * fy)


# ───────────── sources ─────────────
def load_master(g, root=REPO):
    masters = views.load(os.path.join(root, "scripts", "avatar"))
    v = views.view_of(masters, g)
    img = np.asarray(Image.open(os.path.join(root, v["master"])).convert("RGBA")).astype(np.float64)
    return img, v["anchors"], v["master"], masters[g]["depicts"]


def interocular(anc):
    return float(np.hypot(anc["eyeR"][0] - anc["eyeL"][0], anc["eyeR"][1] - anc["eyeL"][1]))


# ───────────── eyes ─────────────
def detect_irises(L, anchors, io):
    """Both irises with ONE shared radius (the same person: equal iris size; avoids a lid edge winning on one
    side). Returns [(cx, cy, r, score)] in anchor order."""
    maps = [detect_iris(L, a, io, all_r=True) for a in anchors]
    rs = maps[0].keys()
    r = max(rs, key=lambda r: sum(m[r][0] for m in maps))
    return [(m[r][1], m[r][2], r, m[r][0]) for m in maps]


def detect_iris(L, anchor, io, all_r=False):
    """Iris circle near an eye anchor: integro-differential operator (Daugman) on the LATERAL arcs only (the lids
    cover top and bottom): maximise mean L* just outside the circle (sclera) minus just inside (iris). L = L* map
    of the whole canvas. Returns (cx, cy, r, score)."""
    Ls = box_blur(L, 1)
    ax, ay = anchor
    xs = np.arange(ax - 0.16 * io, ax + 0.16 * io + 0.01, 1.0)
    ys = np.arange(ay - 0.09 * io, ay + 0.09 * io + 0.01, 1.0)
    rs = np.arange(0.055 * io, 0.105 * io, 0.5)
    th = np.radians(np.concatenate([np.linspace(-45, 30, 16), np.linspace(150, 225, 16)]))  # lateral, lower-biased
    cx, cy = np.meshgrid(xs, ys)
    best = (-1e9, 0, 0, 0)
    per_r = {}
    for r in rs:
        dx, dy = np.cos(th), np.sin(th)
        out = bilinear(Ls, cx[..., None] + (r + 1.5) * dx, cy[..., None] + (r + 1.5) * dy).mean(-1)
        inn = bilinear(Ls, cx[..., None] + (r - 1.5) * dx, cy[..., None] + (r - 1.5) * dy).mean(-1)
        s = out - inn
        i = np.unravel_index(np.argmax(s), s.shape)
        per_r[float(r)] = (float(s[i]), float(cx[i]), float(cy[i]))
        if s[i] > best[0]:
            best = (float(s[i]), float(cx[i]), float(cy[i]), float(r))
    if all_r:
        return per_r
    return best[1], best[2], best[3], best[0]


def iris_weight(lab, cx, cy, r):
    """Soft recolour weight for one iris on a crop (lab: H×W×3, centre in crop px). Disc (r − 0.5) feathered
    1.5 px. Seeded on the iris' lower annulus (always visible): catchlights/specular, sclera bleed and lid skin
    fade out by brightness (above the iris' own robust upper L*), eroded 1 px so their halo stays untouched; pixels
    whose chroma is far from the iris' own (lid skin, sclera, lashes) fade out; the pupil and, in the upper third,
    the lash line fade out by darkness."""
    h, w = lab.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.hypot(xx - cx, yy - cy)
    disc = smoothstep(r + 0.25, r - 1.25, d)
    L = lab[..., 0]
    seed = (d > 0.45 * r) & (d < 0.85 * r) & (yy > cy)
    sL = L[seed]
    med = np.median(sL)
    seed &= L < med + 2.5 * np.median(np.abs(sL - med)) + 4  # no catchlight in the seed
    sL = L[seed]
    lo, hi = np.percentile(sL, 5), min(np.percentile(sL, 92), np.median(sL) + 12)
    # upper half: only true catchlights (far brighter than any fibre) are cut by lightness, the lid is cut
    # geometrically below; lower half: anything above the iris own upper L* (lower lid, waterline, sclera) is cut
    e1 = np.where(yy < cy, max(hi + 2, 36), hi + 2)
    bright = smoothstep(e1 + 10, e1, L)  # catchlight, specular, sclera bleed → 0
    bright = min_filter(bright, 1)
    mab = np.median(lab[seed][:, 1:], 0)
    sab = np.median(np.abs(lab[seed][:, 1:] - mab), 0) * 1.4826
    dab = np.hypot(*((lab[..., 1:] - mab) / np.maximum(3 * sab, 4)).transpose(2, 0, 1))
    sim = smoothstep(2.2, 1.2, dab)
    upper = yy < cy - 0.35 * r
    dark = smoothstep(max(lo - 12, 2), lo, L)
    floor = np.where(upper, 0.0, 0.15)  # lower/lateral shadow keeps a little chroma move (no brown rim); lashes none
    wgt = disc * bright * sim * (floor + (1 - floor) * dark)
    # upper lid: the lash line is the darkest row of each column between the disc top and the pupil; the lid
    # crease above it has iris-like colour, so it is cut geometrically (line median-smoothed over 5 columns)
    Lv = box_blur(L, 1)
    top, stop = max(int(np.floor(cy - r - 1)), 0), int(np.floor(cy - 0.5 * r))
    cols = np.arange(max(int(cx - r), 0), min(int(cx + r) + 1, w))
    if stop > top + 1 and len(cols):
        line = np.array([top + int(np.argmin(Lv[top:stop, c])) for c in cols], float)
        line = np.array([np.median(line[max(i - 2, 0) : i + 3]) for i in range(len(line))])
        lid = np.ones((h, w))
        lid[:, cols] = smoothstep(line, line + 1.5, yy[:, cols].astype(float))
        wgt = wgt * lid
    pupil = smoothstep(0.30 * r, 0.42 * r, d)  # the pupil stays black: no tint at its centre
    return box_blur(wgt * pupil, 1) * (disc > 0), {"seedL": [round(float(lo), 1), round(float(hi), 1)]}


def iris_recolour(lab, wgt, src_swatch, target):
    """Full-strength recoloured Lab (to be blended with `wgt`). Target expressed relative to the RENDERED iris:
    gain L* by target/source swatch lightness; chroma = target hue at the render/swatch chroma ratio, the render's
    own a*b* variation kept (scaled)."""
    S = hex_lab(src_swatch)
    T = hex_lab(target)
    m = wgt > 0.5
    meas = (lab[m] * wgt[m, None]).sum(0) / wgt[m].sum()
    gL = np.clip(T[0] / S[0], 0.55, 1.9)
    cS = np.hypot(*S[1:])
    cM = np.hypot(*meas[1:])
    ratio = cM / max(cS, 1e-6)
    Tab = T[1:] * ratio
    cs = np.clip(np.hypot(*Tab) / max(cM, 1e-6), 0.35, 1.2)
    out = lab.copy()
    out[..., 0] = lab[..., 0] * gL
    out[..., 1:] = Tab + (lab[..., 1:] - meas[1:]) * cs
    expected = np.array([meas[0] * gL, *Tab])
    return out, meas, expected


def eye_study(g, targets=EYE_TARGETS, root=REPO):
    img, anc, master, depicts = load_master(g, root)
    io = interocular(anc)
    lab_full = rgb_to_lab(img[..., :3])
    irises = []
    for k, (cx, cy, r, score) in zip(("eyeL", "eyeR"), detect_irises(lab_full[..., 0], [anc["eyeL"], anc["eyeR"]], io)):
        irises.append({"anchor": k, "cx": round(cx, 1), "cy": round(cy, 1), "r": round(r, 1), "score": round(score, 2)})
    pad = 3
    x0 = int(np.floor(min(i["cx"] - i["r"] for i in irises))) - pad
    x1 = int(np.ceil(max(i["cx"] + i["r"] for i in irises))) + pad
    y0 = int(np.floor(min(i["cy"] - i["r"] for i in irises))) - pad
    y1 = int(np.ceil(max(i["cy"] + i["r"] for i in irises))) + pad
    rgb = img[y0:y1, x0:x1, :3]
    lab = lab_full[y0:y1, x0:x1]
    wgt = np.zeros(lab.shape[:2])
    for i in irises:
        wi, info = iris_weight(lab, i["cx"] - x0, i["cy"] - y0, i["r"])
        i["seedL"] = info["seedL"]
        wgt = np.maximum(wgt, wi)
    # catchlight pixels: bright inside the disc (for the "untouched" metric)
    yy, xx = np.mgrid[0 : y1 - y0, 0 : x1 - x0]
    inside = np.zeros_like(wgt, bool)
    for i in irises:
        inside |= np.hypot(xx - (i["cx"] - x0), yy - (i["cy"] - y0)) < i["r"] - 1
    catch = inside & (lab[..., 0] > max(max(i["seedL"][1] for i in irises) + 2, 36) + 10)  # same edge as iris_weight
    results = {}
    for cid, hx in targets.items():
        new_lab, meas, expected = iris_recolour(lab, wgt, depicts["eyeColor"], hx)
        new_rgb, clipped = lab_to_rgb_gamut(new_lab)
        comp = rgb + wgt[..., None] * (new_rgb - rgb)
        comp_q = np.round(comp)
        clab = rgb_to_lab(comp_q)
        core = wgt > 0.5
        outside = wgt < 1e-3
        de_out = de76(clab[outside], lab[outside])
        de_catch = de76(clab[catch], lab[catch]) if catch.any() else np.zeros(1)
        corr = float(np.corrcoef(lab[core, 0], clab[core, 0])[0, 1])
        achieved = (clab[core] * wgt[core, None]).sum(0) / wgt[core].sum()
        m = {
            "outsideDE": round(float(de_out.max()), 3),
            "catchlightDE": round(float(de_catch.mean()), 3),
            "catchlightPx": int(catch.sum()),
            "lumaCorr": round(corr, 4),
            "lumaStdRatio": round(float(clab[core, 0].std() / max(lab[core, 0].std(), 1e-6)), 3),
            "gamutMappedPct": round(float((clipped & core).sum() / max(core.sum(), 1) * 100), 2),
            "clipPct": round(float((comp_q[core] >= 255).any(-1).mean() * 100), 2),  # burnt highlights (0 = gamut edge, mapped)
            "achievedDE": round(float(de76(achieved, expected)), 2),
            "shiftDE": round(float(de76(achieved, meas)), 2),
            "achievedHex": rgb_hex(lab_to_rgb(achieved[None])[0]),
        }
        passed = (m["outsideDE"] <= EYE_QA["outsideDE"] and m["catchlightDE"] <= EYE_QA["catchlightDE"]
                  and m["lumaCorr"] >= EYE_QA["lumaCorr"] and EYE_QA["lumaStdRatio"][0] <= m["lumaStdRatio"] <= EYE_QA["lumaStdRatio"][1] and m["clipPct"] <= EYE_QA["clipPct"] and m["achievedDE"] <= EYE_QA["achievedDE"])
        results[cid] = {"hex": hx, "pass": bool(passed), "metrics": m, "_rgba": np.dstack([new_rgb, wgt * 255]), "_comp": comp_q}
    return {"gender": g, "master": master, "box": [x0, y0, x1 - x0, y1 - y0], "irises": irises, "maskPx": int((wgt > 0.5).sum()),
            "colours": results, "_rgb": rgb}


# ───────────── hair & brows ─────────────
def hair_weight(img, anc, kind):
    """Soft weight of dark hair. kind="layer": a hair part (every opaque pixel is hair; skin/sclera excluded by
    lightness). kind="master": the master's own hair = opaque, dark (L* ramp 32→44), above the brows, plus the
    ponytail/back region outside the face oval."""
    lab = rgb_to_lab(img[..., :3])
    a = img[..., 3] / 255.0
    # hair is dark AND low-chroma; skin in shadow at the hairline is as dark but far more saturated (C* > 16)
    dark = smoothstep(40, 28, lab[..., 0]) * smoothstep(17, 11, np.hypot(lab[..., 1], lab[..., 2]))
    if kind == "layer":
        return a * dark, lab
    io = interocular(anc)
    h, w = a.shape
    yy, xx = np.mgrid[0:h, 0:w]
    browY = min(anc["eyeL"][1], anc["eyeR"][1]) - 0.42 * io
    cxf = (anc["earL"][0] + anc["earR"][0]) / 2
    face = (((xx - cxf) / (0.5 * (anc["earR"][0] - anc["earL"][0]) * 0.92)) ** 2
            + ((yy - (browY + anc["chin"][1]) / 2) / ((anc["chin"][1] - browY) / 2 * 1.05)) ** 2) < 1
    region = (yy < anc["neck"][1] - 0.2 * io) & (yy > anc["top"][1] - 0.6 * io) & ~face
    region &= (yy < browY) | (np.abs(xx - cxf) > 0.5 * (anc["earR"][0] - anc["earL"][0]) * 0.85)
    wgt = a * dark * box_blur(region.astype(float), 2)
    return wgt, lab


def brow_weight(img, anc):
    """Brows: boxes above each eye anchor, pixels darker than the local skin (L* < skin median − 12, ramp 6)."""
    lab = rgb_to_lab(img[..., :3])
    io = interocular(anc)
    h, w = lab.shape[:2]
    wgt = np.zeros((h, w))
    boxes = []
    for k, sgn in (("eyeL", -1), ("eyeR", 1)):
        ex, ey = anc[k]
        x0, x1 = int(ex - 0.42 * io), int(ex + 0.42 * io)
        y0, y1 = int(ey - 0.52 * io), int(ey - 0.12 * io)
        L = lab[y0:y1, x0:x1, 0]
        skin = np.median(L[L > np.percentile(L, 40)])
        C = np.hypot(lab[y0:y1, x0:x1, 1], lab[y0:y1, x0:x1, 2])
        local = smoothstep(skin - 10, skin - 22, L) * smoothstep(19, 13, C)  # brow hair: darker and less saturated than skin
        yy = np.mgrid[y0:y1, x0:x1][0]
        local *= smoothstep(ey - 0.12 * io, ey - 0.2 * io, yy)  # never reach the upper lid / lashes
        wgt[y0:y1, x0:x1] = np.maximum(wgt[y0:y1, x0:x1], box_blur(local, 1))
        boxes.append([x0, y0, x1 - x0, y1 - y0])
    return wgt * img[..., 3] / 255.0, lab, boxes


def region_mean(lab, wgt):
    m = wgt > 0.5
    return (lab[m] * wgt[m, None]).sum(0) / wgt[m].sum()


def dark_recolour(lab, wgt, src_hex, target_hex, method="lgain", ref="swatch"):
    """Tint of a dark region towards target. ref="swatch": the target is read relative to the source's catalogue
    swatch (L* gain target/swatch, chroma at the render/swatch ratio). ref="measured": the target hex IS the
    region's desired mean colour (L* gain target/measured mean, a*b* mean moved to the target). The region's own
    a*b* variation is kept (scaled). Returns full-strength Lab."""
    T = hex_lab(target_hex)
    meas = region_mean(lab, wgt)
    S = meas if ref == "measured" else hex_lab(src_hex)
    gL = T[0] / max(S[0], 1e-6)
    ratio = 1.0 if ref == "measured" else np.hypot(*meas[1:]) / max(np.hypot(*S[1:]), 1e-6)
    Tab = T[1:] * min(ratio, 2.0)
    cs = np.clip(np.hypot(*Tab) / max(np.hypot(*meas[1:]), 1e-6), 0.35, 1.5)
    out = lab.copy()
    out[..., 0] = lab[..., 0] * gL if method == "lgain" else lab[..., 0] + (T[0] - S[0])
    out[..., 1:] = Tab + (lab[..., 1:] - meas[1:]) * cs
    return out


def bands_lab(px_lab, n=5):
    order = np.argsort(px_lab[:, 0], kind="stable")
    return np.array([px_lab[i].mean(0) for i in np.array_split(order, n)])


def hair_validation(root=REPO):
    """Both directions between the two REAL dark renders (m espresso crop, f darkbrown ponytail): tint one master's
    crown towards the other's swatch, compare luminance bands with the real render (ΔE76)."""
    res = {}
    data = {}
    for g in ("m", "f"):
        img, anc, _, dep = load_master(g, root)
        wgt, lab = hair_weight(img, anc, "master")
        io = interocular(anc)
        y1 = int(min(anc["eyeL"][1], anc["eyeR"][1]) - 0.75 * io)
        crown = np.zeros_like(wgt, bool)
        crown[int(anc["top"][1] + 0.08 * io) : y1, int(anc["eyeL"][0] - 0.3 * io) : int(anc["eyeR"][0] + 0.3 * io)] = True
        sel = crown & (wgt > 0.9)
        data[g] = (lab, wgt, sel, dep["hairColor"])
    for g, (lab, wgt, sel, sh) in data.items():
        m = lab[sel].mean(0)
        res[f"render_{g}"] = {"swatch": sh, "swatchLab": [round(float(x), 2) for x in hex_lab(sh)],
                              "measuredLab": [round(float(x), 2) for x in m], "measuredHex": rgb_hex(lab_to_rgb(m[None])[0]), "px": int(sel.sum())}
    for a, b in (("m", "f"), ("f", "m")):
        lab, wgt, sel, sh = data[a]
        lab_b, _, sel_b, th = data[b]
        base = de76(bands_lab(lab[sel]), bands_lab(lab_b[sel_b]))
        row = {"baselineMeanDE": round(float(base.mean()), 2)}
        tgt_meas = rgb_hex(lab_to_rgb(region_mean(lab_b, data[b][1])[None])[0])
        for method, ref, th_ in (("lgain", "swatch", th), ("ladd", "swatch", th), ("lgain", "measured", tgt_meas)):
            t = dark_recolour(lab, wgt, sh, th_, method, ref)
            trgb, clipped = lab_to_rgb(t, clip=False)
            tlab = rgb_to_lab(np.round(trgb))
            de = de76(bands_lab(tlab[sel]), bands_lab(lab_b[sel_b]))
            row[method + ("" if ref == "swatch" else "_measured")] = {"target": th_, "bandDE": [round(float(x), 2) for x in de], "meanDE": round(float(de.mean()), 2), "maxDE": round(float(de.max()), 2),
                           "clipPct": round(float(clipped[sel].mean() * 100), 2)}
        row["meanDE"] = row["lgain_measured"]["meanDE"]  # the method derive() uses (ref="measured")
        res[f"{a}->{b}"] = row
    return res


def hair_sources(root=REPO):
    """Hair renders we have: (gender, key, image RGBA, anchors, kind, source file, rendered hair hex)."""
    out = []
    for g in ("m", "f"):
        img, anc, master, dep = load_master(g, root)
        out.append((g, dep["hair"], img, anc, "master", master, dep["hairColor"]))
    p = os.path.join(root, "art", "avatar", "layers", "m", "hair_slick.webp")
    if os.path.exists(p):
        _, anc, _, dep = load_master("m", root)
        out.append(("m", "slick", np.asarray(Image.open(p).convert("RGBA")).astype(np.float64), anc, "layer",
                    "art/avatar/layers/m/hair_slick.webp", dep["hairColor"]))
    return out


def measured_params(lab, wgt, target_hex):
    """Parameters of the ref="measured" tint of a region (so brows can follow the hair's own transform)."""
    T = hex_lab(target_hex)
    meas = region_mean(lab, wgt)
    return {"gL": T[0] / max(meas[0], 1e-6), "mab": meas[1:], "Tab": T[1:],
            "cs": float(np.clip(np.hypot(*T[1:]) / max(np.hypot(*meas[1:]), 1e-6), 0.35, 1.5))}


def apply_params(lab, p):
    out = lab.copy()
    out[..., 0] = lab[..., 0] * p["gL"]
    out[..., 1:] = p["Tab"] + (lab[..., 1:] - p["mab"]) * p["cs"]
    return out


def hair_study(targets=HAIR_TARGETS, root=REPO):
    """Per hair source (each real render) and target: the catalogue hex is read as the region's desired MEAN colour
    (ref="measured", validated between the two real renders). A target passes when it is within maxSwatchDE of
    the source's measured mean, L* ≤ maxL, the validation passes, and the tint clips nothing."""
    validation = hair_validation(root)
    val_ok = all(v["meanDE"] <= HAIR_QA["validationMeanDE"] for k, v in validation.items() if "->" in k)
    srcs = []
    for g, key, img, anc, kind, src, shex in hair_sources(root):
        wgt, lab = hair_weight(img, anc, kind)
        bw, blab, bboxes = brow_weight(img, anc) if kind == "master" else (None, None, None)
        m = region_mean(lab, wgt)
        srcs.append({"gender": g, "key": key, "kind": kind, "src": src, "hex": shex, "measuredHex": rgb_hex(lab_to_rgb(m[None])[0]),
                     "_m": m, "_img": img, "_w": wgt, "_lab": lab, "_bw": bw, "_bboxes": bboxes})
    colours = {}
    for cid, hx in targets.items():
        L = round(float(hex_lab(hx)[0]), 1)
        per = {}
        for s in srcs:
            sel = s["_w"] > 0.9
            t = apply_params(s["_lab"][sel], measured_params(s["_lab"], s["_w"], hx))
            rgb, mapped = lab_to_rgb_gamut(t)
            tl = rgb_to_lab(np.round(rgb))
            dist = round(float(de76(hex_lab(hx), s["_m"])), 2)
            q = {"fromMeasuredDE": dist, "gamutMappedPct": round(float(mapped.mean() * 100), 2),
                 "clipPct": round(float((np.round(rgb) >= 255).any(-1).mean() * 100), 2),
                 "levelsL": int(len(np.unique(np.round(tl[:, 0])))), "levelsL_src": int(len(np.unique(np.round(s["_lab"][sel][:, 0])))),
                 "stdL": round(float(tl[:, 0].std()), 2), "stdL_src": round(float(s["_lab"][sel][:, 0].std()), 2)}
            depicted = hx.upper() == s["hex"].upper()
            ok = bool(val_ok and dist <= HAIR_QA["maxSwatchDE"] and L <= HAIR_QA["maxL"] and q["clipPct"] <= HAIR_QA["clipPct"]
                      and q["gamutMappedPct"] <= HAIR_QA["gamutMappedPct"])
            q["status"] = "rendered" if depicted else ("derived" if ok else "needs-render")
            per[f'{s["gender"]}:{s["key"]}'] = q
        st = [v["status"] for v in per.values()]
        verdict = ("needs render (light/far colour)" if L > HAIR_QA["maxL"] else
                   "derived/rendered for every hair source" if "needs-render" not in st else
                   "derived for some sources" if "derived" in st else "needs render (too far from any rendered hair)")
        colours[cid] = {"hex": hx, "L": L, "verdict": verdict, "pass": "needs-render" not in st, "perSource": per}
    return {"validation": validation, "validationPass": val_ok, "colours": colours, "_srcs": srcs}


# ───────────── skin & garments (measurement only) ─────────────
def skin_patch_lab(img, anc):
    io = interocular(anc)
    r = 0.14 * io
    rects = [(e[0] - r, e[1] + 0.45 * io - r, e[0] + r, e[1] + 0.45 * io + r) for e in (anc["eyeL"], anc["eyeR"])]
    ny = (anc["chin"][1] + anc["neck"][1]) / 2
    rects.append((anc["neck"][0] - 0.25 * io, ny - 0.2 * io, anc["neck"][0] + 0.25 * io, ny + 0.2 * io))
    px = np.concatenate([img[int(y0) : int(y1), int(x0) : int(x1)].reshape(-1, 4) for x0, y0, x1, y1 in rects])
    px = px[px[:, 3] >= 250][:, :3]
    px = px[(px[:, 0] > px[:, 1]) & (px[:, 1] > px[:, 2]) & (px[:, 0] - px[:, 2] > 25) & (px[:, 0] > 90)]
    return rgb_to_lab(px)


def skin_guided(src_lab, src_hex, tgt_hex):
    """'Guided' transfer: shading from luminance only (L* gain by swatch lightness ratio), and the hue/chroma of
    each luminance band moved by the swatch difference — no statistics of the target render are used."""
    S, T = hex_lab(src_hex), hex_lab(tgt_hex)
    out = src_lab.copy()
    out[:, 0] = src_lab[:, 0] * (T[0] / S[0])
    cr = np.hypot(*T[1:]) / np.hypot(*S[1:])
    ang = np.arctan2(T[2], T[1]) - np.arctan2(S[2], S[1])
    a, b = src_lab[:, 1] * cr, src_lab[:, 2] * cr
    out[:, 1] = a * np.cos(ang) - b * np.sin(ang)
    out[:, 2] = a * np.sin(ang) + b * np.cos(ang)
    return out


def skin_study(root=REPO):
    mi, ma, _, md = load_master("m", root)
    fi, fa, _, fd = load_master("f", root)
    m, f = skin_patch_lab(mi, ma), skin_patch_lab(fi, fa)
    res = {}
    for name, (s, sh, t, th) in {"m->f": (m, md["skin"], f, fd["skin"]), "f->m": (f, fd["skin"], m, md["skin"])}.items():
        g = skin_guided(s, sh, th)
        rgb, clipped = lab_to_rgb(g, clip=False)
        gl = rgb_to_lab(np.round(rgb))
        de = de76(bands_lab(gl), bands_lab(t))
        res[name] = {"bandDE": [round(float(x), 2) for x in de], "meanDE": round(float(de.mean()), 2), "maxDE": round(float(de.max()), 2),
                     "baselineMeanDE": round(float(de76(bands_lab(s), bands_lab(t)).mean()), 2), "clipPct": round(float(clipped.mean() * 100), 2)}
    far = {}
    for tid, th in {"porcelain": "#F6DCC9", "fair": "#E6BD9C", "tan": "#A06E4C", "deep": "#4E2F1F", "ebony": "#3E2519"}.items():
        g = skin_guided(m, md["skin"], th)
        rgb, clipped = lab_to_rgb(g, clip=False)
        gl = rgb_to_lab(np.round(rgb))
        far[tid] = {"clipPct": round(float(clipped.mean() * 100), 2), "levelsL": int(len(np.unique(np.round(gl[:, 0])))),
                    "levelsL_src": int(len(np.unique(np.round(m[:, 0])))), "stdL": round(float(gl[:, 0].std()), 2), "stdL_src": round(float(m[:, 0].std()), 2)}
    ok = all(v["meanDE"] <= 2.3 for v in res.values())
    return {"method": "guided Lab: L* gain by swatch ratio + per-pixel a*b* rotation/scale by swatch hue/chroma",
            "adjacent": res, "far": far, "pass": ok,
            "verdict": "derivable" if ok else "refuted for runtime/derived tint: keep one render per tone"}


GARMENT_QA = {"noiseAmp": 2.0, "clipPct": 0.5}  # fabric grain amplified ≤ 2× (visual check: above it the tee looks grainy)
GARMENT_TARGETS = {"graphite": "#26272B", "navy": "#1C2130", "olive": "#3B3F33", "charcoal": "#36383C", "stone": "#8E8981", "ivory": "#E8E2D6"}


def garment_study(root=REPO, write_crops=None):
    """Recolour the near-black tee of each master (opaque, below the neck, L* < 30) and measure what a lighter
    colour does to the fabric: noise amplification (σ of high-pass L* in folds-free areas), levels, clipping."""
    out = {}
    crops = {}
    for g in ("m", "f"):
        img, anc, _, dep = load_master(g, root)
        lab = rgb_to_lab(img[..., :3])
        h, w = lab.shape[:2]
        yy = np.mgrid[0:h, 0:w][0]
        sel = (img[..., 3] > 250) & (yy > anc["neck"][1] + 80) & (lab[..., 0] < 30)
        wgt = sel.astype(float)
        src_hp = (lab[..., 0] - box_blur(lab[..., 0], 3))[sel]
        res = {}
        for tid, th in GARMENT_TARGETS.items():
            t = dark_recolour(lab, wgt, dep["topColor"], th, ref="measured")
            rgb, clipped = lab_to_rgb_gamut(t)
            q = np.round(rgb)
            tl = rgb_to_lab(q)
            hp = (tl[..., 0] - box_blur(tl[..., 0], 3))[sel]
            gain = hex_lab(th)[0] / region_mean(lab, wgt)[0]
            res[tid] = {"hex": th, "Lgain": round(float(gain), 2), "noiseAmp": round(float(hp.std() / max(src_hp.std(), 1e-6)), 2),
                        "levelsL": int(len(np.unique(np.round(tl[..., 0][sel])))), "levelsL_src": int(len(np.unique(np.round(lab[..., 0][sel])))),
                        "gamutMappedPct": round(float(clipped[sel].mean() * 100), 2), "clipPct": round(float((q[sel] >= 255).any(-1).mean() * 100), 2)}
            r_ = res[tid]
            r_["verdict"] = "candidate (derivable)" if r_["noiseAmp"] <= GARMENT_QA["noiseAmp"] and r_["clipPct"] <= GARMENT_QA["clipPct"] else "needs render"
            if write_crops is not None:
                comp = img[..., :3].copy()
                comp[sel] = q[sel]
                crops[(g, tid)] = comp
        out[g] = res
    return out, crops


# ───────────── derive (build step) ─────────────
def _save_layer(rgba, path):
    Image.fromarray(np.clip(np.round(rgba), 0, 255).astype(np.uint8), "RGBA").save(path, "WEBP", lossless=True, quality=100, method=6)


def _crop_rgba(full_rgb, wgt, pad=1):
    ys, xs = np.nonzero(wgt > 0.5 / 255)
    x0, y0 = max(xs.min() - pad, 0), max(ys.min() - pad, 0)
    x1, y1 = min(xs.max() + pad + 1, wgt.shape[1]), min(ys.max() + pad + 1, wgt.shape[0])
    rgba = np.dstack([full_rgb[y0:y1, x0:x1], wgt[y0:y1, x0:x1] * 255])
    rgba[..., :3][rgba[..., 3] < 0.5] = 0
    return rgba, [int(x0), int(y0), int(x1 - x0), int(y1 - y0)]


def derive(out_dir, genders=("m", "f"), kinds=("eye", "hair", "brow"), root=REPO, eye=None, hair=None):
    """Write the derived layers that PASS QA into out_dir and return their records (see module docstring).
    `eye` / `hair`: precomputed eye_study()/hair_study() results (study() passes them to avoid recomputing)."""
    os.makedirs(out_dir, exist_ok=True)
    recs = []
    if "eye" in kinds:
        for g in genders:
            es = eye[g] if eye else eye_study(g, root=root)
            x0, y0, w, h = es["box"]
            for cid, r in es["colours"].items():
                if not r["pass"] or r["hex"].upper() == load_master(g, root)[3]["eyeColor"].upper():
                    continue
                name = f"{g}_bust_eye_{cid}.webp"
                rgba = r["_rgba"].copy()
                rgba[..., :3][rgba[..., 3] < 0.5] = 0
                _save_layer(rgba, os.path.join(out_dir, name))
                recs.append({"gender": g, "slot": "eyeColor", "value": r["hex"], "id": cid, "src": name, "x": x0, "y": y0, "w": w, "h": h,
                             "over": "base", "derivedFrom": es["master"], "status": "derived", "metrics": r["metrics"]})
    if "hair" in kinds or "brow" in kinds:
        hs = hair or hair_study(root=root)
        vmax = max(v["meanDE"] for k, v in hs["validation"].items() if "->" in k)
        for s in hs["_srcs"]:
            if s["gender"] not in genders:
                continue
            for cid, c in hs["colours"].items():
                q = c["perSource"][f'{s["gender"]}:{s["key"]}']
                if q["status"] != "derived":
                    continue
                prm = measured_params(s["_lab"], s["_w"], c["hex"])
                jobs = []
                if "hair" in kinds:
                    jobs.append(("hairColor", "hair", s["_w"], s["_lab"]))
                if "brow" in kinds and s["_bw"] is not None:  # brows follow the hair's own transform
                    jobs.append(("browColor", "brow", s["_bw"], s["_lab"]))
                for slot, tag, wgt, lab in jobs:
                    rgb = lab_to_rgb_gamut(apply_params(lab, prm))[0]
                    rgba, box = _crop_rgba(rgb, wgt)
                    name = f'{s["gender"]}_bust_{tag}_{s["key"]}_{cid}.webp' if tag == "hair" else f'{s["gender"]}_bust_brow_{cid}.webp'
                    _save_layer(rgba, os.path.join(out_dir, name))
                    recs.append({"gender": s["gender"], "slot": slot, "value": c["hex"], "id": cid, "src": name, "x": box[0], "y": box[1],
                                 "w": box[2], "h": box[3], "over": "base" if s["kind"] == "master" else f"hair:{s['key']}",
                                 "derivedFrom": s["src"], "status": "derived",
                                 "metrics": {"validationMeanDE": vmax, "sourceMeasuredHex": s["measuredHex"], **q}})
    with open(os.path.join(out_dir, "derived.json"), "w") as f:
        json.dump({"_doc": "Derived colour layers (scripts/avatar/colour.py derive). status=derived: computed from approved art, QA metrics attached.",
                   "layers": recs}, f, indent=1)
        f.write("\n")
    return recs


def _strip(o):
    if isinstance(o, dict):
        return {k: _strip(v) for k, v in o.items() if not k.startswith("_")}
    if isinstance(o, list):
        return [_strip(v) for v in o]
    return o


def contact_sheet(rows, path, scale=3, label_h=0):
    """rows: list of lists of RGB arrays (same size within a row). Writes a lossy WebP sheet (report only)."""
    ims = [[Image.fromarray(np.clip(np.round(a), 0, 255).astype(np.uint8)) for a in r] for r in rows]
    cw = max(sum(i.width for i in r) * scale + 4 * len(r) for r in ims)
    ch = sum(max(i.height for i in r) * scale + 4 for r in ims)
    sheet = Image.new("RGB", (cw, ch), (24, 24, 24))
    y = 0
    for r in ims:
        x = 0
        for i in r:
            sheet.paste(i.resize((i.width * scale, i.height * scale), Image.LANCZOS), (x, y))
            x += i.width * scale + 4
        y += max(i.height for i in r) * scale + 4
    sheet.save(path, "WEBP", quality=82, method=6)


def study(root=REPO, out=REPORT_DIR):
    os.makedirs(out, exist_ok=True)
    eye = {g: eye_study(g, root=root) for g in ("m", "f")}
    hair = hair_study(root=root)
    skin = skin_study(root)
    garments, crops = garment_study(root, write_crops=True)
    recs = derive(os.path.join(out, "derived"), root=root, eye=eye, hair=hair)
    # contact sheets (eyes: original + 8 colours, 3× nearest-ish)
    for g in ("m", "f"):
        es = eye[g]
        x0, y0, w, h = es["box"]
        row = [es["_rgb"]] + [es["colours"][c]["_comp"] for c in EYE_TARGETS]
        contact_sheet([row[:5], row[5:]], os.path.join(out, f"eyes_{g}.webp"), scale=3)
    # hair: one crop per source per passing colour + one failing far colour for comparison
    for s in hair["_srcs"]:
        ys, xs = np.nonzero(s["_w"] > 0.2)
        x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), min(ys.max(), ys.min() + 360)
        sl = (slice(y0, y1), slice(x0, x1))  # work on the crop only (the full canvas makes the study slow)
        base = s["_img"][sl][..., :3]
        a = s["_img"][sl][..., 3:4] / 255.0
        bg = np.full_like(base, 128.0)
        lab_c, w_c = s["_lab"][sl], s["_w"][sl]
        bw_c = s["_bw"][sl] if s["_bw"] is not None else None
        row = []
        key = f'{s["gender"]}:{s["key"]}'
        derived = [c for c in hair["colours"] if hair["colours"][c]["perSource"][key]["status"] == "derived"]
        for cid in ["_src"] + derived + ["black", "brown", "copper", "sand"]:  # the last four: REJECTED, shown for the record
            if cid == "_src":
                comp = base
            else:
                prm = measured_params(s["_lab"], s["_w"], hair["colours"][cid]["hex"])
                t = lab_to_rgb_gamut(apply_params(lab_c, prm))[0]
                comp = base + w_c[..., None] * (t - base) / np.maximum(a, 1e-6) * (a > 0)
                if bw_c is not None:
                    comp = comp + bw_c[..., None] * (t - comp)
            row.append((comp * a + bg * (1 - a))[::2, ::2])
        contact_sheet([row], os.path.join(out, f'hair_{s["gender"]}_{s["key"]}.webp'), scale=1)
    # garments: small torso crops
    for g in ("m", "f"):
        _, anc, _, _ = load_master(g, root)
        y0 = int(anc["neck"][1]) + 60
        row = [load_master(g, root)[0][y0 : y0 + 110, 380:600, :3]] + [crops[(g, t)][y0 : y0 + 110, 380:600] for t in GARMENT_TARGETS]  # 1:1 (no downsampling hides grain)
        contact_sheet([row[:4], row[4:]], os.path.join(out, f"garments_{g}.webp"), scale=1)
    report = {"_doc": "Generated by scripts/avatar/colour.py study. CIEDE76. See AVATAR_COLOUR.md.",
              "thresholds": {"eye": EYE_QA, "hair": HAIR_QA},
              "eye": {g: _strip({k: v for k, v in eye[g].items()}) for g in eye},
              "hair": _strip(hair), "skin": skin, "garments": garments,
              "derived": [{k: r[k] for k in ("gender", "slot", "id", "value", "src", "x", "y", "w", "h", "over", "derivedFrom", "status")} for r in recs]}
    with open(os.path.join(out, "colour_study.json"), "w") as f:
        json.dump(report, f, indent=1)
        f.write("\n")
    return report


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("study")
    s.add_argument("--out", default=REPORT_DIR)
    d = sub.add_parser("derive")
    d.add_argument("--out", required=True)
    d.add_argument("--genders", default="m,f")
    d.add_argument("--kinds", default="eye,hair,brow")
    a = ap.parse_args(argv)
    if a.cmd == "study":
        r = study(out=a.out)
        print(json.dumps({"eye": {g: {c: v["pass"] for c, v in r["eye"][g]["colours"].items()} for g in r["eye"]},
                          "hair": {c: v["verdict"] for c, v in r["hair"]["colours"].items()}, "hairValidation": r["hair"]["validation"],
                          "skin": r["skin"]["verdict"], "derived": len(r["derived"])}, indent=1))
    else:
        recs = derive(a.out, tuple(a.genders.split(",")), tuple(a.kinds.split(",")))
        print(f"{len(recs)} derived layers → {a.out}/derived.json")


if __name__ == "__main__":
    main()
