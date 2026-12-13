"""V7.1: the 32 bases (8 builds x 2 genders x {full figure, bust}) through the whole V7.1 pipeline.

  refs     V6 layouts (MPFB2 build guides with the master head, as the V6 canvas has them) flattened on grey
  genspec  batch spec of the klein "unify" generations (already valid V7 renders are reused, not regenerated)
  post1    key + register (full: head top / feet / centre on the V6 canvas; bust: face core on the master core),
           master head graft + heal crop for each; batch spec of the heal jobs
  post2    heal band pasted back; final RGBA into the QA work folder (same names and canvases as V6)
  qa       the unchanged V6 QA (pilot_v5.py --stage qa) on that folder

usage: v71_bases.py STEP --work DIR --v6 V6WORK
"""
import argparse, glob, json, os, shutil, subprocess, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import graft as GR  # noqa: E402
import post_v7 as PV  # noqa: E402

BUILDS = {"m": ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"],
          "f": ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"]}
WHO = {"m": ("man", "short dark hair"), "f": ("woman", "dark hair pulled back")}
FIX = ("Keep exactly the pose, body build, proportions, camera framing and position of image 1. Fitted plain black "
       "crew-neck t-shirt without logos, plain black shorts, barefoot. Natural, even skin on neck, arms and legs, "
       "realistic knees and hands. Soft even studio light, plain light grey seamless background.")
BF = ("Keep exactly the framing, head size and position, shoulders and chest-up crop of image 1. Fitted plain black "
      "crew-neck t-shirt without logos. Natural even skin on face and neck, no seam. Soft even studio light, plain "
      "light grey seamless background.")
# V7 renders validated in the first V7 session (same prompts, same seed): reused
REUSE = {"m_full_medium": "m_full_medium_k1.png", "m_full_very-full": "m_full_very-full_k1.png",
         "f_full_medium": "f_full_medium_k1.png", "m_wbust_medium": "m_bust_k1.png", "f_wbust_medium": "f_bust_k1.png"}


def names():
    for g in "mf":
        for b in BUILDS[g]:
            for v in ("full", "wbust"):
                yield g, b, v, f"{g}_{v}_{b}"


def grey(src, dst, crop_h=None):
    im = Image.open(src).convert("RGBA")
    bg = Image.new("RGBA", im.size, (225, 225, 225, 255))
    bg.alpha_composite(im)
    out = bg.convert("RGB")
    if crop_h:
        out = out.crop((0, 0, im.width, crop_h))
    out.save(dst)


def refs(work, v6, prev):
    os.makedirs(os.path.join(work, "refs"), exist_ok=True)
    for g, b, v, n in names():
        grey(os.path.join(v6, "rgba", n + ".png"), os.path.join(work, "refs", n + ".png"), 1320 if v == "wbust" else None)
        base = np.load(os.path.join(v6, "gen", n + "_base.npy")).clip(0, 255).astype(np.uint8)
        Image.fromarray(base, "RGBA").save(os.path.join(work, "refs", n + "_base.png"))
    for g in "mf":
        shutil.copy(os.path.join(prev, f"{g}_master_grey.png"), os.path.join(work, "refs", f"{g}_master_grey.png"))
    os.makedirs(os.path.join(work, "gen"), exist_ok=True)
    for n, f in REUSE.items():
        shutil.copy(os.path.join(prev, f), os.path.join(work, "gen", n + ".png"))


def job_for(g, b, v, n, seed=7):
    who, hair = WHO[g]
    if v == "full":
        p = (f"Recreate image 1 as one seamless, photorealistic full-body studio photograph. The same {who} as in "
             f"image 2: identical face, eyes, eyebrows, nose, mouth, jaw, {hair} and skin tone. {FIX}")
        w, h = 768, 1536
    else:
        p = (f"Recreate image 1 as one seamless photorealistic chest-up studio portrait. The same {who} as in "
             f"image 2: identical face, eyes, eyebrows, nose, mouth, jaw, {hair} and skin tone. {BF}")
        w, h = 1024, 880
    return {"id": "gen_" + n, "type": "gen", "prompt": p, "refs": [f"refs/{n}.png", f"refs/{g}_master_grey.png"],
            "w": w, "h": h, "seed": seed, "out": f"gen/{n}.png"}


def genspec(work):
    jobs = [job_for(g, b, v, n) for g, b, v, n in names()
            if not (n in REUSE and os.path.exists(os.path.join(work, "gen", n + ".png")))]
    json.dump(jobs, open(os.path.join(work, "gen_spec.json"), "w"), indent=1)
    print(len(jobs), "generation jobs")


def post1(work, v6):
    jobs, rep = [], {}
    for g, b, v, n in names():
        gp = os.path.join(work, "gen", n + ".png")
        if not os.path.exists(gp):
            continue
        d = os.path.join(work, "graft", n)
        os.makedirs(d, exist_ok=True)
        base = os.path.join(work, "refs", n + "_base.png")
        if v == "full":
            reg = os.path.join(d, "registered.png")
            rep[n] = {"register": PV.register(gp, os.path.join(v6, "rgba", n + ".png"), reg)}
            GR.prep(reg, base, g, d, "layout")
        else:
            GR.prep(gp, base, g, d, "face")
        rep.setdefault(n, {})["graft"] = json.load(open(os.path.join(d, "meta.json")))
        who = WHO[g][0]
        p = (f"Photorealistic studio photograph of a {who}'s chin, jaw and neck above a black crew-neck t-shirt: one "
             "continuous natural neck joining the jaw, the same skin tone and soft light as the face, natural shading "
             "under the jaw, no seam, no line, no colour step. Plain light grey background.")
        jobs.append({"id": "heal_" + n, "type": "heal", "prompt": p, "image": f"graft/{n}/crop.png",
                     "mask": f"graft/{n}/band.png", "refs": [f"refs/{g}_master_grey.png"], "strength": 0.75, "seed": 7,
                     "out": f"graft/{n}/heal.png"})
    json.dump(jobs, open(os.path.join(work, "heal_spec.json"), "w"), indent=1)
    json.dump(rep, open(os.path.join(work, "post1_report.json"), "w"), indent=1)
    print(len(jobs), "heal jobs")


def post2(work, v6):
    q = os.path.join(work, "qa_work")
    for sub in ("rgba", "rgba_graft", "gen", "qa"):
        os.makedirs(os.path.join(q, sub), exist_ok=True)
    shutil.copy(os.path.join(v6, "state.json"), os.path.join(q, "state.json"))
    for f in glob.glob(os.path.join(v6, "gen", "*")):  # V6 guides, bases, edit masks; not the V6 slimming warps
        t = os.path.join(q, "gen", os.path.basename(f))
        if not f.endswith("_slimf.npy") and not os.path.exists(t):
            os.symlink(f, t)
    done = 0
    for g, b, v, n in names():
        d = os.path.join(work, "graft", n)
        if os.path.exists(os.path.join(d, "heal.png")):
            GR.finish(d, os.path.join(d, "heal.png"), os.path.join(q, "rgba_graft", n + ".png"))  # skin_v71 -> rgba/
            done += 1
    print(done, "finals")


def qa(work):
    q = os.path.join(work, "qa_work")
    av = os.path.dirname(HERE)
    cmd = [sys.executable, "-I", os.path.join(av, "pilot_v5.py"), "--work", q, "--guides",
           os.path.join(av, "..", "..", "art", "avatar", "guides_v5"), "--stage", "qa"]
    subprocess.run(cmd, cwd=av, check=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("step")
    ap.add_argument("--work", required=True)
    ap.add_argument("--v6", required=True)
    ap.add_argument("--prev", help="first-session V7 folder (reused renders, master greys)")
    a = ap.parse_args()
    {"refs": lambda: refs(a.work, a.v6, a.prev), "genspec": lambda: genspec(a.work), "post1": lambda: post1(a.work, a.v6),
     "post2": lambda: post2(a.work, a.v6), "qa": lambda: qa(a.work)}[a.step]()
