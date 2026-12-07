#!/usr/bin/env python3
"""EVOLV Avatar V5: independent head and body (AVATAR_V5_CONTRACT.md). Pure numpy + Pillow.

  python3 -I scripts/avatar/v5.py process      # (re)compute heads, bodies and V5 parts from art/avatar/v5/
  python3 -I scripts/avatar/v5.py names FILE…  # how each delivery name is read

What lives here (the importer, build_parts.py and v5_lab.py all use it):
- names of the V5 lot (`parse_name`): heads `{g}_bust_face_{pNN}~{tone}`, bases `{g}_{bust|full}_base_{build}[~{tone}]`,
  outfits `{g}_full_outfit-default_{build}`, garments per build `{g}_{view}_{top|bottom}_{id}~{build}`, hair
  `{g}_bust_hair_{id}[~{colour}]`;
- head / body split: the head layer keeps the head above a jaw curve (earL → chin → earR, lowered by OVERLAP),
  feathered; the body layer is the base with alpha 0 above the same curve mapped by the body's `head` affine
  (neck kept), feathered — so the head always overlaps the body by a thin band;
- `head` affine (bust px → view px): bust = similarity registration of the base's face on the V5 head reference;
  full = initial scale from the head width in alpha, then align.py's Gauss-Newton similarity on a crop around
  the face (the reference resampled at that scale) — the same estimator as the importer's registration;
- body anchors from the silhouette (neck, shoulders, waist, wrists, knees, ankles, ground), overridable by hand
  in masters.json (`anchorsManual`);
- extraction of the V5 parts: garments = difference vs the base of the same build (region-limited: torso/arms,
  hips/legs, feet), hair = difference vs the V5 head reference;
- `process()`: everything above from the stored sources (art/avatar/v5/{g}/, art/avatar/lab/{g}/), writes the
  full-canvas layer sources (art/avatar/layers/{g}/v5/), the reference head (art/avatar/masters/{g}_bust_head_p01.webp,
  a NEW file: the original masters are never modified) and the records in masters.json (`heads`,
  `views[view].bodies`) and parts.json (rows with "v5"). Deterministic and idempotent: files are rewritten only
  when their pixels change, the JSON files only when their content changes.

Coordinates: internally 3×3 matrices in pixel-index coordinates (pixel centres on integers). The manifest's
`head` is the SVG/CSS matrix in continuous coordinates (pixel i spans [i, i+1]), i.e. what a browser applies to
an image drawn at its box: [a, b, c, d, e, f] with x' = a·x + c·y + e, y' = b·x + d·y + f.
Status: everything produced here is `experimental` until v5_lab.py --promote records a favourable verdict.
"""
import argparse, copy, json, math, os, re, sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import align as A  # noqa: E402
import masking  # noqa: E402
import views  # noqa: E402

# ───────────── catalogue (mirrors src/avatar-engine/catalog.ts; checked by check_catalogue()) ─────────────
TONES = ("porcelain", "fair", "light", "beige", "warm", "olive", "tan", "bronze", "mocha", "deep")
HAIR_COLOURS = ("jet", "black", "espresso", "darkbrown", "brown", "chestnut", "auburn", "copper", "ash", "honey", "platinum", "silver")
MASTER_TONE = {"m": "warm", "f": "beige"}
# V5 body builds per gender, ordered by silhouette width (AVATAR_INCLUSIVE_PLAN.md §1). The TS catalogue moves to
# these ids (E2); check_catalogue() warns while catalog_ids.ts still lists others.
V5_BUILDS = {
    "m": ("very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"),
    "f": ("very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"),
}
DEFAULT_BUILD = "medium"
OUTFIT_DEFAULT = {"m": (("top", "tee"), ("bottom", "joggers"), ("shoes", "trainers")),
                  "f": (("top", "tee"), ("bottom", "leggings"), ("shoes", "trainers"))}
# what every V5 base already wears (AVATAR_V5_CONTRACT: bodies[key].depicts): the minimal base is the tank (m) /
# sports bra (f, catalogue id "tank" too)
BODY_DEPICTS = {"top": "tank"}
PRESET = re.compile(r"^p\d\d$")

SRC_DIR = "art/avatar/v5"  # delivered V5 sources (lossless, on their view canvas), published as experimental
LAB_DIR = "art/avatar/lab"  # lab-only inputs (hair colour references…): never published
LAYER_DIR = "art/avatar/layers/{g}/v5"  # full-canvas layer sources (qa.source_of of the public files)
PUB_DIR = "public/avatar/raster/{g}/v5"
REFERENCE = "art/avatar/masters/{g}_bust_head_p01.webp"

# head / body cut (units of the interocular distance io of the reference head, bust px)
CUT = {"earDrop": 0.30, "overlap": 0.06, "power": 1.5, "featherPx": 6.0}

NAME = re.compile(r"^(?P<g>[a-z]+)_(?P<view>bust|full)_(?P<slot>face|base|outfit-default|top|bottom|hair)_(?P<id>[a-z0-9]+(?:-[a-z0-9]+)*)"
                  r"(?:~(?P<suf>[a-z]+(?:-[a-z]+)*))?\.(?P<ext>png|webp)$")


def parse_name(f):
    """A (normalised) delivery name → V5 record, None when it is not a V5 name (the V4 importer reads it), or a
    record with "error" when it is a V5 name with a wrong id. Kinds: head, body, outfit, garment, hair, hair-lab."""
    m = NAME.match(f)
    if not m or m["g"] not in views.GENDERS:
        return None
    g, view, slot, id_, suf = m["g"], m["view"], m["slot"], m["id"], m["suf"]
    r = {"g": g, "view": view, "slot": slot, "id": id_, "suffix": suf, "stem": os.path.splitext(f)[0]}
    builds = V5_BUILDS[g]
    if slot == "face":
        if suf is None:
            return None  # V4 face preset (masking head)
        if view != "bust" or not PRESET.match(id_):
            return {**r, "error": f"V5 head: {g}_bust_face_pNN~tone expected"}
        if suf not in TONES:
            return {**r, "error": f"tone {suf}: not a catalogue skin id ({', '.join(TONES)})"}
        return {**r, "kind": "head", "preset": id_, "tone": suf, "key": f"{id_}~{suf}", "reference": id_ == "p01" and suf == MASTER_TONE[g]}
    if slot == "base":
        if id_ not in builds:
            return {**r, "error": f"build {id_}: not a V5 build for {g} ({', '.join(builds)})"}
        if suf is not None and suf not in TONES:
            return {**r, "error": f"tone {suf}: not a catalogue skin id ({', '.join(TONES)})"}
        tone = suf or MASTER_TONE[g]
        return {**r, "kind": "body", "build": id_, "tone": tone, "key": f"{id_}~{suf}" if suf and suf != MASTER_TONE[g] else id_}
    if slot == "outfit-default":
        if view != "full" or suf is not None:
            return {**r, "error": "outfit-default: {g}_full_outfit-default_{build} expected"}
        if id_ not in builds:
            return {**r, "error": f"build {id_}: not a V5 build for {g} ({', '.join(builds)})"}
        return {**r, "kind": "outfit", "build": id_}
    if slot in ("top", "bottom"):
        if suf is None or suf not in builds:
            return None  # V4 garment (or a V4 "~tone" / "~tucked" variant)
        if slot == "bottom" and view == "bust":
            return {**r, "error": "bottom: full view only"}
        return {**r, "kind": "garment", "key": slot, "value": id_, "build": suf}
    if slot == "hair":
        if view != "bust":
            return None
        if suf is None:
            return {**r, "kind": "hair", "value": id_}
        if suf in HAIR_COLOURS:
            return {**r, "kind": "hair-lab", "value": id_, "colour": suf, "lab": True}
        return None
    return None


def source_path(rec, root=None):
    d = LAB_DIR if rec.get("lab") else SRC_DIR
    rel = os.path.join(d, rec["g"], rec["stem"] + ".webp")
    return rel if root in (None, ".", "") else os.path.join(root, rel)


def check_catalogue(ids):
    """Warnings when the TS studio catalogue (catalog_ids.ts) lists other build / tone / hair colour ids."""
    out = []
    studio = (ids or {}).get("studio") or {}
    for g in views.GENDERS:
        s = studio.get(g, {})
        if "build" in s and tuple(s["build"]) != V5_BUILDS[g]:
            out.append(f"{g}: catalog_ids.ts studio builds {s['build']} differ from v5.V5_BUILDS {list(V5_BUILDS[g])} (E2 pending in the TS catalogue)")
        if "skin" in s and tuple(s["skin"]) != TONES:
            out.append(f"{g}: catalogue skin ids {s['skin']} differ from v5.TONES")
        if "hairColor" in s and tuple(s["hairColor"]) != HAIR_COLOURS:
            out.append(f"{g}: catalogue hairColor ids {s['hairColor']} differ from v5.HAIR_COLOURS")
    return out


# ───────────── affine helpers (3×3, index coordinates) ─────────────
def mat(a, b, c, d, e, f):
    return np.array([[a, c, e], [b, d, f], [0, 0, 1]], np.float64)


def sim(scale, rot_deg, tx, ty):
    r = math.radians(rot_deg)
    return mat(scale * math.cos(r), scale * math.sin(r), -scale * math.sin(r), scale * math.cos(r), tx, ty)


def apply(M, pts):
    p = np.asarray(pts, np.float64)
    return p @ M[:2, :2].T + M[:2, 2]


def scale_of(M):
    return float(math.sqrt(abs(np.linalg.det(M[:2, :2]))))


def rotation_of(M):
    return float(math.degrees(math.atan2(M[1, 0], M[0, 0])))


def to_css(M):
    """Index-coordinate matrix → SVG/CSS matrix [a, b, c, d, e, f] in continuous coordinates (see module doc)."""
    Ac = M[:2, :2]
    t = M[:2, 2] + 0.5 - Ac @ np.array([0.5, 0.5])
    return [round(float(v), 6) for v in (Ac[0, 0], Ac[1, 0], Ac[0, 1], Ac[1, 1], t[0], t[1])]


def from_css(m):
    a, b, c, d, e, f = m
    Ac = np.array([[a, c], [b, d]], np.float64)
    t = np.array([e, f]) - 0.5 + Ac @ np.array([0.5, 0.5])
    return np.array([[a, c, t[0]], [b, d, t[1]], [0, 0, 1]], np.float64)


def sim_to_mat(T):
    """align.Sim (x_in = c + R(x_out - c) + t) → 3×3 x_out ↦ x_in."""
    R = np.array([[1 + T.a, -T.b], [T.b, 1 + T.a]])
    c = np.array(T.c, np.float64)
    t = c - R @ c + np.array([T.tx, T.ty])
    return np.array([[R[0, 0], R[0, 1], t[0]], [R[1, 0], R[1, 1], t[1]], [0, 0, 1]])


def warp_affine(img, M_out_to_in, size):
    """PIL image resampled: out(p) = img(M p) (index coords), premultiplied bicubic, transparent outside."""
    Ac, t = M_out_to_in[:2, :2], M_out_to_in[:2, 2]
    tp = t + 0.5 - Ac @ np.array([0.5, 0.5])  # PIL uses corner-origin (continuous) coordinates
    data = (Ac[0, 0], Ac[0, 1], tp[0], Ac[1, 0], Ac[1, 1], tp[1])
    return img.convert("RGBA").convert("RGBa").transform(tuple(size), Image.AFFINE, data, resample=Image.BICUBIC).convert("RGBA")


def warp_to(img, M_src_to_dst, size):
    return warp_affine(img, np.linalg.inv(M_src_to_dst), size)


def rgba_np(im):
    return np.asarray(im.convert("RGBA")) if isinstance(im, Image.Image) else np.asarray(im)


def to_im(a):
    a = np.clip(np.round(a), 0, 255).astype(np.uint8) if a.dtype != np.uint8 else a.copy()
    a[a[..., 3] == 0, :3] = 0
    return Image.fromarray(a, "RGBA")


# ───────────── head / body cut ─────────────
def io_of(anc):
    return float(abs(anc["eyeR"][0] - anc["eyeL"][0]))


def jaw_y(anc, X, extra=0.0):
    """y of the cut curve (bust px) at columns X: from each ear (lowered by earDrop·io: the lobe stays with the
    head) down to the chin, a superellipse of power CUT["power"]; flat at ear level outside the ears. `extra`
    lowers the whole curve (io units)."""
    io = io_of(anc)
    cx, cy = anc["chin"]
    yl = anc["earL"][1] + (CUT["earDrop"] + extra) * io
    yr = anc["earR"][1] + (CUT["earDrop"] + extra) * io
    yc = cy + extra * io
    X = np.asarray(X, np.float64)
    left = X < cx
    hw = np.where(left, max(cx - anc["earL"][0], 1.0), max(anc["earR"][0] - cx, 1.0))
    t = np.abs(X - cx) / hw
    ye = np.where(left, yl, yr)
    p = CUT["power"]
    return np.where(t < 1, ye + (yc - ye) * np.clip(1 - t ** p, 0, 1) ** (1 / p), ye)


def head_weight(anc, X, Y, extra=0.0, feather=CUT["featherPx"]):
    """1 on the head side of the cut curve, 0 on the body side, linear ramp of `feather` px (vertical)."""
    return np.clip((jaw_y(anc, X, extra) - np.asarray(Y, np.float64)) / max(feather, 1e-3) + 0.5, 0, 1)


def head_layer(img, anc):
    """Head-only layer of a head image registered on the reference (bust canvas): alpha × weight above the curve
    lowered by OVERLAP, feathered over featherPx."""
    a = rgba_np(img).astype(np.float64)
    h, w = a.shape[:2]
    X, Y = np.meshgrid(np.arange(w), np.arange(h))
    wt = head_weight(anc, X, Y, CUT["overlap"], CUT["featherPx"])
    out = a.copy()
    out[..., 3] = a[..., 3] * wt
    return to_im(out)


def body_weight(shape, M, ref_anc):
    """Body-side weight (1 - head weight) of a view canvas whose head sits at affine M (bust → view): the cut curve
    is evaluated in bust coordinates, the feather is featherPx view px (≥ 1.5)."""
    h, w = shape
    X, Y = np.meshgrid(np.arange(w, dtype=np.float64), np.arange(h, dtype=np.float64))
    Mi = np.linalg.inv(M)
    Xb = Mi[0, 0] * X + Mi[0, 1] * Y + Mi[0, 2]
    Yb = Mi[1, 0] * X + Mi[1, 1] * Y + Mi[1, 2]
    s = scale_of(M)
    feather = max(1.5, CUT["featherPx"] * min(s, 1.0)) / s
    return 1 - head_weight(ref_anc, Xb, Yb, 0.0, feather)


def body_layer(img, M, ref_anc):
    a = rgba_np(img).astype(np.float64)
    out = a.copy()
    out[..., 3] = a[..., 3] * body_weight(a.shape[:2], M, ref_anc)
    return to_im(out)


# ───────────── silhouette helpers ─────────────
def runs(row):
    """Opaque runs [(x0, x1)] (x1 exclusive) of a boolean row."""
    d = np.diff(np.concatenate([[0], row.astype(np.int8), [0]]))
    return list(zip(np.where(d == 1)[0], np.where(d == -1)[0]))


def run_at(row, x):
    for x0, x1 in runs(row):
        if x0 <= x < x1:
            return x0, x1
    return None


def central_run(row, x, reach=40):
    r = run_at(row, int(round(x)))
    if r:
        return r
    best = None
    for x0, x1 in runs(row):
        d = min(abs(x0 - x), abs(x1 - 1 - x))
        if d <= reach and (best is None or d < best[0]):
            best = (d, (x0, x1))
    return best[1] if best else None


def head_top(alpha, anc):
    io = io_of(anc)
    cx = (anc["eyeL"][0] + anc["eyeR"][0]) / 2
    cols = alpha[:, int(cx - 0.4 * io) : int(cx + 0.4 * io)] > 128
    ys = np.where(cols.any(1))[0]
    return int(ys[0]) if len(ys) else int(anc["top"][1])


def head_extent(alpha, top=None, cx=None, stop=None):
    """(top y, centre x, max width, y of max width) of the head in a silhouette: scanning down from the first opaque
    row, the central run grows to the head's width then narrows at the neck (< 0.8 × the max seen) → stop."""
    sil = alpha > 128
    ys = np.where(sil.any(1))[0]
    if not len(ys):
        raise ValueError("empty silhouette")
    top = int(ys[0]) if top is None else top
    if cx is None:
        xs = np.where(sil[top])[0]
        cx = float(xs.mean())
    best, by, bc = 0, top, cx
    for y in range(top, sil.shape[0] if stop is None else stop):
        r = central_run(sil[y], cx)
        if r is None:
            if y - top > 8:
                break
            continue
        w = r[1] - r[0]
        if w > best:
            best, by, bc = w, y, (r[0] + r[1] - 1) / 2
        elif best > 20 and w < 0.8 * best and y - by > 4:
            break
    return top, bc, best, by


def body_anchors(alpha, M, ref_anc, view):
    """Body anchors from the silhouette of a base (with or without its own head) whose head sits at M."""
    sil = alpha > 128
    h, w = sil.shape
    pts = apply(M, [ref_anc[k] for k in ("top", "chin", "earL", "earR")])
    top_y, chin_y = pts[0][1], pts[1][1]
    cx = float(pts[1][0])
    head_h = max(chin_y - top_y, 8.0)
    ys = np.where(sil.any(1))[0]
    ground = int(ys[-1])
    # neck: narrowest central run below the chin, then the first row where the run widens to 1.6 × that
    y0, y1 = int(chin_y), int(min(h - 1, chin_y + 1.2 * head_h))
    widths = [(y, central_run(sil[y], cx)) for y in range(y0, y1)]
    widths = [(y, r[1] - r[0], r) for y, r in widths if r]
    if not widths:
        raise ValueError("no neck below the chin")
    ymin, wmin, _ = min(widths, key=lambda t: t[1])
    neck_y = next((y for y, wd, _ in widths if y > ymin and wd > 1.6 * wmin), widths[-1][0])
    r = central_run(sil[neck_y], cx)
    out = {"neck": [int(round((r[0] + r[1] - 1) / 2)), int(neck_y)]}
    # shoulders: first row below the neck reaching 92 % of the widest run within one head height
    band = [(y, central_run(sil[y], cx)) for y in range(neck_y, int(min(h - 1, neck_y + 1.0 * head_h)))]
    band = [(y, rr) for y, rr in band if rr]
    wmax = max(rr[1] - rr[0] for _, rr in band)
    ys_, rs = next((y, rr) for y, rr in band if rr[1] - rr[0] >= 0.92 * wmax)
    out["shoulderL"], out["shoulderR"] = [int(rs[0]), int(ys_)], [int(rs[1] - 1), int(ys_)]
    if view != "full":
        return out
    top = int(min(ys[0], top_y))
    H = ground - top
    # waist: narrowest central run in the 33–47 % band of the figure height
    cand = [(y, central_run(sil[y], cx)) for y in range(int(top + 0.33 * H), int(top + 0.47 * H))]
    cand = [(y, rr) for y, rr in cand if rr]
    wy, wr = min(cand, key=lambda t: t[1][1] - t[1][0])
    out["waist"] = [int(round((wr[0] + wr[1] - 1) / 2)), int(wy)]
    # crotch: first transparent pixel on the centre column below the waist
    col = sil[:, int(round(cx))]
    below = np.where(~col[wy:ground])[0]
    crotch = int(wy + below[0]) if len(below) else int(top + 0.52 * H)
    ank_y = int(ground - 0.045 * H)
    knee_y = int((crotch + ank_y) / 2)

    def legs(y):
        rr = runs(sil[y])
        left = [r_ for r_ in rr if (r_[0] + r_[1]) / 2 < cx]
        right = [r_ for r_ in rr if (r_[0] + r_[1]) / 2 >= cx]
        lc = (left[-1][0] + left[-1][1] - 1) / 2 if left else cx - 0.1 * H
        rc = (right[0][0] + right[0][1] - 1) / 2 if right else cx + 0.1 * H
        return int(round(lc)), int(round(rc))

    out["kneeL"], out["kneeR"] = [legs(knee_y)[0], knee_y], [legs(knee_y)[1], knee_y]
    out["ankleL"], out["ankleR"] = [legs(ank_y)[0], ank_y], [legs(ank_y)[1], ank_y]
    rr = runs(sil[crotch])
    if len(rr) >= 3:
        wl, wrr = (rr[0][0] + rr[0][1] - 1) / 2, (rr[-1][0] + rr[-1][1] - 1) / 2
    else:
        wl, wrr = (rr[0][0], rr[-1][1] - 1) if rr else (cx - 0.15 * H, cx + 0.15 * H)
    out["wristL"], out["wristR"] = [int(round(wl)), crotch], [int(round(wrr)), crotch]
    out["ground"] = [int(round(cx)), ground]
    return out


def silhouette_points(alpha, anchors, levels=14):
    """Extra correspondence points for warps: outermost left / right edge at fixed fractions between the neck and
    the lowest anchor (ankles, or the canvas bottom for the bust). Same pose → corresponding points."""
    sil = alpha > 128
    y0 = anchors["neck"][1]
    y1 = max(anchors["ankleL"][1], anchors["ankleR"][1]) if "ankleL" in anchors else sil.shape[0] - 8
    out = {}
    for i in range(levels):
        y = int(round(y0 + (y1 - y0) * (i + 0.5) / levels))
        xs = np.where(sil[y])[0]
        if len(xs):
            out[f"edgeL{i}"] = [int(xs[0]), y]
            out[f"edgeR{i}"] = [int(xs[-1]), y]
    return out


# ───────────── registration ─────────────
def face_prior(anc, shape, ring_only=False):
    """Registration weights of a head: skull + ears (the ring every preset shares) and, unless ring_only, the face."""
    g = masking.Geo(anc, shape)
    oval = g.head_oval()
    core = g.face_core()
    p = np.clip(oval - 0.9 * core, 0, 1) if ring_only else np.maximum(oval, core)
    return p.astype(np.float32)


def register(master, incoming, prior):
    """align.py's estimator with a custom prior: (aligned PIL on master frame, 3×3 master→incoming, report)."""
    master, incoming = master.convert("RGBA"), incoming.convert("RGBA")
    T, metrics, robust = A.estimate(master, incoming, prior)
    w, h = master.size
    snapped = T.max_disp(w, h) < A.LIMITS["snapPx"]
    out = incoming if snapped else A.warp(incoming, T)
    rep = {"transform": T.as_dict(w, h), "snapped": snapped, **metrics}
    return out, sim_to_mat(T) if not snapped else np.eye(3), rep


def patch_residual(ref_im, ref_anc, img_im, M, keys=("eyeL", "eyeR", "mouth")):
    """Geometric residual of a registration (px of the image): phase correlation of small patches of the warped
    reference and the image around face anchors; RMS of the remaining shifts."""
    s = scale_of(M)
    io = io_of(ref_anc) * s
    P = int(max(16, round(0.8 * io / 2) * 2))
    ref_l = rgba_np(ref_im).astype(np.float32)
    img_l = rgba_np(img_im).astype(np.float32)
    luma = lambda a: (0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]) * a[..., 3] / 255  # noqa: E731
    shifts = []
    for k in keys:
        cx, cy = apply(M, [ref_anc[k]])[0]
        x0, y0 = int(round(cx - P)), int(round(cy - P))
        # the reference patch resampled into the image's frame (local crop: fast)
        Mo = np.linalg.inv(M) @ np.array([[1, 0, x0], [0, 1, y0], [0, 0, 1]], np.float64)
        rp = luma(rgba_np(warp_affine(Image.fromarray(ref_l.astype(np.uint8), "RGBA"), Mo, (2 * P, 2 * P))).astype(np.float32))
        ip = img_l[max(0, y0) : y0 + 2 * P, max(0, x0) : x0 + 2 * P]
        if ip.shape[:2] != (2 * P, 2 * P):
            continue
        dx, dy = A.phase_shift(rp, luma(ip))
        shifts.append((dx, dy))
    if not shifts:
        return None
    sh = np.array(shifts)
    return round(float(np.sqrt((sh ** 2).sum(1).mean())), 3)


def head_affine_bust(ref_im, ref_anc, base_im):
    """Bust: similarity registration of the base's face on the reference head (usually near identity)."""
    prior = face_prior(ref_anc, (ref_im.size[1], ref_im.size[0]))
    _, M, rep = register(ref_im, base_im, prior)
    rep["residualPx"] = patch_residual(ref_im, ref_anc, base_im, M)
    return M, rep


def head_affine_full(ref_im, ref_anc, base_im, init=None):
    """Full view: initial scale = head width in the base's alpha / head width of the reference head layer, top of
    head on top of head; then a similarity refinement (align.estimate) of the downscaled reference head on the
    base's head, on a crop around the face."""
    ra = rgba_np(ref_im)
    ba = rgba_np(base_im)
    head_only = rgba_np(head_layer(ref_im, ref_anc))[..., 3]
    rt, rcx, rw, _ = head_extent(head_only, top=head_top(head_only, ref_anc), cx=(ref_anc["eyeL"][0] + ref_anc["eyeR"][0]) / 2)
    bt, bcx, bw, _ = head_extent(ba[..., 3])
    if init is None:
        s0 = bw / max(rw, 1)
        init = mat(s0, 0, 0, s0, bcx - s0 * rcx, bt - s0 * rt)
    s0 = scale_of(init)
    io = io_of(ref_anc) * s0
    side = int(max(192, math.ceil(5.0 * io / 8) * 8))
    fc = apply(init, [[(ref_anc["eyeL"][0] + ref_anc["eyeR"][0]) / 2, (ref_anc["eyeL"][1] + ref_anc["chin"][1]) / 2]])[0]
    H, W = ba.shape[:2]
    ox = int(np.clip(round(fc[0] - side / 2), 0, W - side))
    oy = int(np.clip(round(fc[1] - side / 2), 0, H - side))
    O = np.array([[1, 0, ox], [0, 1, oy], [0, 0, 1]], np.float64)
    Oi = np.linalg.inv(O)
    ref_crop = warp_affine(Image.fromarray(ra, "RGBA"), np.linalg.inv(Oi @ init), (side, side))
    img_crop = Image.fromarray(ba[oy : oy + side, ox : ox + side].copy(), "RGBA")
    anc_c = {k: list(apply(Oi @ init, [v])[0]) for k, v in ref_anc.items()}
    prior = face_prior(anc_c, (side, side))
    T, metrics, _ = A.estimate(ref_crop, img_crop, prior)
    M = O @ sim_to_mat(T) @ Oi @ init
    rep = {"init": {"scale": round(s0, 5), "headWidthRef": int(rw), "headWidthBase": int(bw)}, "refine": {**T.as_dict(side, side), **metrics},
           "residualPx": patch_residual(ref_im, ref_anc, base_im, M)}
    return M, rep


def head_affine(ref_im, ref_anc, base_im, view):
    return head_affine_bust(ref_im, ref_anc, base_im) if view == "bust" else head_affine_full(ref_im, ref_anc, base_im)


# ───────────── part extraction (V5) ─────────────
def garment_regions(anc, shape):
    """Soft region maps (top: torso/arms, bottom: hips/legs, shoes: feet) on a body with full anchors."""
    h, w = shape
    Y = np.arange(h, dtype=np.float64)[:, None] * np.ones((1, w))
    ramp = lambda y0: np.clip((Y - y0) / 3 + 0.5, 0, 1)  # noqa: E731
    io = io_of(anc)
    if "waist" not in anc:  # bust: everything below the chin is the top
        return {"top": ramp(anc["chin"][1] + 0.25 * io)}
    crotch = (anc["kneeL"][1] + anc["kneeR"][1]) / 2 - (anc["ankleL"][1] - anc["kneeL"][1])
    crotch = max(anc["waist"][1] + io, crotch)
    hem = anc["waist"][1] + 0.55 * (crotch - anc["waist"][1])
    ank = min(anc["ankleL"][1], anc["ankleR"][1])
    neck = ramp(anc["chin"][1] + 0.25 * io)
    return {"top": neck * (1 - ramp(hem)), "bottom": ramp(hem) * (1 - ramp(ank)), "shoes": ramp(ank)}


def extract_difference(base_im, img_im, anc, prior_kind="acc-front", prior=None):
    """img registered on base (whole figure, robust weights) then masking.difference_mask (prior: everywhere)."""
    base_im, img_im = base_im.convert("RGBA"), img_im.convert("RGBA")
    h, w = base_im.size[1], base_im.size[0]
    sp = masking.stable_prior(prior_kind, anc, (h, w))
    aligned, M, rep = register(base_im, img_im, sp)
    if prior is None:  # a garment may change anything of the figure below the head (the head is the noise reference)
        prior = np.clip(sum(garment_regions(anc, (h, w)).values()), 0, 1).astype(np.float32)
    soft, info = masking.difference_mask(base_im, aligned, prior_kind, anc, prior=prior)
    return aligned, soft, {"align": rep, "mask": info}


def cut_layer(aligned, soft):
    v = rgba_np(aligned).astype(np.float64).copy()
    v[..., 3] = v[..., 3] * soft
    return to_im(v)


def hair_prior(anc, shape):
    g = masking.Geo(anc, shape)
    io = g.io
    band = g.band(g.top - 1.3 * io, g.neck + 3.5 * io, 0.3 * io, g.earL - 2.2 * io, g.earR + 2.2 * io)
    return np.clip(band - 0.85 * g.face_core(), 0, 1).astype(np.float32)


def extract_hair(ref_im, ref_anc, img_im):
    """Hair layer vs the V5 head reference (face registration, difference inside the hair prior)."""
    shape = (ref_im.size[1], ref_im.size[0])
    aligned, M, rep = register(ref_im, img_im, face_prior(ref_anc, shape))
    soft, info = masking.difference_mask(ref_im, aligned, "hair", ref_anc, prior=hair_prior(ref_anc, shape))
    lay = cut_layer(aligned, soft)
    return lay, {"align": rep, "mask": info, "coverage": round(float((rgba_np(lay)[..., 3] > 0).mean()), 5)}


# ───────────── storage helpers ─────────────
def save_if_changed(im, path, written):
    """Lossless WebP; rewritten only when the decoded pixels change (idempotent builds)."""
    a = rgba_np(im)
    if os.path.exists(path) and np.array_equal(rgba_np(Image.open(path)), a):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(a, "RGBA").save(path, "WEBP", lossless=True, quality=100, method=6, exact=True)
    written.append(path)


def dump_json(obj):
    """JSON with short numeric lists on one line (the hand-written style of masters.json)."""
    s = json.dumps(obj, indent=2, ensure_ascii=False)
    return re.sub(r"\[\s*([-0-9.eE]+(?:,\s*[-0-9.eE]+)*)\s*\]", lambda m: "[" + ", ".join(x.strip() for x in m.group(1).split(",")) + "]", s) + "\n"


def write_json_if_changed(path, obj, written, style="masters"):
    text = dump_json(obj) if style == "masters" else json.dumps(obj, indent=2)
    if os.path.exists(path) and open(path).read() == text:
        return
    with open(path, "w") as f:
        f.write(text)
    written.append(path)


def list_sources(root="."):
    """{g: [V5 records with "path"]} of every stored V5 source (art/avatar/v5 and art/avatar/lab)."""
    out = {g: [] for g in views.GENDERS}
    for d in (SRC_DIR, LAB_DIR):
        for g in views.GENDERS:
            p = os.path.join(root, d, g)
            if not os.path.isdir(p):
                continue
            for f in sorted(os.listdir(p)):
                if not f.endswith(".webp"):
                    continue
                r = parse_name(f)
                if r and "error" not in r:
                    out[g].append({**r, "path": os.path.relpath(os.path.join(p, f), root), "lab": d == LAB_DIR})
    return out


def load_im(path, root="."):
    return Image.open(os.path.join(root, path)).convert("RGBA")


def tone_tag(t):
    return t


def head_paths(g, key):
    p, t = key.split("~")
    name = f"head_{p}_{t}.webp"
    return os.path.join(LAYER_DIR.format(g=g), name), os.path.join(PUB_DIR.format(g=g), name)


def body_paths(g, view, key):
    name = f"{view}_body_{key.replace('~', '_')}.webp"
    return os.path.join(LAYER_DIR.format(g=g), name), os.path.join(PUB_DIR.format(g=g), name)


def part_public(g, view, key, value, build=None):
    name = f"{view}_{key}_{value}" + (f"_{build}" if build else "") + ".webp"
    return os.path.join(PUB_DIR.format(g=g), name)


def lab_layer(g, name):
    return os.path.join(LAB_DIR, g, "layers", name)


def reference(g, masters, root="."):
    """(reference image, anchors) of the V5 head reference, or (None, None)."""
    h = (masters.get(g, {}).get("heads") or {}).get(f"p01~{MASTER_TONE[g]}")
    p = os.path.join(root, REFERENCE.format(g=g))
    if not h or not os.path.exists(p):
        return None, None
    return Image.open(p).convert("RGBA"), h["anchors"]


def full_anchors(face_anc, M, body_anc):
    """Face anchors mapped by the head affine + body anchors (what masking.Geo / QA of a body view need)."""
    out = {k: [int(round(v)) for v in apply(M, [face_anc[k]])[0]] for k in views.FACE_ANCHORS if k != "neck"}
    out.update(body_anc)
    return out


# ───────────── process ─────────────
def process(root=".", config=None, saveable=None, log=print):
    """Recompute every V5 output from the stored sources. Hair stored under art/avatar/lab/ (the importer puts a hair
    id the catalogue does not save yet there) gives a lab-only layer; `saveable` ({g: {"hair": [ids]}}) can force
    the same for ids missing from it. Returns {written, pending}."""
    config = config or os.path.join(root, "scripts", "avatar")
    mpath, ppath = os.path.join(config, "masters.json"), os.path.join(config, "parts.json")
    masters = json.load(open(mpath))
    masters_before = copy.deepcopy(masters)
    parts = json.load(open(ppath))
    reports = os.path.join(config, "reports", "v5", "process")
    written, pending = [], []
    srcs = list_sources(root)
    new_parts = [p for p in parts if not p.get("v5")]
    for g in views.GENDERS:
        recs = srcs[g]
        if not recs:
            masters[g].pop("heads", None)
            for vn in list(masters[g]["views"]):
                if masters[g]["views"][vn].get("v5"):
                    del masters[g]["views"][vn]
                else:
                    masters[g]["views"][vn].pop("bodies", None)
            continue
        bust = masters[g]["views"]["bust"]
        mast_im = load_im(bust["master"], root)
        heads = {}
        # 1. the reference head (p01 at the master tone), registered on the original master: a NEW file
        ref_rec = next((r for r in recs if r["kind"] == "head" and r["reference"]), None)
        ref_im = ref_anc = None
        if ref_rec:
            shape = (mast_im.size[1], mast_im.size[0])
            aligned, M, rep = register(mast_im, load_im(ref_rec["path"], root), face_prior(bust["anchors"], shape))
            ref_im = aligned
            ref_anc = {k: list(v) for k, v in bust["anchors"].items()}
            ref_anc["top"] = [ref_anc["top"][0], head_top(rgba_np(ref_im)[..., 3], ref_anc)]
            save_if_changed(ref_im, os.path.join(root, REFERENCE.format(g=g)), written)
            ref_rec["_reg"] = rep
        for r in recs:
            if r["kind"] != "head":
                continue
            if ref_im is None:
                pending.append(f"{r['stem']}: needs the V5 head reference {g}_bust_face_p01~{MASTER_TONE[g]}")
                continue
            if r["reference"]:
                aligned, rep = ref_im, r["_reg"]
            else:
                shape = (ref_im.size[1], ref_im.size[0])
                aligned, _, rep = register(ref_im, load_im(r["path"], root), face_prior(ref_anc, shape, ring_only=r["preset"] != "p01"))
            lay = head_layer(aligned, ref_anc)
            lsrc, pub = head_paths(g, r["key"])
            save_if_changed(lay, os.path.join(root, lsrc), written)
            prev = (masters_before[g].get("heads") or {}).get(r["key"], {})
            heads[r["key"]] = {"source": r["path"], "layer": lsrc, "src": pub, "preset": r["preset"], "tone": r["tone"],
                               "status": prev.get("status", "experimental"), "anchors": ref_anc,
                               "qa": {"registration": {k: rep[k] for k in ("residual", "inliers") if k in rep}, "transform": rep["transform"]}}
        if heads:
            masters[g]["heads"] = dict(sorted(heads.items()))
        else:
            masters[g].pop("heads", None)
        # 2. bodies (the base without its own head) + head affine + anchors
        bodies = {"bust": {}, "full": {}}
        body_imgs = {}
        for r in recs:
            if r["kind"] != "body":
                continue
            if ref_im is None:
                pending.append(f"{r['stem']}: needs the V5 head reference {g}_bust_face_p01~{MASTER_TONE[g]}")
                continue
            base = load_im(r["path"], root)
            try:
                M, rep = head_affine(ref_im, ref_anc, base, r["view"])
                anc = body_anchors(rgba_np(base)[..., 3], M, ref_anc, r["view"])
            except (ValueError, StopIteration) as e:
                pending.append(f"{r['stem']}: head/anchors not found ({e})")
                continue
            prev = (((masters_before[g]["views"].get(r["view"]) or {}).get("bodies")) or {}).get(r["key"], {})
            manual = prev.get("anchorsManual") or {}
            lay = body_layer(base, M, ref_anc)
            lsrc, pub = body_paths(g, r["view"], r["key"])
            save_if_changed(lay, os.path.join(root, lsrc), written)
            rec = {"source": r["path"], "layer": lsrc, "src": pub, "build": r["build"], "tone": r["tone"], "head": to_css(M),
                   "anchors": {**anc, **manual}, "anchorsAuto": anc, "depicts": dict(BODY_DEPICTS), "status": prev.get("status", "experimental"),
                   "qa": {"headScale": round(scale_of(M), 5), "headRotationDeg": round(rotation_of(M), 4), "registration": rep}}
            if manual:
                rec["anchorsManual"] = manual
            bodies[r["view"]][r["key"]] = rec
            body_imgs[(r["view"], r["key"])] = (base, M, rec["anchors"])
        for vn, b in bodies.items():
            vw = masters[g]["views"].get(vn)
            if not b:
                if vw is not None and vw.get("v5"):
                    del masters[g]["views"][vn]
                elif vw is not None:
                    vw.pop("bodies", None)
                continue
            if vw is None or vw.get("v5"):
                # no V4 full master: the full view is registered from the default build's base (it carries its own
                # head, so V4 composition of this view shows that base as is)
                key = DEFAULT_BUILD if DEFAULT_BUILD in b else sorted(b)[0]
                base, M, anc = body_imgs[(vn, key)]
                masters[g]["views"][vn] = {"master": b[key]["source"], "base": f"public/avatar/raster/{g}/{vn}_base.webp",
                                           "canvas": [base.size[0], base.size[1]], "anchors": full_anchors(ref_anc, M, anc), "v5": True}
            masters[g]["views"][vn]["bodies"] = dict(sorted(b.items()))
        # 3. parts: outfit-default (3 layers per build), garments per build, hair vs the reference
        for r in recs:
            if r["kind"] == "outfit" or r["kind"] == "garment":
                bkey = r["build"]
                if (r["view"], bkey) not in body_imgs:
                    pending.append(f"{r['stem']}: needs {g}_{r['view']}_base_{bkey}")
                    continue
                base, M, anc = body_imgs[(r["view"], bkey)]
                fa = full_anchors(ref_anc, M, anc)
                slots = OUTFIT_DEFAULT[g] if r["kind"] == "outfit" else ((r["key"], r["value"]),)
                for key, value in slots:
                    new_parts.append({"gender": g, "view": r["view"], "key": key, "value": value, "build": bkey,
                                      "part": key if key != "top" else "top", "variant": r["path"],
                                      "out": part_public(g, r["view"], key, value, bkey),
                                      "v5": {"from": r["kind"], "body": f"{r['view']}:{bkey}"}})
            elif r["kind"] == "hair":
                if ref_im is None:
                    pending.append(f"{r['stem']}: needs the V5 head reference")
                    continue
                lab = r["lab"] or (saveable is not None and r["value"] not in (saveable.get(g, {}).get("hair") or []))
                if lab:
                    lay, rep = extract_hair(ref_im, ref_anc, load_im(r["path"], root))
                    save_if_changed(lay, os.path.join(root, lab_layer(g, f"hair_{r['value']}.webp")), written)
                    log(f"lab-only hair layer {g} {r['value']} (not a saveable catalogue id)")
                    continue
                new_parts.append({"gender": g, "view": "bust", "key": "hair", "value": r["value"], "part": "hair", "variant": r["path"],
                                  "out": part_public(g, "bust", "hair", r["value"]), "v5": {"from": "hair", "body": "head"}})
    # extraction of the V5 parts (full-canvas sources + per-part reports)
    os.makedirs(reports, exist_ok=True)
    cache = {}  # an outfit gives 3 rows (top, bottom, shoes) from one registration + difference
    for p in new_parts:
        if p.get("v5"):
            try:
                extract_part(p, masters, root, reports, written, cache)
            except (ValueError, KeyError) as e:
                pending.append(f"{p['variant']} {p['key']}:{p['value']}: extraction failed ({e})")
                p["_drop"] = True
    new_parts = [p for p in new_parts if not p.pop("_drop", False)]
    views.validate(masters)
    write_json_if_changed(mpath, masters, written)
    if new_parts != parts:
        write_json_if_changed(ppath, new_parts, written, style="parts")
    return {"written": written, "pending": pending}


def extract_part(p, masters, root, reports, written, cache=None):
    """Full-canvas layer source of a V5 part row (garment vs its body's base, hair vs the head reference)."""
    import qa
    g = p["gender"]
    out_src = os.path.join(root, qa.source_of(p["out"]))
    img = load_im(p["variant"], root)
    if p["v5"]["from"] == "hair":
        ref_im, ref_anc = reference(g, masters, root)
        lay, rep = extract_hair(ref_im, ref_anc, img)
    else:
        vn, bkey = p["v5"]["body"].split(":")
        b = masters[g]["views"][vn]["bodies"][bkey]
        base = load_im(b["source"], root)
        ref_anc = masters[g]["heads"][f"p01~{MASTER_TONE[g]}"]["anchors"]
        anc = full_anchors(ref_anc, from_css(b["head"]), b["anchors"])
        shape = (base.size[1], base.size[0])
        ck = (p["variant"], p["v5"]["body"])
        if cache is not None and ck in cache:
            aligned, soft, rep = cache[ck]
        else:
            aligned, soft, rep = extract_difference(base, img, anc)
            if cache is not None:
                cache[ck] = (aligned, soft, rep)
        region = garment_regions(anc, shape)[p["key"] if p["key"] in ("top", "bottom", "shoes") else "top"]
        lay = cut_layer(aligned, soft * region)
    cov = float((rgba_np(lay)[..., 3] > 0).mean())
    if cov == 0:
        raise ValueError("empty layer")
    save_if_changed(lay, out_src, written)
    rep = {"variant": p["variant"], "v5": p["v5"], "coverage": round(cov, 5), **{k: v for k, v in rep.items() if k != "coverage"}}
    path = os.path.join(reports, f"{g}_{os.path.basename(p['out'])}.json")
    write_json_if_changed(path, rep, written, style="parts")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    pr = sub.add_parser("process")
    pr.add_argument("--root", default=".")
    pr.add_argument("--config")
    nm = sub.add_parser("names")
    nm.add_argument("files", nargs="+")
    a = ap.parse_args(argv)
    if a.cmd == "names":
        for f in a.files:
            print(f, json.dumps(parse_name(os.path.basename(f))))
        return 0
    res = process(a.root, a.config)
    print(f"written {len(res['written'])} file(s); pending {len(res['pending'])}")
    for p in res["pending"]:
        print("pending", p)
    return 0


if __name__ == "__main__":
    sys.exit(main())
