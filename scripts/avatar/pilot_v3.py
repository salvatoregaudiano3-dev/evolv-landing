#!/usr/bin/env python3
"""EVOLV avatar pilot V3: MPFB2 geometry + depth ControlNet + SDXL inpainting on the original masters.

Experiments (not production): the 8 bust bases per gender, the same t-shirt on several builds (garment
consistency) and full figures built around the original head. Every stage checkpoints per image.

  python3 -I scripts/avatar/pilot_v3.py --work DIR --guides MPFB_DIR [--steps 25] [--only NAME ...] [--stage all]

MPFB_DIR: render_guides.py output rendered with --spec (calibrated builds), files <g>_<build>@<g>_{bust,full}_*.
Stages: generate → finish (harmonise, colour, alpha) → qa → sheets. See AVATAR_PILOT_V3.md.
"""
import argparse
import hashlib
import json
import os
import sys
import time

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hybrid as HY  # noqa: E402
import localgen as LG  # noqa: E402
import pilot as P  # noqa: E402

VERSION = 1
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BUILDS = {"m": ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"],
          "f": ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"]}
WORDS = {
    "very-slim": "a very slim narrow frame, slender arms, visible collarbones",
    "slim": "a slim lean frame, slim arms",
    "medium": "an average build, average shoulders and arms",
    "athletic": "an athletic toned build, defined shoulders and arms",
    "muscular": "a muscular build, broad muscular shoulders, big arms, defined chest",
    "stocky": "a stocky broad build, thick neck, broad heavy shoulders, thick arms",
    "curvy": "a curvy build, full bust, soft rounded arms",
    "full": "a full-figured build, soft full arms, soft rounded shoulders",
    "very-full": "a very full plus-size build, soft full neck, broad soft shoulders, full round arms",
}
TEE = "a plain black crew-neck cotton t-shirt with short sleeves"
FULL_GARMENT = {"m": "a plain black sleeveless tank top and black fitted shorts, barefoot",
                "f": "a plain black sports bra and black fitted shorts, barefoot"}
TEE_BUILDS = {"m": ["very-slim", "medium", "muscular", "very-full"], "f": ["very-slim", "medium", "curvy", "very-full"]}
FULL_BUILDS = {"m": ["medium", "very-full"], "f": ["medium", "very-full"]}
SEED = 20261207


def jobs():
    out = []
    for g in ("m", "f"):
        for b in BUILDS[g]:
            out.append({"name": f"{g}_bust_base_{b}", "g": g, "build": b, "view": "bust", "seed": SEED + 1,
                        "prompt": f"portrait of the same {P.PERSON[g]} with {WORDS[b]}, wearing {P.GARMENT[g]}, {P.DIGNITY}, {P.STYLE}"})
        for b in TEE_BUILDS[g]:  # garment consistency: same prompt, same seed, different body
            out.append({"name": f"{g}_bust_tee_{b}", "g": g, "build": b, "view": "bust", "seed": SEED + 2, "test": "tee",
                        "prompt": f"portrait of the same {P.PERSON[g]} with {WORDS[b]}, wearing {TEE}, {P.DIGNITY}, {P.STYLE}"})
        for b in FULL_BUILDS[g]:
            out.append({"name": f"{g}_full_base_{b}", "g": g, "build": b, "view": "full", "seed": SEED + 3,
                        "prompt": (f"full body photo of the same {P.PERSON[g]} standing, arms relaxed at the sides, {WORDS[b]}, "
                                   f"wearing {FULL_GARMENT[g]}, {P.DIGNITY}, photorealistic, natural skin, soft studio light, grey background")})
    return out


# ───────────── geometry ─────────────

def guide_paths(gd, g, b, view):
    stem = os.path.join(gd, f"{g}_{b}@{g}")
    return stem + f"_{view}_depth.png", stem + f"_{view}_mask.png", stem + ".json"


def bust_setup(job, src, an, gd):
    """Warp the master by the MPFB build/medium width ratio, re-map the build's depth onto the warped silhouette."""
    g, b = job["g"], job["build"]
    dp, mp, _ = guide_paths(gd, g, b, "bust")
    _, mmp, _ = guide_paths(gd, g, "medium", "bust")
    gmask = np.asarray(Image.open(mp).convert("L"))
    mmask = np.asarray(Image.open(mmp).convert("L"))
    head_y = an["chin"][1]
    prof = HY.build_profile(gmask, mmask, head_y + 20)
    a = src.copy() if b == "medium" else LG.warp_build(src.copy(), prof, head_y, cx=an["chin"][0], pin=P.pin_of(an))
    depth = HY.load_depth(dp)
    aligned, iou = HY.align_guide(depth, gmask, a[..., 3], y_from=int(head_y + 40))
    mask = LG.build_mask({"below": head_y + 40, "jaw": True}, a, an)
    return a, aligned, mask, {"profile": prof, "guideIoU": iou}


def full_setup(job, src, an, gd):
    """Full figure: the master's head (scaled) placed on the MPFB full-body anchors; everything below the neck
    (and the backdrop) is generated with the build's depth guide. Canvas 1024×2048 (V5 E1: 1:2)."""
    g, b = job["g"], job["build"]
    dp, mp, jp = guide_paths(gd, g, b, "full")
    info = json.load(open(jp))
    A = info["full"]["anchors_px"]
    # similarity (scale + translation, no rotation): master top/eyes/chin → MPFB top/eyes/chin
    pairs = [(an["top"], A["top"]), (an["chin"], A["chin"]), (an["eyeL"], A["eyeR"]), (an["eyeR"], A["eyeL"])]
    S = np.array([p[0] for p in pairs], float)
    D = np.array([p[1] for p in pairs], float)
    s = float(np.sqrt(((D - D.mean(0)) ** 2).sum() / ((S - S.mean(0)) ** 2).sum()))
    t = D.mean(0) - s * S.mean(0)
    W, H = 1024, 2048
    cut = an["chin"][1] + 0.45 * (an["neck"][1] - an["chin"][1])  # master rows kept: head and upper neck
    head = src.copy()
    head[int(cut):, :, 3] = 0
    im = Image.fromarray(head.round().clip(0, 255).astype(np.uint8), "RGBA")
    nw, nh = int(round(src.shape[1] * s)), int(round(src.shape[0] * s))
    im = im.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    canvas.paste(im, (int(round(t[0])), int(round(t[1]))), im)
    a = np.asarray(canvas).astype(np.float32)
    # the scaled anchors (for identity checks)
    an_f = {k: [v[0] * s + t[0], v[1] * s + t[1]] for k, v in an.items()}
    depth = HY.load_depth(dp)
    gmask = np.asarray(Image.open(mp).convert("L"))
    # neck: re-map the guide rows so its width meets the master's neck at the cut, fading to MPFB by the shoulders
    cut_f = cut * s + t[1]
    sh = (A["shoulderL"][1] + A["shoulderR"][1]) / 2
    target = gmask.copy()
    ext = HY.row_extent(a[int(cut_f) - 3, :, 3])
    if ext:
        for y in range(int(cut_f) - 30, int(sh)):
            ge = HY.row_extent(gmask[y])
            if not ge:
                continue
            k = np.clip((y - (cut_f - 30)) / max(sh - cut_f + 30, 1), 0, 1) ** 1.5
            l = (1 - k) * ext[0] + k * ge[0]
            r = (1 - k) * ext[1] + k * ge[1]
            target[y] = 0
            target[y, int(l):int(r) + 1] = 255
    aligned, iou = HY.align_guide(depth, gmask, target, y_from=int(cut_f) - 30, y_blend=1)
    yy = np.mgrid[0:H, 0:W][0]
    mask = ~((a[..., 3] > 127) & (yy < cut_f - 8))
    # keep the hair outline: grow the protected head area by the inpaint growth so the mask stops at the hair edge
    keep = np.asarray(Image.fromarray(((~mask) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(25))) > 0
    mask = mask & ~(keep & (yy < cut_f - 40))
    return a, aligned, mask, {"scale": round(s, 4), "offset": [round(float(t[0]), 1), round(float(t[1]), 1)],
                               "anchors": {k: [round(v[0], 1), round(v[1], 1)] for k, v in an_f.items()}, "guideIoU": iou}


# ───────────── pilot ─────────────

class PilotV3:
    def __init__(self, work, guides, steps=25, cache=None, only=None, log=print):
        self.work, self.guides, self.steps, self.cache = work, guides, steps, cache
        self.jobs = [j for j in jobs() if not only or j["name"] in only]
        self.log = log
        for d in ("gen", "rgba", "qa", "sheets"):
            os.makedirs(os.path.join(work, d), exist_ok=True)
        sp = os.path.join(work, "state.json")
        self.state = json.load(open(sp)) if os.path.exists(sp) else {"done": {}, "params": {}}

    def save(self):
        P.write_json(self.state, os.path.join(self.work, "state.json"))

    def master(self, g):
        src = LG.load_rgba(os.path.join(ROOT, "art", "avatar", "masters", f"{g}_bust_master.webp"))
        return src, P.anchors_of(g, src)

    def setup(self, job):
        src, an = self.master(job["g"])
        return (bust_setup if job["view"] == "bust" else full_setup)(job, src, an, self.guides) + (src, an)

    def generate(self):
        for job in self.jobs:
            fp = hashlib.sha256(json.dumps([job, self.steps, VERSION, LG.SDXL_REVISION, HY.CN_DEPTH_REVISION], sort_keys=True).encode()).hexdigest()[:16]
            key = job["name"] + ":gen"
            if self.state["done"].get(key) == fp:
                continue
            t = time.time()
            a, depth, mask, geo, src, an = self.setup(job)
            kw = {"window": 0, "size": (768, 1536)} if job["view"] == "full" else {}
            res, soft = HY.inpaint_cn(a, mask, depth, job["prompt"], strength=0.99, steps=self.steps, seed=job["seed"],
                                      cache=self.cache, **kw)
            base = os.path.join(self.work, "gen", job["name"])
            P.atomic_save(Image.fromarray(res.round().clip(0, 255).astype(np.uint8)), base + ".png")
            np.save(base + "_soft.npy", (soft * 255).astype(np.uint8))
            np.save(base + "_base.npy", a.round().clip(0, 255).astype(np.uint8))
            Image.fromarray((np.clip(depth, 0, 1) * 255).astype(np.uint8)).save(base + "_guide.png")
            self.state["params"][job["name"]] = {**job, **{k: v for k, v in geo.items()}, "steps": self.steps,
                                                 "model": LG.SDXL_INPAINT, "revision": LG.SDXL_REVISION,
                                                 "controlnet": HY.CN_DEPTH, "controlnetRevision": HY.CN_DEPTH_REVISION,
                                                 "seconds": round(time.time() - t, 1)}
            self.state["done"][key] = fp
            self.state["done"].pop(job["name"] + ":fin", None)
            self.save()
            self.log(f"generated {job['name']} in {time.time() - t:.0f}s")

    def finish(self, birefnet=True):
        HY.release()
        for job in self.jobs:
            key = job["name"] + ":fin"
            if self.state["done"].get(key) == VERSION or not os.path.exists(os.path.join(self.work, "gen", job["name"] + ".png")):
                continue
            base = os.path.join(self.work, "gen", job["name"])
            res = np.asarray(Image.open(base + ".png").convert("RGB")).astype(np.float32)
            soft = np.load(base + "_soft.npy").astype(np.float32) / 255
            a = np.load(base + "_base.npy").astype(np.float32)
            src, an = self.master(job["g"])
            an_v = self.state["params"][job["name"]].get("anchors", an)
            ref, _ = P.reference_skin(src, an)
            orig = LG.on_grey(a)
            H, W = res.shape[:2]
            yy = np.mgrid[0:H, 0:W][0]
            # 1. seam harmonisation (head–neck join): offset measured on the original skin inside the mask edge
            lab = P.to_lab(res)
            fam = HY.skin_family(lab, ref) & (yy < an_v["chin"][1] + (0.6 * (an_v["chin"][1] - an_v["top"][1])))
            res2, seam_off = HY.harmonize(res, orig, soft, fam & (a[..., 3] > 250))
            # 2. skin colour toward the head's own skin (chroma fully, lightness half), edited skin only
            lab = P.to_lab(res2)
            sk = P.skin_pixels(lab, ref, soft > 0.5)
            if sk.sum() > 500:
                shift = ref - np.median(lab[sk], 0)
                shift[0] *= 0.5
                w = (P.skin_pixels(lab, ref, soft > 0.02).astype(np.float32) * soft)[..., None]
                res2 = res2 * (1 - w) + P.from_lab(lab + shift) * w
            # 3. alpha: own grey key where edited (BiRefNet only for comparison), the source alpha where not
            keep = soft <= 0
            alpha = HY.key_alpha(res2, keep=keep, keep_alpha=a[..., 3])
            cmp = {}
            if birefnet:
                bir = LG.remove_bg(res2.round().clip(0, 255).astype(np.uint8))[..., 3].astype(np.float32)
                ed = soft > 0.5
                a1, b1 = alpha[ed] > 127, bir[ed] > 127
                cmp = {"keyVsBiRefNetIoU": round(float((a1 & b1).sum() / max((a1 | b1).sum(), 1)), 4),
                       "keyVsBiRefNetMeanAbs": round(float(np.abs(alpha[ed] - bir[ed]).mean() / 255), 4)}
            rgb = HY.unmix(res2, alpha)
            rgba = np.dstack([rgb, alpha]).round().clip(0, 255).astype(np.uint8)
            rgba[alpha < 1, :3] = 0
            rgba[keep] = a.astype(np.uint8)[keep]  # never-masked pixels: the source, bit for bit
            P.atomic_save(Image.fromarray(rgba, "RGBA"), os.path.join(self.work, "rgba", job["name"] + ".png"))
            self.state["params"][job["name"]].update({"seamOffsetMean": round(seam_off, 2), **cmp})
            self.state["done"][key] = VERSION
            self.save()
            self.log(f"finished {job['name']} {cmp}")

    def qa(self):
        out = {}
        for job in self.jobs:
            p = os.path.join(self.work, "rgba", job["name"] + ".png")
            if not os.path.exists(p):
                continue
            img = np.asarray(Image.open(p).convert("RGBA")).astype(np.float32)
            base = os.path.join(self.work, "gen", job["name"])
            soft = np.load(base + "_soft.npy").astype(np.float32) / 255
            a = np.load(base + "_base.npy").astype(np.float32)
            src, an = self.master(job["g"])
            prm = self.state["params"][job["name"]]
            an_v = prm.get("anchors", an)
            ref, _ = P.reference_skin(src, an)
            m = {}
            al = img[..., 3]
            grey = LG.on_grey(img)
            ag = LG.on_grey(a)
            x0, y0, x1, y1 = P.core_box(an_v)
            m["coreMaxDiff"] = float(np.abs(grey[int(y0):int(y1), int(x0):int(x1)] - ag[int(y0):int(y1), int(x0):int(x1)]).max())
            m.update(HY.artifacts(img, ag, soft, ref))
            # geometry: widths at rows below the chin (bust) / at shoulder, waist, hip rows (full), and the silhouette
            # IoU with the aligned guide target
            gm = np.asarray(Image.open(base + "_guide.png").convert("L")) > 10
            rows = yy_rows(job, an_v, prm, self.guides)
            m["widths"] = {k: (int(((al[y] > 127)).sum()) if 0 <= y < al.shape[0] else None) for k, y in rows.items()}
            below = np.arange(al.shape[0])[:, None] > an_v["chin"][1] + 60
            A1, G1 = (al > 127) & below, gm & below
            m["guideSilhouetteIoU"] = round(float((A1 & G1).sum() / max((A1 | G1).sum(), 1)), 4)
            m["skinDE"] = None
            lab = P.to_lab(img[..., :3])
            sk = P.skin_pixels(lab, ref, (soft > 0.5) & (al > 250))
            if sk.sum() > 500:
                m["skinDE"] = round(float(np.linalg.norm(np.median(lab[sk], 0) - ref)), 2)
            status, fails, reviews = HY.judge(m)
            if m["coreMaxDiff"] > 1:
                status, fails = "fail", fails + ["identity core changed"]
            if m["skinDE"] is not None and m["skinDE"] > 6:
                status, fails = "fail", fails + [f"skinDE {m['skinDE']}"]
            r = {"name": job["name"], "status": status, "fails": fails, "reviews": reviews, "metrics": m}
            P.write_json(r, os.path.join(self.work, "qa", job["name"] + ".json"))
            out[job["name"]] = r
            self.log(f"qa {job['name']}: {status} {fails + reviews}")
        return out

    def sheets(self, qa):
        font = None
        for g in ("m", "f"):
            for kind, names, title in (
                    ("bust", [f"{g}_bust_base_{b}" for b in BUILDS[g]], "corporature busto"),
                    ("tee", [f"{g}_bust_tee_{b}" for b in TEE_BUILDS[g]], "stessa t-shirt su corporature diverse"),
                    ("full", [f"{g}_full_base_{b}" for b in FULL_BUILDS[g]], "figura intera")):
                tiles = []
                for n in names:
                    p = os.path.join(self.work, "rgba", n + ".png")
                    if not os.path.exists(p):
                        continue
                    im = Image.open(p).convert("RGBA")
                    bg = Image.new("RGBA", im.size, (236, 236, 236, 255))
                    bg.alpha_composite(im)
                    tw = 300
                    th = int(tw * im.size[1] / im.size[0])
                    t = Image.new("RGB", (tw, th + 40), (255, 255, 255))
                    t.paste(bg.convert("RGB").resize((tw, th), Image.LANCZOS), (0, 40))
                    d = ImageDraw.Draw(t)
                    q = qa.get(n, {})
                    d.text((6, 4), f"{n.split('_')[-1]}  {q.get('status', '?').upper()}", fill=(0, 0, 0), font=font)
                    d.text((6, 20), ", ".join((q.get("fails", []) + q.get("reviews", []))[:2])[:48], fill=(160, 0, 0), font=font)
                    tiles.append(t)
                if not tiles:
                    continue
                cols = min(len(tiles), 4)
                rows_n = (len(tiles) + cols - 1) // cols
                tw, th = tiles[0].size
                sheet = Image.new("RGB", (tw * cols, th * rows_n + 30), (255, 255, 255))
                ImageDraw.Draw(sheet).text((8, 8), f"EVOLV pilota V3 — {g.upper()} — {title} (SDXL {self.steps} passi + ControlNet depth + guida MPFB2)", fill=(0, 0, 0))
                for i, t in enumerate(tiles):
                    sheet.paste(t, ((i % cols) * tw, 30 + (i // cols) * th))
                sheet.save(os.path.join(self.work, "sheets", f"{g}_{kind}.jpg"), quality=90)


def yy_rows(job, an, prm, gd):
    if job["view"] == "bust":
        c = int(an["chin"][1])
        return {"neck": c + 120, "shoulder": c + 280, "chest": c + 480, "lower": c + 700}
    info = json.load(open(guide_paths(gd, job["g"], job["build"], "full")[2]))
    A = info["full"]["anchors_px"]
    ysh = (A["shoulderL"][1] + A["shoulderR"][1]) / 2
    return {"shoulder": int(ysh + 0.04 * (A["pelvis"][1] - ysh)), "waist": int(ysh + 0.62 * (A["pelvis"][1] - ysh)),
            "hip": int(A["pelvis"][1] + 0.06 * ((A["kneeL"][1] + A["kneeR"][1]) / 2 - A["pelvis"][1]))}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", required=True)
    ap.add_argument("--guides", required=True)
    ap.add_argument("--steps", type=int, default=25)
    ap.add_argument("--cache")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--stage", default="all", choices=["all", "generate", "finish", "qa"])
    ap.add_argument("--no-birefnet", action="store_true")
    a = ap.parse_args(argv)
    p = PilotV3(a.work, a.guides, a.steps, a.cache, a.only, log=lambda s: print(s, flush=True))
    if a.stage in ("all", "generate"):
        p.generate()
    if a.stage in ("all", "finish"):
        p.finish(birefnet=not a.no_birefnet)
    if a.stage in ("all", "finish", "qa"):
        p.sheets(p.qa())


if __name__ == "__main__":
    main()
