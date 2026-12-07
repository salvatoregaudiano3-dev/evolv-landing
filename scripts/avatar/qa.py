#!/usr/bin/env python3
"""Geometric acceptance checks for illustrated parts (dev only, Pillow + numpy).

A part is accepted only if putting it on the master does not change the character: same head, same face,
same neck, same shoulders, same body silhouette. Garments may add the volume of their fabric, never a
different body. Every check compares the composed result (base or reduced base + layer) with the master.

  python3 -I scripts/avatar/qa.py                 # check every part in parts.json against its current output
  python3 -I scripts/avatar/qa.py --only f_bust_top_tank

Inputs: the UNCROPPED full-canvas layers in art/avatar/layers/ (source_of()); the public files are crops of
them (build_parts.py), so QA never depends on how a layer is packaged for the web.

Thresholds: scripts/avatar/qa_thresholds.json (one set per part kind). A failing part is NOT hidden from
developers: build_parts.py writes its status into the engine manifest, the public studio leaves it out and
the dev studio shows it with a "QA" badge.
"""
import argparse, json, os, sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import views

HERE = os.path.dirname(os.path.abspath(__file__))
THRESHOLDS = os.path.join(HERE, "qa_thresholds.json")
PUBLIC_ROOT = "public/avatar/raster/"
SOURCE_ROOT = "art/avatar/layers/"


def source_of(out):
    """Full-canvas (uncropped) extraction output behind a public part file: public/avatar/raster/m/x.webp →
    art/avatar/layers/m/x.webp. Extraction writes here; the web files are cropped copies."""
    if not out.startswith(PUBLIC_ROOT):
        raise SystemExit(f"part output outside {PUBLIC_ROOT}: {out}")
    return SOURCE_ROOT + out[len(PUBLIC_ROOT):]


def rgba(p_or_im):
    im = p_or_im if isinstance(p_or_im, Image.Image) else Image.open(p_or_im)
    return np.asarray(im.convert("RGBA")).astype(np.int32)


def over(base, layer):
    b = Image.fromarray(base.astype(np.uint8), "RGBA")
    l = Image.fromarray(layer.astype(np.uint8), "RGBA")
    return np.asarray(Image.alpha_composite(b, l)).astype(np.int32)


def solid(a):
    return a[..., 3] > 128


def shoulder_line(sil, cx, chin_y, offsets):
    """Top of the silhouette (first opaque row below the chin) at each column cx ± offset."""
    out = {}
    for d in offsets:
        for x in (cx - d, cx + d):
            col = np.where(sil[int(chin_y):, int(x)])[0]
            out[int(x)] = int(col[0] + chin_y) if len(col) else None
    return out


def run_width(row, cx, reach=260):
    """Width of the opaque run containing (or nearest to) the centre, within ±reach."""
    xs = np.where(row[max(0, cx - reach) : cx + reach])[0] + max(0, cx - reach)
    if not len(xs):
        return 0
    cuts = np.where(np.diff(xs) > 3)[0]
    segs = [(s[0], s[-1] + 1) for s in np.split(xs, cuts + 1)]
    best = min(segs, key=lambda s: 0 if s[0] <= cx < s[1] else min(abs(s[0] - cx), abs(s[1] - cx)))
    return int(best[1] - best[0])


def centre_run(row, cx):
    """(left, right) of the opaque run through column cx, or None."""
    if not row[cx]:
        return None
    l = r = cx
    while l > 0 and row[l - 1]:
        l -= 1
    while r < len(row) - 1 and row[r + 1]:
        r += 1
    return l, r


def retreat(seq, outward):
    """Largest inward step of a contour after it has already been further out (a bump), in px."""
    best, ext = 0, None
    for v in seq:
        if v is None:
            continue
        if ext is None or (v - ext) * outward > 0:
            ext = v
        best = max(best, (ext - v) * outward)
    return best


def straight_edge(img, anc, io, thresh=9):
    """Longest straight horizontal luminance edge inside skin between neck and chest (a visible seam or a
    redrawn line), in units of the interocular distance. Natural anatomy (clavicles, pecs) is curved."""
    from PIL import ImageFilter
    from extract_layer import skin_of

    ny = int(anc["neck"][1])
    lum = np.asarray(Image.fromarray(img[..., :3].astype(np.uint8)).convert("L").filter(ImageFilter.GaussianBlur(1.5))).astype(np.float32)
    sk = skin_of(img)
    best, at = 0, None
    for y in range(max(3, ny - 90), min(img.shape[0] - 3, ny + 140)):
        g = lum[y + 2] - lum[y - 2]
        ok_skin = sk[y] & sk[y + 3] & sk[y - 3]
        for sgn in (1, -1):
            ok = ((g * sgn) > thresh) & ok_skin
            # longest run of True
            padded = np.concatenate(([0], ok.astype(np.int8), [0]))
            d = np.diff(padded)
            starts, ends = np.where(d == 1)[0], np.where(d == -1)[0]
            if len(starts):
                m = int((ends - starts).max())
                if m > best:
                    best, at = m, y
    return round(best / io, 2), at


def metrics(kind, master, composed, anc, rep=None):
    """All numbers for one part. `master`, `composed`: RGBA arrays on the master canvas. Geometric values
    are in units of io, the master's interocular distance (the character's own scale)."""
    h, w = master.shape[:2]
    cx = int(round((anc["eyeL"][0] + anc["eyeR"][0]) / 2))
    eye_y = int(min(anc["eyeL"][1], anc["eyeR"][1]))
    mouth_y, chin_y, neck_y = int(anc["mouth"][1]), int(anc["chin"][1]), int(anc["neck"][1])
    io = float(abs(anc["eyeR"][0] - anc["eyeL"][0]))
    m_sil, c_sil = solid(master), solid(composed)
    diff = np.abs(master[..., :3] - composed[..., :3]).mean(-1)
    out = {}
    # the face (brows → mouth, between the outer eye corners) must stay the master's
    fy0 = eye_y - int(0.25 * io)
    fy1 = mouth_y - int(0.25 * io) if kind == "beard" else mouth_y + int(0.15 * io)
    fx0, fx1 = cx - int(0.8 * io), cx + int(0.8 * io)
    if kind == "eyes-closed":
        # only the eyes may change: inside the eye regions they must (the lids close), outside never
        from extract_layer import eye_regions
        eye = eye_regions(anc, (h, w)) > 0
        face = np.zeros((h, w), bool)
        face[fy0:fy1, fx0:fx1] = True
        out["eyeChange"] = round(float(diff[eye].mean()), 2)
        out["outsideChange"] = round(float(diff[face & ~eye].mean()), 2)
    else:
        out["faceChange"] = round(float(diff[fy0:fy1, fx0:fx1].mean()), 2)
    if rep and "faceDiff" in rep:
        out["faceDiff"] = round(float(rep["faceDiff"]), 1)
    if kind in ("top", "top-reveal"):
        out["headChange"] = round(float(diff[: chin_y + 40][m_sil[: chin_y + 40]].mean()), 2)
        if rep and "scale" in rep:
            out["scaleDev"] = round(abs(float(rep["scale"]) - 1), 3)
        # neck → shoulder contour must not bulge (a wider variant neck pasted beside the master's)
        ys = range(chin_y + 40, min(h, neck_y + 80), 2)
        runs = [centre_run(c_sil[y], cx) for y in ys]
        bump = max(retreat([r[0] if r else None for r in runs], -1), retreat([r[1] if r else None for r in runs], 1))
        out["neckBump"] = round(bump / io, 3)
        # shoulder line (top contour) on the shoulders and, further out, on the arms cut by the frame:
        # composite - master, in io (+ = lower than the master, - = higher)
        def top_y(sil, x):
            col = np.where(sil[chin_y:, x])[0]
            return int(col[0] + chin_y) if len(col) else None

        def deltas(lo, hi):
            d = []
            for x in range(0, w, 4):
                off = abs(x - cx) / io
                if lo <= off < hi:
                    a, b = top_y(m_sil, x), top_y(c_sil, x)
                    if a is not None and b is not None:
                        d.append((b - a) / io)
            return d

        sh, arm = deltas(2.0, 2.6), deltas(2.6, 99)
        out["shoulderUp"] = round(max(0.0, -min(sh)), 3) if sh else 0.0
        out["shoulderDown"] = round(max(0.0, max(sh)), 3) if sh else 0.0
        out["armShift"] = round(max(abs(v) for v in arm), 3) if arm else 0.0
    if kind == "top-reveal":
        out["straightEdge"], _ = straight_edge(composed, anc, io)
    if kind in MASKING_THRESHOLDS:
        # masking kinds (masking.py): nothing may change outside the kind's region prior
        import masking
        outside = (masking.change_prior(kind, anc, (h, w)) <= 0.02) & (m_sil | c_sil)
        out["outsideChange"] = round(float(diff[outside].mean()), 2) if outside.any() else 0.0
    al = (rep or {}).get("align")
    if al:  # imports registered by align.py (rows with "align": true); legacy rows carry none → metrics unchanged
        out["alignShift"] = al["transform"]["refShiftPx"]
        out["alignResidual"] = al["residual"]
        out["exposureDelta"] = al["exposure"]["exposureDelta"]
    return out


# Kinds extracted by masking.py (no real sample yet: synthetic calibration, see AVATAR_PIPELINE.md §5), used when
# qa_thresholds.json has no entry for the kind. The alignment limits apply to every row that carries alignment
# metrics (imports registered by align.py); legacy rows have none, so their verdicts are unchanged.
MASKING_THRESHOLDS = {
    "head": {"outsideChange": {"max": 4}},
    "acc-head": {"outsideChange": {"max": 4}},
    "acc-body": {"outsideChange": {"max": 4}, "faceChange": {"max": 4}},
    "acc-front": {},
    "bottom": {"outsideChange": {"max": 4}, "faceChange": {"max": 4}},
    "shoes": {"outsideChange": {"max": 4}, "faceChange": {"max": 4}},
}
ALIGN_THRESHOLDS = {"alignResidual": {"max": 35}, "alignShift": {"max": 80}, "exposureDelta": {"max": 25}}


def judge(kind, m, thresholds):
    """Return the list of failed checks (empty = accepted)."""
    t = {**ALIGN_THRESHOLDS, **(thresholds[kind] if kind in thresholds else MASKING_THRESHOLDS[kind])}
    fails = []
    for key, rule in t.items():
        if key.startswith("_") or key not in m:
            continue
        v = m[key]
        if "max" in rule and abs(v) > rule["max"]:
            fails.append(f"{key} {v} > {rule['max']}")
        if "min" in rule and v < rule["min"]:
            fails.append(f"{key} {v} < {rule['min']}")
        if "absDev" in rule and abs(v - rule.get("ref", 0)) > rule["absDev"]:
            fails.append(f"{key} {v} outside {rule.get('ref', 0)} ± {rule['absDev']}")
    return fails


def check_part(p, masters, rep=None, thresholds=None):
    """QA of one parts.json row against the master of its view (masters.json, views.view_of)."""
    thresholds = thresholds or json.load(open(THRESHOLDS))
    v = views.view_of(masters, p["gender"], views.part_view(p))
    master = rgba(v.get("baseFull", v["base"]))  # wide bust: the uncropped base (build_parts.prepare_masters)
    base = rgba(source_of(p["baseOut"])) if p.get("baseOut") else master
    composed = over(base, rgba(source_of(p["out"])))
    m = metrics(p["part"], master, composed, v["anchors"], rep)
    fails = judge(p["part"], m, thresholds)
    return {"status": "ok" if not fails else "needs-fix", "failures": fails, "metrics": m}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    ap.add_argument("--reports", help="directory of build_parts.py JSON reports (registration scale, seam)")
    a = ap.parse_args()
    masters = views.load()
    parts = json.load(open(os.path.join(HERE, "parts.json")))
    bad = 0
    for p in parts:
        if a.only and a.only not in p["variant"]:
            continue
        rep = None
        if a.reports:
            f = os.path.join(a.reports, f"{p['gender']}_{os.path.basename(p['out'])}.json")
            rep = json.load(open(f)) if os.path.exists(f) else None
        r = check_part(p, masters, rep)
        bad += r["status"] != "ok"
        print(f"{r['status']:9} {p['variant']}: {json.dumps(r['metrics'])}" + (f"  ✗ {'; '.join(r['failures'])}" if r["failures"] else ""))
    sys.exit(0)


if __name__ == "__main__":
    main()
