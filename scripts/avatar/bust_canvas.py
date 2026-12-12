"""Wide bust canvas (1536 x 1536) and smart cropping for the asset pipeline (mirror of src/avatar-engine/bust-canvas.ts).

The bust canvas grows from 1024 x 1536 (legacy) to 1536 x 1536: 256 px of transparent padding left and right, the
head keeps its pixel size and pixels. Everything in bust space (masters, anchors, parts, heads, eyes-closed overlays,
derived colour layers, bust bodies) moves by +256 px in x; full-view head affines read bust px, so e -= 256 a,
f -= 256 b. The face view is the central 1024 x 1536 crop of the bust (engine rasterViewCrop), not a third canvas.

Everything here is pure (no file written): build_parts.py / import_batch.py / validate.py call it.
A legacy masters.json (bust canvas 1024 x 1536, no origin) keeps every output byte-identical.
"""
import copy

import numpy as np
from PIL import Image

HEAD_SPACE = (1024, 1536)  # legacy bust canvas = the head space
WIDE = (1536, 1536)
WIDE_ORIGIN = (256, 0)
CHEST_Y = 1300  # V6 wide busts end here (alpha 0 below); manifest bust view `chestY` (engine BUST_CHEST_Y)
ALIGN = 4  # crop grid: 4 canvas px = 3 md px
MD_SCALE = 0.75


def bust_canvas(masters):
    """Bust canvas of masters.json (the largest of the genders; both are equal in practice)."""
    cs = [tuple(m["views"]["bust"]["canvas"]) for m in masters.values() if isinstance(m, dict) and "bust" in m.get("views", {})]
    if not cs:
        return HEAD_SPACE
    return (max(c[0] for c in cs), max(c[1] for c in cs))


def md_canvas(canvas):
    return (round(canvas[0] * MD_SCALE), round(canvas[1] * MD_SCALE))


def head_origin(view):
    """Where the head space sits on a view's canvas: the declared `origin`, else centred on the 4 px grid."""
    if view.get("origin"):
        return tuple(view["origin"])
    w = view["canvas"][0]
    return (round((w - min(w, HEAD_SPACE[0])) / 2 / ALIGN) * ALIGN, 0)


def is_wide(view):
    return view["canvas"][0] > HEAD_SPACE[0]


def shift_pt(p, dx, dy):
    return [p[0] + dx, p[1] + dy]


def shift_box(b, dx, dy):
    return [b[0] + dx, b[1] + dy, b[2], b[3]]


def shift_affine(t, dx, dy, also_target=False):
    """Head affine (bust px -> view px) after the bust moved by (dx, dy): T . S^-1, or S . T . S^-1 for the bust itself."""
    a, b, c, d, e, f = t
    return [a, b, c, d, e - a * dx - c * dy + (dx if also_target else 0), f - b * dx - d * dy + (dy if also_target else 0)]


def align_box(r, canvas, pad=0, align=ALIGN):
    """[x0, y0, x1, y1) content rectangle -> [x, y, w, h] padded, snapped OUTWARD to the grid, clamped to the canvas."""
    x0 = max(0, (r[0] - pad) // align * align)
    y0 = max(0, (r[1] - pad) // align * align)
    x1 = min(canvas[0], -(-(r[2] + pad) // align) * align)
    y1 = min(canvas[1], -(-(r[3] + pad) // align) * align)
    return [x0, y0, x1 - x0, y1 - y0]


def content_box(im, pad=0, align=ALIGN):
    """Tight crop box of the pixels with alpha > 0 (smart cropping of a transparent layer); None if fully transparent."""
    a = np.asarray(im.convert("RGBA"))[..., 3]
    ys, xs = np.nonzero(a)
    if not len(xs):
        return None
    return align_box((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1), im.size, pad, align)


def decoded_bytes(box, scale=1.0):
    return round(box[2] * scale) * round(box[3] * scale) * 4


def pad_to_canvas(im, canvas=WIDE, origin=WIDE_ORIGIN):
    """A legacy head-space image (1024 x 1536) placed on the wide canvas at `origin`, transparent around it."""
    out = Image.new("RGBA", tuple(canvas), (0, 0, 0, 0))
    out.paste(im.convert("RGBA"), tuple(origin))
    return out


def widen_masters(masters, canvas=WIDE, origin=WIDE_ORIGIN):
    """masters.json moved onto the wide bust canvas: bust canvas + origin, bust anchors, V5 head anchors and bust body
    anchors shifted, every body head affine recomputed. The images themselves must be re-exported (pad_to_canvas, or
    regenerated below the jaw: the legacy bases are cut at the canvas edges)."""
    m = copy.deepcopy(masters)
    dx, dy = origin
    for g, mm in m.items():
        if not isinstance(mm, dict) or "views" not in mm:
            continue
        bust = mm["views"]["bust"]
        if tuple(bust["canvas"]) != HEAD_SPACE or bust.get("origin"):
            raise ValueError(f"widen_masters: {g} bust is not a legacy {HEAD_SPACE[0]}x{HEAD_SPACE[1]} canvas")
        for vn, v in mm["views"].items():
            if vn == "bust":
                v["canvas"] = list(canvas)
                v["origin"] = [dx, dy]
                v["anchors"] = {k: shift_pt(p, dx, dy) for k, p in v["anchors"].items()}
            for b in (v.get("bodies") or {}).values():
                if vn == "bust":
                    b["anchors"] = {k: shift_pt(p, dx, dy) for k, p in b.get("anchors", {}).items()}
                if "head" in b:
                    b["head"] = shift_affine(b["head"], dx, dy, also_target=vn == "bust")
        for h in (mm.get("heads") or {}).values():
            h["anchors"] = {k: shift_pt(p, dx, dy) for k, p in h.get("anchors", {}).items()}
    return m


def widen_manifest(manifest, canvas=WIDE, origin=WIDE_ORIGIN, crop_bases=True):
    """A published legacy manifest moved onto the wide canvas without touching a file (engine widenRasterManifest)."""
    m = copy.deepcopy(manifest)
    dx, dy = origin
    legacy_full = [dx, dy, HEAD_SPACE[0], HEAD_SPACE[1]]
    m["tiers"] = {"full": list(canvas), "md": list(md_canvas(canvas))}
    for mm in m["masters"].values():
        for vn, v in mm["views"].items():
            if vn == "bust":
                old = v.get("box") or [0, 0, *HEAD_SPACE]
                v["canvas"], v["origin"] = list(canvas), [dx, dy]
                v["anchors"] = {k: shift_pt(p, dx, dy) for k, p in v["anchors"].items()}
                if crop_bases:
                    v["box"] = shift_box(old, dx, dy)
                for b in (v.get("bodies") or {}).values():
                    b["box"] = shift_box(b["box"], dx, dy)
                    b["anchors"] = {k: shift_pt(p, dx, dy) for k, p in b["anchors"].items()}
                    b["head"] = shift_affine(b["head"], dx, dy, True)
            else:
                for b in (v.get("bodies") or {}).values():
                    b["head"] = shift_affine(b["head"], dx, dy, False)
        for h in (mm.get("heads") or {}).values():
            h["box"] = shift_box(h["box"], dx, dy)
            h["anchors"] = {k: shift_pt(p, dx, dy) for k, p in h["anchors"].items()}
    for p in m.get("parts", []):
        if p.get("view", "bust") == "bust":
            p["box"] = shift_box(p["box"], dx, dy)
            if p.get("base"):
                p["baseBox"] = shift_box(p["baseBox"], dx, dy) if p.get("baseBox") else (legacy_full if crop_bases else None)
                if p["baseBox"] is None:
                    del p["baseBox"]
    for k in ("blinks", "derived"):
        for r in m.get(k) or []:
            if r.get("view", "bust") == "bust":
                r["box"] = shift_box(r["box"], dx, dy)
    return m
