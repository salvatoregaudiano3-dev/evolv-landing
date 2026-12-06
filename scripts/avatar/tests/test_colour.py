"""Tests of scripts/avatar/colour.py (eye/hair colour derivation).

  python3 -I -m unittest scripts/avatar/tests/test_colour.py -v      # from the repository root (~10 s)

Synthetic fixtures are drawn here; the derive() test reads the committed masters and writes ONLY to a temporary
directory.
"""
import json, os, sys, tempfile, unittest

import numpy as np
from PIL import Image

AV = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, AV)
import colour as C  # noqa: E402


def synthetic_eye(cx=60.0, cy=40.0, r=14.0, size=(80, 120)):
    """Skin, white sclera almond, brown textured iris, black pupil, white catchlight up-right."""
    h, w = size
    yy, xx = np.mgrid[0:h, 0:w]
    img = np.zeros((h, w, 3)) + np.array([200, 150, 120])
    almond = ((xx - cx) / 34) ** 2 + ((yy - cy) / 13) ** 2 <= 1
    img[almond] = [225, 220, 215]
    d = np.hypot(xx - cx, yy - cy)
    rng = np.random.default_rng(1)
    tex = rng.normal(0, 8, (h, w))
    iris = almond & (d <= r)
    img[iris] = (np.array([110, 72, 40]) + tex[iris, None] * np.array([1, 0.7, 0.4]))
    img[almond & (d <= 0.38 * r)] = [12, 10, 9]
    cl = np.hypot(xx - (cx + 4), yy - (cy - 5)) <= 1.6
    img[cl] = [252, 252, 250]
    return np.clip(img, 0, 255), cl


class ColourMaths(unittest.TestCase):
    def test_lab_roundtrip(self):
        rgb = np.array([[0, 0, 0], [255, 255, 255], [90, 56, 32], [65, 97, 138]], float)
        np.testing.assert_allclose(C.lab_to_rgb(C.rgb_to_lab(rgb)), rgb, atol=0.05)

    def test_gamut_mapping_keeps_lightness_and_stays_in_gamut(self):
        lab = np.array([[30.0, -40.0, -80.0], [50.0, 10.0, 10.0]])
        rgb, mapped = C.lab_to_rgb_gamut(lab)
        self.assertTrue(mapped[0]) and self.assertFalse(mapped[1])
        self.assertTrue(((rgb >= 0) & (rgb <= 255)).all())
        self.assertAlmostEqual(float(C.rgb_to_lab(rgb[:1])[0, 0]), 30.0, delta=0.5)

    def test_hex(self):
        self.assertEqual(C.rgb_hex(C.hex_rgb("#5A3820")), "#5A3820")


class Iris(unittest.TestCase):
    def test_detects_synthetic_iris(self):
        img, _ = synthetic_eye()
        L = C.rgb_to_lab(img)[..., 0]
        cx, cy, r, score = C.detect_iris(L, (58, 41), io=170)
        self.assertLess(abs(cx - 60) + abs(cy - 40), 2.5)
        self.assertLess(abs(r - 14), 1.6)

    def test_weight_is_confined_and_spares_catchlight_and_pupil(self):
        img, cl = synthetic_eye()
        lab = C.rgb_to_lab(img)
        w = C.iris_weight(lab, 60, 40, 14)[0]
        yy, xx = np.mgrid[0 : img.shape[0], 0 : img.shape[1]]
        d = np.hypot(xx - 60, yy - 40)
        self.assertEqual(float(w[d > 15.5].max()), 0.0)
        self.assertLess(float(w[cl].max()), 0.05)
        self.assertLess(float(w[d < 3].max()), 0.05)
        self.assertGreater(float(w[(d > 8) & (d < 12) & (yy > 40)].mean()), 0.6)

    def test_recolour_changes_only_weighted_pixels(self):
        img, cl = synthetic_eye()
        lab = C.rgb_to_lab(img)
        w = C.iris_weight(lab, 60, 40, 14)[0]
        new, meas, expected = C.iris_recolour(lab, w, "#5A3820", "#41618A")
        rgb, _ = C.lab_to_rgb_gamut(new)
        comp = img + w[..., None] * (rgb - img)
        self.assertTrue(np.array_equal(comp[w == 0], img[w == 0]))
        core = w > 0.5
        self.assertLess(float(C.rgb_to_lab(comp[core])[:, 2].mean()), float(lab[core][:, 2].mean()) - 10)  # bluer
        full = w > 0.95
        self.assertGreater(np.corrcoef(lab[full, 0], C.rgb_to_lab(comp)[full, 0])[0, 1], 0.9)  # texture kept


class Derive(unittest.TestCase):
    def test_derive_eye_layers_from_masters(self):
        with tempfile.TemporaryDirectory() as d:
            recs = C.derive(d, genders=("m",), kinds=("eye",))
            self.assertTrue(recs)
            man = json.load(open(os.path.join(d, "derived.json")))
            self.assertEqual(len(man["layers"]), len(recs))
            for r in recs:
                self.assertEqual(r["status"], "derived")
                self.assertEqual(r["slot"], "eyeColor")
                self.assertNotEqual(r["value"].upper(), "#5A3820")  # the depicted colour is rendered, not derived
                im = Image.open(os.path.join(d, r["src"]))
                self.assertEqual(im.mode, "RGBA")
                self.assertEqual(im.size, (r["w"], r["h"]))
                self.assertLessEqual(r["metrics"]["outsideDE"], C.EYE_QA["outsideDE"])
                # aligned with the master: the layer sits on the eye anchors
                self.assertLess(r["x"], 434) and self.assertGreater(r["x"] + r["w"], 608)
            # nothing written outside the temp dir
            self.assertEqual(sorted(os.listdir(d)), sorted([r["src"] for r in recs] + ["derived.json"]))


if __name__ == "__main__":
    unittest.main()
