#!/usr/bin/env python3
"""Measure MPFB2 body widths (full-body silhouette masks from render_guides.py) and compare them with the engine
catalogue: src/avatar-engine/catalog.ts BUILDS half-widths, as ratios to `medium` of the same gender.

  python3 -I scripts/avatar/mpfb/calibrate.py <render_dir> [--json out.json]
  python3 -I scripts/avatar/mpfb/calibrate.py --fit <work_dir> --bpy <python with bpy> --mpfb-src <mpfb2/src/mpfb> [--iters 3]
      fits the torso/measure-* targets of every build (renders with the arms in the rest pose so they do not touch
      the torso) and writes <work_dir>/spec.json for render_guides.py --spec.

Rows (full view, px from the projected MPFB anchors): shoulder = shoulder joints + 4 % of the shoulder→pelvis
span (deltoids, the widest point), chest = 30 %, waist = 62 %, hip = pelvis + 6 % of pelvis→knee. Width = the
run of the silhouette that contains the body's centre line (arms separate from it are not counted).
"""
import json
import os
import re
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CATALOG = os.path.join(HERE, "..", "..", "..", "src", "avatar-engine", "catalog.ts")
KEYS = ("shoulder", "chest", "waist", "hip")
LIMBS = ("arm", "thigh", "calf", "neck")  # V4: limbs and neck are fitted too (AVATAR_BODY_V4.md)
ALL = KEYS + LIMBS
TARGETS_V4 = os.path.join(HERE, os.environ.get("EVOLV_BUILD_TARGETS", "builds_targets_v5.json"))


def catalogue():
    src = open(CATALOG).read()
    out = {}
    for m in re.finditer(r'\{ id: "([a-z-]+)", label: "[^"]+",(?: genders: \[[^\]]*\],)? p: \{ ([^}]*)\}', src[src.index("export const BUILDS"):]):
        vals = dict((k.strip(), float(v)) for k, v in (kv.split(":") for kv in m.group(2).split(",")))
        out[m.group(1)] = {k: vals[k] for k in ALL}
        if m.group(1) == "very-full":
            break
    return out


def central_run(row, cx):
    on = row > 127
    if not on[cx]:
        return 0
    l = cx
    while l > 0 and on[l - 1]:
        l -= 1
    r = cx
    while r < len(on) - 1 and on[r + 1]:
        r += 1
    return r - l + 1


def perp_width(mask, p0, p1, t=0.5):
    """Width of the limb across the segment p0→p1 at fraction t (perpendicular scan of the mask)."""
    p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
    d = p1 - p0
    d /= max(np.linalg.norm(d), 1e-6)
    n = np.array([-d[1], d[0]])
    c = p0 + t * (p1 - p0)
    H, W = mask.shape

    def on(q):
        x, y = int(round(q[0])), int(round(q[1]))
        return 0 <= x < W and 0 <= y < H and mask[y, x] > 127
    if not on(c):
        return 0
    w = 1
    for sgn in (1, -1):
        k = 1
        while on(c + sgn * k * n) and k < 400:
            k += 1
        w += k - 1
    return w


def leg_width(mask, y, x_leg, x_centre):
    """Leg width at row y: the run containing x_leg; where the thighs touch, from the centre line outwards."""
    row = mask[int(round(y))] > 127
    x = int(round(x_leg))
    if not row[x]:
        return 0
    l = x
    while l > 0 and row[l - 1]:
        l -= 1
    r = x
    while r < len(row) - 1 and row[r + 1]:
        r += 1
    xc = int(round(x_centre))
    if l <= xc <= r:  # merged legs: half from the centre line
        return (r - xc) if x_leg > xc else (xc - l)
    return r - l + 1


def measure_limbs(mask, a):
    """arm: upper arm across shoulder→elbow at 55 %; thigh: 50 % pelvis→knee; calf: 35 % knee→ankle; neck: halfway
    chin→neck joint (central run). Averages of the two sides."""
    out = {}
    if "elbowL" in a:
        out["arm"] = (perp_width(mask, a["shoulderL"], a["elbowL"], 0.55) + perp_width(mask, a["shoulderR"], a["elbowR"], 0.55)) / 2
    cx = a["pelvis"][0]
    ype = a["pelvis"][1]
    # V4b: mid-thigh (50 %), where the legs are apart in most builds; at 30 % the touching thighs made the fit
    # inflate the upper outer thigh (bulges on athletic / muscular / very-full)
    th = [leg_width(mask, ype + 0.5 * (a[k][1] - ype), cx + 0.9 * (a[k][0] - cx), cx) for k in ("kneeL", "kneeR")]
    out["thigh"] = sum(th) / 2
    ca = [leg_width(mask, a[k][1] + 0.35 * (a[k.replace("knee", "ankle")][1] - a[k][1]),
                    a[k][0] + 0.35 * (a[k.replace("knee", "ankle")][0] - a[k][0]), cx) for k in ("kneeL", "kneeR")]
    out["calf"] = sum(ca) / 2
    yn = a["chin"][1] + 0.5 * (a["neck"][1] - a["chin"][1])
    out["neck"] = central_run(mask[int(round(yn))], int(round(a["neck"][0])))
    return out


def stature(mask):
    ys = np.where((mask > 127).any(1))[0]
    return int(ys.max() - ys.min() + 1)


def measure(mask, a):
    ysh = (a["shoulderL"][1] + a["shoulderR"][1]) / 2
    ype = a["pelvis"][1]
    ykn = (a["kneeL"][1] + a["kneeR"][1]) / 2
    cx = int(round(a["pelvis"][0]))
    rows = {"shoulder": ysh + 0.04 * (ype - ysh), "chest": ysh + 0.30 * (ype - ysh), "waist": ysh + 0.62 * (ype - ysh),
            "hip": ype + 0.06 * (ykn - ype)}
    res = {}
    for k, y in rows.items():
        y = int(round(y))
        if k == "shoulder":  # full row extent between the armpits' outer edges: deltoid to deltoid
            xs = np.where(mask[y] > 127)[0]
            res[k] = int(xs.max() - xs.min() + 1) if len(xs) else 0
        else:
            res[k] = central_run(mask[y], cx)
    res.update(measure_limbs(mask, a))
    res["stature"] = stature(mask)
    return res, {k: int(round(v)) for k, v in rows.items()}


TARGETS = {"shoulder": "torso/measure-shoulder-dist", "chest": "torso/measure-bust-circ",
           "waist": "torso/measure-waist-circ", "hip": "torso/measure-hips-circ",
           "arm": "arms/measure-upperarm-circ", "thigh": "legs/measure-thigh-circ", "calf": "legs/measure-calf-circ",
           "neck": "neck/measure-neck-circ"}
# V4: when the primary target is at its limit (±1, the V3 outliers), the rest goes to a secondary target
SECONDARY = {"shoulder": "torso/torso-vshape", "chest": "torso/torso-scale-horiz", "waist": "torso/torso-scale-horiz",
             "hip": "hip/hip-scale-horiz", "neck": "neck/neck-double"}  # V5: double chin off widens less


def render(spec, out, builds, args):
    import subprocess
    os.makedirs(out, exist_ok=True)
    sp = os.path.join(out, "spec_in.json")
    json.dump(spec, open(sp, "w"), indent=1)
    script = os.path.join(HERE, "render_guides.py")
    env = dict(os.environ, BLENDER_USER_RESOURCES=os.path.join(args["work"], "bres"))
    subprocess.run([args["bpy"], script, "--mpfb-src", args["mpfb"], "--out", out, "--views", "full", "--no-sheet",
                    "--arm-angle", "0", "--spec", sp, "--builds", ",".join(builds)], check=True, env=env,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def widths_of(d, g, b):
    info = json.load(open(os.path.join(d, f"{g}_{b}.json")))
    mask = np.asarray(Image.open(os.path.join(d, f"{g}_{b}_full_mask.png")).convert("L"))
    return measure(mask, info["full"]["anchors_px"])[0]


def set_target(extra, key, w, table=None):
    name = (table or TARGETS)[key]
    extra.pop(name + "-incr", None)
    extra.pop(name + "-decr", None)
    w = max(-1.0, min(1.0, w))
    if abs(w) > 0.005:
        extra[name + ("-incr" if w > 0 else "-decr")] = round(abs(w), 3)


def get_target(extra, key, table=None):
    name = (table or TARGETS)[key]
    return extra.get(name + "-incr", 0.0) - extra.get(name + "-decr", 0.0)


def targets_v4():
    """Ratios to medium per build (V4 differentiation table, builds_targets_v4.json), else the engine catalogue."""
    cat = catalogue()
    ratios = {b: {k: v[k] / cat["medium"][k] for k in ALL} for b, v in cat.items()}
    if os.path.exists(TARGETS_V4):
        for b, v in json.load(open(TARGETS_V4))["ratios"].items():
            ratios.setdefault(b, {}).update(v)
    return ratios


def fit():
    """V4: all 8 widths + stature, a full Jacobian measured on medium (each target at +1, the secondaries and the
    height macro too) and bounded least squares per build and iteration (scipy.optimize.lsq_linear): the targets
    stay in [-1, 1], the secondaries are penalised so they only take what the primaries cannot (V3 outliers)."""
    from scipy.optimize import lsq_linear
    a = sys.argv
    args = {"work": a[a.index("--fit") + 1], "bpy": a[a.index("--bpy") + 1], "mpfb": a[a.index("--mpfb-src") + 1]}
    iters = int(a[a.index("--iters") + 1]) if "--iters" in a else 4
    src = open(os.path.join(HERE, "render_guides.py")).read()
    builds = eval(src[src.index("BUILDS = {") + 9:src.index("GENDERS = {")].strip())  # the table only (no bpy import)
    want_all = targets_v4()
    meas = ALL + ("stature",)
    prim = [("t", k) for k in ALL]
    sec = sorted(set(SECONDARY.values()))
    var = prim + [("s", n) for n in sec] + [("h", "height")]
    # 1. Jacobian on medium
    probe = {}
    for kind, n in var:
        e = dict(builds["medium"], _targets=dict(builds["medium"].get("_targets", {})))
        if kind == "t":
            e["_targets"][TARGETS[n] + "-incr"] = 1.0
        elif kind == "s":
            e["_targets"][n + "-incr"] = 1.0
        else:
            e["height"] = 0.6
        probe[f"probe-{kind}-{n.replace('/', '_')}"] = e
    d0 = os.path.join(args["work"], "probe")
    render(dict(builds, **probe), d0, ["medium"] + list(probe), args)
    J = {}
    for g in ("m", "f"):
        med = widths_of(d0, g, "medium")
        cols = []
        for (kind, n), pname in zip(var, probe):
            w = widths_of(d0, g, pname)
            step = 0.1 if kind == "h" else 1.0
            cols.append([(w[k] / med[k] - 1) / step for k in meas])
        J[g] = np.array(cols).T  # meas × var
        print(g, "Jacobian diag:", {k: round(float(J[g][i, i]), 3) for i, k in enumerate(ALL)})
    # 2. per gender spec
    spec = {}
    for g in ("m", "f"):
        for b, v in builds.items():
            if g in v.get("_genders", "mf"):
                e = dict(v, _genders=g)
                e["_targets"] = dict(v.get("_targets", {}))
                e.setdefault("height", 0.5)
                spec[f"{b}@{g}"] = e
    if "--start" in a:  # continue from an earlier fit (spec.json)
        for k, v in json.load(open(a[a.index("--start") + 1])).items():
            if k in spec:
                spec[k] = v

    def getv(e, kind, n):
        if kind == "t":
            return get_target(e["_targets"], n)
        if kind == "s":
            return e["_targets"].get(n + "-incr", 0.0) - e["_targets"].get(n + "-decr", 0.0)
        return e["height"]

    def setv(e, kind, n, w):
        if kind == "t":
            return set_target(e["_targets"], n, w)
        if kind == "s":
            e["_targets"].pop(n + "-incr", None)
            e["_targets"].pop(n + "-decr", None)
            if abs(w) > 0.005:
                e["_targets"][n + ("-incr" if w > 0 else "-decr")] = round(abs(w), 3)
            return
        e["height"] = round(float(np.clip(w, 0, 1)), 3)

    report = {}
    for it in range(iters + 1):
        d = os.path.join(args["work"], f"it{it}")
        names = list(spec)
        render(dict(builds, **spec), d, names, args)
        worst = 0
        for g in ("m", "f"):
            med = widths_of(d, g, f"medium@{g}")
            for name in names:
                b, gg = name.split("@")
                if gg != g or b == "medium":
                    continue
                w = widths_of(d, g, name)
                got = np.array([w[k] / med[k] for k in meas])
                want = np.array([want_all[b][k] if k != "stature" else 1.0 for k in meas])
                err = got / want - 1
                worst = max(worst, float(np.abs(err).max()))
                report[f"{g}_{b}"] = {"ratio": dict(zip(meas, np.round(got, 3).tolist())), "target": dict(zip(meas, np.round(want, 3).tolist())),
                                      "err": dict(zip(meas, np.round(err, 3).tolist())), "maxAbsErr": round(float(np.abs(err).max()), 3)}
                if it == iters:
                    continue
                x0 = np.array([getv(spec[name], kind, n) for kind, n in var])
                # bounded step: J·dx ≈ want − got, secondaries penalised (λ = 0.15), gain 0.8
                lam = np.array([0.0] * len(prim) + [0.05] * len(sec) + [0.0])
                # stature counts 4× (height is not a build property: V4 decision); secondaries lightly penalised
                rw = np.array([0.5 if k == "thigh" else 1.0 for k in ALL] + [4.0])[:, None]
                A = np.vstack([J[g] * rw, np.diag(lam)])
                rhs = np.concatenate([(want - got) * rw[:, 0], -lam * x0])
                # the thigh target alone bulges the upper outer thigh past ±0.6 (V4 sheet): capped
                cap = np.array([0.6 if (kind, n) == ("t", "thigh") else 1.0 for kind, n in var[:-1]])
                x0 = np.concatenate([np.clip(x0[:-1], -cap, cap), x0[-1:]])
                lo = np.concatenate([-cap, [0.0]]) - x0
                hi = np.concatenate([cap, [1.0]]) - x0
                dx = lsq_linear(A, rhs, bounds=(np.minimum(lo, -1e-9), np.maximum(hi, 1e-9))).x
                for (kind, n), v in zip(var, x0 + 0.8 * dx):
                    setv(spec[name], kind, n, v)
        print(f"iteration {it}: worst error {worst:.1%}")
    json.dump(spec, open(os.path.join(args["work"], "spec.json"), "w"), indent=1)
    json.dump(report, open(os.path.join(args["work"], "fit_report.json"), "w"), indent=1)
    print("spec:", os.path.join(args["work"], "spec.json"))


def main():
    if "--fit" in sys.argv:
        return fit()
    d = sys.argv[1]
    cat = catalogue()
    want_all = targets_v4() if "--catalog" not in sys.argv else {b: {k: v[k] / cat["medium"][k] for k in ALL} for b, v in cat.items()}
    report = {}
    for g in ("m", "f"):
        widths = {}
        for b in cat:
            for name in (f"{b}@{g}", b):
                if os.path.exists(os.path.join(d, f"{g}_{name}.json")):
                    widths[b] = widths_of(d, g, name)
                    break
        med = widths["medium"]
        for b, w in widths.items():
            ks = [k for k in ALL + ("stature",) if k in w and med.get(k)]
            got = {k: round(w[k] / med[k], 3) for k in ks}
            want = {k: round(want_all[b][k], 3) if k != "stature" else 1.0 for k in ks}
            err = {k: round(got[k] / want[k] - 1, 3) for k in ks}
            report[f"{g}_{b}"] = {"px": w, "ratio": got, "target": want, "err": err, "maxAbsErr": max(abs(v) for v in err.values())}
            print(f"{g}_{b:10s} " + "  ".join(f"{k} {got[k]:.2f}/{want[k]:.2f}({err[k]:+.0%})" for k in ks))
    if "--json" in sys.argv:
        json.dump(report, open(sys.argv[sys.argv.index("--json") + 1], "w"), indent=1)


if __name__ == "__main__":
    main()
