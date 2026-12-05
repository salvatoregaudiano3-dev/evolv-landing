#!/usr/bin/env python3
"""Rebuild the illustrated avatar assets from the sources in art/avatar/ (masters + ChatGPT variants).

  python3 -I scripts/avatar/build_parts.py                    # everything (~7 min, extraction dominates)
  python3 -I scripts/avatar/build_parts.py --only f_bust_top  # re-extract matching parts, then post-process all
  python3 -I scripts/avatar/build_parts.py --post             # no extraction: tiers, thumbnails, QA, manifest

Steps:
1. masters (masters.json) → public base WebP: alpha ≥ 250 normalised to 255, RGB zeroed under transparent pixels;
2. extraction: every entry of parts.json → extract_layer.extract() → layer (+ reduced base for top-reveal) and a
   JSON report in scripts/avatar/reports/ (registration, seam…), kept in git so QA is reproducible;
3. resolution tiers: `md/` copies at 768 × 1152 (3.4 MB decoded instead of 6.3 MB) for stages that do not
   need the full 1024 × 1536;
4. thumbnails: one 288 × 288 WebP per illustrated option (the master's own look and every part), cropped on
   the slot (hair: head, beard: lower face, top: neckline and shoulders), with an average colour for the
   placeholder shown while it loads;
5. QA: qa.py geometric checks against qa_thresholds.json;
6. manifest: src/avatar-engine/raster-manifest.ts (parts, QA status, thumbnails) — the only list the engine
   reads, so adding an asset never means editing TypeScript by hand.
Adding a part = put the variant in art/avatar/variants/, add one line to parts.json, run this script.
Run from the repository root.
"""
import argparse, json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import extract_layer as X
import qa

HERE = os.path.dirname(os.path.abspath(__file__))
REPORTS = os.path.join(HERE, "reports")
MANIFEST_TS = "src/avatar-engine/raster-manifest.ts"
MD = (768, 1152)
THUMB = 288
LAYER_OF = {"hair": "hairFront", "beard": "beard", "top": "top", "top-reveal": "top"}
THUMB_KEYS = ("hair", "beard", "top")


def save_webp(im, out, q=86):
    os.makedirs(os.path.dirname(out), exist_ok=True)
    im.save(out, "WEBP", quality=q, method=6)


def export_base(src, out):
    a = np.asarray(Image.open(src).convert("RGBA")).copy()
    a[a[..., 3] >= 250, 3] = 255
    a[a[..., 3] == 0, :3] = 0
    save_webp(Image.fromarray(a, "RGBA"), out)


def md_path(p):
    d, f = os.path.split(p)
    return os.path.join(d, "md", f)


def write_md(p):
    """Downscaled tier. Premultiplied resize so transparent edges do not pick up black fringes."""
    im = Image.open(p).convert("RGBa").resize(MD, Image.LANCZOS).convert("RGBA")
    save_webp(im, md_path(p), q=84)


def thumb_box(key, anc):
    cx = (anc["eyeL"][0] + anc["eyeR"][0]) / 2
    io = abs(anc["eyeR"][0] - anc["eyeL"][0])
    eye_y = min(anc["eyeL"][1], anc["eyeR"][1])
    top, chin, neck = anc["top"][1], anc["chin"][1], anc["neck"][1]
    if key == "hair":
        side, cy = (chin - top) * 1.22, (top + chin) / 2 - 0.05 * io
    elif key == "beard":
        side, cy = 2.5 * io, (eye_y + chin) / 2 + 0.35 * io
    else:  # top: neckline and shoulders
        side, cy = 4.4 * io, neck + 0.55 * io
    return (int(cx - side / 2), int(cy - side / 2), int(cx + side / 2), int(cy + side / 2))


def make_thumb(composed, key, anc, out):
    box = thumb_box(key, anc)
    t = composed.convert("RGBa").crop(box).resize((THUMB, THUMB), Image.LANCZOS).convert("RGBA")
    save_webp(t, out, q=80)
    a = np.asarray(t).astype(np.float32)
    w = a[..., 3:] / 255
    rgb = (a[..., :3] * w).sum((0, 1)) / max(float(w.sum()), 1)
    return "#%02x%02x%02x" % tuple(int(v) for v in rgb)


def report_path(p, suffix=".json"):
    """Per-part report file. Gender-prefixed: m and f layers share file names (top_tank.webp)."""
    return os.path.join(REPORTS, f"{p['gender']}_{os.path.basename(p['out'])}{suffix}")


def web(p):
    return "/" + p.split("public/", 1)[1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="substring of the variant file name: re-extract only those parts")
    ap.add_argument("--post", action="store_true", help="skip extraction (tiers, thumbnails, QA, manifest only)")
    a = ap.parse_args()
    masters = json.load(open(os.path.join(HERE, "masters.json")))
    parts = json.load(open(os.path.join(HERE, "parts.json")))
    os.makedirs(REPORTS, exist_ok=True)

    # 1-2. bases and extraction
    if not a.only and not a.post:
        for g in ("m", "f"):
            export_base(masters[g]["master"], masters[g]["base"])
            print(f"base {g} → {masters[g]['base']}")
    for p in parts:
        if a.post or (a.only and a.only not in p["variant"]):
            continue
        g = p["gender"]
        layer, rep = X.extract(p["part"], X.load(masters[g]["master"]), X.load(p["variant"]), masters[g]["anchors"], p.get("baseOut"), p.get("hairLum", 80), p.get("opts"))
        save_webp(layer, p["out"], q=88)
        rep = {"variant": p["variant"], **rep}
        json.dump(rep, open(report_path(p), "w"), indent=2)
        print("extracted", json.dumps(rep))

    # 3. tiers
    for g in ("m", "f"):
        write_md(masters[g]["base"])
    for p in parts:
        write_md(p["out"])
        if p.get("baseOut"):
            write_md(p["baseOut"])

    # 4-5. thumbnails + QA
    thresholds = json.load(open(qa.THRESHOLDS))
    thumbs = {"m": {}, "f": {}}
    entries = []
    for g in ("m", "f"):
        anc = masters[g]["anchors"]
        base = Image.open(masters[g]["base"]).convert("RGBA")
        depicts = masters[g]["depicts"]
        for key in THUMB_KEYS:  # the master's own look for each slot
            if depicts[key] == "none":
                continue
            out = f"public/avatar/raster/{g}/thumb/{key}-{depicts[key]}.webp"
            thumbs[g][f"{key}:{depicts[key]}"] = {"src": web(out), "color": make_thumb(base, key, anc, out)}
    for p in parts:
        g = p["gender"]
        anc = masters[g]["anchors"]
        b = Image.open(p.get("baseOut") or masters[g]["base"]).convert("RGBA")
        composed = Image.alpha_composite(b, Image.open(p["out"]).convert("RGBA"))
        out = f"public/avatar/raster/{g}/thumb/{p['key']}-{p['value']}.webp"
        thumbs[g][f"{p['key']}:{p['value']}"] = {"src": web(out), "color": make_thumb(composed, p["key"], anc, out)}
        rf = report_path(p)
        rep = json.load(open(rf)) if os.path.exists(rf) else None
        r = qa.check_part(p, masters, rep, thresholds)
        entry = {"gender": g, "key": p["key"], "value": p["value"], "layer": LAYER_OF[p["part"]], "src": web(p["out"])}
        if p.get("baseOut"):
            entry["base"] = web(p["baseOut"])
        entry["qa"] = {"status": r["status"], "failures": r["failures"]}
        entries.append(entry)
        json.dump({"variant": p["variant"], **r}, open(report_path(p, ".qa.json"), "w"), indent=2)
        print(f"QA {r['status']:9} {p['variant']} {json.dumps(r['metrics'])}" + (f" ✗ {'; '.join(r['failures'])}" if r["failures"] else ""))

    # 6. manifest
    manifest = {"version": 1, "tiers": {"full": [1024, 1536], "md": list(MD)}, "thumbSize": THUMB, "parts": entries, "thumbs": thumbs}
    with open(MANIFEST_TS, "w") as f:
        f.write("// Generated by scripts/avatar/build_parts.py from scripts/avatar/parts.json — do not edit by hand.\n")
        f.write('import type { RasterManifest } from "./raster.ts";\n\n')
        f.write("export const RASTER_MANIFEST: RasterManifest = " + json.dumps(manifest, indent=2) + ";\n")
    print("manifest →", MANIFEST_TS)


if __name__ == "__main__":
    main()
