"""V7.1 asset folder + reference compositor (the expected pixels the engine must reproduce).

assets   writes W/assets/: bases (head included), head/body split rows, layers (head group on the bust canvas, placed on
         the full figure by the head affine), derived eye colours, skin-tone variants, and assets.json describing all.
compose  compose(assets_json, g, view, build, look) -> RGBA, in the engine's layer order:
         base(tone) · shoes · bottom · top · bodyAcc · eyes · beard · hairFront · headAcc

usage: compose_v71.py assets --work W
"""
import argparse, json, os, shutil, sys
import numpy as np
import cv2
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import graft as GR  # noqa: E402
import v71_bases as VB  # noqa: E402

ORDER = ["shoes", "bottom", "top", "bodyAcc", "eyes", "beard", "hairFront", "headAcc"]
HEAD_SLOTS = {"eyes", "beard", "hairFront", "headAcc"}


def head_affine(w, g, view, build):
    """master px -> canvas px for this base (as the V6 base placed the master)."""
    M, an = GR.master(g)
    B = np.asarray(Image.open(os.path.join(w, "refs", f"{g}_{view}_{build}_base.png")).convert("RGBA"))
    _, A = GR.match_core(GR.flat(B), M, an)
    return A


def assets(w, out=None):
    out = out or os.path.join(w, "assets")
    for sub in ("bases", "layers", "eyes"):
        os.makedirs(os.path.join(out, sub), exist_ok=True)
    AN = {}
    J = {"version": "v7.1", "canvas": {"full": [1024, 2048], "wbust": [1536, 1536]}, "chestY": 1300,
         "bases": {}, "split": {}, "headAffine": {}, "layers": [], "eyes": [], "tones": {},
         "_doc": "bases include the master head (exact pixels). split rows: above rampTop the base equals the master; a head "
                 "layer fades rampTop->rampBottom, the body keeps alpha from rampTop down. headAffine: master px -> canvas px "
                 "[a,b,c,d,e,f] (x' = a x + c y + e, y' = b x + d y + f). Head-group layers are authored on the bust canvas "
                 "(space 'wbust'); 'full' copies are placed with headAffine(full) o headAffine(wbust)^-1. box = [x,y,w,h]."}
    q = os.path.join(w, "qa_work", "rgba")
    for g, b, v, n in VB.names():
        p = os.path.join(q, n + ".png")
        if not os.path.exists(p):
            continue
        shutil.copy(p, os.path.join(out, "bases", n + ".png"))
        J["bases"].setdefault(g, {}).setdefault(v, {})[b] = f"bases/{n}.png"
        m = json.load(open(os.path.join(w, "graft", n, "meta.json")))
        y0 = m["chin"][1] - 0.30 * m["io"]
        J["split"][n] = {"rampTop": int(y0 - 0.55 * m["io"]), "rampBottom": int(y0 - 0.30 * m["io"])}
        A = head_affine(w, g, v, b)
        J["headAffine"][n] = [A[0, 0], 0.0, 0.0, A[1, 1], A[0, 2], A[1, 2]]
    # layers
    L = json.load(open(os.path.join(w, "layers.json"))) if os.path.exists(os.path.join(w, "layers.json")) else {}
    for lid, r in L.items():
        if r.get("status") == "empty" or "src" not in r:
            continue
        shutil.copy(os.path.join(w, r["src"]), os.path.join(out, "layers", lid + ".png"))
        g = r["g"]
        kind = lid.split("@")[0].split("_", 2)[2]  # e.g. hair_b, hair_b~chestnut, top_white (@build: V7.1b extreme builds)
        rec = {"id": kind, "g": g, "slot": r["slot"], "space": "wbust" if r["view"] == "bust" else "full",
               "build": None if r["slot"] in HEAD_SLOTS else r.get("build", "medium"), "src": f"layers/{lid}.png", "box": r["box"],
               "metrics": {k: r[k] for k in ("driftOutside_meanDE", "driftOutside_p99DE", "editShiftPx", "layerPx")}}
        if r["slot"] in HEAD_SLOTS:
            rec["space"] = "wbust"
            # full-figure copy via the head affine
            for build in VB.BUILDS[g]:
                pass
            A_b, A_f = head_affine(w, g, "wbust", "medium"), head_affine(w, g, "full", "medium")
            T = GR.compose(A_f, GR.inv(A_b))
            lay = np.asarray(Image.open(os.path.join(w, r["src"])).convert("RGBA"))
            x, y, ww, hh = r["box"]
            full = np.zeros((2048, 1024, 4), np.uint8)
            Tm = np.float32([[T[0, 0], 0, T[0, 0] * x + T[0, 2]], [0, T[1, 1], T[1, 1] * y + T[1, 2]]])
            full = cv2.warpAffine(lay, Tm, (1024, 2048), flags=cv2.INTER_AREA, borderValue=(0, 0, 0, 0))
            ys, xs = np.where(full[..., 3] > 2)
            if len(xs):
                bx = [int(xs.min()) // 4 * 4, int(ys.min()) // 4 * 4]
                bx += [min(1024, -(-(int(xs.max()) + 1) // 4) * 4) - bx[0], min(2048, -(-(int(ys.max()) + 1) // 4) * 4) - bx[1]]
                fn = f"layers/{lid}@full.png"
                Image.fromarray(full[bx[1]:bx[1] + bx[3], bx[0]:bx[0] + bx[2]], "RGBA").save(os.path.join(out, fn))
                rec["full"] = {"src": fn, "box": bx}
        tj = os.path.join(w, "tones.json")
        if os.path.exists(tj) and r["slot"] in ("beard", "hairFront", "top", "bodyAcc"):  # glasses: no skin left in the layer
            import layers_v71 as LV
            for key, tr in json.load(open(tj)).items():
                tg, t = key.split("~")
                if tg != g:
                    continue
                rec.setdefault("tones", {})[t] = {}
                for which, s_, bx in (("main", rec["src"], rec["box"]), ("full", rec.get("full", {}).get("src"), rec.get("full", {}).get("box"))):
                    if not s_:
                        continue
                    lay = np.asarray(Image.open(os.path.join(out, s_)).convert("RGBA"))
                    fn = s_.replace(".png", f"~{t}.png")
                    cv_ = "full" if which == "full" or rec.get("space") == "full" else "wbust"
                    bd = rec.get("build") or "medium"
                    if (g, cv_, bd) not in AN:  # master anchors on the base of that canvas and build
                        AN[(g, cv_, bd)] = LV.anchors_on(LV.rgba(LV.finals(w, g, bd)[1 if cv_ == "full" else 0]), g)[0]
                    a0 = AN[(g, cv_, bd)]
                    an = {k: ([v[0] - bx[0], v[1] - bx[1]] if isinstance(v, list) else v) for k, v in a0.items()}
                    Image.fromarray(LV.tone_layer(lay, g, tr["lut"], an, tr.get("cmax"), regions=r["slot"] in ("beard", "hairFront")), "RGBA").save(os.path.join(out, fn))
                    rec["tones"][t][which] = {"src": fn, "box": bx}
        J["layers"].append(rec)
    # derived eye colours (colour.py, from the master): master px -> canvas
    D = json.load(open(os.path.join(w, "derived", "derived.json")))["layers"]
    for d in D:
        if d["slot"] != "eyeColor" or d["id"] not in ("green", "blue"):
            continue
        g = d["gender"]
        lay = np.asarray(Image.open(os.path.join(w, "derived", d["src"])).convert("RGBA"))
        rec = {"id": "eyes_" + d["id"], "g": g, "slot": "eyes", "space": "wbust", "build": None}
        for v in ("wbust", "full"):
            A = head_affine(w, g, v, "medium")
            s = A[0, 0]
            X, Y = s * d["x"] + A[0, 2], s * d["y"] + A[1, 2]
            cw, ch = (1536, 1536) if v == "wbust" else (1024, 2048)
            Tm = np.float32([[s, 0, X], [0, s, Y]])
            big = cv2.warpAffine(lay, Tm, (cw, ch), flags=cv2.INTER_AREA if s < 1 else cv2.INTER_LINEAR, borderValue=(0, 0, 0, 0))
            ys, xs = np.where(big[..., 3] > 0)
            bx = [int(xs.min()) // 4 * 4, int(ys.min()) // 4 * 4]
            bx += [-(-(int(xs.max()) + 1) // 4) * 4 - bx[0], -(-(int(ys.max()) + 1) // 4) * 4 - bx[1]]
            fn = f"eyes/{g}_{d['id']}@{v}.png"
            Image.fromarray(big[bx[1]:bx[1] + bx[3], bx[0]:bx[0] + bx[2]], "RGBA").save(os.path.join(out, fn))
            if v == "wbust":
                rec.update(src=fn, box=bx)
            else:
                rec["full"] = {"src": fn, "box": bx}
        J["layers"].append(rec)
    # skin tones (medium sample)
    tdir = os.path.join(w, "tones")
    if os.path.isdir(tdir):
        os.makedirs(os.path.join(out, "tones"), exist_ok=True)
        for fn in sorted(os.listdir(tdir)):
            shutil.copy(os.path.join(tdir, fn), os.path.join(out, "tones", fn))
            n, t = fn[:-4].split("~")
            J["tones"].setdefault(n, {})[t] = f"tones/{fn}"
    json.dump(J, open(os.path.join(out, "assets.json"), "w"), indent=1)
    print(json.dumps({"bases": sum(len(b) for v in J["bases"].values() for b in v.values()), "layers": len(J["layers"]),
                      "tones": sum(len(v) for v in J["tones"].values())}))


def compose(root, g, view, build, look):
    """look: {"tone": "light", "top": "top_white", "bottom": ..., "shoes": ..., "bodyAcc": ..., "eyes": "eyes_green",
    "beard": "beard_1", "hairFront": "hair_b~chestnut", "headAcc": "glasses"} (missing = the base's own)."""
    J = json.load(open(os.path.join(root, "assets.json")))
    n = f"{g}_{view}_{build}"
    src = J["tones"].get(n, {}).get(look.get("tone")) or J["bases"][g][view][build]
    out = np.asarray(Image.open(os.path.join(root, src)).convert("RGBA")).astype(np.float32)
    for slot in ORDER:
        want = look.get(slot)
        if not want:
            continue
        for r in J["layers"]:
            if r["g"] != g or r["slot"] != slot or r["id"] != want:
                continue
            if slot not in HEAD_SLOTS and r["space"] != view:
                continue
            tv = r.get("tones", {}).get(look.get("tone"), {})
            if slot in HEAD_SLOTS:
                s, b = (r["src"], r["box"]) if view == "wbust" else (r["full"]["src"], r["full"]["box"])
                k = "main" if view == "wbust" else "full"
                if k in tv:
                    s, b = tv[k]["src"], tv[k]["box"]
            else:
                if r["space"] != view or r.get("build") not in (None, build):
                    continue
                s, b = r["src"], r["box"]
                if "main" in tv:
                    s, b = tv["main"]["src"], tv["main"]["box"]
            L = np.asarray(Image.open(os.path.join(root, s)).convert("RGBA")).astype(np.float32)
            x, y, ww, hh = b
            a = L[..., 3:4] / 255
            reg = out[y:y + hh, x:x + ww]
            ao = reg[..., 3:4] / 255
            an = a + ao * (1 - a)
            reg[..., :3] = (L[..., :3] * a + reg[..., :3] * ao * (1 - a)) / np.maximum(an, 1e-6)
            reg[..., 3:4] = an * 255
            break
    return out.round().clip(0, 255).astype(np.uint8)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("step")
    ap.add_argument("--work", required=True)
    ap.add_argument("--out", help="assets folder (default WORK/assets)")
    a = ap.parse_args()
    {"assets": lambda: assets(a.work, a.out)}[a.step]()
