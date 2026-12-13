"""Rewrite the stand-in folder (v71_standin.py) as a folder in the production layout of compose_v71.py (`"version": "v7.1"`):
bases/split/headAffine/tones/layers, so the importer's converter (v71_import.from_production) can be tested before the real
assets exist. Paths in the written assets.json are absolute (the files stay in the stand-in folder).

usage: v71_mock_production.py <standin dir> <out dir>"""
import json, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import v5 as V5  # noqa: E402

REV = {"m": {("hair", "slick"): "hair_c", ("hair", "buzz"): "hair_b", ("beard", "short"): "beard_2", ("beard", "stubble"): "beard_1", ("accessories", "glasses"): "glasses"},
       "f": {("hair", "long"): "hair_b", ("hair", "bob"): "hair_c", ("accessories", "glasses"): "glasses"},
       "*": {("top", "hoodie"): "top_olive", ("top", "longsleeve"): "top_white", ("bottom", "joggers"): "bottom_joggers", ("bottom", "leggings"): "bottom_jeans",
             ("shoes", "minimal"): "shoes_white", ("shoes", "trainers"): "shoes_run", ("accessories", "watch"): "watch"}}
MASTER = {"m": "warm", "f": "beige"}


def main(src, out):
    S = json.load(open(os.path.join(src, "assets.json")))
    src, out = os.path.abspath(src), os.path.abspath(out)
    ab = lambda p: p if os.path.isabs(p) else os.path.join(src, p)  # noqa: E731
    J = {"version": "v7.1", "canvas": {"full": [1024, 2048], "wbust": [1536, 1536]}, "chestY": 1300, "bases": {}, "split": {}, "headAffine": {}, "layers": [], "eyes": [], "tones": {}}
    T256 = np.array([[1, 0, 256], [0, 1, 0], [0, 0, 1]], np.float64)  # stand-in heads: master at +256
    for b in S["bases"]:
        g, v = b["gender"], "wbust" if b["view"] == "bust" else "full"
        n = f"{g}_{v}_{b['build']}"
        if b["tone"] != MASTER[g]:
            if b["build"] == "medium":
                J["tones"].setdefault(n, {})[b["tone"]] = ab(b["src"])
            continue
        J["bases"].setdefault(g, {}).setdefault(v, {})[b["build"]] = ab(b["src"])
        J["split"][n] = {"rampTop": int(b["rampTop"]), "rampBottom": int(b["rampBottom"])}
        A = V5.from_css(b["head"]) @ T256
        J["headAffine"][n] = [A[0, 0], 0.0, 0.0, A[1, 1], A[0, 2], A[1, 2]]
    for p in S["parts"]:
        g = p["gender"]
        style, _, colour = p["value"].partition("~")
        lid = {**REV["*"], **REV[g]}.get((p["key"], style))
        if not lid:
            continue
        head = p["layer"] in ("beard", "hairFront", "headAcc", "eyes")
        f, box = ab(p["src"]), p.get("box")
        if box is None:  # whole-canvas stand-in file → cropped to its 4 px box, as the production folder has it
            from PIL import Image
            a = np.asarray(Image.open(f).convert("RGBA"))
            ys, xs = np.where(a[..., 3] > 0)
            x0, y0 = int(xs.min()) // 4 * 4, int(ys.min()) // 4 * 4
            x1, y1 = min(a.shape[1], -(-(int(xs.max()) + 1) // 4) * 4), min(a.shape[0], -(-(int(ys.max()) + 1) // 4) * 4)
            box = [x0, y0, x1 - x0, y1 - y0]
            os.makedirs(os.path.join(out, "layers"), exist_ok=True)
            f = os.path.join(out, "layers", os.path.basename(f).rsplit(".", 1)[0] + ".png")
            Image.fromarray(a[y0:y1, x0:x1], "RGBA").save(f)
        J["layers"].append({"id": lid + (f"~{colour}" if colour else ""), "g": g, "slot": p["layer"], "space": "wbust" if p.get("view", "bust") == "bust" else "full",
                            "build": None if head else (p.get("build") or "medium"), "src": f, "box": box})
    for d in S["derived"]:
        if d["id"] in ("green", "blue"):
            from PIL import Image
            w, h = Image.open(d["src"]).size
            J["layers"].append({"id": "eyes_" + d["id"], "g": d["gender"], "slot": "eyes", "space": "wbust", "build": None, "src": ab(d["src"]), "box": [d["x"], d["y"], w, h]})
    os.makedirs(out, exist_ok=True)
    json.dump(J, open(os.path.join(out, "assets.json"), "w"), indent=1)
    print(json.dumps({"bases": sum(len(x) for v in J["bases"].values() for x in v.values()), "layers": len(J["layers"]), "tones": sum(len(v) for v in J["tones"].values())}))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
