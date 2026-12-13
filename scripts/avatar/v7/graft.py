"""V7.1 identity: the master's own head (exact pixels, as the V6 base placed it) on the klein body, joined by a
klein-regenerated jaw/neck band (klein_heal.py) instead of the V6 straight cut.

prep    RENDER_RGBA BASE_RGBA G OUTDIR [--mode layout|face]
        layout: RENDER is already registered on the canvas (post_v7.register: head top, feet, centre line);
        face:   RENDER is a raw keyed bust; it is placed so its face core lands on the base's master core.
        Writes OUTDIR/composite.png (canvas), crop.png + band.png (heal input, upscaled so the eye distance is
        ~150 px), meta.json.
finish  OUTDIR HEALED.png OUT_RGBA
        Pastes the healed band back with a feathered mask (outside it: composite pixels unchanged), keys the band.
"""
import json, os, sys
import numpy as np
import cv2
from PIL import Image
from scipy.ndimage import gaussian_filter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import pilot as P  # noqa: E402
import post_v7 as PV  # noqa: E402

GREY = 225
MASTERS = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(HERE))), "art", "avatar", "masters")


def flat(rgba, grey=GREY):
    a = rgba[..., 3:4].astype(np.float32) / 255
    return (rgba[..., :3].astype(np.float32) * a + grey * (1 - a)).round().clip(0, 255).astype(np.uint8)


def master(g):
    M = np.asarray(Image.open(os.path.join(MASTERS, f"{g}_bust_master.webp")).convert("RGBA")).astype(np.float32)
    return M, P.anchors_of(g, M)


def match_core(rgb, M, an, scales=np.linspace(0.2, 1.8, 161)):
    """Affine master -> image (scale + shift) from the eye–mouth box, normalised cross-correlation."""
    el, er, mo = np.array(an["eyeL"]), np.array(an["eyeR"]), np.array(an["mouth"])
    io = abs(er[0] - el[0])
    cx = (el[0] + er[0]) / 2
    x0, x1 = int(cx - 1.05 * io), int(cx + 1.05 * io)
    y0, y1 = int(min(el[1], er[1]) - 0.55 * io), int(mo[1] + 0.35 * io)
    tmpl = cv2.cvtColor(flat(M.astype(np.uint8))[y0:y1, x0:x1], cv2.COLOR_RGB2GRAY)
    img = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    best = (-1, None, None)
    for s in scales:
        t = cv2.resize(tmpl, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        if t.shape[0] >= img.shape[0] or t.shape[1] >= img.shape[1] or t.shape[0] < 20:
            continue
        r = cv2.matchTemplate(img, t, cv2.TM_CCOEFF_NORMED)
        _, v, _, loc = cv2.minMaxLoc(r)
        if v > best[0]:
            best = (v, s, loc)
    v, s, (lx, ly) = best
    return float(v), np.array([[s, 0, lx - s * x0], [0, s, ly - s * y0]], np.float64)


def apply(A, p):
    return A[:, :2] @ np.asarray(p, float) + A[:, 2]


def inv(A):
    s = A[0, 0]
    return np.array([[1 / s, 0, -A[0, 2] / s], [0, 1 / s, -A[1, 2] / s]])


def compose(A, B):
    """A after B (both scale+shift)."""
    return np.array([[A[0, 0] * B[0, 0], 0, A[0, 0] * B[0, 2] + A[0, 2]], [0, A[1, 1] * B[1, 1], A[1, 1] * B[1, 2] + A[1, 2]]])


def prep(render_p, base_p, g, outdir, mode="layout"):
    os.makedirs(outdir, exist_ok=True)
    B = np.asarray(Image.open(base_p).convert("RGBA"))
    Hc, Wc = B.shape[:2]
    M, an = master(g)
    vb, Ab = match_core(flat(B), M, an)  # master -> canvas (as V6 placed it)
    R = np.asarray(Image.open(render_p).convert("RGBA"))
    rep = {"baseCoreMatch": round(vb, 3)}
    if mode == "face":
        if R[..., 3].min() == 255:
            R = PV.key(Image.fromarray(R[..., :3]))
        vr, Ar = match_core(R[..., :3].copy(), M, an)  # master -> render
        T = compose(Ab, inv(Ar))  # render -> canvas
        R = cv2.warpAffine(R, T.astype(np.float32), (Wc, Hc), flags=cv2.INTER_LANCZOS4, borderValue=(0, 0, 0, 0))
        rep.update(renderCoreMatch=round(vr, 3), renderToCanvasScale=round(float(T[0, 0]), 4))
    else:
        vr, Ar = match_core(flat(R), M, an)
        d = apply(Ar, [(an["eyeL"][0] + an["eyeR"][0]) / 2, an["eyeL"][1]]) - apply(Ab, [(an["eyeL"][0] + an["eyeR"][0]) / 2, an["eyeL"][1]])
        rep.update(renderCoreMatch=round(vr, 3), renderFaceScaleVsMaster=round(float(Ar[0, 0] / Ab[0, 0]), 4),
                   eyeOffsetPx=[round(float(x), 1) for x in d])
    chin = apply(Ab, an["chin"])
    eyes = apply(Ab, [(an["eyeL"][0] + an["eyeR"][0]) / 2, (an["eyeL"][1] + an["eyeR"][1]) / 2])
    io = abs(an["eyeR"][0] - an["eyeL"][0]) * Ab[0, 0]
    cx = eyes[0]
    yy, xx = np.mgrid[0:Hc, 0:Wc].astype(np.float32)
    y0, y1 = chin[1] - 0.30 * io, chin[1] + 1.0 * io
    # the band: jaw underside + neck, between the master's head and the klein body, the full neck width
    band = ((yy > y0) & (yy < y1) & (np.abs(xx - cx) < 1.0 * io)).astype(np.float32)
    # only on and right around the figure: the backdrop is left exact, so the key stays clean
    from scipy.ndimage import binary_dilation
    fig = (B[..., 3] > 8) | (R[..., 3] > 8)
    band *= binary_dilation(fig, iterations=max(2, int(0.12 * io)))
    band = gaussian_filter(band, 0.10 * io)
    # composite: master head (exact) over the render; render pixels above the band that the master does not cover
    # (the render's own, differently shaped head) are removed
    Image.fromarray(R.astype(np.uint8), "RGBA").save(os.path.join(outdir, "render_canvas.png"))
    Ra = R.astype(np.float32).copy()
    above = yy < chin[1] - 0.30 * io
    Ra[..., 3] *= ~above
    Ba = B.astype(np.float32)
    a_b = Ba[..., 3:4] / 255
    a_r = Ra[..., 3:4] / 255
    a = a_b + a_r * (1 - a_b)
    rgb = (Ba[..., :3] * a_b + Ra[..., :3] * a_r * (1 - a_b)) / np.maximum(a, 1e-6)
    C = np.dstack([rgb, a[..., 0] * 255]).round().clip(0, 255).astype(np.uint8)
    Image.fromarray(C, "RGBA").save(os.path.join(outdir, "composite.png"))
    np.save(os.path.join(outdir, "band.npy"), (band * 255).astype(np.uint8))
    # heal crop, upscaled to io ~ 150 px, multiple of 16
    k = max(1.0, 150 / io)
    cw, ch = 4.6 * io, 3.4 * io
    X0, Y0 = int(max(0, cx - cw / 2)), int(max(0, chin[1] - 1.5 * io))
    X1, Y1 = int(min(Wc, cx + cw / 2)), int(min(Hc, chin[1] + 1.9 * io))
    W2, H2 = int(round((X1 - X0) * k / 16)) * 16, int(round((Y1 - Y0) * k / 16)) * 16
    crop = Image.fromarray(flat(C[Y0:Y1, X0:X1])).resize((W2, H2), Image.LANCZOS)
    crop.save(os.path.join(outdir, "crop.png"))
    bm = (gaussian_filter((band[Y0:Y1, X0:X1] > 0.02).astype(np.float32), 2) > 0.01)
    Image.fromarray((bm * 255).astype(np.uint8)).resize((W2, H2), Image.NEAREST).save(os.path.join(outdir, "band.png"))
    rep.update(box=[X0, Y0, X1, Y1], cropSize=[W2, H2], upscale=round(k, 3), io=round(float(io), 1),
               chin=[round(float(v), 1) for v in chin], g=g, mode=mode)
    json.dump(rep, open(os.path.join(outdir, "meta.json"), "w"), indent=1)
    print(json.dumps(rep))


def key_known(rgb, bg=GREY, lo=6, ramp=6):
    """alpha against a KNOWN plain backdrop colour (the crop border is mostly figure, so it cannot be estimated)."""
    from scipy.ndimage import binary_fill_holes, binary_opening, binary_dilation
    L = PV.lab(rgb)
    B = PV.lab(np.full((1, 1, 3), bg, np.uint8))[0, 0]
    d = np.linalg.norm(L - B, axis=-1)
    core = binary_fill_holes(binary_opening(d > lo + ramp, iterations=2))
    a = np.clip((d - lo) / ramp, 0, 1) * binary_dilation(core, iterations=2)
    a = np.maximum(a, core.astype(np.float32))
    return np.dstack([rgb, gaussian_filter(a, 0.7) * 255]).astype(np.float32)


def finish(outdir, healed_p, out_p):
    m = json.load(open(os.path.join(outdir, "meta.json")))
    C = np.asarray(Image.open(os.path.join(outdir, "composite.png"))).astype(np.float32)
    band = np.load(os.path.join(outdir, "band.npy")).astype(np.float32) / 255
    X0, Y0, X1, Y1 = m["box"]
    hl = Image.open(healed_p).convert("RGB").resize((X1 - X0, Y1 - Y0), Image.LANCZOS)
    hk = key_known(np.asarray(hl))  # healed band over the known grey -> alpha
    w = band[Y0:Y1, X0:X1, None]
    # inside the band the figure may only grow where it already was or touches (no backdrop haze)
    from scipy.ndimage import binary_dilation
    near = binary_dilation(C[Y0:Y1, X0:X1, 3] > 8, iterations=max(2, int(0.06 * m["io"])))
    hk[..., 3] *= near
    # un-mix the backdrop from partially transparent edge pixels: fg = (c - (1 - a) * grey) / a
    ah = np.clip(hk[..., 3:4] / 255, 1e-3, 1)
    hk[..., :3] = np.where(ah < 0.98, np.clip((hk[..., :3] - (1 - ah) * GREY) / ah, 0, 255), hk[..., :3])
    out = C.copy()
    reg = out[Y0:Y1, X0:X1]
    # colour: inside the band the healed pixels (the figure only; background stays transparent)
    a_h = hk[..., 3:4] / 255
    a_c = reg[..., 3:4] / 255
    a_new = w * a_h + (1 - w) * a_c
    rgb = (w * hk[..., :3] * a_h + (1 - w) * reg[..., :3] * a_c) / np.maximum(a_new, 1e-6)
    out[Y0:Y1, X0:X1] = np.dstack([rgb, a_new[..., 0] * 255])
    Image.fromarray(out.round().clip(0, 255).astype(np.uint8), "RGBA").save(out_p)
    print(json.dumps({"out": out_p, "bandPx": int((band > 0.5).sum())}))


if __name__ == "__main__":
    if sys.argv[1] == "prep":
        prep(*sys.argv[2:6], **({"mode": sys.argv[6]} if len(sys.argv) > 6 else {}))
    else:
        finish(*sys.argv[2:5])
