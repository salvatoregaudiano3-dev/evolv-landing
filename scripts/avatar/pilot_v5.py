#!/usr/bin/env python3
"""EVOLV avatar body & engine refinement V5 (validation, not production): AVATAR_BODY_V5.md.

V4 pipeline (MPFB2 guide → depth-shaded colour-layout init → SDXL inpainting, master head bit-exact) plus a POSE
guide: an OpenPose skeleton drawn from the MPFB2 anchors of the same guide (shoulders, elbows, wrists, hips, knees,
ankles) conditions the generation through an OpenPose SDXL ControlNet, so the arms stay where the guide puts them
(V4: 6 of 8 female figures came out with the arms behind the back). Depth acts through the init (the volumes are
shaded by the MPFB2 depth) and the silhouette mask; pose acts through the ControlNet.

Also: negative prompt for watches/bracelets/jewellery (V4: watches on 3 male figures), and the V5 skin match
(finish stage, see skin_match()).

  python3 -I scripts/avatar/pilot_v5.py --work DIR --guides V5_GUIDES [--steps 25] [--only NAME ...]
            [--pose-scale 0.6] [--pose-end 0.8] [--stage all]
"""
import argparse
import hashlib
import json
import os
import sys
import time

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hybrid as HY  # noqa: E402
import localgen as LG  # noqa: E402
import pilot as P  # noqa: E402
import pilot_v3 as V3  # noqa: E402
import pilot_v4 as V4  # noqa: E402

BUILDS = V3.BUILDS
V3.SOFT_SKIN_WEIGHT = True  # V6: no posterization bands from the V3 skin colour step
NEGATIVE = LG.NEGATIVE + (", watch, wristwatch, bracelet, jewelry, ring, necklace, arms behind back, hands behind back,"
                          " hidden hands, crossed arms, hands in pockets, stripes, belt, grey shirt, logo")
WORDS = dict(V4.WORDS)
# V4: "very slender ... thin arms" still gave muscular arms on the man; say what the arms look like, not the gym
WORDS["stocky"] = "a stocky compact build, thick neck, broad shoulders, thick arms, solid waist"
WORDS["very-full"] = "very full plus-size build, round belly, full arms and thighs, broad shoulders"
WORDS["very-slim"] = "a very slender frame, thin soft arms without visible muscle, thin legs, narrow shoulders"
OUTFIT = "solid black crew-neck t-shirt, black knee-length shorts, barefoot"  # V4 wording: 20 CLIP tokens
SKIN_VERSION = 24
BUST_CHEST_Y = 1300  # V6: one chest line for all 16 busts (1536 canvas), see chest_cut()
CHROMA_KEEP = 0.5  # V6: share of a skin pixel's chroma residual off the master's light→shadow line that is kept
GARMENT_L = 6.0  # V5: one black for every build (the other tees measure L 5–7; the medium tee came out charcoal, L≈16)


# busts whose first seed put crossed forearms / a hand at the frame bottom despite the negative prompt: new seed
RESEED = {"m_wbust_athletic": 7, "m_wbust_muscular": 7, "f_wbust_muscular": 7}


# V6 (AVATAR_BODY_V6.md): figures whose silhouette came out wider than their own MPFB2 guide (very-slim man +7.4 %
# of the guide area, slim woman +6 %) so that adjacent builds merged (build difference 3.8 % / 3.6 %, fail < 4 %).
# Attempt 1 (regeneration with the inpainting mask tightened from 16 to 6 px) failed: the tight mask cut the neck and
# jaw blend zone (seam line under the chin, pale neck) and left a halo on the shoulders; kept as *_v6try1.png.
# Alternative (attempt 2, no generation): the V5 image is narrowed row by row towards its own guide, see slim_to_guide().
V6_OVERRIDE = {
    # attempt 3 on the very-slim man's neck (row heal and neck inpainting left a tone step at the master's cut,
    # seamLine 10.5): the master stops at the chin and the model paints the whole neck in the body's own light
    "m_full_very-slim": {"neck_keep": 0.0},
}
SLIM_TO_GUIDE = ("m_full_very-slim", "f_full_slim", "f_full_very-slim")  # very-slim woman added: after slim was narrowed, very-slim was as wide as slim at the waist (377 px, guide 326)
# V6: tattoo left by the model on one arm (m very-full). Attempt 1, SDXL retouch at strength 0.75 with a blurred init,
# only faded it (kept in gen/m_full_very-full_pre0.png for the record). Alternative: tattoo_clean() in the finish.
TATTOO_CLEAN = {"m_full_very-full": "L"}


def jobs(seed_off=3):
    out = []
    for g in ("m", "f"):
        for b in BUILDS[g]:
            out.append({"name": f"{g}_full_{b}", "g": g, "build": b, "view": "full", "seed": V3.SEED + seed_off,
                        "margin": 16, "strength": 0.96, "neck_keep": 0.12,
                        "prompt": (f"full body photo of the same {P.PERSON[g]} standing, front view, arms at the sides "
                                   f"slightly away from the body, both hands visible, {WORDS[b]}, {OUTFIT}, even skin "
                                   f"tone, photorealistic, soft studio light, light grey background")})
        for b in BUILDS[g]:
            out.append({"name": f"{g}_wbust_{b}", "g": g, "build": b, "view": "bust", "seed": V3.SEED + 1, "wide": True,
                        "size": [1024, 1024],
                        "prompt": f"portrait of the same {P.PERSON[g]} with {WORDS[b]}, wearing {V4.TEE}, arms relaxed at the sides, {P.STYLE}"})
    for j in out:
        if j["name"] in RESEED:
            j["seed"] += RESEED[j["name"]]
        j.update(V6_OVERRIDE.get(j["name"], {}))
    return out


def pose_image(geo, info_anchors, W, H):
    """The skeleton from the MPFB2 anchors; the face points from the master head as placed on the canvas."""
    A = dict(info_anchors)
    an = geo.get("anchors") or {}
    for k in ("eyeL", "eyeR", "mouth"):
        if k in an:
            A[k] = an[k]
    # OpenPose R* = image left, as the MPFB2 anchors (eyeR x < eyeL x); the master's names may be mirrored
    if "eyeL" in an and "eyeR" in an:
        A["eyeR"], A["eyeL"] = sorted([an["eyeL"], an["eyeR"]], key=lambda p: p[0])
    return HY.openpose_image(A, W, H)


def skin_match(img, soft, A, ref, chin_y, garment=None, skip=("neck",), ramp_rows=0):
    """V5 skin uniformity: per region (neck, arms, legs) the median Lab of the generated skin is moved to the face's
    (lightness 85 %: a limb further from the light may stay a touch darker), as a smooth field (normalised Gaussian
    spread of the regional shifts) so hands follow their arm and no region edge shows. Only edited pixels (soft)
    that read as skin of THEIR region (hue near the region's own median) move: the garment and the head do not."""
    from scipy.ndimage import gaussian_filter
    import qa_v5 as Q
    H, W = img.shape[:2]
    lab = P.to_lab(img[..., :3])
    al = img[..., 3] > 200
    C = np.hypot(lab[..., 1], lab[..., 2])
    cand = al & (soft > 0.3) & (lab[..., 0] > 15) & (C > 8)
    # the correction fades in over 50 rows ending at chin+10 (a hard row cut drew a horizontal edge on the neck)
    # (busts, ramp_rows=50; full figures keep the hard start at chin+10, which their seam QA was measured with)
    start = chin_y + 10 - ramp_rows
    ramp = np.clip((np.arange(H) - start) / max(ramp_rows, 1), 0, 1)[:, None].astype(np.float32)
    if not ramp_rows:
        ramp = np.ones((H, 1), np.float32)
    cand[:max(0, int(start))] = False
    if garment is not None:
        cand &= ~garment
    regions = Q.regions_of(A, H, W)
    for k in skip:
        regions.pop(k, None)
    num = np.zeros((H, W, 3), np.float32)
    den = np.zeros((H, W), np.float32)
    shifts = {}
    for k, reg in regions.items():
        r = reg & cand
        if r.sum() < 300:
            continue
        med = np.median(lab[r], 0)
        own = r & (np.hypot(lab[..., 1] - med[1], lab[..., 2] - med[2]) < 16) & (np.abs(lab[..., 0] - med[0]) < 30)
        if own.sum() < 300:
            continue
        med = np.median(lab[own], 0)
        sh = (ref - med) * np.array([0.85, 1.0, 1.0])
        shifts[k] = [round(float(v), 2) for v in sh]
        num += own[..., None] * sh
        den += own
    if not shifts:
        return img, shifts
    sig = 0.02 * (A["ground"][1] - A["top"][1])
    field = np.stack([gaussian_filter(num[..., i], sig) for i in range(3)], -1) / np.maximum(gaussian_filter(den, sig), 1e-4)[..., None]
    # which pixels move: skin-like relative to the local corrected colour, inside the edit
    tgt = lab + field
    # V6: a smooth weight of the hue distance (full below 14, none above 24) instead of the hard "< 18" cut: the cut
    # ran across shaded thighs and knees and left a lightness step under the shorts and dark knee patches unmoved
    dist = np.hypot(tgt[..., 1] - ref[1], tgt[..., 2] - ref[2])
    skinlike = cand * np.clip((24 - dist) / 10, 0, 1)
    w = (gaussian_filter(skinlike.astype(np.float32), 1.5) * np.clip(soft, 0, 1) * ramp)[..., None]
    out = img.copy()
    out[..., :3] = img[..., :3] * (1 - w) + P.from_lab(tgt) * w
    return out, shifts


def smooth_seam(img, base, soft, chin_y, reach=140):
    """Head–body join: the kept master area is a box, so the blend weight jumped from 0 to ~0.8 within 20 px at the
    jaw sides and under the chin (a visible rectangle). Re-blend with a weight that is never above the original one
    (so no pixel the model did not paint is needed) and rises smoothly:
        out = base + (s2 / soft) · (img − base),  s2 = min(soft, blur(minfilter(soft)))
    Pixels with soft == 0 (the identity core and the rest of the head) are bit-identical."""
    from scipy.ndimage import gaussian_filter, minimum_filter
    H = img.shape[0]
    s2 = np.minimum(soft, gaussian_filter(minimum_filter(soft, 15), 9))
    band = np.zeros(H, bool)
    band[max(0, int(chin_y) - reach):min(H, int(chin_y) + 60)] = True
    sel = band[:, None] & (soft > 1e-3) & (base[..., 3] > 0)
    k = np.where(sel, s2 / np.maximum(soft, 1e-3), 1.0)[..., None]
    out = img.copy()
    out[..., :3] = base[..., :3] + k * (img[..., :3] - base[..., :3])
    return out


def fade_cut(img, gen, base_a, soft, chin_y, span=50):
    """Wide bust: the master is cut flat at chin+10; just above the cut it still weighs in the blend, below it the
    model's pixels alone show, so a horizontal edge crosses the neck. Over `span` rows above the cut the result is
    moved gradually to the model's own pixels (colour-aligned per column to the composite just below the cut). Only
    pixels the model painted (soft > 0) change; the identity core (soft == 0) is untouched."""
    from scipy.ndimage import gaussian_filter1d
    H, W = base_a.shape
    below = np.where(base_a[int(chin_y):].any(1))[0]
    cut = int(chin_y) + (int(below.max()) + 1 if below.size else 10)
    r0 = max(0, cut - span)
    win = slice(cut + 2, min(H, cut + 26))
    ok = img[win, :, 3] > 200
    d = (img[win, :, :3] - gen[win]) * ok[..., None]
    n = ok.sum(0)
    off = np.where(n[:, None] > 3, d.sum(0) / np.maximum(n, 1)[:, None], 0.0)
    w = gaussian_filter1d((n > 3).astype(np.float32), 15)
    off = gaussian_filter1d(off, 15, axis=0) / np.maximum(w, 1e-3)[:, None]
    g2 = gen + off[None]
    t = np.clip((np.arange(H) - r0) / max(cut - r0, 1), 0, 1)[:, None]
    sel = (soft > 1e-3) & (base_a > 0) & (np.arange(H)[:, None] >= r0) & (np.arange(H)[:, None] < cut)
    out = img.copy()
    k = (t * sel)[..., None]
    out[..., :3] = img[..., :3] + k * (g2 - img[..., :3])
    return out


def clean_fringe(img, chin_y, reach=4, solid=255, base_alpha=None, strokes=False):
    """Edge clean-up below the chin: semi-transparent specks more than `reach` px from the solid figure (the grey
    key's noise: a light halo of dots on a dark app background) become transparent. Inside that reach the alpha
    ramp is kept (the anti-aliased edge)."""
    from scipy.ndimage import distance_transform_edt, label
    a = img[..., 3]
    dist = distance_transform_edt(a < 250)
    drop = (a < 200) & (dist > reach)
    if base_alpha is None:
        drop[:int(chin_y) + 20] = False
    else:  # anywhere the model painted (the master had nothing there): under the jaw too, never the master's hair
        drop &= base_alpha == 0
    out = img.copy()
    out[drop, 3] = 0
    # the master is stored at alpha 251, the generated body at 255: the pasted head and jaw showed as a box with a
    # line under the chin. The body takes the master's own solid level (`solid`); the head's pixels are unchanged.
    out[a >= 245, 3] = solid
    # backdrop kept as figure at the edge: within 12 px of the transparent area, grey pixels of the generation's
    # own backdrop (128 grey, low chroma) are dropped, at any alpha (the grey fringe on the arms of the V5 batch)
    edge = distance_transform_edt(out[..., 3] > 0) <= 12
    rgb = img[..., :3]
    grey = (rgb.min(-1) > 98) & (rgb.max(-1) < 240) & ((rgb.max(-1) - rgb.min(-1)) < 10)
    cand = grey & (out[..., 3] > 0)
    if base_alpha is not None:
        cand &= base_alpha == 0
    else:
        cand[:int(chin_y) + 20] = False
    # a grey patch is backdrop when it touches the edge band or is large (the arm–torso gap, enclosed); small
    # isolated grey specks inside the figure (nail highlights) stay
    lab_, n_ = label(cand)
    sizes = np.bincount(lab_.ravel())
    touch = np.unique(lab_[cand & edge])
    keep = np.zeros(n_ + 1, bool)
    keep[touch] = True
    keep[sizes >= 150] = True
    keep[0] = False
    bd = keep[lab_]
    out[bd, 3] = 0
    # thin semi-transparent strokes outside the master (V5 busts: the model traces the init's neck contour as a
    # 2–4 px brown line on the backdrop): what a 7×7 opening removes, if not opaque, is dropped
    from scipy.ndimage import binary_opening
    fig = out[..., 3] > 40
    thin = fig & ~binary_opening(fig, np.ones((7, 7), bool)) & (out[..., 3] < 220)
    if strokes:  # busts (no fingers in frame): opaque strokes up to 8 px wide go too, but only next to the master
        # (the traced neck contour); V5 applied it everywhere and nibbled the shoulder edges into a jagged line
        near = np.ones_like(fig) if base_alpha is None else distance_transform_edt(base_alpha == 0) <= 60
        thin |= fig & ~binary_opening(fig, np.ones((9, 9), bool)) & near
    if base_alpha is not None:
        thin &= base_alpha == 0
    else:
        thin[:int(chin_y) + 20] = False
    out[thin, 3] = 0
    return out, int((drop & (a > 0)).sum() + bd.sum() + thin.sum())


def chroma_to_model(img, soft, ref, model, chin_y, keep=CHROMA_KEEP):
    """V6 skin colour: generated skin pixels keep their lightness (light, shadow, texture) but their chroma is pulled
    towards the master's own light→shadow line a*(L), b*(L) (qa_v6.skin_model): the orange-red male bust necks and
    the yellow/green leg patches lie off that line. `keep` of the residual stays, so the skin is not flattened.
    Only pixels the model painted (soft) and that read as skin move; the head (soft == 0) is bit-identical.
    Note: qa_v6.blotch_v6 measures against the same line, so on corrected images the visual review is the judge."""
    from scipy.ndimage import gaussian_filter
    lab = P.to_lab(img[..., :3])
    fam = HY.skin_family(lab, ref) & (img[..., 3] > 200) & (soft > 1e-3)
    fam[:int(chin_y) - 60] = False
    L = lab[..., 0]
    pa = model["a"][0] * L + model["a"][1]
    pb = model["b"][0] * L + model["b"][1]
    lab2 = lab.copy()
    lab2[..., 1] = pa + keep * (lab[..., 1] - pa)
    lab2[..., 2] = pb + keep * (lab[..., 2] - pb)
    w = (np.clip(gaussian_filter(fam.astype(np.float32), 2.0), 0, 1) * np.clip(soft, 0, 1))[..., None]
    out = img.copy()
    out[..., :3] = img[..., :3] * (1 - w) + P.from_lab(lab2) * w
    return out, int(fam.sum())


def garment_marks(img, garment, chin_y):
    """V6: light marks on the black outfit (a white hem tag on two male tees, a logo on the female shorts, specks on a
    collar): light (L* > 45), neutral (chroma < 14) pixels inside the garment, at least 4 px from the figure edge,
    in components of 6–4000 px, are filled from the surrounding black (OpenCV Telea inpainting, radius 6)."""
    import cv2
    from scipy.ndimage import binary_dilation, distance_transform_edt, label
    lab = P.to_lab(img[..., :3])
    C = np.hypot(lab[..., 1], lab[..., 2])
    inner = distance_transform_edt(img[..., 3] > 200) > 4
    g = binary_dilation(garment, iterations=6) & inner
    g[:int(chin_y) + 20] = False
    cand = g & (lab[..., 0] > 45) & (C < 14)
    lb, n = label(cand)
    if not n:
        return img, 0
    sizes = np.bincount(lb.ravel())
    ok = (sizes >= 6) & (sizes <= 4000)
    ok[0] = False
    # only marks ON black: the 4-px ring around the component is mostly dark (a nail or a knuckle highlight next to
    # the shorts has skin around it, not black)
    from scipy.ndimage import find_objects
    for i, sl in enumerate(find_objects(lb), 1):
        if not ok[i]:
            continue
        sl2 = tuple(slice(max(0, s_.start - 6), s_.stop + 6) for s_ in sl)
        c = lb[sl2] == i
        ring = binary_dilation(c, iterations=4) & ~c
        ok[i] = bool((lab[sl2][..., 0][ring] < 25).mean() > 0.8)
    m = binary_dilation(ok[lb], iterations=3)
    if not m.any():
        return img, 0
    rgb = img[..., :3].round().clip(0, 255).astype(np.uint8)
    fixed = cv2.inpaint(rgb, m.astype(np.uint8) * 255, 6, cv2.INPAINT_TELEA).astype(np.float32)
    out = img.copy()
    out[m, :3] = fixed[m]
    return out, int(m.sum())


def slim_to_guide(img, guide, x_axis, y0, lo=0.85, sigma=25, ramp=60):
    """V6: horizontal narrowing of the body towards its own MPFB2 guide, row by row, about the head axis x_axis.
    Rows above y0 (head and the master's neck) are bit-identical. Per row: f = guide width / image width, clipped to
    [lo, 1] (it never widens), smoothed over rows (Gaussian sigma) and faded in over `ramp` rows below y0; the row is
    resampled with x' = x_axis + (x − x_axis) / f (linear interpolation, all four channels)."""
    from scipy.ndimage import gaussian_filter1d, map_coordinates
    H, W = img.shape[:2]
    al = img[..., 3] > 128
    wi = al.sum(1).astype(np.float32)
    wg = guide.sum(1).astype(np.float32)
    f = np.where((wi > 20) & (wg > 20), wg / np.maximum(wi, 1), 1.0)
    f = np.clip(f, lo, 1.0)
    f = gaussian_filter1d(f, sigma)
    t = np.clip((np.arange(H) - y0) / ramp, 0, 1)
    f = 1 - t * (1 - f)
    f[:int(y0)] = 1.0
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xs = x_axis + (xx - x_axis) / f[:, None]
    out = img.copy()
    rows = slice(int(y0), H)
    for c in range(4):
        out[rows, :, c] = map_coordinates(img[..., c], [yy[rows], xs[rows]], order=1, mode="constant", cval=0)
    return out, {"y0": int(y0), "fMin": round(float(f.min()), 3), "fMean": round(float(f[int(y0):].mean()), 3),
                 "f": f, "xAxis": float(x_axis)}


def head_outline(img, base_alpha, chin_y):
    """V6: above the chin the figure's outline is the master's own. The model paints a ring just outside the head in
    the mask margin (a pale arc over the hair, patches at the temples, already in V5) that the grey key kept as
    semi-transparent; rows above the chin keep alpha only where the master has it."""
    out = img.copy()
    c = int(chin_y)
    top = out[:c, :, 3]
    top[base_alpha[:c] == 0] = 0
    return out, int(((img[:c, :, 3] > 0) & (base_alpha[:c] == 0)).sum())


def tattoo_clean(img, mask, x_axis, sigma=6.0):
    """V6 (attempt 3; the SDXL retouch and an 11-px grey closing both left the tattoo visible): inside `mask` the arm
    keeps only its low frequencies (Gaussian sigma px: tone and shading) and takes its fine skin texture from the
    other arm, mirrored about the head axis x_axis. Where the mirrored pixel is not skin, the texture is left out."""
    from scipy.ndimage import gaussian_filter, map_coordinates
    H, W = img.shape[:2]
    rgb = img[..., :3]
    low = np.stack([gaussian_filter(rgb[..., i], sigma) for i in range(3)], -1)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    mir = np.stack([map_coordinates(rgb[..., i], [yy, 2 * x_axis - xx], order=1, mode="nearest") for i in range(3)], -1)
    mir_a = map_coordinates(img[..., 3], [yy, 2 * x_axis - xx], order=0, mode="constant", cval=0)
    detail = mir - np.stack([gaussian_filter(mir[..., i], sigma) for i in range(3)], -1)
    lab_m = P.to_lab(mir)
    ok = (mir_a > 200) & (lab_m[..., 0] > 20) & (np.hypot(lab_m[..., 1], lab_m[..., 2]) > 8)
    detail *= ok[..., None]
    w = np.clip(gaussian_filter(mask.astype(np.float32), 2.0), 0, 1)[..., None] * (img[..., 3:] > 200)
    out = img.copy()
    out[..., :3] = rgb * (1 - w) + (low + detail) * w
    return out, int((w[..., 0] > 0.5).sum())


def match_below_cut(img, base_alpha, soft, decay=40.0, band=6):
    """V6: the generated neck under the master's cut takes the master's tone at the join: per column, offset =
    median(master rows cut−band..cut−1) − median(generated rows cut+1..cut+band) (Lab, smoothed across columns),
    added below the cut with weight exp(−(y − cut) / decay) on pixels the model painted. Master pixels (and so the
    identity core) are not changed."""
    from scipy.ndimage import gaussian_filter1d
    rows = np.where(base_alpha.any(1))[0]
    if not rows.size:
        return img, None
    cut = int(rows.max())
    H, W = base_alpha.shape
    lab = P.to_lab(img[..., :3])
    up = lab[cut - band:cut]
    dn = lab[cut + 1:cut + 1 + band]
    okm = (img[cut - band:cut, :, 3] > 240) & (base_alpha[cut - band:cut] > 0)
    okg = img[cut + 1:cut + 1 + band, :, 3] > 240
    off = np.zeros((W, 3), np.float32)
    n = np.zeros(W, np.float32)
    for x in range(W):
        a, b = okm[:, x], okg[:, x]
        if a.sum() >= 2 and b.sum() >= 2:
            off[x] = np.median(up[a, x], 0) - np.median(dn[b, x], 0)
            n[x] = 1
    if n.sum() < 10:
        return img, None
    wsum = gaussian_filter1d(n, 12)
    off = gaussian_filter1d(off * n[:, None], 12, axis=0) / np.maximum(wsum, 1e-3)[:, None]
    off[wsum < 0.05] = 0
    yy = np.arange(H)[:, None]
    k = np.where(yy > cut, np.exp(-(yy - cut) / decay), 0.0).astype(np.float32) * (soft > 1e-3) * (base_alpha == 0)
    lab2 = lab + k[..., None] * off[None]
    out = img.copy()
    out[..., :3] = P.from_lab(lab2)
    return out, [round(float(v), 2) for v in np.median(off[n > 0], 0)]


def level_legs(img, garment, ankle_y, hip_y, soft, keep=0.6):
    """V6: legs below the shorts. The mid-scale lightness variation (Gaussian 25 px minus Gaussian 60 px of L*) is
    reduced to `keep`: a pale band under the hem and dark knee patches are mid-scale; the overall shading (> 60 px)
    and the fine texture (< 25 px) stay. Only skin the model painted, below the garment. keep 0.3 pushed skinDE
    over the fail line on the curvy and full women (6.1–6.5); 0.6 keeps them under it (5.2–5.6)."""
    from scipy.ndimage import binary_dilation, gaussian_filter
    lab = P.to_lab(img[..., :3])
    C = np.hypot(lab[..., 1], lab[..., 2])
    leg = (img[..., 3] > 240) & (soft > 1e-3) & (lab[..., 0] > 12) & (C > 6) & ~binary_dilation(garment, iterations=4)
    leg[:int(hip_y)] = False
    leg[int(ankle_y):] = False
    if leg.sum() < 1000:
        return img, 0
    L = np.where(leg, lab[..., 0], 0).astype(np.float32)
    m = leg.astype(np.float32)
    def nb(s):
        return gaussian_filter(L, s) / np.maximum(gaussian_filter(m, s), 1e-3)
    mid = nb(25) - nb(60)
    w = np.clip(gaussian_filter(m, 3), 0, 1) * leg
    lab2 = lab.copy()
    lab2[..., 0] = lab[..., 0] - (1 - keep) * mid * w
    out = img.copy()
    out[..., :3] = P.from_lab(lab2)
    return out, int(leg.sum())


def neck_from_gen(img, gen, base_alpha, soft, chin_xy, side_rise=28, ramp=8, half_chin=0.18):
    """V6 (alternative to the colour fixes, which left a step): under the chin the master's box (a straight bottom
    edge and vertical sides beside the jaw) is replaced by the model's own neck from gen/, which is continuous
    there. The gen pixels get the Lab offset between the finished neck just below the cut and the same pixels in
    gen. Centre columns switch to gen from the chin row; columns beside the chin from side_rise px higher (the jaw
    rises toward the ears). The face above stays the master."""
    from scipy.ndimage import gaussian_filter
    rows = np.where(base_alpha.any(1))[0]
    if not rows.size:
        return img, 0
    cut = int(rows.max())
    cx, cy = float(chin_xy[0]), float(chin_xy[1])
    cols = np.where(base_alpha.any(0))[0]
    hw = half_chin * (cols.max() - cols.min())
    H, W = base_alpha.shape
    ref = np.zeros((H, W), bool)
    ref[cut + 2:cut + 40] = True
    ref &= (soft > 0.5) & (img[..., 3] > 240) & (base_alpha == 0)
    if ref.sum() < 200:
        return img, 0
    labo, labg = P.to_lab(img[..., :3]), P.to_lab(gen[..., :3])
    off = np.median(labo[ref] - labg[ref], axis=0)
    xx = np.arange(W)[None, :]
    yy = np.arange(H)[:, None]
    side = np.clip((np.abs(xx - cx) - hw) / 12, 0, 1)
    start = cy - 2 - side * side_rise
    w = np.clip((yy - start) / ramp, 0, 1) * (yy <= cut + 2) * (base_alpha > 0)
    w = gaussian_filter(w.astype(np.float32), 1.5) * (img[..., 3] > 0)
    lab = labo * (1 - w[..., None]) + (labg + off) * w[..., None]
    out = img.copy()
    out[..., :3] = P.from_lab(lab)
    return out, {"px": int((w > 0.5).sum()), "offLab": [round(float(v), 2) for v in off]}


def keep_skin_median(img, before, soft, ref):
    """V6: the local neck and leg steps must not move the overall skin tone. The median Lab of the generated skin
    (the QA skinDE selection) is measured before and after them, and the difference is taken off the pixels those
    steps changed. Thresholds untouched: this only cancels the drift the local steps added (up to 0.4 dE on the
    women, enough to tip skinDE over 6)."""
    la, lb = P.to_lab(img[..., :3]), P.to_lab(before[..., :3])
    sel = P.skin_pixels(la, ref, (soft > 0.5) & (img[..., 3] > 250))
    if sel.sum() < 500:
        return img, None
    dm = np.median(la[sel], 0) - np.median(lb[sel], 0)
    changed = (np.abs(img[..., :3] - before[..., :3]).max(-1) > 0.5) & (img[..., 3] > 0)
    la[changed] -= dm
    out = img.copy()
    out[..., :3] = P.from_lab(la)
    return out, [round(float(v), 2) for v in dm]


def jaw_specks(img, base_alpha, above=90, below=12):
    """V6: grey, unsaturated specks left beside the jaw (remnants of the master's box edge; seen on a light
    background on the women) are made transparent: in the rows cut-90 .. cut+12, pixels with chroma < 10 and
    L* > 30 (not skin, not the black tee, not dark hair)."""
    from scipy.ndimage import binary_dilation
    rows = np.where(base_alpha.any(1))[0]
    if not rows.size:
        return img, 0
    cut = int(rows.max())
    lab = P.to_lab(img[..., :3])
    C = np.hypot(lab[..., 1], lab[..., 2])
    band = np.zeros(base_alpha.shape, bool)
    band[max(0, cut - above):cut + below] = True
    grey = band & (img[..., 3] > 0) & (C < 10) & (lab[..., 0] > 30)
    drop = binary_dilation(grey, iterations=1) & band & (C < 14)
    out = img.copy()
    out[..., 3][drop] = 0
    return out, int(drop.sum())


def heal_seam_row(img, base_alpha, soft, half=3):
    """V6: a 1–2 px line along the master's bottom edge on the neck (seamLine on the very-slim man): the rows
    cut ± half, where the figure is opaque and the model painted (soft > 0), are filled from the rows above and
    below (OpenCV Telea inpainting, radius 5). The identity core (soft == 0) is untouched."""
    import cv2
    rows = np.where(base_alpha.any(1))[0]
    if not rows.size:
        return img, 0
    cut = int(rows.max())
    m = np.zeros(base_alpha.shape, bool)
    m[cut - half:cut + half + 1] = True
    m &= (img[..., 3] > 200) & (soft > 1e-3)
    if not m.any():
        return img, 0
    rgb = img[..., :3].round().clip(0, 255).astype(np.uint8)
    fixed = cv2.inpaint(rgb, m.astype(np.uint8) * 255, 5, cv2.INPAINT_TELEA).astype(np.float32)
    out = img.copy()
    out[m, :3] = fixed[m]
    return out, int(m.sum())


def gen_marks(gen, garment, chin_y):
    """V6: light marks on the black outfit IN THE GENERATED IMAGE, before the grey key (a grey hem tag at the backdrop's
    lightness was keyed out as a hole): components of light neutral pixels (L* > 35, chroma < 14) of 8–1500 px,
    at least 90 % inside the guide garment grown by 10 px, whose 4-px ring is at least 80 % black (L* < 25). The
    backdrop is one large region and its ring is not black, so it never qualifies. Filled by Telea inpainting."""
    import cv2
    from scipy.ndimage import binary_dilation, find_objects, label
    lab = P.to_lab(gen)
    C = np.hypot(lab[..., 1], lab[..., 2])
    cand = (lab[..., 0] > 35) & (C < 14)
    cand[:int(chin_y) + 20] = False
    gd = binary_dilation(garment, iterations=10)
    lb, n = label(cand)
    keep = np.zeros(n + 1, bool)
    for i, sl in enumerate(find_objects(lb), 1):
        if sl is None:
            continue
        sl2 = tuple(slice(max(0, s_.start - 6), s_.stop + 6) for s_ in sl)
        c = lb[sl2] == i
        k = int(c.sum())
        if not 8 <= k <= 1500 or gd[sl2][c].mean() < 0.9:
            continue
        ring = binary_dilation(c, iterations=4) & ~c
        keep[i] = bool((lab[sl2][..., 0][ring] < 25).mean() > 0.8)
    m = binary_dilation(keep[lb], iterations=2)
    if not m.any():
        return gen, 0
    fixed = cv2.inpaint(gen.round().clip(0, 255).astype(np.uint8), m.astype(np.uint8) * 255, 6, cv2.INPAINT_TELEA)
    out = gen.copy()
    out[m] = fixed[m].astype(np.float32)
    return out, int(m.sum())


def warp_points(A, f, x_axis):
    """Anchors moved by slim_to_guide: x' = x_axis + (x − x_axis) · f(y)."""
    out = {}
    for k, v in A.items():
        if isinstance(v, (list, tuple)) and len(v) == 2:
            y = int(np.clip(round(v[1]), 0, len(f) - 1))
            out[k] = [x_axis + (v[0] - x_axis) * float(f[y]), v[1]]
        else:
            out[k] = v
    return out


def warp_mask(m, f, x_axis):
    from scipy.ndimage import map_coordinates
    H, W = m.shape
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    return map_coordinates(m.astype(np.float32), [yy, x_axis + (xx - x_axis) / f[:, None]], order=0) > 0.5


def chest_cut(img, y=BUST_CHEST_Y, ramp=3):
    """V6 bust framing: every bust ends at the same chest line (forearms and hands, crossed in 3 of 16 busts even
    with a new seed and the negative prompt, are below it). Canvas size and head position are unchanged."""
    out = img.copy()
    r = np.clip((y - np.arange(img.shape[0])) / ramp, 0, 1).astype(np.float32)
    out[..., 3] = img[..., 3] * r[:, None]
    return out


def normalise_garment(img, garment, chin_y):
    """One black for all builds: the garment pixels (inside the guide's garment layout, dark and grey) get their
    lightness scaled so their median is GARMENT_L; folds and highlights keep their relative contrast."""
    from scipy.ndimage import binary_dilation, gaussian_filter
    lab = P.to_lab(img[..., :3])
    C = np.hypot(lab[..., 1], lab[..., 2])
    g = binary_dilation(garment, iterations=12) & (img[..., 3] > 200) & (lab[..., 0] < 45) & (C < 12)
    g[:int(chin_y) + 10] = False
    if g.sum() < 1000:
        return img, None
    med = float(np.median(lab[g, 0]))
    if med <= GARMENT_L + 2:
        return img, round(med, 1)
    w = np.clip(gaussian_filter(g.astype(np.float32), 1.5), 0, 1)[..., None]
    lab2 = lab.copy()
    lab2[..., 0] = lab[..., 0] * (GARMENT_L / med)
    lab2[..., 1:] = lab[..., 1:] * (GARMENT_L / med)  # chroma scaled with lightness: a darker black stays neutral
    out = img.copy()
    out[..., :3] = img[..., :3] * (1 - w) + P.from_lab(lab2) * w
    return out, round(med, 1)


def decontaminate(img, chin_y):
    """Edge colour decontamination below the chin: a semi-transparent pixel takes the colour of the nearest opaque
    figure pixel (the grey key leaves backdrop-light colour in the fringe: a light halo on a dark app background).
    Alpha is unchanged; the head (master pixels) is untouched."""
    from scipy.ndimage import distance_transform_edt
    a = img[..., 3]
    solid = a >= 250
    _, (iy, ix) = distance_transform_edt(~solid, return_indices=True)
    fix = (a > 0) & (a < 250)
    fix[:int(chin_y) + 20] = False
    out = img.copy()
    out[fix, :3] = img[iy[fix], ix[fix], :3]
    return out


def wide_bust_setup(job, src, an, gd):
    """V5 bust on the 1536×1536 canvas. V4's bust setup aligned the MPFB2 guide to the master's alpha, and the padded
    master's body ends in a straight cut at the old 1024 edges: every build came out ~1030 px wide whatever its guide
    (846–1396 px). Here the master keeps only the head (alpha cleared below the chin), so the guide's own silhouette
    drives the body; the jaw-hugging mask is unchanged. The tee layout: the master's collar line per column (held
    flat past the old canvas edge), down to the guide silhouette; sleeves end at 45 % shoulder→elbow, bare arm below."""
    import qa_v5 as Q
    g, b = job["g"], job["build"]
    dp, mp, jp = V3.guide_paths(gd, g, b, "bust")
    A = json.load(open(jp))["bust"]["anchors_px"]
    gmask = np.asarray(Image.open(mp).convert("L"))
    depth = HY.load_depth(dp)
    chin = an["chin"][1]
    g0 = V3.garment_layout_bust(src, an)
    a = src.copy()
    a[int(chin) + 10:, :, 3] = 0
    aligned, iou = HY.align_guide(depth, gmask, a[..., 3], y_from=int(chin - 80), y_blend=120)
    mask = V3.jaw_mask(a, an, aligned)
    H, W = a.shape[:2]
    cols = np.where(g0.any(0))[0]
    top = np.full(W, np.nan, np.float32)
    top[cols] = [np.argmax(g0[:, x]) for x in cols]
    ok = ~np.isnan(top)
    top = np.interp(np.arange(W), np.where(ok)[0], top[ok]) if ok.any() else np.full(W, chin + 120.0)
    # outside the neckline the tee starts at the body's own top edge (the shoulders): MPFB silhouette
    body = aligned > 0.04
    gtop = np.where(body.any(0), np.argmax(body, 0), H).astype(np.float32)
    half = 0.22 * abs(A["shoulderL"][0] - A["shoulderR"][0])
    xs = np.arange(W)
    neckline = np.abs(xs - an["chin"][0]) < half
    top = np.where(neckline, top, np.maximum(gtop, chin + 40))
    yy = np.arange(H)[:, None]
    garment = body & (yy >= top[None, :])
    arm = np.zeros((H, W), bool)
    for side in ("L", "R"):
        s0, e0 = np.array(A["shoulder" + side], float), np.array(A["elbow" + side], float)
        for t in np.linspace(0.45, 1.0, 12):
            arm |= Q._disc(H, W, s0 + t * (e0 - s0), 0.055 * W)
    garment &= ~arm
    wide_bust_setup.garment = garment
    return a, aligned, mask, {"guideIoU": iou, "wideBust": "V5 head-only alignment"}


class PilotV5(V4.PilotV4):
    def __init__(self, work, guides, steps=25, cache=None, only=None, log=print, pose_scale=0.6, pose_end=0.8,
                 seed_off=3):
        super().__init__(work, guides, steps, cache, None, log)
        self.jobs = [j for j in jobs(seed_off) if not only or j["name"] in only]
        self.pose_scale, self.pose_end = pose_scale, pose_end

    def setup(self, job):
        if job.get("wide"):
            src, an = self.master_of(job)
            return wide_bust_setup(job, src, an, self.guides) + (src, an)
        return super().setup(job)

    def garment_of(self, job):
        if job.get("wide"):
            return wide_bust_setup.garment
        g = (V3.bust_setup if job["view"] == "bust" else V3.full_setup).garment
        sf = self._slimf(job)
        return warp_mask(g, *sf) if sf else g

    def fingerprint(self, job):
        return hashlib.sha256(json.dumps([job, self.steps, V3.VERSION, LG.SDXL_REVISION, HY.CN_MODELS["pose"],
                                          self.pose_scale, self.pose_end, NEGATIVE], sort_keys=True).encode()).hexdigest()[:16]

    def adopt(self, other_work, name, note):
        """Reuse an image already generated in another work dir (same guide, seed and pose settings, earlier prompt
        wording) instead of generating it again; the params record where it came from."""
        import shutil
        o = json.load(open(os.path.join(other_work, "state.json")))
        for f in os.listdir(os.path.join(other_work, "gen")):
            if f.startswith(name + "_") or f == name + ".png":
                shutil.copy(os.path.join(other_work, "gen", f), os.path.join(self.work, "gen", f))
        job = next(j for j in self.jobs if j["name"] == name)
        self.state["params"][name] = {**o["params"][name], "adoptedFrom": other_work, "adoptNote": note}
        self.state["done"][name + ":gen"] = self.fingerprint(job)
        self.state["done"].pop(name + ":fin", None)
        self.save()

    def generate(self):
        for job in self.jobs:
            fp = self.fingerprint(job)
            key = job["name"] + ":gen"
            if self.state["done"].get(key) == fp:
                continue
            t = time.time()
            a, depth, mask, geo, src, an = self.setup(job)
            H, W = depth.shape
            dp, mp, jp = V3.guide_paths(self.guides, job["g"], job["build"], job["view"])
            info = json.load(open(jp))
            view_an = info[job["view"]]["anchors_px"]
            pose = pose_image(geo, view_an, W, H) if job["view"] == "full" else None
            kw = {"window": 0, "size": tuple(job["size"])} if "size" in job else \
                ({"window": 0, "size": (768, 1536)} if job["view"] == "full" else {})
            garment = self.garment_of(job)
            init = V3.body_init(a, mask, depth, src, an, garment=garment)
            if job["view"] == "bust":  # the arms are cut by the frame: no pose to hold, plain inpainting (V4)
                res, soft = V3.inpaint_plain(init, mask, job["prompt"], self.steps, job["seed"], self.cache,
                                             strength=job.get("strength", 0.99), negative=NEGATIVE + ", folded arms", **kw)
            else:
                res, soft = HY.inpaint_cn(init, mask, pose, job["prompt"], strength=job.get("strength", 0.99),
                                          steps=self.steps, seed=job["seed"], cache=self.cache, which="pose",
                                          cn_scale=self.pose_scale, cn_end=self.pose_end,
                                          negative=NEGATIVE + job.get("neg_extra", ""), **kw)
            base = os.path.join(self.work, "gen", job["name"])
            P.atomic_save(Image.fromarray(res.round().clip(0, 255).astype(np.uint8)), base + ".png")
            np.save(base + "_soft.npy", (soft * 255).astype(np.uint8))
            np.save(base + "_base.npy", a.round().clip(0, 255).astype(np.uint8))
            Image.fromarray(LG.on_grey(init).round().clip(0, 255).astype(np.uint8)).save(base + "_init.jpg", quality=85)
            Image.fromarray((np.clip(depth, 0, 1) * 255).astype(np.uint8)).save(base + "_guide.png")
            if pose is not None:
                Image.fromarray(pose).save(base + "_pose.png")
            self.state["params"][job["name"]] = {**job, **geo, "steps": self.steps, "model": LG.SDXL_INPAINT,
                                                 "revision": LG.SDXL_REVISION, "controlnet": HY.CN_MODELS["pose"][0],
                                                 "controlnetRevision": HY.CN_MODELS["pose"][1],
                                                 "poseScale": self.pose_scale, "poseEnd": self.pose_end,
                                                 "negative": NEGATIVE, "seconds": round(time.time() - t, 1)}
            self.state["done"][key] = fp
            self.state["done"].pop(job["name"] + ":fin", None)
            self.save()
            self.log(f"{job['name']}: {time.time() - t:.0f}s")


    def finish(self, birefnet=False):
        for job in self.jobs:  # V6: the V3 colour step changed (SOFT_SKIN_WEIGHT): finish again from gen/
            if self.state["done"].get(job["name"] + ":fin") == V3.FINISH_VERSION and \
                    self.state["done"].get(job["name"] + ":fin3w") != "soft":
                self.state["done"].pop(job["name"] + ":fin")
                self.state["done"].pop(job["name"] + ":skin", None)
        super().finish(birefnet=False)
        for job in self.jobs:
            if self.state["done"].get(job["name"] + ":fin") == V3.FINISH_VERSION:
                self.state["done"][job["name"] + ":fin3w"] = "soft"
        os.makedirs(os.path.join(self.work, "rgba_raw"), exist_ok=True)
        for job in self.jobs:
            fin = self.state["done"].get(job["name"] + ":fin")
            key = job["name"] + ":skin"
            p = os.path.join(self.work, "rgba", job["name"] + ".png")
            if fin is None or self.state["done"].get(key) == [fin, SKIN_VERSION] or not os.path.exists(p):
                continue
            raw = os.path.join(self.work, "rgba_raw", job["name"] + ".png")
            if self.state["done"].get(key, [None])[0] != fin or not os.path.exists(raw):
                os.replace(p, raw)
            img = np.asarray(Image.open(raw).convert("RGBA")).astype(np.float32)
            base = os.path.join(self.work, "gen", job["name"])
            soft = np.load(base + "_soft.npy").astype(np.float32) / 255
            a, depth, mask, geo, src, an = self.setup(job)
            garment = self.garment_of(job)
            A = self.view_anchors(job)
            ref, _ = P.reference_skin(src, an)
            chin = geo["anchors"]["chin"][1] if "anchors" in geo else an["chin"][1]
            gar = garment if job["view"] == "full" else None
            if job.get("wide"):
                g = np.asarray(Image.open(base + ".png").convert("RGB")).astype(np.float32)
                img = fade_cut(img, g, a[..., 3], soft, chin)
            img = smooth_seam(img, a, soft, chin)
            # regions: neck, arms, legs; a region whose QA colour distance gets worse is left as generated
            out, shifts = skin_match(img, soft, A, ref, chin, gar, skip=(), ramp_rows=50 if job.get("wide") else 0)
            if job["view"] == "full":
                import qa_v5 as Q
                m0, m1 = Q.checks(img, A, ref, gar, chin), Q.checks(out, A, ref, gar, chin)
                worse = tuple(k for k in ("neck", "arms", "legs")
                              if m1.get("regionDE_" + k) is not None and m0.get("regionDE_" + k) is not None
                              and m1["regionDE_" + k] > m0["regionDE_" + k])
                if worse:
                    out, shifts = skin_match(img, soft, A, ref, chin, gar, skip=worse)
                    shifts["skipped"] = list(worse)
                out, garL = normalise_garment(out, garment, chin)
                shifts["garmentMedianL"] = garL
            out, shifts["garmentMarksPx"] = garment_marks(out, garment, chin)
            import qa_v6 as Q6
            if job["g"] not in getattr(self, "_skin_models", {}):
                self._skin_models = getattr(self, "_skin_models", {})
                self._skin_models[job["g"]] = Q6.skin_model(src.astype(np.float32), ref)
            if job["name"] in TATTOO_CLEAN:
                tm = self.arm_mask(job["name"], TATTOO_CLEAN[job["name"]], t0=-0.8, t1=0.95, r=0.3)
                x_ax = geo["anchors"]["chin"][0] if "anchors" in geo else an["chin"][0]
                out, shifts["tattooCleanPx"] = tattoo_clean(out, tm, float(x_ax))
            out, shifts["chromaPx"] = chroma_to_model(out, soft, ref, self._skin_models[job["g"]], chin)
            base_a = a[..., 3]
            lvl = int(np.median(base_a[base_a >= 245])) if (base_a >= 245).any() else 255
            out, specks = clean_fringe(out, chin, solid=lvl, base_alpha=base_a, strokes=bool(job.get("wide")))
            shifts["solidAlpha"] = lvl
            shifts["fringeSpecks"] = specks
            out = decontaminate(out, chin)
            out, shifts["headRingPx"] = head_outline(out, base_a, chin)
            pre_local = out.copy()
            if job["view"] == "full" and job["g"] == "f":  # the man's neck had no box step; on him it darkened the jaw shadow
                gimg = np.asarray(Image.open(base + ".png").convert("RGB")).astype(np.float32)
                chin_xy = geo["anchors"]["chin"] if "anchors" in geo else an["chin"]
                out, shifts["neckFromGen"] = neck_from_gen(out, gimg, base_a, soft, chin_xy)
            if job["view"] == "full":
                if job["g"] == "f":  # on the men it raised regionDE_neck past the fail line (6.3–7.3): reverted for them
                    out, shifts["neckMatch"] = match_below_cut(out, base_a, soft)
                out, shifts["seamRowPx"] = heal_seam_row(out, base_a, soft)
                A_ = self.view_anchors(job)
                hip = A_["pelvis"][1] if "pelvis" in A_ else A_["kneeL"][1] - 200
                ank = max(A_["ankleL"][1], A_["ankleR"][1]) if "ankleL" in A_ else out.shape[0]
                out, shifts["legLevelPx"] = level_legs(out, garment, ank, hip, soft)
                out, shifts["localMedianShift"] = keep_skin_median(out, pre_local, soft, ref)
                out, shifts["jawSpecksPx"] = jaw_specks(out, base_a)
            if job["name"] in SLIM_TO_GUIDE:
                gm = np.asarray(Image.open(base + "_guide.png").convert("L")) > 10
                below = np.where(base_a.any(1))[0]
                y0 = int(below.max()) + 10 if below.size else int(chin) + 60
                x_ax = geo["anchors"]["chin"][0] if "anchors" in geo else an["chin"][0]
                out, sg = slim_to_guide(out, gm, float(x_ax), y0)
                np.save(base + "_slimf.npy", np.append(sg.pop("f"), sg["xAxis"]).astype(np.float32))
                shifts["slimToGuide"] = sg
            if job.get("wide"):
                out = chest_cut(out)
                shifts["chestY"] = BUST_CHEST_Y
            P.atomic_save(Image.fromarray(out.round().clip(0, 255).astype(np.uint8), "RGBA"), p)
            self.state["params"][job["name"]]["skinShift"] = shifts
            self.state["done"][key] = [fin, SKIN_VERSION]
            self.save()
            self.log(f"skin {job['name']}: {shifts}")

    def sheets(self, qa):
        """V5 boards: per gender the 8 dressed full figures and the 8 busts (wide 1536 canvas), QA verdict on each."""
        from PIL import ImageDraw, ImageFont
        def font(n, bold=False):
            try:
                return ImageFont.truetype(f"/usr/share/fonts/truetype/dejavu/DejaVuSans{'-Bold' if bold else ''}.ttf", n)
            except OSError:
                return None
        for g in ("m", "f"):
            for kind, tw, title in (("full", 250, "8 corporature, figura intera 1024×2048, stesso abbigliamento, seme e prompt"),
                                    ("wbust", 340, "8 corporature, busto su tela 1536×1536 (testa invariata)")):
                tiles = []
                for b in BUILDS[g]:
                    n = f"{g}_{kind}_{b}"
                    pth = os.path.join(self.work, "rgba", n + ".png")
                    if not os.path.exists(pth):
                        continue
                    im = Image.open(pth).convert("RGBA")
                    bg = Image.new("RGBA", im.size, (236, 236, 236, 255))
                    bg.alpha_composite(im)
                    th = int(tw * im.size[1] / im.size[0])
                    t = Image.new("RGB", (tw, th + 56), (255, 255, 255))
                    t.paste(bg.convert("RGB").resize((tw, th), Image.LANCZOS), (0, 56))
                    d = ImageDraw.Draw(t)
                    q = qa.get(n, {})
                    col = {"pass": (20, 120, 40), "review": (170, 110, 0), "fail": (170, 20, 20)}.get(q.get("status"), (0, 0, 0))
                    d.text((6, 4), f"{b}", fill=(0, 0, 0), font=font(18, True))
                    d.text((6, 28), f"QA {q.get('status', '?')}", fill=col, font=font(15))
                    tiles.append(t)
                if not tiles:
                    continue
                w, h = tiles[0].size
                sheet = Image.new("RGB", (w * len(tiles), h + 48), (255, 255, 255))
                ImageDraw.Draw(sheet).text((8, 10), f"EVOLV V5 — {'uomo' if g == 'm' else 'donna'} — {title}", fill=(0, 0, 0), font=font(24, True))
                for i, t in enumerate(tiles):
                    sheet.paste(t, (i * w, 48))
                sheet.save(os.path.join(self.work, "sheets", f"{g}_{kind}.jpg"), quality=90)

    def retouch_wrists(self, detect=0.03, strength=0.8, seed_off=11):
        """V5 retouch: a watch or band the negative prompt did not prevent is painted out locally. Detection uses the
        QA measurement (qa_v5 accessory) with a LOWER trigger than the QA gate (0.03 vs review 0.06 / fail 0.12),
        so borderline bands are fixed too; the QA gate itself is unchanged and runs again on the result. The
        inpainting window is the 1024-row band around the wrist, the mask the lower forearm and hand only."""
        import qa_v5 as Q
        import torch
        from PIL import ImageFilter
        for job in self.jobs:
            if job["view"] != "full":
                continue
            p = os.path.join(self.work, "rgba", job["name"] + ".png")
            if not os.path.exists(p):
                continue
            img = np.asarray(Image.open(p).convert("RGBA")).astype(np.float32)
            a, depth, mask, geo, src, an = self.setup(job)
            garment = V3.full_setup.garment
            A = self.view_anchors(job)
            ref, _ = P.reference_skin(src, an)
            m = Q.checks(img, A, ref, garment, geo["anchors"]["chin"][1])
            sides = [s_ for s_ in ("L", "R") if m["accessory" + s_] > detect]
            if not sides:
                continue
            H, W = img.shape[:2]
            hand = 0.108 * (A["ground"][1] - A["top"][1])
            mk = np.zeros((H, W), bool)
            for s_ in sides:
                e, w = np.array(A["elbow" + s_], float), np.array(A["wrist" + s_], float)
                for t in np.linspace(0.5, 1.12, 10):
                    mk |= Q._disc(H, W, e + t * (w - e), 0.24 * hand)
            mk &= ~garment
            base = os.path.join(self.work, "gen", job["name"])
            gen = np.asarray(Image.open(base + ".png").convert("RGB")).astype(np.float32)
            ys = np.where(mk.any(1))[0]
            y0 = int(np.clip((ys.min() + ys.max()) // 2 - 512, 0, H - 1024))
            mimg = Image.fromarray((mk * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(15))
            softm = np.asarray(mimg.filter(ImageFilter.GaussianBlur(6))).astype(np.float32)[..., None] / 255
            person = P.PERSON[job["g"]]
            prompt = (f"bare wrist and relaxed open hand of a {person}, natural skin, no watch, no bracelet, no band, "
                      f"photorealistic, soft studio light")
            out = LG.pipeline(self.cache)(prompt=prompt, negative_prompt=NEGATIVE,
                                          image=Image.fromarray(gen[y0:y0 + 1024].round().clip(0, 255).astype(np.uint8)),
                                          mask_image=mimg.crop((0, y0, W, y0 + 1024)), height=1024, width=W,
                                          num_inference_steps=self.steps, strength=strength, guidance_scale=7.0,
                                          generator=torch.Generator().manual_seed(job["seed"] + seed_off)).images[0]
            new = gen.copy()
            new[y0:y0 + 1024] = np.asarray(out.convert("RGB")).astype(np.float32)
            res = gen * (1 - softm) + new * softm
            Image.fromarray(gen.round().clip(0, 255).astype(np.uint8)).save(base + "_preretouch.png")
            P.atomic_save(Image.fromarray(res.round().clip(0, 255).astype(np.uint8)), base + ".png")
            self.state["params"][job["name"]].setdefault("retouch", []).append(
                {"what": "wrist band", "sides": sides, "measured": {s_: m["accessory" + s_] for s_ in sides},
                 "strength": strength, "seed": job["seed"] + seed_off, "window": [0, y0, W, y0 + 1024]})
            self.state["done"].pop(job["name"] + ":fin", None)
            self.state["done"].pop(job["name"] + ":skin", None)
            self.save()
            self.log(f"retouch {job['name']}: {sides} {[m['accessory' + s_] for s_ in sides]}")

    def retouch_local(self, name, mask, prompt, strength=0.8, seed_off=21, what="", neg_extra="", preblur=0):
        """V6 generic local retouch on the generated image (gen/NAME.png): SDXL inpainting in the 1024-row window
        around `mask` (H×W bool, full-figure canvas), feathered paste, so every pixel outside the dilated mask is
        unchanged. The previous gen image is kept as NAME_pre<k>.png; finish and QA then run again on it.
        preblur > 0: inside the mask the init is first blurred (Gaussian sigma = preblur), so a high-contrast defect
        (a tattoo) does not survive as structure at a moderate strength; tone and shading stay as init."""
        import torch
        from PIL import ImageFilter
        job = next(j for j in self.jobs if j["name"] == name)
        base = os.path.join(self.work, "gen", name)
        gen = np.asarray(Image.open(base + ".png").convert("RGB")).astype(np.float32)
        H, W = gen.shape[:2]
        ys = np.where(mask.any(1))[0]
        y0 = int(np.clip((ys.min() + ys.max()) // 2 - 512, 0, max(H - 1024, 0)))
        hh = min(1024, H)
        mimg = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9))
        softm = np.asarray(mimg.filter(ImageFilter.GaussianBlur(5))).astype(np.float32)[..., None] / 255
        init = gen
        if preblur:
            from scipy.ndimage import gaussian_filter
            bl = np.stack([gaussian_filter(gen[..., i], preblur) for i in range(3)], -1)
            init = gen * (1 - softm) + bl * softm
        out = LG.pipeline(self.cache)(prompt=prompt, negative_prompt=NEGATIVE + ", tattoo" + neg_extra,
                                      image=Image.fromarray(init[y0:y0 + hh].round().clip(0, 255).astype(np.uint8)),
                                      mask_image=mimg.crop((0, y0, W, y0 + hh)), height=hh, width=W,
                                      num_inference_steps=self.steps, strength=strength, guidance_scale=7.0,
                                      generator=torch.Generator().manual_seed(job["seed"] + seed_off)).images[0]
        new = gen.copy()
        new[y0:y0 + hh] = np.asarray(out.convert("RGB")).astype(np.float32)
        res = gen * (1 - softm) + new * softm
        k = len(self.state["params"][name].get("retouch", []))
        Image.fromarray(gen.round().clip(0, 255).astype(np.uint8)).save(f"{base}_pre{k}.png")
        P.atomic_save(Image.fromarray(res.round().clip(0, 255).astype(np.uint8)), base + ".png")
        self.state["params"][name].setdefault("retouch", []).append(
            {"what": what, "prompt": prompt, "strength": strength, "preblur": preblur, "seed": job["seed"] + seed_off,
             "window": [0, y0, W, y0 + hh], "maskPx": int(mask.sum()), "previous": f"{name}_pre{k}.png"})
        self.state["done"].pop(name + ":fin", None)
        self.state["done"].pop(name + ":skin", None)
        self.save()
        self.log(f"retouch {name}: {what}")

    def fix_gen_marks(self):
        """V6: gen_marks() on every generated image (a copy is kept as NAME_premarks.png); changed ones finish again."""
        for job in self.jobs:
            base = os.path.join(self.work, "gen", job["name"])
            if not os.path.exists(base + ".png") or self.state["params"].get(job["name"], {}).get("genMarks") is not None:
                continue
            a, depth, mask, geo, src, an = self.setup(job)
            chin = geo["anchors"]["chin"][1] if "anchors" in geo else an["chin"][1]
            gen = np.asarray(Image.open(base + ".png").convert("RGB")).astype(np.float32)
            out, n = gen_marks(gen, self.garment_of(job), chin)
            self.state["params"][job["name"]]["genMarks"] = n
            if n:
                Image.fromarray(gen.round().clip(0, 255).astype(np.uint8)).save(base + "_premarks.png")
                P.atomic_save(Image.fromarray(out.round().clip(0, 255).astype(np.uint8)), base + ".png")
                for k in (":fin", ":skin", ":fin3w"):
                    self.state["done"].pop(job["name"] + k, None)
            self.save()
            self.log(f"marks {job['name']}: {n} px")

    def arm_mask(self, name, side, t0=-0.7, t1=1.05, r=0.3):
        """Skin of one arm (upper arm below the sleeve to the wrist), from the guide anchors, garment excluded."""
        import qa_v5 as Q
        job = next(j for j in self.jobs if j["name"] == name)
        A = self.view_anchors(job)
        self.setup(job)
        garment = self.garment_of(job)
        H, W = garment.shape
        hand = 0.108 * (A["ground"][1] - A["top"][1])
        e, w = np.array(A["elbow" + side], float), np.array(A["wrist" + side], float)
        m = np.zeros((H, W), bool)
        for t in np.linspace(t0, t1, 24):
            m |= Q._disc(H, W, e + t * (w - e), r * hand)
        return m & ~garment

    def _slimf(self, job):
        p = os.path.join(self.work, "gen", job["name"] + "_slimf.npy")
        if not (getattr(self, "_warped", False) and job["name"] in SLIM_TO_GUIDE and os.path.exists(p)):
            return None
        v = np.load(p)
        return v[:-1], float(v[-1])

    def view_anchors(self, job):
        info = json.load(open(V3.guide_paths(self.guides, job["g"], job["build"], job["view"])[2]))
        A = info[job["view"]]["anchors_px"]
        sf = self._slimf(job)  # QA of a narrowed figure: its anchors moved with it
        return warp_points(A, *sf) if sf else A

    def qa(self):
        """V3 checks (identity core, artifacts, silhouette) + the V5 checks (qa_v5.py), same thresholds for all."""
        import qa_v5 as Q
        import qa_v6 as Q6
        self._skin_models = {}
        self._warped = True  # QA measures the narrowed figures with their moved anchors and garment
        out = super().qa()
        for job in self.jobs:
            r = out.get(job["name"])
            if r is None:
                continue
            img = np.asarray(Image.open(os.path.join(self.work, "rgba", job["name"] + ".png")).convert("RGBA")).astype(np.float32)
            a, depth, mask, geo, src, an = self.setup(job)
            garment = self.garment_of(job)
            ref, _ = P.reference_skin(src, an)
            chin = geo["anchors"]["chin"][1] if "anchors" in geo else an["chin"][1]
            if job["view"] == "full":
                m = Q.checks(img, self.view_anchors(job), ref, garment, chin)
                # V6 wrist check (QA_CALIBRATION_V6.md §1): same thresholds, foreign dark areas excluded
                acc6 = Q6.accessory_v6(img, self.view_anchors(job), ref, garment)
                acc6.update(Q6.hands_v6(img, self.view_anchors(job), ref))  # §4: disc on the painted hand
                for k_, v_ in acc6.items():
                    m["v5_" + k_] = m[k_]
                    m[k_] = v_
            else:
                m = Q.checks_bust(img, ref, chin)
            # V6 skin blotches (§2): chroma off this skin's own light→shadow model, same 1 / 4 % thresholds
            g = job["g"]
            if g not in self._skin_models:
                self._skin_models[g] = Q6.skin_model(src.astype(np.float32), ref)
            soft = np.load(os.path.join(self.work, "gen", job["name"] + "_soft.npy")).astype(np.float32) / 255
            b6 = Q6.blotch_v6(img, soft, ref, self._skin_models[g])
            r["metrics"]["blotchPct_v5"] = r["metrics"].get("blotchPct")
            r["metrics"]["blotchPct"] = b6["blotchPct"]
            r["metrics"]["blotchWorstR"] = b6.get("blotchWorstR")
            r["fails"] = [f for f in r["fails"] if not f.startswith("blotchPct")]
            r["reviews"] = [f for f in r["reviews"] if not f.startswith("blotchPct")]
            bv = b6["blotchPct"]
            if bv is not None and bv > HY.ARTIFACT_THRESHOLDS["blotchPct"][1]:
                r["fails"].append(f"blotchPct {bv}")
            elif bv is not None and bv > HY.ARTIFACT_THRESHOLDS["blotchPct"][0]:
                r["reviews"].append(f"blotchPct {bv}")
            r["qaVersion"] = 6
            fl, rv = Q.judge_v5(m)
            r["metrics"]["v5"] = m
            r["fails"] += fl
            r["reviews"] += rv
            r["status"] = "fail" if r["fails"] else "review" if r["reviews"] else "pass"
            P.write_json(r, os.path.join(self.work, "qa", job["name"] + ".json"))
            self.log(f"qa5 {job['name']}: {r['status']} {r['fails'] + r['reviews']}")
        return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", required=True)
    ap.add_argument("--guides", required=True)
    ap.add_argument("--steps", type=int, default=25)
    ap.add_argument("--cache")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--pose-scale", type=float, default=0.6)
    ap.add_argument("--pose-end", type=float, default=0.8)
    ap.add_argument("--seed-off", type=int, default=3)
    ap.add_argument("--stage", default="all", choices=["all", "generate", "finish", "qa", "retouch", "marks"])
    a = ap.parse_args(argv)
    p = PilotV5(a.work, a.guides, a.steps, a.cache, a.only, log=lambda s: print(s, flush=True),
                pose_scale=a.pose_scale, pose_end=a.pose_end, seed_off=a.seed_off)
    if a.stage in ("all", "generate"):
        p.generate()
    if a.stage == "retouch":
        p.retouch_wrists()
        p.finish(birefnet=False)
    if a.stage == "marks":
        p.fix_gen_marks()
    if a.stage in ("all", "finish", "marks"):
        p.finish(birefnet=False)
    if a.stage in ("all", "finish", "qa", "retouch", "marks"):
        p.sheets(p.qa())
    if a.stage == "all":
        print("ALL_DONE", flush=True)


if __name__ == "__main__":
    main()
