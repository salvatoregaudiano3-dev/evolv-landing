"""Masters and camera views (scripts/avatar/masters.json), shared by build_parts, qa, extract_layer and import_batch.

masters.json: { "m": { "depicts": {...}, "views": { "bust": V, "full": V? } }, "f": ... }
V = { "master": art path, "base": public path, "canvas": [w, h], "anchors": {name: [x, y]} }

`bust` is required for each gender; `full` (full-body master) is optional and accepted as soon as it is
added, provided it carries the full-body anchors below. Parts name their view in parts.json ("view", default
"bust"); every other value in the pipeline (canvas, anchors, md tier) follows from it.
"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
GENDERS = ("m", "f")
VIEWS = ("bust", "full")
DEFAULT_VIEW = "bust"
FACE_ANCHORS = ("eyeL", "eyeR", "top", "mouth", "chin", "earL", "earR", "neck")
# full body: the face anchors (same names, smaller face) + body landmarks, top → ground
BODY_ANCHORS = ("shoulderL", "shoulderR", "waist", "wristL", "wristR", "kneeL", "kneeR", "ankleL", "ankleR", "ground")
REQUIRED = {"bust": FACE_ANCHORS, "full": FACE_ANCHORS + BODY_ANCHORS}


class MastersError(ValueError):
    pass


def view_of(masters, g, view=None):
    """The view entry of gender g (default bust). Raises MastersError when the view has no master."""
    view = view or DEFAULT_VIEW
    v = masters.get(g, {}).get("views", {}).get(view)
    if v is None:
        raise MastersError(f"no {view} master for gender {g} in masters.json")
    return v


def part_view(p):
    return p.get("view", DEFAULT_VIEW)


def has_view(masters, g, view):
    return view in masters.get(g, {}).get("views", {})


def validate(masters):
    """Schema checks: required views and anchors, canvas a multiple of 4 (exact md tier), vertical order."""
    errs = []
    for g in GENDERS:
        if g not in masters:
            errs.append(f"{g}: missing")
            continue
        m = masters[g]
        if "depicts" not in m or "views" not in m:
            errs.append(f"{g}: needs depicts and views")
            continue
        if "bust" not in m["views"]:
            errs.append(f"{g}: the bust view is required")
        for name, v in m["views"].items():
            if name not in VIEWS:
                errs.append(f"{g}.{name}: unknown view (known: {', '.join(VIEWS)})")
                continue
            lacking = [k for k in ("master", "base", "canvas", "anchors") if k not in v]
            if lacking:
                errs.append(f"{g}.{name}: missing {', '.join(lacking)}")
                continue
            w, h = v["canvas"]
            if w % 4 or h % 4:
                errs.append(f"{g}.{name}: canvas {w}x{h} must be a multiple of 4 (md tier = x 0.75, exact)")
            o = v.get("origin")  # wide bust (bust_canvas.py): where the 1024 x 1536 head space sits on the canvas
            if o is not None and (len(o) != 2 or o[0] % 4 or o[1] % 4 or o[0] < 0 or o[1] < 0 or o[0] + 1024 > w or o[1] + 1536 > h):
                errs.append(f"{g}.{name}: origin {o} must be on the 4 px grid with the 1024x1536 head space inside the {w}x{h} canvas")
            a = v["anchors"]
            miss = [k for k in REQUIRED[name] if k not in a]
            if miss:
                errs.append(f"{g}.{name}: missing anchors {', '.join(miss)}")
                continue
            for k, (x, y) in a.items():
                if not (0 <= x < w and 0 <= y < h):
                    errs.append(f"{g}.{name}: anchor {k} {[x, y]} outside the canvas")
            chain = ["top", "eyeL", "mouth", "chin", "neck"] + (["waist", "kneeL", "ankleL", "ground"] if name == "full" else [])
            ys = [a[k][1] for k in chain]
            if any(y1 >= y2 for y1, y2 in zip(ys, ys[1:])):
                errs.append(f"{g}.{name}: anchors must go down in this order: {' < '.join(chain)}")
    if errs:
        raise MastersError("; ".join(errs))
    return masters


def load(config_dir=HERE):
    return validate(json.load(open(os.path.join(config_dir, "masters.json"))))
