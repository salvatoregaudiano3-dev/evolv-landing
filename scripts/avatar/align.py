#!/usr/bin/env python3
"""Automatic registration of an incoming image on its master (similarity: scale + rotation + translation) and
exposure check, applied before extraction. Pure numpy + Pillow.

  python3 -I scripts/avatar/align.py MASTER INCOMING --kind hair [--gender m] [--view bust] [--out ALIGNED.webp]
  python3 -I scripts/avatar/align.py --bench [--out-dir /tmp/align_bench]   # synthetic perturbations of the real art

Externally generated images (ChatGPT etc.) drift a few px, a few % of scale and a degree or two of rotation, and
their exposure moves a little. The extraction (extract_layer.py / masking.py) compares with the master pixel by
pixel, so the incoming image is first put back on the master's frame:

1. features: luminance premultiplied by alpha + alpha (the silhouette), smoothed; a coarse-to-fine pyramid
   (1/8 → 1/4 → 1/2 → 1/1 of the canvas, block means: the canvases are multiples of 8);
2. initial translation: phase correlation of the 1/8 level;
3. Gauss-Newton (Lucas-Kanade, forward additive) on 6 parameters: similarity (a, b, tx, ty, i.e. x' = c + [[1+a,
   -b], [b, 1+a]] (x - c) + t, c = canvas centre) + luminance gain/offset (so a global exposure or colour change
   does not bias the geometry, ECC-like);
4. weights = stable prior of the kind (masking.stable_prior: the face for hair/beard/eyes-closed, head + neck for
   tops, everything but the legs for bottoms, ...) × robust weights: after each pass the residual is smoothed and
   the pixels that still differ (the changed region: the new hair, the new garment) are down-weighted (Cauchy),
   then the pass is repeated — so the edit itself never drags the registration;
5. metrics: `residual` = weighted RMS luminance difference on the stable region after registration and gain
   (grey levels), `inliers` = share of the stable prior still trusted; per-channel exposure gain/offset fitted on
   the opaque stable inliers and `exposureDelta` = mean |luma change| that fit explains (grey levels);
6. verdict (LIMITS; shift = displacement of the reference region's centre): reject beyond 80 px / ±15 % scale / ±5°,
   residual > 35 or inliers < 0.35 (not the same picture), exposure delta > 25 (lighting changed); warn above
   10 px / 3 % / 1° (the production list's tolerance), residual > 18 or exposure > 8; otherwise ok. The reject
   limits are wide on purpose: the five approved real deliveries drift 5-8 % in scale and 20-35 px on their
   reference region (the regenerated head is redrawn larger), so they pass with warnings, not rejections;
7. apply: when the transform moves no pixel of the canvas by ≥ 0.25 px it is snapped to the identity (the image is
   returned untouched: already-aligned deliveries stay byte-identical); otherwise the image is warped onto the
   master (premultiplied bicubic). When exposureDelta > 1.5 (and the kind keeps the master's colours: not a
   skin-tone base) the inverse per-channel gain/offset is applied to the RGB.

Synthetic validation (`--bench`, also tests/test_align.py): the real masters and variants warped by known
transforms (±12 px, ±3 %, ±2°) with colour jitter: see AVATAR_PIPELINE.md §4 for the measured numbers.
"""
import argparse, json, math, os, sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import masking  # noqa: E402

LIMITS = {
    "reject": {"shift": 80.0, "scale": 0.15, "rotation": 5.0, "residual": 35.0, "inliers": 0.35, "exposure": 25.0},
    "warn": {"shift": 10.0, "scale": 0.03, "rotation": 1.0, "residual": 18.0, "exposure": 8.0},
    "snapPx": 0.25,
    "normaliseExposure": 1.5,
}
KEEP_COLOURS = ("master-tone",)  # kinds whose colours are the point: exposure reported, never corrected
LEVELS = (8, 4, 2, 1)
MARGIN = 40  # canvas px along the incoming border left out of the fit (empty band of a shifted delivery)
ITERS = {8: 30, 4: 20, 2: 15, 1: 10}
ROBUST_PASSES = {8: 3, 4: 2, 2: 1, 1: 1}


# ------------------------------------------------------------------------------------------------- features
def _blur(a, sigma):
    if sigma <= 0:
        return a
    r = max(1, int(3 * sigma))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2).astype(np.float32)
    k /= k.sum()
    p = np.pad(a, ((r, r), (0, 0)), mode="edge")
    a = sum(k[i] * p[i : i + a.shape[0]] for i in range(2 * r + 1))
    p = np.pad(a, ((0, 0), (r, r)), mode="edge")
    return sum(k[i] * p[:, i : i + a.shape[1]] for i in range(2 * r + 1)).astype(np.float32)


def features(im):
    """(luma premultiplied 0..255, alpha 0..255) as float32."""
    a = np.asarray(im.convert("RGBA")).astype(np.float32)
    alpha = a[..., 3]
    luma = (0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]) * alpha / 255
    return luma, alpha


def down(a, f):
    if f == 1:
        return a
    h, w = a.shape
    h2, w2 = h // f, w // f
    return a[: h2 * f, : w2 * f].reshape(h2, f, w2, f).mean((1, 3))


def sample(img, X, Y, margin=0.0):
    """Bilinear sample at index coords (0 = first pixel centre). Returns (values, valid); `valid` excludes a
    `margin` along the canvas border (a delivery shifted inside its canvas leaves an empty band there)."""
    h, w = img.shape
    x0 = np.floor(X).astype(np.int64)
    y0 = np.floor(Y).astype(np.int64)
    fx, fy = (X - x0).astype(np.float32), (Y - y0).astype(np.float32)
    valid = (X >= margin) & (Y >= margin) & (X < w - 1 - margin) & (Y < h - 1 - margin)
    x0c, y0c = np.clip(x0, 0, w - 2), np.clip(y0, 0, h - 2)
    v = (img[y0c, x0c] * (1 - fx) * (1 - fy) + img[y0c, x0c + 1] * fx * (1 - fy)
         + img[y0c + 1, x0c] * (1 - fx) * fy + img[y0c + 1, x0c + 1] * fx * fy)
    return v, valid


def phase_shift(a, b):
    """Translation t such that b(x) ≈ a(x - t) (integer + parabolic sub-pixel), by phase correlation."""
    win = np.outer(np.hanning(a.shape[0]), np.hanning(a.shape[1])).astype(np.float32)
    A, B = np.fft.fft2(a * win), np.fft.fft2(b * win)
    R = B * np.conj(A)
    R /= np.abs(R) + 1e-6
    r = np.fft.ifft2(R).real
    y, x = np.unravel_index(np.argmax(r), r.shape)
    h, w = r.shape

    def sub(c, m, p):
        d = m - 2 * c + p
        return 0.0 if abs(d) < 1e-9 else 0.5 * (m - p) / d

    dy = y + sub(r[y, x], r[(y - 1) % h, x], r[(y + 1) % h, x])
    dx = x + sub(r[y, x], r[y, (x - 1) % w], r[y, (x + 1) % w])
    if dy > h / 2:
        dy -= h
    if dx > w / 2:
        dx -= w
    return float(dx), float(dy)


# ------------------------------------------------------------------------------------------------- transform
class Sim:
    """x_in = c + [[1+a, -b], [b, 1+a]] (x_out - c) + t, index coords of the full canvas."""

    def __init__(self, a=0.0, b=0.0, tx=0.0, ty=0.0, c=(0.0, 0.0)):
        self.a, self.b, self.tx, self.ty, self.c = a, b, tx, ty, c

    @property
    def scale(self):
        return math.hypot(1 + self.a, self.b)

    @property
    def rotation(self):
        return math.degrees(math.atan2(self.b, 1 + self.a))

    def map(self, x, y):
        dx, dy = x - self.c[0], y - self.c[1]
        return (self.c[0] + (1 + self.a) * dx - self.b * dy + self.tx, self.c[1] + self.b * dx + (1 + self.a) * dy + self.ty)

    def max_disp(self, w, h, other=None):
        """Max displacement over the canvas corners vs `other` (default identity), px."""
        out = 0.0
        for x, y in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
            p = self.map(x, y)
            q = other.map(x, y) if other else (x, y)
            out = max(out, math.hypot(p[0] - q[0], p[1] - q[1]))
        return out

    def pil_affine(self):
        """PIL AFFINE data (output → input, PIL corner-origin coords: index + 0.5)."""
        A = np.array([[1 + self.a, -self.b], [self.b, 1 + self.a]])
        c = np.array(self.c) + 0.5
        t = c - A @ c + np.array([self.tx, self.ty])
        return (A[0, 0], A[0, 1], t[0], A[1, 0], A[1, 1], t[1])

    def as_dict(self, w, h):
        return {"scale": round(float(self.scale), 5), "rotationDeg": round(float(self.rotation), 4), "shift": [round(float(self.tx), 3), round(float(self.ty), 3)],
                "maxDisplacementPx": round(float(self.max_disp(w, h)), 3)}

    @staticmethod
    def from_params(scale, rot_deg, tx, ty, c):
        r = math.radians(rot_deg)
        return Sim(scale * math.cos(r) - 1, scale * math.sin(r), tx, ty, c)


def warp(im, T):
    """Incoming image resampled on the master's frame: out(x) = im(T(x)). Premultiplied bicubic (no fringes)."""
    return im.convert("RGBa").transform(im.size, Image.AFFINE, T.pil_affine(), resample=Image.BICUBIC).convert("RGBA")


# ------------------------------------------------------------------------------------------------- estimation
def _gn(M, A_m, V, A_v, W, T, f, iters):
    """Gauss-Newton at one level (images already at 1/f). T in full-canvas index coords; returns T, gain, offset."""
    h, w = M.shape
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    # level index coords ↔ full coords: x_full = f * x + (f - 1) / 2
    off = (f - 1) / 2
    cx, cy = (T.c[0] - off) / f, (T.c[1] - off) / f
    dx, dy = xs - cx, ys - cy
    Gy_v, Gx_v = np.gradient(V)
    Gy_a, Gx_a = np.gradient(A_v)
    a, b, tx, ty = T.a, T.b, T.tx / f, T.ty / f
    gain, offs = 1.0, 0.0
    lam = 0.5  # weight of the silhouette channel
    for _ in range(iters):
        X = cx + (1 + a) * dx - b * dy + tx
        Y = cy + b * dx + (1 + a) * dy + ty
        v, ok = sample(V, X, Y, MARGIN / f)
        av, _ = sample(A_v, X, Y)
        gx, _ = sample(Gx_v, X, Y)
        gy, _ = sample(Gy_v, X, Y)
        gax, _ = sample(Gx_a, X, Y)
        gay, _ = sample(Gy_a, X, Y)
        ww = (W * ok).ravel()
        if ww.sum() < 50:
            break
        r1 = (v - (gain * M + offs)).ravel()
        r2 = lam * (av - A_m).ravel()
        J1 = np.stack([gx * dx + gy * dy, -gx * dy + gy * dx, gx, gy, -M, -np.ones_like(M)], -1).reshape(-1, 6)
        J2 = lam * np.stack([gax * dx + gay * dy, -gax * dy + gay * dx, gax, gay, np.zeros_like(M), np.zeros_like(M)], -1).reshape(-1, 6)
        H = (J1 * ww[:, None]).T @ J1 + (J2 * ww[:, None]).T @ J2
        g = (J1 * ww[:, None]).T @ r1 + (J2 * ww[:, None]).T @ r2
        H += np.diag(np.diag(H)) * 1e-6 + np.eye(6) * 1e-9
        d = -np.linalg.solve(H, g)
        a, b, tx, ty = float(a + d[0]), float(b + d[1]), float(tx + d[2]), float(ty + d[3])
        gain, offs = float(gain + d[4]), float(offs + d[5])
        if abs(d[2]) < 1e-3 and abs(d[3]) < 1e-3 and abs(d[0]) * max(h, w) < 1e-3 and abs(d[1]) * max(h, w) < 1e-3:
            break
    # full-canvas translation from the level one: same centre (in full coords) → t scales by f
    return Sim(a, b, tx * f, ty * f, T.c), gain, offs


def _residual_map(M, A_m, V, A_v, T, f, gain, offs):
    h, w = M.shape
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    off = (f - 1) / 2
    cx, cy = (T.c[0] - off) / f, (T.c[1] - off) / f
    dx, dy = xs - cx, ys - cy
    X = cx + (1 + T.a) * dx - T.b * dy + T.tx / f
    Y = cy + T.b * dx + (1 + T.a) * dy + T.ty / f
    v, ok = sample(V, X, Y, MARGIN / f)
    av, _ = sample(A_v, X, Y)
    return np.maximum(np.abs(v - (gain * M + offs)), 0.5 * np.abs(av - A_m)), ok


def estimate(master, incoming, prior):
    """Similarity T (master frame → incoming frame) + metrics. `prior`: H x W stable weights (masking.stable_prior)."""
    Lm, Am = features(master)
    Lv, Av = features(incoming)
    H, Wd = Lm.shape
    T = Sim(c=((Wd - 1) / 2, (H - 1) / 2))
    # initial translation (1/8 level, alpha+luma: robust to the edit)
    f0 = LEVELS[0]
    pm, pv = down(Lm + 0.5 * Am, f0), down(Lv + 0.5 * Av, f0)
    sx, sy = phase_shift(pm, pv)
    T.tx, T.ty = sx * f0, sy * f0
    robust = np.ones_like(prior)
    gain, offs = 1.0, 0.0
    for f in LEVELS:
        M, A_m = _blur(down(Lm, f), 1.0), _blur(down(Am, f), 1.0)
        V, A_v = _blur(down(Lv, f), 1.0), _blur(down(Av, f), 1.0)
        P = down(prior, f)
        Rw = down(robust, f)
        # only where either picture has something (empty background carries no information)
        P = P * ((A_m > 1) | (_blur(A_v, 2.0) > 1))
        for _ in range(ROBUST_PASSES[f]):
            T, gain, offs = _gn(M, A_m, V, A_v, P * Rw, T, f, ITERS[f])
            r, ok = _residual_map(M, A_m, V, A_v, T, f, gain, offs)
            r = _blur(r, 2.0)
            sigma = max(4.0, 1.4826 * float(np.median(r[(P > 0.3) & ok])) if ((P > 0.3) & ok).any() else 4.0)
            Rw = 1 / (1 + (r / (2.5 * sigma)) ** 2)
        robust = np.kron(Rw, np.ones((f, f), np.float32))[:H, :Wd] if f > 1 else Rw
        if robust.shape != prior.shape:
            robust = np.pad(robust, ((0, H - robust.shape[0]), (0, Wd - robust.shape[1])), mode="edge")
    # metrics at full resolution
    r, ok = _residual_map(Lm, Am, Lv, Av, T, 1, gain, offs)
    w = prior * robust * ok * (Am > 1)
    residual = float(np.sqrt((w * r ** 2).sum() / max(w.sum(), 1)))
    inliers = float((prior * (robust > 0.5) * (Am > 1)).sum() / max((prior * (Am > 1)).sum(), 1))
    return T, {"residual": round(residual, 3), "inliers": round(inliers, 4), "lumaGain": round(float(gain), 4), "lumaOffset": round(float(offs), 3)}, robust


def exposure(master, aligned, prior, robust):
    """Per-channel gain/offset (aligned ≈ g · master + o) on the opaque stable inliers; delta in grey levels."""
    m = np.asarray(master.convert("RGBA")).astype(np.float32)
    v = np.asarray(aligned.convert("RGBA")).astype(np.float32)
    sel = (m[..., 3] > 250) & (v[..., 3] > 250) & (prior > 0.5) & (robust > 0.5)
    if sel.sum() < 500:
        return {"gain": [1, 1, 1], "offset": [0, 0, 0], "exposureDelta": 0.0, "pixels": int(sel.sum())}
    gains, offs, deltas = [], [], []
    for c in range(3):
        x, y = m[..., c][sel], v[..., c][sel]
        keep = np.ones_like(x, bool)
        for _ in range(3):  # trimmed least squares: pixels the edit changed (left by the robust weights) drop out
            A = np.stack([x[keep], np.ones_like(x[keep])], -1)
            (g, o), *_ = np.linalg.lstsq(A, y[keep], rcond=None)
            r = np.abs(y - (g * x + o))
            keep = r <= max(3.0, 2.5 * 1.4826 * float(np.median(r[keep])))
        gains.append(round(float(g), 4))
        offs.append(round(float(o), 3))
        deltas.append(float(np.abs((g - 1) * x + o).mean()))
    return {"gain": gains, "offset": offs, "exposureDelta": round(float(np.mean(deltas)), 3), "pixels": int(sel.sum())}


def normalise(im, exp):
    """Inverse per-channel gain/offset on the RGB (alpha untouched)."""
    a = np.asarray(im.convert("RGBA")).astype(np.float32).copy()
    for c in range(3):
        a[..., c] = (a[..., c] - exp["offset"][c]) / max(exp["gain"][c], 1e-3)
    a = np.clip(a + 0.5, 0, 255).astype(np.uint8)
    a[a[..., 3] == 0, :3] = 0
    return Image.fromarray(a, "RGBA")


def verdict(rep):
    R, Wn = LIMITS["reject"], LIMITS["warn"]
    t = rep["transform"]
    shift = t["refShiftPx"]
    sdev = abs(t["scale"] - 1)
    rot = abs(t["rotationDeg"])
    ex = rep["exposure"]["exposureDelta"]
    reasons, warns = [], []
    for name, val, lim in (("shift", shift, "shift"), ("scale", sdev, "scale"), ("rotation", rot, "rotation"), ("residual", rep["residual"], "residual"), ("exposure", ex, "exposure")):
        if val > R[lim]:
            reasons.append(f"alignment {name} {val:.3g} > {R[lim]} (regenerate: too far from the master)")
        elif val > Wn[lim]:
            warns.append(f"alignment {name} {val:.3g} > {Wn[lim]}")
    if rep["inliers"] < R["inliers"]:
        reasons.append(f"alignment inliers {rep['inliers']:.2f} < {R['inliers']} (the stable region does not match the master)")
    return ("reject" if reasons else "warn" if warns else "ok"), reasons, warns


def align(master, incoming, kind, anc, normalise_exposure=True):
    """(aligned RGBA on the master frame, report). Never raises on a bad image: the verdict says `reject`."""
    out, rep, _ = align_t(master, incoming, kind, anc, normalise_exposure)
    return out, rep


def align_t(master, incoming, kind, anc, normalise_exposure=True):
    """align() + the estimated Sim (master frame → incoming frame)."""
    master = master.convert("RGBA")
    incoming = incoming.convert("RGBA")
    if master.size != incoming.size:
        raise ValueError(f"canvas {incoming.size} vs master {master.size}: resize first (import_batch.inspect)")
    w, h = master.size
    prior = masking.stable_prior(kind, anc, (h, w))
    T, metrics, robust = estimate(master, incoming, prior)
    snapped = T.max_disp(w, h) < LIMITS["snapPx"]
    out = incoming if snapped else warp(incoming, T)
    exp = exposure(master, out, prior, robust)
    corrected = normalise_exposure and kind not in KEEP_COLOURS and exp["exposureDelta"] > LIMITS["normaliseExposure"]
    if corrected:
        out = normalise(out, exp)
    ys, xs = np.mgrid[0:h, 0:w]
    cw = float(prior.sum()) or 1.0
    ref = (float((prior * xs).sum()) / cw, float((prior * ys).sum()) / cw)
    moved = T.map(*ref)
    tr = {**T.as_dict(w, h), "refCentre": [round(ref[0], 1), round(ref[1], 1)], "refShiftPx": round(math.hypot(moved[0] - ref[0], moved[1] - ref[1]), 3)}
    rep = {"kind": kind, "transform": tr, "snapped": snapped, **metrics, "exposure": exp, "exposureCorrected": corrected}
    rep["verdict"], rep["reasons"], rep["warnings"] = verdict(rep)
    return out, rep, T


# ------------------------------------------------------------------------------------------------- synthetic
def perturb(im, scale=1.0, rot=0.0, tx=0.0, ty=0.0, gain=(1, 1, 1), offset=(0, 0, 0)):
    """Synthetic delivery: `im` moved by a known similarity (content scaled by `scale`, rotated by `rot`°, shifted
    by (tx, ty) px about the canvas centre) + per-channel colour jitter. Returns (image, T) where T is the transform
    align.estimate() should find (master frame → perturbed frame)."""
    w, h = im.size
    c = ((w - 1) / 2, (h - 1) / 2)
    fwd = Sim.from_params(scale, rot, tx, ty, c)  # content point x → fwd(x)
    # out(y) = im(fwd^-1(y)): build the inverse similarity
    s, r = 1 / scale, -rot
    inv = Sim.from_params(s, r, 0, 0, c)
    p = inv.map(c[0] + tx, c[1] + ty)
    inv.tx, inv.ty = c[0] - p[0], c[1] - p[1]
    out = warp(im, inv)
    a = np.asarray(out).astype(np.float32).copy()
    for k in range(3):
        a[..., k] = a[..., k] * gain[k] + offset[k]
    a = np.clip(a + 0.5, 0, 255).astype(np.uint8)
    a[a[..., 3] == 0, :3] = 0
    return Image.fromarray(a, "RGBA"), fwd


def _diff(a, b):
    a, b = np.asarray(a).astype(np.int32), np.asarray(b).astype(np.int32)
    pm = lambda q: q[..., :3] * q[..., 3:4] // 255  # noqa: E731
    da, dp = np.abs(a[..., 3] - b[..., 3]), np.abs(pm(a) - pm(b))
    return {"alphaMax": int(da.max()), "alphaMean": round(float(da.mean()), 4), "premulMax": int(dp.max()), "premulMean": round(float(dp.mean()), 4),
            "changedPx": int((np.maximum(da, dp.max(-1)) > 8).sum())}


CASES = [(1.0, 0.0, 12, -8, (1.04, 0.97, 1.0), (5, -4, 3)), (0.97, 2.0, -12, 10, (0.96, 1.03, 1.02), (-6, 3, 0)),
         (1.03, -2.0, 7, 12, (1.0, 1.0, 1.05), (0, 0, -5)), (0.985, 1.0, -5, -12, (1.05, 1.05, 1.05), (4, 4, 4))]


def bench(out_dir, cases=None, config=HERE, only=None):
    """Synthetic perturbations of the real masters and variants (files written only under out_dir).
    Per part: T0 = alignment of the real delivery; each case perturbs that delivery by a known similarity + colour
    jitter, aligns it again and compares (a) the estimated transform with Ttrue ∘ T0 (corner error px, scale error %),
    (b) the extraction of the aligned perturbed image with the extraction of the aligned unperturbed one."""
    import views
    import extract_layer as X
    masters = views.load(config)
    parts = json.load(open(os.path.join(config, "parts.json")))
    os.makedirs(out_dir, exist_ok=True)
    rows = []
    for p in parts:
        if only and only not in p["variant"]:
            continue
        g = p["gender"]
        v = views.view_of(masters, g, views.part_view(p))
        M, V = X.load(v["master"]), X.load(p["variant"])
        W, H = M.size
        base = lambda n: os.path.join(out_dir, n) if p.get("baseOut") else None  # noqa: E731
        A0, rep0, T0 = align_t(M, V, p["part"], v["anchors"])
        ref, _ = X.extract(p["part"], M, A0, v["anchors"], base("ref_base.webp"), p.get("hairLum", 80), p.get("opts"))
        rows.append({"part": f"{g} {p['part']} {p.get('value')}", "case": "delivery", "transform": rep0["transform"], "residual": rep0["residual"],
                     "inliers": rep0["inliers"], "exposureDelta": rep0["exposure"]["exposureDelta"], "verdict": rep0["verdict"]})
        print(json.dumps(rows[-1]))
        for i, (s, r, tx, ty, gn, of) in enumerate(cases or CASES):
            P, Ttrue = perturb(V, s, r, tx, ty, gn, of)
            A, rep, Test = align_t(M, P, p["part"], v["anchors"])
            corners = ((0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1))
            err = max(math.dist(Test.map(x, y), Ttrue.map(*T0.map(x, y))) for x, y in corners)
            serr = abs(Test.scale - Ttrue.scale * T0.scale) / (Ttrue.scale * T0.scale)
            lay, _ = X.extract(p["part"], M, A, v["anchors"], base("b.webp"), p.get("hairLum", 80), p.get("opts"))
            rows.append({"part": f"{g} {p['part']} {p.get('value')}", "case": i, "true": {"scale": s, "rotDeg": r, "shift": [tx, ty], "gain": list(gn), "offset": list(of)},
                         "cornerErrPx": round(err, 3), "scaleErrPct": round(100 * serr, 4), "verdict": rep["verdict"], "residual": rep["residual"],
                         "exposureDelta": rep["exposure"]["exposureDelta"], "extractionDiff": _diff(lay, ref)})
            print(json.dumps(rows[-1]))
    return rows


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("master", nargs="?")
    ap.add_argument("incoming", nargs="?")
    ap.add_argument("--kind", default="hair")
    ap.add_argument("--gender", default="m")
    ap.add_argument("--view", default="bust")
    ap.add_argument("--out", help="write the aligned image here")
    ap.add_argument("--bench", action="store_true", help="synthetic perturbations of the real art (outputs under --out-dir)")
    ap.add_argument("--out-dir", default="/tmp/avatar_align_bench")
    ap.add_argument("--only", help="--bench: substring of the variant path")
    a = ap.parse_args(argv)
    if a.bench:
        rows = bench(a.out_dir, only=a.only)
        with open(os.path.join(a.out_dir, "bench.json"), "w") as f:
            json.dump(rows, f, indent=2)
        return 0
    import views
    anc = views.view_of(views.load(), a.gender, a.view)["anchors"]
    out, rep = align(Image.open(a.master), Image.open(a.incoming), a.kind, anc)
    print(json.dumps(rep, indent=2))
    if a.out:
        out.save(a.out, "WEBP", lossless=True, quality=100, method=6, exact=True)
    return 1 if rep["verdict"] == "reject" else 0


if __name__ == "__main__":
    sys.exit(main())
