"""Static interactive preview of the V7.1 avatar (iPhone-friendly), composited client-side from assets.json.

usage: build_preview_v71.py ASSETS_DIR OUT_DIR [--v6 V6RGBA] [--defects defects.json] [--quality 88]

OUT_DIR/index.html + OUT_DIR/img/<key>.{md,full}.webp   (md = x0.75 for the normal view, full = 1:1 loaded only when zooming)
The page stacks absolutely-positioned <img> in the engine order
    base(tone) · shoes · bottom · top · bodyAcc · eyes · beard · hairFront · headAcc
with boxes as % of the canvas, exactly as compose_v71.compose() resolves them (head slots: src/box on the bust,
full.src/full.box on the full figure; body slots only in their space and build; per-tone layer variants when present).
Conversions are cached (skipped when the .webp is newer than its source); stale files in OUT_DIR/img are removed.
"""
import argparse, json, os, re, sys
import numpy as np
from PIL import Image

ORDER = ["shoes", "bottom", "top", "bodyAcc", "eyes", "beard", "hairFront", "headAcc"]
HEAD_SLOTS = {"eyes", "beard", "hairFront", "headAcc"}
BUILD_ORDER = {"m": ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"],
               "f": ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"]}
MD = 0.75
HERE = os.path.dirname(os.path.abspath(__file__))


def key_of(rel):
    """assets-relative path -> safe image key (no extension)."""
    k = re.sub(r"\.png$", "", rel)
    k = k.replace("~", "--").replace("@", "__")
    return re.sub(r"[^A-Za-z0-9_./-]", "_", k)


class Conv:
    def __init__(self, out, quality):
        self.out, self.q = out, quality
        self.keep, self.sizes, self.n_conv = set(), {}, 0

    def add(self, src, key, want_face=None):
        """convert src (PNG) to key.md.webp and key.full.webp; returns key. want_face: view name -> also measure the head."""
        face = None
        paths = {t: os.path.join(self.out, "img", f"{key}.{t}.webp") for t in ("md", "full")}
        fresh = all(os.path.exists(p) and os.path.getmtime(p) >= os.path.getmtime(src) for p in paths.values())
        im = None
        if not fresh or want_face:
            im = Image.open(src).convert("RGBA")
        if not fresh:
            os.makedirs(os.path.dirname(paths["full"]), exist_ok=True)
            im.save(paths["full"], "WEBP", quality=self.q, alpha_quality=100, method=5)
            w, h = im.size
            md = im.convert("RGBa").resize((max(1, round(w * MD)), max(1, round(h * MD))), Image.LANCZOS).convert("RGBA")
            md.save(paths["md"], "WEBP", quality=self.q, alpha_quality=100, method=5)
            self.n_conv += 1
        if want_face:
            face = head_box(np.asarray(im)[..., 3], want_face)
        for t, p in paths.items():
            self.keep.add(os.path.abspath(p))
        self.sizes[key] = [os.path.getsize(paths["md"]), os.path.getsize(paths["full"])]
        return (key, face) if want_face else key

    def prune(self):
        root = os.path.join(self.out, "img")
        n = 0
        for d, _, fs in os.walk(root):
            for f in fs:
                p = os.path.abspath(os.path.join(d, f))
                if p not in self.keep:
                    os.remove(p)
                    n += 1
        return n


def head_box(a, view):
    """approximate head box [x, y, w, h] in canvas px from the base alpha (top of the silhouette)."""
    ys, xs = np.where(a > 128)
    if not len(ys):
        return None
    y0 = int(ys.min())
    hh = int((ys.max() - y0) * (0.13 if view == "full" else 0.40))
    band = a[y0:y0 + hh] > 128
    cols = np.where(band.any(0))[0]
    cx = float(np.where(band)[1].mean())
    w = float(min(cols.max() - cols.min(), hh * 0.95))
    return [round(cx - w / 2), y0, round(w), hh]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("assets")
    ap.add_argument("out")
    ap.add_argument("--v6", default=None, help="folder with V6 RGBA bases {g}_{view}_{build}.png")
    ap.add_argument("--defects", default=None, help="defects.json (default: <assets>/../defects.json if present)")
    ap.add_argument("--quality", type=int, default=88)
    ap.add_argument("--pack", action="store_true", help="bundle img/ into pack/*.json (base64) and drop img/; for hosts that serve only a few file types")
    a = ap.parse_args()
    A = os.path.abspath(a.assets)
    J = json.load(open(os.path.join(A, "assets.json")))
    os.makedirs(os.path.join(a.out, "img"), exist_ok=True)
    C = Conv(a.out, a.quality)
    D = {"version": J.get("version", "v7.1"), "canvas": J.get("canvas", {"full": [1024, 2048], "wbust": [1536, 1536]}),
         "builds": {}, "bases": {}, "v6": {}, "tones": {}, "face": {}, "layers": [], "defects": None}
    for g in ("m", "f"):
        have = set()
        for v, bs in J["bases"].get(g, {}).items():
            have |= set(bs)
        D["builds"][g] = [b for b in BUILD_ORDER[g] if b in have] + sorted(have - set(BUILD_ORDER[g]))
    for g, vs in J["bases"].items():
        for v, bs in vs.items():
            for b, rel in bs.items():
                n = f"{g}_{v}_{b}"
                k, face = C.add(os.path.join(A, rel), key_of(rel), want_face=v)
                D["bases"][n] = k
                D["face"][n] = face
                if a.v6:
                    p6 = os.path.join(a.v6, n + ".png")
                    if os.path.exists(p6):
                        D["v6"][n] = C.add(p6, f"v6/{n}")
    for n, ts in J.get("tones", {}).items():
        for t, rel in ts.items():
            D["tones"].setdefault(n, {})[t] = C.add(os.path.join(A, rel), key_of(rel))

    def part(p):
        return {"k": C.add(os.path.join(A, p["src"]), key_of(p["src"])), "box": [int(x) for x in p["box"]]}

    for r in J["layers"]:
        rec = {"id": r["id"], "g": r["g"], "slot": r["slot"], "space": r.get("space"), "build": r.get("build"),
               "main": part(r)}
        if r.get("full"):
            rec["full"] = part(r["full"])
        for t, tv in (r.get("tones") or {}).items():
            rec.setdefault("tones", {})[t] = {w: part(p) for w, p in tv.items() if p and p.get("src")}
        src_base = os.path.splitext(os.path.basename(r["src"]))[0]
        rec["aliases"] = sorted({r["id"], f"{r['g']}_{r['id']}", src_base})
        D["layers"].append(rec)
    dp = a.defects or os.path.join(os.path.dirname(A), "defects.json")
    if os.path.exists(dp):
        D["defects"] = json.load(open(dp))
        D["defectsSrc"] = os.path.basename(dp)
    D["sizes"] = C.sizes
    pruned = C.prune()
    tpl = open(os.path.join(HERE, "preview_template.html"), encoding="utf-8").read()
    html = tpl.replace("/*__DATA__*/null", json.dumps(D, separators=(",", ":")).replace("</", "<\\/"))
    open(os.path.join(a.out, "index.html"), "w", encoding="utf-8").write(html)

    # report
    tot = 0
    for d, _, fs in os.walk(a.out):
        tot += sum(os.path.getsize(os.path.join(d, f)) for f in fs)

    def look_bytes(g, v, b, ids, tier):
        n = f"{g}_{v}_{b}"
        ks = [D["bases"][n]]
        for lid in ids:
            for r in D["layers"]:
                if r["g"] == g and r["id"] == lid and (r["slot"] in HEAD_SLOTS or r["space"] == v):
                    p = r["main"] if (r["slot"] not in HEAD_SLOTS or v == "wbust") else r.get("full")
                    if p:
                        ks.append(p["k"])
                    break
        return sum(C.sizes[k][tier] for k in ks), len(ks)

    typ = ["top_white", "bottom_jeans", "shoes_white", "hair_b", "eyes_green"]
    rep = {"converted": C.n_conv, "pruned": pruned, "images": len(C.sizes) * 2, "totalMB": round(tot / 2**20, 2),
           "indexKB": round(os.path.getsize(os.path.join(a.out, "index.html")) / 1024, 1)}
    if "m_full_medium" in D["bases"]:
        for tier, nm in ((0, "md"), (1, "full")):
            bts, cnt = look_bytes("m", "full", "medium", typ, tier)
            rep[f"typicalLook_m_full_medium_{nm}_KB"] = round(bts / 1024, 1)
            rep["typicalLook_images"] = cnt
    if a.pack:
        import base64, glob, shutil
        pk = os.path.join(a.out, "pack")
        shutil.rmtree(pk, ignore_errors=True)
        os.makedirs(pk)
        idx = {}
        for folder in sorted(os.listdir(os.path.join(a.out, "img"))):
            for tier in ("md", "full"):
                name, d = f"{folder}.{tier}.json", {}
                for f in sorted(glob.glob(os.path.join(a.out, "img", folder, f"*.{tier}.webp"))):
                    u = os.path.relpath(f, a.out).replace(os.sep, "/")
                    d[u] = base64.b64encode(open(f, "rb").read()).decode()
                    idx[u] = name
                if d:
                    json.dump(d, open(os.path.join(pk, name), "w"), separators=(",", ":"))
        json.dump(idx, open(os.path.join(pk, "index.json"), "w"), separators=(",", ":"))
        rep["packFiles"] = len(os.listdir(pk))
        rep["packMB"] = round(sum(os.path.getsize(os.path.join(pk, f)) for f in os.listdir(pk)) / 2**20, 2)
    print(json.dumps(rep))


if __name__ == "__main__":
    main()
