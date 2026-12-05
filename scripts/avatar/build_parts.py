#!/usr/bin/env python3
"""Rebuild every illustrated layer from the sources in art/avatar/ (masters + ChatGPT variants).

  python3 -I scripts/avatar/build_parts.py [--only m_bust_top_tank] [--reports DIR]

Steps:
1. Each master (scripts/avatar/masters.json) → public base WebP: alpha ≥ 250 normalised to 255,
   RGB zeroed under transparent pixels (no dark halo).
2. Each entry of scripts/avatar/parts.json → extract_layer.extract() → public layer WebP (+ reduced
   base for top-reveal), with a JSON report.
Adding a female part = put the variant in art/avatar/variants/, add one line to parts.json and one
entry to RASTER_PARTS in src/avatar-engine/raster.ts. Run from the repository root.
"""
import argparse, json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import extract_layer as X

HERE = os.path.dirname(os.path.abspath(__file__))


def export_base(src, out):
    a = np.asarray(Image.open(src).convert("RGBA")).copy()
    a[a[..., 3] >= 250, 3] = 255
    a[a[..., 3] == 0, :3] = 0
    os.makedirs(os.path.dirname(out), exist_ok=True)
    Image.fromarray(a, "RGBA").save(out, "WEBP", quality=86, method=6)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="substring of the variant file name")
    ap.add_argument("--reports", help="directory for JSON reports")
    a = ap.parse_args()
    masters = json.load(open(os.path.join(HERE, "masters.json")))
    parts = json.load(open(os.path.join(HERE, "parts.json")))
    for g in ("m", "f"):
        if not a.only:
            export_base(masters[g]["master"], masters[g]["base"])
            print(f"base {g} → {masters[g]['base']}")
    for p in parts:
        if a.only and a.only not in p["variant"]:
            continue
        g = p["gender"]
        master = X.load(masters[g]["master"])
        layer, rep = X.extract(p["part"], master, X.load(p["variant"]), masters[g]["anchors"], p.get("baseOut"), p.get("hairLum", 80), p.get("opts"))
        os.makedirs(os.path.dirname(p["out"]), exist_ok=True)
        layer.save(p["out"], "WEBP", quality=88, method=6)
        rep = {"variant": p["variant"], **rep}
        print(json.dumps(rep))
        if a.reports:
            os.makedirs(a.reports, exist_ok=True)
            json.dump(rep, open(os.path.join(a.reports, os.path.basename(p["out"]) + ".json"), "w"), indent=2)


if __name__ == "__main__":
    main()
