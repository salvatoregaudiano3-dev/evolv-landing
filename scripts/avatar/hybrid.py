#!/usr/bin/env python3
"""Pilot V3 building blocks: MPFB2 geometry → ControlNet depth → SDXL inpaint, on the original masters.

  guides        build profile from MPFB2 masks (ratio build / medium, row by row) and the MPFB2 depth guide
                re-mapped row by row onto the master's own (warped) silhouette: the guide is aligned to the
                master, not the master to the guide.
  inpaint_cn    localgen.inpaint with a depth ControlNet (same window, same bit-exact paste-back).
  harmonize     seam colour harmonisation: the colour offset measured on the original skin just inside the
                mask edge is propagated into the repainted area and fades with distance (no visible join).
  key_alpha     alpha from the flat grey backdrop the model paints on (own code, no third-party weights):
                a replacement for BiRefNet where the backdrop is known.
  artifacts     local artefact checks (blotches of off-colour skin, seams along the mask edge, grey residue).

Licences: diffusers/controlnet-depth-sdxl-1.0-small (OpenRAIL++), MPFB2 renders (CC0 assets). See AVATAR_PILOT_V3.md.
"""
import os

import numpy as np
from PIL import Image, ImageFilter

import localgen as LG

CN_DEPTH = "diffusers/controlnet-depth-sdxl-1.0-small"
CN_DEPTH_REVISION = "daf3835d036574dff7c158882e8e77b75b024ee5"
CN_MODELS = {"small": (CN_DEPTH, CN_DEPTH_REVISION, "fp16"),  # OpenRAIL++
             "xinsir": ("xinsir/controlnet-depth-sdxl-1.0", "961552fa2913e3aa82cdfb32cb51bf182d95207c", None),  # Apache-2.0
             # V5 pose guide: the arms stay where the MPFB2 skeleton puts them (Apache-2.0)
             "pose": ("xinsir/controlnet-openpose-sdxl-1.0", "23f966cd5cfdd3f7729c903e243d87152162d2b7", None)}

# OpenPose (COCO-18) drawing convention, as the ControlNet was trained on (controlnet_aux util.draw_bodypose)
POSE_LIMBS = [(1, 2), (1, 5), (2, 3), (3, 4), (5, 6), (6, 7), (1, 8), (8, 9), (9, 10), (1, 11), (11, 12), (12, 13),
              (1, 0), (0, 14), (14, 16), (0, 15), (15, 17)]
POSE_COLOURS = [(255, 0, 0), (255, 85, 0), (255, 170, 0), (255, 255, 0), (170, 255, 0), (85, 255, 0), (0, 255, 0),
                (0, 255, 85), (0, 255, 170), (0, 255, 255), (0, 170, 255), (0, 85, 255), (0, 0, 255), (85, 0, 255),
                (170, 0, 255), (255, 0, 255), (255, 0, 85), (255, 0, 85)]


def openpose_image(A, W, H, stick=None):
    """OpenPose skeleton (RGB uint8 H×W) from the MPFB2 anchors in canvas px (render_guides.py anchors_px; *L =
    the character's left = image right; OpenPose R* = the person's right = image left)."""
    import math
    from PIL import ImageDraw
    def mid(p, q):
        return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
    sh_r, sh_l = A["shoulderR"], A["shoulderL"]
    neck = mid(sh_r, sh_l)
    pel = A["pelvis"]
    hip_dx = 0.42 * abs(A["kneeL"][0] - A["kneeR"][0])  # hip joints sit about over the knees, a little inside
    hip_r = [pel[0] - hip_dx if sh_r[0] < pel[0] else pel[0] + hip_dx, pel[1]]
    hip_l = [2 * pel[0] - hip_r[0], pel[1]]
    eye_r, eye_l = A["eyeR"], A["eyeL"]
    nose = [(eye_r[0] + eye_l[0]) / 2, (eye_r[1] + A["mouth"][1]) / 2]
    ew = abs(eye_l[0] - eye_r[0])
    ear_r = [eye_r[0] - 0.9 * ew * np.sign(eye_l[0] - eye_r[0]), eye_r[1] + 0.1 * ew]
    ear_l = [eye_l[0] + 0.9 * ew * np.sign(eye_l[0] - eye_r[0]), eye_l[1] + 0.1 * ew]
    k = [nose, neck, sh_r, A["elbowR"], A["wristR"], sh_l, A["elbowL"], A["wristL"], hip_r, A["kneeR"], A["ankleR"],
         hip_l, A["kneeL"], A["ankleL"], eye_r, eye_l, ear_r, ear_l]
    stick = stick or max(4, int(round(W / 128)))
    canvas = Image.new("RGB", (W, H), (0, 0, 0))
    over = Image.new("RGB", (W, H), (0, 0, 0))
    d = ImageDraw.Draw(over)
    for i, (a, b) in enumerate(POSE_LIMBS):
        (x0, y0), (x1, y1) = k[a], k[b]
        L = math.hypot(x1 - x0, y1 - y0)
        ang = math.atan2(y1 - y0, x1 - x0)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        pts = []
        for t in np.linspace(0, 2 * math.pi, 36, endpoint=False):
            ex, ey = L / 2 * math.cos(t), stick * math.sin(t)
            pts.append((cx + ex * math.cos(ang) - ey * math.sin(ang), cy + ex * math.sin(ang) + ey * math.cos(ang)))
        d.polygon(pts, fill=tuple(int(c * 0.6) for c in POSE_COLOURS[i]))
    canvas = Image.blend(canvas, over, 1.0)
    d = ImageDraw.Draw(canvas)
    for i, (x, y) in enumerate(k):
        d.ellipse([x - stick, y - stick, x + stick, y + stick], fill=POSE_COLOURS[i])
    return np.asarray(canvas)


# ───────────── small helpers ─────────────

def blur(a, r):
    """Gaussian blur (sigma r px) of a float array, per channel."""
    from scipy.ndimage import gaussian_filter
    a = np.asarray(a, np.float32)
    if a.ndim == 3:
        return np.dstack([gaussian_filter(a[..., i], r, mode="nearest") for i in range(a.shape[2])])
    return gaussian_filter(a, r, mode="nearest")


def dist_inside(mask, maxd=200):
    """Approximate distance (px) from the mask edge, inside the mask (chamfer, two passes)."""
    from scipy.ndimage import distance_transform_edt
    return np.minimum(distance_transform_edt(mask), maxd)


def row_extent(alpha_row, thr=127):
    xs = np.where(alpha_row > thr)[0]
    return (int(xs.min()), int(xs.max())) if len(xs) else None


# ───────────── guides ─────────────

def width_rows(mask):
    """Silhouette width (outer extent) per row, 0 where empty."""
    on = mask > 127
    w = np.zeros(mask.shape[0], np.float32)
    for y in np.where(on.any(1))[0]:
        xs = np.where(on[y])[0]
        w[y] = xs.max() - xs.min() + 1
    return w


def build_profile(mask_build, mask_medium, head_y, step=40, smooth=25):
    """[[y, s], …] for localgen.warp_build: s = MPFB width(build) / width(medium) per row, smoothed, 1 above
    the jaw (head pinned), from head_y + 20 to the canvas bottom."""
    wb, wm = width_rows(mask_build), width_rows(mask_medium)
    H = len(wb)
    r = np.where((wm > 20) & (wb > 20), wb / np.maximum(wm, 1), np.nan)
    last = 1.0
    for y in range(H):  # carry the last ratio down past the end of the render
        if np.isnan(r[y]):
            r[y] = last if y > head_y else 1.0
        else:
            last = r[y]
    r = np.convolve(np.pad(r, smooth, mode="edge"), np.ones(2 * smooth + 1) / (2 * smooth + 1), mode="same")[smooth:-smooth]
    prof = []
    for y in range(int(head_y) + 20, H, step):
        prof.append([int(y), round(float(r[y]), 4)])
    prof.append([H, round(float(r[-1]), 4)])
    return prof


def align_guide(guide, guide_mask, target_alpha, y_from, y_blend=60):
    """Re-map the guide (HxW or HxWxC float) row by row so its silhouette extent equals the target's.

    Rows above y_from keep the guide as it is (head, aligned by the camera fit); from y_from to y_from + y_blend
    the remap fades in. Extents are smoothed vertically so the remap has no jaggies. Returns the remapped guide
    and the silhouette IoU with the target below y_from, before and after."""
    H, W = guide_mask.shape
    g2 = guide if guide.ndim == 3 else guide[..., None]
    out = np.zeros_like(g2)
    ge = [row_extent(guide_mask[y]) for y in range(H)]
    te = [row_extent(target_alpha[y]) for y in range(H)]
    L = np.array([e[0] if e else np.nan for e in te], np.float32)
    R = np.array([e[1] if e else np.nan for e in te], np.float32)
    gl = np.array([e[0] if e else np.nan for e in ge], np.float32)
    gr = np.array([e[1] if e else np.nan for e in ge], np.float32)

    def sm(v, k=9):
        ok = ~np.isnan(v)
        if ok.sum() < 2:
            return v
        filled = np.interp(np.arange(len(v)), np.where(ok)[0], v[ok])
        s = np.convolve(np.pad(filled, k, mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), mode="same")[k:-k]
        return np.where(ok, s, np.nan)

    L, R, gl, gr = sm(L), sm(R), sm(gl), sm(gr)
    xs = np.arange(W, dtype=np.float32)
    for y in range(H):
        if y < y_from or np.isnan(L[y]) or np.isnan(gl[y]):
            out[y] = g2[y]
            continue
        t = min(1.0, (y - y_from) / max(y_blend, 1))
        # destination x in [L, R] ← source x in [gl, gr]; outside: identity scaled by the same affine map
        a = (gr[y] - gl[y]) / max(R[y] - L[y], 1)
        src = gl[y] + (xs - L[y]) * a
        src = (1 - t) * xs + t * src
        for c in range(g2.shape[2]):
            out[y, :, c] = np.interp(src, xs, g2[y, :, c], left=0, right=0)
    gm = guide_mask > 127
    tm = target_alpha > 127
    rows = np.arange(H) >= y_from
    om = (out[..., 0] if guide.ndim == 2 else out.max(-1)) > (1e-3 if out.max() <= 1 else 0.5)

    def iou(a, b):
        a, b = a[rows], b[rows]
        return float((a & b).sum() / max((a | b).sum(), 1))

    res = out[..., 0] if guide.ndim == 2 else out
    stats = {"iouBefore": round(iou(gm, tm), 4), "iouAfter": round(iou(om, tm), 4)}
    align_guide.last_map = {"L": L, "R": R, "gl": gl, "gr": gr, "y_from": y_from, "y_blend": y_blend}
    return res, stats


def map_x(xs, ys, rm):
    """Apply align_guide's row re-map (guide x → image x) to points."""
    out = np.array(xs, np.float64).copy()
    for i, (x, y) in enumerate(zip(xs, ys)):
        yi = int(round(y))
        if yi < rm["y_from"] or yi >= len(rm["L"]) or np.isnan(rm["L"][yi]) or np.isnan(rm["gl"][yi]):
            continue
        t = min(1.0, (yi - rm["y_from"]) / max(rm["y_blend"], 1))
        a = (rm["R"][yi] - rm["L"][yi]) / max(rm["gr"][yi] - rm["gl"][yi], 1)
        out[i] = (1 - t) * x + t * (rm["L"][yi] + (x - rm["gl"][yi]) * a)
    return out


def transfer_garment(img_a, verts_a, verts_b, map_a, map_b, head_y, pin, cell=36, reg=2.0):
    """Warp an RGBA image of build A onto build B with the MPFB2 vertex correspondences (same mesh topology).
    Points: body vertices facing the camera in both builds, below head_y, one per `cell` px (grid thinning), plus
    a pinned disc on the head. Returns the warped RGBA (float) and the number of control points."""
    from warp import TPS, pinned_ring, warp_image
    va, vb = np.load(verts_a), np.load(verts_b)
    ok = va["front"] & vb["front"] & (va["y"] > head_y + 30) & (vb["y"] > head_y + 30)
    H, W = img_a.shape[:2]
    ok &= (va["x"] > -100) & (va["x"] < W + 100) & (vb["x"] > -100) & (vb["x"] < W + 100) & (va["y"] < H + 60) & (vb["y"] < H + 60)
    idx = np.where(ok)[0]
    xa = map_x(va["x"][idx], va["y"][idx], map_a)
    xb = map_x(vb["x"][idx], vb["y"][idx], map_b)
    A = np.stack([xa, va["y"][idx]], -1)
    B = np.stack([xb, vb["y"][idx]], -1)
    keep, seen = [], set()
    for i, (x, y) in enumerate(B):
        k = (int(x // cell), int(y // cell))
        if k not in seen:
            seen.add(k)
            keep.append(i)
    A, B = A[keep], B[keep]
    hs, hd = pinned_ring(pin[0], pin[1], (0, 0), n=24)
    S = np.vstack([hs, A])
    D = np.vstack([hd, B])
    out = warp_image(img_a.round().clip(0, 255).astype(np.uint8), TPS(D, S, reg=reg)).astype(np.float32)
    return out, len(keep)


def load_depth(path):
    d = np.asarray(Image.open(path))
    return d.astype(np.float32) / (65535.0 if d.dtype == np.uint16 or d.max() > 255 else 255.0)


# ───────────── ControlNet inpaint ─────────────

_CN = {}


def pipeline_cn(cache, which="small"):
    if _CN.get("which") != which:
        _CN.clear()
    if "p" not in _CN:
        import torch
        from diffusers import ControlNetModel, StableDiffusionXLControlNetInpaintPipeline
        dev, dt = LG.device_dtype()
        rid, rev, var = CN_MODELS[which]
        cn = ControlNetModel.from_pretrained(rid, revision=rev, torch_dtype=dt, variant=var, cache_dir=cache)
        p = StableDiffusionXLControlNetInpaintPipeline.from_pretrained(LG.SDXL_INPAINT, revision=LG.SDXL_REVISION, controlnet=cn,
                                                                       torch_dtype=dt, variant="fp16", cache_dir=cache)
        p = p.to(dev)
        p.set_progress_bar_config(disable=True)
        if dev == "cpu":
            torch.set_num_threads(os.cpu_count() or 4)
        _CN["p"], _CN["which"] = p, which
    return _CN["p"]


def release():
    _CN.clear()
    LG._PIPE.clear()
    import gc
    gc.collect()
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass
    try:
        import ctypes
        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except Exception:
        pass


def inpaint_cn(a, mask, depth, prompt, *, strength=0.99, steps=25, seed=1, cfg=6.0, cn_scale=0.7, cn_end=0.8,
               feather=6, grow=12, cache="hf", window=None, size=None, which="small", negative=None):
    """Like localgen.inpaint, with `depth` (HxW float 0..1, near = 1) as the ControlNet image.
    `size`: (w, h) the window is resized to for the model (e.g. full-figure canvases), then back."""
    import torch
    H, W = a.shape[:2]
    grey = LG.on_grey(a)
    mk = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * grow + 1))
    soft = np.asarray(mk.filter(ImageFilter.GaussianBlur(feather))).astype(np.float32)[..., None] / 255
    wh = 1024 if size is None else H
    if window is None:
        ys = np.where(np.asarray(mk).any(1))[0]
        y0 = int(min(max(ys.min() - 64, 0), H - wh)) if len(ys) else H - wh
    else:
        y0 = window
    box = (0, y0, W, y0 + wh)
    img = Image.fromarray(grey.round().clip(0, 255).astype(np.uint8)).crop(box)
    msk = mk.crop(box)
    # `depth`: H×W float (depth ControlNet) or H×W×3 uint8 control image (pose skeleton)
    ctl = (Image.fromarray(np.asarray(depth, np.uint8)) if np.ndim(depth) == 3 else
           Image.fromarray((np.clip(depth, 0, 1) * 255).astype(np.uint8)).convert("RGB")).crop(box)
    mw, mh = (W, wh) if size is None else size
    if size is not None:
        img, msk, ctl = img.resize(size, Image.LANCZOS), msk.resize(size, Image.BILINEAR), ctl.resize(size, Image.BILINEAR)
    out = pipeline_cn(cache, which)(prompt=prompt, negative_prompt=negative or LG.NEGATIVE, image=img, mask_image=msk, control_image=ctl,
                             height=mh, width=mw, num_inference_steps=steps, strength=strength, guidance_scale=cfg,
                             controlnet_conditioning_scale=cn_scale, control_guidance_end=cn_end,
                             generator=torch.Generator().manual_seed(seed)).images[0]
    if size is not None:
        out = out.resize((W, wh), Image.LANCZOS)
    gen = grey.copy()
    gen[y0: y0 + wh] = np.asarray(out.convert("RGB")).astype(np.float32)
    res = grey * (1 - soft) + gen * soft
    outside = soft[..., 0] == 0
    assert np.array_equal(res[outside], grey[outside]), "pixels outside the mask changed"
    return res, soft[..., 0]


# ───────────── seam harmonisation ─────────────

def harmonize(res, orig_grey, soft, region, band=(4, 28), reach=90, chroma_only=False):
    """Seam colour harmonisation on `region` (bool, e.g. skin inside the mask near the head).

    The offset orig − result is measured where the original is still a valid reference (the band just inside the
    mask edge, `band` px from it, inside `region`: there the original shows the same skin the model repainted),
    smoothed into a field (normalised convolution), and added with a weight that fades with the distance from
    the edge (1 at the edge, 0 at `reach` px). Returns the corrected image and the mean |offset| applied."""
    inside = soft > 0.999
    d = dist_inside(inside, reach + 10)
    ring = inside & region & (d >= band[0]) & (d <= band[1])
    if ring.sum() < 50:
        return res, 0.0
    off = np.where(ring[..., None], orig_grey - res, 0).astype(np.float32)
    wsum = blur(ring.astype(np.float32), 18)
    field = blur(off, 18) / np.maximum(wsum[..., None], 1e-3)
    # carry the field further where wsum is tiny (normalised convolution at a larger radius)
    far = blur(off, 60) / np.maximum(blur(ring.astype(np.float32), 60)[..., None], 1e-3)
    mix = np.clip(wsum / 0.15, 0, 1)[..., None]
    field = field * mix + far * (1 - mix)
    if chroma_only:
        field = field - field.mean(-1, keepdims=True)
    fade = np.clip(1 - d / reach, 0, 1) * inside * region
    out = res + field * fade[..., None]
    return out.clip(0, 255), float(np.abs(off[ring]).mean())


# ───────────── alpha without third-party weights ─────────────

def key_alpha(rgb, prior=None, lo=6.0, hi=26.0, keep=None, keep_alpha=None):
    """Alpha from the flat grey backdrop (#808080 asked in every prompt; the model paints it with slow drift).

    1. background model: pixels within `lo` of the backdrop grey (and outside `prior`, if given) → a smooth
       field B(x, y) by normalised convolution (follows the drift / banding);
    2. alpha = clip((|rgb − B| − lo) / (hi − lo)) per pixel (Euclidean RGB distance);
    3. holes inside the figure filled (connected background regions not touching the canvas border are not
       background), then a 1-px soft edge;
    4. where `keep` (bool) is True, `keep_alpha` is used unchanged (the master's own alpha where nothing changed).
    `prior`: optional bool mask that is certainly figure (e.g. the eroded MPFB2 silhouette)."""
    from scipy.ndimage import binary_fill_holes
    rgb = rgb.astype(np.float32)
    g = np.full(3, LG.GREY, np.float32)
    near = np.linalg.norm(rgb - g, axis=-1) < 18
    if prior is not None:
        near &= ~prior
    wsum = blur(near.astype(np.float32), 40)
    B = blur(np.where(near[..., None], rgb, 0), 40) / np.maximum(wsum[..., None], 1e-3)
    B = np.where(wsum[..., None] > 0.02, B, g)
    dist = np.linalg.norm(rgb - B, axis=-1)
    a = np.clip((dist - lo) / (hi - lo), 0, 1)
    solid = binary_fill_holes(a > 0.5)
    a = np.where(solid & (a < 0.5), 1.0, a)  # holes inside the figure (dark grey-ish shadows) are figure
    if prior is not None:
        a = np.maximum(a, prior.astype(np.float32))
    a = a * 255
    if keep is not None:
        a = np.where(keep, keep_alpha, a)
    return a.clip(0, 255)


def unmix(rgb, alpha, bg=None):
    """Colour of semi-transparent pixels without the backdrop: c = (obs − (1 − a)·B) / a."""
    af = alpha[..., None] / 255
    B = LG.GREY if bg is None else bg
    edge = (af > 0.03) & (af < 0.999)
    un = (rgb - (1 - af) * B) / np.maximum(af, 0.03)
    return np.where(edge, un, rgb).clip(0, 255)


# ───────────── local artefact checks ─────────────

def to_lab(rgb):
    from skimage.color import rgb2lab
    return rgb2lab(np.clip(rgb, 0, 255) / 255.0).astype(np.float32)


def skin_family(lab, ref_lab):
    """Pixels that belong to the skin family of this person (hue 15–95°, some chroma, not much darker than the
    reference: excludes the black garment, dark hair and the grey backdrop)."""
    h = np.degrees(np.arctan2(lab[..., 2], lab[..., 1]))
    C = np.hypot(lab[..., 1], lab[..., 2])
    return (h > 15) & (h < 95) & (C > 8) & (lab[..., 0] > ref_lab[0] - 22)


def _ridge(L, band, off=9):
    """Thin-line strength on `band` pixels: how much brighter (or darker) than BOTH the pixels `off` above and below."""
    up = np.roll(L, off, 0)
    dn = np.roll(L, -off, 0)
    pale = np.minimum(L - up, L - dn)
    dark = np.minimum(up - L, dn - L)
    return np.where(band, np.maximum(pale, dark), 0.0)


def seam_line(lab, src_lab, ed, al, ref_lab=None, seg=32, band_px=10):
    """Thin pale/dark line along the top edge of the edit (V3 batch 1: a pale stripe under the jaw that seamDE, a
    jump between two strips, did not see). Ridge of L (L*) in a band of `band_px` around the edge, light-smoothed
    along x, worst 32-px segment, minus the same measure on the master (a natural crease is not a seam)."""
    H, W = ed.shape
    top = ed & ~np.roll(ed, 1, 0)
    band = np.zeros_like(ed)
    for d in range(-band_px // 2, band_px // 2 + 1):
        band |= np.roll(top, d, 0)
    band &= (al > 250) & np.roll(al > 250, 9, 0) & np.roll(al > 250, -9, 0)
    yy = np.mgrid[0:H, 0:W][0]
    band &= (yy > 20) & (yy < H - 20)
    if ref_lab is not None:  # skin on both sides (a beard, a collar or hair against skin is an edge, not a seam)
        sk = skin_family(lab, ref_lab)
        band &= sk & np.roll(sk, 9, 0) & np.roll(sk, -9, 0)
    Lg = blur(lab[..., 0], 1.5)
    Ls = blur(src_lab[..., 0], 1.5)
    rg, rs = _ridge(Lg, band), _ridge(Ls, band)
    worst = 0.0
    for x0 in range(0, W - seg + 1, seg // 2):
        b = band[:, x0:x0 + seg]
        if b.sum() < seg * 2:
            continue
        # per column, the strongest line pixel in the band; segment score = median over columns
        cg = rg[:, x0:x0 + seg].max(0)
        cs = rs[:, x0:x0 + seg].max(0)
        ok = b.any(0)
        if ok.sum() < seg // 2:
            continue
        worst = max(worst, float(np.median(cg[ok]) - np.median(cs[ok])))
    return round(worst, 1)


def _blotch(lab, fam, ref_lab, block):
    worst, bad, tot = 0.0, 0, 0
    H, W = fam.shape
    for y in range(0, H - block + 1, block):
        for x in range(0, W - block + 1, block):
            s = fam[y:y + block, x:x + block]
            if s.mean() < 0.6:
                continue
            tot += 1
            med = np.median(lab[y:y + block, x:x + block][s], 0)
            # chroma distance, plus lightness only beyond ±15 L* (the neck is naturally in shadow under the jaw: the
            # V3 batch-1 formula flagged 33 % of the male master's own neck)
            de = float(np.hypot(med[1] - ref_lab[1], med[2] - ref_lab[2]) + 0.5 * max(0.0, abs(med[0] - ref_lab[0]) - 15))
            worst = max(worst, de)
            bad += de > 12
    return 100.0 * bad / max(tot, 1), worst


def artifacts(img, src_grey, edited, ref_lab, block=24):
    """Local checks on the edited area of an RGBA float image (all measured against the master itself).

    blotchPct / blotchWorstDE  skin blocks (24 px) of the edited area whose median a*b* is far from the head's own
                skin (ΔE on a*b* plus half the L difference, > 12): yellow / green / grey smears.
    offHuePct   % of edited skin pixels whose hue is > 22° from the reference skin (colour fringes, green/yellow
                streaks); the master's own skin is ≈ 0 %.
    chromaNoise high-frequency a*b* noise of the edited skin ÷ the same on the master's skin under the chin
                (under-denoised or "plastic" texture: ≫ 1 or ≪ 1).
    seamDE      along the top edge of the edit inside the figure (head–neck join): the colour jump across the
                edge minus the jump at the same place in the master (shading is not a seam), worst 32-px segment.
    greyResiduePct  opaque edited pixels that are almost exactly the backdrop grey (alpha / un-mix failures).
    """
    H, W = img.shape[:2]
    al = img[..., 3]
    rgb = img[..., :3]
    lab = to_lab(rgb)
    src_lab = to_lab(src_grey)
    ed = (edited > 0.5) & (al > 250)
    fam = skin_family(lab, ref_lab) & ed
    m = {}
    pct, worst = _blotch(lab, fam, ref_lab, block)
    # the same count on the master's own pixels (the male neck is darker and stubbled: 12 % of its own skin blocks
    # read as "blotches"); the check reports the excess over the master
    fam0 = skin_family(src_lab, ref_lab) & ed
    pct0, _ = _blotch(src_lab, fam0, ref_lab, block)
    m["blotchPct"] = round(max(0.0, pct - pct0), 2)
    m["blotchWorstDE"] = round(worst, 1)
    m["_blotchMasterPct"] = round(pct0, 2)
    h = np.degrees(np.arctan2(lab[..., 2], lab[..., 1]))
    hr = float(np.degrees(np.arctan2(ref_lab[2], ref_lab[1])))
    C = np.hypot(lab[..., 1], lab[..., 2])
    wide = ed & (C > 10) & (lab[..., 0] > ref_lab[0] - 22) & (np.abs(h - hr) < 70)  # skin plus its off-hue neighbours
    m["offHuePct"] = round(100.0 * float((wide & (np.abs(h - hr) > 22)).sum()) / max(int(wide.sum()), 1), 2)
    hp = lab - blur(lab, 4)
    n_gen = float(np.sqrt((hp[..., 1] ** 2 + hp[..., 2] ** 2)[fam].mean())) if fam.sum() > 500 else None
    yy = np.mgrid[0:H, 0:W][0]
    ref_rows = (yy > H * 0.42) & (yy < H * 0.6)
    sref = skin_family(src_lab, ref_lab) & ref_rows
    hps = src_lab - blur(src_lab, 4)
    n_src = float(np.sqrt((hps[..., 1] ** 2 + hps[..., 2] ** 2)[sref].mean())) if sref.sum() > 500 else None
    m["chromaNoise"] = round(n_gen / n_src, 2) if n_gen and n_src else None
    seam = 0.0
    col_top = np.full(W, -1)
    any_ed = ed.any(0)
    col_top[any_ed] = ed.argmax(0)[any_ed]
    for x0 in range(0, W - 32 + 1, 32):
        ys = col_top[x0:x0 + 32]
        ys = ys[ys > 20]
        if len(ys) < 16:
            continue
        y = int(np.median(ys))
        if y + 14 >= H:
            continue
        ok_a = al[y - 14:y - 6, x0:x0 + 32] > 250
        ok_b = al[y + 6:y + 14, x0:x0 + 32] > 250
        if ok_a.mean() < 0.8 or ok_b.mean() < 0.8:
            continue
        de = float(np.linalg.norm(np.median(lab[y - 14:y - 6, x0:x0 + 32][ok_a], 0) - np.median(lab[y + 6:y + 14, x0:x0 + 32][ok_b], 0)))
        sa, sb = src_lab[y - 14:y - 6, x0:x0 + 32], src_lab[y + 6:y + 14, x0:x0 + 32]
        de0 = float(np.linalg.norm(np.median(sa.reshape(-1, 3), 0) - np.median(sb.reshape(-1, 3), 0)))
        seam = max(seam, de - de0)
    m["seamDE"] = round(seam, 1)
    m["seamLine"] = seam_line(lab, src_lab, ed, al, ref_lab)
    grey = (np.abs(rgb - LG.GREY).max(-1) < 4) & ed
    m["greyResiduePct"] = round(float(100.0 * grey.sum() / max(ed.sum(), 1)), 3)
    return m


ARTIFACT_THRESHOLDS = {  # review / fail; calibrated on injected defects (AVATAR_PILOT_V3.md §5)
    "blotchPct": (1.0, 4.0),
    "offHuePct": (3.0, 8.0),
    "chromaNoise": (1.8, 2.6),
    "seamDE": (5.0, 9.0),
    "seamLine": (3.0, 5.5),
    "greyResiduePct": (0.2, 1.0),
}


def judge(m):
    fails, reviews = [], []
    for k, (rv, fl) in ARTIFACT_THRESHOLDS.items():
        v = m.get(k)
        if v is None:
            continue
        if v > fl:
            fails.append(f"{k} {v}")
        elif v > rv:
            reviews.append(f"{k} {v}")
    return ("fail" if fails else "review" if reviews else "pass"), fails, reviews


def inject_defects(img, edited, kind, seed=0):
    """Synthetic defects for testing the checks: 'smear' (a yellow-green blotch on the edited skin), 'seam' (a
    colour step along the top of the edit), 'grey' (a patch of backdrop grey inside the figure)."""
    rng = np.random.default_rng(seed)
    out = img.copy()
    H, W = img.shape[:2]
    ed = (edited > 0.5) & (img[..., 3] > 250)
    ys, xs = np.where(ed)
    if kind == "smear":
        i = rng.integers(len(ys))
        cy, cx = ys[i], xs[i]
        yy, xx = np.mgrid[0:H, 0:W]
        w = np.exp(-(((yy - cy) / 30.0) ** 2 + ((xx - cx) / 45.0) ** 2))[..., None] * ed[..., None]
        out[..., :3] = out[..., :3] * (1 - 0.55 * w) + np.array([190, 180, 70], np.float32) * 0.55 * w
    elif kind == "seam":
        # a colour step along the real (per-column) top of the edit, 40 px deep
        col_top = np.where(ed.any(0), ed.argmax(0), H)
        rows = np.arange(H)[:, None]
        band = (rows >= col_top[None, :]) & (rows < col_top[None, :] + 40) & ed
        out[..., :3] = np.where(band[..., None], out[..., :3] * np.array([1.12, 0.97, 0.85], np.float32), out[..., :3])
    elif kind == "grey":
        i = rng.integers(len(ys))
        cy, cx = ys[i], xs[i]
        out[max(cy - 20, 0):cy + 20, max(cx - 20, 0):cx + 20, :3] = LG.GREY
    return out.clip(0, 255)
