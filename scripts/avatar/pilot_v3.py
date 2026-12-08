#!/usr/bin/env python3
"""EVOLV avatar pilot V3: MPFB2 geometry + depth ControlNet + SDXL inpainting on the original masters.

Experiments (not production): the 8 bust bases per gender, the same t-shirt on several builds (garment
consistency) and full figures built around the original head. Every stage checkpoints per image.

  python3 -I scripts/avatar/pilot_v3.py --work DIR --guides MPFB_DIR [--steps 25] [--only NAME ...] [--stage all]

MPFB_DIR: render_guides.py output rendered with --spec (calibrated builds), files <g>_<build>@<g>_{bust,full}_*.
Stages: generate → finish (harmonise, colour, alpha) → qa → sheets. See AVATAR_PILOT_V3.md.
"""
import argparse
import hashlib
import json
import os
import sys
import time

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hybrid as HY  # noqa: E402
import localgen as LG  # noqa: E402
import pilot as P  # noqa: E402

VERSION = 5
FINISH_VERSION = 2  # finish-only changes (alpha clip to the guide) re-run the finish, not the generation
# V6 (AVATAR_BODY_V6.md): the skin colour step selected pixels with hard thresholds (hue distance < 14 and
# L* > ref − 22). On a shaded thigh the L* threshold runs along iso-lightness lines, so the shift applied on one side
# and not the other drew posterization bands (V5 female legs; the generated image itself is smooth). With
# SOFT_SKIN_WEIGHT the weight is a smooth ramp of hue distance and lightness. Off by default: older pilots unchanged.
SOFT_SKIN_WEIGHT = False


def skin_weight(lab, ref, soft):
    """Soft skin weight (0..1): full below hue distance 12, none above 20; none for the black garment (L* < 12)."""
    from scipy.ndimage import gaussian_filter
    d_ab = np.hypot(lab[..., 1] - ref[1], lab[..., 2] - ref[2])
    w = np.clip((20 - d_ab) / 8, 0, 1) * np.clip((lab[..., 0] - 12) / 8, 0, 1) * (soft > 0.02)
    return gaussian_filter(w.astype(np.float32), 1.5) * soft
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BUILDS = {"m": ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"],
          "f": ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"]}
WORDS = {
    "very-slim": "a very slim narrow frame, slender arms, visible collarbones",
    "slim": "a slim lean frame, slim arms",
    "medium": "an average build, average shoulders and arms",
    "athletic": "an athletic toned build, defined shoulders and arms",
    "muscular": "a muscular build, broad muscular shoulders, big arms, defined chest",
    "stocky": "a stocky broad build, thick neck, broad heavy shoulders, thick arms",
    "curvy": "a curvy build, full bust, soft rounded arms",
    "full": "a full-figured build, soft full arms, soft rounded shoulders",
    "very-full": "a very full plus-size build, soft full neck, broad soft shoulders, full round arms",
}
TEE = "a plain black crew-neck cotton t-shirt with short sleeves"
FULL_GARMENT = {"m": "a plain black crew-neck t-shirt and black knee-length shorts, barefoot",
                "f": "a plain black crew-neck t-shirt and black knee-length shorts, barefoot"}
TEE_BUILDS = BUILDS
FULL_BUILDS = {"m": ["medium", "very-full"], "f": ["medium", "very-full"]}
SEED = 20261207


def jobs():
    out = []
    for g in ("m", "f"):
        for b in BUILDS[g]:
            # the master's own garment (black tee) on every build: same prompt, same seed → garment consistency test
            out.append({"name": f"{g}_bust_tee_{b}", "g": g, "build": b, "view": "bust", "seed": SEED + 1,
                        "prompt": f"portrait of the same {P.PERSON[g]} with {WORDS[b]}, wearing {TEE}, {P.DIGNITY}, {P.STYLE}"})
        for b in FULL_BUILDS[g]:
            out.append({"name": f"{g}_full_base_{b}", "g": g, "build": b, "view": "full", "seed": SEED + 3,
                        "prompt": (f"full body photo of the same {P.PERSON[g]} standing, arms relaxed at the sides, {WORDS[b]}, "
                                   f"wearing {FULL_GARMENT[g]}, {P.DIGNITY}, photorealistic, natural skin, soft studio light, grey background")})
    return out


# ───────────── geometry ─────────────

def guide_paths(gd, g, b, view):
    stem = os.path.join(gd, f"{g}_{b}@{g}")
    return stem + f"_{view}_depth.png", stem + f"_{view}_mask.png", stem + ".json"


def jaw_mask(a, an, depth, margin=48):
    """V3 mask: below the jawline itself (not a wide face ellipse: the master's under-chin shadow left between the
    ellipse and the jaw made a visible stripe, measured seamDE 10–12), limited to the body silhouette + `margin` px
    (the backdrop stays exact grey: no invented backdrop, the grey-key alpha works).
    Protected: the face ellipse above the mouth, and below it an ellipse hugging the jaw (85 % width, ends at the
    chin); the identity core is far inside it."""
    H, W = a.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W]
    cx, cy, rx, ry = LG.face_ellipse(an)
    mouth_y, chin_y = an["mouth"][1], an["chin"][1]
    upper = (((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 < 1) & (yy <= mouth_y)
    jy0 = mouth_y
    jry = chin_y - jy0 + 2
    jrx = 0.85 * rx
    lower = (((xx - cx) / jrx) ** 2 + ((yy - jy0) / jry) ** 2 < 1) & (yy > mouth_y)
    protect = upper | lower | ((yy < mouth_y) & (a[..., 3] > 127))  # hair and ears above the mouth line stay
    body = (depth > 0.04) | (a[..., 3] > 127)
    body = np.asarray(Image.fromarray((body * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * (margin // 2) + 1))
                      .filter(ImageFilter.MaxFilter(2 * (margin // 2) + 1))) > 0
    side = np.abs(xx - cx) > jrx
    m = (yy > mouth_y) & ~protect & body & ~(side & (yy < chin_y - 10))
    # the protected area grows by the inpaint growth (12) + feather: keep the core box clear by construction
    return m


def bust_setup(job, src, an, gd):
    """Warp the master by the MPFB build/medium width ratio, re-map the build's depth onto the warped silhouette."""
    g, b = job["g"], job["build"]
    dp, mp, _ = guide_paths(gd, g, b, "bust")
    _, mmp, _ = guide_paths(gd, g, "medium", "bust")
    gmask = np.asarray(Image.open(mp).convert("L"))
    mmask = np.asarray(Image.open(mmp).convert("L"))
    head_y = an["chin"][1]
    prof = HY.build_profile(gmask, mmask, head_y + 20)
    a = src.copy() if b == "medium" else LG.warp_build(src.copy(), prof, head_y, cx=an["chin"][0], pin=P.pin_of(an))
    depth = HY.load_depth(dp)
    # re-map from inside the jaw (outside the mask) with a long fade: no step in the guide where the mask begins
    aligned, iou = HY.align_guide(depth, gmask, a[..., 3], y_from=int(head_y - 80), y_blend=120)
    mask = jaw_mask(a, an, aligned)
    bust_setup.garment = garment_layout_bust(a, an)
    return a, aligned, mask, {"profile": prof, "guideIoU": iou}


def full_setup(job, src, an, gd):
    """Full figure: the master's head (scaled) placed on the MPFB full-body anchors; everything below the neck
    (and the backdrop) is generated with the build's depth guide. Canvas 1024×2048 (V5 E1: 1:2)."""
    g, b = job["g"], job["build"]
    dp, mp, jp = guide_paths(gd, g, b, "full")
    info = json.load(open(jp))
    A = info["full"]["anchors_px"]
    # similarity (scale + translation, no rotation): master top/eyes/chin → MPFB top/eyes/chin
    pairs = [(an["top"], A["top"]), (an["chin"], A["chin"]), (an["eyeL"], A["eyeR"]), (an["eyeR"], A["eyeL"])]
    S = np.array([p[0] for p in pairs], float)
    D = np.array([p[1] for p in pairs], float)
    s = float(np.sqrt(((D - D.mean(0)) ** 2).sum() / ((S - S.mean(0)) ** 2).sum()))
    t = D.mean(0) - s * S.mean(0)
    W, H = 1024, 2048
    # master rows kept: head and upper neck (V5 "neck_keep" 0.12: the master's neck box showed as a lighter
    # rectangle under the chin, so V5 keeps only the jaw and regenerates the neck)
    cut = an["chin"][1] + float(job.get("neck_keep", 0.45)) * (an["neck"][1] - an["chin"][1])
    head = src.copy()
    head[int(cut):, :, 3] = 0
    im = Image.fromarray(head.round().clip(0, 255).astype(np.uint8), "RGBA")
    nw, nh = int(round(src.shape[1] * s)), int(round(src.shape[0] * s))
    im = im.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    canvas.paste(im, (int(round(t[0])), int(round(t[1]))), im)
    a = np.asarray(canvas).astype(np.float32)
    # the scaled anchors (for identity checks)
    an_f = {k: [v[0] * s + t[0], v[1] * s + t[1]] for k, v in an.items()}
    depth = HY.load_depth(dp)
    gmask = np.asarray(Image.open(mp).convert("L"))
    # neck: re-map the guide rows so its width meets the master's neck at the cut, fading to MPFB by the shoulders
    cut_f = cut * s + t[1]
    sh = (A["shoulderL"][1] + A["shoulderR"][1]) / 2
    target = gmask.copy()
    ext = HY.row_extent(a[int(cut_f) - 3, :, 3])
    if ext:
        for y in range(int(cut_f) - 30, int(sh)):
            ge = HY.row_extent(gmask[y])
            if not ge:
                continue
            k = np.clip((y - (cut_f - 30)) / max(sh - cut_f + 30, 1), 0, 1) ** 1.5
            l = (1 - k) * ext[0] + k * ge[0]
            r = (1 - k) * ext[1] + k * ge[1]
            target[y] = 0
            target[y, int(l):int(r) + 1] = 255
    aligned, iou = HY.align_guide(depth, gmask, target, y_from=int(cut_f) - 30, y_blend=1)
    yy = np.mgrid[0:H, 0:W][0]
    mask = ~((a[..., 3] > 127) & (yy < cut_f - 8))
    # keep the hair outline: grow the protected head area by the inpaint growth so the mask stops at the hair edge
    keep = np.asarray(Image.fromarray(((~mask) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(25))) > 0
    mask = mask & ~(keep & (yy < cut_f - 40))
    body = (aligned > 0.04) | (a[..., 3] > 127)
    mg = int(job.get("margin", 48)) // 2 * 2 + 1  # V4: 17 (the model follows the silhouette more closely)
    body = np.asarray(Image.fromarray((body * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(mg))
                      .filter(ImageFilter.MaxFilter(mg))) > 0 if mg >= 25 else \
        np.asarray(Image.fromarray((body * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(mg))) > 0
    mask = mask & body  # the backdrop stays exact grey (V3 batch 1: the model invented a backdrop shape)
    full_setup.garment = garment_layout_full(aligned > 0.04, A)
    return a, aligned, mask, {"scale": round(s, 4), "offset": [round(float(t[0]), 1), round(float(t[1]), 1)],
                               "anchors": {k: [round(v[0], 1), round(v[1], 1)] for k, v in an_f.items()}, "guideIoU": iou}


def garment_layout_bust(a, an):
    """The master's own garment (dark, opaque pixels below the chin) in the warped master: its layout follows the
    build silhouette because the warp moved it with the body."""
    src_ref = P.reference_skin(a, an)[0]
    lab = P.to_lab(a[..., :3])
    yy = np.mgrid[0:a.shape[0], 0:a.shape[1]][0]
    skin = HY.skin_family(lab, src_ref) | ((lab[..., 0] < 45) & (np.hypot(lab[..., 1], lab[..., 2]) > 9))  # shaded skin too
    g = (a[..., 3] > 127) & ~skin & (yy > an["chin"][1] + 40)
    return np.asarray(Image.fromarray((g * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(9))) > 127


def central_runs(sil, rows):
    out = np.zeros_like(sil)
    W = sil.shape[1]
    for y in rows:
        if y < 0 or y >= sil.shape[0]:
            continue
        xs = np.where(sil[y])[0]
        if not len(xs):
            continue
        cx = int(np.median(xs))
        if not sil[y, cx]:
            continue
        l = cx
        while l > 0 and sil[y, l - 1]:
            l -= 1
        r = cx
        while r < W - 1 and sil[y, r + 1]:
            r += 1
        out[y, l:r + 1] = True
    return out


def garment_layout_full(sil, A):
    """T-shirt and knee-length shorts drawn from the MPFB2 anchors (full view): the colour layout the model
    starts from, so the garment is there from the first step (never a bare body)."""
    H, W = sil.shape
    ysh = (A["shoulderL"][1] + A["shoulderR"][1]) / 2
    ype = A["pelvis"][1]
    ykn = (A["kneeL"][1] + A["kneeR"][1]) / 2
    span = ype - ysh
    yy = np.mgrid[0:H, 0:W][0]
    neck = A["neck"][1]
    sleeves = sil & (yy >= neck + 0.02 * span) & (yy < ysh + 0.32 * span)  # shoulders + short sleeves (whole rows)
    torso = central_runs(sil, range(int(ysh + 0.32 * span), int(ype + 0.08 * span)))
    shorts = central_runs(sil, range(int(ype - 0.1 * span), int(ype + 0.55 * (ykn - ype))))
    # leg gap below the crotch stays: central_runs only keeps the run at the median x, so add the other leg
    legs = sil & (yy >= ype + 0.08 * span) & (yy < ype + 0.55 * (ykn - ype))
    xx = np.mgrid[0:H, 0:W][1]
    cx = A["pelvis"][0]
    hips_w = (A["kneeR"][0] - A["kneeL"][0])
    legs &= np.abs(xx - cx) < abs(hips_w) * 1.1
    # crew neckline: a disc at the neck base is skin
    neckline = ((xx - A["neck"][0]) / (0.09 * span)) ** 2 + ((yy - neck) / (0.06 * span)) ** 2 < 1
    # hands stay skin (V4 batch: hands at shorts height were painted black and the model hid the arms behind the
    # back): a disc around each wrist and the arm below it
    hands = np.zeros_like(sil)
    for k in ("wristL", "wristR"):
        if k in A:
            wx, wy = A[k]
            hands |= ((xx - wx) ** 2 + (yy - wy) ** 2 < (0.13 * span) ** 2)
            hands |= (yy > wy - 0.03 * span) & (np.abs(xx - wx) < 0.08 * span)
    return (((sleeves | torso) & ~neckline) | shorts | legs) & ~hands


def extend_rows(garment, known, sil):
    """Silhouette pixels the warped master does not cover (the build is wider than the warped photo) take the label
    of the nearest covered pixel in the same row: the garment reaches the new body edge."""
    out = garment.copy()
    H, W = sil.shape
    for y in np.where((sil & ~known).any(1))[0]:
        kx = np.where(known[y])[0]
        if not len(kx):
            continue
        for x in np.where(sil[y] & ~known[y])[0]:
            j = kx[np.argmin(np.abs(kx - x))]
            out[y, x] = garment[y, j]
    return out


def body_init(a, mask, depth, src, an, garment=None, sil=None):
    """The image the model starts from, inside the mask: a colour layout. The body silhouette in the head's own
    skin colour, the garment in its colour, both shaded by the MPFB2 depth (soft volumes: belly, chest, arms);
    the backdrop grey outside. Measured (AVATAR_PILOT_V3.md §3): starting from the old pixels SDXL inpainting at
    0.99 keeps the old garment and silhouette; at 1.0 it degenerates; from this layout at 0.99 it follows it."""
    ref, _ = P.reference_skin(src, an)
    skin = P.from_lab(np.array(ref, np.float32)[None, None])[0, 0]
    sil = (depth > 0.04) if sil is None else sil
    if garment is not None and garment.sum() and (a[..., 3] > 127).any():
        yy = np.mgrid[0:a.shape[0], 0:a.shape[1]][0]
        known = (a[..., 3] > 127) & (yy > an["chin"][1] + 40)
        garment = extend_rows(garment, known, sil & (yy > an["chin"][1] + 40))
    shade = (0.72 + 0.38 * np.clip(depth, 0, 1))[..., None]
    col = np.broadcast_to(skin[None, None], a[..., :3].shape).copy()
    if garment is not None:
        col[garment & sil] = np.array([22, 22, 24], np.float32)
        shade = np.where((garment & sil)[..., None], 0.6 + 0.9 * np.clip(depth, 0, 1)[..., None], shade)
    fill = np.dstack([np.clip(col * shade, 0, 255), np.where(sil, 255.0, 0.0)])
    m = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(25))) > 0  # inpaint grows 12
    out = a.copy()
    out[m] = fill[m]
    return out


# ───────────── pilot ─────────────

def inpaint_plain(init, mask, prompt, steps, seed, cache, window=None, size=None, strength=0.99, negative=None):
    """localgen.inpaint (no ControlNet) with the same window / resize options as hybrid.inpaint_cn; returns the
    result and the soft mask (same growth and feather as localgen.inpaint)."""
    mk = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(25))
    soft = np.asarray(mk.filter(ImageFilter.GaussianBlur(6))).astype(np.float32) / 255
    if size is None:
        return LG.inpaint(init, mask, prompt, strength=strength, steps=steps, seed=seed, cache=cache, window=window), soft
    # full figure: run on a resized copy of the whole canvas, paste back at full size, outside pixels exact
    H, W = init.shape[:2]
    small = np.asarray(Image.fromarray(init.round().clip(0, 255).astype(np.uint8), "RGBA").resize(size, Image.LANCZOS)).astype(np.float32)
    msmall = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).resize(size, Image.BILINEAR)) > 127
    import torch
    grey = LG.on_grey(small)
    mk2 = Image.fromarray((msmall * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(17))
    out = LG.pipeline(cache)(prompt=prompt, negative_prompt=negative or LG.NEGATIVE, image=Image.fromarray(grey.round().clip(0, 255).astype(np.uint8)),
                             mask_image=mk2, height=size[1], width=size[0], num_inference_steps=steps, strength=strength,
                             guidance_scale=7.0, generator=torch.Generator().manual_seed(seed)).images[0]
    gen = np.asarray(out.convert("RGB").resize((W, H), Image.LANCZOS)).astype(np.float32)
    big = LG.on_grey(init)
    res = big * (1 - soft[..., None]) + gen * soft[..., None]
    assert np.array_equal(res[soft == 0], big[soft == 0])
    return res, soft


class PilotV3:
    def __init__(self, work, guides, steps=25, cache=None, only=None, log=print, controlnet=None):
        self.work, self.guides, self.steps, self.cache = work, guides, steps, cache
        self.controlnet = controlnet
        self.jobs = [j for j in jobs() if not only or j["name"] in only]
        self.log = log
        for d in ("gen", "rgba", "qa", "sheets"):
            os.makedirs(os.path.join(work, d), exist_ok=True)
        sp = os.path.join(work, "state.json")
        self.state = json.load(open(sp)) if os.path.exists(sp) else {"done": {}, "params": {}}

    def save(self):
        P.write_json(self.state, os.path.join(self.work, "state.json"))

    def master(self, g):
        src = LG.load_rgba(os.path.join(ROOT, "art", "avatar", "masters", f"{g}_bust_master.webp"))
        return src, P.anchors_of(g, src)

    def master_of(self, job):
        """The master a job starts from (pilot_v4: padded onto a wider bust canvas)."""
        return self.master(job["g"])

    def setup(self, job):
        src, an = self.master_of(job)
        return (bust_setup if job["view"] == "bust" else full_setup)(job, src, an, self.guides) + (src, an)

    def generate(self):
        for job in self.jobs:
            fp = hashlib.sha256(json.dumps([job, self.steps, VERSION, LG.SDXL_REVISION, self.controlnet, HY.CN_MODELS.get(self.controlnet or "", ())], sort_keys=True).encode()).hexdigest()[:16]
            key = job["name"] + ":gen"
            if self.state["done"].get(key) == fp:
                continue
            t = time.time()
            a, depth, mask, geo, src, an = self.setup(job)
            kw = {"window": 0, "size": tuple(job["size"])} if "size" in job else \
                ({"window": 0, "size": (768, 1536)} if job["view"] == "full" else {})
            garment = (bust_setup if job["view"] == "bust" else full_setup).garment
            init = body_init(a, mask, depth, src, an, garment=garment)
            if self.controlnet:
                res, soft = HY.inpaint_cn(init, mask, depth, job["prompt"], strength=0.99, steps=self.steps, seed=job["seed"],
                                          cache=self.cache, which=self.controlnet, cn_scale=0.5, cn_end=0.6, **kw)
            else:
                res, soft = inpaint_plain(init, mask, job["prompt"], self.steps, job["seed"], self.cache,
                                          strength=job.get("strength", 0.99), **kw)
            base = os.path.join(self.work, "gen", job["name"])
            P.atomic_save(Image.fromarray(res.round().clip(0, 255).astype(np.uint8)), base + ".png")
            np.save(base + "_soft.npy", (soft * 255).astype(np.uint8))
            np.save(base + "_base.npy", a.round().clip(0, 255).astype(np.uint8))
            Image.fromarray(LG.on_grey(init).round().clip(0, 255).astype(np.uint8)).save(base + "_init.jpg", quality=85)
            Image.fromarray((np.clip(depth, 0, 1) * 255).astype(np.uint8)).save(base + "_guide.png")
            self.state["params"][job["name"]] = {**job, **{k: v for k, v in geo.items()}, "steps": self.steps,
                                                 "model": LG.SDXL_INPAINT, "revision": LG.SDXL_REVISION,
                                                 "controlnet": HY.CN_DEPTH, "controlnetRevision": HY.CN_DEPTH_REVISION,
                                                 "seconds": round(time.time() - t, 1)}
            self.state["done"][key] = fp
            self.state["done"].pop(job["name"] + ":fin", None)
            self.save()
            self.log(f"generated {job['name']} in {time.time() - t:.0f}s")

    def finish(self, birefnet=True):
        HY.release()
        for job in self.jobs:
            key = job["name"] + ":fin"
            if self.state["done"].get(key) == FINISH_VERSION or not os.path.exists(os.path.join(self.work, "gen", job["name"] + ".png")):
                continue
            base = os.path.join(self.work, "gen", job["name"])
            res = np.asarray(Image.open(base + ".png").convert("RGB")).astype(np.float32)
            soft = np.load(base + "_soft.npy").astype(np.float32) / 255
            a = np.load(base + "_base.npy").astype(np.float32)
            src, an = self.master_of(job)
            an_v = self.state["params"][job["name"]].get("anchors", an)
            ref, _ = P.reference_skin(src, an)
            orig = LG.on_grey(a)
            H, W = res.shape[:2]
            yy = np.mgrid[0:H, 0:W][0]
            # 1. seam harmonisation (head–neck join): offset measured on the original skin inside the mask edge
            lab = P.to_lab(res)
            fam = HY.skin_family(lab, ref) & (yy < an_v["chin"][1] + (0.6 * (an_v["chin"][1] - an_v["top"][1])))
            res2, seam_off = HY.harmonize(res, orig, soft, fam & (a[..., 3] > 250))
            # 2. skin colour toward the head's own skin (chroma fully, lightness half), edited skin only
            lab = P.to_lab(res2)
            sk = P.skin_pixels(lab, ref, soft > 0.5)
            if sk.sum() > 500:
                shift = ref - np.median(lab[sk], 0)
                shift[0] *= 0.5
                if SOFT_SKIN_WEIGHT:
                    w = skin_weight(lab, ref, soft)[..., None]
                else:
                    w = (P.skin_pixels(lab, ref, soft > 0.02).astype(np.float32) * soft)[..., None]
                res2 = res2 * (1 - w) + P.from_lab(lab + shift) * w
            # 3. alpha: own grey key where edited (BiRefNet only for comparison), the source alpha where not
            keep = soft <= 0
            alpha = HY.key_alpha(res2, keep=keep, keep_alpha=a[..., 3])
            # the figure cannot be far outside the calibrated body (aligned MPFB guide) or the master: backdrop
            # shapes the model paints in the mask margin (V3 rerun: pale patches beside the shoulders) are cut,
            # with a 10-px ramp starting 14 px outside
            from scipy.ndimage import distance_transform_edt
            gm = np.asarray(Image.open(base + "_guide.png").convert("L")) > 10
            dout = distance_transform_edt(~(gm | (a[..., 3] > 127)))
            alpha = np.where(keep, alpha, alpha * np.clip((24 - dout) / 10, 0, 1))
            if job["view"] == "bust":  # the canvas bottom cuts through the body: it is not an edge of the figure
                alpha[-4:] = alpha[-5]
            cmp = {}
            if birefnet:
                bir = LG.remove_bg(res2.round().clip(0, 255).astype(np.uint8))[..., 3].astype(np.float32)
                ed = soft > 0.5
                a1, b1 = alpha[ed] > 127, bir[ed] > 127
                cmp = {"keyVsBiRefNetIoU": round(float((a1 & b1).sum() / max((a1 | b1).sum(), 1)), 4),
                       "keyVsBiRefNetMeanAbs": round(float(np.abs(alpha[ed] - bir[ed]).mean() / 255), 4)}
            rgb = HY.unmix(res2, alpha)
            rgba = np.dstack([rgb, alpha]).round().clip(0, 255).astype(np.uint8)
            rgba[alpha < 1, :3] = 0
            rgba[keep] = a.astype(np.uint8)[keep]  # never-masked pixels: the source, bit for bit
            P.atomic_save(Image.fromarray(rgba, "RGBA"), os.path.join(self.work, "rgba", job["name"] + ".png"))
            self.state["params"][job["name"]].update({"seamOffsetMean": round(seam_off, 2), **cmp})
            self.state["done"][key] = FINISH_VERSION
            self.save()
            self.log(f"finished {job['name']} {cmp}")

    def qa(self):
        out = {}
        for job in self.jobs:
            p = os.path.join(self.work, "rgba", job["name"] + ".png")
            if not os.path.exists(p):
                continue
            img = np.asarray(Image.open(p).convert("RGBA")).astype(np.float32)
            base = os.path.join(self.work, "gen", job["name"])
            soft = np.load(base + "_soft.npy").astype(np.float32) / 255
            a = np.load(base + "_base.npy").astype(np.float32)
            src, an = self.master_of(job)
            prm = self.state["params"][job["name"]]
            an_v = prm.get("anchors", an)
            ref, _ = P.reference_skin(src, an)
            m = {}
            al = img[..., 3]
            grey = LG.on_grey(img)
            ag = LG.on_grey(a)
            x0, y0, x1, y1 = P.core_box(an_v)
            m["coreMaxDiff"] = float(np.abs(grey[int(y0):int(y1), int(x0):int(x1)] - ag[int(y0):int(y1), int(x0):int(x1)]).max())
            m.update(HY.artifacts(img, ag, soft, ref))
            # geometry: widths at rows below the chin (bust) / at shoulder, waist, hip rows (full), and the silhouette
            # IoU with the aligned guide target
            gm = np.asarray(Image.open(base + "_guide.png").convert("L")) > 10
            rows = yy_rows(job, an_v, prm, self.guides)
            m["widths"] = {k: (int(((al[y] > 127)).sum()) if 0 <= y < al.shape[0] else None) for k, y in rows.items()}
            below = np.arange(al.shape[0])[:, None] > an_v["chin"][1] + 60
            A1, G1 = (al > 127) & below, gm & below
            m["guideSilhouetteIoU"] = round(float((A1 & G1).sum() / max((A1 | G1).sum(), 1)), 4)
            m["skinDE"] = None
            lab = P.to_lab(img[..., :3])
            sk = P.skin_pixels(lab, ref, (soft > 0.5) & (al > 250))
            if sk.sum() > 500:
                m["skinDE"] = round(float(np.linalg.norm(np.median(lab[sk], 0) - ref)), 2)
            status, fails, reviews = HY.judge(m)
            if m["coreMaxDiff"] > 1:
                status, fails = "fail", fails + ["identity core changed"]
            if m["skinDE"] is not None and m["skinDE"] > 6:
                status, fails = "fail", fails + [f"skinDE {m['skinDE']}"]
            r = {"name": job["name"], "status": status, "fails": fails, "reviews": reviews, "metrics": m}
            P.write_json(r, os.path.join(self.work, "qa", job["name"] + ".json"))
            out[job["name"]] = r
            self.log(f"qa {job['name']}: {status} {fails + reviews}")
        return out

    def sheets(self, qa):
        font = None
        for g in ("m", "f"):
            for kind, names, title in (
                    ("bust", [f"{g}_bust_tee_{b}" for b in BUILDS[g]], "8 corporature, busto, stessa t-shirt (stesso prompt e seme)"),
                    ("full", [f"{g}_full_base_{b}" for b in FULL_BUILDS[g]], "figura intera")):
                tiles = []
                for n in names:
                    p = os.path.join(self.work, "rgba", n + ".png")
                    if not os.path.exists(p):
                        continue
                    im = Image.open(p).convert("RGBA")
                    bg = Image.new("RGBA", im.size, (236, 236, 236, 255))
                    bg.alpha_composite(im)
                    tw = 300
                    th = int(tw * im.size[1] / im.size[0])
                    t = Image.new("RGB", (tw, th + 40), (255, 255, 255))
                    t.paste(bg.convert("RGB").resize((tw, th), Image.LANCZOS), (0, 40))
                    d = ImageDraw.Draw(t)
                    q = qa.get(n, {})
                    d.text((6, 4), f"{n.split('_')[-1]}  {q.get('status', '?').upper()}", fill=(0, 0, 0), font=font)
                    d.text((6, 20), ", ".join((q.get("fails", []) + q.get("reviews", []))[:2])[:48], fill=(160, 0, 0), font=font)
                    tiles.append(t)
                if not tiles:
                    continue
                cols = min(len(tiles), 4)
                rows_n = (len(tiles) + cols - 1) // cols
                tw, th = tiles[0].size
                sheet = Image.new("RGB", (tw * cols, th * rows_n + 30), (255, 255, 255))
                ImageDraw.Draw(sheet).text((8, 8), f"EVOLV pilota V3 — {g.upper()} — {title} (SDXL {self.steps} passi, partenza a colori dalla guida MPFB2{' + ControlNet ' + self.controlnet if self.controlnet else ', senza ControlNet'})", fill=(0, 0, 0))
                for i, t in enumerate(tiles):
                    sheet.paste(t, ((i % cols) * tw, 30 + (i // cols) * th))
                sheet.save(os.path.join(self.work, "sheets", f"{g}_{kind}.jpg"), quality=90)


def transfer_test(work, gd, log=print):
    """Garment consistency by construction: the t-shirt generated on `medium` warped onto the other builds with the
    MPFB2 vertex correspondences, compared with the t-shirt generated directly on each build (same prompt, seed).
    Writes sheets/<g>_tee_transfer.jpg and qa/tee_transfer.json."""
    res = {}
    for g in ("m", "f"):
        src = LG.load_rgba(os.path.join(ROOT, "art", "avatar", "masters", f"{g}_bust_master.webp"))
        an = P.anchors_of(g, src)
        ref = os.path.join(work, "rgba", f"{g}_bust_tee_medium.png")
        if not os.path.exists(ref):
            continue
        img_a = np.asarray(Image.open(ref).convert("RGBA")).astype(np.float32)
        bust_setup({"g": g, "build": "medium"}, src, an, gd)
        map_a = HY.align_guide.last_map
        tiles = []
        for b in TEE_BUILDS[g]:
            if b == "medium":
                continue
            gen_p = os.path.join(work, "rgba", f"{g}_bust_tee_{b}.png")
            a_b, _, _, _ = bust_setup({"g": g, "build": b}, src, an, gd)
            map_b = HY.align_guide.last_map
            va = os.path.join(gd, f"{g}_medium@{g}_bust_verts.npz")
            vb = os.path.join(gd, f"{g}_{b}@{g}_bust_verts.npz")
            warped, npts = HY.transfer_garment(img_a, va, vb, map_a, map_b, an["chin"][1], P.pin_of(an))
            # the head and everything above the jaw: the master's own pixels (the head is never warped)
            jaw = int(an["chin"][1])
            warped[:jaw] = a_b[:jaw]
            r = {"controlPoints": npts}
            if os.path.exists(gen_p):
                gen = np.asarray(Image.open(gen_p).convert("RGBA")).astype(np.float32)
                rows = np.arange(gen.shape[0])[:, None] > jaw + 60
                sw, sg = (warped[..., 3] > 127) & rows, (gen[..., 3] > 127) & rows
                tw = sw & (warped[..., :3].mean(-1) < 60)
                tg = sg & (gen[..., :3].mean(-1) < 60)
                r["silhouetteIoU"] = round(float((sw & sg).sum() / max((sw | sg).sum(), 1)), 4)
                r["garmentIoU"] = round(float((tw & tg).sum() / max((tw | tg).sum(), 1)), 4)
                tiles.append((b, gen, warped))
            res[f"{g}_{b}"] = r
            out = np.clip(warped, 0, 255).astype(np.uint8)
            P.atomic_save(Image.fromarray(out, "RGBA"), os.path.join(work, "rgba", f"{g}_bust_teeT_{b}.png"))
            log(f"transfer {g} medium → {b}: {r}")
        if tiles:
            tw_, th_ = 240, 360
            sheet = Image.new("RGB", (tw_ * 2 * len(tiles), th_ + 50), (255, 255, 255))
            d = ImageDraw.Draw(sheet)
            d.text((6, 4), f"{g.upper()} — t-shirt: generata su ogni corporatura (G) / trasferita dalla media con MPFB2 (T)", fill=(0, 0, 0))
            for i, (b, gen, warped) in enumerate(tiles):
                for j, (lab_, im) in enumerate((("G", gen), ("T", warped))):
                    bg = Image.new("RGBA", (im.shape[1], im.shape[0]), (236, 236, 236, 255))
                    bg.alpha_composite(Image.fromarray(np.clip(im, 0, 255).astype(np.uint8), "RGBA"))
                    sheet.paste(bg.convert("RGB").resize((tw_, th_)), ((2 * i + j) * tw_, 50))
                    d.text(((2 * i + j) * tw_ + 6, 30), f"{b} {lab_}", fill=(0, 0, 0))
            sheet.save(os.path.join(work, "sheets", f"{g}_tee_transfer.jpg"), quality=90)
    P.write_json(res, os.path.join(work, "qa", "tee_transfer.json"))
    return res


def yy_rows(job, an, prm, gd):
    if job["view"] == "bust":
        c = int(an["chin"][1])
        return {"neck": c + 120, "shoulder": c + 280, "chest": c + 480, "lower": c + 700}
    info = json.load(open(guide_paths(gd, job["g"], job["build"], "full")[2]))
    A = info["full"]["anchors_px"]
    ysh = (A["shoulderL"][1] + A["shoulderR"][1]) / 2
    return {"shoulder": int(ysh + 0.04 * (A["pelvis"][1] - ysh)), "waist": int(ysh + 0.62 * (A["pelvis"][1] - ysh)),
            "hip": int(A["pelvis"][1] + 0.06 * ((A["kneeL"][1] + A["kneeR"][1]) / 2 - A["pelvis"][1]))}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", required=True)
    ap.add_argument("--guides", required=True)
    ap.add_argument("--steps", type=int, default=25)
    ap.add_argument("--cache")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--stage", default="all", choices=["all", "generate", "finish", "qa", "transfer"])
    ap.add_argument("--no-birefnet", action="store_true")
    ap.add_argument("--controlnet", choices=["small", "xinsir"], help="depth ControlNet (measured worse: off by default)")
    a = ap.parse_args(argv)
    p = PilotV3(a.work, a.guides, a.steps, a.cache, a.only, log=lambda s: print(s, flush=True), controlnet=a.controlnet)
    if a.stage in ("all", "generate"):
        p.generate()
    if a.stage in ("all", "finish"):
        p.finish(birefnet=not a.no_birefnet)
    if a.stage in ("all", "finish", "qa"):
        p.sheets(p.qa())
    if a.stage in ("all", "transfer"):
        transfer_test(a.work, a.guides, log=lambda s: print(s, flush=True))


if __name__ == "__main__":
    main()
