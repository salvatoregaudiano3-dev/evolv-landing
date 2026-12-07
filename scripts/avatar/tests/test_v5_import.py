"""V5 importer tests: E1 full-view fitting, flat-background keying, names of the experimental lot.

  python3 -I -m pytest -q scripts/avatar/tests/test_v5_import.py

SYNTHETIC ONLY: images are drawn here or derived from the masters; everything lives in temporary folders.
"""
import io, json, os, re, shutil, sys, tempfile, unittest
from contextlib import redirect_stdout

import numpy as np
from PIL import Image, ImageDraw

AV = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(AV))
sys.path.insert(0, AV)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import import_batch as I  # noqa: E402
import v5 as V5  # noqa: E402
from test_pipeline import catalogue  # noqa: E402

FULL, BUST = (1024, 2048), (1024, 1536)


def figure(size, seed=0):
    """Random-textured opaque figure on a transparent canvas (the alpha checks need a subject and a background)."""
    rng = np.random.default_rng(seed)
    w, h = size
    a = np.zeros((h, w, 4), np.uint8)
    a[..., :3] = rng.integers(0, 256, (h, w, 3), dtype=np.uint8)
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).ellipse((w * 0.25, h * 0.1, w * 0.75, h * 0.95), fill=255)
    a[..., 3] = np.asarray(m)
    return a


def lot_names():
    """The 53 file names of the experimental lot (AVATAR_V5 brief)."""
    def side(g, mt):
        n = [f"{g}_bust_face_p01~{mt}"] + [f"{g}_bust_base_{b}" for b in ("very-slim", "medium", "very-full")]
        n += [f"{g}_full_base_{b}" for b in ("very-slim", "slim", "medium", "full", "very-full")]
        n += [f"{g}_full_outfit-default_{b}" for b in ("very-slim", "slim", "medium", "full", "very-full")]
        n += [f"{g}_bust_top_tee~{b}" for b in ("very-slim", "medium", "very-full")]
        return n + [f"{g}_bust_face_p01~fair", f"{g}_bust_face_p01~deep", f"{g}_bust_face_p02~{mt}", f"{g}_bust_face_p02~fair", f"{g}_bust_face_p02~deep", f"{g}_full_base_medium~deep"]
    return side("m", "warm") + ["m_bust_hair_shoulder"] + side("f", "beige") + [
        "f_bust_hair_long", "f_bust_hair_long~platinum", "f_bust_hair_long~jet", "f_bust_hair_bob", "f_bust_hair_bob~platinum", "f_bust_hair_bob~jet"]


class E1(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="v5-e1-")

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def put(self, a, name="x.png"):
        p = os.path.join(self.tmp, name)
        Image.fromarray(a, "RGBA").save(p)
        return p

    def test_2_3_at_1024_is_padded_pixel_exact(self):
        a = figure((1024, 1536))
        out, warns = I.inspect(self.put(a), FULL)
        o = np.asarray(out)
        self.assertEqual(out.size, FULL)
        self.assertTrue((o[:256] == 0).all() and (o[1792:] == 0).all())
        np.testing.assert_array_equal(o[256:1792], a)  # no resampling: content preserved exactly
        self.assertTrue(any(w.startswith("padded from 1024x1536") for w in warns), warns)

    def test_1_2_at_1024_is_untouched(self):
        a = figure(FULL)
        out, warns = I.inspect(self.put(a), FULL)
        np.testing.assert_array_equal(np.asarray(out), a)
        self.assertEqual(warns, [])

    def test_other_sizes_scale_uniformly(self):
        a = figure((512, 768), 1)
        out, warns = I.inspect(self.put(a), FULL)
        o = np.asarray(out)
        self.assertTrue((o[:256, :, 3] == 0).all() and (o[1792:, :, 3] == 0).all())
        ref = np.asarray(Image.fromarray(a, "RGBA").convert("RGBa").resize((1024, 1536), Image.LANCZOS, box=(0, 0, 512, 768)).convert("RGBA"))
        np.testing.assert_array_equal(o[256:1792], ref)
        self.assertTrue(any("padded from 512x768" in w and "uniform scale 2.0000" in w for w in warns), warns)
        out, warns = I.inspect(self.put(figure((512, 1024), 2), "y.png"), FULL)
        self.assertEqual(out.size, FULL)
        self.assertTrue(any("resized uniformly" in w for w in warns), warns)

    def test_other_aspects_rejected_with_the_reason(self):
        with self.assertRaisesRegex(ValueError, r"aspect 1\.0000 differs .*1:2 or 2:3"):
            I.inspect(self.put(figure((1024, 1024))), FULL)
        with self.assertRaisesRegex(ValueError, "aspect 0.5000 differs from the master canvas 1024x1536"):
            I.inspect(self.put(figure(FULL)), BUST)  # the bust keeps its V4 rule
        out, warns = I.inspect(self.put(figure((512, 768))), BUST)
        self.assertEqual(warns, ["size 512x768 resized to 1024x1536 (Lanczos)"])


class Keying(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="v5-key-")
        cls.m = Image.open(os.path.join(ROOT, "art/avatar/masters/m_bust_master.webp")).convert("RGBA")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp)

    def test_master_on_flat_grey_is_keyed(self):
        p = os.path.join(self.tmp, "grey.png")
        Image.alpha_composite(Image.new("RGBA", self.m.size, (128, 128, 128, 255)), self.m).convert("RGB").save(p)
        out, warns = I.inspect(p, BUST)
        a, b = np.asarray(out)[..., 3] > 127, np.asarray(self.m)[..., 3] > 127
        iou = (a & b).sum() / (a | b).sum()
        print(f"keyed IoU vs the original alpha: {iou:.4f}")
        self.assertGreaterEqual(iou, 0.99)
        self.assertTrue(any(w.startswith("keyed flat background #808080") for w in warns), warns)

    def test_unreliable_or_non_flat_backgrounds_are_rejected(self):
        p = os.path.join(self.tmp, "touch.png")
        im = Image.new("RGB", (1024, 1536), (128, 128, 128))
        ImageDraw.Draw(im).rectangle((300, 600, 700, 1535), fill=(150, 140, 132))  # subject touching the border, ~10 ΔE from the background
        im.save(p)
        with self.assertRaisesRegex(ValueError, "keying refused: unreliable edge"):
            I.inspect(p, BUST)
        rng = np.random.default_rng(0)
        Image.fromarray(rng.integers(0, 256, (1536, 1024, 3), dtype=np.uint8), "RGB").convert("RGBA").save(p)
        with self.assertRaisesRegex(ValueError, "background not transparent.*keying refused: border is not a flat colour"):
            I.inspect(p, BUST)
        Image.new("RGBA", (1024, 1536), (20, 20, 20, 255)).save(p)
        with self.assertRaisesRegex(ValueError, "background not transparent"):
            I.inspect(p, BUST)


class Names(unittest.TestCase):
    KIND = [(r"_bust_face_p0\d~", "head"), (r"_base_", "body"), (r"_outfit-default_", "outfit"), (r"_top_tee~", "garment"), (r"_hair_[a-z]+~", "hair-lab"), (r"_hair_", "hair")]

    def test_every_lot_name_parses(self):
        names = lot_names()
        self.assertEqual(len(names), 53)
        for n in names:
            for ext in (".png", ".webp"):
                r = V5.parse_name(I.normalise_name(n + ext))
                want = next(k for pat, k in self.KIND if re.search(pat, n))
                self.assertIsNotNone(r, n)
                self.assertNotIn("error", r, n)
                self.assertEqual(r["kind"], want, n)
        self.assertTrue(V5.parse_name("m_bust_face_p01~warm.png")["reference"])
        self.assertFalse(V5.parse_name("f_bust_face_p01~warm.png")["reference"])  # f master tone is beige
        self.assertEqual(V5.parse_name("m_full_base_medium~deep.png")["key"], "medium~deep")
        self.assertEqual(V5.parse_name("m_full_base_medium~warm.png")["key"], "medium")
        self.assertEqual(V5.parse_name("f_bust_base_curvy.png")["build"], "curvy")

    def test_v4_names_and_errors(self):
        for n in ("m_bust_face_p02.png", "m_bust_top_tank~tan.png", "m_bust_top_tee~tucked.png", "m_full_hair_slick.png", "m_bust_hair_crop~purple.png"):
            self.assertIsNone(V5.parse_name(n), n)  # read by the V4 importer
        for n, why in (("m_bust_base_lean.png", "not a V5 build"), ("m_bust_base_curvy.png", "not a V5 build"), ("f_bust_base_stocky.png", "not a V5 build"),
                       ("m_bust_face_p02~green.png", "not a catalogue skin id"), ("m_full_outfit-default_medium~deep.png", "outfit-default"),
                       ("m_bust_bottom_joggers~medium.png", "full view only")):
            self.assertIn(why, V5.parse_name(n).get("error", ""), n)
        self.assertEqual(I.normalise_name("M_Full_Outfit-Default_Very-Slim (1).PNG"), "m_full_outfit-default_very-slim.png")

    def test_dry_run_reads_the_whole_lot_as_v5(self):
        tmp = tempfile.mkdtemp(prefix="v5-lot-")
        cat = os.path.join(tmp, "catalog.json")
        json.dump(catalogue(), open(cat, "w"))
        src = os.path.join(tmp, "delivery")
        os.makedirs(src)
        try:
            small = figure((256, 384))  # 2:3: bust canvas resized, full canvas padded
            for i, n in enumerate(lot_names()):
                Image.fromarray(small, "RGBA").save(os.path.join(src, n + (".png" if i % 2 else ".webp")))
            out = io.StringIO()
            cwd = os.getcwd()
            try:
                with redirect_stdout(out):
                    code = I.main(["--root", ROOT, "--from", src, "--dry-run", "--catalog", cat])
            finally:
                os.chdir(cwd)
            text = out.getvalue()
            plan = [l for l in text.splitlines() if re.match(r"^[mf]_(bust|full)_", l)][:53]
            self.assertEqual(code, 0, text)
            self.assertEqual(len(plan), 53)
            for l in plan:
                self.assertRegex(l, r"^\S+\s+import\s+v5-(head|body|outfit|garment|hair|hair-lab) → ", l)
            self.assertIn("53 files: 53 to import", text)
            self.assertIn("lab-only", next(l for l in plan if l.startswith("m_bust_hair_shoulder")))  # declared id
            self.assertIn("art/avatar/lab/f/f_bust_hair_bob~jet.webp", text)
        finally:
            shutil.rmtree(tmp)


if __name__ == "__main__":
    unittest.main()
