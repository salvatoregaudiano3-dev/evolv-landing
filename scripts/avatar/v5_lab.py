#!/usr/bin/env python3
"""V5 measurement lab: decides hypotheses T1–T6 (AVATAR_INCLUSIVE_PLAN.md §8) from the delivered lot, objectively.

  python3 -I scripts/avatar/v5_lab.py                 # every test → reports/v5/verdicts.json, LAB_REPORT.md, sheets
  python3 -I scripts/avatar/v5_lab.py --only T3,T4    # some tests (the others keep their previous verdict)
  python3 -I scripts/avatar/v5_lab.py --promote       # status changes from the verdicts (build_parts reads them)

Inputs: the V5 sources stored by import_batch.py (art/avatar/v5/{g}/, lab-only: art/avatar/lab/{g}/) and what
v5.process() derived from them (heads, bodies, V5 parts in masters.json / parts.json). Every test lists the files
it needs; when one is absent its verdict is `missing-input` with the exact names to deliver — never a pass.
Thresholds: scripts/avatar/v5_thresholds.json (documented there). Colour maths: colour.py (CIELAB D65, ΔE76 on
luminance-band means, the metric of AVATAR_COLOUR.md §4).

- T1 head tone: LUT (Lab per luminance band) p01 master tone → p01~tone, applied to p02 master tone, vs real p02~tone.
- T2 body tone: the same LUT (→ deep) applied to the full medium base's body skin, vs real full_base_medium~deep.
- T3 garment between builds: thin-plate-spline warp (warp.py) of the nearer anchor build's outfit-default onto
  the in-between build's base anchors, vs the real outfit of that build.
- T4 head graft: the reference head on each base via its `head` affine: registration residual, scale spread,
  head/figure ratio, neck seam, neck continuity, leak; hair layer composited through the graft.
- T5 hair colour: LUT long brown → long~colour applied to bob brown, vs real bob~colour.
- T6 gradual build: shared TPS field, lower build halfway to the upper (head, hands, feet pinned), vs real middle.

A lot is SYNTHETIC when art/avatar/v5/SYNTHETIC exists (the tests build such lots from the masters by known
transforms): its verdicts prove the code, never the hypotheses, and --promote refuses it.
"""
import argparse, json, math, os, sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import colour as C  # noqa: E402
import masking  # noqa: E402
import v5 as V5  # noqa: E402
import warp as W  # noqa: E402

THRESHOLDS = os.path.join(HERE, "v5_thresholds.json")
TESTS = ("T1", "T2", "T3", "T4", "T5", "T6")
SYNTHETIC_MARK = os.path.join(V5.SRC_DIR, "SYNTHETIC")


# ───────────── lot access ─────────────
class Lot:
    def __init__(self, root=".", config=None):
        self.root = root
        self.config = config or os.path.join(root, "scripts", "avatar")
        self.masters = json.load(open(os.path.join(self.config, "masters.json")))
        self.parts = json.load(open(os.path.join(self.config, "parts.json")))
        self.sources = {g: {r["stem"]: r for r in rs} for g, rs in V5.list_sources(root).items()}
        self.synthetic = os.path.exists(os.path.join(root, SYNTHETIC_MARK))
        self._cache = {}

    def p(self, rel):
        return os.path.join(self.root, rel)

    def missing(self, g, stems):
        return [f"{s}.png|webp" for s in stems if s not in self.sources[g]]

    def img(self, rel):
        if rel not in self._cache:
            self._cache[rel] = np.asarray(Image.open(self.p(rel)).convert("RGBA"))
        return self._cache[rel]

    def head(self, g, key):
        h = (self.masters[g].get("heads") or {}).get(key)
        return (self.img(h["layer"]), h["anchors"]) if h else (None, None)

    def ref(self, g):
        h = (self.masters[g].get("heads") or {}).get(f"p01~{V5.MASTER_TONE[g]}")
        if not h:
            return None, None
        return self.img(V5.REFERENCE.format(g=g)), h["anchors"]

    def body(self, g, view, key):
        b = ((self.masters[g]["views"].get(view) or {}).get("bodies") or {}).get(key)
        if not b:
            return None
        return {"rec": b, "layer": self.img(b["layer"]), "base": self.img(b["source"]), "M": V5.from_css(b["head"]), "anchors": b["anchors"]}

    def part(self, g, view, key, value, build=None):
        import qa
        for p in self.parts:
            if p.get("v5") and p["gender"] == g and p.get("view", "bust") == view and p["key"] == key and p["value"] == value and p.get("build") == build:
                return self.img(qa.source_of(p["out"]))
        return None

    def hair(self, g, value, colour=None):
        """Hair layer of a stored style (published part, lab layer, or extracted now from a lab colour input)."""
        if colour is None:
            lay = self.part(g, "bust", "hair", value)
            if lay is not None:
                return lay
            p = V5.lab_layer(g, f"hair_{value}.webp")
            if os.path.exists(self.p(p)):
                return self.img(p)
        stem = f"{g}_bust_hair_{value}" + (f"~{colour}" if colour else "")
        r = self.sources[g].get(stem)
        ref, anc = self.ref(g)
        if r is None or ref is None:
            return None
        key = ("hair", stem)
        if key not in self._cache:
            lay, _ = V5.extract_hair(Image.fromarray(ref, "RGBA"), anc, Image.open(self.p(r["path"])).convert("RGBA"))
            self._cache[key] = np.asarray(lay)
        return self._cache[key]


# ───────────── colour: LUT per luminance band ─────────────
def lab_of(rgba, mask):
    return C.rgb_to_lab(rgba[..., :3][mask].astype(np.float64))


def fit_lut(src, tgt, n=8):
    """Lab LUT from the pixels of one render (src, N×3) to the same subject in another tone/colour (tgt, M×3):
    L* by quantile matching through n equal-count luminance bands (piecewise linear between band means, linear
    extrapolation), a*b* by the per-band mean offset (interpolated along L*). Distribution-based: no pixel
    correspondence is needed (two separate renders are never pixel-registered)."""
    qs = np.linspace(0, 1, n + 1)
    es, et = np.quantile(src[:, 0], qs), np.quantile(tgt[:, 0], qs)
    Ls, Lt, dab = [], [], []
    for i in range(n):
        ms = (src[:, 0] >= es[i]) & (src[:, 0] <= es[i + 1])
        mt = (tgt[:, 0] >= et[i]) & (tgt[:, 0] <= et[i + 1])
        if not ms.any() or not mt.any():
            continue
        s, t = src[ms].mean(0), tgt[mt].mean(0)
        Ls.append(s[0]), Lt.append(t[0]), dab.append(t[1:] - s[1:])
    Ls, Lt, dab = np.array(Ls), np.array(Lt), np.array(dab)
    order = np.argsort(Ls)
    return {"Ls": Ls[order], "Lt": Lt[order], "dab": dab[order]}


def apply_lut(lab, lut):
    Ls, Lt, dab = lut["Ls"], lut["Lt"], lut["dab"]
    L = lab[..., 0]
    out = lab.copy()
    if len(Ls) == 1:
        out[..., 0] = L + (Lt[0] - Ls[0])
    else:
        lo = (Lt[1] - Lt[0]) / max(Ls[1] - Ls[0], 1e-6)
        hi = (Lt[-1] - Lt[-2]) / max(Ls[-1] - Ls[-2], 1e-6)
        out[..., 0] = np.where(L < Ls[0], Lt[0] + (L - Ls[0]) * lo, np.where(L > Ls[-1], Lt[-1] + (L - Ls[-1]) * hi, np.interp(L, Ls, Lt)))
    for c in (0, 1):
        out[..., 1 + c] = lab[..., 1 + c] + np.interp(L, Ls, dab[:, c])
    return out


def compare_bands(derived_lab, real_lab, n=5):
    """ΔE76 between the luminance-band means of the derived and the real pixels (+ σL ratio, clipping)."""
    rgb, clipped = C.lab_to_rgb(derived_lab, clip=False)
    dl = C.rgb_to_lab(np.round(rgb))  # what would be stored (8-bit sRGB)
    de = C.de76(C.bands_lab(dl, n), C.bands_lab(real_lab, n))
    return {"bandDE": [round(float(x), 2) for x in de], "meanDE": round(float(de.mean()), 2), "maxDE": round(float(de.max()), 2),
            "clipPct": round(float(clipped.mean() * 100), 3), "stdRatio": round(float(dl[:, 0].std() / max(real_lab[:, 0].std(), 1e-6)), 3),
            "pixels": [int(len(derived_lab)), int(len(real_lab))]}


def tone_verdict(m, th):
    lo, hi = th["stdRatio"]
    if m["meanDE"] <= th["meanDE"] and m["maxDE"] <= th["maxDE"] and m["clipPct"] <= th["clipPct"] and lo <= m["stdRatio"] <= hi:
        return "pass"
    if m["maxDE"] <= th["maxDE"] and m["clipPct"] <= th["clipPct"]:
        return "review"
    return "fail"


def erode(mask, r=2):
    return np.asarray(Image.fromarray((mask * 255).astype(np.uint8), "L").filter(ImageFilter.MinFilter(2 * r + 1))) > 127


def dilate(mask, r=3):
    return np.asarray(Image.fromarray((mask * 255).astype(np.uint8), "L").filter(ImageFilter.MaxFilter(2 * r + 1))) > 127


def face_skin(rgba, anc):
    """Skin of a face (bust canvas): face core minus eyes, brows and mouth, opaque, eroded 2 px."""
    shape = rgba.shape[:2]
    g = masking.Geo(anc, shape)
    io = g.io
    m = g.face_core() > 0.5
    for ex, ey in (anc["eyeL"], anc["eyeR"]):
        m &= g.ellipse(ex, ey, 0.45 * io, 0.26 * io, 1) < 0.5
        m &= g.ellipse(ex, ey - 0.33 * io, 0.5 * io, 0.17 * io, 1) < 0.5
    m &= g.ellipse(anc["mouth"][0], anc["mouth"][1], 0.55 * io, 0.28 * io, 1) < 0.5
    return erode(m & (rgba[..., 3] >= 250))


def body_skin(rgba, layer_alpha):
    """Skin of a body layer: opaque, below the head, not the dark low-chroma underwear, eroded 2 px."""
    lab = C.rgb_to_lab(rgba[..., :3].astype(np.float64))
    chroma = np.hypot(lab[..., 1], lab[..., 2])
    m = (rgba[..., 3] >= 250) & (layer_alpha >= 250) & ~((chroma < 10) & (lab[..., 0] < 40))
    return erode(m)


def sheet(rows, path, height=256):
    """Contact sheet: each row a list of RGBA arrays shown over mid grey, resized to `height` px tall."""
    out = []
    for r in rows:
        ims = []
        for a in r:
            im = Image.fromarray(a, "RGBA") if a.shape[-1] == 4 else Image.fromarray(a, "RGB").convert("RGBA")
            bg = Image.new("RGBA", im.size, (96, 96, 96, 255))
            im = Image.alpha_composite(bg, im).convert("RGB")
            ims.append(np.asarray(im.resize((max(1, round(im.width * height / im.height)), height), Image.LANCZOS)))
        out.append(ims)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    C.contact_sheet(out, path, scale=1)
    return os.path.basename(path)


def crop_box(alpha, pad=16):
    ys, xs = np.where(alpha > 0)
    if not len(xs):
        return (0, 0, alpha.shape[1], alpha.shape[0])
    return (max(0, xs.min() - pad), max(0, ys.min() - pad), min(alpha.shape[1], xs.max() + pad), min(alpha.shape[0], ys.max() + pad))


def crop(a, box):
    return a[box[1] : box[3], box[0] : box[2]]


def missing(files):
    return {"verdict": "missing-input", "missing": files}


def worst(vs):
    order = ["missing-input", "error", "fail", "review", "pass"]
    vs = [v for v in vs if v]
    return min(vs, key=order.index) if vs else "missing-input"


# ───────────── T1 / T2: tone transfer ─────────────
def t1(lot, g, out_dir, th):
    t = th["tone"]
    mt = V5.MASTER_TONE[g]
    res = {}
    for tone in t["tonesT1"]:
        need = [f"{g}_bust_face_p01~{mt}", f"{g}_bust_face_p01~{tone}", f"{g}_bust_face_p02~{mt}", f"{g}_bust_face_p02~{tone}"]
        miss = lot.missing(g, need)
        if miss:
            res[tone] = missing(miss)
            continue
        imgs = {k: lot.head(g, k) for k in (f"p01~{mt}", f"p01~{tone}", f"p02~{mt}", f"p02~{tone}")}
        if any(v[0] is None for v in imgs.values()):
            res[tone] = {"verdict": "error", "reason": "heads not processed (run import_batch.py / v5.py process)"}
            continue
        px = {k: lab_of(a, face_skin(a, anc)) for k, (a, anc) in imgs.items()}
        lut = fit_lut(px[f"p01~{mt}"], px[f"p01~{tone}"], t["lutBands"])
        m = compare_bands(apply_lut(px[f"p02~{mt}"], lut), px[f"p02~{tone}"], t["bands"])
        m["baselineMeanDE"] = round(float(C.de76(C.bands_lab(px[f"p02~{mt}"], t["bands"]), C.bands_lab(px[f"p02~{tone}"], t["bands"])).mean()), 2)
        # sheet: p02 master tone, derived, real
        a, anc = imgs[f"p02~{mt}"]
        mask = face_skin(a, anc)
        der = a.copy()
        rgb, _ = C.lab_to_rgb_gamut(apply_lut(C.rgb_to_lab(a[..., :3][mask].astype(np.float64)), lut))
        der[..., :3][mask] = np.round(rgb).astype(np.uint8)
        box = crop_box(V5.rgba_np(V5.head_layer(Image.fromarray(a, "RGBA"), anc))[..., 3])
        m["sheet"] = sheet([[crop(a, box), crop(der, box), crop(imgs[f"p02~{tone}"][0], box)]], os.path.join(out_dir, f"T1_{g}_{tone}.webp"))
        m["verdict"] = tone_verdict(m, t)
        res[tone] = m
    res["verdict"] = worst([v["verdict"] for v in res.values()])
    return res


def t2(lot, g, out_dir, th):
    t = th["tone"]
    mt, tone = V5.MASTER_TONE[g], t["toneT2"]
    need = [f"{g}_bust_face_p01~{mt}", f"{g}_bust_face_p01~{tone}", f"{g}_full_base_medium", f"{g}_full_base_medium~{tone}"]
    miss = lot.missing(g, need)
    if miss:
        return missing(miss)
    h0, h1 = lot.head(g, f"p01~{mt}"), lot.head(g, f"p01~{tone}")
    b0, b1 = lot.body(g, "full", "medium"), lot.body(g, "full", f"medium~{tone}")
    if h0[0] is None or h1[0] is None or b0 is None or b1 is None:
        return {"verdict": "error", "reason": "heads / bodies not processed (run import_batch.py / v5.py process)"}
    lut = fit_lut(lab_of(h0[0], face_skin(*h0)), lab_of(h1[0], face_skin(*h1)), t["lutBands"])
    m0, m1 = body_skin(b0["base"], b0["layer"][..., 3]), body_skin(b1["base"], b1["layer"][..., 3])
    s0, s1 = lab_of(b0["base"], m0), lab_of(b1["base"], m1)
    m = compare_bands(apply_lut(s0, lut), s1, t["bands"])
    m["baselineMeanDE"] = round(float(C.de76(C.bands_lab(s0, t["bands"]), C.bands_lab(s1, t["bands"])).mean()), 2)
    der = b0["base"].copy()
    rgb, _ = C.lab_to_rgb_gamut(apply_lut(s0, lut))
    der[..., :3][m0] = np.round(rgb).astype(np.uint8)
    box = crop_box(b0["base"][..., 3])
    m["sheet"] = sheet([[crop(b0["base"], box), crop(der, box), crop(b1["base"], box)]], os.path.join(out_dir, f"T2_{g}.webp"), 512)
    m["verdict"] = tone_verdict(m, t)
    return m


# ───────────── T3: garments between builds ─────────────
def control_points(body, extra=True):
    a = body["anchors"]
    keys = [k for k in ("neck", "shoulderL", "shoulderR", "waist", "wristL", "wristR", "kneeL", "kneeR", "ankleL", "ankleR", "ground") if k in a]
    pts = {k: a[k] for k in keys}
    if extra:
        pts.update(V5.silhouette_points(body["base"][..., 3], a))
    return pts


def matched(pa, pb):
    ks = sorted(set(pa) & set(pb))
    return np.array([pa[k] for k in ks], np.float64), np.array([pb[k] for k in ks], np.float64), ks


def grain(lab, mask):
    L = lab[..., 0]
    hp = L - C.box_blur(L, 3)
    return float(hp[mask].std()) if mask.any() else float("nan")


def underwear(base, layer_alpha, anc):
    lab = C.rgb_to_lab(base[..., :3].astype(np.float64))
    chroma = np.hypot(lab[..., 1], lab[..., 2])
    ys = np.arange(base.shape[0])[:, None]
    return (base[..., 3] >= 250) & (layer_alpha >= 250) & (lab[..., 0] < 30) & (chroma < 10) & (ys > anc["neck"][1])


def outfit_layer(lot, g, build):
    """Union of the outfit-default layers (top over bottom over shoes) of a full-view build, or None."""
    ls = [lot.part(g, "full", k, v, build) for k, v in V5.OUTFIT_DEFAULT[g]]
    if any(l is None for l in ls):
        return None
    out = Image.new("RGBA", (ls[0].shape[1], ls[0].shape[0]), (0, 0, 0, 0))
    for l in (ls[2], ls[1], ls[0]):  # RASTER_LAYER_ORDER: shoes, bottom, top
        out = Image.alpha_composite(out, Image.fromarray(l, "RGBA"))
    return np.asarray(out)


def t3(lot, g, out_dir, th):
    t = th["garment"]
    res = {}
    for target, (lo, hi) in t["pairs"].items():
        need = [f"{g}_bust_face_p01~{V5.MASTER_TONE[g]}"] + [f"{g}_full_base_{b}" for b in (lo, target, hi)] + [f"{g}_full_outfit-default_{b}" for b in (lo, target, hi)]
        miss = lot.missing(g, need)
        if miss:
            res[target] = missing(miss)
            continue
        bodies = {b: lot.body(g, "full", b) for b in (lo, target, hi)}
        outfits = {b: outfit_layer(lot, g, b) for b in (lo, target, hi)}
        if any(v is None for v in bodies.values()) or any(v is None for v in outfits.values()):
            res[target] = {"verdict": "error", "reason": "bodies / outfit layers not processed"}
            continue
        pt = control_points(bodies[target])
        dist = {}
        for b in (lo, hi):
            s, d, _ = matched(control_points(bodies[b]), pt)
            dist[b] = float(np.linalg.norm(s - d, axis=1).mean())
        src_b = min(dist, key=dist.get)  # nearer anchor build (target anchors come from its real base)
        s, d, ks = matched(control_points(bodies[src_b]), pt)
        inv = W.TPS(d, s)  # output (target) → input (source)
        fwd = W.TPS(s, d)
        size = (outfits[target].shape[1], outfits[target].shape[0])
        der = W.warp_image(outfits[src_b], inv, size)
        real = outfits[target]
        da, ra = der[..., 3] >= 128, real[..., 3] >= 128
        iou = float((da & ra).sum() / max((da | ra).sum(), 1))
        src_mask = outfits[src_b][..., 3] >= 128
        ys, xs = np.where(src_mask)
        sel = (ys % 4 == 0) & (xs % 4 == 0)
        sv = W.stretch(fwd, np.stack([xs[sel], ys[sel]], -1))
        st = np.abs(sv - 1)
        dl, rl = C.rgb_to_lab(der[..., :3].astype(np.float64)), C.rgb_to_lab(real[..., :3].astype(np.float64))
        gr = grain(dl, erode(der[..., 3] >= 250)) / max(grain(rl, erode(real[..., 3] >= 250)), 1e-6)
        uw = underwear(bodies[target]["base"], bodies[target]["layer"][..., 3], bodies[target]["anchors"]) & ra
        unc = float((uw & ~da).sum() / max(uw.sum(), 1) * 100)
        sil = dilate((bodies[target]["base"][..., 3] >= 128) | ra, t["outsideDilatePx"])
        outside = float((da & ~sil).sum() / max(da.sum(), 1) * 100)
        m = {"source": src_b, "anchorDistancePx": {k: round(v, 1) for k, v in dist.items()}, "controlPoints": len(ks), "iou": round(iou, 4),
             "grainRatio": round(float(gr), 3), "stretchMax": round(float(st.max()), 4), "stretchP99": round(float(np.percentile(st, 99)), 4),
             "uncoveredPct": round(unc, 3), "outsidePct": round(outside, 3)}
        others = m["grainRatio"] <= t["grainRatio"] and m["stretchMax"] <= t["stretch"] and m["uncoveredPct"] <= t["uncoveredPct"] and m["outsidePct"] <= t["outsidePct"]
        m["verdict"] = "pass" if others and iou >= t["iouPass"] else "review" if others and iou >= t["iouReview"] else "fail"
        base_t = bodies[target]["base"]
        comp = lambda o: np.asarray(Image.alpha_composite(Image.fromarray(base_t, "RGBA"), Image.fromarray(o, "RGBA"))).copy()  # noqa: E731
        diff = np.zeros_like(real)
        diff[..., 3] = 255
        diff[ra & ~da] = (255, 64, 64, 255)
        diff[da & ~ra] = (64, 160, 255, 255)
        diff[da & ra] = (200, 200, 200, 255)
        box = crop_box(base_t[..., 3])
        m["sheet"] = sheet([[crop(comp(real), box), crop(comp(der), box), crop(diff, box)]], os.path.join(out_dir, f"T3_{g}_{target}.webp"), 512)
        res[target] = m
    res["verdict"] = worst([v["verdict"] for v in res.values()])
    return res


# ───────────── T4: head graft ─────────────
def composite(body_layer, head_rgba, M, size):
    head_v = np.asarray(V5.warp_to(Image.fromarray(head_rgba, "RGBA"), M, size))
    comp = Image.alpha_composite(Image.fromarray(body_layer, "RGBA"), Image.fromarray(head_v, "RGBA"))
    return np.asarray(comp), head_v


def head_height(alpha):
    """Top of the silhouette → narrowest neck row below the head (v5.head_extent stops at the neck)."""
    top, cx, wmax, by = V5.head_extent(alpha)
    sil = alpha > 128
    best, ny = None, by
    for y in range(by, min(alpha.shape[0], by + 3 * (by - top + 1))):
        r = V5.central_run(sil[y], cx)
        if r is None:
            break
        w = r[1] - r[0]
        if best is None or w < best:
            best, ny = w, y
        elif w > 1.5 * best:
            break
    return ny - top, top


def seam(comp, base, M, anc, band):
    """Excess ΔE across the head edge (lowered jaw curve, mapped by M) of the composite over the base itself:
    12 sectors along the curve, `band` px on each side along the mapped vertical."""
    io = V5.io_of(anc)
    xs = np.linspace(anc["earL"][0], anc["earR"][0], 240)
    ys = V5.jaw_y(anc, xs, V5.CUT["overlap"])
    P = V5.apply(M, np.stack([xs, ys], -1))
    n = M[:2, :2] @ np.array([0.0, 1.0])
    n /= np.linalg.norm(n)
    lab_c = C.rgb_to_lab(comp[..., :3].astype(np.float64))
    lab_b = C.rgb_to_lab(base[..., :3].astype(np.float64))
    h, w = comp.shape[:2]
    sectors = np.array_split(np.arange(len(P)), 12)
    out = []
    for sec in sectors:
        ins, outs = [], []
        for i in sec:
            for k in range(1, band + 1):
                for lst, sgn in ((ins, -1), (outs, 1)):
                    x, y = np.round(P[i] + sgn * k * n).astype(int)
                    if 0 <= x < w and 0 <= y < h and comp[y, x, 3] >= 250 and base[y, x, 3] >= 250:
                        lst.append((y, x))
        if len(ins) < 6 or len(outs) < 6:
            continue
        yi, xi = np.array(ins).T
        yo, xo = np.array(outs).T
        dc = lab_c[yi, xi].mean(0) - lab_c[yo, xo].mean(0)
        db = lab_b[yi, xi].mean(0) - lab_b[yo, xo].mean(0)
        out.append(float(np.linalg.norm(dc - db)))
    return out


def continuity(comp, head_v, body_layer, base, M, anc):
    """Width step at the junction: max |w_composite − w_base| / w_base over the rows around the row where the mapped
    jaw curve meets the base's neck edges."""
    sil = base[..., 3] > 128
    Mi = np.linalg.inv(M)
    chin = V5.apply(M, [anc["chin"]])[0]
    cx = chin[0]
    best = None
    sio = V5.scale_of(M) * V5.io_of(anc)
    for y in range(int(chin[1]) - int(3 * sio), int(chin[1] + 1.5 * sio)):  # the neck edges cross the curve near or below the chin
        if y < 0:
            continue
        r = V5.central_run(sil[y], cx)
        if r is None:
            continue
        # where the base's own outline at this row lies under the cut curve (body side) on both edges
        ok = []
        for x in (r[0], r[1] - 1):
            xb, yb = V5.apply(Mi, [[x, y]])[0]
            ok.append(yb >= V5.jaw_y(anc, np.array([xb]))[0])
        if all(ok):
            best = y
            break
    if best is None:
        return None
    # silhouette width of the composite vs the base itself on the rows around the crossing (±0.3 head io): a head
    # neck narrower or wider than the body's shows as a step
    ca, half = comp[..., 3] > 128, max(3, int(0.3 * sio))
    worst_r, worst_y = 0.0, best
    for y in range(max(0, best - half), min(sil.shape[0], best + half + 1)):
        rc, rb = V5.central_run(ca[y], cx), V5.central_run(sil[y], cx)
        if not rc or not rb:
            continue
        r = abs((rc[1] - rc[0]) - (rb[1] - rb[0])) / max(rb[1] - rb[0], 1)
        if r >= worst_r:
            worst_r, worst_y = r, y
    rc, rb = V5.central_run(ca[worst_y], cx), V5.central_run(sil[worst_y], cx)
    return {"row": int(best), "worstRow": int(worst_y), "wComposite": int(rc[1] - rc[0]) if rc else None, "wBase": int(rb[1] - rb[0]) if rb else None,
            "ratio": round(float(worst_r), 4)}


def leak(head_v, body_layer, M, anc):
    """Body pixels in the overlap band (between the cut curve and the lowered curve) not covered by the head,
    % of the head area."""
    h, w = body_layer.shape[:2]
    X, Y = np.meshgrid(np.arange(w, dtype=np.float64), np.arange(h, dtype=np.float64))
    Mi = np.linalg.inv(M)
    Xb = Mi[0, 0] * X + Mi[0, 1] * Y + Mi[0, 2]
    Yb = Mi[1, 0] * X + Mi[1, 1] * Y + Mi[1, 2]
    band = (Yb >= V5.jaw_y(anc, Xb)) & (Yb < V5.jaw_y(anc, Xb, V5.CUT["overlap"]))
    lk = band & (body_layer[..., 3] >= 128) & (head_v[..., 3] < 128)
    return float(lk.sum() / max((head_v[..., 3] >= 128).sum(), 1) * 100)


def t4(lot, g, out_dir, th):
    t = th["graft"]
    mt = V5.MASTER_TONE[g]
    ref, anc = lot.ref(g)
    res = {}
    for view, builds in (("bust", t["bustBuilds"]), ("full", t["fullBuilds"])):
        need = [f"{g}_bust_face_p01~{mt}"] + [f"{g}_{view}_base_{b}" for b in builds]
        miss = lot.missing(g, need)
        if miss:
            res[view] = missing(miss)
            continue
        bodies = {b: lot.body(g, view, b) for b in builds}
        if ref is None or any(v is None for v in bodies.values()):
            res[view] = {"verdict": "error", "reason": "reference / bodies not processed"}
            continue
        head = np.asarray(V5.head_layer(Image.fromarray(ref, "RGBA"), anc))
        scales = {b: V5.scale_of(v["M"]) for b, v in bodies.items()}
        med = float(np.median(list(scales.values())))
        per, sheets_row, ok_hard, ok_soft = {}, [], True, True
        for b, body in bodies.items():
            size = (body["base"].shape[1], body["base"].shape[0])
            comp, head_v = composite(body["layer"], head, body["M"], size)
            hh_c, top_c = head_height(comp[..., 3])
            hh_b, top_b = head_height(body["base"][..., 3])
            ground = lambda a: (np.where((a > 128).any(1))[0][-1] if view == "full" else a.shape[0] - 1)  # noqa: E731
            ratio = (hh_c / max(ground(comp[..., 3]) - top_c, 1)) / max(hh_b / max(ground(body["base"][..., 3]) - top_b, 1), 1e-6) - 1
            sm = seam(comp, body["base"], body["M"], anc, t["seamBandPx"])
            cont = continuity(comp, head_v, body["layer"], body["base"], body["M"], anc)
            lk = leak(head_v, body["layer"], body["M"], anc)
            resid = body["rec"]["qa"]["registration"].get("residualPx")
            m = {"scale": round(scales[b], 5), "scaleDev": round(scales[b] / med - 1, 4), "residualPx": resid, "headRatioDev": round(float(ratio), 4),
                 "seamMeanDE": round(float(np.mean(sm)), 2) if sm else None, "seamMaxDE": round(float(np.max(sm)), 2) if sm else None,
                 "continuity": cont, "leakPct": round(lk, 3)}
            hard = resid is not None and resid <= t["residualPx"][view] and abs(m["scaleDev"]) <= t["scaleSpread"] and abs(m["headRatioDev"]) <= t["headRatio"]
            f = 1.0
            soft = lambda f: (m["seamMeanDE"] is not None and m["seamMeanDE"] <= f * t["seamMeanDE"] and m["seamMaxDE"] <= f * t["seamMaxDE"]  # noqa: E731
                              and cont is not None and cont["ratio"] <= f * t["continuity"] and lk <= f * t["leakPct"])
            m["verdict"] = "pass" if hard and soft(f) else "review" if hard and soft(t["reviewFactor"]) else "fail"
            per[b] = m
            box = crop_box(comp[..., 3])
            hb = V5.apply(body["M"], [anc["top"], anc["chin"]])
            hbox = (int(box[0]), int(max(0, hb[0][1] - 0.6 * (hb[1][1] - hb[0][1]))), int(box[2]), int(min(comp.shape[0], hb[1][1] + 1.2 * (hb[1][1] - hb[0][1]))))
            sheets_row.append([crop(body["base"], hbox), crop(comp, hbox)])
        res[view] = {"builds": per, "scaleSpread": round(max(abs(s / med - 1) for s in scales.values()), 4), "verdict": worst([m["verdict"] for m in per.values()])}
        res[view]["sheet"] = sheet([r for r in sheets_row], os.path.join(out_dir, f"T4_{g}_{view}.webp"))
    # hair through the graft (report only): hair width under the shoulder line vs the shoulder width
    hv = t["hair"].get(g)
    hl = lot.hair(g, hv) if hv else None
    body = lot.body(g, "full", "medium")
    if hl is not None and body is not None:
        size = (body["base"].shape[1], body["base"].shape[0])
        hair_v = np.asarray(V5.warp_to(Image.fromarray(hl, "RGBA"), body["M"], size))
        a = body["anchors"]
        sy = int((a["shoulderL"][1] + a["shoulderR"][1]) / 2)
        sw = a["shoulderR"][0] - a["shoulderL"][0]
        below = hair_v[sy:, :, 3] > 128
        xs = np.where(below.any(0))[0]
        res["hair"] = {"style": hv, "hairBelowShouldersPx": int(below.sum()), "hairWidthBelowShoulders": int(xs[-1] - xs[0] + 1) if len(xs) else 0,
                       "shoulderWidth": int(sw), "ratio": round(float((xs[-1] - xs[0] + 1) / max(sw, 1)), 3) if len(xs) else 0.0}
        comp, _ = composite(body["layer"], np.asarray(V5.head_layer(Image.fromarray(ref, "RGBA"), anc)), body["M"], size)
        comp = np.asarray(Image.alpha_composite(Image.fromarray(comp, "RGBA"), Image.fromarray(hair_v, "RGBA")))
        res["hair"]["sheet"] = sheet([[crop(comp, crop_box(comp[..., 3]))]], os.path.join(out_dir, f"T4_{g}_hair.webp"), 512)
    else:
        res["hair"] = missing(lot.missing(g, [f"{g}_bust_hair_{hv}", f"{g}_full_base_medium"]) or ["(hair layer not processed)"])
    res["verdict"] = worst([res[v]["verdict"] for v in ("bust", "full")])
    return res


# ───────────── T5: hair colour ─────────────
def hair_px(layer):
    return lab_of(layer, erode(layer[..., 3] >= 230, 1))


def t5(lot, g, out_dir, th):
    t = th["hair"]
    if g not in t["reference"]:
        return {"verdict": "not-planned", "note": "the first lot validates hair colour on f only"}
    rs, cs = t["reference"][g], t["control"][g]
    res = {}
    for col in t["colours"]:
        need = [f"{g}_bust_face_p01~{V5.MASTER_TONE[g]}", f"{g}_bust_hair_{rs}", f"{g}_bust_hair_{rs}~{col}", f"{g}_bust_hair_{cs}", f"{g}_bust_hair_{cs}~{col}"]
        miss = lot.missing(g, need)
        if miss:
            res[col] = missing(miss)
            continue
        L = {k: lot.hair(g, v, c) for k, (v, c) in {"ref": (rs, None), "refc": (rs, col), "ctl": (cs, None), "ctlc": (cs, col)}.items()}
        if any(v is None for v in L.values()):
            res[col] = {"verdict": "error", "reason": "hair layers not processed (V5 head reference missing?)"}
            continue
        lut = fit_lut(hair_px(L["ref"]), hair_px(L["refc"]), t["lutBands"])
        src = hair_px(L["ctl"])
        d = apply_lut(src, lut)
        rgb, mapped = C.lab_to_rgb_gamut(d)
        q = np.round(rgb)
        dl = C.rgb_to_lab(q)
        real = hair_px(L["ctlc"])
        de = C.de76(C.bands_lab(dl, t["bands"]), C.bands_lab(real, t["bands"]))
        m = {"bandDE": [round(float(x), 2) for x in de], "meanDE": round(float(de.mean()), 2), "maxDE": round(float(de.max()), 2),
             "clipPct": round(float((q >= 254.5).any(-1).mean() * 100), 3), "gamutPct": round(float(mapped.mean() * 100), 3),
             "stdRatio": round(float(dl[:, 0].std() / max(real[:, 0].std(), 1e-6)), 3)}
        lim = m["clipPct"] <= t["clipPct"] and m["gamutPct"] <= t["gamutPct"]
        m["verdict"] = "pass" if lim and m["meanDE"] <= t["passDE"] else "review" if lim and m["meanDE"] <= t["reviewDE"] else "fail"
        der = L["ctl"].copy()
        mask = erode(der[..., 3] >= 230, 1)
        der[..., :3][mask] = q.astype(np.uint8)
        box = crop_box(np.maximum(L["ctl"][..., 3], L["ctlc"][..., 3]))
        m["sheet"] = sheet([[crop(L["ctl"], box), crop(der, box), crop(L["ctlc"], box)]], os.path.join(out_dir, f"T5_{g}_{col}.webp"))
        res[col] = m
    res["verdict"] = worst([v["verdict"] for v in res.values()])
    return res


# ───────────── T6: gradual build ─────────────
def t6(lot, g, out_dir, th):
    t = th["build"]
    ref, anc = lot.ref(g)
    res = {}
    for target, (lo, hi) in t["pairs"].items():
        need = [f"{g}_bust_face_p01~{V5.MASTER_TONE[g]}"] + [f"{g}_full_base_{b}" for b in (lo, target, hi)]
        miss = lot.missing(g, need)
        if miss:
            res[target] = missing(miss)
            continue
        B = {b: lot.body(g, "full", b) for b in (lo, target, hi)}
        if ref is None or any(v is None for v in B.values()):
            res[target] = {"verdict": "error", "reason": "bodies not processed"}
            continue
        s, d, ks = matched(control_points(B[lo]), control_points(B[hi]))
        mid = s + 0.5 * (d - s)
        M = B[lo]["M"]
        hpts = V5.apply(M, [anc[k] for k in ("top", "chin")])
        head_h = float(hpts[1][1] - hpts[0][1])
        a_lo, a_hi = B[lo]["anchors"], B[hi]["anchors"]
        half = lambda k: 0.5 * (np.array(a_hi[k], float) - np.array(a_lo[k], float))  # noqa: E731
        pins = [((hpts[0] + hpts[1]) / 2, 0.75 * head_h, half("neck"))]
        for k in ("wristL", "wristR"):
            pins.append((np.array(a_lo[k], float), 0.35 * head_h, half(k)))
        for k in ("ankleL", "ankleR"):
            pins.append((np.array(a_lo[k], float) + [0, 0.25 * head_h], 0.4 * head_h, half(k)))
        keep = np.ones(len(s), bool)
        for c, r, _ in pins:
            keep &= np.linalg.norm(s - c, axis=1) > 1.15 * r
        S, D = [s[keep]], [mid[keep]]
        for c, r, dl in pins:
            ps, pd = W.pinned_ring(c, r, dl)
            S.append(ps), D.append(pd)
        S, D = np.vstack(S), np.vstack(D)
        fwd, inv = W.TPS(S, D), W.TPS(D, S)
        size = (B[lo]["base"].shape[1], B[lo]["base"].shape[0])
        der = W.warp_image(B[lo]["base"], inv, size)
        da, ra = der[..., 3] >= 128, B[target]["base"][..., 3] >= 128
        iou = float((da & ra).sum() / max((da | ra).sum(), 1))
        sil = B[lo]["base"][..., 3] >= 128
        ys, xs = np.where(sil)
        sel = (ys % 4 == 0) & (xs % 4 == 0)
        P = np.stack([xs[sel], ys[sel]], -1).astype(np.float64)
        inpin = np.zeros(len(P), bool)
        resid = 0.0
        for c, r, dl in pins:
            dd = np.linalg.norm(P - c, axis=1)
            inside = dd <= r
            inpin |= dd <= 1.15 * r
            if inside.any():
                resid = max(resid, float(np.linalg.norm(fwd(P[inside]) - (P[inside] + dl), axis=1).max()))
        st = np.abs(W.stretch(fwd, P[~inpin]) - 1)
        m = {"controlPoints": int(len(S)), "iou": round(iou, 4), "stretchMax": round(float(st.max()), 4), "stretchP99": round(float(np.percentile(st, 99)), 4),
             "pinnedResidualPx": round(resid, 3)}
        m["verdict"] = "pass" if iou >= t["iou"] and m["stretchMax"] <= t["stretch"] and resid <= t["pinnedResidualPx"] else "fail"
        diff = np.zeros_like(der)
        diff[..., 3] = 255
        diff[ra & ~da] = (255, 64, 64, 255)
        diff[da & ~ra] = (64, 160, 255, 255)
        diff[da & ra] = (200, 200, 200, 255)
        box = crop_box(np.maximum(B[lo]["base"][..., 3], B[hi]["base"][..., 3]))
        m["sheet"] = sheet([[crop(B[lo]["base"], box), crop(der, box), crop(B[target]["base"], box), crop(B[hi]["base"], box), crop(diff, box)]],
                           os.path.join(out_dir, f"T6_{g}_{target}.webp"), 512)
        res[target] = m
    res["verdict"] = worst([v["verdict"] for v in res.values()])
    return res


RUN = {"T1": t1, "T2": t2, "T3": t3, "T4": t4, "T5": t5, "T6": t6}


# ───────────── report / promotion ─────────────
def run(root=".", config=None, only=TESTS, out_dir=None, thresholds=THRESHOLDS):
    lot = Lot(root, config)
    th = json.load(open(thresholds))
    out_dir = out_dir or os.path.join(lot.config, "reports", "v5")
    os.makedirs(out_dir, exist_ok=True)
    vf = os.path.join(out_dir, "verdicts.json")
    prev = json.load(open(vf)) if os.path.exists(vf) else {}
    tests = dict(prev.get("tests") or {})
    for name in only:
        tests[name] = {}
        for g in ("m", "f"):
            try:
                tests[name][g] = RUN[name](lot, g, out_dir, th)
            except Exception as e:  # noqa: BLE001 — a crash is reported, never a pass
                tests[name][g] = {"verdict": "error", "reason": f"{e.__class__.__name__}: {e}"}
    out = {"generatedBy": "scripts/avatar/v5_lab.py", "thresholds": "scripts/avatar/v5_thresholds.json" if thresholds == THRESHOLDS else thresholds,
           "synthetic": lot.synthetic, "tests": {k: tests[k] for k in TESTS if k in tests}, "promoted": prev.get("promoted", [])}
    with open(vf, "w") as f:
        json.dump(out, f, indent=2)
    with open(os.path.join(out_dir, "LAB_REPORT.md"), "w") as f:
        f.write(report_md(out))
    return out


def summary(test, r):
    if r.get("verdict") == "missing-input":
        return "missing: " + ", ".join(r["missing"])
    if r.get("verdict") in ("error", "not-planned"):
        return r.get("reason") or r.get("note", "")
    keys = {"T1": ("meanDE", "maxDE", "clipPct", "stdRatio"), "T2": ("meanDE", "maxDE", "clipPct", "stdRatio"), "T5": ("meanDE", "maxDE", "clipPct", "gamutPct"),
            "T3": ("source", "iou", "grainRatio", "stretchMax", "uncoveredPct", "outsidePct"), "T6": ("iou", "stretchMax", "pinnedResidualPx")}.get(test)
    if keys:
        return ", ".join(f"{k} {r[k]}" for k in keys if k in r)
    if test == "T4" and "builds" in r:
        return "; ".join(f"{b}: resid {m['residualPx']} px, scale {m['scaleDev']:+.3f}, ratio {m['headRatioDev']:+.3f}, seam {m['seamMeanDE']}/{m['seamMaxDE']}, "
                         f"cont {(m['continuity'] or {}).get('ratio')}, leak {m['leakPct']}% → {m['verdict']}" for b, m in r["builds"].items())
    return ""


def report_md(out):
    lines = ["# V5 lab report", "", "Generated by `scripts/avatar/v5_lab.py` (thresholds: `scripts/avatar/v5_thresholds.json`).", ""]
    if out["synthetic"]:
        lines += ["**SYNTHETIC LOT** (art/avatar/v5/SYNTHETIC): these verdicts prove the code on known transforms of the masters, not the hypotheses.", ""]
    lines += ["| test | g | case | verdict | metrics / missing files | sheet |", "|---|---|---|---|---|---|"]
    for test, per_g in out["tests"].items():
        for g, r in per_g.items():
            cases = {k: v for k, v in r.items() if isinstance(v, dict) and "verdict" in v}
            if not cases:
                lines.append(f"| {test} | {g} | — | {r.get('verdict')} | {summary(test, r)} | |")
            for c, v in cases.items():
                lines.append(f"| {test} | {g} | {c} | {v['verdict']} | {summary(test, v)} | {v.get('sheet', '')} |")
            if cases:
                lines.append(f"| {test} | {g} | **overall** | **{r.get('verdict')}** | | |")
    lines += ["", f"Promoted assets: {len(out.get('promoted') or [])}", ""]
    return "\n".join(l if not l.startswith("|") else l.replace("png|webp", "png\\|webp") for l in lines)


def promote(root=".", config=None):
    """Status changes from the verdicts: a gender's V5 heads, bodies and parts → `ok` when every test listed in
    thresholds `promotion.requires` passed for that gender on a real lot. Writes verdicts.json `promoted`."""
    lot = Lot(root, config)
    th = json.load(open(THRESHOLDS))
    vf = os.path.join(lot.config, "reports", "v5", "verdicts.json")
    if not os.path.exists(vf):
        raise SystemExit("no verdicts yet: run v5_lab.py first")
    out = json.load(open(vf))
    if out.get("synthetic") or lot.synthetic:
        raise SystemExit("refused: the lot is synthetic (art/avatar/v5/SYNTHETIC): synthetic verdicts never promote assets")
    promoted = []
    for g in ("m", "f"):
        verdicts = {t: ((out["tests"].get(t) or {}).get(g) or {}).get("verdict") for t in th["promotion"]["requires"]}
        if not all(v == "pass" for v in verdicts.values()):
            print(f"{g}: not promoted ({', '.join(f'{t} {v}' for t, v in verdicts.items())})")
            continue
        ids = [f"{g}:head:{k}" for k in (lot.masters[g].get("heads") or {})]
        ids += [f"{g}:body:{vn}:{k}" for vn, v in lot.masters[g]["views"].items() for k in (v.get("bodies") or {})]
        ids += [f"{g}:part:{p.get('view', 'bust')}:{p['key']}:{p['value']}:{p.get('build') or '-'}" for p in lot.parts if p.get("v5") and p["gender"] == g]
        promoted += ids
        print(f"{g}: {len(ids)} V5 assets promoted to ok")
    out["promoted"] = sorted(promoted)
    with open(vf, "w") as f:
        json.dump(out, f, indent=2)
    with open(os.path.join(os.path.dirname(vf), "LAB_REPORT.md"), "w") as f:
        f.write(report_md(out))
    print("run build_parts.py --post to publish the statuses")
    return promoted


def main(argv=None):
    ap = argparse.ArgumentParser(description="V5 measurement lab (T1–T6)")
    ap.add_argument("--root", default=".")
    ap.add_argument("--config")
    ap.add_argument("--only", help="comma-separated tests (default: all)")
    ap.add_argument("--promote", action="store_true", help="write the verdict-based status changes (real lots only)")
    a = ap.parse_args(argv)
    if a.promote:
        promote(a.root, a.config)
        return 0
    only = tuple(a.only.split(",")) if a.only else TESTS
    out = run(a.root, a.config, only)
    for t, per_g in out["tests"].items():
        print(t, " ".join(f"{g}:{r.get('verdict')}" for g, r in per_g.items()))
    print("→", os.path.join(a.config or "scripts/avatar", "reports/v5/verdicts.json"), "+ LAB_REPORT.md")
    return 0


if __name__ == "__main__":
    sys.exit(main())
