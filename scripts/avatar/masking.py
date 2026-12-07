#!/usr/bin/env python3
"""Automatic layer masks per part kind: region priors from the master anchors, difference vs the master,
matte refinement, occlusion hints. Pure numpy + Pillow (no OpenCV / SciPy: the CI image has neither).

Used by:
- align.py: `stable_prior()` = where an incoming image must still look like its master (the registration is
  measured there, and the changed region is down-weighted iteratively on top of it);
- extract_layer.py: `extract()` for the kinds that had no extraction (face preset = `head`, accessories); the
  five calibrated kinds (hair, beard, top, top-reveal, eyes-closed) keep their own extraction in extract_layer.py
  (their published outputs are byte-identical), they only gain the alignment step in front;
- import_batch.py: `STATUS` decides, per kind, whether an incoming file is extracted now or staged.

Region priors are written in units of the master's own geometry (io = interocular distance, eye line, chin, neck,
ears; full view: shoulders, waist, knees, ankles, ground — views.py BODY_ANCHORS), so they follow a view's scale.

Mask = (difference vs the master, threshold adapted to the variant's own noise on the stable region) ∩ change
prior, then: small specks dropped (morphological opening), holes closed (flood fill from the outside), edges
feathered; for hair-like kinds the soft difference is kept on the edge so single strands stay partly opaque.
The variant's own alpha is always applied on top: over the transparent background the drawing already carries
its matte.

Honesty about validation (see AVATAR_PIPELINE.md §5): every kind marked `extractable` with `validated:
"synthetic"` has been checked only on synthetic edits of the real masters (a known region pasted / recoloured,
then perturbed); its thresholds are recalibrated on the first real delivery. Kinds marked `staged` need a real
image before an extraction can even be defined (or a master/view that does not exist yet).
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# kind → how the pipeline treats it today.
#   extract:   "legacy"  = extract_layer.py's calibrated extraction (real samples, published assets)
#              "masking" = masking.extract() below (region prior + difference), validated on synthetic edits only
#              None      = staged: `blocked` says what unblocks it
STATUS = {
    "hair": {"extract": "legacy", "validated": "real"},
    "beard": {"extract": "legacy", "validated": "real"},
    "top": {"extract": "legacy", "validated": "real"},
    "top-reveal": {"extract": "legacy", "validated": "real"},
    "eyes-closed": {"extract": "legacy", "validated": "synthetic", "note": "eye-region prior + face registration; no real blink image yet"},
    "head": {"extract": "masking", "validated": "synthetic", "note": "face preset: face oval prior ∪ difference; a narrower jaw than the master's leaves master skin visible (reported as `uncovered`, would need a reduced base)"},
    "acc-head": {"extract": "masking", "validated": "synthetic", "note": "glasses / headphones / earrings / cap: difference inside the head prior"},
    "acc-body": {"extract": "masking", "validated": "synthetic", "note": "chain (bust) / watch (full): difference inside the torso prior"},
    "acc-front": {"extract": "masking", "validated": "synthetic", "note": "towel etc.: difference anywhere on the figure"},
    "bottom": {"extract": "masking", "validated": "synthetic", "needsView": "full", "note": "waist-to-ankle prior: needs the full master and its body anchors"},
    "shoes": {"extract": "masking", "validated": "synthetic", "needsView": "full", "note": "ankle-to-ground prior: needs the full master and its body anchors"},
    "hair-back": {"extract": None, "blocked": "hair behind the shoulders is hidden by the base in the master: what to keep cannot be told from a difference; calibrated on the first real long-hair pair"},
    "top-tucked": {"extract": None, "blocked": "tucked top: the waistband seam with the bottom layer is calibrated on a real full-view pair (rule top-tucked-in-leggings)"},
    "acc-back": {"extract": None, "blocked": "backpack straps behind the body: occluded parts need a real sample"},
    "expression": {"extract": None, "blocked": "mouth + brows overlay per skin tone: the region and seam are calibrated on a real expression"},
    "master-tone": {"extract": None, "blocked": "skin-tone base: masters.json has no tone key yet (engine step written on arrival); alignment and exposure are still checked"},
    "master-view": {"extract": None, "blocked": "new view master: its anchors are measured by hand and registered with views.py"},
    "master-build": {"extract": None, "blocked": "body base per build: masters.json has no build key yet (engine step written when the first build base arrives)"},
}

# occlusion hints: what the layer is drawn over / under (asset-schema.ts RASTER_LAYER_ORDER, mirrored by build_parts.LAYER_OF)
OCCLUDES = {
    "hair": {"over": ["head", "beard", "top", "headAcc?"], "under": ["headAcc"], "region": "head"},
    "hair-back": {"over": ["accBack"], "under": ["base"], "region": "shoulders"},
    "beard": {"over": ["head", "lips"], "under": ["hairFront"], "region": "lower face"},
    "head": {"over": ["base", "top"], "under": ["beard", "hairFront", "headAcc", "eyesClosed"], "region": "face"},
    "eyes-closed": {"over": ["head", "eyes"], "under": ["brows", "hairFront"], "region": "eyes"},
    "top": {"over": ["base", "bottom", "shoes"], "under": ["bodyAcc", "head", "beard", "hairFront"], "region": "torso"},
    "top-reveal": {"over": ["base"], "under": ["bodyAcc", "head", "beard", "hairFront"], "region": "torso"},
    "bottom": {"over": ["shoes", "topTucked"], "under": ["top"], "region": "legs"},
    "shoes": {"over": ["base"], "under": ["bottom"], "region": "feet"},
    "acc-head": {"over": ["hairFront"], "under": ["accFront"], "region": "head"},
    "acc-body": {"over": ["top"], "under": ["head", "hairFront"], "region": "torso"},
    "acc-front": {"over": ["*"], "under": [], "region": "figure"},
}

HAIRLIKE = ("hair", "hair-back", "beard", "acc-head")


# ---------------------------------------------------------------------------------------------------- geometry
class Geo:
    """Master geometry of a view from its anchors (px of the view's canvas)."""

    def __init__(self, anc, shape):
        self.h, self.w = shape
        self.a = anc
        self.io = float(abs(anc["eyeR"][0] - anc["eyeL"][0]))
        self.cx = (anc["eyeL"][0] + anc["eyeR"][0]) / 2
        self.eye = (anc["eyeL"][1] + anc["eyeR"][1]) / 2
        self.top, self.mouth, self.chin, self.neck = anc["top"][1], anc["mouth"][1], anc["chin"][1], anc["neck"][1]
        self.earL, self.earR = anc["earL"][0], anc["earR"][0]
        self.body = all(k in anc for k in ("shoulderL", "waist", "kneeL", "ankleL", "ground"))
        self.ys = np.arange(self.h, dtype=np.float32)[:, None]
        self.xs = np.arange(self.w, dtype=np.float32)[None, :]

    def ellipse(self, cx, cy, rx, ry, feather):
        d = np.sqrt(((self.xs - cx) / rx) ** 2 + ((self.ys - cy) / ry) ** 2)
        return np.clip((1 - d) * min(rx, ry) / max(feather, 1e-3) + 0.5, 0, 1)

    def band(self, y0, y1, feather, x0=None, x1=None):
        """1 between y0 and y1 (and x0..x1), linear ramps of `feather` px."""
        f = max(feather, 1e-3)
        v = np.clip(np.minimum(self.ys - y0, y1 - self.ys) / f + 0.5, 0, 1)
        if x0 is not None:
            v = v * np.clip(np.minimum(self.xs - x0, x1 - self.xs) / f + 0.5, 0, 1)
        return np.broadcast_to(v, (self.h, self.w)).astype(np.float32)

    def face_core(self):
        """Brows to chin, cheek to cheek: the part of the face no front part (hair, cap) should touch."""
        return self.ellipse(self.cx, (self.eye + self.chin) / 2, 0.95 * self.io, (self.chin - self.eye) / 2 + 0.35 * self.io, 0.12 * self.io)

    def head_oval(self):
        """The whole head incl. ears and the hairline (top anchor) down to the chin."""
        rx = (self.earR - self.earL) / 2 + 0.2 * self.io
        return self.ellipse((self.earL + self.earR) / 2, (self.top + self.chin) / 2, rx, (self.chin - self.top) / 2 + 0.15 * self.io, 0.15 * self.io)


def change_prior(kind, anc, shape):
    """Soft map (H x W, 0..1) of where a part of `kind` may differ from the master."""
    g = Geo(anc, shape)
    io = g.io
    if kind in ("hair",):
        head = g.band(g.top - 1.2 * io, g.neck + 1.6 * io, 0.3 * io, g.earL - 1.4 * io, g.earR + 1.4 * io)
        return np.clip(head - 0.85 * g.face_core(), 0, 1)
    if kind == "hair-back":
        return g.band(g.eye, g.neck + 3.5 * io, 0.4 * io, g.earL - 2.0 * io, g.earR + 2.0 * io)
    if kind == "beard":
        return g.band(g.eye + 0.3 * io, g.neck + 0.15 * io, 0.15 * io, g.earL - 0.1 * io, g.earR + 0.1 * io)
    if kind in ("eyes-closed",):
        out = np.zeros(shape, np.float32)
        for ex, ey in (anc["eyeL"], anc["eyeR"]):
            out = np.maximum(out, g.ellipse(ex, ey, 0.42 * io, 0.2 * io, 0.06 * io))
        return out
    if kind == "expression":
        return np.maximum(g.band(g.eye - 0.55 * io, g.eye - 0.1 * io, 0.1 * io, g.cx - 1.0 * io, g.cx + 1.0 * io),
                          g.ellipse(g.cx, g.mouth, 0.6 * io, 0.35 * io, 0.1 * io))
    if kind == "head":
        return np.maximum(g.head_oval(), g.band(g.chin - 0.2 * io, g.neck - 0.1 * io, 0.2 * io, g.cx - 0.55 * io, g.cx + 0.55 * io))
    if kind in ("top", "top-reveal", "top-tucked"):
        y1 = (g.a["waist"][1] + 0.8 * io) if g.body and kind == "top-tucked" else g.h + io
        return g.band(g.chin + 0.25 * io, y1, 0.3 * io)
    if kind == "acc-head":
        return g.band(g.top - 0.8 * io, g.chin + 0.9 * io, 0.2 * io, g.earL - 0.9 * io, g.earR + 0.9 * io)
    if kind == "acc-body":
        return g.band(g.chin + 0.2 * io, g.h + io, 0.3 * io)
    if kind == "bottom" and g.body:
        return g.band(g.a["waist"][1] - 0.5 * io, max(g.a["ankleL"][1], g.a["ankleR"][1]) + 0.4 * io, 0.3 * io)
    if kind == "shoes" and g.body:
        return g.band(min(g.a["ankleL"][1], g.a["ankleR"][1]) - 0.7 * io, g.a["ground"][1] + 0.3 * io, 0.2 * io)
    if kind in ("bottom", "shoes"):
        raise ValueError(f"{kind}: needs a view with body anchors (full master)")
    return np.ones(shape, np.float32)  # acc-front, acc-back, master-tone, master-view: anywhere


FACE_REFERENCED = ("hair", "beard", "eyes-closed", "acc-head", "expression")
NECK_REFERENCED = ("top", "top-reveal", "head")


def stable_prior(kind, anc, shape):
    """Reference region an incoming image of `kind` is registered on (weights 0..1).

    Measured on the real deliveries (Dec 2026): a regenerated image is NOT one rigid copy of its master — the head
    is redrawn up to ~12 % larger and ~50 px lower than the body (reports/m_hair_slick.webp.json: scale 0.891).
    So the reference is local, like the calibrated extraction's own registration:
    - face kinds (hair, beard, eyes-closed, head accessories, expression): the face core (brows → chin), minus the
      kind's own change region (beard: lower face; eyes-closed: the eyes);
    - garments and face presets (top, top-reveal, head): the neck and shoulder line (a face preset changes the face,
      a garment the torso; the neck seam is what has to meet the base);
    - full-figure kinds (bottom, shoes, body accessories, new masters): the whole figure minus the change region.
    The pixels that still differ inside the reference are down-weighted iteratively by align.estimate()."""
    g = Geo(anc, shape)
    io = g.io
    ch = change_prior(kind, anc, shape)
    if kind in FACE_REFERENCED:
        ref = np.maximum(g.face_core(), g.ellipse(g.cx, g.eye, 1.3 * io, 0.5 * io, 0.15 * io))
        if kind in ("hair", "acc-head"):  # their change region surrounds / covers the face: the robust weights do the rest
            return ref.astype(np.float32)
        return np.clip(ref * (1 - 0.9 * ch), 0, 1).astype(np.float32)
    if kind in NECK_REFERENCED:
        neck = g.band(g.chin - 0.1 * io, g.neck + 0.15 * io, 0.15 * io, g.cx - 0.9 * io, g.cx + 0.9 * io)
        if kind == "head":
            return np.clip(neck * (1 - 0.9 * g.head_oval()), 0, 1).astype(np.float32)
        return np.maximum(neck, 0.3 * g.head_oval()).astype(np.float32)
    if kind in ("master-tone", "master-view", "master-build", "acc-front", "acc-back"):
        return np.ones(shape, np.float32)
    return np.clip(1 - ch, 0.05, 1).astype(np.float32)


# ---------------------------------------------------------------------------------------------- refinement ops
def _L(a):
    return Image.fromarray(np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8), "L")


def _f(im):
    return np.asarray(im, dtype=np.float32) / 255


def open_close(mask, r_open, r_close):
    """Binary mask (bool) → opened (specks < r_open dropped) then closed (gaps < r_close bridged)."""
    im = _L(mask.astype(np.float32))
    k = lambda r: 2 * int(r) + 1  # noqa: E731
    if r_open >= 1:
        im = im.filter(ImageFilter.MinFilter(k(r_open))).filter(ImageFilter.MaxFilter(k(r_open)))
    if r_close >= 1:
        im = im.filter(ImageFilter.MaxFilter(k(r_close))).filter(ImageFilter.MinFilter(k(r_close)))
    return np.asarray(im) > 127


def fill_holes(mask):
    """Holes = background pixels not connected to the outside (flood fill from a padded corner of the mask's
    bounding box: holes are inside it, and the fill stays small)."""
    ys, xs = np.where(mask)
    if not len(xs):
        return mask.copy()
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    sub = mask[y0:y1, x0:x1]
    pad = np.zeros((sub.shape[0] + 2, sub.shape[1] + 2), np.uint8)
    pad[1:-1, 1:-1] = sub.astype(np.uint8) * 255
    im = Image.fromarray(pad, "L").copy()  # fromarray shares a read-only buffer: floodfill would silently do nothing
    ImageDraw.floodfill(im, (0, 0), 128)
    out = mask.copy()
    out[y0:y1, x0:x1] = np.asarray(im)[1:-1, 1:-1] != 128
    return out


def feather(mask, radius):
    """Soft edge of `radius` px (Gaussian on the 8-bit mask), 0..1 float."""
    im = _L(mask.astype(np.float32))
    return _f(im.filter(ImageFilter.GaussianBlur(radius))) if radius > 0 else _f(im)


def colour_distance(a, b):
    """Per-pixel distance of two RGBA arrays (float 0..255): RGB premultiplied by alpha, plus the alpha change."""
    pa = a[..., :3].astype(np.float32) * (a[..., 3:4] / 255.0)
    pb = b[..., :3].astype(np.float32) * (b[..., 3:4] / 255.0)
    d = np.sqrt(((pa - pb) ** 2).sum(-1) / 3)
    return np.maximum(d, np.abs(a[..., 3].astype(np.float32) - b[..., 3].astype(np.float32)))


def noise_floor(dist, change, figure, q=0.9):
    """Noise level of a redraw: the q-quantile of the difference on the figure OUTSIDE the kind's change prior
    (a regenerated, re-registered image never matches its master exactly, even where nothing was asked to change).
    Falls back to median + 3 MAD over the whole figure when the change prior covers it."""
    w = figure & (change < 0.5)
    if w.sum() >= 1000:
        return float(np.quantile(dist[w], q))
    d = dist[figure] if figure.any() else dist.ravel()
    med = float(np.median(d))
    return med + 3 * 1.4826 * float(np.median(np.abs(d - med)))


# --------------------------------------------------------------------------------------------- mask + extract
def difference_mask(master, aligned, kind, anc, k=2.5, floor=10.0, prior=None):
    """(soft mask 0..1, info) of what `aligned` (already registered on the master) adds for `kind`. `prior`: a custom
    change prior (H x W, 0..1) in place of change_prior(kind) (V5: hair vs the head reference, v5.hair_prior)."""
    m = np.asarray(master.convert("RGBA"))
    v = np.asarray(aligned.convert("RGBA"))
    shape = m.shape[:2]
    dist = colour_distance(m, v)
    dist_s = np.asarray(_L(dist / 255).filter(ImageFilter.GaussianBlur(1.5)), np.float32)
    prior = change_prior(kind, anc, shape) if prior is None else prior
    noise = noise_floor(dist_s, prior, (m[..., 3] > 0) | (v[..., 3] > 0))
    thr = max(floor, k * noise)
    io = Geo(anc, shape).io
    strong = (dist_s > thr) & (prior > 0.5)
    weak = (dist_s > 0.5 * thr) & (prior > 0.25)
    # hysteresis: weak pixels survive when connected (within a few px) to strong ones
    grown = open_close(strong, 0, 0)
    reach = _L(grown.astype(np.float32)).filter(ImageFilter.MaxFilter(2 * max(1, int(0.03 * io)) + 1))
    core = (strong | (weak & (np.asarray(reach) > 127)))
    core = open_close(core, max(1, int(0.012 * io)), max(1, int(0.02 * io)))
    core = fill_holes(core)
    soft = feather(core, 0.012 * io)
    if kind in HAIRLIKE:  # thin strands: keep the graded difference on the edge
        edge = np.clip((dist_s - 0.5 * thr) / max(thr, 1), 0, 1) * (prior > 0.25)
        soft = np.maximum(soft, edge * (feather(core, 0.04 * io) > 0.05))
    soft = soft * np.clip(prior * 2, 0, 1)
    info = {"noise": round(noise, 2), "threshold": round(thr, 2), "coverage": round(float(core.mean()), 5)}
    return soft.astype(np.float32), info


def occlusion(mask, kind, anc, shape):
    """Share of the layer over each master region (face core, head, torso): hints for z-order review."""
    g = Geo(anc, shape)
    tot = float(mask.sum()) or 1.0
    regions = {"faceCore": g.face_core(), "head": g.head_oval(), "torso": g.band(g.chin + 0.25 * g.io, g.h, 1)}
    out = {k: round(float((mask * r).sum()) / tot, 4) for k, r in regions.items()}
    return {"z": OCCLUDES.get(kind, {}), "overlap": out}


def extract(kind, master, aligned, anc):
    """Layer (full canvas RGBA) + report for a `masking` kind. `aligned` is already registered (align.py)."""
    if STATUS.get(kind, {}).get("extract") != "masking":
        raise ValueError(f"{kind}: not a masking kind ({STATUS.get(kind, {}).get('blocked') or 'extract_layer.py'})")
    m = np.asarray(master.convert("RGBA"))
    v = np.asarray(aligned.convert("RGBA")).copy()
    shape = m.shape[:2]
    soft, info = difference_mask(master, aligned, kind, anc)
    rep = {"kind": kind, "mask": info, "validated": STATUS[kind]["validated"]}
    if kind == "head":
        # a face preset is a whole face: the face oval is always taken (a mix of master and preset features on one
        # face reads as a different person), the outer ring only where the drawing changed
        g = Geo(anc, shape)
        core = g.ellipse(g.cx, (g.eye + g.chin) / 2, 1.05 * g.io, (g.chin - g.eye) / 2 + 0.45 * g.io, 0.1 * g.io)
        soft = np.maximum(soft, core * (v[..., 3] > 0))
        # master face pixels the preset does not cover (narrower jaw): visible under the layer → needs a reduced base
        face_m = (m[..., 3] > 200) & (g.head_oval() > 0.5)
        uncovered = face_m & (v[..., 3] < 50)
        rep["uncovered"] = round(float(uncovered.sum()) / max(1.0, float(face_m.sum())), 5)
    alpha = soft * (v[..., 3].astype(np.float32) / 255)
    v[..., 3] = np.clip(alpha * 255 + 0.5, 0, 255).astype(np.uint8)
    v[v[..., 3] == 0, :3] = 0
    rep["occlusion"] = occlusion(alpha, kind, anc, shape)
    rep["coverage"] = round(float((v[..., 3] > 0).mean()), 5)
    if rep["coverage"] == 0:
        raise ValueError(f"{kind}: empty layer (nothing differs from the master inside the {OCCLUDES.get(kind, {}).get('region', 'kind')} prior)")
    return Image.fromarray(v, "RGBA"), rep
