#!/usr/bin/env python3
"""EVOLV avatar body refinement V4 (validation, not production): AVATAR_BODY_V4.md.

Same pipeline as pilot_v3.py (MPFB2 guide → colour-layout init → SDXL inpainting at 0.99, master head kept bit
for bit), with the V4 builds (calibrate.py: widths + limbs + neck, equal stature) and two new job kinds:

  full_<b>      the 8 builds per gender at full figure, SAME outfit, SAME seed, SAME prompt apart from the build
                words: are the builds still distinct when dressed?
  wbust_<b>     the bust on the proposed WIDE canvas 1536×1536: the master padded by 256 px each side (head
                unchanged, same pixel size), the body below the jaw generated. Generated on a 1024×1024 copy of the
                canvas and resized back (CPU budget), the head pasted back at full resolution.

  python3 -I scripts/avatar/pilot_v4.py --work DIR --guides V4_GUIDES [--steps 25] [--only NAME ...] [--stage all]
"""
import argparse
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pilot as P  # noqa: E402
import pilot_v3 as V3  # noqa: E402

BUILDS = V3.BUILDS
WIDE = (1536, 1536)
PAD = (WIDE[0] - 1024) // 2
# V4 build words: each build named by what makes it different (no value judgement, no caricature)
WORDS = {
    "very-slim": "a very slender natural frame, thin arms and thin legs, narrow shoulders",
    "slim": "a slim natural frame, slim arms and legs",
    "medium": "an average natural build",
    "athletic": "an athletic toned build, lean defined arms and legs, flat stomach",
    "muscular": "a muscular build, broad muscular shoulders, big muscular arms and thighs",
    "stocky": "a stocky broad compact build, thick neck, broad heavy shoulders, thick arms, solid waist",
    "curvy": "a curvy natural build, full hips and thighs, defined waist",
    "full": "a full-figured natural build, soft full belly, soft full arms and thighs",
    "very-full": "a very full plus-size natural build, soft round belly, full soft arms and thighs, broad soft shoulders",
}
OUTFIT = "a plain black crew-neck cotton t-shirt and plain black knee-length athletic shorts, barefoot"
TEE = V3.TEE
WIDE_BUILDS = {"m": ["very-slim", "very-full"], "f": ["very-slim", "very-full"]}


def jobs():
    out = []
    for g in ("m", "f"):
        for b in BUILDS[g]:
            out.append({"name": f"{g}_full_{b}", "g": g, "build": b, "view": "full", "seed": V3.SEED + 3,
                        "margin": 16, "strength": 0.96,
                        "prompt": (f"full body photo of the same {P.PERSON[g]} standing straight, front view, arms hanging down slightly away from the body, both hands visible, "
                                   f"{WORDS[b]}, wearing {OUTFIT}, {P.DIGNITY}, photorealistic, natural skin, soft studio light, "
                                   f"plain light grey background")})
        for b in WIDE_BUILDS[g]:
            out.append({"name": f"{g}_wbust_{b}", "g": g, "build": b, "view": "bust", "seed": V3.SEED + 1, "wide": True,
                        "size": [1024, 1024],
                        "prompt": f"portrait of the same {P.PERSON[g]} with {WORDS[b]}, wearing {TEE}, {P.DIGNITY}, {P.STYLE}"})
    return out


def pad_master(src, an):
    """The 1024×1536 master on the 1536×1536 canvas: +256 px in x, transparent sides (the cut shoulders are
    regenerated: they are inside the body mask)."""
    out = np.zeros((src.shape[0], WIDE[0], 4), np.float32)
    out[:, PAD:PAD + src.shape[1]] = src
    return out, {k: [v[0] + PAD, v[1]] for k, v in an.items()}


class PilotV4(V3.PilotV3):
    def __init__(self, work, guides, steps=25, cache=None, only=None, log=print):
        super().__init__(work, guides, steps, cache, None, log)
        self.jobs = [j for j in jobs() if not only or j["name"] in only]

    def master_of(self, job):
        src, an = self.master(job["g"])
        return pad_master(src, an) if job.get("wide") else (src, an)

    def sheets(self, qa):
        try:
            font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 18)
            big = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 24)
        except OSError:
            font = big = None
        for g in ("m", "f"):
            for kind, names, title, tw in (
                    ("full", [f"{g}_full_{b}" for b in BUILDS[g]], "8 corporature V4, figura intera, stesso abbigliamento, seme e prompt", 250),
                    ("wbust", [f"{g}_wbust_{b}" for b in WIDE_BUILDS[g]], "busto su tela larga 1536×1536 (testa invariata)", 520)):
                tiles = []
                for n in names:
                    p = os.path.join(self.work, "rgba", n + ".png")
                    if not os.path.exists(p):
                        continue
                    im = Image.open(p).convert("RGBA")
                    bg = Image.new("RGBA", im.size, (236, 236, 236, 255))
                    bg.alpha_composite(im)
                    th = int(tw * im.size[1] / im.size[0])
                    t = Image.new("RGB", (tw, th + 52), (255, 255, 255))
                    t.paste(bg.convert("RGB").resize((tw, th), Image.LANCZOS), (0, 52))
                    d = ImageDraw.Draw(t)
                    q = qa.get(n, {})
                    d.text((6, 4), f"{n.split('_')[-1]}  QA {q.get('status', '?')}", fill=(0, 0, 0), font=font)
                    d.text((6, 28), ", ".join((q.get("fails", []) + q.get("reviews", []))[:2])[:40], fill=(160, 0, 0), font=font)
                    tiles.append(t)
                if not tiles:
                    continue
                tw_, th_ = tiles[0].size
                sheet = Image.new("RGB", (tw_ * len(tiles), th_ + 44), (255, 255, 255))
                ImageDraw.Draw(sheet).text((8, 8), f"EVOLV V4 — {'uomo' if g == 'm' else 'donna'} — {title} — SDXL {self.steps} passi",
                                           fill=(0, 0, 0), font=big)
                for i, t in enumerate(tiles):
                    sheet.paste(t, (i * tw_, 44))
                sheet.save(os.path.join(self.work, "sheets", f"{g}_{kind}.jpg"), quality=90)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", required=True)
    ap.add_argument("--guides", required=True)
    ap.add_argument("--steps", type=int, default=25)
    ap.add_argument("--cache")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--stage", default="all", choices=["all", "generate", "finish", "qa"])
    a = ap.parse_args(argv)
    p = PilotV4(a.work, a.guides, a.steps, a.cache, a.only, log=lambda s: print(s, flush=True))
    if a.stage in ("all", "generate"):
        p.generate()
    if a.stage in ("all", "finish"):
        p.finish(birefnet=False)
    if a.stage in ("all", "finish", "qa"):
        p.sheets(p.qa())
    if a.stage == "all":
        print("ALL_DONE", flush=True)


if __name__ == "__main__":
    main()
