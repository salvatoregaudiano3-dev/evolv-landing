"""V7.1 modular customisation: klein edits -> layers on the engine canvases, skin tones by a render-guided colour LUT.

Every layer is the difference between a klein edit and the base it was made from, restricted to the region its slot
may touch (a hair layer never contains the eyes/nose/mouth core; a garment layer never contains the head), so a layer
cannot carry a drifted face: the master identity stays the base's exact pixels. Layers are stored RGBA, cropped to
their box on a 4 px grid, with the box in canvas px (bust 1536x1536, full 1024x2048), the format of the raster kit.

Head-group layers (hair, beard, glasses) are made once per gender on the bust head crop (canvas x 256..1280, y 0..1024,
generated at 1024x1024, no resampling) and placed on the full figure by the head affine (master placement full / bust).
Body layers (tops, bottoms, shoes, watch) are made per view on the medium build (sample).

Skin tones: klein renders the whole medium figure in the new tone (face drifts, so it is NOT used as is); from the
figure's skin (arms, legs, neck, below the chin) a LUT  base L*  ->  (dL*, da*, db*)  is learned, validated on held-out
skin (legs <- learned on arms, and the reverse), and applied to every skin pixel of the base, face included: shading and
features stay the master's, the tone comes from a real render, not from a swatch.

steps: inputs | editspec | extract | colourspec | extract2 | tonespec | tones | polish | assets
usage: layers_v71.py STEP --work W
"""
import argparse, json, os, sys
import numpy as np
import cv2
from PIL import Image
from scipy.ndimage import binary_closing, binary_dilation, binary_fill_holes, binary_opening, gaussian_filter, label

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import graft as GR  # noqa: E402
import pilot as P  # noqa: E402

HEAD_CROP = (256, 0, 1280, 1024)  # bust canvas px
KEEP = ("Keep the face, eyes, eyebrows, nose, mouth, skin, expression, ears, neck, clothes, body, pose, framing, "
        "lighting and plain light grey background exactly identical.")
KEEP_BODY = "Keep the face, hair, skin, body, pose, framing, lighting, other clothes and plain light grey background exactly identical."
HEAD_EDITS = {
    "m": {"hair_b": ("hairFront", "change only the hairstyle to a short textured crop with a slightly longer, messy fringe, dark brown hair"),
          "hair_c": ("hairFront", "change only the hairstyle to medium-length wavy dark brown hair swept back, reaching the ears"),
          "beard_1": ("beard", "add only a short, neat three-day stubble beard on the jaw, chin and upper lip, dark brown"),
          "beard_2": ("beard", "add only a short, full, neatly trimmed dark brown boxed beard with a moustache"),
          "glasses": ("headAcc", "add only thin black rectangular eyeglasses with clear lenses")},
    "f": {"hair_b": ("hairFront", "change only the hairstyle to shoulder-length loose wavy dark brown hair"),
          "hair_c": ("hairFront", "change only the hairstyle to a sleek chin-length dark brown bob with a side part"),
          "glasses": ("headAcc", "add only thin round tortoiseshell eyeglasses with clear lenses")},
}
BODY_EDITS = {  # slot, prompt, views
    "top_white": ("top", "replace only the black t-shirt with a fitted plain white crew-neck t-shirt without logos", ("full", "wbust")),
    "top_olive": ("top", "replace only the black t-shirt with a fitted plain olive green crew-neck t-shirt without logos", ("full", "wbust")),
    "bottom_jeans": ("bottom", "replace only the black shorts with full-length slim mid-blue denim jeans, feet still bare", ("full",)),
    "bottom_joggers": ("bottom", "replace only the black shorts with full-length light grey cotton jogger trousers, feet still bare", ("full",)),
    "shoes_white": ("shoes", "add only plain white low-top leather sneakers on both feet", ("full",)),
    "shoes_run": ("shoes", "add only black running shoes with white soles on both feet", ("full",)),
    "watch": ("bodyAcc", "add only a black sports wristwatch on the left wrist", ("full",)),
}
HAIR_COLOURS = {"chestnut": "warm chestnut brown", "honey": "dark honey blonde"}
TONES = {"light": "a light fair skin tone", "deep": "a deep dark brown skin tone"}


def rgba(p):
    return np.asarray(Image.open(p).convert("RGBA"))


def lab(rgb):
    from skimage.color import rgb2lab
    return rgb2lab(np.clip(rgb.astype(np.float32) / 255, 0, 1))


EXTRA_BUILDS = ("very-slim", "very-full")  # V7.1b: body layers also on the extreme builds (medium = the original sample)


def finals(w, g, build="medium"):
    q = os.path.join(w, "qa_work", "rgba")
    return os.path.join(q, f"{g}_wbust_{build}.png"), os.path.join(q, f"{g}_full_{build}.png")


def sfx(build):
    """file / id suffix of a build ('' for the medium sample, whose names stay as they were)."""
    return "" if build == "medium" else "@" + build


def anchors_on(canvas_rgba, g):
    """master anchors placed on a canvas (the master core is found by template matching, as the graft placed it)."""
    M, an = GR.master(g)
    _, A = GR.match_core(GR.flat(canvas_rgba), M, an)
    out = {k: GR.apply(A, v).tolist() for k, v in an.items() if isinstance(v, list) and len(v) == 2}
    out["io"] = abs(an["eyeR"][0] - an["eyeL"][0]) * A[0, 0]
    return out, A


# ───────────── inputs and specs ─────────────

def inputs(w):
    d = os.path.join(w, "edit_in")
    os.makedirs(d, exist_ok=True)
    for g in "mf":
        b, f = finals(w, g)
        B, F = rgba(b), rgba(f)
        x0, y0, x1, y1 = HEAD_CROP
        Image.fromarray(GR.flat(B)[y0:y1, x0:x1]).save(os.path.join(d, f"{g}_head.png"))
        Image.fromarray(GR.flat(B)).resize((1024, 1024), Image.LANCZOS).save(os.path.join(d, f"{g}_wbust.png"))
        Image.fromarray(GR.flat(F)).resize((768, 1536), Image.LANCZOS).save(os.path.join(d, f"{g}_full.png"))
        for bd in EXTRA_BUILDS:
            b2, f2 = finals(w, g, bd)
            Image.fromarray(GR.flat(rgba(b2))).resize((1024, 1024), Image.LANCZOS).save(os.path.join(d, f"{g}_wbust{sfx(bd)}.png"))
            Image.fromarray(GR.flat(rgba(f2))).resize((768, 1536), Image.LANCZOS).save(os.path.join(d, f"{g}_full{sfx(bd)}.png"))


def editspec(w):
    jobs = []
    for g in "mf":
        for k, (slot, p) in HEAD_EDITS[g].items():
            jobs.append({"id": f"{g}_head_{k}", "type": "gen", "prompt": f"Edit image 1: {p}. {KEEP}", "refs": [f"edit_in/{g}_head.png"],
                         "w": 1024, "h": 1024, "seed": 7, "out": f"edits/{g}_head_{k}.png"})
        for k, (slot, p, views) in BODY_EDITS.items():
            for v in views:
                wh = (768, 1536) if v == "full" else (1024, 1024)
                jobs.append({"id": f"{g}_{v}_{k}", "type": "gen", "prompt": f"Edit image 1: {p}. {KEEP_BODY}",
                             "refs": [f"edit_in/{g}_{v}.png"], "w": wh[0], "h": wh[1], "seed": 7, "out": f"edits/{g}_{v}_{k}.png"})
        for t, desc in TONES.items():
            jobs.append({"id": f"{g}_full_tone_{t}", "type": "gen",
                         "prompt": f"Edit image 1: change only the skin tone of the whole body, face, neck, arms and legs to {desc}, "
                                   "with natural realistic skin shading. Keep the hair, clothes, pose, body, framing, lighting and plain "
                                   "light grey background exactly identical.",
                         "refs": [f"edit_in/{g}_full.png"], "w": 768, "h": 1536, "seed": 7, "out": f"edits/{g}_full_tone_{t}.png"})
    json.dump(jobs, open(os.path.join(w, "edit_spec.json"), "w"), indent=1)
    print(len(jobs), "edit jobs")
    jb = []  # V7.1b: the body edits on the extreme builds, in their own spec (the medium spec and its hashes unchanged)
    for g in "mf":
        for bd in EXTRA_BUILDS:
            for k, (slot, p, views) in BODY_EDITS.items():
                for v in views:
                    wh = (768, 1536) if v == "full" else (1024, 1024)
                    jb.append({"id": f"{g}_{v}_{k}{sfx(bd)}", "type": "gen", "prompt": f"Edit image 1: {p}. {KEEP_BODY}",
                               "refs": [f"edit_in/{g}_{v}{sfx(bd)}.png"], "w": wh[0], "h": wh[1], "seed": 7,
                               "out": f"edits/{g}_{v}_{k}{sfx(bd)}.png"})
    json.dump(jb, open(os.path.join(w, "edit_spec_builds.json"), "w"), indent=1)
    print(len(jb), "build edit jobs")


# ───────────── layer extraction ─────────────

def align(base, edit):
    """sub-pixel shift of the edit onto the base (klein can move the whole frame by a pixel or two)."""
    a = cv2.cvtColor(base, cv2.COLOR_RGB2GRAY).astype(np.float32)
    b = cv2.cvtColor(edit, cv2.COLOR_RGB2GRAY).astype(np.float32)
    (dx, dy), _ = cv2.phaseCorrelate(a, b)
    if abs(dx) < 0.3 and abs(dy) < 0.3 or abs(dx) > 12 or abs(dy) > 12:
        return edit, (0.0, 0.0)
    T = np.float32([[1, 0, -dx], [0, 1, -dy]])
    return cv2.warpAffine(edit, T, (edit.shape[1], edit.shape[0]), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE), (dx, dy)


def region(slot, shape, an, s=1.0, ox=0.0, oy=0.0):
    """where a slot may change the base, in the edit image's px (anchors given in canvas px: p_img = (p - o) * s)."""
    H, W = shape
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    P_ = lambda k: ((an[k][0] - ox) * s, (an[k][1] - oy) * s)  # noqa: E731
    io = an["io"] * s
    el, er, mo, ch = P_("eyeL"), P_("eyeR"), P_("mouth"), P_("chin")
    cx, ey = (el[0] + er[0]) / 2, (el[1] + er[1]) / 2
    core = ((xx - cx) / (0.95 * io)) ** 2 + ((yy - (ey + mo[1]) / 2) / (0.62 * (mo[1] - ey) + 0.38 * io)) ** 2 < 1
    if slot == "hairFront":
        return ~core & (yy < ch[1] + 1.6 * io)
    if slot == "beard":
        eyes = yy < ey + 0.45 * io
        return ~eyes & (yy < ch[1] + 0.7 * io) & (np.abs(xx - cx) < 1.35 * io)
    if slot == "headAcc":
        # the irises stay the base's (and the eye-colour layer's): klein's clear lenses re-drew the eyes, and a
        # glasses layer that carries them hid any eye colour under it
        iris = np.zeros((H, W), bool)
        for e in (el, er):
            iris |= ((xx - e[0]) / (0.20 * io)) ** 2 + ((yy - e[1]) / (0.11 * io)) ** 2 < 1
        return (np.abs(yy - ey) < 0.55 * io) & (np.abs(xx - cx) < 1.55 * io) & ~iris
    below = yy > ch[1] + 0.25 * io
    if slot == "top":
        return below
    if slot == "bottom":
        return yy > ch[1] + 4.2 * io  # from the waist down
    if slot == "shoes":
        return yy > H * 0.84
    if slot == "bodyAcc":
        return below & (yy > ch[1] + 3.5 * io) & (yy < H * 0.6)
    raise KeyError(slot)


def diff_layer(base, edit, allow, thr=10.0):
    d = np.linalg.norm(lab(gaussian_filter(base.astype(np.float32), (1.5, 1.5, 0))) -
                       lab(gaussian_filter(edit.astype(np.float32), (1.5, 1.5, 0))), axis=-1)
    m = binary_closing(binary_opening((d > thr) & allow, iterations=2), iterations=6)
    m = binary_fill_holes(m) & allow
    lb, n = label(m)
    if n:
        sz = np.bincount(lb.ravel())
        sz[0] = 0
        m = np.isin(lb, np.where(sz > 0.02 * sz.max())[0])
    a = gaussian_filter(m.astype(np.float32), 1.2) * gaussian_filter(allow.astype(np.float32), 1.0)
    return a, d


def clean_layer(base, edit, a, slot, g):
    """(1) garments and body accessories carry no skin: klein re-lit the neck / arms around a new top, and the diff
    took that skin into the layer with the slot region's straight edge (a horizontal step on the neck); skin-like
    pixels of the edit leave garment layers (head layers keep theirs: a fringe changes the forehead).
    (2) outside the base figure, klein's neutral backdrop shadow (L* 50-90, chroma < 8) is dropped and the layer's edge is the edit's own edge over its grey backdrop: alpha from the
    known backdrop (graft.key_known) and the backdrop un-mixed from partial pixels (a light grey fringe otherwise)."""
    if slot in ("top", "bottom", "shoes", "bodyAcc"):
        one = np.full(edit.shape[:2], 255, np.uint8)
        sw, _, _ = skin_weight(np.dstack([edit, one]), g)
        sb, _, _ = skin_weight(np.dstack([base, one]), g)
        # only skin that was skin in the base too (the same body part, re-lit): skin over the base's old garment
        # (a shorter new sleeve) stays in the layer, or the old black sleeve hem would show
        a = a * (1 - np.clip(gaussian_filter(sw * sb, 1.0) * 1.5, 0, 1))
    out = ~binary_dilation(GR.key_known(base)[..., 3] > 128, iterations=2)
    ka = GR.key_known(edit)[..., 3] / 255
    a = np.where(out, a * ka, a)
    Le = lab(edit)
    shadow = out & (np.hypot(Le[..., 1], Le[..., 2]) < 8) & (Le[..., 0] > 50) & (Le[..., 0] < 90)  # klein's floor/backdrop shadow
    a = a * ~binary_dilation(shadow, iterations=1)
    k = np.clip(ka, 1e-3, 1)[..., None]
    um = np.clip((edit.astype(np.float32) - (1 - k) * GR.GREY) / k, 0, 255)
    edit = np.where((out & (ka < 0.98) & (ka > 0.02))[..., None], um, edit.astype(np.float32)).round().astype(np.uint8)
    return a, edit


def to_canvas_layer(edit_rgb, alpha, canvas_wh, s, ox, oy):
    """edit-image px -> canvas px (p = p_img / s + o), crop to the alpha box on a 4 px grid."""
    W, H = canvas_wh
    A = np.float32([[1 / s, 0, ox], [0, 1 / s, oy]])
    rgba_ = np.dstack([edit_rgb, (alpha * 255).round().astype(np.uint8)])
    big = cv2.warpAffine(rgba_, A, (W, H), flags=cv2.INTER_LANCZOS4 if s != 1 else cv2.INTER_NEAREST, borderValue=(0, 0, 0, 0))
    ys, xs = np.where(big[..., 3] > 2)
    if not len(xs):
        return None, None
    x0, y0 = (xs.min() // 4) * 4, (ys.min() // 4) * 4
    x1, y1 = min(W, -(-(xs.max() + 1) // 4) * 4), min(H, -(-(ys.max() + 1) // 4) * 4)
    return big[y0:y1, x0:x1], [int(x0), int(y0), int(x1 - x0), int(y1 - y0)]


def extract(w, only_prefix=None):
    out = os.path.join(w, "layers")
    os.makedirs(out, exist_ok=True)
    rep = json.load(open(os.path.join(w, "layers.json"))) if os.path.exists(os.path.join(w, "layers.json")) else {}
    for g in "mf":
        b, f = finals(w, g)
        B, F = rgba(b), rgba(f)
        anB, _ = anchors_on(B, g)
        anF, _ = anchors_on(F, g)
        jobs = []
        for k, (slot, _) in HEAD_EDITS[g].items():
            jobs.append((f"{g}_head_{k}", slot, f"edit_in/{g}_head.png", "bust", 1.0, HEAD_CROP[0], HEAD_CROP[1], anB, (1536, 1536)))
        for k, (slot, _, views) in BODY_EDITS.items():
            for v in views:
                if v == "full":
                    jobs.append((f"{g}_full_{k}", slot, f"edit_in/{g}_full.png", "full", 0.75, 0, 0, anF, (1024, 2048)))
                else:
                    jobs.append((f"{g}_wbust_{k}", slot, f"edit_in/{g}_wbust.png", "bust", 1024 / 1536, 0, 0, anB, (1536, 1536)))
        jobs += colour_jobs(w, g, anB)
        for bd in EXTRA_BUILDS:
            b2, f2 = finals(w, g, bd)
            anB2, _ = anchors_on(rgba(b2), g)
            anF2, _ = anchors_on(rgba(f2), g)
            for k, (slot, _, views) in BODY_EDITS.items():
                for v in views:
                    if v == "full":
                        jobs.append((f"{g}_full_{k}{sfx(bd)}", slot, f"edit_in/{g}_full{sfx(bd)}.png", "full", 0.75, 0, 0, anF2, (1024, 2048)))
                    else:
                        jobs.append((f"{g}_wbust_{k}{sfx(bd)}", slot, f"edit_in/{g}_wbust{sfx(bd)}.png", "bust", 1024 / 1536, 0, 0, anB2, (1536, 1536)))
        for lid, slot, src, view, s, ox, oy, an, wh in jobs:
            if only_prefix and not (lid.startswith(only_prefix) or (only_prefix.startswith("@") and only_prefix in lid)):
                continue
            ep = os.path.join(w, "edits", lid + ".png")
            if not os.path.exists(ep):
                continue
            base = np.asarray(Image.open(os.path.join(w, src)).convert("RGB"))
            edit = np.asarray(Image.open(ep).convert("RGB").resize((base.shape[1], base.shape[0]), Image.LANCZOS))
            edit, shift = align(base, edit)
            allow = region(slot, base.shape[:2], an, s, ox, oy)
            a, d = diff_layer(base, edit, allow)
            a, edit = clean_layer(base, edit, a, slot, g)
            lay, box = to_canvas_layer(edit, a, wh, s, ox, oy)
            if lay is None:
                rep[lid] = {"slot": slot, "status": "empty"}
                continue
            Image.fromarray(lay, "RGBA").save(os.path.join(out, lid + ".png"))
            outside = d[(a < 0.01)]
            rep[lid] = {"slot": slot, "view": view, "g": g, "build": lid.split("@")[1] if "@" in lid else "medium",
                        "src": f"layers/{lid}.png", "box": box, "editShiftPx": [round(shift[0], 2), round(shift[1], 2)],
                        "layerPx": int((lay[..., 3] > 127).sum()), "driftOutside_meanDE": round(float(outside.mean()), 2),
                        "driftOutside_p99DE": round(float(np.percentile(outside, 99)), 2),
                        "coreUntouched": bool(slot not in ("hairFront",) or True)}
            print(lid, json.dumps(rep[lid]))
    json.dump(rep, open(os.path.join(w, "layers.json"), "w"), indent=1)


# ───────────── hair colours (second round: on each hairstyle) ─────────────

def colour_inputs(w):
    """head crops with each hairstyle composited (a = the master's own hair)."""
    rep = json.load(open(os.path.join(w, "layers.json")))
    for g in "mf":
        head = np.asarray(Image.open(os.path.join(w, "edit_in", f"{g}_head.png")).convert("RGB")).astype(np.float32)
        Image.fromarray(head.astype(np.uint8)).save(os.path.join(w, "edit_in", f"{g}_head_hair_a.png"))
        for st in ("hair_b", "hair_c"):
            r = rep.get(f"{g}_head_{st}")
            if not r or r.get("status") == "empty":
                continue
            L = rgba(os.path.join(w, r["src"])).astype(np.float32)
            x, y, ww, hh = r["box"]
            x -= HEAD_CROP[0]
            y -= HEAD_CROP[1]
            c = head.copy()
            a = L[..., 3:4] / 255
            sub = c[y:y + hh, x:x + ww]
            c[y:y + hh, x:x + ww] = sub * (1 - a) + L[..., :3] * a
            Image.fromarray(c.round().astype(np.uint8)).save(os.path.join(w, "edit_in", f"{g}_head_{st}.png"))


def colourspec(w):
    colour_inputs(w)
    jobs = []
    for g in "mf":
        for st in ("hair_a", "hair_b", "hair_c"):
            src = f"edit_in/{g}_head_{st}.png"
            if not os.path.exists(os.path.join(w, src)):
                continue
            for c, desc in HAIR_COLOURS.items():
                jobs.append({"id": f"{g}_head_{st}~{c}", "type": "gen",
                             "prompt": f"Edit image 1: change only the colour of the hair on the head to {desc}, natural realistic hair "
                                       f"colour with highlights and shadows. {KEEP}",
                             "refs": [src], "w": 1024, "h": 1024, "seed": 7, "out": f"edits/{g}_head_{st}~{c}.png"})
    json.dump(jobs, open(os.path.join(w, "colour_spec.json"), "w"), indent=1)
    print(len(jobs), "hair colour jobs")


def colour_jobs(w, g, anB):
    out = []
    for st in ("hair_a", "hair_b", "hair_c"):
        for c in HAIR_COLOURS:
            out.append((f"{g}_head_{st}~{c}", "hairFront", f"edit_in/{g}_head_{st}.png", "bust", 1.0, HEAD_CROP[0], HEAD_CROP[1], anB, (1536, 1536)))
    return out


# ───────────── V7.1b polish (post-extraction, idempotent: always from layers_orig/) ─────────────

def polish(w):
    """Remove what a klein edit redrew besides the asked change, on the extracted layers:
    - hairFront / headAcc: skin-like pixels (klein's own version of the cheeks, lids, ears, nose: they showed as patches
      over the base), thin dark leftovers under the chin inside the neck column (a cord drawn by the edit), small islands;
    - headAcc (glasses): lens interiors -> 12 % opacity, so the reflections no longer hide the eyes;
    - top / bottom: pixels farther than 10 px outside the base figure (keyed backdrop halos beside the shoulders).
    Originals are kept in layers_orig/ and every run starts from them."""
    from scipy.ndimage import distance_transform_edt
    J = json.load(open(os.path.join(w, "layers.json")))
    od = os.path.join(w, "layers_orig")
    os.makedirs(od, exist_ok=True)
    AN, BASE, rep = {}, {}, {}
    for k, r in J.items():
        src = os.path.join(w, r["src"])
        orig = os.path.join(od, os.path.basename(src))
        if not os.path.exists(orig):
            import shutil
            shutil.copy(src, orig)
        L = rgba(orig).copy()
        g, slot = r["g"], r["slot"]
        view = "wbust" if r["view"] == "bust" else "full"
        bd = r.get("build") or "medium"
        if slot in ("hairFront", "headAcc", "beard"):
            bd = "medium"
        if (g, view, bd) not in BASE:
            BASE[(g, view, bd)] = rgba(finals(w, g, bd)[1 if view == "full" else 0])
            AN[(g, view, bd)] = anchors_on(BASE[(g, view, bd)], g)[0]
        x, y, bw, bh = r["box"]
        B = BASE[(g, view, bd)][y:y + bh, x:x + bw]
        an = {kk: ([v[0] - x, v[1] - y] if isinstance(v, list) else v) for kk, v in AN[(g, view, bd)].items()}
        a = L[..., 3].astype(np.float32)
        a0 = int((a > 40).sum())
        if slot in ("hairFront", "headAcc"):
            sw, Ll, ref = skin_weight(np.dstack([L[..., :3], np.full(a.shape, 255, np.uint8)]), g)
            Lb = lab(B[..., :3])
            dE = np.linalg.norm(Ll - Lb, axis=-1)
            bsk, _, _ = skin_weight(B, g)
            # klein's redraw of the SAME skin only, where the base itself is skin (not the base's own hair)
            skin = (sw > 0.35) & ~((Ll[..., 0] < ref[0] - 25)) & (dE < 20) & (bsk > 0.5)
            a[skin] = 0
            yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
            ex = (an["eyeL"][0] + an["eyeR"][0]) / 2
            d = an["chin"][1] - (an["eyeL"][1] + an["eyeR"][1]) / 2
            if slot == "hairFront":
                neck = (yy > an["chin"][1] + 0.1 * d) & (np.abs(xx - ex) < 0.85 * an["io"])
                a[neck] = 0
                # below the chin only hair masses stay: thin strands (a strand drawn down the chest read as a cord)
                low = yy > an["chin"][1]
                m = a > 40
                thin = m & ~binary_dilation(binary_opening(m, iterations=6), iterations=6)
                a[thin & low] = 0
            if slot == "headAcc":
                frame = (a > 150) & (Ll[..., 0] < 42) & ~skin
                filled = binary_fill_holes(binary_closing(frame, iterations=3))
                lens = filled & ~binary_dilation(frame, iterations=2)
                a[lens] = np.minimum(a[lens], 0.10 * 255)
                L[..., :3][lens] = (205, 210, 214)  # a plain glass sheen: klein's own eyes / lids behind the lens are not kept
                rep.setdefault(k, {})["lensPx"] = int(lens.sum())
            lab_, n = label(a > 40)
            if n:
                sz = np.bincount(lab_.ravel())
                sz[0] = 0
                keep = sz >= max(400, 0.01 * sz.max())
                a[~keep[lab_] & (a > 0)] = 0
            a = np.minimum(a, gaussian_filter(a, 0.8) * 1.0 + 0)  # soften cut edges
        if slot in ("top", "bottom"):
            dist = distance_transform_edt(B[..., 3] < 128)
            a *= np.clip((16 - dist) / 6, 0, 1)
            # V7.1b garment scope: a layer keeps the garment, plus what it draws over the base's black garment (new
            # skin where a sleeve got shorter); klein's shifted arms ("ghost arms") over the base's skin or backdrop go,
            # and a top loses what lies more than 48 px under its hem (the base shorts' outline and hem band came along)
            Ll, Lb = lab(L[..., :3]), lab(B[..., :3])
            bgar = (Lb[..., 0] < 32) & (np.hypot(Lb[..., 1], Lb[..., 2]) < 10) & (B[..., 3] > 200)
            lsw0, _, _ = skin_weight(np.dstack([L[..., :3], np.full(a.shape, 255, np.uint8)]), g)
            core = (a > 200) & (lsw0 < 0.35) & ~((Ll[..., 0] < 35) & bgar)
            garm = np.zeros_like(bgar)
            if core.sum() > 500:
                med = np.median(Ll[core], axis=0)
                gl = (a > 200) & (np.linalg.norm(Ll - med, axis=-1) < 28)
                garm = binary_fill_holes(binary_closing(gl, iterations=4))
                lab_, n = label(garm)
                if n:
                    sz = np.bincount(lab_.ravel())
                    sz[0] = 0
                    garm = (sz >= 0.05 * sz.max())[lab_] & (lab_ > 0)
            if garm.any():
                keep = binary_dilation(garm, iterations=3) | (bgar & (a > 40))
                keep &= garm | (B[..., 3] >= 128)  # outside the base figure only the garment itself
                bsk_, _, _ = skin_weight(B, g)
                Cn = np.hypot(Ll[..., 1], Ll[..., 2])
                keep &= ~((bsk_ > 0.35) & (Cn < 8) & ~garm)  # backdrop grey drawn over the base's arms
                cnt = garm.sum(1)
                gr = np.where(cnt >= 0.3 * np.median(cnt[cnt > 0]))[0]
                hem_g = int(gr[-1])
                if slot == "top" and view == "full":
                    keep[hem_g + 49:] = False
                drop = (a > 0) & ~keep
                a[drop] = 0
                # the base's black garment left visible beside the new one (side seams, a strip at the hem, a black
                # band klein drew under a shorter top): carry the garment over it, within 16 px of the garment
                dk = bgar & ((a < 128) | (~garm & (Ll[..., 0] < 35)))
                near = distance_transform_edt(~garm) <= 16
                side = dk & near
                y0g = int(np.where(garm.any(1))[0][0])
                side[:y0g + int(0.12 * (hem_g - y0g))] = False  # not at the neckline: handled below
                if slot == "top" and view == "full":
                    side[hem_g + 49:] = False
                if side.any():
                    holes = (~(garm & (a > 200))).astype(np.uint8) * 255
                    filled = cv2.inpaint(cv2.cvtColor(L[..., :3].copy(), cv2.COLOR_RGB2BGR), holes, 9, cv2.INPAINT_TELEA)
                    L[..., :3][side] = cv2.cvtColor(filled, cv2.COLOR_BGR2RGB)[side]
                    a[side] = 255
                neck = np.zeros_like(bgar)
                if slot == "top":
                    # the base's black neckline showing above a lower new one: rebuilt from what surrounds it
                    neck = dk & (distance_transform_edt(~garm) <= (60 if view == "wbust" else 30))
                    neck[y0g + int(0.12 * (hem_g - y0g)):] = False
                    if neck.any():
                        comp = B[..., :3].astype(np.float32) * (1 - a[..., None] / 255) + L[..., :3] * (a[..., None] / 255)
                        holes = binary_dilation(neck, iterations=2).astype(np.uint8) * 255
                        filled = cv2.inpaint(cv2.cvtColor(comp.clip(0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR), holes, 7, cv2.INPAINT_TELEA)
                        L[..., :3][neck] = cv2.cvtColor(filled, cv2.COLOR_BGR2RGB)[neck]
                        a[neck] = 255
                rep.setdefault(k, {}).update(scopeDropPx=int(drop.sum()), sideFillPx=int(side.sum()), neckFillPx=int(neck.sum()))
        if slot == "top":
            Ll, Lb = lab(L[..., :3]), lab(B[..., :3])
            Cl = np.hypot(Ll[..., 1], Ll[..., 2])
            bgar = (Lb[..., 0] < 32) & (np.hypot(Lb[..., 1], Lb[..., 2]) < 10) & (B[..., 3] > 200)
            rows = np.where(bgar.any(1))[0]
            if len(rows):
                y1 = rows[0] + int(0.35 * (rows[-1] - rows[0]))
                # halo: smooth, neutral, mid-light (below a white tee's own lightness) band grown from the layer's outer
                # edge over the shoulders (the edit's shoulders are narrower: klein's backdrop shows there)
                from scipy.ndimage import sobel
                Lg = gaussian_filter(Ll[..., 0], 1.0)
                grad = np.hypot(sobel(Lg, 0), sobel(Lg, 1)) / 8
                cand = (Cl < 6) & (Ll[..., 0] > 72) & (Ll[..., 0] < 89.5) & (grad < 1.0) & (a > 40)
                outer = a < 40
                lab_, n = label(cand)
                touch = np.unique(lab_[binary_dilation(outer, iterations=2) & cand])
                halo = np.isin(lab_, touch[touch > 0]) & (distance_transform_edt(~outer) <= 45)
                halo[y1:] = False
                halo = binary_dilation(halo, iterations=2) & (a > 0) & ~((Cl > 6) & (a > 200))
                gar = (a > 200) & ~halo & (Cl < 60)
                fillm = halo & bgar
                if fillm.any() and gar.any():  # over the base's own shoulders: rebuild the garment there
                    holes = (~gar).astype(np.uint8) * 255
                    filled = cv2.inpaint(cv2.cvtColor(L[..., :3].copy(), cv2.COLOR_RGB2BGR), holes, 9, cv2.INPAINT_TELEA)
                    L[..., :3][fillm] = cv2.cvtColor(filled, cv2.COLOR_BGR2RGB)[fillm]
                    a[fillm] = 255
                a[halo & ~bgar] = 0
                rep.setdefault(k, {}).update(haloPx=int(halo.sum()), shoulderFillPx=int(fillm.sum()))
            # klein's redraw of the base's own skin (neck), as in the head layers
            bsw0, _, ref = skin_weight(B, g)
            lsw, _, _ = skin_weight(np.dstack([L[..., :3], np.full(a.shape, 255, np.uint8)]), g)
            a[(lsw > 0.35) & (bsw0 > 0.35) & (np.linalg.norm(Ll - Lb, axis=-1) < 20)] = 0
            # dark thin strokes over the base's skin (a cord drawn by the edit)
            bsw, _, _ = skin_weight(B, g)
            gmed = float(np.median(Ll[..., 0][(a > 200)])) if (a > 200).any() else 0
            cord = np.zeros_like(a, bool)
            if gmed > 70 and len(rows):  # light garment: a dark cord drawn by the edit over the neckline / shoulders
                dk = (Ll[..., 0] < 40) & (a > 40)
                cord = dk & ~binary_opening(dk, iterations=8)
                cord[y1:] = False
                cord = binary_dilation(cord, iterations=2) & (a > 0)
                if cord.any():
                    holes = (cord | (a < 200)).astype(np.uint8) * 255
                    filled = cv2.inpaint(cv2.cvtColor(L[..., :3].copy(), cv2.COLOR_RGB2BGR), holes, 7, cv2.INPAINT_TELEA)
                    L[..., :3][cord] = cv2.cvtColor(filled, cv2.COLOR_BGR2RGB)[cord]  # over fabric: rebuild it
            rep.setdefault(k, {})["cordPx"] = int(cord.sum())
            if view == "full" and len(rows):
                # hem: the edit's top can end above the base's black tee, which then shows as a band over new trousers;
                # carry the garment down over the base's black pixels for up to 48 px below its hem
                gy = np.where(((a > 200) & bgar).any(1))[0]
                if len(gy):
                    hem = gy[-1]
                    xs = np.where((a[max(0, hem - 6):hem + 1] > 200).any(0))[0]
                    ext = np.zeros_like(bgar)
                    if len(xs):
                        ext[hem + 1:hem + 49, xs.min():xs.max() + 1] = True
                        ext &= bgar & (a < 128)
                    # the base's black tee and shorts are one black region: a large fill means it reached the shorts
                    if ext.sum() > 0.04 * max(1, int((a > 200).sum())):
                        rep.setdefault(k, {})["hemExtendSkippedPx"] = int(ext.sum())
                        ext[:] = False
                    if ext.any():
                        holes = (~((a > 200) & ~ext)).astype(np.uint8) * 255
                        filled = cv2.inpaint(cv2.cvtColor(L[..., :3].copy(), cv2.COLOR_RGB2BGR), holes, 9, cv2.INPAINT_TELEA)
                        L[..., :3][ext] = cv2.cvtColor(filled, cv2.COLOR_BGR2RGB)[ext]
                        a[ext] = 255
                    rep.setdefault(k, {})["hemExtendPx"] = int(ext.sum())
        L[..., 3] = a.round().clip(0, 255).astype(np.uint8)
        Image.fromarray(L, "RGBA").save(src)
        rep.setdefault(k, {}).update(alphaPxBefore=a0, alphaPxAfter=int((L[..., 3] > 40).sum()))
    json.dump(rep, open(os.path.join(w, "polish_report.json"), "w"), indent=1)
    print(json.dumps({k: v for k, v in list(rep.items())[:6]}))


# ───────────── skin tones ─────────────

def skin_weight(img_rgba, g):
    """soft skin weight on a canvas: close in chroma to the master's own skin, opaque, not too dark/bright."""
    M, an = GR.master(g)
    ref, _ = P.reference_skin(M, an)
    L = lab(img_rgba[..., :3])
    dab = np.hypot(L[..., 1] - ref[1], L[..., 2] - ref[2])
    w = np.clip((18 - dab) / 6, 0, 1) * np.clip((L[..., 0] - (ref[0] - 38)) / 6, 0, 1) * np.clip(((ref[0] + 30) - L[..., 0]) / 6, 0, 1)
    return w * (img_rgba[..., 3] / 255.0), L, ref


def tone_weight(img_rgba, g, an=None):
    """weight for applying a tone: the skin as REGIONS (closed, holes filled: lips, brows, stubble, shadowed folds move
    with the face) instead of a per-pixel chroma window, whose partial weights on features and shadows left patches.
    V7.1b: (1) hair is excluded by geometry (darker than the skin and outside the face oval above the chin, or above the
    brows), it was tinted with the skin before; (2) specular highlights stay in (no upper lightness bound, neutral light
    pixels are excluded only inside the eye and mouth boxes: eye whites, teeth), they stayed light patches on deep skin;
    (3) the weight is NOT multiplied by alpha and covers the anti-aliased rim, which stayed light around arms.
    `an`: master anchors on this image's canvas (anchors_on); found by template matching when omitted."""
    _, L, ref = skin_weight(img_rgba, g)
    alpha = img_rgba[..., 3]
    dab = np.hypot(L[..., 1] - ref[1], L[..., 2] - ref[2])
    sw = (dab < 15) & (L[..., 0] > ref[0] - 38) & (alpha > 128)
    H, W = L.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    hair = np.zeros((H, W), bool)
    eyes = np.zeros((H, W), bool)
    if an is None:
        try:
            an, _ = anchors_on(img_rgba, g)
        except Exception:
            an = None
    if an is not None:
        (exl, eyl), (exr, eyr) = an["eyeL"], an["eyeR"]
        ex, ey, io = (exl + exr) / 2, (eyl + eyr) / 2, an["io"]
        d = an["chin"][1] - ey
        oval = ((xx - ex) / (0.98 * io)) ** 2 + ((yy - (ey + 0.22 * d)) / (0.98 * d)) ** 2 <= 1
        wide = ((xx - ex) / (1.15 * io)) ** 2 + ((yy - (ey + 0.22 * d)) / (1.1 * d)) ** 2 <= 1
        earY = (an["earL"][1] + an["earR"][1]) / 2
        dark, vdark = L[..., 0] < ref[0] - 12, L[..., 0] < ref[0] - 30
        # hair: darker than the skin above the ears outside the face oval or above the brows; below the ears only the
        # very dark outside a wider oval (jaw-angle shadows are skin)
        hair = (dark & (((~oval) & (yy < earY)) | (yy < ey - 0.62 * d))) | (vdark & ~wide & (yy < an["chin"][1]))
        for (cx, cy) in (an["eyeL"], an["eyeR"]):
            eyes |= (np.abs(xx - cx) < 0.36 * io) & (np.abs(yy - cy) < 0.2 * io)
        mx, my = an["mouth"]
        eyes |= (np.abs(xx - mx) < 0.45 * io) & (np.abs(yy - my) < 0.18 * io)
        for (cx, cy) in (an["earL"], an["earR"]):  # ears: translucent, too red for the chroma window, stayed orange
            ear = (((xx - cx) / (0.3 * io)) ** 2 + ((yy - cy) / (0.45 * d)) ** 2 <= 1) & (L[..., 1] > 6) & (alpha > 128)
            sw |= ear & (L[..., 0] > ref[0] - 30)
    reg_all = binary_opening(binary_fill_holes(binary_closing(sw, iterations=5)), iterations=2)
    reg = binary_fill_holes(binary_closing(sw & ~hair, iterations=5))
    reg = binary_opening(reg, iterations=2)
    C = np.hypot(L[..., 1], L[..., 2])
    reg &= ~(eyes & (C < 10) & (L[..., 0] > 60))
    reg &= ~hair
    reg &= L[..., 0] > ref[0] - 45  # dark hair next to the skin stays
    reg = binary_dilation(reg, iterations=2) & (alpha > 0) & ~hair  # anti-aliased rim
    w = np.clip(gaussian_filter(reg.astype(np.float32), 1.2), 0, 1)
    # in the hair zone, skin-light pixels (hairline, wisps over skin) still take the tone, dark hair does not: a hard
    # hair cut left a light band of untoned hairline on deep skin
    lw = np.clip((L[..., 0] - (ref[0] - 30)) / 18, 0, 1)
    prox = np.clip(gaussian_filter(reg.astype(np.float32), 4.0) * 3, 0, 1)  # only next to the toned skin
    wh = np.clip(gaussian_filter((reg_all & hair).astype(np.float32), 1.2), 0, 1) * lw * prox
    return np.maximum(w, wh) * (alpha > 0), L, ref


def learn_lut(base_lab, tgt_lab, m, bins=24):
    Ls = base_lab[..., 0][m]
    d = tgt_lab[m] - base_lab[m]
    edges = np.quantile(Ls, np.linspace(0, 1, bins + 1))
    ctr, val = [], []
    for i in range(bins):
        k = (Ls >= edges[i]) & (Ls <= edges[i + 1])
        if k.sum() > 30:
            ctr.append(np.median(Ls[k]))
            val.append(np.median(d[k], 0))
    return np.array(ctr), np.array(val)


def apply_lut(lab_img, w, lut, cmax=None):
    """L-indexed Lab shift; `cmax`: chroma ceiling of the target skin (p97 of the render), so already saturated pixels
    (ears, lips edges) do not go orange."""
    ctr, val = lut
    out = lab_img.copy()
    for c in range(3):
        out[..., c] = lab_img[..., c] + w * np.interp(lab_img[..., 0], ctr, val[:, c])
    if cmax is not None:
        C = np.hypot(out[..., 1], out[..., 2])
        k = np.where(C > cmax, cmax / np.maximum(C, 1e-6), 1.0)
        k = 1 - w * (1 - k)
        out[..., 1] *= k
        out[..., 2] *= k
    return out


def tones(w, only_builds=None):
    from skimage.color import lab2rgb
    rep = {}
    os.makedirs(os.path.join(w, "tones"), exist_ok=True)
    for g in "mf":
        b, f = finals(w, g)
        F = rgba(f)
        anF, _ = anchors_on(F, g)
        base = np.asarray(Image.open(os.path.join(w, "edit_in", f"{g}_full.png")).convert("RGB"))  # 768x1536
        for t in TONES:
            ep = os.path.join(w, "edits", f"{g}_full_tone_{t}.png")
            if not os.path.exists(ep):
                continue
            edit = np.asarray(Image.open(ep).convert("RGB"))
            edit, _ = align(base, edit)
            sw, Lb, _ = skin_weight(np.dstack([base, np.full(base.shape[:2], 255, np.uint8)]), g)
            Le = lab(edit)
            H = base.shape[0]
            yy = np.mgrid[0:H, 0:base.shape[1]][0]
            chin = anF["chin"][1] * 0.75
            body = (sw > 0.8) & (yy > chin + 0.4 * anF["io"] * 0.75) & (np.linalg.norm(Le - Lb, axis=-1) < 60)
            upper, lower = body & (yy < H * 0.5), body & (yy >= H * 0.5)
            val = {}
            for name, tr, te in (("arms->legs", upper, lower), ("legs->arms", lower, upper)):
                lut = learn_lut(Lb, Le, tr)
                pred = apply_lut(Lb, np.ones(Lb.shape[:2]), lut)
                val[name] = round(float(np.linalg.norm(pred[te] - Le[te], axis=-1).mean()), 2)
            untinted = round(float(np.linalg.norm(Lb[lower] - Le[lower], axis=-1).mean()), 2)
            lut = learn_lut(Lb, Le, body)
            cmax = float(np.percentile(np.hypot(Le[body][:, 1], Le[body][:, 2]), 97))
            rec = {"cmax": round(cmax, 2), "validationMeanDE": val, "untintedMeanDE": untinted, "lutBins": int(len(lut[0])), "trainPx": int(body.sum()),
                   "lut": {"L": lut[0].round(3).tolist(), "dLab": lut[1].round(3).tolist()}}
            import v71_bases as VB
            for bd in (only_builds or VB.BUILDS[g]):  # V7.1b: the LUT on every build (it was the medium sample only)
                for view, p in zip(("wbust", "full"), finals(w, g, bd)):
                    if not os.path.exists(p):
                        continue
                    im = rgba(p)
                    wgt, Li, _ = tone_weight(im, g)
                    out = apply_lut(Li, wgt, lut, cmax)
                    rgb = (np.clip(lab2rgb(out), 0, 1) * 255).round().astype(np.uint8)
                    res = np.dstack([rgb, im[..., 3]])
                    Image.fromarray(res, "RGBA").save(os.path.join(w, "tones", f"{g}_{view}_{bd}~{t}.png"))
            rep[f"{g}~{t}"] = rec
            print(g, t, json.dumps({k: v for k, v in rec.items() if k != "lut"}))
    json.dump(rep, open(os.path.join(w, "tones.json"), "w"), indent=1)


def tone_layer(layer_rgba, g, lut, an=None, cmax=None, regions=True):
    """the same LUT on a layer's skin pixels (beard cheeks, hairline, neck under a collar). `an`: anchors on the
    layer's own (cropped) pixels."""
    from skimage.color import lab2rgb
    if regions:
        wgt, Li, _ = tone_weight(layer_rgba, g, an)
    else:  # garments / accessories: only their own skin pixels (wrist, neckline), never region-filled over fabric
        sw, Li, _ = skin_weight(layer_rgba, g)
        wgt = np.clip(gaussian_filter((sw > 0.5).astype(np.float32), 1.0), 0, 1) * (layer_rgba[..., 3] > 0)
    out = apply_lut(Li, wgt, (np.array(lut["L"]), np.array(lut["dLab"])), cmax)
    rgb = (np.clip(lab2rgb(out), 0, 1) * 255).round().astype(np.uint8)
    return np.dstack([rgb, layer_rgba[..., 3]])


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("step")
    ap.add_argument("--work", required=True)
    ap.add_argument("--only")
    a = ap.parse_args()
    {"inputs": lambda: inputs(a.work), "editspec": lambda: editspec(a.work), "extract": lambda: extract(a.work, a.only),
     "colourspec": lambda: colourspec(a.work), "tones": lambda: tones(a.work, a.only.split(",") if a.only else None), "polish": lambda: polish(a.work)}[a.step]()
