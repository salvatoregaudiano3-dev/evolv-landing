#!/usr/bin/env python3
"""CI validation of the published raster assets against the asset schema (src/avatar-engine/asset-schema.ts) and
the compat rules (src/avatar-engine/compat.ts). Read-only: writes nothing.

  python3 -I scripts/avatar/validate.py              # exit 1 on any error (run after build_parts.py)
  python3 -I scripts/avatar/validate.py --strict-qa  # also fail on QA needs-fix parts (they are kept out of the
                                                     # public studio by the engine, so by default only a warning)
  python3 -I scripts/avatar/validate.py --json       # machine-readable report

Errors (each fails CI):
  tier      a master / part / reduced base / overlay lacks its full or md file, or a file's pixel size is not its
            box (full) or box × 0.75 (md)
  thumb     an illustrated option (master look or part) has no thumbnail entry / file, or it is not 288 × 288
  box       a box is outside its view's canvas or not on the 4 px grid
  anchor    the manifest's master canvas/anchors differ from masters.json, a part's source layer is not on its
            master's canvas, or a part's registration metrics (faceDiff, scaleDev) exceed qa_thresholds.json
  id        unknown view, config key, option id (catalogue + PLANNED_IDS), build, layer, or layer not allowed for
            the slot (asset-schema ASSET_SLOTS); compat rules naming unknown ids
  compat    asset rules (tank requires its reduced base; full-view garments per build) or a master's own look
            needing a compat repair
  budget    a file above FILE_BUDGETS for its class and tier (× FULL_VIEW_FACTOR in the full view)
  hash      manifest `files` missing a published file, or a hash that does not match the bytes (stale manifest);
            a file under public/avatar/raster that the manifest does not publish (orphan)
"""
import argparse, json, os, subprocess, sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_parts as B  # noqa: E402
import qa  # noqa: E402
import views  # noqa: E402

ALIGNMENT_METRICS = ("faceDiff", "scaleDev")


def schema_dump():
    out = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", os.path.join(HERE, "schema_dump.ts")], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def img_size(path):
    with Image.open(path) as im:
        return im.size


def md_url(u):
    d, f = u.rsplit("/", 1)
    return f"{d}/md/{f}"


def validate(manifest, masters, schema, thresholds, reports, root=".", strict_qa=False, check_orphans=True):
    """Returns (errors, warnings, stats). Pure apart from reading files under `root`."""
    errors, warnings = [], []
    err = lambda cat, msg: errors.append(f"[{cat}] {msg}")  # noqa: E731
    pub = lambda u: os.path.join(root, "public" + u)  # noqa: E731
    cat = schema["catalogue"]
    planned = schema["planned"]
    order = schema["layerOrder"]
    budgets = schema["budgets"]
    known = lambda g, k, v: v in cat.get(g, {}).get(k, []) or v in planned.get(k, [])  # noqa: E731
    builds = set(cat["m"].get("build", [])) | set(cat["f"].get("build", []))

    def canvas_of(g, vn):
        v = manifest["masters"].get(g, {}).get("views", {}).get(vn)
        return tuple(v["canvas"]) if v else None

    def check_file(u, box, vn, klass, layer=None):
        """Both tiers exist with the right pixel size; within budget."""
        factor = schema["fullViewFactor"] if vn == "full" else 1
        bclass = B_CLASS(klass, layer)
        for tier, url, scale in (("full", u, 1.0), ("md", md_url(u), B.MD_SCALE)):
            p = pub(url)
            if not os.path.exists(p):
                err("tier", f"missing {tier} tier {url}")
                continue
            want = (round(box[2] * scale), round(box[3] * scale))
            if img_size(p) != want:
                err("tier", f"{url} is {img_size(p)}, expected {want} (box {box})")
            size, cap = os.path.getsize(p), budgets[bclass][tier] * factor
            if size > cap:
                err("budget", f"{url} {size} B > {int(cap)} B ({bclass}/{tier})")
            stats["bytes"][tier] += size

    def check_box(box, vn, what):
        cv = canvas_of(g, vn)
        if any(v % B.ALIGN for v in box):
            err("box", f"{what} box {box} not on the {B.ALIGN} px grid")
        if cv and (box[0] < 0 or box[1] < 0 or box[0] + box[2] > cv[0] or box[1] + box[3] > cv[1] or box[2] <= 0 or box[3] <= 0):
            err("box", f"{what} box {box} outside the {vn} canvas {cv}")

    def B_CLASS(klass, layer):
        if klass != "part":
            return klass
        return "partBody" if layer in ("top", "topTucked", "bottom", "shoes", "accBack", "bodyAcc") else "partFace"

    stats = {"parts": 0, "blinks": 0, "thumbs": 0, "files": 0, "bytes": {"full": 0, "md": 0, "thumb": 0}}

    # masters: canvas/anchors as measured, both tiers
    for g in views.GENDERS:
        mm = manifest["masters"].get(g)
        if not mm:
            err("anchor", f"no master for {g}")
            continue
        for vn, v in mm["views"].items():
            src = masters[g]["views"].get(vn)
            if not src:
                err("id", f"{g} view {vn} not in masters.json")
                continue
            if list(v["canvas"]) != list(src["canvas"]) or v["anchors"] != src["anchors"]:
                err("anchor", f"{g} {vn} master canvas/anchors differ from masters.json (regenerate the manifest)")
            check_file(v["src"], [0, 0, *v["canvas"]], vn, "base")
        for k, val in mm["depicts"].items():
            if not val.startswith("#") and val != "none" and not known(g, k, val):
                err("id", f"{g} master depicts unknown {k}:{val}")

    # parts
    for p in manifest["parts"]:
        g, vn, key, value, layer = p["gender"], p.get("view", "bust"), p["key"], p["value"], p["layer"]
        what = f"{g} {vn} {key}:{value}" + (f"@{p['build']}" if p.get("build") else "")
        stats["parts"] += 1
        if canvas_of(g, vn) is None:
            err("id", f"{what}: no {vn} master")
            continue
        if not known(g, key, value.split("~")[0]):
            err("id", f"{what}: unknown option id")
        if layer not in order:
            err("id", f"{what}: unknown layer {layer}")
        slot = next((s for s in schema["slots"] if s["key"] == key and s["layer"] == layer and (not s.get("accessories") or value in s["accessories"])), None)
        if not slot:
            err("id", f"{what}: layer {layer} is not a slot of {key}")
        elif vn not in slot["views"]:
            err("id", f"{what}: slot {slot['id']} has no {vn} view")
        if p.get("build") and p["build"] not in builds:
            err("id", f"{what}: unknown build {p['build']}")
        check_box(p["box"], vn, what)
        check_file(p["src"], p["box"], vn, "part", layer)
        if p.get("base"):
            check_box(p["baseBox"], vn, what + " base")
            check_file(p["base"], p["baseBox"], vn, "baseReveal")
        if f"{key}:{value}" not in manifest["thumbs"].get(g, {}) and slot and slot.get("thumb") and "~" not in value:
            err("thumb", f"{what}: no thumbnail")
        # alignment: the uncropped source sits on the master canvas; registration within thresholds
        src_layer = os.path.join(root, qa.source_of("public" + p["src"]))
        if os.path.exists(src_layer) and img_size(src_layer) != canvas_of(g, vn):
            err("anchor", f"{what}: source layer {img_size(src_layer)} is not on the {vn} canvas {canvas_of(g, vn)}")
        qf = os.path.join(reports, f"{g}_{os.path.basename(p['src'])}.qa.json")
        if os.path.exists(qf):
            r = json.load(open(qf))
            th = thresholds.get("top-reveal" if p.get("base") else key, {})  # thresholds are keyed by part kind
            for m in ALIGNMENT_METRICS:
                if m in r.get("metrics", {}) and "max" in th.get(m, {}) and r["metrics"][m] > th[m]["max"]:
                    err("anchor", f"{what}: {m} {r['metrics'][m]} > {th[m]['max']}")
        else:
            warnings.append(f"[anchor] {what}: no QA report {os.path.relpath(qf, root)}")
        if p["qa"]["status"] != "ok":
            (err if strict_qa else lambda c, m: warnings.append(f"[{c}] {m}"))("qa", f"{what}: needs-fix ({'; '.join(p['qa']['failures'])})")

    for b in manifest.get("blinks", []):
        g, vn = b["gender"], b.get("view", "bust")
        stats["blinks"] += 1
        check_box(b["box"], vn, f"{g} {vn} eyes-closed")
        check_file(b["src"], b["box"], vn, "overlay")
        for k, v in (b.get("when") or {}).items():
            if not known(g, k, v):
                err("id", f"{g} {vn} eyes-closed: unknown when {k}:{v}")

    # thumbnails: one per master look (THUMB_KEYS) and listed files exist at 288²
    for g in views.GENDERS:
        dep = manifest["masters"].get(g, {}).get("depicts", {})
        for k in B.THUMB_KEYS:
            if dep.get(k) not in (None, "none") and f"{k}:{dep[k]}" not in manifest["thumbs"].get(g, {}):
                err("thumb", f"{g} master look {k}:{dep[k]}: no thumbnail")
        for opt, t in manifest["thumbs"].get(g, {}).items():
            stats["thumbs"] += 1
            k, _, v = opt.partition(":")
            if not known(g, k, v):
                err("id", f"{g} thumbnail of unknown option {opt}")
            p = pub(t["src"])
            if not os.path.exists(p):
                err("thumb", f"missing thumbnail file {t['src']}")
                continue
            if img_size(p) != (manifest["thumbSize"], manifest["thumbSize"]):
                err("thumb", f"{t['src']} is {img_size(p)}, expected {manifest['thumbSize']}²")
            size = os.path.getsize(p)
            stats["bytes"]["thumb"] += size
            if size > budgets["thumb"]["thumb"]:
                err("budget", f"{t['src']} {size} B > {budgets['thumb']['thumb']} B (thumb)")

    # compat: rule ids known, asset rules, masters need no repair
    for k, vals in schema["ruleValues"].items():
        for v in vals:
            if not (known("m", k, v) or known("f", k, v)):
                err("id", f"compat rules name unknown {k}:{v}")
    for r in schema["rules"]:
        for p in manifest["parts"]:
            vn = p.get("view", "bust")
            if r["kind"] == "requiresBase" and p["key"] == r["key"] and p["value"].split("~")[0] in r["values"] and not p.get("base"):
                err("compat", f"{r['id']}: {p['gender']} {vn} {p['key']}:{p['value']} has no reduced base")
            if r["kind"] == "perBuild" and p["key"] in r["keys"] and vn in r["views"] and not p.get("build"):
                err("compat", f"{r['id']}: {p['gender']} {vn} {p['key']}:{p['value']} has no build")
    for g, reps in schema["masterRepairs"].items():
        for rp in reps:
            err("compat", f"{g} master look needs repair {rp}")

    # versioning: hashes match the bytes, nothing published outside the manifest
    files = manifest.get("files")
    if files is None:
        err("hash", "manifest has no `files` (rebuild with build_parts.py)")
    else:
        expected = B.published_files(manifest)
        stats["files"] = len(expected)
        for u in sorted(expected):
            p = os.path.join(root, expected[u])
            if u not in files:
                err("hash", f"{u} not in manifest files")
            elif os.path.exists(p) and B.file_hash(p) != files[u]:
                err("hash", f"{u} hash {files[u]} does not match its bytes (stale manifest)")
        for u in sorted(set(files) - set(expected)):
            err("hash", f"manifest files lists {u}, which is not published")
        if check_orphans:
            base = os.path.join(root, "public/avatar/raster")
            on_disk = {"/" + os.path.relpath(os.path.join(d, f), os.path.join(root, "public")) for d, _, fs in os.walk(base) for f in fs if f.endswith(".webp")}
            for u in sorted(on_disk - set(expected)):
                err("hash", f"orphan file {u} (not in the manifest)")
    return errors, warnings, stats


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=HERE)
    ap.add_argument("--strict-qa", action="store_true")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    manifest = B.read_manifest()
    if manifest is None:
        print("validate: cannot read", B.MANIFEST_TS, file=sys.stderr)
        return 1
    masters = views.load(a.config)
    thresholds = json.load(open(os.path.join(a.config, "qa_thresholds.json")))
    errors, warnings, stats = validate(manifest, masters, schema_dump(), thresholds, os.path.join(a.config, "reports"), strict_qa=a.strict_qa)
    if a.json:
        print(json.dumps({"errors": errors, "warnings": warnings, "stats": stats}, indent=2))
    else:
        for w in warnings:
            print("warning", w)
        for e in errors:
            print("ERROR", e)
        print(f"validate: {stats['parts']} parts, {stats['blinks']} overlays, {stats['thumbs']} thumbnails, {stats['files']} files "
              f"({stats['bytes']['full'] // 1024} KB full, {stats['bytes']['md'] // 1024} KB md, {stats['bytes']['thumb'] // 1024} KB thumbs): "
              f"{len(errors)} errors, {len(warnings)} warnings")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
