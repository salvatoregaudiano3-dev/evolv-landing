#!/usr/bin/env python3
"""EVOLV avatar body & engine refinement V5 (validation, not production): AVATAR_BODY_V5.md.

V4 pipeline (MPFB2 guide → depth-shaded colour-layout init → SDXL inpainting, master head bit-exact) plus a POSE
guide: an OpenPose skeleton drawn from the MPFB2 anchors of the same guide (shoulders, elbows, wrists, hips, knees,
ankles) conditions the generation through an OpenPose SDXL ControlNet, so the arms stay where the guide puts them
(V4: 6 of 8 female figures came out with the arms behind the back). Depth acts through the init (the volumes are
shaded by the MPFB2 depth) and the silhouette mask; pose acts through the ControlNet.

Also: negative prompt for watches/bracelets/jewellery (V4: watches on 3 male figures), and the V5 skin match
(finish stage, see skin_match()).

  python3 -I scripts/avatar/pilot_v5.py --work DIR --guides V5_GUIDES [--steps 25] [--only NAME ...]
            [--pose-scale 0.6] [--pose-end 0.8] [--stage all]
"""
import argparse
import hashlib
import json
import os
import sys
import time

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hybrid as HY  # noqa: E402
import localgen as LG  # noqa: E402
import pilot as P  # noqa: E402
import pilot_v3 as V3  # noqa: E402
import pilot_v4 as V4  # noqa: E402

BUILDS = V3.BUILDS
NEGATIVE = LG.NEGATIVE + (", watch, wristwatch, bracelet, jewelry, ring, necklace, arms behind back, hands behind back,"
                          " hidden hands, crossed arms, hands in pockets, stripes, belt, grey shirt, logo")
WORDS = dict(V4.WORDS)
# V4: "very slender ... thin arms" still gave muscular arms on the man; say what the arms look like, not the gym
WORDS["stocky"] = "a stocky compact build, thick neck, broad shoulders, thick arms, solid waist"
WORDS["very-full"] = "very full plus-size build, round belly, full arms and thighs, broad shoulders"
WORDS["very-slim"] = "a very slender frame, thin soft arms without visible muscle, thin legs, narrow shoulders"
OUTFIT = "solid black crew-neck t-shirt, black knee-length shorts, barefoot"  # V4 wording: 20 CLIP tokens
SKIN_VERSION = 2


def jobs(seed_off=3):
    out = []
    for g in ("m", "f"):
        for b in BUILDS[g]:
            out.append({"name": f"{g}_full_{b}", "g": g, "build": b, "view": "full", "seed": V3.SEED + seed_off,
                        "margin": 16, "strength": 0.96, "neck_keep": 0.12,
                        "prompt": (f"full body photo of the same {P.PERSON[g]} standing, front view, arms at the sides "
                                   f"slightly away from the body, both hands visible, {WORDS[b]}, {OUTFIT}, even skin "
                                   f"tone, photorealistic, soft studio light, light grey background")})
        for b in BUILDS[g]:
            out.append({"name": f"{g}_wbust_{b}", "g": g, "build": b, "view": "bust", "seed": V3.SEED + 1, "wide": True,
                        "size": [1024, 1024],
                        "prompt": f"portrait of the same {P.PERSON[g]} with {WORDS[b]}, wearing {V4.TEE}, {P.DIGNITY}, {P.STYLE}"})
    return out


def pose_image(geo, info_anchors, W, H):
    """The skeleton from the MPFB2 anchors; the face points from the master head as placed on the canvas."""
    A = dict(info_anchors)
    an = geo.get("anchors") or {}
    for k in ("eyeL", "eyeR", "mouth"):
        if k in an:
            A[k] = an[k]
    # OpenPose R* = image left, as the MPFB2 anchors (eyeR x < eyeL x); the master's names may be mirrored
    if "eyeL" in an and "eyeR" in an:
        A["eyeR"], A["eyeL"] = sorted([an["eyeL"], an["eyeR"]], key=lambda p: p[0])
    return HY.openpose_image(A, W, H)


def skin_match(img, soft, A, ref, chin_y, garment=None):
    """V5 skin uniformity: per region (neck, arms, legs) the median Lab of the generated skin is moved to the face's
    (lightness 85 %: a limb further from the light may stay a touch darker), as a smooth field (normalised Gaussian
    spread of the regional shifts) so hands follow their arm and no region edge shows. Only edited pixels (soft)
    that read as skin of THEIR region (hue near the region's own median) move: the garment and the head do not."""
    from scipy.ndimage import gaussian_filter
    import qa_v5 as Q
    H, W = img.shape[:2]
    lab = P.to_lab(img[..., :3])
    al = img[..., 3] > 200
    C = np.hypot(lab[..., 1], lab[..., 2])
    cand = al & (soft > 0.3) & (lab[..., 0] > 15) & (C > 8)
    cand[:int(chin_y) + 10] = False
    if garment is not None:
        cand &= ~garment
    regions = Q.regions_of(A, H, W)
    regions.pop("neck", None)  # the neck is matched to the head by the seam harmonisation (V3 finish), not here
    num = np.zeros((H, W, 3), np.float32)
    den = np.zeros((H, W), np.float32)
    shifts = {}
    for k, reg in regions.items():
        r = reg & cand
        if r.sum() < 300:
            continue
        med = np.median(lab[r], 0)
        own = r & (np.hypot(lab[..., 1] - med[1], lab[..., 2] - med[2]) < 16) & (np.abs(lab[..., 0] - med[0]) < 30)
        if own.sum() < 300:
            continue
        med = np.median(lab[own], 0)
        sh = (ref - med) * np.array([0.85, 1.0, 1.0])
        shifts[k] = [round(float(v), 2) for v in sh]
        num += own[..., None] * sh
        den += own
    if not shifts:
        return img, shifts
    sig = 0.02 * (A["ground"][1] - A["top"][1])
    field = np.stack([gaussian_filter(num[..., i], sig) for i in range(3)], -1) / np.maximum(gaussian_filter(den, sig), 1e-4)[..., None]
    # which pixels move: skin-like relative to the local corrected colour, inside the edit
    tgt = lab + field
    skinlike = cand & (np.hypot(tgt[..., 1] - ref[1], tgt[..., 2] - ref[2]) < 18)
    w = (gaussian_filter(skinlike.astype(np.float32), 1.5) * np.clip(soft, 0, 1))[..., None]
    out = img.copy()
    out[..., :3] = img[..., :3] * (1 - w) + P.from_lab(tgt) * w
    return out, shifts


def decontaminate(img, chin_y):
    """Edge colour decontamination below the chin: a semi-transparent pixel takes the colour of the nearest opaque
    figure pixel (the grey key leaves backdrop-light colour in the fringe: a light halo on a dark app background).
    Alpha is unchanged; the head (master pixels) is untouched."""
    from scipy.ndimage import distance_transform_edt
    a = img[..., 3]
    solid = a >= 250
    _, (iy, ix) = distance_transform_edt(~solid, return_indices=True)
    fix = (a > 0) & (a < 250)
    fix[:int(chin_y) + 20] = False
    out = img.copy()
    out[fix, :3] = img[iy[fix], ix[fix], :3]
    return out


class PilotV5(V4.PilotV4):
    def __init__(self, work, guides, steps=25, cache=None, only=None, log=print, pose_scale=0.6, pose_end=0.8,
                 seed_off=3):
        super().__init__(work, guides, steps, cache, None, log)
        self.jobs = [j for j in jobs(seed_off) if not only or j["name"] in only]
        self.pose_scale, self.pose_end = pose_scale, pose_end

    def fingerprint(self, job):
        return hashlib.sha256(json.dumps([job, self.steps, V3.VERSION, LG.SDXL_REVISION, HY.CN_MODELS["pose"],
                                          self.pose_scale, self.pose_end, NEGATIVE], sort_keys=True).encode()).hexdigest()[:16]

    def adopt(self, other_work, name, note):
        """Reuse an image already generated in another work dir (same guide, seed and pose settings, earlier prompt
        wording) instead of generating it again; the params record where it came from."""
        import shutil
        o = json.load(open(os.path.join(other_work, "state.json")))
        for f in os.listdir(os.path.join(other_work, "gen")):
            if f.startswith(name + "_") or f == name + ".png":
                shutil.copy(os.path.join(other_work, "gen", f), os.path.join(self.work, "gen", f))
        job = next(j for j in self.jobs if j["name"] == name)
        self.state["params"][name] = {**o["params"][name], "adoptedFrom": other_work, "adoptNote": note}
        self.state["done"][name + ":gen"] = self.fingerprint(job)
        self.state["done"].pop(name + ":fin", None)
        self.save()

    def generate(self):
        for job in self.jobs:
            fp = self.fingerprint(job)
            key = job["name"] + ":gen"
            if self.state["done"].get(key) == fp:
                continue
            t = time.time()
            a, depth, mask, geo, src, an = self.setup(job)
            H, W = depth.shape
            dp, mp, jp = V3.guide_paths(self.guides, job["g"], job["build"], job["view"])
            info = json.load(open(jp))
            view_an = info[job["view"]]["anchors_px"]
            pose = pose_image(geo, view_an, W, H) if job["view"] == "full" else None
            kw = {"window": 0, "size": tuple(job["size"])} if "size" in job else \
                ({"window": 0, "size": (768, 1536)} if job["view"] == "full" else {})
            garment = (V3.bust_setup if job["view"] == "bust" else V3.full_setup).garment
            init = V3.body_init(a, mask, depth, src, an, garment=garment)
            if job["view"] == "bust":  # the arms are cut by the frame: no pose to hold, plain inpainting (V4)
                res, soft = V3.inpaint_plain(init, mask, job["prompt"], self.steps, job["seed"], self.cache,
                                             strength=job.get("strength", 0.99), **kw)
            else:
                res, soft = HY.inpaint_cn(init, mask, pose, job["prompt"], strength=job.get("strength", 0.99),
                                          steps=self.steps, seed=job["seed"], cache=self.cache, which="pose",
                                          cn_scale=self.pose_scale, cn_end=self.pose_end, negative=NEGATIVE, **kw)
            base = os.path.join(self.work, "gen", job["name"])
            P.atomic_save(Image.fromarray(res.round().clip(0, 255).astype(np.uint8)), base + ".png")
            np.save(base + "_soft.npy", (soft * 255).astype(np.uint8))
            np.save(base + "_base.npy", a.round().clip(0, 255).astype(np.uint8))
            Image.fromarray(LG.on_grey(init).round().clip(0, 255).astype(np.uint8)).save(base + "_init.jpg", quality=85)
            Image.fromarray((np.clip(depth, 0, 1) * 255).astype(np.uint8)).save(base + "_guide.png")
            if pose is not None:
                Image.fromarray(pose).save(base + "_pose.png")
            self.state["params"][job["name"]] = {**job, **geo, "steps": self.steps, "model": LG.SDXL_INPAINT,
                                                 "revision": LG.SDXL_REVISION, "controlnet": HY.CN_MODELS["pose"][0],
                                                 "controlnetRevision": HY.CN_MODELS["pose"][1],
                                                 "poseScale": self.pose_scale, "poseEnd": self.pose_end,
                                                 "negative": NEGATIVE, "seconds": round(time.time() - t, 1)}
            self.state["done"][key] = fp
            self.state["done"].pop(job["name"] + ":fin", None)
            self.save()
            self.log(f"{job['name']}: {time.time() - t:.0f}s")


    def finish(self, birefnet=False):
        super().finish(birefnet=False)
        os.makedirs(os.path.join(self.work, "rgba_raw"), exist_ok=True)
        for job in self.jobs:
            fin = self.state["done"].get(job["name"] + ":fin")
            key = job["name"] + ":skin"
            p = os.path.join(self.work, "rgba", job["name"] + ".png")
            if fin is None or self.state["done"].get(key) == [fin, SKIN_VERSION] or not os.path.exists(p):
                continue
            raw = os.path.join(self.work, "rgba_raw", job["name"] + ".png")
            if self.state["done"].get(key, [None])[0] != fin or not os.path.exists(raw):
                os.replace(p, raw)
            img = np.asarray(Image.open(raw).convert("RGBA")).astype(np.float32)
            base = os.path.join(self.work, "gen", job["name"])
            soft = np.load(base + "_soft.npy").astype(np.float32) / 255
            a, depth, mask, geo, src, an = self.setup(job)
            garment = (V3.bust_setup if job["view"] == "bust" else V3.full_setup).garment
            A = self.view_anchors(job)
            ref, _ = P.reference_skin(src, an)
            out, shifts = skin_match(img, soft, A, ref, geo["anchors"]["chin"][1] if "anchors" in geo else an["chin"][1],
                                     garment if job["view"] == "full" else None)
            out = decontaminate(out, geo["anchors"]["chin"][1] if "anchors" in geo else an["chin"][1])
            P.atomic_save(Image.fromarray(out.round().clip(0, 255).astype(np.uint8), "RGBA"), p)
            self.state["params"][job["name"]]["skinShift"] = shifts
            self.state["done"][key] = [fin, SKIN_VERSION]
            self.save()
            self.log(f"skin {job['name']}: {shifts}")

    def sheets(self, qa):
        """V5 boards: per gender the 8 dressed full figures and the 8 busts (wide 1536 canvas), QA verdict on each."""
        from PIL import ImageDraw, ImageFont
        def font(n, bold=False):
            try:
                return ImageFont.truetype(f"/usr/share/fonts/truetype/dejavu/DejaVuSans{'-Bold' if bold else ''}.ttf", n)
            except OSError:
                return None
        for g in ("m", "f"):
            for kind, tw, title in (("full", 250, "8 corporature, figura intera 1024×2048, stesso abbigliamento, seme e prompt"),
                                    ("wbust", 340, "8 corporature, busto su tela 1536×1536 (testa invariata)")):
                tiles = []
                for b in BUILDS[g]:
                    n = f"{g}_{kind}_{b}"
                    pth = os.path.join(self.work, "rgba", n + ".png")
                    if not os.path.exists(pth):
                        continue
                    im = Image.open(pth).convert("RGBA")
                    bg = Image.new("RGBA", im.size, (236, 236, 236, 255))
                    bg.alpha_composite(im)
                    th = int(tw * im.size[1] / im.size[0])
                    t = Image.new("RGB", (tw, th + 56), (255, 255, 255))
                    t.paste(bg.convert("RGB").resize((tw, th), Image.LANCZOS), (0, 56))
                    d = ImageDraw.Draw(t)
                    q = qa.get(n, {})
                    col = {"pass": (20, 120, 40), "review": (170, 110, 0), "fail": (170, 20, 20)}.get(q.get("status"), (0, 0, 0))
                    d.text((6, 4), f"{b}", fill=(0, 0, 0), font=font(18, True))
                    d.text((6, 28), f"QA {q.get('status', '?')}", fill=col, font=font(15))
                    tiles.append(t)
                if not tiles:
                    continue
                w, h = tiles[0].size
                sheet = Image.new("RGB", (w * len(tiles), h + 48), (255, 255, 255))
                ImageDraw.Draw(sheet).text((8, 10), f"EVOLV V5 — {'uomo' if g == 'm' else 'donna'} — {title}", fill=(0, 0, 0), font=font(24, True))
                for i, t in enumerate(tiles):
                    sheet.paste(t, (i * w, 48))
                sheet.save(os.path.join(self.work, "sheets", f"{g}_{kind}.jpg"), quality=90)

    def view_anchors(self, job):
        info = json.load(open(V3.guide_paths(self.guides, job["g"], job["build"], job["view"])[2]))
        return info[job["view"]]["anchors_px"]

    def qa(self):
        """V3 checks (identity core, artifacts, silhouette) + the V5 checks (qa_v5.py), same thresholds for all."""
        import qa_v5 as Q
        out = super().qa()
        for job in self.jobs:
            r = out.get(job["name"])
            if r is None:
                continue
            img = np.asarray(Image.open(os.path.join(self.work, "rgba", job["name"] + ".png")).convert("RGBA")).astype(np.float32)
            a, depth, mask, geo, src, an = self.setup(job)
            garment = (V3.bust_setup if job["view"] == "bust" else V3.full_setup).garment
            ref, _ = P.reference_skin(src, an)
            chin = geo["anchors"]["chin"][1] if "anchors" in geo else an["chin"][1]
            if job["view"] == "full":
                m = Q.checks(img, self.view_anchors(job), ref, garment, chin)
            else:
                m = Q.checks_bust(img, ref, chin)
            fl, rv = Q.judge_v5(m)
            r["metrics"]["v5"] = m
            r["fails"] += fl
            r["reviews"] += rv
            r["status"] = "fail" if r["fails"] else "review" if r["reviews"] else "pass"
            P.write_json(r, os.path.join(self.work, "qa", job["name"] + ".json"))
            self.log(f"qa5 {job['name']}: {r['status']} {r['fails'] + r['reviews']}")
        return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--work", required=True)
    ap.add_argument("--guides", required=True)
    ap.add_argument("--steps", type=int, default=25)
    ap.add_argument("--cache")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--pose-scale", type=float, default=0.6)
    ap.add_argument("--pose-end", type=float, default=0.8)
    ap.add_argument("--seed-off", type=int, default=3)
    ap.add_argument("--stage", default="all", choices=["all", "generate", "finish", "qa"])
    a = ap.parse_args(argv)
    p = PilotV5(a.work, a.guides, a.steps, a.cache, a.only, log=lambda s: print(s, flush=True),
                pose_scale=a.pose_scale, pose_end=a.pose_end, seed_off=a.seed_off)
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
