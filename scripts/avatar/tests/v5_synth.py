"""SYNTHETIC V5 lot for the tests: every image is derived from the approved masters by KNOWN transforms, in a
temporary repository root (never in the repository). It proves the code (registration, split, LUT, TPS, metrics,
verdict plumbing), never a hypothesis: the lot is marked art/avatar/v5/SYNTHETIC and v5_lab.py --promote refuses it.

- tone (`TONE`): a fixed Lab transform of the skin pixels (L* gain/offset, a*b* offsets);
- p02: the master shifted by a known (dx, dy) (the registration must undo it);
- bust bases: the torso below the neck stretched horizontally by the build factor (head untouched);
- full bases: a drawn figure (torso, arms, legs, black underwear) whose widths scale with the build factor, with
  the bust master pasted at a known similarity (the head graft must recover it);
- outfits: drawn tee / joggers / shoes over the full base (same build factor); bust tee: a drawn tee;
- hair: a drawn textured brown shape over the master; colours: a fixed Lab transform of the hair pixels.
"""
import json, os, shutil

import numpy as np
from PIL import Image, ImageDraw

AV = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(AV))
import colour as C  # noqa: E402
import v5 as V5  # noqa: E402

BUILD_F = {"very-slim": 0.9, "slim": 0.95, "medium": 1.0, "full": 1.05, "very-full": 1.1}
TONE = {"fair": (1.06, 2.0, -2.0, -4.0), "deep": (0.55, 0.0, 2.0, 1.0)}  # L* = g·L* + o, a* += da, b* += db
HAIR = {"platinum": (0.25, 62.0, -4.0, 6.0), "jet": (0.25, 3.0, -1.0, -1.0)}  # hair: L* = g·L* + o (σL kept ×g)
P02_SHIFT = (3, -2)
FULL_M = V5.sim(0.31, 0.8, 352.0, 96.0)  # bust px → full px of the pasted master (the head the graft must find)


def master(g):
    return np.asarray(Image.open(os.path.join(ROOT, f"art/avatar/masters/{g}_bust_master.webp")).convert("RGBA"))


def skin_mask(a):
    rgb = a[..., :3].astype(int)
    return (a[..., 3] >= 250) & (rgb[..., 0] > rgb[..., 1]) & (rgb[..., 1] > rgb[..., 2]) & (rgb[..., 0] - rgb[..., 2] > 25) & (rgb[..., 0] > 90)


def lab_transform(a, mask, t):
    g_, o, da, db = t
    out = a.copy()
    lab = C.rgb_to_lab(a[..., :3][mask].astype(np.float64))
    lab[:, 0] = lab[:, 0] * g_ + o
    lab[:, 1] += da
    lab[:, 2] += db
    rgb, _ = C.lab_to_rgb_gamut(lab)
    out[..., :3][mask] = np.round(rgb).astype(np.uint8)
    return out


def tone(a, name):
    return lab_transform(a, skin_mask(a), TONE[name])


def shift(a, dx, dy):
    out = np.zeros_like(a)
    h, w = a.shape[:2]
    out[max(0, dy) : h + min(0, dy), max(0, dx) : w + min(0, dx)] = a[max(0, -dy) : h + min(0, -dy), max(0, -dx) : w + min(0, -dx)]
    return out


def bust_build(a, anc, f):
    """Torso below the neck stretched horizontally by f about the centre (ramp from the chin to the neck)."""
    h, w = a.shape[:2]
    cx = anc["neck"][0]
    y0, y1 = anc["chin"][1] + 40, anc["neck"][1]
    ys = np.arange(h, dtype=np.float64)
    k = 1 + (f - 1) * np.clip((ys - y0) / (y1 - y0), 0, 1)
    X, Y = np.meshgrid(np.arange(w, dtype=np.float64), ys)
    Xs = cx + (X - cx) / k[:, None]
    import warp as W
    return W.sample_rgba(a, Xs, Y)


def draw_figure(f, skin, size=(1024, 2048), outfit=False):
    im = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    cx = 512
    sh, hip, waist = 150 * f, 120 * f, 105 * f
    arm = 34 * f
    leg = 52 * f
    skin = tuple(int(v) for v in skin) + (255,)
    torso = [(cx - sh, 560), (cx + sh, 560), (cx + waist, 800), (cx + hip, 1010), (cx - hip, 1010), (cx - waist, 800)]
    d.polygon(torso, fill=skin)
    for s in (-1, 1):
        x = cx + s * (sh + arm * 0.6)
        d.polygon([(x - arm, 575), (x + arm, 575), (x + s * 14 + arm * 0.8, 1060), (x + s * 14 - arm * 0.8, 1060)], fill=skin)
        d.ellipse((x + s * 14 - arm * 0.9, 1040, x + s * 14 + arm * 0.9, 1130), fill=skin)  # hand
        lx = cx + s * (hip - leg)
        d.polygon([(lx - leg, 1000), (lx + leg, 1000), (lx + leg * 0.6, 1880), (lx - leg * 0.6, 1880)], fill=skin)
        d.ellipse((lx - leg * 0.7 + s * 10, 1860, lx + leg * 0.7 + s * 22, 1945), fill=skin)  # foot
    d.rectangle((cx - hip - 2, 940, cx + hip + 2, 1080), fill=(14, 14, 16, 255))  # briefs
    d.polygon([(cx - sh * 0.8, 600), (cx + sh * 0.8, 600), (cx + waist * 0.95, 760), (cx - waist * 0.95, 760)], fill=(14, 14, 16, 255))  # tank
    if outfit:
        tee = [(cx - sh - 26, 552), (cx + sh + 26, 552), (cx + sh + 50, 700), (cx + hip + 10, 980), (cx - hip - 10, 980), (cx - sh - 50, 700)]
        d.polygon(tee, fill=(58, 62, 72, 255))
        for s in (-1, 1):
            lx = cx + s * (hip - leg)
            d.polygon([(lx - leg - 8, 975), (lx + leg + 8, 975), (lx + leg * 0.6 + 6, 1850), (lx - leg * 0.6 - 6, 1850)], fill=(40, 52, 96, 255))
            d.ellipse((lx - leg * 0.8 + s * 10, 1850, lx + leg * 0.8 + s * 22, 1955), fill=(236, 236, 236, 255))
    return np.asarray(im)


def full_base(g, f, outfit=False):
    a = master(g)
    skin = a[..., :3][skin_mask(a)].mean(0)
    fig = Image.fromarray(draw_figure(f, skin, outfit=False), "RGBA")
    bust = V5.warp_to(Image.fromarray(a, "RGBA"), FULL_M, (1024, 2048))
    out = Image.alpha_composite(fig, bust)
    if outfit:
        clothes = draw_figure(f, skin, outfit=True)
        diff = np.any(clothes != np.asarray(fig), -1)
        c = np.asarray(out).copy()
        c[diff] = clothes[diff]
        out = Image.fromarray(c, "RGBA")
    return np.asarray(out)


def hair_shape(a, anc, style, seed=0):
    """A drawn hair layer (textured mid brown) over the master: `long` to the shoulders, `bob` to the jaw."""
    rng = np.random.default_rng(seed)
    h, w = a.shape[:2]
    io = V5.io_of(anc)
    cx = (anc["eyeL"][0] + anc["eyeR"][0]) / 2
    m = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(m)
    top = anc["top"][1] - 0.25 * io
    d.ellipse((anc["earL"][0] - 0.35 * io, top, anc["earR"][0] + 0.35 * io, anc["eyeL"][1] - 0.05 * io), fill=255)
    low = anc["neck"][1] + 0.6 * io if style in ("long", "shoulder") else anc["chin"][1] - 0.1 * io
    for s in (-1, 1):
        x = anc["earL"][0] if s < 0 else anc["earR"][0]
        d.rectangle((x - 0.35 * io, anc["eyeL"][1] - 0.4 * io, x + 0.12 * io, low), fill=255) if s < 0 else \
            d.rectangle((x - 0.12 * io, anc["eyeL"][1] - 0.4 * io, x + 0.35 * io, low), fill=255)
    mask = np.asarray(m) > 0
    tex = 58 + 10 * rng.standard_normal((h, w))
    tex = np.clip(C.box_blur(tex, 1), 20, 120)
    out = a.copy()
    out[..., 0][mask] = np.clip(tex[mask] * 1.0, 0, 255).astype(np.uint8)
    out[..., 1][mask] = np.clip(tex[mask] * 0.67, 0, 255).astype(np.uint8)
    out[..., 2][mask] = np.clip(tex[mask] * 0.45, 0, 255).astype(np.uint8)
    out[..., 3][mask] = 255
    return out, mask


def save(root, g, stem, a, lab=False):
    d = os.path.join(root, V5.LAB_DIR if lab else V5.SRC_DIR, g)
    os.makedirs(d, exist_ok=True)
    Image.fromarray(a, "RGBA").save(os.path.join(d, stem + ".webp"), "WEBP", lossless=True, quality=100, method=6, exact=True)


def make_root(tmp, genders=("m", "f")):
    """A temporary repository root: masters, masters.json, parts.json (empty), thresholds — no V5 data yet."""
    for rel in ("art/avatar/masters/m_bust_master.webp", "art/avatar/masters/f_bust_master.webp", "scripts/avatar/masters.json", "scripts/avatar/qa_thresholds.json"):
        os.makedirs(os.path.dirname(os.path.join(tmp, rel)), exist_ok=True)
        shutil.copy(os.path.join(ROOT, rel), os.path.join(tmp, rel))
    with open(os.path.join(tmp, "scripts/avatar/parts.json"), "w") as f:
        json.dump([], f)
    return tmp


def make_lot(root, g="m", parts=("heads", "bust", "full", "outfits", "tones", "hair")):
    """Store a synthetic V5 lot for gender g under root (sources only: run v5.process afterwards)."""
    a = master(g)
    anc = json.load(open(os.path.join(root, "scripts/avatar/masters.json")))[g]["views"]["bust"]["anchors"]
    mt = V5.MASTER_TONE[g]
    os.makedirs(os.path.join(root, V5.SRC_DIR), exist_ok=True)
    open(os.path.join(root, V5.SRC_DIR, "SYNTHETIC"), "w").write("synthetic lot (scripts/avatar/tests/v5_synth.py): proves code, not hypotheses\n")
    save(root, g, f"{g}_bust_face_p01~{mt}", a)
    if "heads" in parts:
        p02 = shift(a, *P02_SHIFT)
        save(root, g, f"{g}_bust_face_p02~{mt}", p02)
        for t in ("fair", "deep"):
            save(root, g, f"{g}_bust_face_p01~{t}", tone(a, t))
            save(root, g, f"{g}_bust_face_p02~{t}", tone(p02, t))
    if "bust" in parts:
        for b in ("very-slim", "medium", "very-full"):
            base = bust_build(a, anc, BUILD_F[b])
            save(root, g, f"{g}_bust_base_{b}", base)
            tee = base.copy()
            m = np.zeros(base.shape[:2], bool)
            m[anc["neck"][1] + 20 :, :] = True
            m &= base[..., 3] > 200
            tee[m] = (58, 62, 72, 255)
            save(root, g, f"{g}_bust_top_tee~{b}", tee)
    if "full" in parts:
        for b, f in BUILD_F.items():
            save(root, g, f"{g}_full_base_{b}", full_base(g, f))
        save(root, g, f"{g}_full_base_medium~deep", tone(full_base(g, 1.0), "deep"))
    if "outfits" in parts:
        for b, f in BUILD_F.items():
            save(root, g, f"{g}_full_outfit-default_{b}", full_base(g, f, outfit=True))
    if "hair" in parts:
        styles = ("long", "bob") if g == "f" else ("shoulder",)
        for i, st in enumerate(styles):
            h, m = hair_shape(a, anc, st, seed=i)
            save(root, g, f"{g}_bust_hair_{st}", h, lab=st not in ("long", "bob"))  # m shoulder: declared, not saveable → lab
            if g == "f":
                for col, t in HAIR.items():
                    save(root, g, f"{g}_bust_hair_{st}~{col}", lab_transform(h, m, t), lab=True)
