# QA: pixel diff of two avatar-qa-combos.mjs outputs (candidate vs baseline) + layer-stack comparison.
# usage: python3 -I tests/avatar-qa-compare.py <candDir> <baseDir> <cropOutDir>
import json, sys, os
import numpy as np
from PIL import Image

cand, base, crops = sys.argv[1:4]
os.makedirs(crops, exist_ok=True)
L1, L0 = json.load(open(f"{cand}/layers.json")), json.load(open(f"{base}/layers.json"))
for vp in ("iphone", "desktop"):
    print(f"== {vp}  errors cand={L1[vp + '_errors']} base={L0[vp + '_errors']}")
    for e1, e0 in zip(L1[vp], L0[vp]):
        i = e1["i"]
        a = np.asarray(Image.open(f"{cand}/{vp}/{i}.png").convert("RGBA")).astype(np.int16)
        b = np.asarray(Image.open(f"{base}/{vp}/{i}.png").convert("RGBA")).astype(np.int16)
        c = e1["combo"]
        name = c["g"][0] + ":" + "/".join(str(c.get(k, "")) for k in ("hair", "beard") if c.get(k)) + "/" + (c["top"] if isinstance(c["top"], str) else "tank")
        if a.shape != b.shape:
            print(f"{i:2d} {name:45s} SIZE {a.shape} vs {b.shape}")
            continue
        d = np.abs(a - b)
        mx, mean = int(d.max()), float(d.mean()) / 255
        order1 = ",".join(l.split(" | ")[0] for l in e1["layers"])
        order0 = ",".join(l.split(" | ")[0] for l in e0["layers"])
        files1 = ",".join(os.path.basename(l.split(" | ")[1]) for l in e1["layers"])
        tier = "md" if "/md/" in e1["layers"][0] else "full"
        flag = "  <-- DIFF" if mx > 8 or mean > 0.01 else ""
        print(f"{i:2d} {name:45s} layers={order1:24s} {'same' if order1 == order0 else 'ORDER≠ ' + order0} tier={tier} max={mx} mean={mean:.5f}{flag}  [{files1}]")
        if flag:
            m = d.max(axis=2) > 8
            ys, xs = np.nonzero(m)
            y0, y1, x0, x1 = max(ys.min() - 10, 0), ys.max() + 10, max(xs.min() - 10, 0), xs.max() + 10
            strip = np.concatenate([a[y0:y1, x0:x1], b[y0:y1, x0:x1], np.clip(d[y0:y1, x0:x1] * 8, 0, 255)], axis=1).astype(np.uint8)
            strip[..., 3] = 255
            Image.fromarray(strip).save(f"{crops}/{vp}-{i}-cand_base_diffx8.png")
            print(f"     diff px>8: {int(m.sum())} in box x{x0}-{x1} y{y0}-{y1}")
