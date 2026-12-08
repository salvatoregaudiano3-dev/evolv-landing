#!/usr/bin/env python3
"""EVOLV V5 QA: the defects V4 let through, measured on the finished RGBA against the MPFB2 guide anchors.

Thresholds are fixed HERE, before the V5 images exist, and are not tuned on them (V5 brief: "Non abbassare le
soglie di qualità"). Each check returns a number; judge_v5() turns numbers into pass / review / fail.

  armsVisible   per forearm: share of 21 points on the guide's elbow→wrist segment with skin around them.
                Arms behind the back put backdrop or torso there.            fail < 0.60, review < 0.80
  handsVisible  per hand: skin share of a disc past the guide wrist, where the hand must be.
                                                                              fail < 0.25, review < 0.40
  accessory     per wrist: share of dark non-skin opaque pixels in a disc at the wrist (a watch, a band).
                                                                              fail > 0.12, review > 0.06
  edgeHalo      semi-transparent edge pixels (8 < alpha < 200) below the chin whose colour is light (max RGB > 190):
                on a dark app background they show as a light halo; % of the figure's pixels below the chin.
                                                                              fail > 2.5, review > 1.0
                (The V4 "light stripes" at the hips are the backdrop seen through a narrow arm–torso gap where
                the arm is pressed to or behind the body: armsVisible catches that pose. A gap metric alone did
                not separate the striped V4 figures from the clean ones, so it is not used as a gate.)
  regionDE      ΔE76 of the median Lab of each region (neck, arms, legs) to the master's face skin.
                                                                              fail > 6.0, review > 4.0
  coreMaxDiff   the identity core (eyes, brows, nose) vs the master: must be 0 (checked by the pilot).

Build difference (between adjacent builds of a gender, on the alpha): 1 − IoU at full size and on a 64×128
thumbnail, and the largest relative width difference at shoulder/chest/waist/hip/thigh rows.
                                                                  fail < 4 %, review < 6 % (thumbnail 1 − IoU)
"""
import numpy as np
from PIL import Image

import pilot as P

T = {"armsVisible": ("min", 0.80, 0.60), "handsVisible": ("min", 0.40, 0.25), "accessory": ("max", 0.06, 0.12),
     "edgeHalo": ("max", 1.0, 2.5), "regionDE": ("max", 4.0, 6.0)}


def edge_halo(img, chin_y):
    a = img[..., 3]
    semi = (a > 8) & (a < 200)
    semi[:int(chin_y) + 60] = False
    fig = a > 8
    fig[:int(chin_y) + 60] = False
    return round(100.0 * (semi & (img[..., :3].max(-1) > 190)).sum() / max(fig.sum(), 1), 3)
BUILD_DIFF = (0.06, 0.04)  # review, fail: thumbnail 1 − IoU between adjacent builds


def _disc(H, W, c, r):
    yy, xx = np.ogrid[0:H, 0:W]
    return (yy - c[1]) ** 2 + (xx - c[0]) ** 2 <= r * r


def _skin(lab, ref):
    """Lenient skin test (shading included: a forearm in shadow still counts)."""
    d_ab = np.hypot(lab[..., 1] - ref[1], lab[..., 2] - ref[2])
    return (d_ab < 18) & (lab[..., 0] > ref[0] - 35) & (lab[..., 0] < ref[0] + 28)


def checks(img, A, ref, garment=None, chin_y=None):
    """img: H×W×4 float 0..255 (finished RGBA); A: guide anchors in canvas px; ref: master face skin Lab."""
    H, W = img.shape[:2]
    al = img[..., 3] > 200
    lab = P.to_lab(img[..., :3])
    skin = _skin(lab, ref) & al
    stature = A["ground"][1] - A["top"][1]
    hand = 0.108 * stature
    m = {}
    for side in ("L", "R"):
        e, w = np.array(A["elbow" + side], float), np.array(A["wrist" + side], float)
        r = max(6.0, 0.012 * stature)
        ok = 0
        pts = [e + t * (w - e) for t in np.linspace(0.1, 0.95, 21)]
        for p in pts:
            d = _disc(H, W, p, r)
            ok += skin[d].mean() > 0.3
        m["armsVisible" + side] = round(ok / len(pts), 3)
        u = (w - e) / max(np.linalg.norm(w - e), 1)
        hc = w + u * 0.5 * hand
        d = _disc(H, W, hc, 0.35 * hand)
        m["handsVisible" + side] = round(float(skin[d].mean()), 3)
        # wrist band anywhere from the lower forearm to the hand (V5 batch: a band 0.2 forearm above the guide
        # wrist was missed by a single disc): the worst of 5 discs along that stretch
        dark = (lab[..., 0] < ref[0] - 35) & ~skin
        worst = 0.0
        for t in (0.55, 0.7, 0.85, 1.0, 1.1):
            d = _disc(H, W, e + t * (w - e), 0.16 * hand) & al
            if garment is not None:
                d &= ~garment
            if d.sum() > 20:
                worst = max(worst, float(dark[d].mean()))
        m["accessory" + side] = round(worst, 3)
    m["edgeHalo"] = edge_halo(img, chin_y if chin_y is not None else A["chin"][1])
    C = np.hypot(lab[..., 1], lab[..., 2])
    regions = regions_of(A, H, W)
    for k, reg in regions.items():
        reg = reg & al & (lab[..., 0] > 12)
        if garment is not None:
            reg &= ~garment
        # the garment is black: keep the pixels that are not garment-dark and not backdrop-grey
        reg &= ~((lab[..., 0] < ref[0] - 35) & (np.hypot(lab[..., 1] - ref[1], lab[..., 2] - ref[2]) > 10))
        reg &= ~((C < 6) & (lab[..., 0] > 78))
        m["regionDE_" + k] = round(float(np.linalg.norm(np.median(lab[reg], 0) - ref)), 2) if reg.sum() > 200 else None
    return m


def regions_of(A, H, W):
    """Neck (chin → shoulders), arms (shoulder → wrist), legs (knee → ankle) around the guide anchors."""
    stature = A["ground"][1] - A["top"][1] if "ground" in A else 4 * (A["chin"][1] - A["top"][1])
    yy, xx = np.mgrid[0:H, 0:W]
    sh_y = (A["shoulderL"][1] + A["shoulderR"][1]) / 2
    out = {"neck": (yy > A["chin"][1] + 30) & (yy < sh_y - 10) &
                   (np.abs(xx - A["neck"][0]) < 0.35 * abs(A["shoulderL"][0] - A["shoulderR"][0]))}
    if "elbowL" not in A:
        return out
    arm = np.zeros((H, W), bool)
    for side in ("L", "R"):
        for a_, b_ in (("shoulder", "elbow"), ("elbow", "wrist")):
            p0, p1 = np.array(A[a_ + side], float), np.array(A[b_ + side], float)
            for t in np.linspace(0.15 if a_ == "shoulder" else 0, 1, 12):
                arm |= _disc(H, W, p0 + t * (p1 - p0), 0.015 * stature)
    out["arms"] = arm
    if "kneeL" in A and A["kneeL"][1] < H:
        leg = np.zeros((H, W), bool)
        for side in ("L", "R"):
            p0, p1 = np.array(A["knee" + side], float), np.array(A["ankle" + side], float)
            for t in np.linspace(0.1, 0.9, 12):
                leg |= _disc(H, W, p0 + t * (p1 - p0), 0.018 * stature)
        out["leg"] = leg
        out["legs"] = out.pop("leg")
    return out


def checks_bust(img, ref, chin_y):
    """Bust: light strip and the neck/upper-chest skin (the arms are cut by the frame)."""
    H, W = img.shape[:2]
    al = img[..., 3] > 200
    lab = P.to_lab(img[..., :3])
    C = np.hypot(lab[..., 1], lab[..., 2])
    body = al.copy()
    body[:int(chin_y) + 40] = False
    m = {"edgeHalo": edge_halo(img, chin_y)}
    neck = body & (np.arange(H)[:, None] < chin_y + 0.12 * H) & _skin(lab, ref)
    m["regionDE_neck"] = round(float(np.linalg.norm(np.median(lab[neck], 0) - ref)), 2) if neck.sum() > 200 else None
    return m


def judge_v5(m):
    fails, reviews = [], []
    for k, v in m.items():
        if v is None:
            continue
        base = next((b for b in T if k.startswith(b)), None)
        if base is None:
            continue
        kind, rv, fl = T[base]
        bad = (v < fl) if kind == "min" else (v > fl)
        warn = (v < rv) if kind == "min" else (v > rv)
        if bad:
            fails.append(f"{k} {v}")
        elif warn:
            reviews.append(f"{k} {v}")
    return fails, reviews


def build_difference(alphas, rows=None):
    """alphas: ordered list of (name, H×W bool); rows: name → {measure: y}. Adjacent pairs."""
    out = []
    for (n0, a0), (n1, a1) in zip(alphas, alphas[1:]):
        iou = (a0 & a1).sum() / max((a0 | a1).sum(), 1)
        t0 = np.asarray(Image.fromarray(a0.astype(np.uint8) * 255).resize((64, 128), Image.BILINEAR)) > 127
        t1 = np.asarray(Image.fromarray(a1.astype(np.uint8) * 255).resize((64, 128), Image.BILINEAR)) > 127
        tiou = (t0 & t1).sum() / max((t0 | t1).sum(), 1)
        r = {"pair": f"{n0}↔{n1}", "diffFull": round(float(1 - iou), 4), "diffThumb": round(float(1 - tiou), 4)}
        if rows:
            wd = {}
            for k, y in rows.get(n0, {}).items():
                y1 = rows.get(n1, {}).get(k, y)
                w0, w1 = int(a0[int(y)].sum()), int(a1[int(y1)].sum())
                if w0 and w1:
                    wd[k] = round(w1 / w0 - 1, 3)
            r["widthDiff"] = wd
            r["maxWidthDiff"] = max((abs(v) for v in wd.values()), default=None)
        rv, fl = BUILD_DIFF
        r["status"] = "fail" if r["diffThumb"] < fl else "review" if r["diffThumb"] < rv else "pass"
        out.append(r)
    return out
