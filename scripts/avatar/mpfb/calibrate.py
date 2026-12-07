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


def catalogue():
    src = open(CATALOG).read()
    out = {}
    for m in re.finditer(r'\{ id: "([a-z-]+)", label: "[^"]+",(?: genders: \[[^\]]*\],)? p: \{ ([^}]*)\}', src[src.index("export const BUILDS"):]):
        vals = dict((k.strip(), float(v)) for k, v in (kv.split(":") for kv in m.group(2).split(",")))
        out[m.group(1)] = {k: vals[k] for k in KEYS}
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
    return res, {k: int(round(v)) for k, v in rows.items()}


TARGETS = {"shoulder": "torso/measure-shoulder-dist", "chest": "torso/measure-bust-circ",
           "waist": "torso/measure-waist-circ", "hip": "torso/measure-hips-circ"}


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


def set_target(extra, key, w):
    extra.pop(TARGETS[key] + "-incr", None)
    extra.pop(TARGETS[key] + "-decr", None)
    w = max(-1.0, min(1.0, w))
    if abs(w) > 0.005:
        extra[TARGETS[key] + ("-incr" if w > 0 else "-decr")] = round(abs(w), 3)


def get_target(extra, key):
    return extra.get(TARGETS[key] + "-incr", 0.0) - extra.get(TARGETS[key] + "-decr", 0.0)


def fit():
    a = sys.argv
    args = {"work": a[a.index("--fit") + 1], "bpy": a[a.index("--bpy") + 1], "mpfb": a[a.index("--mpfb-src") + 1]}
    iters = int(a[a.index("--iters") + 1]) if "--iters" in a else 3
    sys.path.insert(0, HERE)
    import importlib.util
    src = open(os.path.join(HERE, "render_guides.py")).read()
    builds = eval(src[src.index("BUILDS = {") + 9:src.index("GENDERS = {")].strip())  # the table only (no bpy import)
    cat = catalogue()
    # 1. sensitivity: medium with each target at +1 (ratio change per unit weight, per gender)
    probe = {f"probe-{k}": dict(builds["medium"], _targets={TARGETS[k] + "-incr": 1.0}) for k in KEYS}
    d0 = os.path.join(args["work"], "probe")
    render(dict(builds, **probe), d0, ["medium"] + list(probe), args)
    sens = {}
    for g in ("m", "f"):
        med = widths_of(d0, g, "medium")
        sens[g] = {k: max(0.02, widths_of(d0, g, f"probe-{k}")[k] / med[k] - 1) for k in KEYS}
    print("sensitivity (ratio per unit weight):", json.dumps(sens))
    # 2. per gender spec (the targets differ by gender): keys "<build>@<g>" rendered as separate builds
    spec = {}
    for g in ("m", "f"):
        for b, v in builds.items():
            if g in v.get("_genders", "mf"):
                e = dict(v, _genders=g)
                e["_targets"] = dict(v.get("_targets", {}))
                spec[f"{b}@{g}"] = e
    for it in range(iters):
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
                for k in KEYS:
                    got, want = w[k] / med[k], cat[b][k] / cat["medium"][k]
                    worst = max(worst, abs(got / want - 1))
                    set_target(spec[name]["_targets"], k, get_target(spec[name]["_targets"], k) + 0.8 * (want - got) / sens[g][k])
        print(f"iteration {it}: worst error {worst:.1%}")
    json.dump(spec, open(os.path.join(args["work"], "spec.json"), "w"), indent=1)
    print("spec:", os.path.join(args["work"], "spec.json"))


def main():
    if "--fit" in sys.argv:
        return fit()
    d = sys.argv[1]
    cat = catalogue()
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
            got = {k: round(w[k] / med[k], 3) for k in KEYS}
            want = {k: round(cat[b][k] / cat["medium"][k], 3) for k in KEYS}
            err = {k: round(got[k] / want[k] - 1, 3) for k in KEYS}
            report[f"{g}_{b}"] = {"px": w, "ratio": got, "target": want, "err": err, "maxAbsErr": max(abs(v) for v in err.values())}
            print(f"{g}_{b:10s} " + "  ".join(f"{k} {got[k]:.3f}/{want[k]:.3f} ({err[k]:+.0%})" for k in KEYS))
    if "--json" in sys.argv:
        json.dump(report, open(sys.argv[sys.argv.index("--json") + 1], "w"), indent=1)


if __name__ == "__main__":
    main()
