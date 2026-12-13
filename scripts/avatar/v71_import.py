"""V7.1 importer (EXPERIMENTAL branch): a V7.1 asset folder (assets.json + PNGs) → a raster manifest the engine loads
unchanged (AVATAR_V5_CONTRACT.md: heads + bodies + parts on the wide bust 1536 × 1536 and the full figure 1024 × 2048),
both tiers (md = × 0.75), crops on the 4 px grid, thumbnails, content hashes. Then the existing validator
(validate.validate) runs on the result. Never touches public/ of the repository: everything goes to --out.

  python3 -I scripts/avatar/v71_import.py --assets <dir with assets.json> --out <dir> [--fade exact|spec] [--codec lossy|lossless]

Output:
  <out>/public/avatar/raster/{g}/v71/…         heads, bodies, parts, derived eye layers (+ md/, thumb/)
  <out>/public/avatar/raster/{g}/bust_base.webp  the shipped V4 bust master (+ md), copied: the V4 fallback of the manifest
  <out>/manifest.v71.json                        RasterManifest (shipped manifest widened, V7.1 data in, shipped parts out)
  <out>/import_report.json                       per file: box, bytes, decoded bytes; split check; validator result

assets.json (format "evolv-v71-assets/1"; paths relative to the folder unless absolute):
  heads:   [{gender, preset, tone, src, depicts?, anchors?}]   src = the master head on the bust canvas 1536 × 1536
           (or head space 1024 × 1536, then placed at origin [256, 0]); everything below the jaw band is cut here
  bases:   [{gender, view: bust|full, build, tone, src, rampTop, rampBottom, head, depicts?, anchors?}]
           rampTop/rampBottom: canvas rows of the jaw band (above rampTop the base IS the master head);
           head: affine [a,b,c,d,e,f] bust px → view px used to place the master head (bust: identity)
  parts:   [{gender, view, key, value, layer, src, build?, box?}]  src on the view canvas, or a crop placed at box[0..1];
           colour variants of head-group parts: value `${style}~${colourId}` (e.g. "slick~jet")
  derived: [{gender, slot: "eyeColor", id, src, x, y}]  iris recolours (colour.py derive()), x/y on the bust canvas

Head / body split (contract §1: body = base without its head; head = the master head), per gender and tone:
  head-space rows  T = min over that gender~tone's bases of rampTop (full bases: through the inverse of `head`),
                   Bt = min of rampBottom
  --fade spec   (as specified): head alpha fades from T to Bt; every body keeps alpha from T (mapped to its view) down
  --fade exact  (default): head alpha fades over [T − K, T] (K = --fade-px), bodies keep alpha from T − K down: the
                fade lies where base == master, so head-over-body reproduces the base (bust: exactly, up to rounding)
"""
import argparse, json, math, os, shutil, subprocess, sys, tempfile, time
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_parts as B  # noqa: E402
import v5 as V5  # noqa: E402
import validate as VAL  # noqa: E402

ENGINE = os.path.normpath(os.path.join(HERE, "..", ".."))
CANVAS = {"bust": (1536, 1536), "full": (1024, 2048)}
HEAD_GROUP = {"hairBack", "ears", "head", "eyes", "lidL", "lidR", "eyesClosed", "brows", "nose", "lips", "beard", "hairFront", "headAcc"}
THUMB_KIND = {"hair": "hair", "beard": "beard", "top": "top", "bottom": "bottom", "shoes": "shoes", "accessories": None}


def rgba(path):
    return np.asarray(Image.open(path).convert("RGBA"))


def prem(a):
    a = a.astype(np.float64)
    return np.concatenate([a[..., :3] * a[..., 3:] / 255.0, a[..., 3:]], -1)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def row_weights(h, y0, y1):
    """1 above y0, 0 below y1, smoothstep between (pixel centres y + 0.5). y1 <= y0: hard cut at y0."""
    y = np.arange(h, dtype=np.float64) + 0.5
    if y1 <= y0:
        return (y < y0).astype(np.float64)
    return 1 - smooth((y - y0) / (y1 - y0))


def on_canvas(arr, view, box=None, origin=(256, 0)):
    W, H = CANVAS[view]
    if arr.shape[:2] == (H, W):
        return arr
    out = np.zeros((H, W, 4), np.uint8)
    if box is not None:
        x, y = box[0], box[1]
    elif view == "bust" and arr.shape[:2] == (1536, 1024):
        x, y = origin
    else:
        raise SystemExit(f"layer of size {arr.shape[1]}x{arr.shape[0]} is neither the {view} canvas nor placed by a box")
    h, w = min(arr.shape[0], H - y), min(arr.shape[1], W - x)
    out[y:y + h, x:x + w] = arr[:h, :w]
    return out


def head_rows(base):
    """Head-space (bust px) rows of a base's band: through the inverse of its head affine (rows only; b = c = 0 expected)."""
    a, b, c, d, e, f = base["head"]
    if abs(b) > 1e-6 or abs(c) > 1e-6:
        raise SystemExit(f"{base['src']}: rotated head affines are not supported by the row split")
    return (base["rampTop"] - f) / d, (base["rampBottom"] - f) / d


# ───────────── the production folder format (scripts/avatar/v7/compose_v71.py `assets`, "version": "v7.1") ─────────────
# Layer ids of that folder → catalogue options. The catalogue has no jeans and no white: they map to the nearest
# existing id / garment colour (reported in import_report.json `mapping`); --map <json> overrides any entry.
OPTION_MAP = {
    "m": {"hair_b": ("hair", "buzz"), "hair_c": ("hair", "slick"), "beard_1": ("beard", "stubble"), "beard_2": ("beard", "short"), "glasses": ("accessories", "glasses")},
    "f": {"hair_b": ("hair", "long"), "hair_c": ("hair", "bob"), "glasses": ("accessories", "glasses")},
    "*": {"top_white": ("top", "tee~ivory"), "top_olive": ("top", "tee~olive"), "bottom_joggers": ("bottom", "joggers~stone"),
          "bottom_jeans": ("bottom", "leggings~navy"), "shoes_white": ("shoes", "minimal"), "shoes_run": ("shoes", "trainers"), "watch": ("accessories", "watch")},
}
MAP_NOTES = {"bottom_jeans": "no jeans in the catalogue: imported as leggings in navy (placeholder)", "top_white": "no white in GARMENT_COLORS: imported as tee in ivory",
             "hair_b": "style id chosen by the importer (check)", "hair_c": "style id chosen by the importer (check)"}
MASTER_TONE = {"m": "warm", "f": "beige"}
HEAD_DEPICTS = {"m": {"hair": "crop", "beard": "stubble"}, "f": {"hair": "ponytail"}}


def css_of_index(A):
    """scale+shift affine in index coordinates ([a,0,0,d,e,f] or 2×3) → continuous [a,b,c,d,e,f] (pixel centres at +0.5)."""
    A = np.asarray(A, np.float64)
    if A.shape == (6,):
        A = np.array([[A[0], A[2], A[4]], [A[1], A[3], A[5]]])
    return V5.to_css(np.vstack([A, [0, 0, 1]]))


def compose_css(P, Q):
    """P after Q, both continuous [a,b,c,d,e,f] with b = c = 0."""
    return [P[0] * Q[0], 0.0, 0.0, P[3] * Q[3], P[0] * Q[4] + P[4], P[3] * Q[5] + P[5]]


def inv_css(P):
    return [1 / P[0], 0.0, 0.0, 1 / P[3], -P[4] / P[0], -P[5] / P[3]]


def from_production(J, user_map=None, master_anchors=None, origin=(256, 0)):
    """compose_v71.py assets.json → the records this importer reads (heads, bases, parts, derived). The head of each
    tone is cut from that tone's bust medium base (above rampTop it IS the master head, toned)."""
    omap = {g: {**OPTION_MAP["*"], **OPTION_MAP[g], **{k: tuple(v) for k, v in (user_map or {}).get(g, {}).items()}} for g in ("m", "f")}
    out = {"format": "converted from v7.1", "heads": [], "bases": [], "parts": [], "derived": [], "mapping": {}, "skipped": []}
    view_of = {"wbust": "bust", "full": "full"}
    for g, views in J["bases"].items():
        n_ref = f"{g}_wbust_medium"
        Aw = css_of_index(J["headAffine"][n_ref])  # master px → bust px of the medium bust base (= the head file)
        tones = {MASTER_TONE[g]: J["bases"][g]["wbust"]["medium"], **J.get("tones", {}).get(n_ref, {})}
        anchors = None
        if master_anchors:  # shipped bust anchors are the master's at `origin`: master px → this head file through Aw
            Mw = V5.from_css(Aw)
            anchors = {k: [round(float(c), 1) for c in V5.apply(Mw, [[v[0] - origin[0], v[1] - origin[1]]])[0]] for k, v in master_anchors[g].items()}
        for t, src in tones.items():
            out["heads"].append({"gender": g, "preset": "p01", "tone": t, "src": src, "depicts": HEAD_DEPICTS[g], "origin": f"cut from {src}",
                                 **({"anchors": anchors} if anchors else {})})
        for v, builds in views.items():
            for b, src in builds.items():
                n = f"{g}_{v}_{b}"
                head = compose_css(css_of_index(J["headAffine"][n]), inv_css(Aw))
                sp = J["split"][n]
                rec = {"gender": g, "view": view_of[v], "build": b, "tone": MASTER_TONE[g], "src": src, "rampTop": sp["rampTop"], "rampBottom": sp["rampBottom"], "head": head,
                       "depicts": {"top": "tee"} if v == "wbust" else {"top": "tee", "bottom": "shorts"}}
                out["bases"].append(rec)
                for t, ts in J.get("tones", {}).get(n, {}).items():
                    out["bases"].append({**rec, "tone": t, "src": ts})
    for r in J["layers"]:
        g, slot = r["g"], r["slot"]
        style, _, colour = r["id"].partition("~")
        if slot == "eyes":
            cid = style.split("_", 1)[1]
            out["derived"].append({"gender": g, "slot": "eyeColor", "id": cid, "src": r["src"], "x": r["box"][0], "y": r["box"][1]})
            continue
        if style not in omap[g]:
            out["skipped"].append(r["id"])
            continue
        key, value = omap[g][style]
        if colour:
            value = f"{value.split('~')[0]}~{colour}"
        view = "bust" if r["space"] == "wbust" else "full"
        out["mapping"][f"{g}:{r['id']}"] = f"{key}:{value}" + (f" ({MAP_NOTES[style]})" if style in MAP_NOTES else "")
        base = {"gender": g, "view": view, "key": key, "value": value, "layer": slot, "box": r["box"]}
        if r.get("build"):
            base["build"] = r["build"]
        out["parts"].append({**base, "src": r["src"]})
        for t, tv in (r.get("tones") or {}).items():
            if "main" in tv:
                out["parts"].append({**base, "tone": t, "src": tv["main"]["src"], "box": tv["main"]["box"]})
    return out


class Writer:
    def __init__(self, out, codec):
        self.out, self.codec = out, codec
        self.stage = tempfile.mkdtemp(prefix="v71stage-", dir=out)
        self.rows = []

    def put(self, arr, url, kind):
        """Full-canvas layer → public crop + md crop (build_parts.export_cropped: same grid, padding, codecs)."""
        tmp = os.path.join(self.stage, url.strip("/").replace("/", "_") + ".png")
        Image.fromarray(arr, "RGBA").save(tmp, compress_level=1)
        dst = os.path.join(self.out, "public" + url)
        box, diffs = B.export_cropped(tmp, dst, self.codec)
        os.remove(tmp)
        md = B.md_path(dst)
        self.rows.append({"url": url, "kind": kind, "box": box, "bytes": os.path.getsize(dst), "bytesMd": os.path.getsize(md),
                          "decoded": box[2] * box[3] * 4, "decodedMd": round(box[2] * 0.75) * round(box[3] * 0.75) * 4, "cropDiff": diffs})
        return box


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--assets", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--fade", choices=("exact", "spec"), default="exact")
    ap.add_argument("--fade-px", type=float, default=16.0)
    ap.add_argument("--codec", choices=("lossy", "lossless"), default="lossy")
    ap.add_argument("--keep-shipped-parts", action="store_true", help="keep the shipped V4 parts of the manifest")
    ap.add_argument("--map", help="json {g: {layerId: [key, value]}} overriding OPTION_MAP")
    ap.add_argument("--status", default="ok", help="status of heads/bodies (ok | experimental)")
    a = ap.parse_args(argv)
    t0 = time.time()
    A = json.load(open(os.path.join(a.assets, "assets.json")))
    path = lambda p: p if os.path.isabs(p) else os.path.join(a.assets, p)  # noqa: E731
    out = os.path.abspath(a.out)
    if os.path.exists(os.path.join(out, "public")):
        shutil.rmtree(os.path.join(out, "public"))
    os.makedirs(out, exist_ok=True)
    W = Writer(out, a.codec)
    shipped = json.loads(subprocess.run(["node", "--experimental-strip-types", "--no-warnings", os.path.join(HERE, "v71_shipped.ts")], capture_output=True, text=True, check=True).stdout)
    man = shipped["manifest"]
    origin = tuple(shipped["origin"])
    if A.get("version") == "v7.1":
        A = from_production(A, json.load(open(a.map)) if a.map else None,
                            {g: shipped["manifest"]["masters"][g]["views"]["bust"]["anchors"] for g in ("m", "f")}, origin)
    hexof = {k: {s["id"]: s["hex"] for s in v} for k, v in shipped["swatches"].items()}
    if not a.keep_shipped_parts:
        man["parts"], man["thumbs"], man["blinks"] = [], {"m": {}, "f": {}}, []
    man.pop("files", None)
    man.pop("assetVersion", None)
    man["derived"] = []
    report = {"mapping": A.get("mapping"), "skippedLayers": A.get("skipped"), "fade": a.fade, "fadePx": a.fade_px, "codec": a.codec, "split": [], "heads": {}, "warnings": []}

    # the shipped V4 bust masters stay the V4 fallback of the manifest: copy both tiers next to the V7.1 files
    for g in ("m", "f"):
        v = man["masters"][g]["views"]["bust"]
        for u in (v["src"], VAL.md_url(v["src"])):
            dst = os.path.join(out, "public" + u)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(os.path.join(ENGINE, "public" + u), dst)

    heads_by = {}
    for h in A["heads"]:
        heads_by[(h["gender"], h["tone"])] = h
    composed = {}  # (g, view) → master-look composite of the master tone, medium build (thumbnails)
    for g in ("m", "f"):
        M = man["masters"][g]
        anc_head = M["views"]["bust"]["anchors"]
        M["views"]["bust"]["chestY"] = shipped["chestY"]
        M["heads"] = {}
        bodies = {"bust": {}, "full": {}}
        bases_g = [b for b in A["bases"] if b["gender"] == g]
        full_anchors = None
        for tone in sorted({b["tone"] for b in bases_g}):
            h = heads_by.get((g, tone))
            if not h:
                report["warnings"].append(f"{g}: bases in tone {tone} but no head: skipped")
                continue
            bt = [b for b in bases_g if b["tone"] == tone]
            rows = [head_rows(b) for b in bt]
            T, Bt = min(r[0] for r in rows), min(r[1] for r in rows)
            spread = max(r[0] for r in rows) - T
            if a.fade == "spec":
                f0, f1 = T, max(Bt, T + 4)
            else:
                f0, f1 = T - a.fade_px, T
            head = on_canvas(rgba(path(h["src"])), "bust", origin=origin).copy()
            w = row_weights(head.shape[0], f0, f1)
            head[..., 3] = np.round(head[..., 3] * w[:, None]).astype(np.uint8)
            key = f"{h['preset']}~{tone}"
            url = f"/avatar/raster/{g}/v71/head_{h['preset']}_{tone}.webp"
            box = W.put(head, url, "head")
            M["heads"][key] = {"src": url, "box": box, "preset": h["preset"], "tone": tone, "status": a.status, "anchors": h.get("anchors", anc_head),
                               **({"depicts": h["depicts"]} if h.get("depicts") else {})}
            report["heads"][f"{g}:{key}"] = {"headSpaceRampTop": round(T, 2), "headSpaceRampBottom": round(Bt, 2), "rampTopSpreadAcrossBases": round(spread, 2), "fade": [round(f0, 2), round(f1, 2)]}
            head_dec = on_canvas(rgba(os.path.join(out, "public" + url)), "bust", box=box)
            for b in bt:
                view = b["view"]
                base = rgba(path(b["src"]))
                if base.shape[:2] != CANVAS[view][::-1]:
                    raise SystemExit(f"{b['src']}: {base.shape[1]}x{base.shape[0]}, expected {CANVAS[view]}")
                aa, _, _, d, _, ff = b["head"]
                cut = math.floor(d * f0 + ff) - (0 if view == "bust" else 1)  # body keeps alpha from here down
                body = base.copy()
                body[:max(cut, 0), :, 3] = 0
                if a.fade == "exact":
                    # complementary alpha in the fade rows (there base == master head): head·w over body reproduces the
                    # base alpha too, not only the colour (a_body = a(1 − w) / (1 − w·a), a = base alpha)
                    wv = row_weights(base.shape[0], d * f0 + ff, d * f1 + ff)[:, None]
                    al = base[..., 3].astype(np.float64) / 255.0
                    zone = (wv > 0) & (np.arange(base.shape[0])[:, None] >= cut)  # w = 1 rows → body alpha 0
                    ab = np.where(zone, al * (1 - wv) / np.maximum(1 - wv * al, 1e-9), al)
                    body[..., 3] = np.where(np.arange(base.shape[0])[:, None] >= cut, np.round(ab * 255), 0).astype(np.uint8)
                body[body[..., 3] == 0, :3] = 0
                bkey = f"{b['build']}~{tone}"
                burl = f"/avatar/raster/{g}/v71/{view}_body_{b['build']}_{tone}.webp"
                bbox = W.put(body, burl, "body")
                Mh = V5.from_css(b["head"])
                try:
                    anc = b.get("anchors") or V5.body_anchors(base[..., 3], Mh, {k: anc_head[k] for k in ("top", "chin", "earL", "earR")}, view)
                except Exception as e:  # noqa: BLE001
                    anc = {}
                    report["warnings"].append(f"{b['src']}: body anchors not measurable ({e})")
                bodies[view][bkey] = {"build": b["build"], "tone": tone, "src": burl, "box": bbox, "head": [float(x) for x in b["head"]], "anchors": anc,
                                      "status": a.status, "depicts": b.get("depicts", {"top": "tee"})}
                # split check on the decoded published files (identity head transform only: the bust). The full view is
                # checked through the engine plan and a real renderer (v71_render.mjs).
                row = {"gender": g, "view": view, "build": b["build"], "tone": tone, "cutRow": cut, "rampTop": b["rampTop"], "rampBottom": b["rampBottom"]}
                if view == "bust":
                    hp0, bp0 = prem(head), prem(body)
                    c0 = hp0 + bp0 * (1 - hp0[..., 3:] / 255.0)
                    d0 = np.abs(c0 - prem(base)).max(-1)[base[..., 3] > 0]
                    row.update(preCodecMaxAbs=round(float(d0.max()), 2), preCodecMeanAbs=round(float(d0.mean()), 4), preCodecPxOver2=int((d0 > 2).sum()))
                    bd = on_canvas(rgba(os.path.join(out, "public" + burl)), "bust", box=bbox)
                    hp, bp = prem(head_dec), prem(bd)
                    comp = hp + bp * (1 - hp[..., 3:] / 255.0)
                    ref = prem(base)
                    diff = np.abs(comp - ref).max(-1)
                    opaque = base[..., 3] > 0
                    band = np.zeros_like(opaque)
                    band[int(b["rampTop"]):int(math.ceil(b["rampBottom"]))] = True
                    row.update(maxAbs=round(float(diff[opaque].max()), 2), meanAbs=round(float(diff[opaque].mean()), 3),
                               p99=round(float(np.percentile(diff[opaque], 99)), 2), bandMaxAbs=round(float(diff[opaque & band].max()), 2) if (opaque & band).any() else None,
                               pxOver2=int((diff[opaque] > 2).sum()), outsideBase=round(float(comp[..., 3][~opaque].max()), 2))
                report["split"].append(row)
                if b["build"] == "medium" and hexof["skin"].get(tone, "").lower() == shipped["defaults"][g]["skin"].lower():
                    composed[(g, view)] = (base, Mh, anc)
                    if view == "full":
                        full_anchors = anc
        for view in ("bust", "full"):
            if not bodies[view]:
                continue
            if view == "bust":
                M["views"]["bust"]["bodies"] = bodies["bust"]
            else:
                med = next((v for k, v in bodies["full"].items() if v["build"] == "medium"), next(iter(bodies["full"].values())))
                fa = dict(full_anchors or med["anchors"])
                Mh = V5.from_css(med["head"])
                for k in ("top", "eyeL", "eyeR", "chin", "earL", "earR", "mouth"):
                    if k in anc_head:
                        fa.setdefault(k, [round(float(x), 1) for x in V5.apply(Mh, [anc_head[k]])[0]])
                M["views"]["full"] = {"src": med["src"], "canvas": list(CANVAS["full"]), "anchors": fa, "v5": True, "box": med["box"], "bodies": bodies["full"]}

    # parts
    for p in A["parts"]:
        g, view = p["gender"], p.get("view", "bust")
        if p["layer"] in HEAD_GROUP and view != "bust":
            raise SystemExit(f"{p['src']}: head-group layers are registered on the bust view (contract §1)")
        arr = on_canvas(rgba(path(p["src"])), view, box=p.get("box"), origin=origin)
        name = f"{p['key']}_{p['value'].replace('~', '-')}" + (f"@{p['build']}" if p.get("build") else "") + (f"_{p['tone']}" if p.get("tone") else "")
        url = f"/avatar/raster/{g}/v71/{view}_{name}.webp"
        box = W.put(arr, url, "part")
        rec = {"gender": g, "key": p["key"], "value": p["value"], "view": view, "layer": p["layer"], "src": url, "box": box, "qa": {"status": "ok", "failures": []}}
        if p.get("build"):
            rec["build"] = p["build"]
        if p.get("tone"):
            rec["tone"] = p["tone"]
        man["parts"].append(rec)
        # thumbnail: the part over the master-look composite of its view
        tkey = THUMB_KIND.get(p["key"]) or ("hair" if p["layer"] in HEAD_GROUP else "top")
        opt = f"{p['key']}:{p['value']}"
        if "~" not in p["value"] and not p.get("tone") and opt not in man["thumbs"].setdefault(g, {}) and (g, view) in composed:
            base, Mh, anc = composed[(g, view)]
            dec = on_canvas(rgba(os.path.join(out, "public" + url)), view, box=box)
            if view == "full" and p["layer"] in HEAD_GROUP:
                continue
            bp, lp = prem(base), prem(dec)
            comp = lp + bp * (1 - lp[..., 3:] / 255.0)
            comp = np.clip(np.concatenate([np.where(comp[..., 3:] > 0, comp[..., :3] * 255 / np.maximum(comp[..., 3:], 1e-6), 0), comp[..., 3:]], -1) + 0.5, 0, 255).astype(np.uint8)
            hanc = man["masters"][g]["views"]["bust"]["anchors"]
            tanc = {**hanc, **anc} if view == "bust" else {**{k: list(V5.apply(Mh, [hanc[k]])[0]) for k in hanc}, **anc}
            if tkey in ("bottom", "shoes") and "waist" not in tanc:
                tkey = "top"
            turl = f"/avatar/raster/{g}/v71/thumb/{p['key']}-{p['value']}.webp"
            colour = B.make_thumb(Image.fromarray(comp, "RGBA"), tkey, tanc, os.path.join(out, "public" + turl))
            man["thumbs"][g][opt] = {"src": turl, "color": colour}
    # master-look thumbnails (hair, beard, top the masters depict), from the bust composite
    for g in ("m", "f"):
        if (g, "bust") not in composed:
            continue
        base, _, anc = composed[(g, "bust")]
        for k in B.THUMB_KEYS:
            v = man["masters"][g]["depicts"].get(k)
            if v and v != "none" and f"{k}:{v}" not in man["thumbs"][g]:
                turl = f"/avatar/raster/{g}/v71/thumb/{k}-{v}.webp"
                colour = B.make_thumb(Image.fromarray(base, "RGBA"), k, {**man["masters"][g]["views"]["bust"]["anchors"], **anc}, os.path.join(out, "public" + turl))
                man["thumbs"][g][f"{k}:{v}"] = {"src": turl, "color": colour}

    # derived eye colours (manifest `derived`, merged by the app adapter as eyeColor parts)
    for d in A.get("derived", []):
        g = d["gender"]
        im = rgba(path(d["src"]))
        arr = on_canvas(im, "bust", box=[int(d["x"]), int(d["y"])])
        url = f"/avatar/raster/{g}/v71/eye_{d['id']}.webp"
        box = W.put(arr, url, "derived")
        man["derived"].append({"gender": g, "view": "bust", "slot": d.get("slot", "eyeColor"), "id": d["id"], "value": hexof["eyeColor"][d["id"]], "layer": "eyes", "over": "base",
                               "src": url, "box": box, "derivedFrom": "v71 master", "status": "derived", "metrics": {}})

    shutil.rmtree(W.stage, ignore_errors=True)
    cwd = os.getcwd()
    os.chdir(out)
    try:
        B.version_files(man)
    finally:
        os.chdir(cwd)
    json.dump(man, open(os.path.join(out, "manifest.v71.json"), "w"), indent=1)

    # existing validator, on this manifest and this output root (masters = what the manifest declares)
    masters = {g: {"views": {vn: {"canvas": v["canvas"], "anchors": v["anchors"], **({"origin": v["origin"]} if v.get("origin") else {})} for vn, v in man["masters"][g]["views"].items()}} for g in ("m", "f")}
    schema = VAL.schema_dump()
    thresholds = json.load(open(os.path.join(HERE, "qa_thresholds.json")))
    errors, warnings, stats = VAL.validate(man, masters, schema, thresholds, os.path.join(out, "no-qa-reports"), root=out)
    report["validator"] = {"errors": errors, "warningsCount": len(warnings), "warningKinds": sorted({w.split("]")[0] + "]" for w in warnings}), "stats": stats}
    report["files"] = W.rows
    report["seconds"] = round(time.time() - t0, 1)
    json.dump(report, open(os.path.join(out, "import_report.json"), "w"), indent=1)
    print(f"v71_import: {len(W.rows)} files, {len(man['parts'])} parts, {len(man['derived'])} derived, {sum(len(v.get('bodies', {})) for m in man['masters'].values() for v in m['views'].values())} bodies, "
          f"{sum(len(m.get('heads', {})) for m in man['masters'].values())} heads in {report['seconds']} s; validator: {len(errors)} errors, {len(warnings)} warnings")
    for e in errors[:40]:
        print("  ERROR", e)
    for r in report["split"]:
        if "maxAbs" in r:
            print(f"  split {r['gender']} {r['view']} {r['build']}~{r['tone']}: pre-codec max {r['preCodecMaxAbs']} mean {r['preCodecMeanAbs']} (>2: {r['preCodecPxOver2']}); published max {r['maxAbs']} mean {r['meanAbs']} p99 {r['p99']} band max {r['bandMaxAbs']} (>2: {r['pxOver2']} px)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
