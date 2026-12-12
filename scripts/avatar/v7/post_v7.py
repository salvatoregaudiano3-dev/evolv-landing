"""V7 post-processing (CPU, seconds): key, register to the engine canvas, extract edit layers.

key       plain light-grey studio backdrop -> alpha (colour distance from the border median, soft ramp).
register  scale + translate the keyed figure so head top, feet and centre line match the layout it was made from
          (the V6 canvas, i.e. the MPFB2 build guide): the engine keeps its per-build anchors.
layer     an edited render (outfit / hair) minus its base render -> the changed region as an RGBA layer cropped to
          its box, with the box offset for the engine manifest.

usage:
  post_v7.py register GEN.png LAYOUT_RGBA.png OUT_RGBA.png
  post_v7.py layer BASE.png EDIT.png OUT_LAYER.png
"""
import json
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import binary_closing, binary_dilation, binary_fill_holes, binary_opening, gaussian_filter, label

W, H = 1024, 2048


def lab(rgb):
    from skimage.color import rgb2lab
    return rgb2lab(rgb.astype(np.float32) / 255.0)


def key(img):
    """alpha from the distance to the backdrop colour (median of a 12 px border)."""
    rgb = np.asarray(img.convert("RGB"))
    L = lab(rgb)
    b = np.concatenate([L[:12].reshape(-1, 3), L[-12:].reshape(-1, 3), L[:, :12].reshape(-1, 3), L[:, -12:].reshape(-1, 3)])
    bg = np.median(b, 0)
    d = np.linalg.norm(L - bg, axis=-1)
    core = binary_fill_holes(binary_opening(d > 9, iterations=2))
    lab_, n = label(core)
    if n > 1:  # keep the figure (largest component)
        sizes = np.bincount(lab_.ravel())
        sizes[0] = 0
        core = lab_ == sizes.argmax()
    a = np.clip((d - 4) / 8, 0, 1) * binary_dilation(core, iterations=2)
    a = np.maximum(a, core.astype(np.float32))
    a = gaussian_filter(a, 0.7)
    return np.dstack([rgb, (a * 255).round()]).astype(np.uint8)


def bounds(alpha, thr=128):
    rows = np.where((alpha > thr).any(1))[0]
    m = alpha > thr
    top, bot = rows.min(), rows.max()
    band = m[top:top + max(8, (bot - top) // 12)]  # head: centre of the top twelfth
    xs = np.where(band.any(0))[0]
    return top, bot, (xs.min() + xs.max()) / 2


def register(gen_path, layout_path, out_path):
    g = key(Image.open(gen_path))
    ref = np.asarray(Image.open(layout_path).convert("RGBA"))
    t1, b1, c1 = bounds(g[..., 3])
    t0, b0, c0 = bounds(ref[..., 3])
    s = (b0 - t0) / (b1 - t1)
    im = Image.fromarray(g, "RGBA")
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    canvas = Image.new("RGBA", (ref.shape[1], ref.shape[0]), (0, 0, 0, 0))
    canvas.paste(im, (round(c0 - c1 * s), round(t0 - t1 * s)), im)
    canvas.save(out_path)
    out = np.asarray(canvas)[..., 3] > 128
    r = ref[..., 3] > 128
    iou = float((out & r).sum() / max((out | r).sum(), 1))
    rep = {"scale": round(s, 4), "silhouetteIoU_vs_layout": round(iou, 4),
           "headTopErrPx": int(bounds(np.asarray(canvas)[..., 3])[0] - t0)}
    print(json.dumps(rep))
    return rep


def layer(base_path, edit_path, out_path, thr=10):
    a = np.asarray(Image.open(base_path).convert("RGB"))
    b = np.asarray(Image.open(edit_path).convert("RGB").resize((a.shape[1], a.shape[0]), Image.LANCZOS))
    d = np.linalg.norm(lab(gaussian_filter(a.astype(np.float32), (1.5, 1.5, 0))) -
                       lab(gaussian_filter(b.astype(np.float32), (1.5, 1.5, 0))), axis=-1)
    m = binary_closing(binary_opening(d > thr, iterations=2), iterations=6)
    m = binary_fill_holes(m)
    lab_, n = label(m)
    if n:
        sizes = np.bincount(lab_.ravel())
        sizes[0] = 0
        m = np.isin(lab_, np.where(sizes > 0.02 * sizes.max())[0])
    alpha = gaussian_filter(m.astype(np.float32), 1.2)
    rgba = np.dstack([b, (alpha * 255).round()]).astype(np.uint8)
    ys, xs = np.where(alpha > 0.01)
    box = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
    Image.fromarray(rgba[box[1]:box[3], box[0]:box[2]], "RGBA").save(out_path)
    # composite check: base + layer vs edit (outside the layer the base must equal the edit's intent)
    comp = a.astype(np.float32) * (1 - alpha[..., None]) + b.astype(np.float32) * alpha[..., None]
    Image.fromarray(comp.round().astype(np.uint8)).save(out_path.replace(".png", "_composite.png"))
    outside = d[alpha < 0.01]
    rep = {"box": box, "layerPx": int((alpha > 0.5).sum()), "fractionOfCanvas": round(float((alpha > 0.5).mean()), 4),
           "driftOutsideLayer_meanDE": round(float(outside.mean()), 2),
           "driftOutsideLayer_p99DE": round(float(np.percentile(outside, 99)), 2)}
    print(json.dumps(rep))
    return rep


if __name__ == "__main__":
    {"register": register, "layer": layer}[sys.argv[1]](*sys.argv[2:])
