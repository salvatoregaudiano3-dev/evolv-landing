#!/usr/bin/env python3
"""Rebuild the illustrated avatar assets from the sources in art/avatar/ (masters + ChatGPT variants).

  python3 -I scripts/avatar/build_parts.py                    # everything (~7 min, extraction dominates)
  python3 -I scripts/avatar/build_parts.py --only f_bust_top  # re-extract matching parts, then post-process all
  python3 -I scripts/avatar/build_parts.py --variants A,B     # extract exactly these variant paths, then post (import_batch.py)
  python3 -I scripts/avatar/build_parts.py --post             # no extraction: tiers, thumbnails, QA, manifest
  python3 -I scripts/avatar/build_parts.py --post --strict    # CI: same, exit 1 when any part is needs-fix

Steps:
1. masters (masters.json, one per gender and view) → public base WebP: alpha ≥ 250 normalised to 255, RGB
   zeroed under transparent pixels;
2. extraction: every entry of parts.json → extract_layer.extract() → full-canvas layer (+ reduced base for
   top-reveal) written to art/avatar/layers/{m,f}/ (qa.source_of(): the UNCROPPED source, versioned, what
   QA and thumbnails read) and a JSON report in scripts/avatar/reports/ (registration, seam…), kept in git
   so QA is reproducible;
3. crop + resolution tiers: each source layer is exported to its public path (parts.json "out"/"baseOut")
   cropped to its alpha bounding box (+ PAD, aligned to ALIGN canvas px), and to `md/` at scale 0.75 with
   the same box × 0.75 (exact: ALIGN × 0.75 is an integer). The box goes into the manifest (canvas px).
   The md pixels are those of the former full-canvas md tier (premultiplied Lanczos to 0.75 × the canvas,
   WebP q84), cropped. Default codec: lossless WebP of the decoded pixels, so every crop re-expanded at its box
   is pixel-identical to the full-canvas tier image (checked on every run); `--crop-codec lossy` re-encodes
   the crops instead (q88 / q84: smaller files, a second lossy generation on the full tier). The master
   bases stay full canvas (their content spans the canvas: cropping saves nothing) with a full-canvas md copy;
4. thumbnails: one 288 × 288 WebP per illustrated option (the master's own look and every part), cropped on
   the slot (hair: head, beard: lower face, top: neckline and shoulders), with an average colour for the
   placeholder shown while it loads. Overlays (eyes-closed) have none;
5. QA: qa.py geometric checks against qa_thresholds.json (on the uncropped sources);
6. manifest: src/avatar-engine/raster-manifest.ts (masters and their views, parts with their boxes, QA status,
   eyes-closed overlays, thumbnails) — the only list the engine reads, so adding an asset never means editing
   TypeScript by hand. Above SPLIT_PARTS parts (or with --split-manifest) the per-gender data moves to
   public/avatar/raster/{g}/manifest.json, loaded on demand by the engine (loadRasterGender);
7. consolidated QA report: scripts/avatar/reports/QA_REPORT.md (one row per asset: status, failures, metrics,
   file sizes full/md/thumb, crop box, decoded bytes), rewritten on every build (deterministic);
8. versioning: the manifest carries `files` (every published URL, both tiers and thumbnails → 12 hex of the
   sha256 of its bytes: the engine's cache-busting keys) and `assetVersion` (hash of that list: changes iff a
   published byte changes). When it changes, an entry is prepended to scripts/avatar/reports/ASSET_CHANGELOG.md
   (added / changed / removed URLs vs the previous manifest; no dates, so reruns stay byte-identical).
Validation (CI): `python3 -I scripts/avatar/validate.py` after this script (tiers, thumbnails, boxes, anchors,
ids, compat rules, budgets, hashes; see its docstring).
Views: every row of parts.json has a view (default "bust"); canvas and anchors come from that view's master in
masters.json (views.py). A full-body master is picked up as soon as masters.json lists it.
Adding parts: drop the variants in art/avatar/inbox/ and run import_batch.py (validates, converts, appends the
parts.json rows, extracts only the new rows, then --post). By hand: variant in art/avatar/variants/, one line
in parts.json, this script.
`--post` only reads art/avatar/layers/ and the masters: same sources → byte-identical outputs.
Run from the repository root (`--config DIR` reads masters.json / parts.json / thresholds / reports from DIR).
"""
import argparse, hashlib, io, json, math, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import align as A
import bust_canvas as BC
import extract_layer as X
import masking
import qa
import v5 as V5
import views

HERE = os.path.dirname(os.path.abspath(__file__))
REPORTS = os.path.join(HERE, "reports")
MANIFEST_TS = "src/avatar-engine/raster-manifest.ts"
MANIFEST_VERSION = 3
# bust canvas (the manifest's `tiers`): read from masters.json at run time (prepare_masters), 1024 x 1536 legacy or
# 1536 x 1536 wide (bust_canvas.py); each view carries its own canvas in masters.json
CANVAS = BC.HEAD_SPACE
MD = BC.md_canvas(CANVAS)
MD_SCALE = MD[0] / CANVAS[0]  # 0.75
ALIGN = 4  # crop boxes on multiples of 4 canvas px = 3 md px: the md crop is the same box, exactly
# Transparent margin kept around the content. The md tier is computed on the full canvas (Lanczos, 3 lobes ×
# 4/3 = 4 canvas px reach), so the crop must hold every md pixel that sees content plus that pixel's own taps.
PAD = 12
THUMB = 288
# part kind (parts.json "part") → layer (asset-schema.ts RASTER_LAYER_ORDER). Kinds after eyes-closed are declared for the
# roadmap: the manifest and validator accept them, extract_layer.py has no extraction for them yet (no art exists).
LAYER_OF = {"hair": "hairFront", "beard": "beard", "top": "top", "top-reveal": "top", "eyes-closed": "eyesClosed",
            "hair-back": "hairBack", "head": "head", "top-tucked": "topTucked", "bottom": "bottom", "shoes": "shoes",
            "acc-head": "headAcc", "acc-body": "bodyAcc", "acc-back": "accBack", "acc-front": "accFront"}
OVERLAY_KINDS = ("eyes-closed",)  # animation overlays (manifest "blinks"), not catalogue options
THUMB_KEYS = ("hair", "beard", "top")
# thumbnail framing of the kinds whose config key is not a THUMB_KEYS one (face presets, accessories, full view)
THUMB_OF_KIND = {"head": "hair", "acc-head": "hair", "acc-body": "top", "acc-front": "top", "bottom": "bottom", "shoes": "shoes"}


def needs_align(p):
    """Rows registered by align.py before extraction: imported with alignment ("align": true, import_batch.py) or
    of a masking kind (masking.py compares pixel by pixel, it needs the master's frame). Rows imported before
    alignment existed carry no flag and keep their calibrated extraction exactly (byte-identical rebuilds)."""
    return bool(p.get("align")) or masking.STATUS.get(p["part"], {}).get("extract") == "masking"
# Above this many parts the per-gender manifest data leaves the JS bundle (public/avatar/raster/{g}/manifest.json,
# loaded on demand). Chosen from the 500-part measurement in tests/avatar-pipeline.test.ts (AVATAR_ENGINE.md §8b).
SPLIT_PARTS = 300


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


def md_size(size):
    return (round(size[0] * MD_SCALE), round(size[1] * MD_SCALE))


def md_image(full):
    """Downscaled tier (× 0.75 of the view's canvas: 768 × 1152 for the bust). Premultiplied resize so
    transparent edges do not pick up black fringes."""
    return full.convert("RGBa").resize(md_size(full.size), Image.LANCZOS).convert("RGBA")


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


def crop_box(*bboxes, canvas=CANVAS):
    """Union of the bounding boxes, padded, aligned to ALIGN and clamped to the canvas → [x, y, w, h]."""
    x0 = max(0, (min(b[0] for b in bboxes) - PAD) // ALIGN * ALIGN)
    y0 = max(0, (min(b[1] for b in bboxes) - PAD) // ALIGN * ALIGN)
    x1 = min(canvas[0], -(-(max(b[2] for b in bboxes) + PAD) // ALIGN) * ALIGN)
    y1 = min(canvas[1], -(-(max(b[3] for b in bboxes) + PAD) // ALIGN) * ALIGN)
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
    box = crop_box(alpha_bbox(full), alpha_bbox(md, MD_SCALE), canvas=full.size)
    mbox = scaled(box, MD_SCALE)
    assert all(v * MD_SCALE == m for v, m in zip(box, mbox)), (box, mbox)
    save_webp(full.crop(rect(box)), out, q=88, lossless=lossless)
    save_webp(md.crop(rect(mbox)), md_path(out), q=84, lossless=lossless)
    # nothing outside the box may be lost and, lossless, the crop must re-expand to the very same pixels
    diffs = {"full": crop_diff(full, out, box, full.size), "md": crop_diff(md, md_path(out), mbox, md.size)}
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
    elif key in ("bottom", "shoes") and "waist" in anc:  # full view only (masking kinds)
        y0, y1 = (anc["waist"][1], max(anc["ankleL"][1], anc["ankleR"][1])) if key == "bottom" else (min(anc["ankleL"][1], anc["ankleR"][1]) - io, anc["ground"][1])
        side, cy = max(y1 - y0, 2.5 * io) * 1.1, (y0 + y1) / 2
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


def report_path(p, suffix=".json", reports=None):
    """Per-part report file. Gender-prefixed: m and f layers share file names (top_tank.webp)."""
    return os.path.join(reports or REPORTS, f"{p['gender']}_{os.path.basename(p['out'])}{suffix}")


def web(p):
    return "/" + p.split("public/", 1)[1]


def thumb_path(g, key, value):
    return f"public/avatar/raster/{g}/thumb/{key}-{value}.webp"


def kb(path):
    return round(os.path.getsize(path) / 1024, 1) if os.path.exists(path) else None


DERIVE_KINDS = ("eye",)  # colour.py derive(): hair / brow emit nothing today (AVATAR_COLOUR.md §3); add them once they pass
DERIVED_LAYER = {"eyeColor": "eyes", "hairColor": "hairFront", "browColor": "brows"}  # RASTER_LAYER_ORDER slot of each


def derived_out(rec):
    """colour.py file name ({g}_bust_eye_amber.webp) → public path (public/avatar/raster/{g}/eye_amber.webp)."""
    name = rec["src"][len(f"{rec['gender']}_bust_"):]
    return f"public/avatar/raster/{rec['gender']}/{name}"


def publish_derived(masters, codec):
    """Run colour.derive() (eye colours today), put each layer back on its bust canvas and export it like a part:
    crop on the 4 px grid + md tier (export_cropped). Returns the manifest records (colour.ts DerivedColourLayer +
    view, layer, published src and box). Deterministic (~3 s): --post regenerates the same bytes."""
    import tempfile
    import colour
    out = []
    with tempfile.TemporaryDirectory(prefix="avatar-derived-") as tmp:
        recs = colour.derive(tmp, kinds=DERIVE_KINDS, root=os.getcwd())
        for rec in sorted(recs, key=lambda r: (r["gender"], r["slot"], r["src"])):
            v = views.view_of(masters, rec["gender"], "bust")
            full = Image.new("RGBA", tuple(v["canvas"]), (0, 0, 0, 0))
            full.paste(Image.open(os.path.join(tmp, rec["src"])).convert("RGBA"), (rec["x"], rec["y"]))
            src = os.path.join(tmp, "full_" + rec["src"])
            full.save(src, "WEBP", lossless=True, quality=100, method=6)
            dst = derived_out(rec)
            box, diffs = export_cropped(src, dst, codec)
            print(f"derived {dst} box {box} max diff vs full canvas {diffs}")
            out.append({"gender": rec["gender"], "view": "bust", "slot": rec["slot"], "id": rec["id"], "value": rec["value"], "layer": DERIVED_LAYER[rec["slot"]],
                        "over": rec["over"], "src": web(dst), "box": box, "derivedFrom": rec["derivedFrom"], "status": rec["status"], "metrics": rec["metrics"]})
    return out


def qa_report_md(rows, derived=()):
    """Consolidated, human-readable QA report (deterministic: no dates, so --post stays byte-identical)."""
    ok = sum(r["status"] == "ok" for r in rows)
    out = [
        "# Avatar raster QA report",
        "",
        "Generated by `scripts/avatar/build_parts.py` on every build — do not edit. Thresholds: `scripts/avatar/qa_thresholds.json`;",
        "per-part details: `scripts/avatar/reports/{g}_{file}.qa.json`. Sizes in KB; box = crop on the canvas [x, y, w, h];",
        "decoded = RGBA bytes once drawn (full / md tier, MB).",
        "",
        f"**{len(rows)} assets: {ok} ok, {len(rows) - ok} needs-fix.**",
        "",
        "| gender | view | option | kind | status | failures | metrics | full KB | md KB | thumb KB | box | decoded full / md MB |",
        "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for r in rows:
        metrics = ", ".join(f"{k} {v}" for k, v in r["metrics"].items())
        fails = "; ".join(r["failures"]) or "—"
        status = "ok" if r["status"] == "ok" else "**needs-fix**"
        out.append(
            f"| {r['gender']} | {r['view']} | {r['option']} | {r['kind']} | {status} | {fails} | {metrics} | {r['full']} | {r['md']} | {r['thumb'] if r['thumb'] is not None else '—'} | {r['box']} | {r['decoded']} |"
        )
    aligned = [r for r in rows if r.get("align")]
    if aligned:  # only rows registered by align.py (imports since V4): legacy reports keep their exact text
        out += ["", "## Alignment (align.py)", "",
                "Registration of the delivery on its master before extraction; limits in `scripts/avatar/align.py` LIMITS.", "",
                "| gender | view | option | kind | verdict | shift px | scale | rotation ° | residual | inliers | exposure Δ | corrected | notes |",
                "|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
        for r in aligned:
            al = r["align"]
            t = al["transform"]
            notes = "; ".join(al.get("reasons", []) + al.get("warnings", [])) or "—"
            out.append(f"| {r['gender']} | {r['view']} | {r['option']} | {r['kind']} | {al['verdict']} | {t['refShiftPx']} | {t['scale']} | {t['rotationDeg']} | "
                       f"{al['residual']} | {al['inliers']} | {al['exposure']['exposureDelta']} | {'yes' if al.get('exposureCorrected') else 'no'} | {notes} |")
    if derived:  # colour.py derive(): only layers that passed its QA are published
        out += ["", "## Derived colour layers (colour.py derive)", "",
                "Measured recolours of an approved render (AVATAR_COLOUR.md); emitted only when they pass colour.py's thresholds.", "",
                "| gender | slot | id | value | layer | over | box | full KB | md KB | metrics |", "|---|---|---|---|---|---|---|---|---|---|"]
        for d in derived:
            p = "public" + d["src"]
            metrics = ", ".join(f"{k} {v}" for k, v in d["metrics"].items())
            out.append(f"| {d['gender']} | {d['slot']} | {d['id']} | {d['value']} | {d['layer']} | {d['over']} | {d['box']} | {kb(p)} | {kb(md_path(p))} | {metrics} |")
    return "\n".join(out) + "\n"


def file_hash(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()[:12]


def published_files(manifest):
    """Every URL the manifest publishes (both tiers of masters, parts, bases, overlays; thumbnails) → its public path."""
    urls = []
    for m in manifest["masters"].values():
        urls += [v["src"] for v in m["views"].values()]
        urls += [h["src"] for h in (m.get("heads") or {}).values()]
        urls += [b["src"] for v in m["views"].values() for b in (v.get("bodies") or {}).values()]
    for p in manifest["parts"]:
        urls += [p["src"]] + ([p["base"]] if p.get("base") else [])
    urls += [b["src"] for b in manifest.get("blinks", [])]
    urls += [d["src"] for d in manifest.get("derived", [])]
    out = {}
    for u in urls:
        out[u] = "public" + u
        d, f = u.rsplit("/", 1)
        out[f"{d}/md/{f}"] = f"public{d}/md/{f}"
    for t in manifest["thumbs"].values():
        for e in t.values():
            out[e["src"]] = "public" + e["src"]
    return out


def version_files(manifest):
    """Adds `files` (URL → content hash) and `assetVersion` to the manifest, in place."""
    files = {u: file_hash(p) for u, p in sorted(published_files(manifest).items())}
    manifest["files"] = files
    manifest["assetVersion"] = hashlib.sha256("".join(f"{u}:{h}\n" for u, h in files.items()).encode()).hexdigest()[:12]
    return manifest


def read_manifest(path=MANIFEST_TS):
    """The generated manifest as a dict (inline, or core + per-gender JSON when split); None if absent/unreadable."""
    try:
        text = open(path).read()
        m = json.loads(text[text.index("= ") + 2 : text.rindex(";")])
    except (OSError, ValueError):
        return None
    for g, url in (m.get("split") or {}).items():
        try:
            data = json.load(open("public" + url))
        except (OSError, ValueError):
            continue
        m["parts"] = m.get("parts", []) + data.get("parts", [])
        m["blinks"] = m.get("blinks", []) + data.get("blinks", [])
        m.setdefault("thumbs", {})[g] = data.get("thumbs", {})
        m.setdefault("files", {}).update(data.get("files", {}))
    return m


def changelog_entry(prev, cur):
    """Markdown entry for a new assetVersion (None when nothing changed)."""
    pf, cf = (prev or {}).get("files") or {}, cur["files"]
    if prev and prev.get("assetVersion") == cur["assetVersion"]:
        return None
    added = sorted(set(cf) - set(pf))
    removed = sorted(set(pf) - set(cf))
    changed = sorted(u for u in set(cf) & set(pf) if cf[u] != pf[u])
    head = f"## {cur['assetVersion']}" + (f" (previous {prev['assetVersion']})" if prev and prev.get("assetVersion") else " (first versioned manifest)")
    lines = [head, "", f"{len(cf)} files: {len(added)} added, {len(changed)} changed, {len(removed)} removed.", ""]
    for label, lst in (("added", added), ("changed", changed), ("removed", removed)):
        if lst and (prev and prev.get("files")):
            lines += [f"- {label}: " + ", ".join(f"`{u}`" for u in lst)]
    return "\n".join(lines).rstrip() + "\n"


def write_changelog(entry, version, path):
    head = "# Raster asset changelog\n\nGenerated by `scripts/avatar/build_parts.py` when the manifest `assetVersion` changes (newest first).\n\n"
    old = open(path).read() if os.path.exists(path) else head
    if f"## {version}" in old or entry is None:
        return False
    body = old[len(head):] if old.startswith(head) else old
    with open(path, "w") as f:
        f.write(head + entry + ("\n" + body if body.strip() else ""))
    return True


def write_manifest(manifest, split, path=MANIFEST_TS):
    """The TS manifest. With `split`, the per-gender data goes to public/avatar/raster/{g}/manifest.json and the
    TS file keeps the core (tiers, masters) plus the URL of each gender file."""
    if split:
        core = {k: v for k, v in manifest.items() if k not in ("parts", "blinks", "thumbs", "files")}
        core.update({"parts": [], "blinks": [], "thumbs": {}, "split": {}})
        files = manifest.get("files", {})
        core["files"] = {u: h for u, h in files.items() if not any(u.startswith(f"/avatar/raster/{g}/") for g in views.GENDERS)}
        for g in views.GENDERS:
            data = {
                "version": manifest["version"],
                "gender": g,
                "parts": [p for p in manifest["parts"] if p["gender"] == g],
                "blinks": [b for b in manifest["blinks"] if b["gender"] == g],
                "thumbs": manifest["thumbs"].get(g, {}),
            }
            if files:
                data["files"] = {u: h for u, h in files.items() if u.startswith(f"/avatar/raster/{g}/")}
            out = f"public/avatar/raster/{g}/manifest.json"
            os.makedirs(os.path.dirname(out), exist_ok=True)
            with open(out, "w") as f:
                json.dump(data, f, separators=(",", ":"))
            core["split"][g] = web(out)
        manifest = core
    else:
        for g in views.GENDERS:  # back below the threshold: no stale per-gender data
            stale = f"public/avatar/raster/{g}/manifest.json"
            if os.path.exists(stale):
                os.remove(stale)
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w") as f:
        f.write("// Generated by scripts/avatar/build_parts.py from scripts/avatar/parts.json — do not edit by hand.\n")
        f.write('import type { RasterManifest } from "./raster.ts";\n\n')
        f.write("export const RASTER_MANIFEST: RasterManifest = " + json.dumps(manifest, indent=2) + ";\n")


V5_EXPERIMENTAL = "experimental (V5): awaiting a favourable lab verdict (v5_lab.py --promote)"


def v5_promoted(config):
    """Asset ids promoted by v5_lab.py --promote (reports/v5/verdicts.json `promoted`): `{g}:head:{key}`,
    `{g}:body:{view}:{key}`, `{g}:part:{view}:{key}:{value}:{build|-}`. Anything else of V5 stays experimental."""
    f = os.path.join(config, "reports", "v5", "verdicts.json")
    try:
        return set(json.load(open(f)).get("promoted") or [])
    except (OSError, ValueError):
        return set()


def v5_part_id(p):
    return f"{p['gender']}:part:{views.part_view(p)}:{p['key']}:{p['value']}:{p.get('build') or '-'}"


def publish_v5(masters, codec, promoted):
    """Heads and bodies (AVATAR_V5_CONTRACT §1): each full-canvas layer source (v5.process) cropped on the 4 px grid
    with its md tier, like a part, always lossy (WebP q88 / md q84, like the V4 bases: lossless whole heads and
    bodies exceed the size budgets several times). Returns ({g: heads}, {(g, view): bodies}, QA report rows)."""
    heads, bodies, rows = {}, {}, []
    for g in views.GENDERS:
        for key, h in sorted((masters[g].get("heads") or {}).items()):
            box, _ = export_cropped(h["layer"], h["src"], "lossy")
            st = "ok" if f"{g}:head:{key}" in promoted and h.get("status") != "needs-fix" else h.get("status") if h.get("status") == "needs-fix" else "experimental"
            heads.setdefault(g, {})[key] = {"src": web(h["src"]), "box": box, "preset": h["preset"], "tone": h["tone"], "status": st, "anchors": h["anchors"]}
            rows.append(f"| {g} | head {key} | {st} | {box} | {kb(h['src'])} / {kb(md_path(h['src']))} | {json.dumps(h.get('qa', {}).get('registration', {}))} |")
        for vn, v in masters[g]["views"].items():
            for key, b in sorted((v.get("bodies") or {}).items()):
                box, _ = export_cropped(b["layer"], b["src"], "lossy")
                st = "ok" if f"{g}:body:{vn}:{key}" in promoted and b.get("status") != "needs-fix" else b.get("status") if b.get("status") == "needs-fix" else "experimental"
                bodies.setdefault((g, vn), {})[key] = {"build": b["build"], "tone": b["tone"], "src": web(b["src"]), "box": box, "head": b["head"],
                                                       "anchors": b["anchors"], "status": st, "depicts": b.get("depicts", V5.BODY_DEPICTS)}
                rows.append(f"| {g} | {vn} body {key} | {st} | {box} | {kb(b['src'])} / {kb(md_path(b['src']))} | scale {b['qa']['headScale']}, rot {b['qa']['headRotationDeg']}°, residual {b['qa']['registration'].get('residualPx')} px |")
    return heads, bodies, rows


def prepare_masters(masters):
    """Bust canvas of this run from masters.json, and the uncropped base path of every WIDE view: a wide base is
    published cropped to its content (smart cropping: its 256 px side margins are mostly transparent), so the
    full-canvas copy the thumbnails and QA read lives with the other uncropped layers (qa.source_of). Legacy views:
    nothing changes (their base stays full canvas, byte-identical outputs)."""
    global CANVAS, MD
    CANVAS = BC.bust_canvas(masters)
    MD = BC.md_canvas(CANVAS)
    for g in views.GENDERS:
        for v in masters[g]["views"].values():
            if BC.is_wide(v):
                v["baseFull"] = qa.source_of(v["base"])
    return masters


def base_full(v):
    """Full-canvas base image of a view (the published file for legacy views, the uncropped source for wide ones)."""
    return v.get("baseFull", v["base"])


def masters_manifest(masters, v5_heads, v5_bodies, base_boxes=None):
    """The manifest's `masters`: views of each gender and, only when V5 data exists, heads and per-view bodies
    (AVATAR_V5_CONTRACT §1): without V5 data the manifest stays byte-identical."""
    mast = {
        g: {
            "depicts": masters[g]["depicts"],
            # "v5": a view registered from a V5 base (no V4 master): the engine opens it only with allowed bodies
            # "origin" / "box": wide bust only (head-space origin, crop box of the published base)
            # "chestY": wide bust only, optional (V6 chest line, bust_canvas.CHEST_Y): the bust framing ends there
            "views": {vn: {"src": web(v["base"]), "canvas": list(v["canvas"]), "anchors": v["anchors"], **({"v5": True} if v.get("v5") else {}),
                           **({"origin": list(v["origin"])} if v.get("origin") else {}),
                           **({"chestY": v["chestY"]} if v.get("chestY") is not None else {}),
                           **({"box": base_boxes[(g, vn)]} if base_boxes and (g, vn) in base_boxes else {})}
                      for vn, v in masters[g]["views"].items()},
        }
        for g in views.GENDERS
    }
    for g, hs in v5_heads.items():
        mast[g]["heads"] = hs
    for (g, vn), bs in v5_bodies.items():
        mast[g]["views"][vn]["bodies"] = bs
    return mast


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="substring of the variant file name: re-extract only those parts")
    ap.add_argument("--variants", help="comma-separated variant paths (exact): extract only those rows, then post-process")
    ap.add_argument("--post", action="store_true", help="skip extraction (crops, tiers, thumbnails, QA, manifest only)")
    ap.add_argument("--crop-codec", choices=["lossless", "lossy"], default="lossless", help="codec of the cropped public layers (lossless: pixel-identical to the sources)")
    ap.add_argument("--config", default=HERE, help="directory of masters.json, parts.json, qa_thresholds.json and reports/ (default: this script's)")
    ap.add_argument("--strict", action="store_true", help="exit 1 when any part is needs-fix (CI)")
    ap.add_argument("--align", action=argparse.BooleanOptionalAction, default=True,
                    help="register the variant on its master (align.py) before extracting rows imported with alignment (\"align\": true) and every masking kind; legacy rows are extracted as before")
    ap.add_argument("--derived", action=argparse.BooleanOptionalAction, default=True,
                    help="publish the derived colour layers of colour.py derive() (eye colours) with the parts (default on)")
    ap.add_argument("--split-manifest", action="store_true", help=f"per-gender manifest JSON even below {SPLIT_PARTS} parts")
    a = ap.parse_args(argv)
    reports = os.path.join(a.config, "reports")
    masters = prepare_masters(views.load(a.config))
    parts = json.load(open(os.path.join(a.config, "parts.json")))
    thresholds_file = os.path.join(a.config, "qa_thresholds.json")
    wanted = set(a.variants.split(",")) if a.variants else None
    os.makedirs(reports, exist_ok=True)
    for p in parts:  # a part's view must exist before anything is written
        views.view_of(masters, p["gender"], views.part_view(p))

    promoted = v5_promoted(a.config)
    # 0. V5: heads, bodies and V5 part layers from art/avatar/v5 (full rebuild only; the importer runs it itself)
    if not a.only and not a.post and wanted is None and any(os.path.isdir(os.path.join(d, g)) for d in (V5.SRC_DIR, V5.LAB_DIR) for g in views.GENDERS):
        res = V5.process(".", a.config)
        print(f"V5 process: {len(res['written'])} file(s) written, {len(res['pending'])} pending")
        masters = prepare_masters(views.load(a.config))
        parts = json.load(open(os.path.join(a.config, "parts.json")))
    # 1-2. bases and extraction
    for g in views.GENDERS:  # a view registered from a V5 base (v5.process) has no other step that writes its base
        for vn, v in masters[g]["views"].items():
            if v.get("v5") and (a.post or a.only or wanted is not None):
                export_base(v["master"], base_full(v))
    if not a.only and not a.post and wanted is None:
        for g in views.GENDERS:
            for vn, v in masters[g]["views"].items():
                export_base(v["master"], base_full(v))
                print(f"base {g} {vn} → {base_full(v)}")
    for p in parts:
        if a.post or p.get("v5") or (a.only and a.only not in p["variant"]) or (wanted is not None and p["variant"] not in wanted):
            continue  # V5 rows are extracted by v5.process (step 0)
        g = p["gender"]
        v = views.view_of(masters, g, views.part_view(p))
        base_src = qa.source_of(p["baseOut"]) if p.get("baseOut") else None
        os.makedirs(os.path.dirname(qa.source_of(p["out"])), exist_ok=True)
        master_im, variant_im = X.load(v["master"]), X.load(p["variant"])
        arep = None
        if a.align and needs_align(p):
            variant_im, arep = A.align(master_im, variant_im, p["part"], v["anchors"])
            if arep["verdict"] == "reject":
                raise SystemExit(f"alignment rejected {p['variant']}: {'; '.join(arep['reasons'])}")
        layer, rep = X.extract(p["part"], master_im, variant_im, v["anchors"], base_src, p.get("hairLum", 80), p.get("opts"))
        save_webp(layer, qa.source_of(p["out"]), q=88)
        rep = {"variant": p["variant"], **rep}
        if arep:
            rep["align"] = arep
        json.dump(rep, open(report_path(p, reports=reports), "w"), indent=2)
        print("extracted", json.dumps(rep))

    # 3. crops + tiers
    base_boxes = {}
    for g in views.GENDERS:
        for vn, v in masters[g]["views"].items():
            if BC.is_wide(v):  # smart cropping of the wide base: transparent side margins trimmed on the 4 px grid
                base_boxes[(g, vn)], _ = export_cropped(base_full(v), v["base"], "lossy")
                print(f"crop base {g} {vn} box {base_boxes[(g, vn)]} (canvas {v['canvas']})")
            else:
                write_md(v["base"])
    boxes = {}
    for p in parts:
        for out in [p["out"]] + ([p["baseOut"]] if p.get("baseOut") else []):
            boxes[out], diffs = export_cropped(qa.source_of(out), out, a.crop_codec)
            print(f"crop {out} box {boxes[out]} md {scaled(boxes[out], MD_SCALE)} max diff vs full canvas {diffs}")

    # 3b. derived colour layers (colour.py derive(): measured recolours of approved renders that pass QA)
    derived = publish_derived(masters, a.crop_codec) if a.derived else []
    v5_heads, v5_bodies, v5_rows = publish_v5(masters, a.crop_codec, promoted)

    # 4-5. thumbnails + QA
    thresholds = json.load(open(thresholds_file))
    thumbs = {"m": {}, "f": {}}
    entries, blinks, rows = [], [], []
    for g in views.GENDERS:
        v = views.view_of(masters, g)
        anc = v["anchors"]
        base = Image.open(base_full(v)).convert("RGBA")
        depicts = masters[g]["depicts"]
        for key in THUMB_KEYS:  # the master's own look for each slot
            if depicts[key] == "none":
                continue
            out = thumb_path(g, key, depicts[key])
            thumbs[g][f"{key}:{depicts[key]}"] = {"src": web(out), "color": make_thumb(base, key, anc, out)}
    # an option illustrated in several views gets its thumbnail from the bust
    bust_options = {(p["gender"], p.get("key"), p.get("value")) for p in parts if views.part_view(p) == "bust"}
    for p in parts:
        g, vn = p["gender"], views.part_view(p)
        v = views.view_of(masters, g, vn)
        anc = v["anchors"]
        overlay = p["part"] in OVERLAY_KINDS
        out = None
        v5row = p.get("v5")
        if v5row and (f"{p['key']}:{p['value']}" in thumbs[g] or p.get("build") not in (None, V5.DEFAULT_BUILD)):
            pass  # V5 rows never replace a thumbnail; the default build illustrates an option that has none
        elif not overlay and (vn == "bust" or (g, p["key"], p["value"]) not in bust_options):
            b = Image.open(qa.source_of(p["baseOut"]) if p.get("baseOut") else base_full(v)).convert("RGBA")
            composed = Image.alpha_composite(b, Image.open(qa.source_of(p["out"])).convert("RGBA"))
            out = thumb_path(g, p["key"], p["value"])
            thumbs[g][f"{p['key']}:{p['value']}"] = {"src": web(out), "color": make_thumb(composed, THUMB_OF_KIND.get(p["part"], p["key"]), anc, out)}
        rf = report_path(p, reports=os.path.join(reports, "v5", "process") if v5row else reports)
        rep = json.load(open(rf)) if os.path.exists(rf) else None
        if v5row:  # QA of a V5 part = its lab verdict (the V4 checks compare with the view master, not its body)
            ok = v5_part_id(p) in promoted
            r = {"status": "ok" if ok else "needs-fix", "failures": [] if ok else [V5_EXPERIMENTAL],
                 "metrics": {"coverage": (rep or {}).get("coverage"), "alignResidual": ((rep or {}).get("align") or {}).get("residual")}}
        else:
            r = qa.check_part(p, masters, rep, thresholds)
        verdict = {"status": r["status"], "failures": r["failures"]}
        if overlay:
            blink = {"gender": g, "view": vn, "layer": LAYER_OF[p["part"]], "src": web(p["out"]), "box": boxes[p["out"]]}
            if p.get("when"):
                blink["when"] = p["when"]
            blink["qa"] = verdict
            blinks.append(blink)
        else:
            entry = {"gender": g, "key": p["key"], "value": p["value"], "view": vn}
            if p.get("build"):
                entry["build"] = p["build"]
            entry.update({"layer": LAYER_OF[p["part"]], "src": web(p["out"]), "box": boxes[p["out"]]})
            if p.get("baseOut"):
                entry["base"] = web(p["baseOut"])
                entry["baseBox"] = boxes[p["baseOut"]]
            entry["qa"] = verdict
            entries.append(entry)
        json.dump({"variant": p["variant"], **r}, open(report_path(p, ".qa.json", reports=reports), "w"), indent=2)
        print(f"QA {r['status']:9} {p['variant']} {json.dumps(r['metrics'])}" + (f" ✗ {'; '.join(r['failures'])}" if r["failures"] else ""))
        files = [p["out"]] + ([p["baseOut"]] if p.get("baseOut") else [])
        rows.append({
            "gender": g, "view": vn, "option": "eyes closed" if overlay else f"{p['key']}:{p['value']}", "kind": p["part"],
            "status": r["status"], "failures": r["failures"], "metrics": r["metrics"],
            "full": " + ".join(str(kb(f)) for f in files), "md": " + ".join(str(kb(md_path(f))) for f in files),
            "thumb": kb(out) if out else None,
            "box": " + ".join(str(boxes[f]) for f in files),
            "decoded": " + ".join(f"{boxes[f][2] * boxes[f][3] * 4 / 1e6:.2f} / {round(boxes[f][2] * MD_SCALE) * round(boxes[f][3] * MD_SCALE) * 4 / 1e6:.2f}" for f in files),
            "align": None if v5row else (rep or {}).get("align"),  # V5 registration: reports/v5/process, not align.py's verdicts
        })

    # 6. manifest
    mast = masters_manifest(masters, v5_heads, v5_bodies, base_boxes)
    manifest = {"version": MANIFEST_VERSION, "tiers": {"full": list(CANVAS), "md": list(MD)}, "thumbSize": THUMB, "masters": mast, "parts": entries, "blinks": blinks, "thumbs": thumbs}
    if derived:
        manifest["derived"] = derived
    version_files(manifest)
    prev = read_manifest()
    split = a.split_manifest or len(entries) > SPLIT_PARTS
    write_manifest(manifest, split)
    print("manifest →", MANIFEST_TS + (" (split per gender)" if split else ""), "assetVersion", manifest["assetVersion"], f"({len(manifest['files'])} files)")
    if write_changelog(changelog_entry(prev, manifest), manifest["assetVersion"], os.path.join(reports, "ASSET_CHANGELOG.md")):
        print("changelog →", os.path.join(reports, "ASSET_CHANGELOG.md"))

    # 7. consolidated QA report
    with open(os.path.join(reports, "QA_REPORT.md"), "w") as f:
        f.write(qa_report_md(rows, derived))
        if v5_rows:
            f.write("\n## V5 heads and bodies (AVATAR_V5_CONTRACT.md)\n\nStatus `experimental` until `v5_lab.py --promote` records a favourable verdict.\n\n"
                    "| g | asset | status | box | KB full / md | registration |\n|---|---|---|---|---|---|\n" + "\n".join(v5_rows) + "\n")
    bad = [r for r in rows if r["status"] != "ok"]
    print(f"QA report → {os.path.join(reports, 'QA_REPORT.md')}: {len(rows) - len(bad)} ok, {len(bad)} needs-fix")
    if a.strict and bad:
        print("strict: needs-fix parts: " + ", ".join(f"{r['gender']} {r['view']} {r['option']}" for r in bad), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
