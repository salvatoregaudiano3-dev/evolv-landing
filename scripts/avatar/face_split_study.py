#!/usr/bin/env python3
"""Can eyes / nose / lips be separate swappable layers on the approved masters without visible artefacts?

  python3 -I scripts/avatar/face_split_study.py     # → scripts/avatar/reports/face_split/{metrics,verdict}.json + sheets

Experiments (only approved art; nothing is published):
  A. cross-master swap: the other master's feature (eyes, nose, lips) aligned by a similarity transform fitted on
     the anchors eyeL, eyeR, mouth, pasted with a feathered mask (alpha) and with Poisson blending (OpenCV
     seamlessClone when available) — what a "feature layer from another render" would look like;
  B. same-master reshape: the master's own nose / lips scaled ±8 % about their centre and pasted back (a different
     nose/lip SHAPE drawn in the same light — the best case for an independent feature layer);
  C. alignment tolerance: the master's OWN feature pasted back shifted by e px (0…8): the residual is only the
     misregistration, i.e. how many px of anchor error a feature layer tolerates.
Metrics (CIEDE76, CIELAB D65 from colour.py):
  seamExcess   per angular sector (24) around the region: ΔE between the mean colour just inside (4–7 px) and just
               outside (4–7 px) the mask edge, minus the same on the untouched master; mean and max over sectors.
               > ~2.3 (JND) on a smooth face reads as an edge.
  lightExcess  the same on a wider ring (8–16 px): low-frequency shading step (light direction / exposure mismatch).
  edgeGhost    mean ΔE(composite, master) inside the feather band for experiment C (double contours).
"""
import json, os, sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import colour as C  # noqa: E402

try:
    import cv2  # optional: Poisson blending + distance transform
except Exception:  # pragma: no cover
    cv2 = None

OUT = os.path.join(HERE, "reports", "face_split")
JND = 2.3
FEATHER = 6.0


def regions(anc, shape):
    """Elliptic feature regions from the anchors: (cx, cy, rx, ry) per feature. The nose has no anchor: it sits at
    62 % of the way from the eye line to the mouth (measured on both masters by eye)."""
    io = C.interocular(anc)
    ey = (anc["eyeL"][1] + anc["eyeR"][1]) / 2
    ex = (anc["eyeL"][0] + anc["eyeR"][0]) / 2
    return {
        "eyeL": (anc["eyeL"][0], anc["eyeL"][1], 0.33 * io, 0.17 * io),
        "eyeR": (anc["eyeR"][0], anc["eyeR"][1], 0.33 * io, 0.17 * io),
        "nose": ((ex + anc["mouth"][0]) / 2, ey + 0.62 * (anc["mouth"][1] - ey), 0.26 * io, 0.36 * io),
        "lips": (anc["mouth"][0], anc["mouth"][1], 0.36 * io, 0.17 * io),
    }


def ellipse_mask(shape, cx, cy, rx, ry):
    h, w = shape
    yy, xx = np.mgrid[0:h, 0:w]
    return (((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2) <= 1


def signed_distance(mask):
    """+ inside, − outside (px)."""
    if cv2 is not None:
        m = mask.astype(np.uint8)
        return cv2.distanceTransform(m, cv2.DIST_L2, 5) - cv2.distanceTransform(1 - m, cv2.DIST_L2, 5)
    from scipy import ndimage  # fallback
    return ndimage.distance_transform_edt(mask) - ndimage.distance_transform_edt(~mask)


def feather(mask, px=FEATHER):
    sd = signed_distance(mask)
    return np.clip((sd + px / 2) / px, 0, 1)


def ring_excess(comp_lab, orig_lab, mask, r0, r1, sectors=24):
    sd = signed_distance(mask)
    ys, xs = np.nonzero(mask)
    cy, cx = ys.mean(), xs.mean()
    h, w = mask.shape
    yy, xx = np.mgrid[0:h, 0:w]
    ang = ((np.arctan2(yy - cy, xx - cx) + np.pi) / (2 * np.pi) * sectors).astype(int) % sectors
    inner = (sd >= r0) & (sd <= r1)
    outer = (sd <= -r0) & (sd >= -r1)
    ex = []
    for s in range(sectors):
        i, o = inner & (ang == s), outer & (ang == s)
        if i.sum() < 5 or o.sum() < 5:
            continue
        dc = C.de76(comp_lab[i].mean(0), comp_lab[o].mean(0))
        do = C.de76(orig_lab[i].mean(0), orig_lab[o].mean(0))
        ex.append(float(dc - do))
    ex = np.array(ex)
    return {"mean": round(float(np.clip(ex, 0, None).mean()), 2), "max": round(float(ex.max()), 2)}


def similarity(src_pts, dst_pts):
    """Least-squares similarity (scale, rotation, translation) mapping src → dst; returns 2×3."""
    s, d = np.asarray(src_pts, float), np.asarray(dst_pts, float)
    ms, md = s.mean(0), d.mean(0)
    s0, d0 = s - ms, d - md
    a = (s0 * d0).sum() / (s0 ** 2).sum()
    b = (s0[:, 0] * d0[:, 1] - s0[:, 1] * d0[:, 0]).sum() / (s0 ** 2).sum()
    M = np.array([[a, -b, 0], [b, a, 0]])
    M[:, 2] = md - M[:, :2] @ ms
    return M


def warp(img, M, shape):
    h, w = shape
    if cv2 is not None:
        return cv2.warpAffine(img.astype(np.float32), M.astype(np.float32), (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT).astype(np.float64)
    Mi = np.linalg.inv(np.vstack([M, [0, 0, 1]]))[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    sx = Mi[0, 0] * xx + Mi[0, 1] * yy + Mi[0, 2]
    sy = Mi[1, 0] * xx + Mi[1, 1] * yy + Mi[1, 2]
    return np.dstack([C.bilinear(img[..., c], sx, sy) for c in range(img.shape[2])])


def scale_about(img, cx, cy, sx, sy):
    M = np.array([[sx, 0, cx - sx * cx], [0, sy, cy - sy * cy]])
    return warp(img, M, img.shape[:2])


def paste_alpha(dst, src, mask):
    a = feather(mask)[..., None]
    return dst * (1 - a) + src * a


def paste_poisson(dst, src, mask):
    if cv2 is None:
        return None
    m = (feather(mask) > 0.5).astype(np.uint8) * 255
    ys, xs = np.nonzero(m)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    center = (int((x0 + x1 + 1) // 2), int((y0 + y1 + 1) // 2))
    out = cv2.seamlessClone(np.clip(src, 0, 255).astype(np.uint8), np.clip(dst, 0, 255).astype(np.uint8), m, center, cv2.NORMAL_CLONE)
    return out.astype(np.float64)


def measure(comp, orig, mask):
    cl, ol = C.rgb_to_lab(np.clip(comp, 0, 255)), C.rgb_to_lab(orig)
    sd = signed_distance(mask)
    band = np.abs(sd) <= FEATHER / 2 + 1
    return {"seamExcess": ring_excess(cl, ol, mask, 4, 7), "lightExcess": ring_excess(cl, ol, mask, 8, 16),
            "edgeGhost": round(float(C.de76(cl[band], ol[band]).mean()), 2)}


def crop(img, cx, cy, half):
    x0, y0 = int(cx - half), int(cy - half * 0.7)
    return img[y0 : int(cy + half * 0.7), x0 : int(cx + half)]


def run(root=REPO, out=OUT):
    os.makedirs(out, exist_ok=True)
    data = {}
    for g in ("m", "f"):
        img, anc, master, _ = C.load_master(g, root)
        data[g] = (img[..., :3], anc)
    res = {"A_crossSwap": {}, "B_reshape": {}, "C_alignment": {}, "opencv": cv2 is not None}
    sheets = []
    # A. cross-master swap (other → this), aligned on eyeL, eyeR, mouth
    for g, o in (("m", "f"), ("f", "m")):
        dst, anc = data[g]
        src, anc_o = data[o]
        M = similarity([anc_o["eyeL"], anc_o["eyeR"], anc_o["mouth"]], [anc["eyeL"], anc["eyeR"], anc["mouth"]])
        srcw = warp(src, M, dst.shape[:2])
        res_g = {}
        row = []
        for feat, (cx, cy, rx, ry) in regions(anc, dst.shape[:2]).items():
            if feat == "eyeR":
                continue
            mask = ellipse_mask(dst.shape[:2], cx, cy, rx, ry)
            if feat == "eyeL":  # both eyes swap together
                cx2, cy2, rx2, ry2 = regions(anc, dst.shape[:2])["eyeR"]
                mask |= ellipse_mask(dst.shape[:2], cx2, cy2, rx2, ry2)
                feat = "eyes"
            r = {"alpha": measure(paste_alpha(dst, srcw, mask), dst, mask)}
            pc = paste_poisson(dst, srcw, mask)
            if pc is not None:
                r["poisson"] = measure(pc, dst, mask)
            res_g[feat] = r
            half = 0.62 * C.interocular(anc) if feat != "eyes" else 1.0 * C.interocular(anc)
            ccx = cx if feat != "eyes" else (anc["eyeL"][0] + anc["eyeR"][0]) / 2
            ccy = cy if feat != "eyes" else (anc["eyeL"][1] + anc["eyeR"][1]) / 2
            row += [crop(dst, ccx, ccy, half), crop(paste_alpha(dst, srcw, mask), ccx, ccy, half)] + ([crop(pc, ccx, ccy, half)] if pc is not None else [])
        res["A_crossSwap"][f"{o}->{g}"] = res_g
        sheets.append((f"A_swap_{o}_to_{g}", row))
    # B. same master, nose / lips scaled ±8 %
    for g in ("m", "f"):
        dst, anc = data[g]
        rg = regions(anc, dst.shape[:2])
        res_g = {}
        row = []
        for feat in ("nose", "lips"):
            cx, cy, rx, ry = rg[feat]
            for s in (0.92, 1.08):
                src = scale_about(dst, cx, cy, s, s)
                mask = ellipse_mask(dst.shape[:2], cx, cy, rx, ry)
                r = {"alpha": measure(paste_alpha(dst, src, mask), dst, mask)}
                pc = paste_poisson(dst, src, mask)
                if pc is not None:
                    r["poisson"] = measure(pc, dst, mask)
                res_g[f"{feat}x{s}"] = r
                if s == 1.08:
                    half = 0.55 * C.interocular(anc)
                    row += [crop(dst, cx, cy, half), crop(paste_alpha(dst, src, mask), cx, cy, half)] + ([crop(pc, cx, cy, half)] if pc is not None else [])
        res["B_reshape"][g] = res_g
        sheets.append((f"B_reshape_{g}", row))
    # C. alignment tolerance: own feature shifted by e px (diagonal), alpha feather
    for g in ("m", "f"):
        dst, anc = data[g]
        rg = regions(anc, dst.shape[:2])
        res_g = {}
        row = []
        for feat in ("eyeL", "nose", "lips"):
            cx, cy, rx, ry = rg[feat]
            mask = ellipse_mask(dst.shape[:2], cx, cy, rx, ry)
            curve = {}
            for e in (0, 1, 2, 3, 4, 6, 8):
                M = np.array([[1, 0, e / np.sqrt(2)], [0, 1, e / np.sqrt(2)]])
                comp = paste_alpha(dst, warp(dst, M, dst.shape[:2]), mask)
                m = measure(comp, dst, mask)
                curve[e] = {"seamMean": m["seamExcess"]["mean"], "seamMax": m["seamExcess"]["max"], "edgeGhost": m["edgeGhost"]}
                if feat == "nose" and e in (2, 4, 8):
                    row.append(crop(comp, cx, cy, 0.5 * C.interocular(anc)))
            tol = max([e for e, v in curve.items() if v["edgeGhost"] <= JND and v["seamMax"] <= JND] or [0])
            res_g[feat] = {"curve": curve, "tolerancePx": tol}
        res["C_alignment"][g] = res_g
        sheets.append((f"C_shift_nose_{g}", row))
    for name, row in sheets:
        hmin = min(r.shape[0] for r in row)
        C.contact_sheet([[r[:hmin] for r in row]], os.path.join(out, f"{name}.webp"), scale=1)
    with open(os.path.join(out, "metrics.json"), "w") as f:
        json.dump({"_doc": "Generated by scripts/avatar/face_split_study.py (see its docstring). CIEDE76.", **res}, f, indent=1)
        f.write("\n")
    return res


def verdict(res):
    """Rules: a feature can be its own layer if the cross-render swap is seamless with SOME blend (seam and light
    excess ≤ JND, mean over masters) AND the alignment tolerance is ≥ 3 px (the pipeline realigns to ±10 px only
    after a global fit; local feature anchors are hand-measured, ~2–3 px error)."""
    allowed, reasons = [], []
    for feat in ("eyes", "nose", "lips"):
        best = []
        for k, v in res["A_crossSwap"].items():
            m = min(v[feat].values(), key=lambda x: x["seamExcess"]["mean"] + x["lightExcess"]["mean"])
            best.append(max(m["seamExcess"]["mean"], m["lightExcess"]["mean"]))
        key = "eyeL" if feat == "eyes" else feat
        tol = min(res["C_alignment"][g][key]["tolerancePx"] for g in ("m", "f"))
        ghost = min(max([e for e, v in res["C_alignment"][g][key]["curve"].items() if v["edgeGhost"] <= JND] or [0]) for g in ("m", "f"))
        ok = max(best) <= JND and tol >= 3
        reasons.append(f"{feat}: cross-render swap worst best-blend excess {max(best):.2f} ΔE (JND {JND}); alignment tolerance {tol} px "
                       f"(seam criterion; {ghost} px on ghosting alone) → {'OK' if ok else 'NO'}")
        if ok:
            allowed.append(feat)
    b = [max(x["seamExcess"]["mean"], x["lightExcess"]["mean"]) for g in res["B_reshape"].values() for v in g.values() for k, x in v.items() if k == "poisson"]
    reasons.append(f"same-master reshape ±8 % (nose, lips) with Poisson: worst excess {max(b):.2f} ΔE — feasible only as an in-place edit of the "
                   "SAME render (same light, same skin), i.e. inside a face preset, not as a free layer across presets")
    reasons.append("eyeColor and browColor: recoloured in place on the face render (colour.py masks), no geometry change → separable; "
                   "eye colour is production-ready (7 derived colours per gender), brow colour follows hair colour and no hair tint passes today")
    return {"independentFeatures": len(allowed) == 3, "allowed": allowed + ["eyeColor", "browColor"], "reasons": reasons,
            "recommendation": ("independent feature layers" if len(allowed) == 3 else
                               "coherent face presets (whole face per preset, same light/skin), with eye colour and brow colour as derived overlays")}


def main():
    res = run()
    v = verdict(res)
    with open(os.path.join(OUT, "verdict.json"), "w") as f:
        json.dump(v, f, indent=1)
        f.write("\n")
    print(json.dumps(v, indent=1))


if __name__ == "__main__":
    main()
