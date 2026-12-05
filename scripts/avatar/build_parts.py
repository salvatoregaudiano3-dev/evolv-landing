#!/usr/bin/env python3
"""Rebuild the illustrated avatar assets from the sources in art/avatar/ (masters + ChatGPT variants).

  python3 -I scripts/avatar/build_parts.py                    # everything (~7 min, extraction dominates)
  python3 -I scripts/avatar/build_parts.py --only f_bust_top  # re-extract matching parts, then post-process all
  python3 -I scripts/avatar/build_parts.py --post             # no extraction: tiers, thumbnails, QA, manifest

Steps:
1. masters (masters.json) → public base WebP: alpha ≥ 250 normalised to 255, RGB zeroed under transparent pixels;
2. extraction: every entry of parts.json → extract_layer.extract() → full-canvas layer (+ reduced base for
   top-reveal) written to art/avatar/layers/{m,f}/ (qa.source_of(): the UNCROPPED source, versioned, what
   QA and thumbnails read) and a JSON report in scripts/avatar/reports/ (registration, seam…), kept in git
   so QA is reproducible;
3. crop + resolution tiers: each source layer is exported to its public path (parts.json "out"/"baseOut")
   cropped to its alpha bounding box (+ PAD, aligned to ALIGN canvas px), and to `md/` at scale 0.75 with
   the same box × 0.75 (exact: ALIGN × 0.75 is an integer). The box goes into the manifest (canvas px).
   The md pixels are those of the former full-canvas md tier (premultiplied Lanczos to 768 × 1152, WebP
   q84), cropped. Default codec: lossless WebP of the decoded pixels, so every crop re-expanded at its box
   is pixel-identical to the full-canvas tier image (checked on every run); `--crop-codec lossy` re-encodes
   the crops instead (q88 / q84: smaller files, a second lossy generation on the full tier). The master
   bases stay full canvas (their content spans the canvas: cropping saves nothing) with a full-canvas md copy;
4. thumbnails: one 288 × 288 WebP per illustrated option (the master's own look and every part), cropped on
   the slot (hair: head, beard: lower face, top: neckline and shoulders), with an average colour for the
   placeholder shown while it loads;
5. QA: qa.py geometric checks against qa_thresholds.json (on the uncropped sources);
6. manifest: src/avatar-engine/raster-manifest.ts (parts with their boxes, QA status, thumbnails) — the
   only list the engine reads, so adding an asset never means editing TypeScript by hand.
Adding a part = put the variant in art/avatar/variants/, add one line to parts.json, run this script.
`--post` only reads art/avatar/layers/ and the masters: same sources → byte-identical outputs.
Run from the repository root.
"""
import argparse, io, json, math, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import extract_layer as X
import qa

HERE = os.path.dirname(os.path.abspath(__file__))
REPORTS = os.path.join(HERE, "reports")
MANIFEST_TS = "src/avatar-engine/raster-manifest.ts"
CANVAS = (1024, 1536)
MD = (768, 1152)
MD_SCALE = MD[0] / CANVAS[0]  # 0.75
ALIGN = 4  # crop boxes on multiples of 4 canvas px = 3 md px: the md crop is the same box, exactly
# Transparent margin kept around the content. The md tier is computed on the full canvas (Lanczos, 3 lobes ×
# 4/3 = 4 canvas px reach), so the crop must hold every md pixel that sees content plus that pixel's own taps.
PAD = 12
THUMB = 288
LAYER_OF = {"hair": "hairFront", "beard": "beard", "top": "top", "top-reveal": "top"}
THUMB_KEYS = ("hair", "beard", "top")


def save_webp(im, out, q=86, lossless=False):
    os.makedirs(os.path.dirname(out), exist_ok=True)
    if lossless:
        im.save(out, "WEBP", lossless=True, quality=100, method=6)
    else:
        im.save(out, "WEBP", quality=q, method=6)


def export_base(src, out):
    a = np.asarray(Image.open(src).convert("RGBA")).copy()
    a[a[..., 3] >= 250, 3] = 255
    a[a[..., 3] == 0, :3] = 0
    save_webp(Image.fromarray(a, "RGBA"), out)


def md_path(p):
    d, f = os.path.split(p)
    return os.path.join(d, "md", f)


def md_image(full):
    """Downscaled tier. Premultiplied resize so transparent edges do not pick up black fringes."""
    return full.convert("RGBa").resize(MD, Image.LANCZOS).convert("RGBA")


def write_md(p):
    save_webp(md_image(Image.open(p)), md_path(p), q=84)


def webp_roundtrip(im, q):
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=q, method=6)
    return Image.open(io.BytesIO(buf.getvalue())).convert("RGBA")


def alpha_bbox(im, scale=1.0):
    """(x0, y0, x1, y1) of the pixels with alpha > 0, in canvas px (`scale` = image px per canvas px)."""
    ys, xs = np.where(np.asarray(im)[..., 3] > 0)
    if not len(xs):
        raise SystemExit("empty layer")
    return (math.floor(xs.min() / scale), math.floor(ys.min() / scale), math.ceil((xs.max() + 1) / scale), math.ceil((ys.max() + 1) / scale))


def crop_box(*bboxes):
    """Union of the bounding boxes, padded, aligned to ALIGN and clamped to the canvas → [x, y, w, h]."""
    x0 = max(0, (min(b[0] for b in bboxes) - PAD) // ALIGN * ALIGN)
    y0 = max(0, (min(b[1] for b in bboxes) - PAD) // ALIGN * ALIGN)
    x1 = min(CANVAS[0], -(-(max(b[2] for b in bboxes) + PAD) // ALIGN) * ALIGN)
    y1 = min(CANVAS[1], -(-(max(b[3] for b in bboxes) + PAD) // ALIGN) * ALIGN)
    return [int(x0), int(y0), int(x1 - x0), int(y1 - y0)]


def scaled(box, s):
    return [round(v * s) for v in box]


def rect(b):
    return (b[0], b[1], b[0] + b[2], b[1] + b[3])


def premul(im):
    a = np.asarray(im.convert("RGBA")).astype(np.int32)
    return np.concatenate([(a[..., :3] * a[..., 3:] + 127) // 255, a[..., 3:]], -1)


def expand(crop, box, size):
    """A crop put back at its box on a transparent canvas (what the browser draws)."""
    out = Image.new("RGBA", size, (0, 0, 0, 0))
    out.paste(crop.convert("RGBA"), (box[0], box[1]))
    return out


def crop_diff(ref, out, box, size):
    """Max |premultiplied RGBA difference| between a full-canvas image and a saved crop re-expanded at its box."""
    return int(np.abs(premul(ref) - premul(expand(Image.open(out), box, size))).max())


def export_cropped(src, out, codec):
    """Source layer (full canvas) → public crop + md crop. Returns (box, {tier: max diff vs the full-canvas tier})."""
    full = Image.open(src).convert("RGBA")
    md = md_image(full)
    lossless = codec == "lossless"
    if lossless:
        md = webp_roundtrip(md, 84)  # the full-canvas md tier as published before cropping (WebP q84), decoded
    box = crop_box(alpha_bbox(full), alpha_bbox(md, MD_SCALE))
    mbox = scaled(box, MD_SCALE)
    assert all(v * MD_SCALE == m for v, m in zip(box, mbox)), (box, mbox)
    save_webp(full.crop(rect(box)), out, q=88, lossless=lossless)
    save_webp(md.crop(rect(mbox)), md_path(out), q=84, lossless=lossless)
    # nothing outside the box may be lost and, lossless, the crop must re-expand to the very same pixels
    diffs = {"full": crop_diff(full, out, box, CANVAS), "md": crop_diff(md, md_path(out), mbox, MD)}
    if lossless and any(diffs.values()):
        raise SystemExit(f"crop of {src} is not pixel-identical: {diffs}")
    return box, diffs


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
    ap.add_argument("--post", action="store_true", help="skip extraction (crops, tiers, thumbnails, QA, manifest only)")
    ap.add_argument("--crop-codec", choices=["lossless", "lossy"], default="lossless", help="codec of the cropped public layers (lossless: pixel-identical to the sources)")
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
        base_src = qa.source_of(p["baseOut"]) if p.get("baseOut") else None
        os.makedirs(os.path.dirname(qa.source_of(p["out"])), exist_ok=True)
        layer, rep = X.extract(p["part"], X.load(masters[g]["master"]), X.load(p["variant"]), masters[g]["anchors"], base_src, p.get("hairLum", 80), p.get("opts"))
        save_webp(layer, qa.source_of(p["out"]), q=88)
        rep = {"variant": p["variant"], **rep}
        json.dump(rep, open(report_path(p), "w"), indent=2)
        print("extracted", json.dumps(rep))

    # 3. crops + tiers
    for g in ("m", "f"):
        write_md(masters[g]["base"])
    boxes = {}
    for p in parts:
        for out in [p["out"]] + ([p["baseOut"]] if p.get("baseOut") else []):
            boxes[out], diffs = export_cropped(qa.source_of(out), out, a.crop_codec)
            print(f"crop {out} box {boxes[out]} md {scaled(boxes[out], MD_SCALE)} max diff vs full canvas {diffs}")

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
        b = Image.open(qa.source_of(p["baseOut"]) if p.get("baseOut") else masters[g]["base"]).convert("RGBA")
        composed = Image.alpha_composite(b, Image.open(qa.source_of(p["out"])).convert("RGBA"))
        out = f"public/avatar/raster/{g}/thumb/{p['key']}-{p['value']}.webp"
        thumbs[g][f"{p['key']}:{p['value']}"] = {"src": web(out), "color": make_thumb(composed, p["key"], anc, out)}
        rf = report_path(p)
        rep = json.load(open(rf)) if os.path.exists(rf) else None
        r = qa.check_part(p, masters, rep, thresholds)
        entry = {"gender": g, "key": p["key"], "value": p["value"], "layer": LAYER_OF[p["part"]], "src": web(p["out"]), "box": boxes[p["out"]]}
        if p.get("baseOut"):
            entry["base"] = web(p["baseOut"])
            entry["baseBox"] = boxes[p["baseOut"]]
        entry["qa"] = {"status": r["status"], "failures": r["failures"]}
        entries.append(entry)
        json.dump({"variant": p["variant"], **r}, open(report_path(p, ".qa.json"), "w"), indent=2)
        print(f"QA {r['status']:9} {p['variant']} {json.dumps(r['metrics'])}" + (f" ✗ {'; '.join(r['failures'])}" if r["failures"] else ""))

    # 6. manifest
    manifest = {"version": 2, "tiers": {"full": list(CANVAS), "md": list(MD)}, "thumbSize": THUMB, "parts": entries, "thumbs": thumbs}
    with open(MANIFEST_TS, "w") as f:
        f.write("// Generated by scripts/avatar/build_parts.py from scripts/avatar/parts.json — do not edit by hand.\n")
        f.write('import type { RasterManifest } from "./raster.ts";\n\n')
        f.write("export const RASTER_MANIFEST: RasterManifest = " + json.dumps(manifest, indent=2) + ";\n")
    print("manifest →", MANIFEST_TS)


if __name__ == "__main__":
    main()
