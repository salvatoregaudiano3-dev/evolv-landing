"""STAND-IN V7.1 asset folder, built only from material that exists today, so the V7.1 importer and the engine test
can run before the real V7.1 assets are complete. Never published, never a production asset.

  python3 -I scripts/avatar/v71_standin.py --scratch <scratchpad> --out <dir>

What is REAL and what is SYNTHETIC (every record in assets.json carries `origin`):
  - heads: the bust masters (art/avatar/masters/{g}_bust_master.webp) = the master head the V7.1 bases carry  [real]
  - bases m medium bust / full: the first two V7.1 finals (v7/id/mb/final75d.png, v7/id/mf/final.png)       [real]
    rampTop / rampBottom read from their band masks (rows where the regenerated band starts / is fully in);
    full-view head affine FITTED here (the exact placement must come with the real assets.json)
  - every other base: V6 body (v5full/rgba) with the master head blended in over the same head-space rows   [synthetic]
  - skin tones x3 (medium only): global channel gains of the master tone                                  [synthetic]
  - hair slick + beard short (m): the shipped V4 parts, moved +256                                         [real, V4]
  - hair colour variants slick~{jet,ash,copper}: tint of the slick part                                     [synthetic]
  - glasses, tops, bottoms, shoes, watch: shapes cut from the body silhouette / drawn at the anchors       [synthetic]
  - f hair "long", m full "hoodie": the first V7 layers (v7/f_hair_layer.png, v7/m_outfit_layer.png),
    placed from their composites (wiring only: they are not on the V7.1 canvases)                           [real, old]
  - eye colours: v71/derived/{g}_bust_eye_{id}.webp at the colour.ts eye box (+ origin)                     [real]
"""
import argparse, json, os, sys
import numpy as np
import cv2
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import v5 as V5  # noqa: E402

BUILDS = {"m": ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"],
          "f": ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"]}
TONE = {"m": "warm", "f": "beige"}
EXTRA_TONES = {"m": {"tan": (0.86, 0.80, 0.76), "light": (1.08, 1.07, 1.05)}, "f": {"tan": (0.86, 0.80, 0.76), "light": (1.06, 1.06, 1.05)}}
ORIGIN = 256
# head-space rows of the head/body split: m measured on the real V7.1 bust (band mask of final75d), f = chin − 98 / + 34
RAMP = {"m": (602, 734), "f": (690, 822)}


def rgba(p):
    return np.asarray(Image.open(p).convert("RGBA"))


def prem(a):
    a = a.astype(np.float32)
    return np.concatenate([a[..., :3] * a[..., 3:] / 255.0, a[..., 3:]], -1)


def unprem(p):
    al = p[..., 3:]
    rgb = np.where(al > 0, p[..., :3] * 255.0 / np.maximum(al, 1e-6), 0)
    return np.clip(np.concatenate([rgb, al], -1) + 0.5, 0, 255).astype(np.uint8)


def warp_prem(Mw, A, size):
    """premultiplied master (bust canvas) → view canvas through the continuous affine A (bust px → view px)."""
    a, b, c, d, e, f = A
    s = (abs(a * d - b * c)) ** 0.5
    src = cv2.GaussianBlur(Mw, (0, 0), 0.42 / s) if s < 1 else Mw
    M = np.array([[a, c, e + 0.5 * (a + c) - 0.5], [b, d, f + 0.5 * (b + d) - 0.5]], np.float64)
    return cv2.warpAffine(src, M, size, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)


def ramp_rows(h, top, bottom):
    y = np.arange(h, dtype=np.float32) + 0.5
    t = np.clip((y - top) / max(bottom - top, 1e-6), 0, 1)
    return (t * t * (3 - 2 * t))[:, None, None]


def fit_full_affine(Mp, base, init, top_full):
    """Fit [a, 0, 0, d, e, f] so warp(master) matches the base above its rampTop (premultiplied, head region)."""
    from scipy.optimize import minimize
    B = prem(base)
    r0 = max(0, int(init[5] + init[3] * 150))
    reg = (slice(r0, int(top_full) - 2), slice(300, 724))

    def cost(p):
        W = warp_prem(Mp, [p[0], 0, 0, p[1], p[2], p[3]], (base.shape[1], base.shape[0]))
        return float(np.abs(W[reg] - B[reg]).mean())
    res = minimize(cost, [init[0], init[3], init[4], init[5]], method="Nelder-Mead", options={"xatol": 1e-4, "fatol": 1e-3, "maxiter": 300})
    p = res.x
    return [round(float(p[0]), 5), 0.0, 0.0, round(float(p[1]), 5), round(float(p[2]), 3), round(float(p[3]), 3)], round(res.fun, 3)


def save(a, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    Image.fromarray(a, "RGBA").save(path, compress_level=3)


def silhouette_layer(body, rows, colour, shade=0.85, cols=None):
    """A garment-shaped stand-in: the body's own alpha in `rows` (and `cols`), its luminance × a flat colour."""
    out = np.zeros_like(body)
    y0, y1 = rows
    sl = (slice(y0, y1), slice(*(cols or (0, body.shape[1]))))
    lum = body[sl][..., :3].astype(np.float32).mean(-1, keepdims=True)
    lum = lum / max(float(lum[body[sl][..., 3] > 128].mean()), 1.0) if (body[sl][..., 3] > 128).any() else lum
    rgb = np.clip(lum * np.array(colour, np.float32) * shade, 0, 255)
    out[sl][..., :3] = rgb.astype(np.uint8)
    out[sl][..., 3] = (body[sl][..., 3] > 200).astype(np.uint8) * 255
    out[..., 3] = cv2.GaussianBlur(out[..., 3], (0, 0), 1.2)
    return out


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--scratch", required=True)
    ap.add_argument("--engine", default=os.path.normpath(os.path.join(HERE, "..", "..")))
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    S, ENG, OUT = a.scratch, a.engine, a.out
    os.makedirs(OUT, exist_ok=True)
    shipped = json.loads(os.popen(f"node --experimental-strip-types --no-warnings {ENG}/scripts/avatar/v71_shipped.ts").read())
    measure = json.load(open(f"{S}/kitv6/measure.json"))
    eyebox = shipped["eyeBoxHeadSpace"]
    rec = {"format": "evolv-v71-assets/1", "standIn": True, "heads": [], "bases": [], "parts": [], "derived": []}

    for g in "mf":
        anc = shipped["manifest"]["masters"][g]["views"]["bust"]["anchors"]
        M = np.zeros((1536, 1536, 4), np.uint8)
        M[:, ORIGIN:ORIGIN + 1024] = rgba(f"{ENG}/art/avatar/masters/{g}_bust_master.webp")
        Mp = prem(M)
        save(M, f"{OUT}/heads/{g}_head_{TONE[g]}.png")
        head_depicts = {"hair": "crop", "beard": "stubble"} if g == "m" else {"hair": "ponytail"}
        rec["heads"].append({"gender": g, "preset": "p01", "tone": TONE[g], "src": f"heads/{g}_head_{TONE[g]}.png", "depicts": head_depicts, "origin": "real: bust master"})
        rT, rB = RAMP[g]
        for b in BUILDS[g]:
            for view in ("bust", "full"):
                name = f"{g}_{'wbust' if view == 'bust' else 'full'}_{b}.png"
                A = [1, 0, 0, 1, 0, 0] if view == "bust" else measure[g][f"full:{b}"]["affine"]
                entry = {"gender": g, "view": view, "build": b, "tone": TONE[g], "src": f"bases/{name}", "depicts": {"top": "tee"} if view == "bust" else {"top": "tee", "bottom": "shorts"}}
                if g == "m" and b == "medium" and view == "bust":
                    base = rgba(f"{S}/v7/id/mb/final75d.png")
                    entry.update(rampTop=602, rampBottom=734, head=A, origin="real: V7.1 final (v7/id/mb/final75d.png)")
                elif g == "m" and b == "medium" and view == "full":
                    base = rgba(f"{S}/v7/id/mf/final.png")
                    A, err = fit_full_affine(Mp, base, measure[g]["full:medium"]["affine"], 376)
                    entry.update(rampTop=376, rampBottom=430, head=A, origin=f"real: V7.1 final (v7/id/mf/final.png); head affine fitted here (mean premult err {err})")
                else:
                    v6 = rgba(f"{S}/v5full/rgba/{name}")
                    if view == "bust":
                        H, top, bot = Mp, rT, rB
                    else:
                        H = warp_prem(Mp, A, (1024, 2048))
                        top, bot = A[3] * rT + A[5], A[3] * rB + A[5]
                    w = ramp_rows(v6.shape[0], top, bot)
                    base = unprem((1 - w) * H + w * prem(v6))
                    if view == "bust":
                        above = np.arange(1536) < int(np.floor(top))
                        base[above] = M[above]
                    entry.update(rampTop=round(float(top), 2), rampBottom=round(float(bot), 2), head=A, origin="synthetic: V6 body + master head blended over the head-space rows")
                save(base, f"{OUT}/{entry['src']}")
                rec["bases"].append(entry)
                if b == "medium":
                    for t, gain in EXTRA_TONES[g].items():
                        tb = base.copy()
                        tb[..., :3] = np.clip(tb[..., :3] * np.array(gain), 0, 255).astype(np.uint8)
                        src = f"bases/{g}_{'wbust' if view == 'bust' else 'full'}_{b}~{t}.png"
                        save(tb, f"{OUT}/{src}")
                        rec["bases"].append({**entry, "tone": t, "src": src, "origin": f"synthetic tone variant (channel gains {gain}) of {entry['src']}"})
                        if view == "bust":
                            th = M.copy()
                            th[..., :3] = np.clip(th[..., :3] * np.array(gain), 0, 255).astype(np.uint8)
                            save(th, f"{OUT}/heads/{g}_head_{t}.png")
                            rec["heads"].append({"gender": g, "preset": "p01", "tone": t, "src": f"heads/{g}_head_{t}.png", "depicts": head_depicts, "origin": f"synthetic tone variant (channel gains {gain}) of the master"})

        # ── parts (medium build for body parts) ──
        body_b = rgba(f"{OUT}/bases/{g}_wbust_medium.png")
        body_f = rgba(f"{OUT}/bases/{g}_full_medium.png")
        Af = next(x["head"] for x in rec["bases"] if x["gender"] == g and x["view"] == "full" and x["build"] == "medium" and x["tone"] == TONE[g])
        ref = {k: anc[k] for k in ("top", "chin", "earL", "earR")}
        ab = V5.body_anchors(body_b[..., 3], V5.mat(1, 0, 0, 1, 0, 0), ref, "bust")
        af = V5.body_anchors(body_f[..., 3], V5.from_css(Af), ref, "full")

        def part(key, value, layer, arr, view="bust", build=None, origin="synthetic", box=None, src=None):
            src = src or f"parts/{g}_{view}_{key}_{value.replace('~', '-')}{'@' + build if build else ''}.png"
            if arr is not None:
                save(arr, f"{OUT}/{src}")
            r = {"gender": g, "view": view, "key": key, "value": value, "layer": layer, "src": src, "origin": origin}
            if build:
                r["build"] = build
            if box:
                r["box"] = box
            rec["parts"].append(r)

        if g == "m":
            for key, file in (("hair", "hair_slick"), ("beard", "beard_short")):
                sp = next(p for p in shipped["manifest"]["parts"] if p["gender"] == "m" and p["src"].endswith(f"/{file}.webp"))
                im = rgba(f"{ENG}/public{sp['src']}")
                value = "slick" if key == "hair" else "short"
                part(key, value, sp["layer"], im, box=sp["box"], origin="real: shipped V4 part, moved +256")
                if key == "hair":
                    for cid in ("jet", "ash", "copper"):
                        hexv = next(s["hex"] for s in shipped["swatches"]["hairColor"] if s["id"] == cid)
                        tgt = np.array([int(hexv[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
                        lum = im[..., :3].astype(np.float32).mean(-1, keepdims=True)
                        mean = float(lum[im[..., 3] > 128].mean())
                        t = im.copy()
                        t[..., :3] = np.clip(lum / mean * np.maximum(tgt, 12) * 1.0, 0, 255).astype(np.uint8)
                        part("hair", f"slick~{cid}", "hairFront", t, box=sp["box"], origin=f"synthetic: luminance tint of the slick part towards {cid}")
        else:
            L = rgba(f"{S}/v7/f_hair_layer.png")
            L = np.asarray(Image.fromarray(L, "RGBA").resize((round(L.shape[1] * 1.5), round(L.shape[0] * 1.5)), Image.LANCZOS))
            canvas = np.zeros((1536, 1536, 4), np.uint8)
            x0, y0 = 201, 122
            canvas[y0:y0 + L.shape[0], x0:x0 + L.shape[1]] = L[: 1536 - y0, : 1536 - x0]
            part("hair", "long", "hairFront", canvas, origin="real (old V7 layer, placed from its composite; wiring only)")
        # glasses (headAcc), drawn at the eye anchors
        gl = Image.new("RGBA", (1536, 1536), (0, 0, 0, 0))
        dr = ImageDraw.Draw(gl)
        io = anc["eyeR"][0] - anc["eyeL"][0]
        for ex, ey in (anc["eyeL"], anc["eyeR"]):
            dr.rounded_rectangle([ex - 0.42 * io, ey - 0.24 * io, ex + 0.42 * io, ey + 0.26 * io], radius=int(0.12 * io), outline=(20, 20, 22, 255), width=7)
        dr.line([anc["eyeL"][0] + 0.42 * io, anc["eyeL"][1] - 0.05 * io, anc["eyeR"][0] - 0.42 * io, anc["eyeR"][1] - 0.05 * io], fill=(20, 20, 22, 255), width=6)
        part("accessories", "glasses", "headAcc", np.asarray(gl), origin="synthetic: drawn at the eye anchors")
        # tops on the bust and the full figure (medium)
        nb, nf = ab["neck"][1], af["neck"][1]
        part("top", "hoodie", "top", silhouette_layer(body_b, (nb + 30, 1300), (70, 72, 78)), build="medium")
        part("top", "longsleeve", "top", silhouette_layer(body_b, (nb + 40, 1300), (30, 40, 70)), build="medium")
        if g == "m":
            L = rgba(f"{S}/v7/m_outfit_layer.png")
            L = np.asarray(Image.fromarray(L, "RGBA").resize((round(L.shape[1] * 4 / 3), round(L.shape[0] * 4 / 3)), Image.LANCZOS))
            canvas = np.zeros((2048, 1024, 4), np.uint8)
            x0, y0 = 240, 348
            hh, ww = min(L.shape[0], 2048 - y0), min(L.shape[1], 1024 - x0)
            canvas[y0:y0 + hh, x0:x0 + ww] = L[:hh, :ww]
            part("top", "hoodie", "top", canvas, view="full", build="medium", origin="real (old V7 outfit layer, placed from its composite; wiring only)")
        else:
            part("top", "hoodie", "top", silhouette_layer(body_f, (nf + 12, af["waist"][1] + 60), (70, 72, 78)), view="full", build="medium")
        part("top", "longsleeve", "top", silhouette_layer(body_f, (nf + 14, af["waist"][1] + 50), (30, 40, 70)), view="full", build="medium")
        wy = af["waist"][1]
        part("bottom", "joggers", "bottom", silhouette_layer(body_f, (wy - 10, af["ankleL"][1]), (40, 40, 44)), view="full", build="medium")
        part("bottom", "leggings", "bottom", silhouette_layer(body_f, (wy - 10, af["ankleL"][1] + 10), (20, 20, 24)), view="full", build="medium")
        for sid, col, hgt in (("trainers", (235, 235, 238), 0.06), ("minimal", (40, 40, 42), 0.04)):
            sh = Image.new("RGBA", (1024, 2048), (0, 0, 0, 0))
            d = ImageDraw.Draw(sh)
            gy = af["ground"][1]
            H = gy - af["neck"][1]
            for kx, ky in (af["ankleL"], af["ankleR"]):
                d.rounded_rectangle([kx - 0.035 * H, gy - hgt * H, kx + 0.045 * H, gy + 2], radius=10, fill=col + (255,))
            part("shoes", sid, "shoes", np.asarray(sh), view="full", build="medium")
        wa = Image.new("RGBA", (1024, 2048), (0, 0, 0, 0))
        wx, wy2 = af["wristL"]
        ImageDraw.Draw(wa).rounded_rectangle([wx - 16, wy2 - 70, wx + 16, wy2 - 44], radius=6, fill=(25, 25, 28, 255))
        part("accessories", "watch", "bodyAcc", np.asarray(wa), view="full", build="medium")
        # derived eye colours (iris recolours of the master), at the colour.ts eye box + origin
        x, y, w, h = eyebox[g]
        for f in sorted(os.listdir(f"{S}/v71/derived")):
            if f.startswith(f"{g}_bust_eye_"):
                cid = f[len(f"{g}_bust_eye_"):-5]
                rec["derived"].append({"gender": g, "slot": "eyeColor", "id": cid, "src": f"{S}/v71/derived/{f}", "x": x + ORIGIN, "y": y, "origin": "real: v71/derived"})
        print(g, "body anchors bust", ab, "full", {k: af[k] for k in ("neck", "waist", "ground")}, flush=True)

    json.dump(rec, open(f"{OUT}/assets.json", "w"), indent=1)
    print("bases", len(rec["bases"]), "heads", len(rec["heads"]), "parts", len(rec["parts"]), "derived", len(rec["derived"]))


if __name__ == "__main__":
    main()
