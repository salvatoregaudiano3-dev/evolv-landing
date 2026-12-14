"""EVOLV Personal AI Avatar v1 (prototype): one photo of the user -> a bust and a full-figure avatar, transparent
background, minimal sportswear, semi-realistic premium finish, identity kept.

Model: FLUX.2 [klein] 4B (Apache-2.0), run locally through the V7.1 batch engine (scripts/avatar/v7/batch_v7.py):
no external service sees the photo. Two edits per user:
  1 bust  = edit with the (sanitised) photo as reference image;
  2 full  = edit with the generated bust as reference (the same face for both views).
The full figure gets a neutral build unless the user states one: nothing about weight, build or health is inferred
from the face.

Privacy (enforced here, not only documented):
  - nothing runs without --consent (explicit consent to process the photo);
  - the photo is re-encoded from pixels only: EXIF / GPS / XMP / ICC are dropped (the orientation is applied first);
  - after generation the original and the sanitised copy are deleted (--keep-input exists only for the prototype's
    synthetic photos, to show the comparison);
  - the photo is never used for training: inference only, no fine-tuning, no dataset written;
  - `delete` removes the user's avatar folder (to delete or regenerate).

usage:
  personal_avatar.py check PHOTO                       # quality check only (JSON)
  personal_avatar.py prepare PHOTO --user U --work W --consent [--build "..."] [--keep-input]
  personal_avatar.py spec --work W --stage bust|full   # batch spec for the users prepared in W
  personal_avatar.py finish --work W                   # keying, previews, report, input deletion
  personal_avatar.py delete --user U --work W
"""
import argparse, json, os, shutil, sys, time
import numpy as np
from PIL import Image, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))

BUST_PROMPT = (
    "Create a premium semi-realistic studio portrait of the exact same person as in image 1: head and shoulders, "
    "centred, facing the camera, relaxed neutral expression, mouth closed. Preserve their facial features, face shape, "
    "skin tone, eye colour, hairstyle and hair colour, facial hair, freckles, moles and other distinctive marks exactly, "
    "with only the accessories that are visible in image 1. Plain fitted black crew-neck athletic t-shirt without logos. Plain flat uniform chroma-key {backdrop} "
    "studio background without shadows, soft even neutral white studio lighting on the person, sharp focus, true photographic detail with a refined clean finish. "
    "Not a cartoon, not anime, not a caricature, no beautification, no added makeup.")
FULL_PROMPT = (
    "Full-body studio photo of the exact same person as in image 1, standing upright facing the camera, arms relaxed "
    "at the sides slightly away from the body, feet hip-width apart, the whole body visible from the top of the head "
    "to the shoes with a small margin. {build}. Plain fitted black crew-neck athletic t-shirt, black athletic shorts "
    "and minimal black sneakers. Preserve the face, skin tone, hair, facial hair, accessories and distinctive marks "
    "of image 1 exactly. Plain flat uniform chroma-key {backdrop} studio background without shadows, soft even neutral "
    "white lighting on the person, semi-realistic premium "
    "photographic finish. Not a cartoon, not anime, not a caricature.")
NEUTRAL_BUILD = "A medium build of average proportions"
BUST_WH, FULL_WH = (1024, 1024), (768, 1536)


# ───────────── photo quality check ─────────────

FACE_MODELS = os.environ.get("PA_FACE_MODELS", os.path.join(HERE, "models"))
YUNET = "face_detection_yunet_2023mar.onnx"      # MIT, opencv_zoo (mirror: huggingface.co/opencv/face_detection_yunet)
SFACE = "face_recognition_sface_2021dec.onnx"    # Apache-2.0, opencv_zoo (huggingface.co/opencv/face_recognition_sface)
SFACE_SAME = 0.363                               # OpenCV's cosine threshold for "same identity" (SFace, LFW)


def _faces(rgb):
    """YuNet face detection: [(x, y, w, h, score, landmarks[10])], largest first."""
    import cv2
    H, W = rgb.shape[:2]
    det = cv2.FaceDetectorYN.create(os.path.join(FACE_MODELS, YUNET), "", (W, H), 0.8, 0.3, 50)
    _, f = det.detect(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
    out = [] if f is None else [tuple(r) for r in f]
    return sorted(out, key=lambda r: -r[2] * r[3]), cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)


def face_embedding(rgb):
    """SFace embedding of the largest face (aligned by its landmarks), or None. Images are brought to <= 640 px first
    (YuNet misses faces that fill most of a large frame, as in a bust)."""
    import cv2
    s = 640 / max(rgb.shape[:2])
    if s < 1:
        rgb = cv2.resize(rgb, (round(rgb.shape[1] * s), round(rgb.shape[0] * s)), interpolation=cv2.INTER_AREA)
    faces, _ = _faces(rgb)
    if not faces:
        return None
    rec = cv2.FaceRecognizerSF.create(os.path.join(FACE_MODELS, SFACE), "")
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    al = rec.alignCrop(bgr, np.array(faces[0][:15], np.float32))
    return rec.feature(al)


def identity_score(rgb_a, rgb_b):
    """cosine similarity of the SFace embeddings (>= 0.363: same identity by OpenCV's threshold)."""
    import cv2
    ea, eb = face_embedding(rgb_a), face_embedding(rgb_b)
    if ea is None or eb is None:
        return None
    rec = cv2.FaceRecognizerSF.create(os.path.join(FACE_MODELS, SFACE), "")
    return round(float(rec.match(ea, eb, cv2.FaceRecognizerSF_FR_COSINE)), 3)


def check(path):
    """Quality gate before any generation. Returns {ok, issues[], metrics{}}; issues are user-facing codes."""
    import cv2
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    rgb = np.asarray(im)
    H, W = rgb.shape[:2]
    m, issues = {"w": W, "h": H}, []
    if min(W, H) < 512:
        issues.append("low_resolution")
    faces, grey = _faces(rgb)
    m["faces"] = len(faces)
    if not faces:
        issues.append("no_face")
    elif len(faces) > 1 and faces[1][2] * faces[1][3] > 0.35 * faces[0][2] * faces[0][3]:
        issues.append("multiple_faces")  # a second face of comparable size: a group photo
    if faces:
        x, y, w, h = (int(v) for v in faces[0][:4])
        m["faceScore"] = round(float(faces[0][14]), 3)
        # frontal: the nose tip between the eyes (landmarks: right eye, left eye, nose, mouth corners)
        lm = np.array(faces[0][4:14], float).reshape(5, 2)
        eye_mid = (lm[0] + lm[1]) / 2
        m["yaw"] = round(float((lm[2][0] - eye_mid[0]) / max(abs(lm[1][0] - lm[0][0]), 1)), 2)
        if abs(m["yaw"]) > 0.35:
            issues.append("not_frontal")
        m["face"] = [x, y, w, h]
        m["faceWidthPct"] = round(100 * w / W, 1)
        if w < 0.16 * W:
            issues.append("face_too_small")
        crop = grey[y:y + h, x:x + w]
        m["sharpness"] = round(float(cv2.Laplacian(crop, cv2.CV_64F).var()), 1)
        if m["sharpness"] < 40:
            issues.append("blurry")
        m["faceLuma"] = round(float(crop.mean()), 1)
        if m["faceLuma"] < 60:
            issues.append("too_dark")
        elif m["faceLuma"] > 215:
            issues.append("overexposed")
        cx, cy = x + w / 2, y + h / 2
        if not (0.1 * W < cx < 0.9 * W and 0.08 * H < cy < 0.85 * H):
            issues.append("face_cut")
    return {"ok": not issues, "issues": issues, "metrics": m}


# ───────────── sanitise (metadata) ─────────────

def sanitise(src, dst, face=None, long_side=1024):
    """Pixels only: orientation applied, then a new RGB image without EXIF/GPS/XMP/ICC; a crop around the face (3:4)
    so the reference shows the head and shoulders large enough."""
    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    W, H = im.size
    if face:
        x, y, w, h = face
        cw = min(W, int(3.2 * w))
        ch = min(H, int(cw * 4 / 3))
        cw = int(ch * 3 / 4)
        cx, cy = x + w / 2, y + h * 0.85
        l = int(min(max(0, cx - cw / 2), W - cw))
        t = int(min(max(0, cy - ch * 0.42), H - ch))
        im = im.crop((l, t, l + cw, t + ch))
    s = long_side / max(im.size)
    if s < 1:
        im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    clean = Image.new("RGB", im.size)
    clean.frombytes(im.tobytes())  # a fresh image: no info dict, no exif, no icc
    clean.save(dst, "PNG", optimize=True)
    return dst


# ───────────── background keying ─────────────

# Chroma keys: (channels that make the key colour, the others). Dominance = min(key channels) - max(other channels):
# the backdrop has a lot of it, skin / hair / black / white have none or a negative one.
KEYS = {"green": ((1,), (0, 2)), "magenta": ((0, 2), (1,)), "blue": ((2,), (0, 1))}
KEY_ORDER = ("green", "magenta", "blue")   # preference when several are free (green: the best tested)


def dominance(f, key):
    P, O = KEYS[key]
    return f[..., list(P)].min(-1) - f[..., list(O)].max(-1)


def choose_backdrop(rgb, face):
    """The chroma key colour for this person, chosen BEFORE generation from the photo: the region of the head (hair,
    face, beard, accessories; the outfit is always black) must not hold the key colour, or it would be keyed out.
    Returns (key, {key: share of the head region holding that colour})."""
    f = rgb.astype(np.float32) / 255
    H, W = rgb.shape[:2]
    if face:
        x, y, w, h = face
        reg = f[int(max(0, y - 0.7 * h)):int(min(H, y + 1.25 * h)), int(max(0, x - 0.45 * w)):int(min(W, x + 1.45 * w))]
    else:
        reg = f[int(0.1 * H):int(0.7 * H), int(0.2 * W):int(0.8 * W)]
    share = {k: round(float((dominance(reg, k) > 0.10).mean()), 4) for k in KEY_ORDER}
    free = [k for k in KEY_ORDER if share[k] < 0.004]
    return (free[0] if free else min(KEY_ORDER, key=lambda k: share[k])), share


def _local_backdrop(f, clear, sigma=24):
    """Backdrop colour around each pixel: a normalised blur of the pixels known to be backdrop. The studio backdrop is
    shaded (darker sides, a floor gradient): un-mixing the edge from ONE colour leaves a light or dark halo."""
    from scipy.ndimage import gaussian_filter
    w = gaussian_filter(clear.astype(np.float32), sigma)
    out = np.stack([gaussian_filter(f[..., c] * clear, sigma) for c in range(3)], -1) / np.maximum(w, 1e-4)[..., None]
    glob = np.median(f[clear], 0) if clear.any() else np.zeros(3, np.float32)
    far = w < 0.02
    out[far] = glob
    return out


def key_backdrop(rgb, face=None):
    """Alpha for a plain studio backdrop. Chroma backdrops (green, magenta, blue): the distance is how far a pixel is
    from the backdrop's key dominance. Otherwise (grey studio): Lab distance from the border colour. The figure is the
    largest component (holes filled), the edge colour is un-mixed from the LOCAL backdrop colour and the key colour is
    removed from the rim (despill), so there is no halo on black nor on ivory. `face` [x,y,w,h] protects the eyes from
    the interior despill (green or blue eyes keep their colour)."""
    from skimage.color import rgb2lab
    from scipy.ndimage import binary_fill_holes, label, gaussian_filter, binary_opening, binary_erosion, binary_dilation, distance_transform_edt
    f = rgb.astype(np.float32) / 255
    H, W = rgb.shape[:2]
    b = max(4, int(0.02 * min(H, W)))
    up = int(0.35 * H)  # top edge and the upper sides only: a bust's shoulders reach the sides and the bottom

    def border(x):
        return np.concatenate([x[:b].reshape(-1, *x.shape[2:]), x[:up, :b].reshape(-1, *x.shape[2:]), x[:up, -b:].reshape(-1, *x.shape[2:])])
    bg = np.median(border(f), 0)
    key = next((k for k in KEY_ORDER if (lambda d: d > 0.15)(min(bg[list(KEYS[k][0])]) - max(bg[list(KEYS[k][1])]))), None)
    if key:
        gd = dominance(f, key)
        gref = float(np.median(border(gd)))
        dist = np.clip((gref - gd) / max(gref, 1e-3), 0, 1) * 60.0
        lo, hi = 30.0, 48.0
    else:
        dist = np.linalg.norm(rgb2lab(f) - rgb2lab(bg[None, None]), axis=-1)
        lo = float(np.percentile(border(dist), 99)) + 2.0
        hi = lo + 8.0
    fg = binary_opening(dist > lo, iterations=2)
    lab_, n = label(fg)
    if n:
        sz = np.bincount(lab_.ravel())
        sz[0] = 0
        fg = lab_ == sz.argmax()
    filled = binary_fill_holes(fg)
    # enclosed gaps of backdrop (between an arm and the torso, closed by the hand) stay clear; small holes are filled
    holes, nh = label(filled & ~fg)
    if nh:
        hs = np.bincount(holes.ravel())
        hd = np.bincount(holes.ravel(), weights=dist.ravel()) / np.maximum(hs, 1)
        ys = np.where(filled.any(1))[0]
        cy = np.bincount(holes.ravel(), weights=np.repeat(np.arange(H), W).astype(np.float64)) / np.maximum(hs, 1)
        # only below the head (glass lenses show the backdrop too, and must stay opaque)
        clear = (hs > 40) & (hd < lo + 3) & (cy > ys[0] + 0.38 * (ys[-1] - ys[0]))
        clear[0] = False
        filled &= ~clear[holes]
    fg = filled
    a = np.clip((dist - lo) / (hi - lo), 0, 1)  # soft edge from the colour distance
    inner = binary_erosion(fg, iterations=2)
    if key:  # gaps inside curly hair show the backdrop: they keep their soft alpha instead of turning opaque
        inner &= dist > hi
    a[inner] = 1.0                                # inside the figure: opaque (grey hair or white shoes near the backdrop)
    a[~binary_dilation(fg, iterations=2)] = 0.0   # away from the figure: clear
    a = np.minimum(a, gaussian_filter(binary_dilation(fg, iterations=1).astype(np.float32), 0.6) * 1.6).clip(0, 1)
    lbg = _local_backdrop(f, a < 0.01)
    out = f.copy()
    m = (a > 0.02) & (a < 0.98)
    out[m] = np.clip((f[m] - (1 - a[m, None]) * lbg[m]) / a[m, None], 0, 1)
    if key:
        # despill: the key colour leaves the figure. Rim (12 px from the outside, and every soft pixel): fully. Inside:
        # also (light bounced from the backdrop, gaps in hair), except in the face box (eye colour).
        P, O = KEYS[key]
        rim = (distance_transform_edt(a > 0.5) < 12) | m
        keep = np.zeros((H, W), bool)
        if face is not None:
            x, y, w, h = (int(v) for v in face)
            keep[max(0, y):y + h, max(0, x):x + w] = True
        zone = rim | ~keep
        ex = np.maximum(dominance(out, key) - 0.01, 0) * zone
        for c in P:
            out[..., c] -= ex
        # the removed key colour was light: give its luminance back as neutral grey (no dark outline on ivory)
        lw = np.array([0.2126, 0.7152, 0.0722], np.float32)
        out += (ex * float(lw[list(P)].sum()))[..., None]
        out = out.clip(0, 1)
        # un-mixing can overshoot on the rim (more key colour removed than there was): the complement tint (a magenta
        # line on a green key) is lifted back to neutral there
        de = np.maximum(out[..., list(O)].min(-1) - out[..., list(P)].max(-1) - 0.01, 0) * rim
        for c in P:
            out[..., c] += de
        out = out.clip(0, 1)
    rgba = np.dstack([out * 255, a * 255]).round().clip(0, 255).astype(np.uint8)
    return rgba, {"backdrop": [round(float(v) * 255) for v in bg], "key": key or "plain", "keyLo": round(lo, 1)}


def halo_metrics(rgba, key):
    """Residual halo on the edge pixels (0.05 < alpha < 0.95): the key dominance left (should be <= 0.01), and the
    luminance step between the edge and the opaque pixels next to it, composited on black and on ivory."""
    from scipy.ndimage import binary_dilation
    f = rgba[..., :3].astype(np.float32) / 255
    a = rgba[..., 3].astype(np.float32) / 255
    e = (a > 0.05) & (a < 0.95)
    if not e.any():
        return {"edgePx": 0}
    dom = float(np.percentile(dominance(f[e], key), 99)) if key in KEYS else None
    inner = binary_dilation(e, iterations=3) & (a >= 0.95)
    L = lambda x: x @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    lum_e, lum_i = float(L(f[e]).mean()), float(L(f[inner]).mean()) if inner.any() else 0.0
    return {"edgePx": int(e.sum()), "edgeKeyDominanceP99": None if dom is None else round(dom, 3),
            "edgeMinusInnerLuma": round(lum_e - lum_i, 3)}


def face_box(rgb):
    s = 640 / max(rgb.shape[:2])
    small = rgb if s >= 1 else np.asarray(Image.fromarray(rgb).resize((round(rgb.shape[1] * s), round(rgb.shape[0] * s))))
    faces, _ = _faces(small)
    if not faces:
        return None
    k = 1 / min(s, 1)
    return [int(v * k) for v in faces[0][:4]]


# ───────────── per-user folder ─────────────

def udir(work, user):
    return os.path.join(work, "users", user)


def prepare(photo, user, work, consent, build=None, keep_input=False):
    if not consent:
        raise SystemExit("refused: explicit consent (--consent) is required to process the photo")
    q = check(photo)
    d = udir(work, user)
    os.makedirs(d, exist_ok=True)
    rec = {"user": user, "consent": {"given": True, "at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                                     "scope": "generate the avatar only; no training; original deleted after generation"},
           "quality": q, "build": build or NEUTRAL_BUILD, "buildSource": "user" if build else "neutral default",
           "keepInput": bool(keep_input)}
    if not q["ok"]:
        rec["status"] = "rejected"
        json.dump(rec, open(os.path.join(d, "record.json"), "w"), indent=1)
        return rec
    t = time.time()
    sanitise(photo, os.path.join(d, "input.png"), q["metrics"].get("face"))
    clean = np.asarray(Image.open(os.path.join(d, "input.png")).convert("RGB"))
    rec["backdrop"], rec["backdropShares"] = choose_backdrop(clean, face_box(clean))
    rec["sanitiseS"] = round(time.time() - t, 2)
    if keep_input:  # prototype only (synthetic photos): a copy for the comparison view
        shutil.copy(os.path.join(d, "input.png"), os.path.join(d, "input_shown.png"))
    rec["status"] = "prepared"
    json.dump(rec, open(os.path.join(d, "record.json"), "w"), indent=1)
    return rec


def users(work, status=None):
    root = os.path.join(work, "users")
    out = []
    for u in sorted(os.listdir(root)) if os.path.isdir(root) else []:
        r = json.load(open(os.path.join(root, u, "record.json")))
        if status is None or r["status"] in status:
            out.append(r)
    return out


def spec(work, stage, seed=7):
    jobs = []
    for r in users(work, ("prepared", "bust")):
        u = r["user"]
        if stage == "bust":
            jobs.append({"id": f"{u}_bust", "type": "gen", "prompt": "Edit image 1: " + BUST_PROMPT.format(backdrop=r.get("backdrop", "green")),
                         "refs": [f"users/{u}/input.png"], "w": BUST_WH[0], "h": BUST_WH[1], "seed": seed,
                         "out": f"users/{u}/bust_raw.png"})
        elif os.path.exists(os.path.join(udir(work, u), "bust_raw.png")):
            jobs.append({"id": f"{u}_full", "type": "gen", "prompt": "Edit image 1: " + FULL_PROMPT.format(build=r["build"], backdrop=r.get("backdrop", "green")),
                         "refs": [f"users/{u}/bust_raw.png"], "w": FULL_WH[0], "h": FULL_WH[1], "seed": seed,
                         "out": f"users/{u}/full_raw.png"})
    p = os.path.join(work, f"spec_{stage}.json")
    json.dump(jobs, open(p, "w"), indent=1)
    return p


def finish(work):
    """Key both renders, write the transparent avatars, then delete the photo (unless the prototype keeps it)."""
    st = {}
    for sp in ("state.json",):
        if os.path.exists(os.path.join(work, sp)):
            st = json.load(open(os.path.join(work, sp)))
    rep = {}
    for r in users(work, ("prepared",)):
        u, d = r["user"], udir(work, r["user"])
        if not (os.path.exists(os.path.join(d, "bust_raw.png")) and os.path.exists(os.path.join(d, "full_raw.png"))):
            continue
        t = time.time()
        man = {"schema": "evolv.personal-avatar", "version": 1}
        for v in ("bust", "full"):
            raw = np.asarray(Image.open(os.path.join(d, f"{v}_raw.png")).convert("RGB"))
            fb = face_box(raw)
            rgba, info = key_backdrop(raw, fb)
            info["halo"] = halo_metrics(rgba, info["key"])
            Image.fromarray(rgba, "RGBA").save(os.path.join(d, f"{v}.png"), optimize=True)
            Image.fromarray(rgba, "RGBA").save(os.path.join(d, f"{v}.webp"), quality=90, alpha_quality=100, method=6)
            r[f"{v}Key"] = info
            man[v] = manifest_entry(rgba, fb, f"{v}.webp")
        json.dump(man, open(os.path.join(d, "avatar.json"), "w"), indent=1)
        r["keyS"] = round(time.time() - t, 2)
        # privacy: the photo goes once both avatars exist
        os.remove(os.path.join(d, "input.png"))
        r["inputDeleted"] = True
        r["status"] = "done"
        json.dump(r, open(os.path.join(d, "record.json"), "w"), indent=1)
        rep[u] = r
    return rep


def manifest_entry(rgba, face, file):
    """What the app's personal engine needs to frame one image: its size, the box of the figure (alpha) and of the
    face, as shares of the image (0..1), so the stage keeps overlays off the face."""
    H, W = rgba.shape[:2]
    ys, xs = np.where(rgba[..., 3] > 8)
    box = [xs.min() / W, ys.min() / H, (xs.max() + 1 - xs.min()) / W, (ys.max() + 1 - ys.min()) / H]
    out = {"file": file, "w": W, "h": H, "figure": [round(float(v), 4) for v in box]}
    if face:
        out["face"] = [round(face[0] / W, 4), round(face[1] / H, 4), round(face[2] / W, 4), round(face[3] / H, 4)]
    return out


def delete(work, user):
    d = udir(work, user)
    if os.path.isdir(d):
        shutil.rmtree(d)
    return {"deleted": user}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["check", "prepare", "spec", "finish", "delete"])
    ap.add_argument("photo", nargs="?")
    ap.add_argument("--user")
    ap.add_argument("--work")
    ap.add_argument("--consent", action="store_true")
    ap.add_argument("--build", help="only a build the user stated; default: neutral")
    ap.add_argument("--keep-input", action="store_true")
    ap.add_argument("--stage", choices=["bust", "full"])
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    if a.cmd == "check":
        print(json.dumps(check(a.photo)))
    elif a.cmd == "prepare":
        print(json.dumps(prepare(a.photo, a.user, a.work, a.consent, a.build, a.keep_input)))
    elif a.cmd == "spec":
        print(spec(a.work, a.stage, a.seed))
    elif a.cmd == "finish":
        print(json.dumps({k: {kk: v[kk] for kk in ("status", "inputDeleted", "keyS")} for k, v in finish(a.work).items()}))
    else:
        print(json.dumps(delete(a.work, a.user)))
