"""V7.1 skin step: the klein body's skin brought to the master's own skin, with the V6 colour functions.

Why: the V6 QA on the first V7.1 finals failed 32/32, mostly on skinDE / regionDE (the klein body skin is 6–11 dE
from the master face). V6 had the same problem and solved it in its finish (pilot_v5: skin_match, chroma_to_model,
level_legs, keep_skin_median); V7.1 had no such step. The same functions are applied here, unchanged.

The edit mask: the V6 QA measures its seam checks (seamDE, seamLine) along the top edge of the V6 edit mask
(gen/NAME_soft.npy), which is where the V6 model's paint started. The V7.1 image is edited somewhere else: the
master head is exact down to chin - 0.30 io, the healed band follows, the klein body below. The V7.1 edit mask is
written here: soft = max(band, 1 - base alpha), on the figure. The V6 mask stays in gen/NAME_soft_v6.npy; the QA
is run with the V7.1 mask (the seam where it actually is). Thresholds are not touched.

usage: skin_v71.py --work V71WORK
"""
import argparse, json, os, shutil, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
AV = os.path.dirname(HERE)
sys.path.insert(0, AV)
sys.path.insert(0, HERE)


def soft71(work, n):
    """V7.1 edit mask (0 = the master's exact pixels, 1 = painted), uint8 like the V6 masks."""
    band = np.load(os.path.join(work, "graft", n, "band.npy")).astype(np.float32) / 255
    a = np.load(os.path.join(work, "qa_work", "gen", n + "_base.npy"))[..., 3].astype(np.float32) / 255
    return (np.maximum(band, 1 - a).clip(0, 1) * 255).round().astype(np.uint8)


def drop_backdrop(img, base_a):
    """klein's own backdrop and floor shadow kept as figure by the key (light neutral grey, darker than the 225
    backdrop): between arm and torso on the slim women, beside a foot on most figures. Light (L* > 45) neutral
    (chroma < 8) components outside the master (skin has chroma > 10, the black outfit L* < 35) that touch the
    transparent area or are >= 150 px become transparent, with a 2-px fringe of near-neutral pixels. Small isolated
    highlights (nails) stay."""
    import pilot as P
    from scipy.ndimage import binary_dilation, label
    lab = P.to_lab(img[..., :3])
    C = np.hypot(lab[..., 1], lab[..., 2])
    al = img[..., 3]
    cand = (al > 0) & (C < 8) & (lab[..., 0] > 45) & (base_a == 0)
    lb, n = label(cand)
    if not n:
        return img, 0
    sizes = np.bincount(lb.ravel())
    edge = binary_dilation(al < 8, iterations=3)
    keep = np.zeros(n + 1, bool)
    keep[np.unique(lb[cand & edge])] = True
    keep[sizes >= 150] = True
    keep[0] = False
    drop = keep[lb]
    drop |= binary_dilation(drop, iterations=2) & (C < 12) & (lab[..., 0] > 40) & (base_a == 0)
    out = img.copy()
    out[drop, 3] = 0
    return out, int(drop.sum())


def render_canvas(work, n, g):
    """the klein render on the canvas, as graft.prep placed it (saved by prep; rebuilt for older graft folders)."""
    import graft as GR
    import post_v7 as PV
    import cv2
    d = os.path.join(work, "graft", n)
    p = os.path.join(d, "render_canvas.png")
    if os.path.exists(p):
        return np.asarray(Image.open(p).convert("RGBA")).astype(np.float32)
    if "_full_" in n:
        R = np.asarray(Image.open(os.path.join(d, "registered.png")).convert("RGBA"))
    else:  # face mode, the same steps as graft.prep
        B = np.asarray(Image.open(os.path.join(work, "refs", n + "_base.png")).convert("RGBA"))
        M, an = GR.master(g)
        _, Ab = GR.match_core(GR.flat(B), M, an)
        R = np.asarray(Image.open(os.path.join(work, "gen", n + ".png")).convert("RGBA"))
        if R[..., 3].min() == 255:
            R = PV.key(Image.fromarray(R[..., :3]))
        _, Ar = GR.match_core(R[..., :3].copy(), M, an)
        T = GR.compose(Ab, GR.inv(Ar))
        R = cv2.warpAffine(R, T.astype(np.float32), (B.shape[1], B.shape[0]), flags=cv2.INTER_LANCZOS4, borderValue=(0, 0, 0, 0))
    Image.fromarray(np.asarray(R).astype(np.uint8), "RGBA").save(p)
    return np.asarray(R).astype(np.float32)


def trim_render_jaw(img, base_a, chin_xy, io, ya=-0.45, yb=0.30):
    """Women, full figure: klein's head is 1.12-1.15x the master's, so its neck is wider than the master's jaw; beside
    the jaw, under the master's flat cut line, the render's neck sides showed as wedges with a flat top. Between rows
    chin + ya io (the master's jaw, its own edges) and chin + yb io (the neck, its own edges) the figure is limited,
    per side, to the straight line joining those edges (+2 px): a smooth jaw-to-neck contour. Only pixels that are
    not the master's change."""
    H, W = base_a.shape
    cx = int(round(chin_xy[0]))
    fig = img[..., 3] > 128
    def edges(y):
        if not fig[y, cx]:
            return None
        l = r = cx
        while l > 0 and fig[y, l - 1]:
            l -= 1
        while r < W - 1 and fig[y, r + 1]:
            r += 1
        return l, r
    y0, y1 = int(round(chin_xy[1] + ya * io)), int(round(chin_xy[1] + yb * io))
    e0, e1 = edges(y0), edges(y1)
    if not e0 or not e1:
        return img, 0
    out = img.copy()
    n = 0
    xs = np.arange(W)
    for y in range(y0, y1):
        t = (y - y0) / max(y1 - y0, 1)
        lo, hi = e0[0] + t * (e1[0] - e0[0]) - 2, e0[1] + t * (e1[1] - e0[1]) + 2
        drop = (img[y, :, 3] > 0) & (base_a[y] == 0) & ((xs < lo) | (xs > hi))
        out[y, drop, 3] = 0
        n += int(drop.sum())
    return out, n


def seam_fix(out, soft, src, ref, A, chin, full, span=70):
    """V7.1b finish on the edited pixels only (the master's stay bit-exact afterwards):
    (1) the colour jump across the top edge of the edit (head-neck join, where the QA measures seamDE) is brought to the
        master's own jump at the same place: per 32-px column window the edited side gets the offset, as a field that
        fades out over `span` rows below the edge (no new edge);
    (2) the thin light/dark line along that edge (seamLine): the 8 edited rows under the edge are smoothed vertically;
    (3) the neck: if its median is more than 3.5 dE from the face skin, the edited neck and upper chest move by the part
        above 3.5 dE, with a Gaussian weight (sigma 30 px) so no patch edge shows.
    The skin tests are the QA's own (_skin, regions_of); thresholds are not touched."""
    import pilot as P
    import qa_v5 as Q
    from scipy.ndimage import gaussian_filter, gaussian_filter1d
    H, W = out.shape[:2]
    al = out[..., 3] > 250
    lab = P.to_lab(out[..., :3])
    slab = P.to_lab(src[..., :3].astype(np.float32))
    ed = (soft > 0.5) & al
    skin = Q._skin(lab, ref) & al
    rep = {}
    col_top = np.full(W, -1)
    has = ed.any(0)
    col_top[has] = ed.argmax(0)[has]
    xs, offs = [], []
    for x0 in range(0, W - 32 + 1, 8):
        ys = col_top[x0:x0 + 32]
        ys = ys[ys > 20]
        if len(ys) < 16:
            continue
        y = int(np.median(ys))
        if y + 14 >= H:
            continue
        a_ = skin[y - 14:y - 6, x0:x0 + 32]
        b_ = skin[y + 6:y + 14, x0:x0 + 32]
        if a_.mean() < 0.6 or b_.mean() < 0.6:
            continue
        up = np.median(lab[y - 14:y - 6, x0:x0 + 32][a_], 0)
        dn = np.median(lab[y + 6:y + 14, x0:x0 + 32][b_], 0)
        sup = np.median(slab[y - 14:y - 6, x0:x0 + 32].reshape(-1, 3), 0)
        sdn = np.median(slab[y + 6:y + 14, x0:x0 + 32].reshape(-1, 3), 0)
        xs.append(x0 + 16)
        offs.append((up + (sdn - sup)) - dn)
    field = np.zeros((H, W, 3), np.float32)
    if xs:
        xs, offs = np.array(xs), np.array(offs)
        ox = np.stack([np.interp(np.arange(W), xs, offs[:, c], left=0, right=0) for c in range(3)], -1)
        ox = gaussian_filter1d(ox, 12, axis=0)
        yy = np.arange(H)[:, None]
        d = yy - np.where(col_top >= 0, col_top, H)[None, :]
        w = np.clip(1 - d / span, 0, 1) * (d >= 0)
        field += w[..., None] * ox[None, :, :]
        rep["seamOffsetMax"] = round(float(np.abs(offs).max()), 2)
    # (3) neck
    if full:
        neck = Q.regions_of(A, H, W)["neck"]
    else:
        neck = (np.arange(H)[:, None] < chin + 0.12 * H) & (np.arange(H)[:, None] > chin + 40) & np.ones((1, W), bool)
    nm = neck & skin & ed
    if nm.sum() > 200:
        med = np.median((lab + field)[nm], 0)
        dv = ref - med
        de = float(np.linalg.norm(dv))
        rep["neckDE"] = round(de, 2)
        if de > 3.5:
            k = (de - 3.0) / de
            g = gaussian_filter((neck & ed).astype(np.float32), 30)
            g = g / max(float(g[nm].max()), 1e-6)
            field += np.clip(g, 0, 1)[..., None] * (k * dv)[None, None, :]
    m = ed & skin
    new = lab + field
    rgb = out[..., :3].astype(np.float32).copy()
    rgb[m] = P.from_lab(new)[m]
    # (2) line along the edge: vertical smoothing of the first 8 edited rows (skin only)
    yy = np.arange(H)[:, None]
    d = yy - np.where(col_top >= 0, col_top, H)[None, :]
    band = (d >= 0) & (d < 8) & m
    if band.any():
        sm = gaussian_filter1d(rgb, 2.0, axis=0)
        rgb[band] = sm[band]
        rep["lineSmoothPx"] = int(band.sum())
    res = out.copy()
    res[..., :3] = np.clip(rgb, 0, 255)
    return res, rep


def run(work, only=None, seamfix=False):
    os.chdir(AV)
    import pilot_v5 as P5
    import pilot as P
    import qa_v5 as Q
    import qa_v6 as Q6
    q = os.path.join(work, "qa_work")
    guides = os.path.join(AV, "..", "..", "art", "avatar", "guides_v5")
    pv = P5.PilotV5(q, guides, log=lambda *a: None)
    raw = os.path.join(q, "rgba_graft")
    os.makedirs(raw, exist_ok=True)
    models, rep = {}, {}
    for job in pv.jobs:
        n = job["name"]
        if only and n not in only:
            continue
        p = os.path.join(q, "rgba", n + ".png")
        if not os.path.exists(os.path.join(work, "graft", n, "band.npy")) or not os.path.exists(os.path.join(raw, n + ".png")):
            continue  # rgba_graft/ is written by v71_bases post2 (graft.finish); this step writes rgba/
        sp = os.path.join(q, "gen", n + "_soft.npy")
        v6p = os.path.join(q, "gen", n + "_soft_v6.npy")
        if not os.path.exists(v6p):
            os.replace(sp, v6p) if os.path.islink(sp) or os.path.exists(sp) else None
        s8 = soft71(work, n)
        np.save(sp, s8)
        soft = s8.astype(np.float32) / 255
        img = np.asarray(Image.open(os.path.join(raw, n + ".png")).convert("RGBA")).astype(np.float32)
        a, depth, mask, geo, src, an = pv.setup(job)
        A = pv.view_anchors(job)
        ref, _ = P.reference_skin(src, an)
        chin = geo["anchors"]["chin"][1] if "anchors" in geo else an["chin"][1]
        full = job["view"] == "full"
        # the garment as klein drew it (black: L* < 32, low chroma), not the V6 guide's: the V6 very-full tee has
        # longer sleeves, and skin under them was left uncorrected (a hard colour step across the forearms)
        from scipy.ndimage import binary_dilation, binary_opening
        lab0 = P.to_lab(img[..., :3])
        garment = binary_dilation(binary_opening((lab0[..., 0] < 32) & (np.hypot(lab0[..., 1], lab0[..., 2]) < 10)
                                                 & (img[..., 3] > 200) & (a[..., 3] == 0), iterations=2), iterations=2)
        gar = garment if full else None
        meta = json.load(open(os.path.join(work, "graft", n, "meta.json")))
        band = np.load(os.path.join(work, "graft", n, "band.npy")).astype(np.float32) / 255
        jaw_px = 0
        if job["g"] == "f" and job["view"] == "full":  # busts: those rows are already the shoulders
            img, jaw_px = trim_render_jaw(img, a[..., 3], meta["chin"], meta["io"])
        img, dropped = drop_backdrop(img, a[..., 3])
        out, shifts =P5.skin_match(img, soft, A, ref, chin, gar, skip=(), ramp_rows=50)
        if full:  # as V6: a region whose QA colour distance gets worse is left as generated
            gq = pv.garment_of(job)  # measured as the QA measures it (V6 guide garment)
            m0, m1 = Q.checks(img, A, ref, gq, chin), Q.checks(out, A, ref, gq, chin)
            worse = tuple(k for k in ("neck", "arms", "legs") if m1.get("regionDE_" + k) is not None
                          and m0.get("regionDE_" + k) is not None and m1["regionDE_" + k] > m0["regionDE_" + k])
            if worse:
                out, shifts = P5.skin_match(img, soft, A, ref, chin, gar, skip=worse, ramp_rows=50)
                shifts["skipped"] = list(worse)
        if job["g"] not in models:
            models[job["g"]] = Q6.skin_model(src.astype(np.float32), ref)
        out, shifts["chromaPx"] = P5.chroma_to_model(out, soft, ref, models[job["g"]], chin)
        if full:
            pre = out.copy()
            hip = A["pelvis"][1] if "pelvis" in A else A["kneeL"][1] - 200
            ank = max(A["ankleL"][1], A["ankleR"][1]) if "ankleL" in A else out.shape[0]
            out, shifts["legLevelPx"] = P5.level_legs(out, garment, ank, hip, soft)
            out, shifts["localMedianShift"] = P5.keep_skin_median(out, pre, soft, ref)
        if seamfix:  # V7.1b, not validated (interrupted before its QA run): off by default, V7.1 output unchanged
            out, shifts["seamFix"] = seam_fix(out, soft, src, ref, A, chin, full)
        shifts["backdropDroppedPx"] = dropped
        shifts["renderJawTrimPx"] = jaw_px
        out[..., 3] = img[..., 3]
        keep = soft <= 0  # the master's pixels, bit for bit
        out[keep] = img[keep]
        P.atomic_save(Image.fromarray(out.round().clip(0, 255).astype(np.uint8), "RGBA"), p)
        rep[n] = shifts
        print(n, json.dumps(shifts)[:200], flush=True)
    rp = os.path.join(work, "skin_report.json")
    old = json.load(open(rp)) if only and os.path.exists(rp) else {}
    old.update(rep)
    json.dump(old, open(rp, "w"), indent=1)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True)
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--seam-fix", action="store_true", help="V7.1b experimental seam/neck finish (not validated)")
    a = ap.parse_args()
    run(a.work, a.only, seamfix=a.seam_fix)
