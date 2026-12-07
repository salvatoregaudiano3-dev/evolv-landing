"""Wide bust canvas (1536 x 1536) and smart cropping in the pipeline (bust_canvas.py, build_parts / import_batch /
views hooks). SYNTHETIC images only (drawn here, in temporary folders); the real masters.json is only read.

  python3 -I -m pytest -q scripts/avatar/tests/test_bust_canvas.py
"""
import copy, json, os, sys, tempfile, unittest

import numpy as np
from PIL import Image

AV = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, AV)
import build_parts as BP  # noqa: E402
import bust_canvas as BC  # noqa: E402
import import_batch as I  # noqa: E402
import views  # noqa: E402

MASTERS = json.load(open(os.path.join(AV, "masters.json")))


def figure(size, box, seed=0):
    """Opaque random-textured rectangle `box` (x0, y0, x1, y1) on a transparent canvas."""
    rng = np.random.default_rng(seed)
    a = np.zeros((size[1], size[0], 4), np.uint8)
    x0, y0, x1, y1 = box
    a[y0:y1, x0:x1, :3] = rng.integers(0, 256, (y1 - y0, x1 - x0, 3), dtype=np.uint8)
    a[y0:y1, x0:x1, 3] = 255
    return Image.fromarray(a, "RGBA")


class Geometry(unittest.TestCase):
    def test_legacy_masters_unchanged(self):
        self.assertEqual(BC.bust_canvas(MASTERS), (1024, 1536))
        self.assertEqual(BC.md_canvas((1024, 1536)), (768, 1152))
        self.assertEqual(BC.head_origin(MASTERS["m"]["views"]["bust"]), (0, 0))

    def test_widen_masters(self):
        w = BC.widen_masters(MASTERS)
        views.validate(w)
        self.assertEqual(BC.bust_canvas(w), (1536, 1536))
        self.assertEqual(BC.md_canvas(BC.bust_canvas(w)), (1152, 1152))
        for g in views.GENDERS:
            b0, b1 = MASTERS[g]["views"]["bust"], w[g]["views"]["bust"]
            self.assertEqual(b1["origin"], [256, 0])
            self.assertEqual(BC.head_origin(b1), (256, 0))
            for k, p in b0["anchors"].items():
                self.assertEqual(b1["anchors"][k], [p[0] + 256, p[1]])
        with self.assertRaisesRegex(ValueError, "not a legacy"):
            BC.widen_masters(w)

    def test_bad_origin_rejected(self):
        w = BC.widen_masters(MASTERS)
        w["m"]["views"]["bust"]["origin"] = [258, 0]
        with self.assertRaisesRegex(views.MastersError, "origin"):
            views.validate(w)
        w["m"]["views"]["bust"]["origin"] = [768, 0]
        with self.assertRaisesRegex(views.MastersError, "origin"):
            views.validate(w)

    def test_head_affines(self):
        """A bust point lands on the same full-view point after the bust moved (+256): T' = T . S^-1."""
        t = [0.3, 0.01, -0.01, 0.3, 358, 52]
        t1 = BC.shift_affine(t, 256, 0)
        app = lambda m, p: (m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5])  # noqa: E731
        for p in ([434, 439], [512, 203], [0, 0], [1023, 1535]):
            self.assertAlmostEqual(app(t, p)[0], app(t1, [p[0] + 256, p[1]])[0], places=9)
            self.assertAlmostEqual(app(t, p)[1], app(t1, [p[0] + 256, p[1]])[1], places=9)
        # bust view to bust view: S . T . S^-1
        tb = BC.shift_affine([1, 0, 0, 1, 0, 6], 256, 0, also_target=True)
        self.assertEqual(tb, [1, 0, 0, 1, 0, 6])

    def test_widen_manifest_matches_engine_rule(self):
        man = BP.read_manifest(os.path.join(os.path.dirname(os.path.dirname(AV)), BP.MANIFEST_TS))
        w = BC.widen_manifest(man)
        self.assertEqual(w["tiers"], {"full": [1536, 1536], "md": [1152, 1152]})
        for p0, p1 in zip(man["parts"], w["parts"]):
            self.assertEqual(p1["box"], [p0["box"][0] + 256, *p0["box"][1:]])
            self.assertEqual(p1["src"], p0["src"])
        for g in views.GENDERS:
            self.assertEqual(w["masters"][g]["views"]["bust"]["box"], [256, 0, 1024, 1536])
        self.assertEqual(w.get("files"), man.get("files"))


class SmartCropping(unittest.TestCase):
    def test_content_box_grid_and_md(self):
        im = figure((1536, 1536), (186, 190, 1350, 1536))
        box = BC.content_box(im)
        self.assertEqual(box, [184, 188, 1168, 1348])  # same numbers as the engine test (bust-canvas.ts contentBox)
        self.assertTrue(all(v % 4 == 0 and float(v * 0.75).is_integer() for v in box))
        self.assertEqual(BC.content_box(im, pad=12), [172, 176, 1192, 1360])
        self.assertIsNone(BC.content_box(Image.new("RGBA", (8, 8))))
        self.assertLess(BC.decoded_bytes(box), 1536 * 1536 * 4 * 0.67)

    def test_pad_keeps_head_pixels(self):
        im = figure((1024, 1536), (300, 150, 724, 1536), seed=3)
        out = BC.pad_to_canvas(im)
        self.assertEqual(out.size, (1536, 1536))
        a, b = np.asarray(out), np.asarray(im)
        self.assertTrue(np.array_equal(a[:, 256:1280], b))
        self.assertEqual(int(a[:, :256, 3].max()), 0)
        self.assertEqual(int(a[:, 1280:, 3].max()), 0)

    def test_wide_base_exported_cropped(self):
        """build_parts.export_cropped on a wide base: box on the grid, md = box x 0.75 exactly, files at the box size."""
        tmp = tempfile.mkdtemp(prefix="wide-base-")
        src = os.path.join(tmp, "src.webp")
        out = os.path.join(tmp, "pub", "bust_base.webp")
        figure((1536, 1536), (290, 200, 1250, 1536), seed=1).save(src, "WEBP", lossless=True)
        box, _ = BP.export_cropped(src, out, "lossy")
        self.assertTrue(all(v % 4 == 0 for v in box))
        self.assertEqual(Image.open(out).size, (box[2], box[3]))
        self.assertEqual(Image.open(BP.md_path(out)).size, (box[2] * 3 // 4, box[3] * 3 // 4))
        self.assertLess(box[2], 1536)


class PipelineHooks(unittest.TestCase):
    def test_prepare_masters(self):
        BP.prepare_masters(copy.deepcopy(MASTERS))
        self.assertEqual((BP.CANVAS, BP.MD), ((1024, 1536), (768, 1152)))
        legacy = BP.masters_manifest(copy.deepcopy(MASTERS), {}, {})
        self.assertNotIn("origin", legacy["m"]["views"]["bust"])
        self.assertNotIn("box", legacy["m"]["views"]["bust"])
        wide = BP.prepare_masters(BC.widen_masters(MASTERS))
        self.assertEqual((BP.CANVAS, BP.MD), ((1536, 1536), (1152, 1152)))
        self.assertTrue(BP.base_full(wide["m"]["views"]["bust"]).startswith("art/avatar/layers/"))
        mm = BP.masters_manifest(wide, {}, {}, {("m", "bust"): [272, 120, 992, 1416]})
        self.assertEqual(mm["m"]["views"]["bust"]["origin"], [256, 0])
        self.assertEqual(mm["m"]["views"]["bust"]["box"], [272, 120, 992, 1416])
        self.assertNotIn("box", mm["f"]["views"]["bust"])
        BP.prepare_masters(copy.deepcopy(MASTERS))  # restore the module state for other tests

    def test_import_canvas(self):
        self.assertEqual(I.view_canvas(MASTERS, "bust"), (1024, 1536), "the master's canvas wins")
        self.assertEqual(I.view_canvas(None, "bust"), (1536, 1536), "target for a view without master")
        self.assertEqual(I.view_canvas(BC.widen_masters(MASTERS), "bust"), (1536, 1536))
        tmp = tempfile.mkdtemp(prefix="wide-import-")
        p = os.path.join(tmp, "x.png")
        figure((1024, 1536), (300, 150, 724, 1536)).save(p)
        out, warns = I.inspect(p, (1536, 1536))
        self.assertEqual(out.size, (1536, 1536))
        self.assertTrue(any(w.startswith("legacy 1024x1536 placed") for w in warns), warns)
        self.assertTrue(np.array_equal(np.asarray(out)[:, 256:1280], np.asarray(Image.open(p).convert("RGBA"))))


if __name__ == "__main__":
    unittest.main()
