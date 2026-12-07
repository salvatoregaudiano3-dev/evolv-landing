#!/usr/bin/env python3
"""Local, free asset generation for the V5 avatar (AVATAR_LOCAL_GENERATION.md). No paid service, no cloud API.

The principle: never regenerate what must not change. Every edit is an inpainting INSIDE a mask, and the original
pixels are pasted back outside it (bit-exact), so the face, the lighting of the untouched areas and the framing
cannot drift. Body shape is imposed geometrically (thin-plate-spline warp, warp.py) and the model only repairs
the result: the prompt alone does not change a build (tested: AVATAR_LOCAL_GENERATION.md §2).

Subcommands
  bg       transparent background with BiRefNet (MIT) through rembg; NEVER rembg's default model (BRIA, non-commercial)
  warp     build change by a horizontal TPS profile, head pinned and pasted back exactly
  inpaint  SDXL inpainting (OpenRAIL++) inside a mask, original pixels kept outside it; N candidates (seeds)
  batch    run a JSON job list (warp → inpaint → bg) and write V5 file names into an inbox for import_batch.py

Device: CUDA (free Kaggle / Colab T4) > Apple MPS (Mac) > CPU, picked automatically. Weights are downloaded once
from Hugging Face into --cache.

Install (separate virtualenv, not the pipeline's): pip install -r scripts/avatar/requirements-localgen.txt
"""
import argparse
import json
import os
import sys
import time

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

SDXL_INPAINT = "diffusers/stable-diffusion-xl-1.0-inpainting-0.1"  # CreativeML OpenRAIL++-M
SDXL_REVISION = "115134f363124c53c7d878647567d04daf26e41e"  # pinned commit: the same weights on every machine
BG_MODEL = "birefnet-general-lite"  # MIT; same accuracy as birefnet-general on the masters (§1), 224 MB instead of 973 MB. Not "bria-rmbg" (rembg's default: CC BY-NC) nor "ben3" (DINOv3 licence)
NEGATIVE = "cartoon, anime, 3d render, plastic skin, airbrushed, deformed, extra limbs, extra fingers, text, logo, watermark, blurry"
GREY = 128  # the figure is shown to the model on the flat #808080 of the prompts


def device_dtype():
    import torch
    if torch.cuda.is_available():
        return "cuda", torch.float16
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps", torch.float16
    return "cpu", torch.bfloat16  # bf16 halves the RAM on CPU (SDXL fits in 16 GB)


def load_rgba(path):
    return np.asarray(Image.open(path).convert("RGBA")).astype(np.float32)


def on_grey(a):
    al = a[..., 3:] / 255
    return a[..., :3] * al + GREY * (1 - al)


# ───────────── masks ─────────────

def build_mask(spec, a, anchors=None):
    """A boolean mask from a spec: {"png": path} | {"below": y, "jaw": true} | {"garment": "dark", "below": y}.
    "jaw": also the neck sides up to the jaw (outside an ellipse around the face), so a widened neck has no seam
    where the head is pasted back. The face ellipse comes from the bust anchors (eyes, top, chin)."""
    H, W = a.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W]
    if "png" in spec:
        return np.asarray(Image.open(spec["png"]).convert("L")) > 127
    m = yy > spec.get("below", H)
    if spec.get("garment") == "dark":  # the existing black garment (tee) only
        lum = a[..., :3].mean(-1)
        m &= (a[..., 3] > 127) & (lum < spec.get("lum", 70))
    if spec.get("jaw"):
        cx, cy, rx, ry = face_ellipse(anchors)
        face = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 < 1
        m |= (yy > spec.get("jawFrom", cy + 0.37 * ry)) & ~face
    return m


def face_ellipse(anchors):
    an = anchors or {"eyeL": [434, 439], "eyeR": [608, 437], "top": [512, 203], "chin": [522, 700]}
    cx = (an["eyeL"][0] + an["eyeR"][0]) / 2
    top, chin = an["top"][1], an["chin"][1]
    cy = (top + chin) / 2 + 0.03 * (chin - top)
    return cx, cy, 0.42 * (chin - top) + 0.05 * (an["eyeR"][0] - an["eyeL"][0]), 0.5 * (chin - top) - 4


# ───────────── warp (build) ─────────────

def warp_build(a, profile, head_y, cx=None, pin=None):
    """Horizontal TPS: each [y, s] row of `profile` scales x around cx by s at that height; the head disc is pinned
    and every pixel above head_y is pasted back unchanged (the V5 head graft does the same)."""
    from warp import TPS, pinned_ring, warp_image
    H, W = a.shape[:2]
    cx = cx if cx is not None else W / 2
    pc, pr = pin or ((cx, head_y * 0.67), head_y * 0.34)
    hs, hd = pinned_ring(pc, pr, (0, 0), n=24)
    S, D = [hs], [hd]
    for y, s in profile:
        xs = (cx - 82, cx + 82) if y < head_y + 130 else (-60, 0.12 * W, 0.29 * W, 0.71 * W, 0.88 * W, W + 60)
        for x in xs:
            S.append([[x, y]])
            D.append([[cx + s * (x - cx), y]])
    S, D = np.vstack(S).astype(float), np.vstack(D).astype(float)
    out = warp_image(a.round().clip(0, 255).astype(np.uint8), TPS(D, S)).astype(np.float32)
    out[:head_y] = a[:head_y]
    return out


# ───────────── inpaint ─────────────

_PIPE = {}


def pipeline(cache):
    if "p" not in _PIPE:
        import torch
        from diffusers import StableDiffusionXLInpaintPipeline
        dev, dt = device_dtype()
        p = StableDiffusionXLInpaintPipeline.from_pretrained(SDXL_INPAINT, revision=SDXL_REVISION, torch_dtype=dt, variant="fp16", cache_dir=cache)
        p = p.to(dev)
        p.set_progress_bar_config(disable=True)
        if dev == "cpu":
            torch.set_num_threads(os.cpu_count() or 4)
        _PIPE["p"], _PIPE["dev"] = p, dev
    return _PIPE["p"]


def inpaint(a, mask, prompt, *, strength=0.99, steps=20, seed=1, cfg=7.0, feather=6, grow=12, cache="hf", window=None):
    """Inpaint `mask` of the RGBA float array `a` (shown on grey) in a 1024×1024 window (default: the lowest one that
    holds the mask); returns RGB float with the ORIGINAL pixels outside the feathered mask, bit-exact."""
    import torch
    H, W = a.shape[:2]
    grey = on_grey(a)
    mk = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * grow + 1))
    soft = np.asarray(mk.filter(ImageFilter.GaussianBlur(feather))).astype(np.float32)[..., None] / 255
    if window is None:
        ys = np.where(np.asarray(mk).any(1))[0]
        y0 = int(min(max(ys.min() - 64, 0), H - 1024)) if len(ys) else H - 1024
    else:
        y0 = window
    box = (0, y0, W, y0 + 1024)
    img = Image.fromarray(grey.round().clip(0, 255).astype(np.uint8)).crop(box)
    out = pipeline(cache)(prompt=prompt, negative_prompt=NEGATIVE, image=img, mask_image=mk.crop(box), height=1024, width=W,
                          num_inference_steps=steps, strength=strength, guidance_scale=cfg,
                          generator=torch.Generator().manual_seed(seed)).images[0]
    gen = grey.copy()
    gen[y0 : y0 + 1024] = np.asarray(out.convert("RGB")).astype(np.float32)
    res = grey * (1 - soft) + gen * soft
    outside = soft[..., 0] == 0
    assert np.array_equal(res[outside], grey[outside]), "pixels outside the mask changed"
    return res


# ───────────── background ─────────────

_BG = {}


def remove_bg(rgb_u8, model=BG_MODEL):
    from rembg import new_session, remove
    if model in ("bria-rmbg", "ben3"):
        raise SystemExit(f"{model}: licence not usable commercially here (AVATAR_LOCAL_GENERATION.md §4)")
    if model not in _BG:
        _BG[model] = new_session(model)  # loaded once per process
    return np.asarray(remove(Image.fromarray(rgb_u8), session=_BG[model]))


# ───────────── batch ─────────────

def run_job(job, base_dir, out_dir, cache, log):
    """One job: {"name": V5 file name, "source": path, "warp": {...}?, "mask": {...}, "prompt": str, "strength",
    "steps", "seeds": [..], "bg": true}. Writes out_dir/<name stem>__s<seed>.png per seed (opaque, on grey): the
    candidates. The background is removed afterwards, in a second pass (finish_bg), once SDXL is out of memory."""
    a = load_rgba(os.path.join(base_dir, job["source"]))
    if "warp" in job:
        w = job["warp"]
        a = warp_build(a, w["profile"], w["headY"], w.get("cx"))
    mask = build_mask(job["mask"], a, job.get("anchors"))
    stem = os.path.splitext(job["name"])[0]
    for seed in job.get("seeds", [1]):
        t = time.time()
        rgb = inpaint(a, mask, job["prompt"], strength=job.get("strength", 0.99), steps=job.get("steps", 20), seed=seed, cache=cache)
        path = os.path.join(out_dir, f"{stem}__s{seed}.png")
        Image.fromarray(rgb.round().clip(0, 255).astype(np.uint8)).save(path)
        log.append({"name": job["name"], "candidate": os.path.basename(path), "seed": seed, "seconds": round(time.time() - t, 1), "bg": job.get("bg", True)})
        print(f"{path}  {time.time() - t:.0f}s", flush=True)


def finish_bg(out_dir, log):
    """Second pass: SDXL (≈ 9 GB) and BiRefNet together do not fit in 16 GB (measured: the kernel killed the run)."""
    import gc
    _PIPE.clear()
    gc.collect()
    for row in log:
        if row["bg"]:
            path = os.path.join(out_dir, row["candidate"])
            Image.fromarray(remove_bg(np.asarray(Image.open(path).convert("RGB")))).save(path)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--cache", default=os.path.expanduser("~/.cache/evolv-localgen"), help="Hugging Face weights cache")
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("bg"); b.add_argument("src"); b.add_argument("out"); b.add_argument("--model", default=BG_MODEL)
    w = sub.add_parser("warp"); w.add_argument("src"); w.add_argument("out"); w.add_argument("--profile", required=True, help='JSON [[y, scale], ...]'); w.add_argument("--head-y", type=int, required=True)
    i = sub.add_parser("inpaint"); i.add_argument("src"); i.add_argument("out"); i.add_argument("--mask", required=True, help='JSON mask spec, e.g. {"below": 800, "jaw": true}')
    i.add_argument("--prompt", required=True); i.add_argument("--strength", type=float, default=0.99); i.add_argument("--steps", type=int, default=20); i.add_argument("--seed", type=int, default=1)
    j = sub.add_parser("batch"); j.add_argument("jobs", help="JSON list of jobs"); j.add_argument("--out", required=True, help="inbox folder for import_batch.py")
    a = ap.parse_args(argv)
    if a.cmd == "bg":
        rgb = on_grey(load_rgba(a.src)).round().astype(np.uint8)
        Image.fromarray(remove_bg(rgb, a.model)).save(a.out)
    elif a.cmd == "warp":
        res = warp_build(load_rgba(a.src), json.loads(a.profile), a.head_y)
        Image.fromarray(res.round().clip(0, 255).astype(np.uint8)).save(a.out)
    elif a.cmd == "inpaint":
        src = load_rgba(a.src)
        rgb = inpaint(src, build_mask(json.loads(a.mask), src), a.prompt, strength=a.strength, steps=a.steps, seed=a.seed, cache=a.cache)
        Image.fromarray(rgb.round().clip(0, 255).astype(np.uint8)).save(a.out)
    else:
        jobs = json.load(open(a.jobs))
        os.makedirs(a.out, exist_ok=True)
        log = []
        for job in jobs:
            run_job(job, os.path.dirname(os.path.abspath(a.jobs)), a.out, a.cache, log)
        finish_bg(a.out, log)
        json.dump(log, open(os.path.join(a.out, "candidates.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
