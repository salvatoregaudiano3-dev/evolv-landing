#!/usr/bin/env python3
"""Extract one part layer (e.g. hair) from a ChatGPT variant and align it to its master.

ChatGPT edits re-render the whole picture: the face drifts and is rescaled, so a plain
difference with the master selects the entire head. This tool instead:
  1. registers the variant on the master with a similarity transform (scale + shift),
     found by searching the best match of the face region (eyes / nose / mouth);
  2. keeps only the part pixels (hair: dark pixels above the brow line, holes closed, feathered);
  3. writes a full-canvas RGBA WebP aligned to the master, ready for RASTER_PARTS.

Usage (dev only, needs Pillow + numpy). Normally run through build_parts.py (all parts, both genders):
  python3 -I scripts/avatar/build_parts.py            # rebuild every layer listed in parts.json
  python3 -I scripts/avatar/extract_layer.py PART MASTER VARIANT OUT.webp --gender m|f [--base-out B.webp]
PART: hair | beard | top (garment over the tee) | top-reveal (garment showing skin the tee hid: also
writes a reduced base) | eyes-closed (blink overlay: registered on the face like hair/beard, only the two eye
regions kept, see eye_regions()). Anchors come from scripts/avatar/masters.json (= RASTER_MASTERS, checked by tests).
Only the requested part is kept: other changes in the variant (face, hair, beard) are ignored.
The report gives the transform and residual: faceDiff above ~22 or neckIoU below ~0.8 means the
variant is too different and should be regenerated.
"""
import argparse, json
import numpy as np
from PIL import Image, ImageFilter


def load(p):
    return Image.open(p).convert("RGBA")


def gray(im):
    return np.asarray(im.convert("L"), dtype=np.float32)


def warp(im, s, cx, cy, tx, ty):
    """Scale `im` by s around its (cx, cy) and move that point to (tx, ty)."""
    inv = 1 / s
    return im.transform(im.size, Image.AFFINE, (inv, 0, cx - inv * tx, 0, inv, cy - inv * ty), resample=Image.BICUBIC)


def width_at(a, y):
    xs = np.where(a[y, :, 3] > 128)[0]
    return xs.min(), xs.max()


def register(master, variant, eyes, exclude=None):
    """Face registration. `exclude` (optional, H x W bool): pixels left out of the face difference (eyes-closed:
    the eyes differ by design, so only brows, nose and mouth drive the match)."""
    m = np.asarray(master)
    v = np.asarray(variant)
    ex, ey = (eyes[0] + eyes[2]) / 2, (eyes[1] + eyes[3]) / 2
    # variant eye row: darkest band (pupils/brows) near the master eye row, searched in the face column
    g = gray(variant)
    col = g[:, int(ex) - 120 : int(ex) + 120].mean(1)
    lo, hi = int(ey) - 120, int(ey) + 60
    vy = lo + int(np.argmin(col[lo:hi]))
    if exclude is not None:
        # eyes closed: no dark pupils in the variant, so lock on the brows in both images (darkest band above
        # the eyes) and carry the master's brow-to-eye offset over
        mcol = gray(master)[:, int(ex) - 120 : int(ex) + 120].mean(1)
        blo, bhi = int(ey) - 110, int(ey) - 15
        vy = blo + int(np.argmin(col[blo:bhi])) + (int(ey) - (blo + int(np.argmin(mcol[blo:bhi]))))
    mw = np.subtract(*width_at(m, int(ey))[::-1])
    vw = np.subtract(*width_at(v, vy)[::-1])
    s0 = mw / vw
    vx = sum(width_at(v, vy)) / 2
    mxc = sum(width_at(m, int(ey))) / 2
    # refine: minimise face difference (box from brows to mouth, between the eyes' outer corners)
    gm = gray(master)
    box = (int(eyes[0]) - 40, int(ey) - 30, int(eyes[2]) + 40, int(ey) + 170)
    ref = gm[box[1] : box[3], box[0] : box[2]]
    keep = None if exclude is None else ~exclude[box[1] : box[3], box[0] : box[2]]

    def score(w):
        d = np.abs(gray(w)[box[1] : box[3], box[0] : box[2]] - ref)
        return d.mean() if keep is None else d[keep].mean()

    best = None
    for s in np.linspace(s0 * 0.96, s0 * 1.04, 9):
        for dy in range(-24, 25, 3):
            for dx in range(-12, 13, 3):
                d = score(warp(variant, s, vx, vy, mxc + dx, ey + dy))
                if best is None or d < best[0]:
                    best = (d, s, dx, dy)
    d, s, dx, dy = best
    # fine pass around the best
    for s2 in np.linspace(s * 0.99, s * 1.01, 5):
        for dy2 in range(dy - 2, dy + 3):
            for dx2 in range(dx - 2, dx + 3):
                d2 = score(warp(variant, s2, vx, vy, mxc + dx2, ey + dy2))
                if d2 < best[0]:
                    best = (d2, s2, dx2, dy2)
    d, s, dx, dy = best
    return {"scale": float(s), "from": [float(vx), float(vy)], "to": [float(mxc + dx), float(ey + dy)], "faceDiff": float(d)}


def hair_mask(aligned, brow_y, eyes, hair_lum=80):
    """Dark pixels above the brows in the face column; at the temples the cut drops to the ear tops,
    with a feathered vertical fade so no straight edge shows."""
    a = np.asarray(aligned).astype(np.int32)
    h, w = a.shape[:2]
    lum = a[..., :3].mean(2)
    xs = np.arange(w)[None, :].astype(np.float32)
    ys = np.arange(h)[:, None].astype(np.float32)
    inner_l, inner_r = eyes[0] - 30, eyes[2] + 30
    # distance outside the face column (0 inside) → the cut line goes from brow_y down to brow_y + 80
    out = np.clip(np.maximum(inner_l - xs, xs - inner_r) / 60, 0, 1)
    cut = brow_y + 80 * out
    fade = np.clip((cut - ys) / 18, 0, 1)  # 18 px vertical feather
    m = ((lum < hair_lum) & (a[..., 3] > 128)).astype(np.uint8) * 255
    im = Image.fromarray(m)
    im = im.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(9))  # close highlight holes
    im = im.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(2.5))  # soft, slightly inset edge
    alpha = np.asarray(im).astype(np.float32) * fade
    return np.minimum(alpha, a[..., 3]).astype(np.uint8)


def match_tone(aligned, master, boxes):
    """Per-channel gain so the variant's skin matches the master's, measured in beard-free boxes (upper
    cheeks). With one box per side the gain is interpolated across x: the two masters are lit unevenly."""
    a = np.asarray(aligned).astype(np.float32)
    m = np.asarray(master).astype(np.float32)
    gains, centres = [], []
    for x0, y0, x1, y1 in boxes:
        gains.append(m[y0:y1, x0:x1, :3].reshape(-1, 3).mean(0) / np.maximum(a[y0:y1, x0:x1, :3].reshape(-1, 3).mean(0), 1))
        centres.append((x0 + x1) / 2)
    xs = np.arange(a.shape[1], dtype=np.float32)
    if len(boxes) == 1:
        g = np.broadcast_to(gains[0], (a.shape[1], 3))
    else:
        t = np.clip((xs - centres[0]) / (centres[1] - centres[0]), 0, 1)[:, None]
        g = gains[0] * (1 - t) + gains[1] * t
    a[..., :3] = np.clip(a[..., :3] * g[None, :, :], 0, 255)
    return Image.fromarray(a.astype(np.uint8), "RGBA"), gains


def fit_lower_face(aligned, master, cx, mouth_y, chin_y):
    """The variant's chin and jaw can sit a few px off: scale the face below the mouth (pivot: mouth
    centre) horizontally and vertically to the factors whose edges best match the master's jaw/chin."""
    def edges(im):
        g = gray(im)
        gy = np.abs(np.diff(g, axis=0))[:, :-1]
        gx = np.abs(np.diff(g, axis=1))[:-1, :]
        return gx + gy

    def stretch(im, sx, sy):
        return im.transform(im.size, Image.AFFINE, (1 / sx, 0, cx - cx / sx, 0, 1 / sy, mouth_y - mouth_y / sy), resample=Image.BICUBIC)

    # blur both so beard texture doesn't dominate: we want contours (jaw line, chin)
    em = np.asarray(Image.fromarray(edges(master).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))).astype(np.float32)
    y0, y1 = int(mouth_y + 30), int(chin_y + 40)
    x0, x1 = int(cx - 190), int(cx + 190)
    best = (None, 1.0, 1.0)
    for sy in np.linspace(0.94, 1.16, 12):
        for sx in np.linspace(0.96, 1.10, 8):
            e = np.asarray(Image.fromarray(edges(stretch(aligned, sx, sy)).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))).astype(np.float32)
            d = np.abs(e[y0:y1, x0:x1] - em[y0:y1, x0:x1]).mean()
            if best[0] is None or d < best[0]:
                best = (d, float(sx), float(sy))
    _, sx, sy = best
    w = stretch(aligned, sx, sy)
    # only below the mouth: blend the stretched copy in under the mouth line
    a, b = np.asarray(aligned).astype(np.float32), np.asarray(w).astype(np.float32)
    t = np.clip((np.arange(a.shape[0])[:, None, None] - mouth_y) / 20, 0, 1)
    return Image.fromarray((a * (1 - t) + b * t).astype(np.uint8), "RGBA"), (sx, sy)


def beard_mask(aligned, master, eyes, mouth_y, chin_y):
    """Beard + moustache only: pixels the (tone-matched) variant made darker than the master on the
    lower face. Alpha follows the amount of darkening, so stubble density fades naturally; lips (red,
    on either image) are excluded so the master's mouth stays intact; nothing is drawn outside the master."""
    a = np.asarray(aligned).astype(np.float32)
    m = np.asarray(master).astype(np.float32)
    h, w = a.shape[:2]
    la, lm = a[..., :3].mean(2), m[..., :3].mean(2)
    xs = np.arange(w)[None, :].astype(np.float32)
    ys = np.arange(h)[:, None].astype(np.float32)
    cx = (eyes[0] + eyes[2]) / 2
    ey = max(eyes[1], eyes[3])
    # region: from just under the nose (centre) / under the ears (sides) down to below the chin
    top_c = mouth_y - 0.62 * (mouth_y - ey)
    side = np.clip((np.abs(xs - cx) - 70) / 90, 0, 1)
    top = top_c - (top_c - (ey + 30)) * side
    bottom = chin_y + 40
    half = 0.5 * abs(eyes[2] - eyes[0]) + 85  # jaw half-width: keeps the ears out
    region = np.clip((ys - top) / 10, 0, 1) * np.clip((bottom - ys) / 14, 0, 1) * np.clip((half - np.abs(xs - cx)) / 12, 0, 1)

    # lips: reddish pixels, but only around the mouth (a warm, lit cheek has the same hue)
    mouth_zone = (np.abs(ys - mouth_y) < 28) & (np.abs(xs - cx) < 78)

    def lips(x):
        # lips are pinker than the surrounding skin: compare r-g with the skin's median in the mouth zone
        rg = x[..., 0] - x[..., 1]
        skin = np.median(rg[mouth_zone])
        return (rg > skin + 14) & (x[..., :3].mean(2) > 70) & mouth_zone

    lipmask = Image.fromarray(((lips(a) | lips(m)) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(2))
    nolip = 1 - np.asarray(lipmask).astype(np.float32) / 255
    # reference = the master's skin with its own stubble smoothed away (large blur), so hairs the master
    # already has don't cancel the variant's beard out
    ref = np.asarray(Image.fromarray(lm.astype(np.uint8)).filter(ImageFilter.GaussianBlur(9))).astype(np.float32)
    dark = np.clip((np.maximum(lm, ref) - la - 6) / 22, 0, 1)
    # fill: the beard is a continuous area, single hairs + gaps between them belong to it
    filled = np.asarray(Image.fromarray((dark * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))).astype(np.float32) / 255
    cover = np.clip(filled * 1.6, 0, 1)
    alpha = np.maximum(dark, cover * 0.85) * region * nolip * (m[..., 3] / 255) * (a[..., 3] / 255)
    alpha = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.0))).astype(np.float32)
    return alpha.astype(np.uint8)


def skin_of(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    return (r > 90) & (r - b > 35) & (a[..., 3] > 128)


def warp_padded(im, s, cx, cy, tx, ty, pad=64):
    """warp() for garments: the body runs off the canvas edges, so replicate the edge pixels first;
    a small shift or scale then never opens an empty strip at the borders."""
    a = np.asarray(im)
    p = np.pad(a, ((pad, pad), (pad, pad), (0, 0)), mode="edge")
    big = warp(Image.fromarray(p, "RGBA"), s, cx + pad, cy + pad, tx + pad, ty + pad)
    return big.crop((pad, pad, pad + im.width, pad + im.height))


def register_neck(master, variant, neck_y, neck_x=512, dy_max=40, scales=(0.98, 1.02)):
    """Garments: ChatGPT keeps the body nearly in place but redraws the head, so align on the neck
    (skin silhouette between jaw and collar), not on the face. Coarse search at 1/4 resolution, then a
    fine search at full resolution around the best candidate."""
    def search(mi, vi, k, scales, dys, dxs):
        m = np.asarray(mi).astype(np.int32)
        y0, y1 = int((neck_y - 170) / k), int((neck_y - 30) / k)
        ms = skin_of(m)[y0:y1]
        best = None
        for s in scales:
            for dy in dys:
                for dx in dxs:
                    w = np.asarray(warp(vi, s, neck_x / k, neck_y / k, (neck_x + dx) / k, (neck_y + dy) / k)).astype(np.int32)
                    vs = skin_of(w)[y0:y1]
                    iou = (ms & vs).sum() / max((ms | vs).sum(), 1)
                    if best is None or iou > best[0]:
                        best = (iou, s, dx, dy)
        return best

    k = 4
    small = lambda im: im.resize((im.width // k, im.height // k), Image.BILINEAR)
    _, s0, dx0, dy0 = search(small(master), small(variant), k, np.arange(scales[0], scales[1] + 1e-6, 0.01), range(-dy_max, dy_max + 1, 4), range(-20, 21, 4))
    iou, s, dx, dy = search(master, variant, 1, np.linspace(s0 - 0.01, s0 + 0.01, 5), range(dy0 - 4, dy0 + 5, 2), range(dx0 - 4, dx0 + 5, 2))
    return {"scale": float(s), "from": [float(neck_x), float(neck_y)], "to": [float(neck_x + dx), float(neck_y + dy)], "neckIoU": float(iou)}


def top_mask(aligned, master, neck_y, chin_y):
    """Garment only: the variant's fabric (not skin, not its head), never over the master's own head,
    neck or beard. The hood can rise beside the neck where the master shows background."""
    a = np.asarray(aligned).astype(np.int32)
    m = np.asarray(master).astype(np.int32)
    h, w = a.shape[:2]
    ys = np.arange(h)[:, None]
    fabric = (a[..., 3] > 128) & ~skin_of(a) & (ys > chin_y - 20)
    # protect: the master's own skin (neck, collar V, arms), slightly dilated, and its head/beard down to
    # just under the chin. The master tee itself is NOT protected: the garment replaces it.
    ms = Image.fromarray((skin_of(m) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))
    protect = (np.asarray(ms) > 0) | ((m[..., 3] > 128) & (ys < chin_y + 45) & (np.abs(np.arange(w)[None, :] - 512) < 200))
    keep = (fabric & ~protect).astype(np.uint8) * 255
    im = Image.fromarray(keep).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
    return np.minimum(np.asarray(im), a[..., 3]).astype(np.uint8)


def drop_wisps(alpha, aligned, top_y, seed, core=200, reach=4, cut=11):
    """Loose hair strands (over the background or detached from the body) are not part of a garment.
    Keep only the variant's body: the opaque region below `top_y` connected to `seed` (a chest point),
    after an opening that cuts strands thinner than `cut` px, grown back by `reach` px for the soft edge."""
    from PIL import ImageDraw
    a = np.asarray(aligned)[..., 3]
    body = (a > core)
    body[: int(top_y)] = False
    im = Image.fromarray(body.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(cut)).filter(ImageFilter.MaxFilter(cut))
    ImageDraw.floodfill(im, (int(seed[0]), int(seed[1])), 128)
    comp = (np.asarray(im) == 128).astype(np.uint8) * 255
    near = np.asarray(Image.fromarray(comp).filter(ImageFilter.MaxFilter(2 * reach + 1))) > 0
    return np.where(near, alpha, 0).astype(np.uint8)


def neck_run(row, cx, reach=220, gap=70, split=20, min_seg=10):
    """Span of the neck on one row. Skin pixels are split into segments at gaps > `split` px; starting
    from the segment nearest the centre, neighbours are joined across shadow gaps up to `gap` px (beard
    shadow under the jaw) if they are at least `min_seg` px long, so a stray skin-coloured fleck further
    out (tee highlight, collar) is not included."""
    off = max(0, cx - reach)
    xs = np.where(row[off : cx + reach])[0] + off
    if not len(xs):
        return 0, 0
    cuts = np.where(np.diff(xs) > split)[0]
    segs = [(int(s[0]), int(s[-1]) + 1) for s in np.split(xs, cuts + 1)]
    i = min(range(len(segs)), key=lambda k: 0 if segs[k][0] <= cx < segs[k][1] else min(abs(segs[k][0] - cx), abs(segs[k][1] - cx)))
    if not (segs[i][0] - reach // 2 <= cx < segs[i][1] + reach // 2):
        return 0, 0
    lo = hi = i
    while lo > 0 and segs[lo][0] - segs[lo - 1][1] <= gap and segs[lo - 1][1] - segs[lo - 1][0] >= min_seg:
        lo -= 1
    while hi < len(segs) - 1 and segs[hi + 1][0] - segs[hi][1] <= gap and segs[hi + 1][1] - segs[hi + 1][0] >= min_seg:
        hi += 1
    return segs[lo][0], segs[hi][1]


def reveal_mask(aligned, master, neck_y, chin_y, seam=60, band=36, neck_x=512, edge=0):
    """Garments that show skin the master's tee covered (tank, vest).
    Returns (layer alpha, base keep-mask):
    - layer: the variant body (fabric + shoulders/arms/chest skin) everywhere except the master's own
      neck skin and head; below a seam line on the neck the variant's neck is used too, feathered over
      `band` px so the master neck flows into the variant chest;
    - base keep-mask: 0 where the master's tee was (and below the seam), 1 on the master's neck and head.
      A layer can only add pixels, so the engine swaps in this reduced base (see RasterPart.base)."""
    a = np.asarray(aligned).astype(np.float32)
    m = np.asarray(master).astype(np.float32)
    h, w = a.shape[:2]
    ys = np.arange(h, dtype=np.float32)[:, None] * np.ones((1, w), np.float32)
    seam_y = neck_y - seam
    below = np.clip((ys - (seam_y - band / 2)) / band, 0, 1)  # 0 above the seam → 1 below
    head = (ys < chin_y + 45).astype(np.float32)
    # the master's neck as a solid region: per row, fill between its leftmost and rightmost skin pixel
    # (neck shadows are not "skin"-coloured and would leave holes)
    sk = skin_of(m.astype(np.int32))
    neck = np.zeros((h, w), np.float32)
    for y in range(int(chin_y), min(h, int(seam_y + band))):
        lo, hi = neck_run(sk[y], neck_x)
        if hi > lo:
            neck[y, lo:hi] = 1
    # grown by 3 px so the master's anti-aliased outline (not skin-coloured) stays whole: its own alpha
    # already fades it out
    grown = np.asarray(Image.fromarray((neck * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
    fabric = (m[..., :3].mean(-1) < 80) & (m[..., 3] > 128) & ~sk  # the master tee's collar next to the neck
    neck = np.maximum(neck, grown & ~fabric)
    neck = np.asarray(Image.fromarray((neck * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32) / 255
    master_region = np.maximum(head, neck) * (m[..., 3] / 255)
    # the layer slides 2 px under the master's neck outline (its anti-aliased rim would show the background)
    inner = np.asarray(Image.fromarray((master_region * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(5))).astype(np.float32) / 255
    if edge:
        # `edge` px: the master neck's sides dissolve into the variant's neck/trapezius where the variant is
        # wider (female busts: the neck widens into the shoulders). Only where the variant has pixels; the
        # head is untouched.
        nk = Image.fromarray((neck * (1 - head) * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(2 * edge + 1)).filter(ImageFilter.GaussianBlur(edge / 2))
        inner = np.maximum(inner * head, np.asarray(nk).astype(np.float32) / 255 * (m[..., 3] / 255))
    keep_master = inner * (1 - below)  # where the master shows through the layer's feather
    head_free = np.clip((ys - (chin_y + 45)) / 12, 0, 1)  # never the variant head/beard
    alpha = (1 - keep_master) * head_free * (a[..., 3] / 255)
    alpha = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))).astype(np.float32)
    # the base must stay opaque under the whole feather band (a cross-fade of two layers lets the background
    # through); it is cut only where the layer is already fully opaque
    solid = (ys < seam_y + band / 2 + 2).astype(np.float32)
    base_keep = master_region * solid * 255
    return alpha.astype(np.uint8), base_keep.astype(np.uint8), seam_y


def skin_tone_match(aligned, master, rows, sides=2):
    """Match the variant's skin to the master's on the neck (rows y0..y1), separately per side, and apply
    the gain to the variant's skin pixels only (fabric stays as generated)."""
    a = np.asarray(aligned).astype(np.float32)
    m = np.asarray(master).astype(np.float32)
    y0, y1 = rows
    sa, sm = skin_of(a.astype(np.int32)), skin_of(m.astype(np.int32))
    w = a.shape[1]
    gains, centres = [], []
    xs_all = np.arange(w)
    # split the common neck span in halves
    cols = np.where((sa[y0:y1] & sm[y0:y1]).any(0))[0]
    mid = int(np.median(cols)) if len(cols) else w // 2
    for lo, hi in ((0, mid), (mid, w)) if sides == 2 else ((0, w),):
        ma = sm[y0:y1, lo:hi] & sa[y0:y1, lo:hi]
        gm = m[y0:y1, lo:hi, :3][ma].mean(0)
        ga = a[y0:y1, lo:hi, :3][ma].mean(0)
        gains.append(gm / np.maximum(ga, 1))
        centres.append((lo + hi) / 2 if hi - lo < w else mid)
    if len(gains) == 1:
        g = np.broadcast_to(gains[0], (w, 3))
    else:
        t = np.clip((xs_all - (mid - 150)) / 300, 0, 1)[:, None]
        g = gains[0] * (1 - t) + gains[1] * t
    sk = np.asarray(Image.fromarray((sa * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))).astype(np.float32)[..., None] / 255
    a[..., :3] = np.clip(a[..., :3] * (1 + (g[None, :, :] - 1) * sk), 0, 255)
    return Image.fromarray(a.astype(np.uint8), "RGBA"), gains


def eye_regions(anc, shape, feather=True):
    """Soft mask (0..255, H x W) of the two eye regions an eyes-closed overlay may change: an ellipse per eye
    around its anchor, 0.42 io wide each side, 0.20 io up (lid + lashes, below the brow) and 0.18 io down,
    feathered over 0.06 io. io = interocular distance, so the region follows the face at any view scale."""
    h, w = shape
    io = abs(anc["eyeR"][0] - anc["eyeL"][0])
    ys = np.arange(h, dtype=np.float32)[:, None]
    xs = np.arange(w, dtype=np.float32)[None, :]
    out = np.zeros((h, w), np.float32)
    f = 0.06 * io
    for ex, ey in (anc["eyeL"], anc["eyeR"]):
        ry = np.where(ys < ey, 0.20 * io, 0.18 * io)
        d = np.sqrt(((xs - ex) / (0.42 * io)) ** 2 + ((ys - ey) / ry) ** 2)  # 1 on the ellipse
        r = np.clip((1 - d) * (0.3 * io) / f, 0, 1) if feather else (d <= 1).astype(np.float32)
        out = np.maximum(out, r)
    return (out * 255).astype(np.uint8)


MANIFEST = __import__("os").path.join(__import__("os").path.dirname(__import__("os").path.abspath(__file__)), "masters.json")


def anchors_for(gender, manifest=MANIFEST, view="bust"):
    """Master anchors of a view (one source: masters.json, generated into RASTER_MASTERS by build_parts.py)."""
    return json.load(open(manifest))[gender]["views"][view]["anchors"]


def extract(part, master, variant, anc, base_out=None, hair_lum=80, opts=None):
    """Extract one part. `anc` = master anchors {eyeL, eyeR, mouth, chin, neck}. Returns (layer, report).
    opts (per part, from parts.json "opts"): neckDy = neck search half-range in px (default 40),
    neckScale = [min, max] scale searched on the neck (default [0.98, 1.02]),
    seam / band = top-reveal seam height above the neck anchor and feather width (default 60 / 36),
    neckEdge = top-reveal: px over which the master neck sides fade into a wider variant neck (default 0)."""
    opts = opts or {}
    if master.size != variant.size:
        raise SystemExit(f"canvas mismatch {variant.size} vs {master.size}")
    import masking
    if masking.STATUS.get(part, {}).get("extract") == "masking":
        # kinds without a calibrated extraction (face preset, accessories, full-view bottom/shoes): region prior +
        # difference (masking.py). `variant` must already be registered on the master (align.py, build_parts --align).
        try:
            return masking.extract(part, master, variant, anc)
        except ValueError as e:
            raise SystemExit(str(e))
    eyes = [*anc["eyeL"], *anc["eyeR"]]
    mouth, chin, neck = anc["mouth"][1], anc["chin"][1], anc["neck"][1]
    eye_zone = eye_regions(anc, (master.height, master.width), feather=False) > 0 if part == "eyes-closed" else None
    t = register_neck(master, variant, neck, dy_max=int(opts.get("neckDy", 40)), scales=tuple(opts.get("neckScale", (0.98, 1.02)))) if part.startswith("top") else register(master, variant, eyes, eye_zone)
    aligned = (warp_padded if part.startswith("top") else warp)(variant, t["scale"], *t["from"], *t["to"])
    brow = int(min(eyes[1], eyes[3]) - 44)
    t["brow"] = brow
    if part == "hair":
        alpha = hair_mask(aligned, brow, eyes, hair_lum)
    elif part == "top":
        alpha = top_mask(aligned, master, neck, chin)
    elif part == "top-reveal":
        if not base_out:
            raise SystemExit("top-reveal needs a base output (reduced master without the tee)")
        aligned, gain = skin_tone_match(aligned, master, (int(neck - 140), int(neck - 50)))
        alpha, base_keep, seam_y = reveal_mask(aligned, master, neck, chin, seam=int(opts.get("seam", 60)), band=int(opts.get("band", 36)), edge=int(opts.get("neckEdge", 0)))
        alpha = drop_wisps(alpha, aligned, chin + 45, (512, min(neck + 300, master.height - 20)))
        mb = np.asarray(master).copy()
        mb[..., 3] = (mb[..., 3].astype(np.float32) * base_keep / 255).astype(np.uint8)
        mb[mb[..., 3] == 0, :3] = 0
        Image.fromarray(mb, "RGBA").save(base_out, "WEBP", quality=88, method=6)
        t.update({"skinGain": [[round(float(v), 3) for v in g] for g in gain], "seamY": float(seam_y)})
    elif part == "beard":
        cx = (eyes[0] + eyes[2]) / 2
        ey = max(eyes[1], eyes[3])
        aligned, gain = match_tone(aligned, master, [(int(cx - 110), int(ey + 30), int(cx - 50), int(ey + 80)), (int(cx + 50), int(ey + 30), int(cx + 110), int(ey + 80))])
        aligned, sy = fit_lower_face(aligned, master, cx, mouth, chin)
        t.update({"toneGain": [[round(float(v), 3) for v in g] for g in gain], "lowerFaceStretch": [round(v, 3) for v in sy]})
        alpha = beard_mask(aligned, master, eyes, mouth, chin)
    elif part == "eyes-closed":
        # lids are skin: match the variant's tone to the master's on the upper cheeks under each eye, then keep
        # only the eye regions (feathered), so nothing else of the variant's face reaches the overlay
        io = abs(eyes[2] - eyes[0])
        boxes = [(int(ex - 0.25 * io), int(ey + 0.28 * io), int(ex + 0.25 * io), int(ey + 0.45 * io)) for ex, ey in (anc["eyeL"], anc["eyeR"])]
        aligned, gain = match_tone(aligned, master, boxes)
        t["toneGain"] = [[round(float(v), 3) for v in g] for g in gain]
        alpha = np.minimum(eye_regions(anc, (master.height, master.width)), np.asarray(aligned)[..., 3]).astype(np.uint8)
    else:
        raise SystemExit(f"unknown part {part}")
    layer = np.asarray(aligned).copy()
    layer[..., 3] = alpha
    layer[alpha == 0, :3] = 0
    t["coverage"] = float((alpha > 0).mean())
    return Image.fromarray(layer, "RGBA"), t


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("part", choices=["hair", "beard", "top", "top-reveal", "eyes-closed"])
    ap.add_argument("master")
    ap.add_argument("variant")
    ap.add_argument("out")
    ap.add_argument("--gender", choices=["m", "f"], required=True, help="anchors from scripts/avatar/masters.json")
    ap.add_argument("--view", choices=["bust", "full"], default="bust", help="master view whose anchors are used")
    ap.add_argument("--hair-lum", type=int, default=80, help="hair: max luminance of hair pixels (raise for light hair)")
    ap.add_argument("--report")
    ap.add_argument("--base-out", help="top-reveal: where to write the reduced base (master without its tee)")
    ap.add_argument("--opts", default="{}", help='per-part options as JSON, e.g. {"neckDy": 80, "seam": 100}')
    a = ap.parse_args()
    layer, t = extract(a.part, load(a.master), load(a.variant), anchors_for(a.gender, view=a.view), a.base_out, a.hair_lum, json.loads(a.opts))
    layer.save(a.out, "WEBP", quality=88, method=6)
    print(json.dumps(t, indent=2))
    if a.report:
        json.dump(t, open(a.report, "w"), indent=2)


if __name__ == "__main__":
    main()
