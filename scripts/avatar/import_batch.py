#!/usr/bin/env python3
"""Bulk import of new ChatGPT variants: inbox → art/avatar/variants + parts.json → extraction → --post.

  python3 -I scripts/avatar/import_batch.py --dry-run   # validate the inbox and print the plan, write nothing
  python3 -I scripts/avatar/import_batch.py             # import every valid file, flag the others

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
import argparse, json, os, re, shutil, subprocess, sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import views  # noqa: E402

NAME = re.compile(r"^(?P<g>[a-z]+)_(?P<view>[a-z]+)_(?P<slot>[a-z]+)_(?P<value>[a-z0-9]+(?:-[a-z0-9]+)*(?:~[a-z]+)?)\.(?P<ext>png|webp)$")
# Recognised names whose extraction is not written yet (it is calibrated on the first real image of each kind, see
# AVATAR_ASSET_PRODUCTION_LIST.md §8). They are validated and staged, never silently dropped or hand-sorted:
# lossless copy into art/avatar/staging/<kind>/ + art/avatar/staging/STAGED.json (what, why, what unblocks it).
MASTER = re.compile(r"^(?P<g>[a-z]+)_(?P<view>[a-z]+)_master(?:_(?P<tone>[a-z]+))?\.(?P<ext>png|webp)$")
STAGED_SLOTS = {"bottom": "bottom", "shoes": "shoes", "acc": "accessory", "face": "head", "hairback": "hair-back", "expression": "expression"}
# Canvas of a view before its master exists (bust: the approved masters; full: AVATAR_AI_ASSET_LIST §19).
VIEW_CANVAS = {"bust": (1024, 1536), "full": (1024, 2048)}
KIND_OF_SLOT = {"hair": "hair", "beard": "beard", "top": "top", "eyesclosed": "eyes-closed"}
SIDECAR_KEYS = {"part", "opts", "hairLum", "when"}
IGNORED = {"README.md", ".gitignore", ".gitkeep"}


def catalogue_ids():
    """{g: {slot: [ids]}} from the engine (catalog_ids.ts → sanitize), never a hand-written copy."""
    out = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", os.path.join(HERE, "catalog_ids.ts")], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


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


def stage_kind(f, masters):
    """(kind, reason, canvas, needs alpha) for a recognised file the pipeline cannot extract yet, else None."""
    m = MASTER.match(f)
    if m and m["g"] in views.GENDERS and m["view"] in VIEW_CANVAS:
        if m["tone"]:
            return ("master-tone", f"skin-tone base ({m['tone']}): masters.json has no tone key yet; the engine step is written on arrival (production list P0 #6-13)", VIEW_CANVAS[m["view"]], False)
        if views.has_view(masters, m["g"], m["view"]):
            return None  # replacing an existing master is a manual, reviewed decision: fall through to a rejection
        return ("master-view", f"{m['view']} master: needs its anchors measured and registered with views.py (AVATAR_AI_ASSET_LIST §19)", VIEW_CANVAS[m["view"]], False)
    m = NAME.match(f)
    if not m or m["g"] not in views.GENDERS or m["view"] not in VIEW_CANVAS:
        return None
    if m["slot"] in ("bottom", "shoes") and m["view"] == "bust":
        return None  # not visible in the bust view: rejected by the normal path
    if m["slot"] in STAGED_SLOTS:
        kind = STAGED_SLOTS[m["slot"]]
        return (kind, f"{kind} layer: extraction not calibrated yet (written on the first real image, production list §8)", VIEW_CANVAS[m["view"]], True)
    if "~" in m["value"]:
        return ("variant-" + m["value"].split("~")[1], f"{m['slot']} variant {m['value']}: variant extraction not written yet (~tucked: rule top-tucked-in-leggings; ~{tone}: skin-tone part, needs the tone base)", VIEW_CANVAS[m["view"]], True)
    if m["slot"] in KIND_OF_SLOT and not views.has_view(masters, m["g"], m["view"]):
        return (f"{m['view']}-{m['slot']}", f"no {m['view']} master for {m['g']} yet: staged until the master is registered", VIEW_CANVAS[m["view"]], True)
    return None


def inspect(path, canvas, need_alpha=True):
    """Decode and check one image. Returns (RGBA image on the canvas, warnings) or raises ValueError."""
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
    if need_alpha and not has_alpha:
        raise ValueError(f"mode {im.mode} has no alpha channel: the subject must be on a transparent background")
    warnings = []
    w, h = im.size
    cw, ch = canvas
    if (w, h) != (cw, ch):
        if abs(w / h - cw / ch) > 0.005:
            raise ValueError(f"size {w}x{h}: aspect {w / h:.4f} differs from the master canvas {cw}x{ch} ({cw / ch:.4f})")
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
        raise ValueError(f"subject missing ({solid:.1%} opaque pixels, ≥ 5% expected)")
    return rgba, warnings


def plan(inbox, masters, parts, ids, variants_dir):
    """Validate the inbox. Returns a list of items {file, status: import|skip|reject, reasons, warnings, row, image}."""
    items = []
    files = sorted(f for f in os.listdir(inbox) if f not in IGNORED and not f.startswith(".") and not f.endswith(".json")) if os.path.isdir(inbox) else []
    stems = {}
    for f in files:
        if f.lower().endswith((".png", ".webp")):  # a stray .jpg etc. is rejected on its own, it must not block its twin
            stems.setdefault(os.path.splitext(f)[0], []).append(f)
    by_option = {(p["gender"], views.part_view(p), p.get("key"), p.get("value")): p for p in parts}
    by_out = {o: p for p in parts for o in [p["out"]] + ([p["baseOut"]] if p.get("baseOut") else [])}
    claimed = {}
    for f in files:
        it = {"file": f, "status": "reject", "reasons": [], "warnings": []}
        items.append(it)
        st = stage_kind(f, masters)
        if st:
            kind, why, canvas, need_alpha = st
            try:
                rgba, warns = inspect(os.path.join(inbox, f), canvas, need_alpha)
            except ValueError as e:
                it["reasons"].append(str(e))
                continue
            it.update(status="stage", reasons=[why], warnings=warns, image=rgba,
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
        if kind is None:
            it["reasons"].append(f"slot {slot}: no extraction kind yet (supported: {', '.join(KIND_OF_SLOT)})")
        elif kind != "eyes-closed" and g in ids and value not in ids[g].get(slot, []):
            it["reasons"].append(f"{slot}:{value} is not a catalogue id for {g} (valid: {', '.join(ids[g].get(slot, [])) or 'none'})")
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
        key = "eyesClosed" if kind == "eyes-closed" else slot
        canvas = views.view_of(masters, g, view)["canvas"]
        try:
            rgba, warns = inspect(os.path.join(inbox, f), canvas)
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
        for o in [out, base]:
            if o:
                claimed[o] = f
        it.update(status="import", row=row, image=rgba, existing_variant=same_pixels)
    return items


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
        detail = (f"staged → {it['staged']}: " + "; ".join(it["reasons"])) if it["status"] == "stage" else "; ".join(it["reasons"]) if it["status"] != "import" else f"{row['part']} → {row['out']}" + (f" + {row['baseOut']}" if row.get("baseOut") else "")
        if it["warnings"]:
            detail += " [warning: " + "; ".join(it["warnings"]) + "]"
        print(f"{it['file']:40} {it['status']:8} {detail}")
    n = {s: sum(i["status"] == s for i in items) for s in ("import", "stage", "skip", "reject")}
    print(f"{len(items)} files: {n['import']} to import, {n['stage']} staged (recognised, extraction pending), {n['skip']} already imported, {n['reject']} rejected")
    return n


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
    a = ap.parse_args(argv)
    os.chdir(a.root)
    config = os.path.abspath(a.config or "scripts/avatar")
    reports = os.path.join(config, "reports")
    masters = views.load(config)
    parts_file = os.path.join(config, "parts.json")
    parts_text = open(parts_file).read()
    parts = json.loads(parts_text)
    ids = json.load(open(a.catalog)) if a.catalog else catalogue_ids()
    items = plan(a.inbox, masters, parts, ids, "art/avatar/variants")
    n = print_report(items, a.dry_run)
    todo = [it for it in items if it["status"] == "import"]
    rejected = 2 if n["reject"] else 0
    if not a.dry_run:
        stage(items)
    if a.dry_run or not todo:
        return rejected
    new_files = []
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
        with open(parts_file, "w") as f:
            f.write(json.dumps(parts + [it["row"] for it in todo], indent=2))
        cmd = [sys.executable, "-I", os.path.join(HERE, "build_parts.py"), "--config", config, "--variants", ",".join(it["row"]["variant"] for it in todo)]
        if a.strict:
            cmd.append("--strict")
        build = subprocess.run(cmd, capture_output=True, text=True)
        sys.stdout.write("".join(l + "\n" for l in build.stdout.splitlines() if l.startswith(("QA ", "manifest", "QA report", "extracted"))))
        if build.returncode != 0:
            raise RuntimeError(build.stderr.strip().splitlines()[-1] if build.stderr.strip() else f"build_parts exit {build.returncode}")
    except (Exception, SystemExit) as e:  # noqa: BLE001 — roll back whatever happened
        print(f"build failed: {e}\nrolling back: parts.json restored, {len(new_files)} new files removed, outputs rebuilt with --post", file=sys.stderr)
        with open(parts_file, "w") as f:
            f.write(parts_text)
        for p in new_files:
            if os.path.isfile(p):
                os.remove(p)
        subprocess.run([sys.executable, "-I", os.path.join(HERE, "build_parts.py"), "--config", config, "--post"], capture_output=True, text=True)
        return 1
    summary = []
    for it in items:
        entry = {"file": it["file"], "status": it["status"], "reasons": it["reasons"], "warnings": it["warnings"]}
        if it["status"] == "import":
            row = it["row"]
            qf = os.path.join(reports, f"{row['gender']}_{os.path.basename(row['out'])}.qa.json")
            q = json.load(open(qf)) if os.path.exists(qf) else {}
            entry.update(row=row, qa={"status": q.get("status"), "failures": q.get("failures"), "metrics": q.get("metrics")})
            print(f"imported {it['file']}: QA {q.get('status')}" + (f" ({'; '.join(q['failures'])})" if q.get("failures") else ""))
        summary.append(entry)
    with open(os.path.join(reports, "last_import.json"), "w") as f:
        json.dump({"inbox": a.inbox, "items": summary}, f, indent=2)
    return rejected


if __name__ == "__main__":
    sys.exit(main())
