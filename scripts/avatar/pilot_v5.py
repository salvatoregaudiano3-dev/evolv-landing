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
NEGATIVE = LG.NEGATIVE + (", watch, wristwatch, bracelet, jewelry, ring, necklace, arms behind back, hands behind back,"
                          " hidden hands, crossed arms, hands in pockets, stripes, belt, grey shirt, logo")
WORDS = dict(V4.WORDS)
# V4: "very slender ... thin arms" still gave muscular arms on the man; say what the arms look like, not the gym
WORDS["stocky"] = "a stocky compact build, thick neck, broad shoulders, thick arms, solid waist"
WORDS["very-full"] = "very full plus-size build, round belly, full arms and thighs, broad shoulders"
WORDS["very-slim"] = "a very slender frame, thin soft arms without visible muscle, thin legs, narrow shoulders"
OUTFIT = "solid black crew-neck t-shirt, black knee-length shorts, barefoot"  # V4 wording: 20 CLIP tokens
SKIN_VERSION = 15
GARMENT_L = 6.0  # V5: one black for every build (the other tees measure L 5–7; the medium tee came out charcoal, L≈16)


# busts whose first seed put crossed forearms / a hand at the frame bottom despite the negative prompt: new seed
RESEED = {"m_wbust_athletic": 7, "m_wbust_muscular": 7, "f_wbust_muscular": 7}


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
    skinlike = cand & (np.hypot(tgt[..., 1] - ref[1], tgt[..., 2] - ref[2]) < 18)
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
    if strokes:  # busts (no fingers in frame): opaque strokes up to 8 px wide go too
        thin |= fig & ~binary_opening(fig, np.ones((9, 9), bool))
    if base_alpha is not None:
        thin &= base_alpha == 0
    else:
        thin[:int(chin_y) + 20] = False
    out[thin, 3] = 0
    return out, int((drop & (a > 0)).sum() + bd.sum() + thin.sum())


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
        return (V3.bust_setup if job["view"] == "bust" else V3.full_setup).garment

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
                                          cn_scale=self.pose_scale, cn_end=self.pose_end, negative=NEGATIVE, **kw)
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
        super().finish(birefnet=False)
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
            base_a = a[..., 3]
            lvl = int(np.median(base_a[base_a >= 245])) if (base_a >= 245).any() else 255
            out, specks = clean_fringe(out, chin, solid=lvl, base_alpha=base_a, strokes=bool(job.get("wide")))
            shifts["solidAlpha"] = lvl
            shifts["fringeSpecks"] = specks
            out = decontaminate(out, chin)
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

    def view_anchors(self, job):
        info = json.load(open(V3.guide_paths(self.guides, job["g"], job["build"], job["view"])[2]))
        return info[job["view"]]["anchors_px"]

    def qa(self):
        """V3 checks (identity core, artifacts, silhouette) + the V5 checks (qa_v5.py), same thresholds for all."""
        import qa_v5 as Q
        import qa_v6 as Q6
        self._skin_models = {}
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
    ap.add_argument("--stage", default="all", choices=["all", "generate", "finish", "qa", "retouch"])
    a = ap.parse_args(argv)
    p = PilotV5(a.work, a.guides, a.steps, a.cache, a.only, log=lambda s: print(s, flush=True),
                pose_scale=a.pose_scale, pose_end=a.pose_end, seed_off=a.seed_off)
    if a.stage in ("all", "generate"):
        p.generate()
    if a.stage == "retouch":
        p.retouch_wrists()
        p.finish(birefnet=False)
    if a.stage in ("all", "finish"):
        p.finish(birefnet=False)
    if a.stage in ("all", "finish", "qa", "retouch"):
        p.sheets(p.qa())
    if a.stage == "all":
        print("ALL_DONE", flush=True)


if __name__ == "__main__":
    main()
