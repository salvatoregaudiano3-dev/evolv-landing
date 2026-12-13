"""Compare the preview's in-browser composites (dumped by test_preview.cjs) with compose_v71.compose() on the same assets.

usage: check_fidelity.py ASSETS_DIR DUMP_DIR      (DUMP_DIR holds fid_*.json + fid_*.png)
Prints, per look: mean |dRGB| over pixels opaque in either image, mean |dA|, share of pixels with |d|>24.
"""
import glob, json, os, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from compose_v71 import compose  # noqa: E402

root, dump = sys.argv[1], sys.argv[2]
res = []
for jp in sorted(glob.glob(os.path.join(dump, "fid_*.json"))):
    m = json.load(open(jp))
    got = np.asarray(Image.open(jp[:-5] + ".png").convert("RGBA")).astype(np.int16)
    ref = compose(root, m["g"], m["view"], m["build"], m["look"]).astype(np.int16)
    vis = (np.maximum(got[..., 3], ref[..., 3]) > 0)
    # compare on a grey matte so colour under near-zero alpha does not count
    def matte(x):
        a = x[..., 3:4] / 255.0
        return x[..., :3] * a + 128 * (1 - a)
    d = np.abs(matte(got) - matte(ref))
    r = {"look": os.path.basename(jp)[4:-5], "meanAbsRGB": round(float(d[vis].mean()), 2),
         "meanAbsA": round(float(np.abs(got[..., 3] - ref[..., 3]).mean()), 3),
         "fracOver24": round(float((d.max(-1)[vis] > 24).mean()), 5)}
    res.append(r)
    print(json.dumps(r))
