#!/usr/bin/env python3
"""Copy the MPFB2 guides the V3 pilot needs into the repo, compact: 8-bit depth (the ControlNet reads 8 bits),
the silhouette mask, the anchors JSON and the projected vertices (build-to-build correspondences).

  python3 -I scripts/avatar/mpfb/export_guides.py <render_dir> art/avatar/guides
"""
import os
import shutil
import sys

import numpy as np
from PIL import Image


def main():
    src, dst = sys.argv[1], sys.argv[2]
    os.makedirs(dst, exist_ok=True)
    n = 0
    for f in sorted(os.listdir(src)):
        p = os.path.join(src, f)
        if f.endswith("_depth.png"):
            d = np.asarray(Image.open(p)).astype(np.float32)
            d = d / (65535.0 if d.max() > 255 else 255.0)
            Image.fromarray((d * 255 + 0.5).astype(np.uint8)).save(os.path.join(dst, f), optimize=True)
        elif f.endswith("_mask.png") or f.endswith(".json") and "@" in f or f.endswith("_verts.npz"):
            shutil.copy(p, os.path.join(dst, f))
        else:
            continue
        n += 1
    print(n, "files →", dst)


if __name__ == "__main__":
    main()
