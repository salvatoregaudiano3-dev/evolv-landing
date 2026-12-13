"""Personal avatar -> RC3 (V6 engine) pack inputs, for a compatibility test in an ISOLATED copy of evolv-app.

The V6 engine draws one master head per gender, cut from the published `{g}/bust_base.webp` (1024x1536, head space),
over every body, with a per-body head affine measured by scripts/avatar/v6_kit_measure.py. A personal avatar fits that
model unchanged if the user's own bust becomes the master: it is registered onto the shipped master's face geometry
(similarity transform on the 5 YuNet landmarks: eyes, nose tip, mouth corners), so the engine's fixed head rectangles and
chin anchor still hold. Then:
  PUB/{g}/bust_base.webp      the user's registered bust (the other gender: the shipped one)
  RGBA/{g}_wbust_{build}.png   1536x1536: the registered bust moved by +256 px (the engine's wide-bust canvas)
  RGBA/{g}_full_{build}.png    1024x2048: the user's full figure
The official builder needs 8 builds per gender: a personal avatar has one (neutral) build, so the same images fill the
8 build slots (the app would hide the build picker). The other gender is filled from a V6 kit folder.

usage: rc3_personal_pack.py USERDIR GENDER PUBLISHED_ORIG KIT_RGBA OUT
"""
import os, shutil, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import personal_avatar as PA  # noqa: E402

BUILDS = {"m": ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"],
          "f": ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"]}


def on_grey(rgba, grey=200):
    a = rgba[..., 3:4].astype(np.float32) / 255
    return (rgba[..., :3] * a + grey * (1 - a)).round().astype(np.uint8)


def landmarks(rgba):
    f, _ = PA._faces(on_grey(rgba))
    if not f:
        raise SystemExit("no face found")
    return np.array(f[0][4:14], np.float32).reshape(5, 2)


def main(udir, g, pub0, kit, out):
    import cv2
    pub, rgba_dir = os.path.join(out, "published"), os.path.join(out, "rgba")
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(pub0, pub)
    os.makedirs(rgba_dir)
    master = np.asarray(Image.open(os.path.join(pub0, g, "bust_base.webp")).convert("RGBA"))
    bust = np.asarray(Image.open(os.path.join(udir, "bust.png")).convert("RGBA"))
    full = np.asarray(Image.open(os.path.join(udir, "full.png")).convert("RGBA"))
    lm_m, lm_u = landmarks(master), landmarks(bust)
    A, _ = cv2.estimateAffinePartial2D(lm_u, lm_m, method=cv2.LMEDS)
    H, W = master.shape[:2]
    reg = cv2.warpAffine(bust, A, (W, H), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    resid = float(np.linalg.norm((np.c_[lm_u, np.ones(5)] @ A.T) - lm_m, axis=1).mean())
    Image.fromarray(reg, "RGBA").save(os.path.join(pub, g, "bust_base.webp"), lossless=True)
    wide = np.zeros((1536, 1536, 4), np.uint8)
    wide[:, 256:256 + W] = reg[:1536]
    fullc = np.asarray(Image.fromarray(full, "RGBA").resize((1024, 2048), Image.LANCZOS))
    for b in BUILDS[g]:
        Image.fromarray(wide, "RGBA").save(os.path.join(rgba_dir, f"{g}_wbust_{b}.png"))
        Image.fromarray(fullc, "RGBA").save(os.path.join(rgba_dir, f"{g}_full_{b}.png"))
    og = "f" if g == "m" else "m"
    for b in BUILDS[og]:
        for v in ("wbust", "full"):
            shutil.copy(os.path.join(kit, f"{og}_{v}_{b}.png"), rgba_dir)
    print({"gender": g, "scale": round(float(np.hypot(A[0, 0], A[0, 1])), 3), "landmarkResidualPx": round(resid, 2)})


if __name__ == "__main__":
    main(*sys.argv[1:6])
