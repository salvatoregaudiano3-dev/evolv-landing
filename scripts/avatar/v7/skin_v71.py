"""V7.1 skin step: the klein body's skin brought to the master's own skin, with the V6 colour functions.

Why: the V6 QA on the first V7.1 finals failed 32/32, mostly on skinDE / regionDE (the klein body skin is 6–11 dE
from the master face). V6 had the same problem and solved it in its finish (pilot_v5: skin_match, chroma_to_model,
level_legs, keep_skin_median); V7.1 had no such step. The same functions are applied here, unchanged.

The edit mask: the V6 QA measures its seam checks (seamDE, seamLine) along the top edge of the V6 edit mask
(gen/NAME_soft.npy), which is where the V6 model's paint started. The V7.1 image is edited somewhere else: the
master head is exact down to chin - 0.30 io, the healed band follows, the klein body below. The V7.1 edit mask is
written here: soft = max(band, 1 - base alpha), on the figure. The V6 mask stays in gen/NAME_soft_v6.npy; the QA
is run with the V7.1 mask (the seam where it actually is). Thresholds are not touched.

usage: skin_v71.py --work V71WORK
"""
import argparse, json, os, shutil, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
AV = os.path.dirname(HERE)
sys.path.insert(0, AV)
sys.path.insert(0, HERE)


def soft71(work, n):
    """V7.1 edit mask (0 = the master's exact pixels, 1 = painted), uint8 like the V6 masks."""
    band = np.load(os.path.join(work, "graft", n, "band.npy")).astype(np.float32) / 255
    a = np.load(os.path.join(work, "qa_work", "gen", n + "_base.npy"))[..., 3].astype(np.float32) / 255
    return (np.maximum(band, 1 - a).clip(0, 1) * 255).round().astype(np.uint8)


def drop_backdrop(img, base_a):
    """klein's own backdrop and floor shadow kept as figure by the key (light neutral grey, darker than the 225
    backdrop): between arm and torso on the slim women, beside a foot on most figures. Light (L* > 45) neutral
    (chroma < 8) components outside the master (skin has chroma > 10, the black outfit L* < 35) that touch the
    transparent area or are >= 150 px become transparent, with a 2-px fringe of near-neutral pixels. Small isolated
    highlights (nails) stay."""
    import pilot as P
    from scipy.ndimage import binary_dilation, label
    lab = P.to_lab(img[..., :3])
    C = np.hypot(lab[..., 1], lab[..., 2])
    al = img[..., 3]
    cand = (al > 0) & (C < 8) & (lab[..., 0] > 45) & (base_a == 0)
    lb, n = label(cand)
    if not n:
        return img, 0
    sizes = np.bincount(lb.ravel())
    edge = binary_dilation(al < 8, iterations=3)
    keep = np.zeros(n + 1, bool)
    keep[np.unique(lb[cand & edge])] = True
    keep[sizes >= 150] = True
    keep[0] = False
    drop = keep[lb]
    drop |= binary_dilation(drop, iterations=2) & (C < 12) & (lab[..., 0] > 40) & (base_a == 0)
    out = img.copy()
    out[drop, 3] = 0
    return out, int(drop.sum())


def run(work):
    os.chdir(AV)
    import pilot_v5 as P5
    import pilot as P
    import qa_v5 as Q
    import qa_v6 as Q6
    q = os.path.join(work, "qa_work")
    guides = os.path.join(AV, "..", "..", "art", "avatar", "guides_v5")
    pv = P5.PilotV5(q, guides, log=lambda *a: None)
    raw = os.path.join(q, "rgba_graft")
    os.makedirs(raw, exist_ok=True)
    models, rep = {}, {}
    for job in pv.jobs:
        n = job["name"]
        p = os.path.join(q, "rgba", n + ".png")
        if not os.path.exists(os.path.join(work, "graft", n, "band.npy")) or not (os.path.exists(p) or os.path.exists(os.path.join(raw, n + ".png"))):
            continue
        if not os.path.exists(os.path.join(raw, n + ".png")):  # the graft output, kept once; every run starts from it
            shutil.copy(p, os.path.join(raw, n + ".png"))
        sp = os.path.join(q, "gen", n + "_soft.npy")
        v6p = os.path.join(q, "gen", n + "_soft_v6.npy")
        if not os.path.exists(v6p):
            os.replace(sp, v6p) if os.path.islink(sp) or os.path.exists(sp) else None
        s8 = soft71(work, n)
        np.save(sp, s8)
        soft = s8.astype(np.float32) / 255
        img = np.asarray(Image.open(os.path.join(raw, n + ".png")).convert("RGBA")).astype(np.float32)
        a, depth, mask, geo, src, an = pv.setup(job)
        A = pv.view_anchors(job)
        ref, _ = P.reference_skin(src, an)
        chin = geo["anchors"]["chin"][1] if "anchors" in geo else an["chin"][1]
        full = job["view"] == "full"
        garment = pv.garment_of(job)
        gar = garment if full else None
        img, dropped = drop_backdrop(img, a[..., 3])
        out, shifts =P5.skin_match(img, soft, A, ref, chin, gar, skip=(), ramp_rows=50)
        if full:  # as V6: a region whose QA colour distance gets worse is left as generated
            m0, m1 = Q.checks(img, A, ref, gar, chin), Q.checks(out, A, ref, gar, chin)
            worse = tuple(k for k in ("neck", "arms", "legs") if m1.get("regionDE_" + k) is not None
                          and m0.get("regionDE_" + k) is not None and m1["regionDE_" + k] > m0["regionDE_" + k])
            if worse:
                out, shifts = P5.skin_match(img, soft, A, ref, chin, gar, skip=worse, ramp_rows=50)
                shifts["skipped"] = list(worse)
        if job["g"] not in models:
            models[job["g"]] = Q6.skin_model(src.astype(np.float32), ref)
        out, shifts["chromaPx"] = P5.chroma_to_model(out, soft, ref, models[job["g"]], chin)
        if full:
            pre = out.copy()
            hip = A["pelvis"][1] if "pelvis" in A else A["kneeL"][1] - 200
            ank = max(A["ankleL"][1], A["ankleR"][1]) if "ankleL" in A else out.shape[0]
            out, shifts["legLevelPx"] = P5.level_legs(out, garment, ank, hip, soft)
            out, shifts["localMedianShift"] = P5.keep_skin_median(out, pre, soft, ref)
        shifts["backdropDroppedPx"] = dropped
        out[..., 3] = img[..., 3]
        keep = soft <= 0  # the master's pixels, bit for bit
        out[keep] = img[keep]
        P.atomic_save(Image.fromarray(out.round().clip(0, 255).astype(np.uint8), "RGBA"), p)
        rep[n] = shifts
        print(n, json.dumps(shifts)[:200], flush=True)
    json.dump(rep, open(os.path.join(work, "skin_report.json"), "w"), indent=1)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True)
    run(ap.parse_args().work)
