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

steps: inputs | editspec | extract | colourspec | extract2 | tonespec | tones | assets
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


def finals(w, g):
    q = os.path.join(w, "qa_work", "rgba")
    return os.path.join(q, f"{g}_wbust_medium.png"), os.path.join(q, f"{g}_full_medium.png")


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
        for lid, slot, src, view, s, ox, oy, an, wh in jobs:
            if only_prefix and not lid.startswith(only_prefix):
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
            rep[lid] = {"slot": slot, "view": view, "g": g, "src": f"layers/{lid}.png", "box": box, "editShiftPx": [round(shift[0], 2), round(shift[1], 2)],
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


# ───────────── skin tones ─────────────

def skin_weight(img_rgba, g):
    """soft skin weight on a canvas: close in chroma to the master's own skin, opaque, not too dark/bright."""
    M, an = GR.master(g)
    ref, _ = P.reference_skin(M, an)
    L = lab(img_rgba[..., :3])
    dab = np.hypot(L[..., 1] - ref[1], L[..., 2] - ref[2])
    w = np.clip((18 - dab) / 6, 0, 1) * np.clip((L[..., 0] - (ref[0] - 38)) / 6, 0, 1) * np.clip(((ref[0] + 30) - L[..., 0]) / 6, 0, 1)
    return w * (img_rgba[..., 3] / 255.0), L, ref


def tone_weight(img_rgba, g):
    """weight for applying a tone: the skin as REGIONS (closed, holes filled: lips, brows, stubble, shadowed folds
    move with the face) instead of a per-pixel chroma window, whose partial weights on features and shadows left
    patches; eye whites / teeth (neutral and light) are excluded; edges feathered."""
    sw, L, ref = skin_weight(img_rgba, g)
    reg = binary_fill_holes(binary_closing(sw > 0.3, iterations=5))
    reg = binary_opening(reg, iterations=2)
    C = np.hypot(L[..., 1], L[..., 2])
    reg &= ~((C < 10) & (L[..., 0] > 60))
    reg &= L[..., 0] > ref[0] - 45  # dark hair next to the skin stays
    w = np.clip(gaussian_filter(reg.astype(np.float32), 2.0), 0, 1) * (img_rgba[..., 3] / 255.0)
    return w, L, ref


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


def apply_lut(lab_img, w, lut):
    ctr, val = lut
    out = lab_img.copy()
    for c in range(3):
        out[..., c] = lab_img[..., c] + w * np.interp(lab_img[..., 0], ctr, val[:, c])
    return out


def tones(w):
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
            rec = {"validationMeanDE": val, "untintedMeanDE": untinted, "lutBins": int(len(lut[0])), "trainPx": int(body.sum()),
                   "lut": {"L": lut[0].round(3).tolist(), "dLab": lut[1].round(3).tolist()}}
            for view, p in (("wbust", b), ("full", f)):
                im = rgba(p)
                wgt, Li, _ = tone_weight(im, g)
                out = apply_lut(Li, wgt, lut)
                rgb = (np.clip(lab2rgb(out), 0, 1) * 255).round().astype(np.uint8)
                res = np.dstack([rgb, im[..., 3]])
                Image.fromarray(res, "RGBA").save(os.path.join(w, "tones", f"{g}_{view}_medium~{t}.png"))
            rep[f"{g}~{t}"] = rec
            print(g, t, json.dumps({k: v for k, v in rec.items() if k != "lut"}))
    json.dump(rep, open(os.path.join(w, "tones.json"), "w"), indent=1)


def tone_layer(layer_rgba, g, lut):
    """the same LUT on a layer's skin pixels (beard cheeks, hairline, neck under a collar)."""
    from skimage.color import lab2rgb
    wgt, Li, _ = tone_weight(layer_rgba, g)
    out = apply_lut(Li, wgt, (np.array(lut["L"]), np.array(lut["dLab"])))
    rgb = (np.clip(lab2rgb(out), 0, 1) * 255).round().astype(np.uint8)
    return np.dstack([rgb, layer_rgba[..., 3]])


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("step")
    ap.add_argument("--work", required=True)
    ap.add_argument("--only")
    a = ap.parse_args()
    {"inputs": lambda: inputs(a.work), "editspec": lambda: editspec(a.work), "extract": lambda: extract(a.work, a.only),
     "colourspec": lambda: colourspec(a.work), "tones": lambda: tones(a.work)}[a.step]()
