#!/usr/bin/env python3
"""Bulk import of new ChatGPT variants: inbox → art/avatar/variants + parts.json → extraction → --post.

  python3 -I scripts/avatar/import_batch.py --dry-run   # validate the inbox and print the plan, write nothing
  python3 -I scripts/avatar/import_batch.py             # import every valid file, flag the others
  python3 -I scripts/avatar/import_batch.py --from ~/Downloads/delivery.zip --dry-run   # a whole delivery (zip or dir)
  python3 -I scripts/avatar/import_batch.py --no-align  # legacy: no registration step (rows imported without "align")

V4 additions (AVATAR_PIPELINE.md):
- `--from PATH`: a delivery folder or .zip is read in place of the inbox (zip members are unpacked, basenames only,
  into a temporary folder; nothing is written next to the source). Names are normalised before parsing (lowercase,
  spaces/hyphens between the first fields → "_", download suffixes " (1)" / " copy" dropped, .PNG → .png): every
  name of AVATAR_ASSET_PRODUCTION_LIST.md is recognised without a sidecar; a renamed file says so in its warnings;
- alignment (`--align`, default on): every accepted file is registered on its view's master with align.py
  (similarity + exposure); a `reject` verdict rejects the file, warnings are reported; the row gets "align": true
  and build_parts.py re-applies the (deterministic) registration before extracting. The stored variant stays the
  delivered pixels (lossless), so idempotency is unchanged;
- kinds: face presets (`{g}_{view}_face_{id}` → layer `head`), accessories (`{g}_{view}_acc_{id}` → headAcc /
  bodyAcc / accFront by id), full-view bottom / shoes are extracted by masking.py when their view's master exists;
  hair-back, expressions, `~tucked` / `~tone` variants, backpacks, planned accessory ids and new masters stay staged
  (masking.STATUS says why);
- report: scripts/avatar/reports/last_import.json carries, per file, kind, alignment (shift, scale, rotation,
  residual, inliers, exposure delta, corrected), QA metrics and an overall verdict; a summary table is printed.

Inbox: art/avatar/inbox/ (contents ignored by git, see its README.md). One file per variant, named
  {g}_{view}_{slot}_{value}.{png,webp}      e.g. m_bust_hair_buzz.png, f_bust_top_hoodie.webp
  {g}_{view}_eyesclosed_{tag}.{png,webp}    eyes-closed (blink) overlay, e.g. m_bust_eyesclosed_base.png
g = m | f; view = bust | full (a full-body master must exist in masters.json); slot = hair | beard | top |
eyesclosed; value = a catalogue option id of that slot for that gender (checked against the engine itself:
catalog_ids.ts runs the engine's sanitize()). Optional sidecar {same name}.json with parts.json overrides:
{"part": "top" | "top-reveal", "opts": {...}, "hairLum": 80, "when": {"hair": "slick"}} (when: eyes-closed only).

Checks per file (nothing is written unless the file passes all of them):
- name pattern, gender, view with a master, slot with an extraction kind, value in the catalogue;
- decodable PNG/WebP with an alpha channel, transparent background and opaque subject;
- canvas of the view's master (same aspect at another size is resized with Lanczos, flagged as a warning);
- no conflict: a different variant already imported for the same option, or the same output path.
Part kind: hair → hair, beard → beard, eyesclosed → eyes-closed, top → top, or top-reveal when the same
option is already a top-reveal for the other gender (a tank reveals skin either way); the sidecar overrides it.

Then, for the accepted files only: lossless WebP into art/avatar/variants/ (decoded pixels verified), rows
appended to parts.json, build_parts.py --variants (extraction of the new rows only, then crops, tiers,
thumbnails, QA, manifest and QA_REPORT.md for everything). If the build fails, parts.json and every new file are
rolled back and the outputs rebuilt with --post. Batch report: printed, and written to
scripts/avatar/reports/last_import.json when something was imported.
Idempotent: a file whose pixels are already the imported variant of its option is skipped ("already imported"),
so re-running with the same inbox changes nothing. Inbox files are never modified or deleted.
Recognised kinds the pipeline cannot extract yet (new view/skin-tone masters, bottom, shoes, acc, face, hairback,
"~tucked"-style variants, parts of a view whose master is missing) are validated and STAGED: lossless copy into
art/avatar/staging/<kind>/ plus art/avatar/staging/STAGED.json saying what blocks each one. Nothing is hand-sorted.
Exit status: 0 ok, 2 some files rejected (valid ones are still imported), 1 build failed (rolled back).
Run from the repository root (or pass --root).
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, zipfile

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import align as A  # noqa: E402
import bust_canvas as BC  # noqa: E402
import masking  # noqa: E402
import v5 as V5  # noqa: E402
import views  # noqa: E402

NAME = re.compile(r"^(?P<g>[a-z]+)_(?P<view>[a-z]+)_(?P<slot>[a-z]+)_(?P<value>[a-z0-9]+(?:-[a-z0-9]+)*(?:~[a-z]+)?)\.(?P<ext>png|webp)$")
# Recognised names the pipeline cannot extract yet are validated and STAGED, never silently dropped or hand-sorted:
# lossless copy into art/avatar/staging/<kind>/ + art/avatar/staging/STAGED.json (what, why, what unblocks it).
# What unblocks each kind: masking.STATUS and AVATAR_PIPELINE.md §5.
MASTER = re.compile(r"^(?P<g>[a-z]+)_(?P<view>[a-z]+)_master(?:_(?P<tone>[a-z]+))?\.(?P<ext>png|webp)$")
STAGED_SLOTS = {"hairback": "hair-back", "expression": "expression"}
# Canvas of a view before its master exists: the targets new art is generated on (bust 1536 x 1536 since Dec 2026,
# bust_canvas.py; full: AVATAR_AI_ASSET_LIST §19). Once a master exists its masters.json canvas wins (view_canvas).
VIEW_CANVAS = {"bust": BC.WIDE, "full": (1024, 2048)}


def view_canvas(masters, view):
    """Canvas files of a view are imported on: the master's (masters.json), else the target VIEW_CANVAS."""
    if masters is not None:
        for g in views.GENDERS:
            if views.has_view(masters, g, view):
                return tuple(views.view_of(masters, g, view)["canvas"])
    return VIEW_CANVAS[view]
KIND_OF_SLOT = {"hair": "hair", "beard": "beard", "top": "top", "eyesclosed": "eyes-closed", "face": "head", "acc": "acc", "bottom": "bottom", "shoes": "shoes"}
# config key of a slot (catalogue check, parts.json "key"); eyes-closed is an overlay, not a catalogue option
KEY_OF_SLOT = {"hair": "hair", "beard": "beard", "top": "top", "face": "face", "acc": "accessories", "bottom": "bottom", "shoes": "shoes", "body": "build"}
# accessory id → part kind (asset-schema.ts ASSET_SLOTS: headAcc / bodyAcc / accFront / accBack); every id of the
# studio catalogue (catalog.ts STUDIO_CATALOG.accessories) has one
ACC_KIND = {**{a: "acc-head" for a in ("glasses", "sunglasses", "headphones", "earrings", "earbuds", "cap", "beanie", "headband", "bucket-hat")},
            **{a: "acc-body" for a in ("chain", "watch", "bracelet", "ring")}, "towel": "acc-front", "backpack": "acc-back"}
FULL_ONLY = ("bottom", "shoes", "body")  # not visible in the bust frame
SIDECAR_KEYS = {"part", "opts", "hairLum", "when"}
IGNORED = {"README.md", ".gitignore", ".gitkeep"}


def catalogue_ids():
    """{g: {key: [saveable ids]}, studio: {g: {slot: [declared ids]}}, presets: {g: [ids]}} from the engine
    (catalog_ids.ts: sanitize, catalog.ts studioOptionIds(), face-presets.ts), never a hand-written copy."""
    out = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", os.path.join(HERE, "catalog_ids.ts")], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def id_status(ids, g, key, value):
    """"saveable" (sanitize keeps it today), "declared" (studio catalogue / face preset, not saveable yet: staged),
    "unknown" (rejected) or None (no catalogue for this key, e.g. eyes-closed tags)."""
    if ids is None or key is None or g not in ids:
        return None
    if key == "face":  # face slot = face presets (one coherent `head` layer per preset and tone, AVATAR_COLOUR.md §7)
        if value in (ids.get("presets") or {}).get(g, []):
            return "saveable"
        return "declared" if value in (ids.get("studio") or {}).get(g, {}).get("face", []) else "unknown"
    if value in ids[g].get(key, []):
        return "saveable"
    return "declared" if value in (ids.get("studio") or {}).get(g, {}).get(key, []) else "unknown"


def valid_ids(ids, g, key):
    """Ids listed in a rejection message."""
    if key == "face":
        return (ids.get("presets") or {}).get(g, [])
    return sorted(set(ids.get(g, {}).get(key, [])) | set((ids.get("studio") or {}).get(g, {}).get(key, [])))


def rgba_pixels(path):
    return np.asarray(Image.open(path).convert("RGBA"))


def out_paths(g, view, slot, value, kind):
    prefix = "" if view == "bust" else f"{view}_"
    if kind == "eyes-closed":
        out = f"public/avatar/raster/{g}/{prefix}eyes_closed_{value}.webp"
    else:
        out = f"public/avatar/raster/{g}/{prefix}{slot}_{value}.webp"
    base = f"public/avatar/raster/{g}/{view}_base_{value}.webp" if kind == "top-reveal" else None
    return out, base


def stage_kind(f, masters, ids=None):
    """(kind, reason, canvas, needs alpha) for a recognised file the pipeline cannot extract yet, else None
    (None = extract it, or reject it on the normal path)."""
    m = MASTER.match(f)
    if m and m["g"] in views.GENDERS and m["view"] in VIEW_CANVAS:
        if m["tone"]:
            return ("master-tone", f"skin-tone base ({m['tone']}): {masking.STATUS['master-tone']['blocked']}", view_canvas(masters, m["view"]), False)
        if views.has_view(masters, m["g"], m["view"]):
            return None  # replacing an existing master is a manual, reviewed decision: fall through to a rejection
        return ("master-view", f"{m['view']} master: {masking.STATUS['master-view']['blocked']} (AVATAR_AI_ASSET_LIST §19)", VIEW_CANVAS[m["view"]], False)
    m = NAME.match(f)
    if not m or m["g"] not in views.GENDERS or m["view"] not in VIEW_CANVAS:
        return None
    g, view, slot, value = m["g"], m["view"], m["slot"], m["value"]
    canvas = view_canvas(masters, view)
    if slot in FULL_ONLY and view == "bust":
        return None  # not visible in the bust view: rejected by the normal path
    base_value = value.split("~")[0]
    st = id_status(ids, g, KEY_OF_SLOT.get(slot), base_value)
    if st == "unknown":
        return None  # rejected by the normal path (not a catalogue id)
    if slot == "body":
        return ("master-build", f"body base for build {base_value}: {masking.STATUS['master-build']['blocked']}", canvas, False)
    if slot in STAGED_SLOTS:
        kind = STAGED_SLOTS[slot]
        return (kind, f"{kind} layer: {masking.STATUS[kind]['blocked']}", canvas, True)
    if "~" in value:
        x = value.split("~")[1]
        why = {"tucked": "tucked top (rule top-tucked-in-leggings): the waistband seam is calibrated on a real full-view pair"}.get(
            x, f"~{x} variant (skin tone / build / colour): needs the matching base registered in masters.json first")
        return ("variant-" + x, f"{slot} variant {value}: {why}", canvas, True)
    if slot == "acc":
        kind = ACC_KIND.get(value)
        if kind and masking.STATUS[kind]["extract"] is None:
            return (kind, f"{kind} layer ({value}): {masking.STATUS[kind]['blocked']}", canvas, True)
    if st == "declared":
        return (f"declared-{slot}", f"{slot}:{value} is declared by the studio catalogue but not saveable yet (sanitize): staged until the id is promoted", canvas, True)
    if slot in KIND_OF_SLOT and not views.has_view(masters, g, view):
        return (f"{view}-{slot}", f"no {view} master for {g} yet: staged until the master is registered", canvas, True)
    return None


FULL_ASPECTS = {"1:2": 2048, "2:3": 1536}  # E1: full-view deliveries, content height at 1024 px wide


def fit_full(im, canvas):
    """E1 (AVATAR_V5_CONTRACT §3): a full-view image of aspect 1:2 or 2:3 → the 1024 × 2048 canvas by UNIFORM
    scaling to 1024 px wide (none when already 1024 wide), then, for 2:3 (1024 × 1536 content), transparent rows
    top and bottom (256 each). Returns (RGBA image, warning) or None when the aspect is neither."""
    w, h = im.size
    cw, ch = canvas
    for name, th in FULL_ASPECTS.items():
        nh = h * cw / w
        if abs(nh - th) > max(2.0, 0.003 * th):
            continue
        rgba = im.convert("RGBA")
        nh_i = int(round(nh))
        if w != cw or h != nh_i:
            # one scale factor for both axes: the source box is cw / s × nh_i / s (s = cw / w), not the rounded height
            s = cw / w
            rgba = rgba.convert("RGBa").resize((cw, nh_i), Image.LANCZOS, box=(0, 0, w, nh_i / s)).convert("RGBA")
        if nh_i == ch:
            return rgba, (f"size {w}x{h} resized uniformly to {cw}x{ch} (Lanczos)" if (w, h) != (cw, ch) else None)
        out = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        top = (ch - nh_i) // 2
        out.paste(rgba.crop((0, max(0, -top), cw, max(0, -top) + min(nh_i, ch))), (0, max(0, top)))
        scaled = f", uniform scale {cw / w:.4f}" if w != cw else ""
        return out, f"padded from {w}x{h} ({name}{scaled}: {cw}x{nh_i} content + {max(0, top)} transparent rows top and {max(0, ch - nh_i - top)} bottom)"
    return None


KEY = {"greyHex": "#808080", "greyDE": 6.0, "borderShare": 0.5, "tolMin": 8.0, "minKeyed": 0.05, "bleed": 0.02, "touchShare": 0.2}


def key_flat_background(rgb):
    """Key out a flat background (the prompts' fallback: uniform #808080 grey, no shadows; any near-uniform colour is
    accepted). rgb: H x W x 3 uint8. Returns (alpha float 0..1, unmixed RGB, info) or raises ValueError(reason).
    Background = border-connected pixels within `tol` ΔE76 of the border's median colour (flood fill from the
    border); soft 1–2 px edge from the colour distance; refused when the border is not mostly one flat colour,
    when the subject touches the border with nearly the background colour, or when the background colour bleeds
    into the subject (the keyed area grows by more than `bleed` of the subject at 1.5 × tol)."""
    import colour as C
    from PIL import ImageDraw as D
    h, w = rgb.shape[:2]
    lab = C.rgb_to_lab(rgb.astype(np.float64))
    frame = np.zeros((h, w), bool)
    frame[:2], frame[-2:], frame[:, :2], frame[:, -2:] = True, True, True, True
    med = np.median(lab[frame], 0)
    dev = C.de76(lab, med)
    db = dev[frame]
    near = db <= KEY["greyDE"]
    if near.mean() < KEY["borderShare"]:
        raise ValueError(f"border is not a flat colour ({near.mean():.0%} of it within {KEY['greyDE']} ΔE of its median)")
    tol = max(KEY["tolMin"], 4.0 * float(np.percentile(db[near], 90)))
    touch = db[~near]
    if len(touch) and (touch < 2.5 * tol).mean() > KEY["touchShare"]:
        raise ValueError("unreliable edge: the subject touches the border with nearly the background colour")

    def flood(t):
        cand = (dev <= t).astype(np.uint8) * 255
        pad = np.full((h + 2, w + 2), 255, np.uint8)
        pad[1:-1, 1:-1] = cand
        im = Image.fromarray(pad, "L").copy()
        D.floodfill(im, (0, 0), 128)
        return np.asarray(im)[1:-1, 1:-1] == 128

    bg = flood(tol)
    subject = int((~bg).sum())
    if subject < KEY["minKeyed"] * h * w:
        raise ValueError("nothing left after keying: the whole image is one flat colour")
    if bg.mean() < KEY["minKeyed"]:
        raise ValueError(f"keyed background is only {bg.mean():.1%} of the canvas")
    if subject and (flood(1.5 * tol) & ~bg).sum() > KEY["bleed"] * subject:
        raise ValueError("unreliable edge: the background colour bleeds into the subject")
    # soft edge: subject pixels within 2 px of the background get alpha from their distance to the background colour
    near_bg = np.asarray(Image.fromarray((bg * 255).astype(np.uint8), "L").filter(ImageFilter.MaxFilter(5))) > 0
    edge = near_bg & ~bg
    alpha = (~bg).astype(np.float64)
    alpha[edge] = np.clip((dev[edge] - 0.5 * tol) / (3.0 * tol), 0, 1)
    bgc = C.lab_to_rgb(med[None])[0]
    out = rgb.astype(np.float64).copy()
    a = np.maximum(alpha[edge], 1e-3)[:, None]
    out[edge] = np.clip((out[edge] - (1 - a) * bgc) / a, 0, 255)  # un-mix the background from the edge colours
    hexc = C.rgb_hex(bgc)
    info = {"colour": hexc, "grey": bool(C.de76(med, C.hex_lab(KEY["greyHex"])) <= KEY["greyDE"]), "tol": round(tol, 2), "keyed": round(float(bg.mean()), 4)}
    return alpha, out, info


def keyed(im, why):
    """Try to key a flat background; (RGBA, warning) or raise ValueError(why + the keying refusal)."""
    rgb = np.asarray(im.convert("RGB"))
    try:
        alpha, out, info = key_flat_background(rgb)
    except ValueError as e:
        raise ValueError(f"{why}; flat-background keying refused: {e}")
    a = np.dstack([out, alpha * 255])
    a = np.clip(np.round(a), 0, 255).astype(np.uint8)
    a[a[..., 3] == 0, :3] = 0
    return Image.fromarray(a, "RGBA"), f"keyed flat background {info['colour']} ({info['keyed']:.1%} of the canvas, tol {info['tol']} ΔE)"


def inspect(path, canvas, need_alpha=True):
    """Decode and check one image. Returns (RGBA image on the canvas, warnings) or raises ValueError.
    Full view (E1): 1:2 and 2:3 deliveries are fitted by fit_full (uniform scale, transparent padding). A delivery
    without transparency whose border is a flat colour is keyed (key_flat_background) and says so."""
    try:
        with Image.open(path) as im:
            im.verify()
        im = Image.open(path)
        im.load()
    except Exception as e:  # noqa: BLE001 — any decoder error is a rejection
        raise ValueError(f"not a readable image ({e.__class__.__name__})")
    if im.format not in ("PNG", "WEBP"):
        raise ValueError(f"format {im.format}: PNG or WebP expected")
    has_alpha = im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info)
    warnings = []
    if need_alpha and not has_alpha:
        im, warn = keyed(im, f"mode {im.mode} has no alpha channel: the subject must be on a transparent background")
        warnings.append(warn)
    elif need_alpha:
        a0 = np.asarray(im.convert("RGBA"))[..., 3]
        if (a0 == 0).mean() < 0.05:  # keyed before any padding (the padding is transparent)
            im, warn = keyed(im, f"background not transparent ({(a0 == 0).mean():.1%} fully transparent pixels, ≥ 5% expected)")
            warnings.append(warn)
    w, h = im.size
    cw, ch = canvas
    rgba = None
    if (w, h) != (cw, ch) and (cw, ch) == VIEW_CANVAS["full"]:
        fit = fit_full(im, canvas)
        if fit:
            rgba, warn = fit
            if warn:
                warnings.append(warn)
    if rgba is None and (cw, ch) == BC.WIDE and (w, h) == BC.HEAD_SPACE:
        # legacy 1024 x 1536 delivery on the wide bust: the same head pixels, placed in the head space (+256 px)
        rgba = BC.pad_to_canvas(im, (cw, ch), BC.WIDE_ORIGIN)
        warnings.append(f"legacy {w}x{h} placed on the {cw}x{ch} bust at x+{BC.WIDE_ORIGIN[0]} (transparent sides: regenerate below the jaw for wide builds)")
    if rgba is None:
        if (w, h) != (cw, ch):
            if abs(w / h - cw / ch) > 0.005:
                extra = " (full view: 1:2 or 2:3 accepted)" if (cw, ch) == VIEW_CANVAS["full"] else ""
                raise ValueError(f"size {w}x{h}: aspect {w / h:.4f} differs from the master canvas {cw}x{ch} ({cw / ch:.4f}){extra}")
            warnings.append(f"size {w}x{h} resized to {cw}x{ch} (Lanczos)")
        rgba = im.convert("RGBA")
        if rgba.size != (cw, ch):
            rgba = rgba.convert("RGBa").resize((cw, ch), Image.LANCZOS).convert("RGBA")
    a = np.asarray(rgba)[..., 3]
    clear, solid = float((a == 0).mean()), float((a >= 250).mean())
    if not need_alpha:
        return rgba, warnings
    if clear < 0.05:
        raise ValueError(f"background not transparent ({clear:.1%} fully transparent pixels, ≥ 5% expected)")
    if solid < 0.05:
        raise ValueError(f"subject missing ({solid:.1%} opaque pixels, ≥ 5% expected)" + (" after keying the flat background" if any(w_.startswith("keyed") for w_ in warnings) else ""))
    return rgba, warnings


DOWNLOAD_SUFFIX = re.compile(r"(?:\s*\(\d+\)|[ _-]copy(?:[ _-]?\d+)?)$")


def normalise_name(f):
    """Delivery file name → pipeline name: lowercase extension and fields, download suffixes (" (1)", " copy")
    dropped, spaces / hyphens separating the gender, view and slot fields → "_" (the value keeps its hyphens)."""
    stem, ext = os.path.splitext(f)
    stem = DOWNLOAD_SUFFIX.sub("", stem.strip()).strip().lower()
    v5stem = re.sub(r"\s+", "_", stem)
    if V5.parse_name(v5stem + ".png") is not None:  # V5 names (outfit-default, very-slim, ~build) are read as written
        return v5stem + ext.lower()
    parts = re.split(r"[\s_-]+", stem, maxsplit=3)
    if len(parts) == 4 and parts[0] in views.GENDERS and parts[1] in VIEW_CANVAS:
        stem = "_".join(parts[:3] + [re.sub(r"\s+", "-", parts[3])])
    elif len(parts) >= 3 and parts[0] in views.GENDERS and parts[1] in VIEW_CANVAS and parts[2] == "master":
        stem = "_".join(re.split(r"[\s_-]+", stem))
    return stem + ext.lower()


class Aligner:
    """align.py against the view masters, loaded once per (gender, view)."""

    def __init__(self, masters):
        self.masters, self.cache = masters, {}

    def __call__(self, g, view, kind, rgba):
        if (g, view) not in self.cache:
            v = views.view_of(self.masters, g, view)
            self.cache[(g, view)] = (Image.open(v["master"]).convert("RGBA"), v["anchors"])
        master, anc = self.cache[(g, view)]
        _, rep = A.align(master, rgba, kind, anc)
        return rep


def align_summary(rep):
    t = rep["transform"]
    return {"verdict": rep["verdict"], "shiftPx": t["refShiftPx"], "scale": t["scale"], "rotationDeg": t["rotationDeg"], "residual": rep["residual"],
            "inliers": rep["inliers"], "exposureDelta": rep["exposure"]["exposureDelta"], "exposureCorrected": rep["exposureCorrected"], "snapped": rep["snapped"],
            "reasons": rep["reasons"], "warnings": rep["warnings"]}


def stage_align_kind(kind):
    """Region prior used to check a staged file against its master (declared-{slot}: that slot's kind; variants and
    anything else: the whole figure, robust weights)."""
    if kind.startswith("declared-"):
        k = KIND_OF_SLOT.get(kind[len("declared-"):], "acc-front")
        return k if k in masking.STATUS and k not in ("bottom", "shoes") else "acc-front"
    return kind if kind in masking.STATUS else "acc-front"


def plan(inbox, masters, parts, ids, variants_dir, aligner=None):
    """Validate the inbox. Returns a list of items {file, status: import|skip|reject, reasons, warnings, row, image}.
    `aligner` (Aligner or None): registration of every accepted / staged file on its master (align.py)."""
    items = []
    files = sorted(f for f in os.listdir(inbox) if f not in IGNORED and not f.startswith(".") and not f.endswith(".json")) if os.path.isdir(inbox) else []
    names = {f: normalise_name(f) for f in files}
    stems = {}
    for f in files:
        if names[f].endswith((".png", ".webp")):  # a stray .jpg etc. is rejected on its own, it must not block its twin
            stems.setdefault(os.path.splitext(names[f])[0], []).append(f)
    by_option = {(p["gender"], views.part_view(p), p.get("key"), p.get("value")): p for p in parts}
    by_out = {o: p for p in parts for o in [p["out"]] + ([p["baseOut"]] if p.get("baseOut") else [])}
    claimed = {}
    for src in files:
        f = names[src]
        it = {"file": src, "status": "reject", "reasons": [], "warnings": []}
        if f != src:
            it["warnings"].append(f"read as {f}")
        items.append(it)
        v = V5.parse_name(f)
        if v is not None and v.get("kind") == "hair" and not v5_reference_available(v["g"], names.values()):
            v = None  # no V5 head reference yet: the V4 hair path (extraction vs the master)
        if v is not None:
            plan_v5(it, inbox, src, v, ids, masters)
            continue
        st = stage_kind(f, masters, ids)
        if st:
            kind, why, canvas, need_alpha = st
            try:
                rgba, warns = inspect(os.path.join(inbox, src), canvas, need_alpha)
            except ValueError as e:
                it["reasons"].append(str(e))
                continue
            sm = NAME.match(f) or MASTER.match(f)
            if aligner and sm and views.has_view(masters, sm["g"], sm["view"]):
                rep = aligner(sm["g"], sm["view"], stage_align_kind(kind), rgba)
                it["align"] = align_summary(rep)
                if rep["verdict"] == "reject":
                    it["reasons"] += rep["reasons"]
                    continue
                warns = warns + rep["warnings"]
            it.update(status="stage", reasons=[why], warnings=it["warnings"] + warns, image=rgba,
                      staged=os.path.join("art/avatar/staging", kind, os.path.splitext(f)[0] + ".webp"), kind=kind)
            continue
        m = NAME.match(f)
        if not m and MASTER.match(f):
            it["reasons"].append("this master already exists: replacing an approved master is a reviewed manual step (masters.json + anchors), not a batch import")
            continue
        if not m:
            it["reasons"].append("name must be {g}_{view}_{slot}_{value}.png|webp (lowercase, value = catalogue id)")
            continue
        g, view, slot, value = m["g"], m["view"], m["slot"], m["value"]
        stem = os.path.splitext(f)[0]
        if len(stems.get(stem, [])) > 1:
            it["reasons"].append(f"duplicate name in the inbox: {', '.join(stems[stem])}")
        if g not in views.GENDERS:
            it["reasons"].append(f"gender {g}: m or f")
        if view not in views.VIEWS:
            it["reasons"].append(f"view {view}: {' or '.join(views.VIEWS)}")
        elif g in views.GENDERS and not views.has_view(masters, g, view):
            it["reasons"].append(f"no {view} master for {g} in masters.json yet (add the master and its anchors first)")
        kind = KIND_OF_SLOT.get(slot)
        if slot in FULL_ONLY and view == "bust":
            kind = None
        ckey = KEY_OF_SLOT.get(slot)
        if kind is None:
            where = f" in the {view} view" if slot in FULL_ONLY else ""
            it["reasons"].append(f"slot {slot}: no extraction kind{where} yet (supported: {', '.join(KIND_OF_SLOT)}; bottom/shoes: full view only)")
        elif kind != "eyes-closed" and id_status(ids, g, ckey, value) not in (None, "saveable"):
            it["reasons"].append(f"{slot}:{value} is not a catalogue id for {g} (valid: {', '.join(valid_ids(ids, g, ckey)) or 'none'})")
        elif kind == "head" and value == "p01":
            it["reasons"].append("face preset p01 is the master's own face (masters.json): nothing to extract; its tone versions are `{g}_bust_master_{tone}`")
        elif kind == "acc":
            kind = ACC_KIND.get(value)
            if kind is None:
                it["reasons"].append(f"accessory {value}: no layer known for it (masking/import_batch ACC_KIND)")
        side = os.path.join(inbox, os.path.splitext(src)[0] + ".json")
        if not os.path.exists(side):
            side = os.path.join(inbox, stem + ".json")
        extra = {}
        if os.path.exists(side):
            try:
                extra = json.load(open(side))
                bad = set(extra) - SIDECAR_KEYS
                if bad:
                    it["reasons"].append(f"sidecar: unknown keys {sorted(bad)}")
                if "part" in extra and (kind not in ("top", "top-reveal") or extra["part"] not in ("top", "top-reveal")):
                    it["reasons"].append("sidecar part: only top / top-reveal, for the top slot")
                if "when" in extra and kind != "eyes-closed":
                    it["reasons"].append("sidecar when: eyes-closed only")
            except ValueError:
                it["reasons"].append("sidecar is not valid JSON")
        if it["reasons"]:
            continue
        if kind == "top":
            other = [p for p in parts if p.get("key") == "top" and p.get("value") == value and p["part"] == "top-reveal"]
            if other:
                kind = "top-reveal"
                it["warnings"].append(f"kind top-reveal (as {other[0]['gender']} {value}); sidecar {{\"part\": \"top\"}} overrides")
        kind = extra.get("part", kind)
        key = "eyesClosed" if kind == "eyes-closed" else ckey
        canvas = views.view_of(masters, g, view)["canvas"]
        try:
            rgba, warns = inspect(os.path.join(inbox, src), canvas)
            it["warnings"] += warns
        except ValueError as e:
            it["reasons"].append(str(e))
            continue
        variant = os.path.join(variants_dir, stem + ".webp")
        out, base = out_paths(g, view, slot, value, kind)
        row = {"gender": g, "key": key, "value": value, "part": kind, "variant": variant, "out": out}
        if view != views.DEFAULT_VIEW:
            row = {"gender": g, "view": view, **{k: v for k, v in row.items() if k != "gender"}}
        if base:
            row["baseOut"] = base
        for k in ("hairLum", "opts", "when"):
            if k in extra:
                row[k] = extra[k]
        same_pixels = os.path.exists(variant) and np.array_equal(rgba_pixels(variant), np.asarray(rgba))
        prev = by_option.get((g, view, key, value))
        if prev is not None:
            if prev["variant"] == variant and same_pixels:
                it.update(status="skip", reasons=["already imported"], row=prev)
            else:
                it["reasons"].append(f"conflict: {g} {view} {key}:{value} already comes from {prev['variant']} (remove its parts.json row to replace it)")
            continue
        if os.path.exists(variant) and not same_pixels:
            it["reasons"].append(f"conflict: {variant} exists with different pixels")
            continue
        clash = [o for o in [out, base] if o and (o in by_out or o in claimed)]
        if clash:
            it["reasons"].append(f"conflict: output {clash[0]} already used")
            continue
        if aligner:
            rep = aligner(g, view, kind, rgba)
            it["align"] = align_summary(rep)
            if rep["verdict"] == "reject":
                it["reasons"] += rep["reasons"]
                continue
            it["warnings"] += rep["warnings"]
            row["align"] = True
        elif masking.STATUS.get(kind, {}).get("extract") == "masking":
            it["reasons"].append(f"{kind}: extracted by masking.py, which needs the alignment step (run without --no-align)")
            continue
        for o in [out, base]:
            if o:
                claimed[o] = f
        it.update(status="import", row=row, image=rgba, existing_variant=same_pixels)
    return items


def v5_reference_available(g, batch_names):
    ref = f"{g}_bust_face_p01~{V5.MASTER_TONE[g]}"
    return os.path.exists(V5.REFERENCE.format(g=g)) or os.path.exists(os.path.join(V5.SRC_DIR, g, ref + ".webp")) or \
        any(os.path.splitext(n)[0] == ref for n in batch_names)


def plan_v5(it, inbox, src, v, ids, masters=None):
    """A V5 lot file (v5.parse_name): checked, then stored losslessly under art/avatar/v5/{g}/ (lab-only inputs:
    art/avatar/lab/{g}/); v5.process() builds heads, bodies and parts from there."""
    if "error" in v:
        it["reasons"].append(v["error"])
        return
    g = v["g"]
    if v["kind"] == "garment" and id_status(ids, g, v["key"], v["value"]) not in (None, "saveable"):
        it["reasons"].append(f"{v['key']}:{v['value']} is not a saveable catalogue id for {g} (valid: {', '.join(valid_ids(ids, g, v['key'])) or 'none'})")
        return
    if v["kind"] in ("hair", "hair-lab"):
        st = id_status(ids, g, "hair", v["value"])
        if st not in (None, "saveable", "declared"):
            it["reasons"].append(f"hair:{v['value']} is not a catalogue id for {g} (valid: {', '.join(valid_ids(ids, g, 'hair')) or 'none'})")
            return
        if st == "declared" and v["kind"] == "hair":  # studio id, not saveable yet: a lab-only layer (not published)
            v = {**v, "lab": True}
            it["warnings"].append(f"hair:{v['value']} is declared but not saveable yet: lab-only layer (art/avatar/lab/)")
    try:
        rgba, warns = inspect(os.path.join(inbox, src), view_canvas(masters, v["view"]))
    except ValueError as e:
        it["reasons"].append(str(e))
        return
    it["warnings"] += warns
    dest = V5.source_path(v)
    kind = "v5-" + v["kind"]
    if os.path.exists(dest):
        if np.array_equal(rgba_pixels(dest), np.asarray(rgba)):
            it.update(status="skip", reasons=["already imported"], kind=kind, v5=v, dest=dest)
        else:
            it["reasons"].append(f"conflict: {dest} exists with different pixels (delete it to replace this V5 source)")
        return
    note = {"head": lambda: f"head {v['key']}" + (" (V5 reference)" if v.get("reference") else ""), "body": lambda: f"body {v['view']} {v['key']}",
            "outfit": lambda: f"outfit-default {v['build']} → top, bottom, shoes", "garment": lambda: f"{v['key']}:{v['value']} for build {v['build']}",
            "hair": lambda: f"hair:{v['value']} vs the V5 head reference" + (" (lab only)" if v.get("lab") else ""), "hair-lab": lambda: f"hair:{v['value']}~{v['colour']}: lab input (not published)"}[v["kind"]]()
    it.update(status="import", kind=kind, v5=v, image=rgba, dest=dest, note=note)


def created_paths(row, reports):
    """Every file the pipeline writes for one new row (for rollback)."""
    import qa
    outs = [row["out"]] + ([row["baseOut"]] if row.get("baseOut") else [])
    paths = [row["variant"]]
    for o in outs:
        d, f = os.path.split(o)
        paths += [o, os.path.join(d, "md", f), qa.source_of(o)]
    if row["part"] != "eyes-closed":
        paths.append(f"public/avatar/raster/{row['gender']}/thumb/{row['key']}-{row['value']}.webp")
    base = f"{row['gender']}_{os.path.basename(row['out'])}"
    paths += [os.path.join(reports, base + ".json"), os.path.join(reports, base + ".qa.json")]
    return paths


def print_report(items, dry):
    print(("DRY RUN — nothing written\n" if dry else "") + f"{'file':40} {'status':8} details")
    for it in items:
        row = it.get("row")
        if it.get("v5") and it["status"] == "import":
            detail = f"{it['kind']} → {it['dest']} ({it['note']})"
        else:
            detail = (f"staged → {it['staged']}: " + "; ".join(it["reasons"])) if it["status"] == "stage" else "; ".join(it["reasons"]) if it["status"] != "import" else f"{row['part']} → {row['out']}" + (f" + {row['baseOut']}" if row.get("baseOut") else "")
        if it["warnings"]:
            detail += " [warning: " + "; ".join(it["warnings"]) + "]"
        print(f"{it['file']:40} {it['status']:8} {detail}")
    n = {s: sum(i["status"] == s for i in items) for s in ("import", "stage", "skip", "reject")}
    print(f"{len(items)} files: {n['import']} to import, {n['stage']} staged (recognised, extraction pending), {n['skip']} already imported, {n['reject']} rejected")
    return n


def item_kind(it):
    return (it.get("row") or {}).get("part") or it.get("kind") or "—"


def overall(entry):
    """One verdict per file: rejected | staged | skipped | needs-fix | warn | ok | planned (dry run)."""
    if entry["status"] in ("reject", "stage", "skip"):
        return {"reject": "rejected", "stage": "staged", "skip": "skipped"}[entry["status"]]
    qa = (entry.get("qa") or {}).get("status")
    if entry.get("v5"):
        return "warn" if entry.get("warnings") else "experimental"
    if qa == "needs-fix":
        return "needs-fix"
    if (entry.get("align") or {}).get("verdict") == "warn" or entry.get("warnings"):
        return "warn"
    return "ok" if qa == "ok" else "planned"


def print_summary(entries):
    """Summary table: one line per file (kind, alignment, exposure, QA, verdict) + counts per kind."""
    print(f"\n{'file':40} {'kind':12} {'shift px':>8} {'scale':>7} {'rot °':>6} {'resid':>6} {'expo Δ':>6} {'QA':9} verdict")
    for e in entries:
        al = e.get("align") or {}
        f = lambda k, fmt: format(al[k], fmt) if k in al else "—"  # noqa: E731
        print(f"{e['file'][:40]:40} {e['kind'][:12]:12} {f('shiftPx', '8.1f'):>8} {f('scale', '7.4f'):>7} {f('rotationDeg', '6.2f'):>6} {f('residual', '6.1f'):>6} "
              f"{f('exposureDelta', '6.1f'):>6} {str((e.get('qa') or {}).get('status') or '—'):9} {e['verdict']}")
    kinds = {}
    for e in entries:
        kinds.setdefault(e["kind"], {}).setdefault(e["verdict"], 0)
        kinds[e["kind"]][e["verdict"]] += 1
    print("per kind: " + "; ".join(f"{k} " + ", ".join(f"{n} {v}" for v, n in sorted(c.items())) for k, c in sorted(kinds.items())))


def read_delivery(src, dest):
    """A delivery folder or .zip → flat folder `dest` (basenames only; nested folders flattened; hidden files, macOS
    resource forks and members above 64 MB skipped; two members with the same basename → error)."""
    seen = {}

    def take(name, data_fn):
        base = os.path.basename(name.replace("\\", "/"))
        if not base or base.startswith(".") or "__MACOSX" in name or base in IGNORED:
            return
        if base in seen:
            raise SystemExit(f"delivery: two files named {base} ({seen[base]}, {name})")
        seen[base] = name
        with open(os.path.join(dest, base), "wb") as f:
            f.write(data_fn())

    if os.path.isdir(src):
        for d, _, fs in sorted(os.walk(src)):
            for fn in sorted(fs):
                p = os.path.join(d, fn)
                if os.path.getsize(p) <= 64 << 20:
                    take(os.path.relpath(p, src), lambda p=p: open(p, "rb").read())
    elif zipfile.is_zipfile(src):
        with zipfile.ZipFile(src) as z:
            for info in z.infolist():
                if not info.is_dir() and info.file_size <= 64 << 20:
                    take(info.filename, lambda info=info: z.read(info))
    else:
        raise SystemExit(f"--from {src}: not a folder or a zip file")
    return len(seen)


def stage(items):
    """Lossless copy of the staged files + STAGED.json index (idempotent: same pixels → same entry)."""
    staged = [it for it in items if it["status"] == "stage"]
    if not staged:
        return
    index_file = "art/avatar/staging/STAGED.json"
    index = json.load(open(index_file)) if os.path.exists(index_file) else {}
    for it in staged:
        out = it["staged"]
        if not (os.path.exists(out) and np.array_equal(rgba_pixels(out), np.asarray(it["image"]))):
            os.makedirs(os.path.dirname(out), exist_ok=True)
            it["image"].save(out, "WEBP", lossless=True, quality=100, method=6, exact=True)
            if not np.array_equal(rgba_pixels(out), np.asarray(it["image"])):
                os.remove(out)
                raise SystemExit(f"lossless staging of {it['file']} is not pixel-identical")
        index[os.path.basename(out)] = {"source": it["file"], "kind": it["kind"], "file": out, "blockedBy": it["reasons"][0], "warnings": it["warnings"]}
        if it.get("align"):
            index[os.path.basename(out)]["align"] = it["align"]
    with open(index_file, "w") as f:
        json.dump(dict(sorted(index.items())), f, indent=2)
    print(f"staged {len(staged)} file(s) → art/avatar/staging/ (index: {index_file})")


def main(argv=None):
    ap = argparse.ArgumentParser(description="Import a batch of avatar variants from the inbox")
    ap.add_argument("--root", default=".", help="repository root (default: current directory)")
    ap.add_argument("--inbox", default="art/avatar/inbox", help="inbox, relative to the root")
    ap.add_argument("--config", help="directory of masters.json / parts.json / reports (default: ROOT/scripts/avatar)")
    ap.add_argument("--dry-run", action="store_true", help="validate and print the plan only")
    ap.add_argument("--catalog", help="catalogue ids as JSON file (default: computed from the engine)")
    ap.add_argument("--strict", action="store_true", help="passed to build_parts.py: fail when any part is needs-fix")
    ap.add_argument("--from", dest="source", help="a delivery folder or .zip, read instead of the inbox (never modified)")
    ap.add_argument("--align", action=argparse.BooleanOptionalAction, default=True, help="register every file on its master (align.py) and reject what cannot be (default on)")
    a = ap.parse_args(argv)
    source = os.path.abspath(a.source) if a.source else None
    os.chdir(a.root)
    tmp = None
    if source:
        tmp = tempfile.mkdtemp(prefix="avatar-delivery-")
        print(f"delivery {source}: {read_delivery(source, tmp)} file(s)")
        a.inbox = tmp
    try:
        return run(a, source)
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)


def run(a, source):
    config = os.path.abspath(a.config or "scripts/avatar")
    reports = os.path.join(config, "reports")
    masters = views.load(config)
    parts_file = os.path.join(config, "parts.json")
    parts_text = open(parts_file).read()
    parts = json.loads(parts_text)
    ids = json.load(open(a.catalog)) if a.catalog else catalogue_ids()
    items = plan(a.inbox, masters, parts, ids, "art/avatar/variants", Aligner(masters) if a.align else None)
    n = print_report(items, a.dry_run)
    todo = [it for it in items if it["status"] == "import" and not it.get("v5")]
    v5todo = [it for it in items if it["status"] == "import" and it.get("v5")]
    rejected = 2 if n["reject"] else 0
    for w in V5.check_catalogue(ids) if any(it.get("v5") for it in items) else []:
        print("warning", w)
    if not a.dry_run:
        stage(items)
    if a.dry_run or not (todo or v5todo):
        print_summary([summary_entry(it, None) for it in items])
        return rejected
    masters_file = os.path.join(config, "masters.json")
    masters_text = open(masters_file).read()
    v5_dirs = [V5.SRC_DIR, V5.LAB_DIR, "art/avatar/layers", "art/avatar/masters", os.path.join(reports, "v5")]
    before = {os.path.join(d_, f_) for d in v5_dirs for d_, _, fs in os.walk(d) for f_ in fs}
    new_files = []
    v5res = None
    try:
        for it in todo:
            v = it["row"]["variant"]
            if not it["existing_variant"]:
                os.makedirs(os.path.dirname(v), exist_ok=True)
                tmp = v + ".tmp.webp"
                it["image"].save(tmp, "WEBP", lossless=True, quality=100, method=6, exact=True)  # exact: keep RGB under alpha 0
                if not np.array_equal(rgba_pixels(tmp), np.asarray(it["image"])):
                    os.remove(tmp)
                    raise SystemExit(f"lossless conversion of {it['file']} is not pixel-identical")
                os.replace(tmp, v)
            made = created_paths(it["row"], reports)
            new_files += made[1:] if it["existing_variant"] else made  # a variant already on disk is not ours to remove
        for it in v5todo:  # V5 sources: lossless, verified
            d = it["dest"]
            os.makedirs(os.path.dirname(d), exist_ok=True)
            it["image"].save(d, "WEBP", lossless=True, quality=100, method=6, exact=True)
            new_files.append(d)
            if not np.array_equal(rgba_pixels(d), np.asarray(it["image"])):
                raise SystemExit(f"lossless storage of {it['file']} is not pixel-identical")
        if todo:
            with open(parts_file, "w") as f:
                f.write(json.dumps(parts + [it["row"] for it in todo], indent=2))
        if v5todo:
            v5res = V5.process(".", config)
            for pnd in v5res["pending"]:
                print("V5 pending:", pnd)
        cmd = [sys.executable, "-I", os.path.join(HERE, "build_parts.py"), "--config", config]
        cmd += ["--variants", ",".join(it["row"]["variant"] for it in todo)] if todo else ["--post"]
        if a.strict:
            cmd.append("--strict")
        build = subprocess.run(cmd, capture_output=True, text=True)
        sys.stdout.write("".join(l + "\n" for l in build.stdout.splitlines() if l.startswith(("QA ", "manifest", "QA report", "extracted", "V5 "))))
        if build.returncode != 0:
            raise RuntimeError(build.stderr.strip().splitlines()[-1] if build.stderr.strip() else f"build_parts exit {build.returncode}")
    except (Exception, SystemExit) as e:  # noqa: BLE001 — roll back whatever happened
        print(f"build failed: {e}\nrolling back: parts.json and masters.json restored, new files removed, outputs rebuilt with --post", file=sys.stderr)
        with open(parts_file, "w") as f:
            f.write(parts_text)
        with open(masters_file, "w") as f:
            f.write(masters_text)
        after = {os.path.join(d_, f_) for d in v5_dirs for d_, _, fs in os.walk(d) for f_ in fs}
        for p in set(new_files) | (after - before):
            if os.path.isfile(p):
                os.remove(p)
        if v5todo:  # files rewritten by process() are regenerated from the restored sources (deterministic)
            try:
                V5.process(".", config)
            except Exception:  # noqa: BLE001
                pass
        subprocess.run([sys.executable, "-I", os.path.join(HERE, "build_parts.py"), "--config", config, "--post"], capture_output=True, text=True)
        return 1
    summary = [summary_entry(it, reports) for it in items]
    for e in summary:
        if e["status"] == "import" and "qa" in e:
            q = e["qa"]
            print(f"imported {e['file']}: QA {q.get('status')}" + (f" ({'; '.join(q['failures'])})" if q.get("failures") else ""))
    print_summary(summary)
    with open(os.path.join(reports, "last_import.json"), "w") as f:
        json.dump({"inbox": source or a.inbox, "align": a.align, "items": summary, **({"v5Pending": v5res["pending"]} if v5res else {})}, f, indent=2)
    return rejected


def summary_entry(it, reports):
    """Per-file record of last_import.json: status, kind, alignment, QA (after the build), overall verdict."""
    entry = {"file": it["file"], "status": it["status"], "kind": item_kind(it), "reasons": it["reasons"], "warnings": it["warnings"]}
    if it.get("align"):
        entry["align"] = it["align"]
    if it.get("v5"):
        entry["v5"] = {k: v for k, v in it["v5"].items() if k != "stem"}
        entry["source"] = it.get("dest")
    elif it["status"] == "import":
        row = it["row"]
        entry["row"] = row
        if reports:
            qf = os.path.join(reports, f"{row['gender']}_{os.path.basename(row['out'])}.qa.json")
            q = json.load(open(qf)) if os.path.exists(qf) else {}
            entry["qa"] = {"status": q.get("status"), "failures": q.get("failures"), "metrics": q.get("metrics")}
    if it["status"] == "stage":
        entry["staged"] = it["staged"]
    entry["verdict"] = overall(entry)
    return entry


if __name__ == "__main__":
    sys.exit(main())
