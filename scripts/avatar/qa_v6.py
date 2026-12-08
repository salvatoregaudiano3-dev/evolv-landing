#!/usr/bin/env python3
"""EVOLV QA V6: the two checks that gave false positives in V5, measured differently (QA_CALIBRATION_V6.md).
Thresholds are the V5 ones (accessory 0.06 / 0.12, blotchPct 1 / 4); skinStepPct uses 1 / 4 as review only."""
import numpy as np
from scipy.ndimage import label, binary_dilation, distance_transform_edt

import hybrid as HY
import pilot as P
import qa_v5 as Q5


def _segment_dist(H, W, p0, p1):
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    d = p1 - p0
    t = np.clip(((xx - p0[0]) * d[0] + (yy - p0[1]) * d[1]) / max(float(d @ d), 1e-6), 0, 1)
    return np.hypot(xx - (p0[0] + t * d[0]), yy - (p0[1] + t * d[1]))


def forearm_width(al, c, v, hand):
    """Width of the opaque figure across the forearm at c (direction v), clipped to 0.5 · hand each side."""
    H, W = al.shape
    n = 0
    for sgn in (1, -1):
        for k in range(int(0.5 * hand)):
            x, y = (c + sgn * k * v).round().astype(int)
            if not (0 <= x < W and 0 <= y < H) or not al[y, x]:
                break
            n += 1
    return max(n, 1)


def accessory_v6(img, A, ref, garment=None):
    """Per side: worst share, in the 5 V5 discs, of dark non-skin pixels that belong to a dark component lying mostly
    inside the wrist corridor and not touching the guide garment (shorts, tee, hair are foreign)."""
    H, W = img.shape[:2]
    al = img[..., 3] > 200
    lab = P.to_lab(img[..., :3])
    skin = Q5._skin(lab, ref) & al
    dark = (lab[..., 0] < ref[0] - 35) & ~skin & al
    comp, n = label(dark)
    hand = 0.108 * (A["ground"][1] - A["top"][1])
    out = {}
    gar = binary_dilation(garment, iterations=2) if garment is not None else None
    for side in ("L", "R"):
        e, w = np.array(A["elbow" + side], float), np.array(A["wrist" + side], float)
        p0, p1 = e + 0.5 * (w - e), e + 1.15 * (w - e)
        dist = _segment_dist(H, W, p0, p1)
        corr = dist <= 0.16 * hand
        wide = dist <= (0.16 + 0.08) * hand
        # the arm's real direction: principal axis of the skin in the corridor (the guide's axis can be off by
        # 10–20° where the model moved the hand)
        sy, sx = np.where(skin & corr)
        u = (p1 - p0) / max(np.linalg.norm(p1 - p0), 1e-6)
        if len(sx) > 200:
            q = np.stack([sx, sy], 1).astype(np.float32)
            q -= q.mean(0)
            ev = np.linalg.eigh(q.T @ q)[1][:, -1]
            u = ev if ev @ u >= 0 else -ev
        across_dir = np.array([-u[1], u[0]])
        ids = np.unique(comp[corr & dark])
        ids = ids[ids > 0]
        own = np.zeros(n + 1, bool)
        for i in ids:
            c = comp == i
            inside = (c & wide).sum() / c.sum()
            touches = gar is not None and bool((c & gar).any())
            if inside < 0.5 or touches:
                continue
            # shape (rule added after the first run on the labelled set, see QA_CALIBRATION_V6.md §1): a watch or a
            # band runs ACROSS the forearm; the dark rim of the arm's own shadowed edge runs ALONG it
            ys, xs = np.where(c & wide)
            v = across_dir
            q = np.stack([xs, ys], 1).astype(np.float32)
            across = float(np.ptp(q @ v)) + 1
            along = float(np.ptp(q @ np.array([v[1], -v[0]]))) + 1
            own[i] = not (along >= 3 * across and c.sum() > 30)
        acc = own[comp] & dark
        if "DEBUG" in globals():
            DEBUG["acc" + side] = acc
        worst = 0.0
        for t in (0.55, 0.7, 0.85, 1.0, 1.1):
            d = Q5._disc(H, W, e + t * (w - e), 0.16 * hand) & al
            if garment is not None:
                d &= ~garment
            if d.sum() > 20:
                worst = max(worst, float(acc[d].mean()))
        out["accessory" + side] = round(worst, 3)
    return out


def skin_model(master_rgba, ref):
    """Linear a*(L), b*(L) over the master's own skin family pixels (lights and shadows), and the master's own
    block-residual and step distributions (the physiological variation)."""
    lab = P.to_lab(master_rgba[..., :3])
    fam = HY.skin_family(lab, ref) & (master_rgba[..., 3] > 250)
    L, a, b = lab[fam, 0], lab[fam, 1], lab[fam, 2]
    X = np.stack([L, np.ones_like(L)], 1)
    ca = np.linalg.lstsq(X, a, rcond=None)[0]
    cb = np.linalg.lstsq(X, b, rcond=None)[0]
    m = {"a": ca.tolist(), "b": cb.tolist()}
    r, s = _blocks(lab, fam, m, interior=distance_transform_edt(fam) > 6)
    # T: the smallest value that leaves at most 1 % of the master's own blocks above it (≤ 1 % by construction)
    if len(r):
        rs = np.sort(r)
        k = int(np.floor(0.01 * len(rs)))
        m["T"] = max(4.0, float(rs[len(rs) - 1 - k]))
    else:
        m["T"] = 4.0
    m["S"] = max(6.0, float(np.percentile(s, 99))) if len(s) else 6.0
    m["masterBlotchPct"] = round(100.0 * float((r > m["T"]).mean()), 2) if len(r) else None
    return m


def step_map(L):
    """Lightness step strength per pixel: difference of 3-px means across the pixel minus 1/6 of the difference of
    6-px means 9 px away. A linear gradient g gives 3g − 18g/6 = 0; a step Δ gives Δ − Δ/6 = 5Δ/6. Max of the
    vertical and horizontal directions."""
    from scipy.ndimage import uniform_filter1d
    out = np.zeros_like(L)
    for ax in (0, 1):
        m3 = uniform_filter1d(L, 3, axis=ax)
        m6 = uniform_filter1d(L, 6, axis=ax)
        inner = np.abs(np.roll(m3, 2, ax) - np.roll(m3, -2, ax))
        outer = np.abs(np.roll(m6, 9, ax) - np.roll(m6, -9, ax))
        out = np.maximum(out, inner - outer / 6.0)
    return out


def _blocks(lab, fam, m, block=24, interior=None):
    rs, ss = [], []
    H, W = fam.shape
    st = step_map(lab[..., 0])
    ok = fam if interior is None else fam & interior
    for y in range(0, H - block + 1, block):
        for x in range(0, W - block + 1, block):
            f = fam[y:y + block, x:x + block]
            if f.mean() < 0.9:
                continue
            if interior is not None and interior[y:y + block, x:x + block].mean() < 0.9:
                continue
            px = lab[y:y + block, x:x + block][f]
            med = np.median(px, 0)
            pa = m["a"][0] * med[0] + m["a"][1]
            pb = m["b"][0] * med[0] + m["b"][1]
            rs.append(float(np.hypot(med[1] - pa, med[2] - pb)))
            # a step must run across the block: the 90th percentile, not one pixel of hair or a pore
            ss.append(float(np.percentile(st[y:y + block, x:x + block][ok[y:y + block, x:x + block]], 90)))
    return np.array(rs), np.array(ss)


def blotch_v6(img, edited, ref, model):
    """blotchPct (chroma off the skin model) and skinStepPct (lightness steps) over the edited skin."""
    lab = P.to_lab(img[..., :3])
    ed = (edited > 0.5) & (img[..., 3] > 250)
    fam = HY.skin_family(lab, ref) & ed
    interior = distance_transform_edt(fam) > 6
    r, s = _blocks(lab, fam, model, interior=interior)
    if not len(r):
        return {"blotchPct": None, "skinStepPct": None}
    return {"blotchPct": round(100.0 * float((r > model["T"]).mean()), 2),
            "blotchWorstR": round(float(r.max()), 1),
            "skinStepPct": round(100.0 * float((s > model["S"]).mean()), 2),
            "blocks": int(len(r))}


def judge_v6(m):
    fails, reviews = [], []
    for k, (rv, fl, can_fail) in {"blotchPct": (1.0, 4.0, True), "skinStepPct": (1.0, 4.0, False),
                                   "accessoryL": (0.06, 0.12, True), "accessoryR": (0.06, 0.12, True)}.items():
        v = m.get(k)
        if v is None:
            continue
        if v > fl and can_fail:
            fails.append(f"{k} {v}")
        elif v > rv:
            reviews.append(f"{k} {v}")
    return fails, reviews


def hands_v6(img, A, ref):
    """handsVisible per side, disc placed on the hand the model painted (QA_CALIBRATION_V6.md §4)."""
    H, W = img.shape[:2]
    al = img[..., 3] > 200
    lab = P.to_lab(img[..., :3])
    skin = Q5._skin(lab, ref) & al
    hand = 0.108 * (A["ground"][1] - A["top"][1])
    comp, _ = label(skin)
    out = {}
    for side in ("L", "R"):
        e, w = np.array(A["elbow" + side], float), np.array(A["wrist" + side], float)
        corr = _segment_dist(H, W, e + 0.3 * (w - e), w) <= 0.16 * hand
        sy, sx = np.where(skin & corr)
        u = (w - e) / max(np.linalg.norm(w - e), 1e-6)
        if len(sx) < 200:
            out["handsVisible" + side] = 0.0
            continue
        q = np.stack([sx, sy], 1).astype(np.float32)
        ev = np.linalg.eigh((q - q.mean(0)).T @ (q - q.mean(0)))[1][:, -1]
        u = ev if ev @ u >= 0 else -ev
        ids = np.unique(comp[skin & corr])
        ids = ids[ids > 0]
        arm = np.isin(comp, ids)
        reach = _segment_dist(H, W, e, e + 1.6 * np.linalg.norm(w - e) * u) <= 0.6 * hand
        ys, xs = np.where(arm & reach)
        proj = (xs - e[0]) * u[0] + (ys - e[1]) * u[1]
        tip = float(proj.max()) if len(proj) else 0.0
        c = e + (tip - 0.5 * hand) * u
        d = Q5._disc(H, W, c, 0.35 * hand)
        out["handsVisible" + side] = round(float(skin[d].mean()), 3)
    return out
