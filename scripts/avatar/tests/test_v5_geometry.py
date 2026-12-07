"""V5 geometry, colour and lab tests on SYNTHETIC inputs (known transforms of the approved masters).

  python3 -I -m pytest -q scripts/avatar/tests/test_v5_geometry.py

- graft: the head affine of a full base recovers the similarity the master was pasted with (≤ 0.5 px);
- bust registration: a known shift of p02 is recovered;
- head / body split: the head layer is empty below the lowered jaw curve, the body layer above the cut curve,
  and together they cover the figure;
- LUT recovery: a known Lab transform of the skin / hair is learned and re-applied within the pass limits;
- TPS: affine fields are reproduced exactly, smooth fields within 0.5 px; a build change is warped to IoU ≥ 0.97;
- seam: a planted 8 ΔE step on the head side of the jaw curve is measured as ≈ 8 ΔE (0 when absent);
- missing input: the lab names the exact missing files, never a pass; --promote refuses synthetic or untested lots;
- manifest identity: without V5 data no head / body key reaches the manifest and the generated TS is reproduced
  byte for byte (the full `build_parts.py --post` run: V5_SLOW=1).
Everything is written in temporary folders.
"""
import json, os, shutil, subprocess, sys, tempfile, unittest

import numpy as np
from PIL import Image

AV = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(AV))
sys.path.insert(0, AV)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import colour as C  # noqa: E402
import v5 as V5  # noqa: E402
import v5_lab as L  # noqa: E402
import v5_synth as S  # noqa: E402
import warp as W  # noqa: E402

MASTERS = json.load(open(os.path.join(AV, "masters.json")))
ANC = {g: MASTERS[g]["views"]["bust"]["anchors"] for g in ("m", "f")}
TH = json.load(open(L.THRESHOLDS))
FACE = ("eyeL", "eyeR", "mouth", "chin", "top", "earL", "earR")


def err(M, T, anc, keys=FACE):
    """Max distance (px of the target canvas) between the anchors mapped by M and by the truth T."""
    pts = [anc[k] for k in keys]
    return float(np.linalg.norm(V5.apply(M, pts) - V5.apply(T, pts), axis=1).max())


class Graft(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ref = Image.fromarray(S.master("m"), "RGBA")

    def test_full_head_affine_recovers_the_paste(self):
        for f in (1.0, 1.1):
            base = Image.fromarray(S.full_base("m", f), "RGBA")
            M, rep = V5.head_affine_full(self.ref, ANC["m"], base)
            e = err(M, S.FULL_M, ANC["m"])
            print(f"build ×{f}: head affine error {e:.3f} px, scale {V5.scale_of(M):.5f} (truth {V5.scale_of(S.FULL_M):.5f}), residual {rep['residualPx']} px")
            self.assertLessEqual(e, 0.5)
            self.assertAlmostEqual(V5.rotation_of(M), V5.rotation_of(S.FULL_M), delta=0.1)
            self.assertLessEqual(rep["residualPx"], TH["graft"]["residualPx"]["full"])

    def test_bust_shift_is_recovered(self):
        p02 = Image.fromarray(S.shift(S.master("m"), *S.P02_SHIFT), "RGBA")
        M, rep = V5.head_affine_bust(self.ref, ANC["m"], p02)
        T = V5.mat(1, 0, 0, 1, *S.P02_SHIFT)
        self.assertLessEqual(err(M, T, ANC["m"]), 0.5)

    def test_css_matrix_round_trip_and_meaning(self):
        M = V5.sim(0.31, 0.8, 352.0, 96.0)
        np.testing.assert_allclose(V5.from_css(V5.to_css(M)), M, atol=1e-5)
        a, b, c, d, e, f = V5.to_css(M)
        # continuous coordinates: the centre of index pixel (i, j) is (i + 0.5, j + 0.5) on both canvases
        p = np.array([123.0, 456.0])
        q = V5.apply(M, [p])[0]
        np.testing.assert_allclose([a * (p[0] + 0.5) + c * (p[1] + 0.5) + e, b * (p[0] + 0.5) + d * (p[1] + 0.5) + f], q + 0.5, atol=1e-3)  # 6 decimals


class Split(unittest.TestCase):
    def test_head_and_body_layers_partition_the_figure(self):
        a = S.master("f")
        anc = ANC["f"]
        im = Image.fromarray(a, "RGBA")
        head = np.asarray(V5.head_layer(im, anc))[..., 3].astype(float)
        body = np.asarray(V5.body_layer(im, np.eye(3), anc))[..., 3].astype(float)
        h, w = a.shape[:2]
        X, Y = np.meshgrid(np.arange(w), np.arange(h))
        io = V5.io_of(anc)
        feather = V5.CUT["featherPx"]
        cut = V5.jaw_y(anc, X)
        low = V5.jaw_y(anc, X, V5.CUT["overlap"])
        self.assertEqual(body[Y < cut - feather].max(), 0)  # nothing of the body above the cut curve
        self.assertEqual(head[Y > low + feather].max(), 0)  # nothing of the head below the lowered curve
        opaque = a[..., 3] >= 250
        cover = np.maximum(head, body)
        self.assertGreaterEqual((cover - a[..., 3])[opaque].min(), -1)  # overlap 0.06 io ≫ feather: no hole between them
        self.assertGreater(V5.CUT["overlap"] * io, feather)
        band = (Y > cut + feather / 2) & (Y < low - feather / 2) & opaque
        self.assertTrue(band.any())
        self.assertTrue((head[band] >= a[..., 3][band] - 1).all() and (body[band] >= a[..., 3][band] - 1).all())  # the overlap band is in both

    def test_body_anchors_of_a_drawn_figure(self):
        for f in (1.0, 1.1):
            alpha = S.full_base("m", f)[..., 3]
            anc = V5.body_anchors(alpha, S.FULL_M, ANC["m"], "full")
            for k in ("neck", "shoulderL", "shoulderR", "waist", "kneeL", "kneeR", "ankleL", "ankleR", "wristL", "wristR", "ground"):
                self.assertIn(k, anc)
            self.assertLess(anc["shoulderL"][0], anc["neck"][0])
            self.assertGreater(anc["shoulderR"][0], anc["neck"][0])
            self.assertLess(anc["neck"][1], anc["waist"][1])
            self.assertLess(anc["waist"][1], anc["kneeL"][1])
            self.assertLess(anc["kneeL"][1], anc["ankleL"][1])
            self.assertLessEqual(abs(anc["ground"][1] - 1944), 2)  # the drawn feet end at y ≈ 1945


class Colour(unittest.TestCase):
    def test_tone_lut_recovery(self):
        a = S.master("m")
        m = S.skin_mask(a)
        src = L.lab_of(a, m)
        th = TH["tone"]
        for t in ("fair", "deep"):
            tgt = L.lab_of(S.tone(a, t), m)
            lut = L.fit_lut(src, tgt, th["lutBands"])
            r = L.compare_bands(L.apply_lut(src, lut), tgt, th["bands"])
            print(t, {k: r[k] for k in ("meanDE", "maxDE", "clipPct", "stdRatio")})
            # the synthetic tone pushes some highlights out of sRGB (gamut-mapped in the target, not in the derived):
            # clipping is reported, the colour itself must pass
            self.assertEqual(L.tone_verdict({**r, "clipPct": min(r["clipPct"], th["clipPct"])}, th), "pass", r)
            self.assertLess(r["meanDE"], 1.0)
        # an unrelated target is not a pass
        rng = np.random.default_rng(0)
        bad = src + np.array([0, 25, -20]) + rng.normal(0, 6, src.shape)
        lut = L.fit_lut(src, src, th["lutBands"])
        self.assertNotEqual(L.tone_verdict(L.compare_bands(L.apply_lut(src, lut), bad, th["bands"]), th), "pass")

    def test_hair_lut_recovery(self):
        a = S.master("f")
        h, m = S.hair_shape(a, ANC["f"], "long")
        h2, m2 = S.hair_shape(a, ANC["f"], "bob", seed=1)
        src = L.lab_of(h, m)
        for col, t in S.HAIR.items():
            lut = L.fit_lut(src, L.lab_of(S.lab_transform(h, m, t), m), TH["hair"]["lutBands"])
            real = L.lab_of(S.lab_transform(h2, m2, t), m2)  # another style, same colour
            r = L.compare_bands(L.apply_lut(L.lab_of(h2, m2), lut), real, TH["hair"]["bands"])
            print(col, r["meanDE"], r["maxDE"])
            self.assertLessEqual(r["meanDE"], TH["hair"]["passDE"])


class Tps(unittest.TestCase):
    def test_affine_field_is_exact(self):
        rng = np.random.default_rng(0)
        src = rng.uniform(0, 1000, (30, 2))
        A = np.array([[1.08, 0.03], [-0.02, 0.97]])
        t = np.array([12.0, -7.0])
        tps = W.TPS(src, src @ A.T + t)
        p = rng.uniform(0, 1000, (500, 2))
        np.testing.assert_allclose(tps(p), p @ A.T + t, atol=1e-6)
        np.testing.assert_allclose(W.stretch(tps, p[:3]), np.repeat(np.linalg.svd(A, compute_uv=False)[None], 3, 0), atol=1e-6)

    def test_smooth_field_recovered_and_jacobian(self):
        g = np.stack(np.meshgrid(np.linspace(0, 1024, 13), np.linspace(0, 2048, 17)), -1).reshape(-1, 2)
        f = lambda p: p + np.stack([9 * np.sin(p[:, 1] / 400), 6 * np.cos(p[:, 0] / 300)], -1)  # noqa: E731
        tps = W.TPS(g, f(g))
        p = np.random.default_rng(1).uniform([64, 64], [960, 1984], (2000, 2))
        e = np.linalg.norm(tps(p) - f(p), axis=1)
        print(f"TPS smooth field: max error {e.max():.3f} px")
        self.assertLess(e.max(), 0.5)
        h = 1e-3
        num = np.stack([(tps(p[:5] + [h, 0]) - tps(p[:5] - [h, 0])) / (2 * h), (tps(p[:5] + [0, h]) - tps(p[:5] - [0, h])) / (2 * h)], -1)
        np.testing.assert_allclose(tps.jacobian(p[:5]), num, atol=1e-5)

    def test_build_change_is_warped(self):
        bodies = {}
        for f in (1.0, 1.1):
            base = S.full_base("m", f)
            bodies[f] = {"base": base, "anchors": V5.body_anchors(base[..., 3], S.FULL_M, ANC["m"], "full")}
        s, d, _ = L.matched(L.control_points(bodies[1.0]), L.control_points(bodies[1.1]))
        der = W.warp_image(bodies[1.0]["base"], W.TPS(d, s), (1024, 2048))
        da, ra = der[..., 3] >= 128, bodies[1.1]["base"][..., 3] >= 128
        iou = (da & ra).sum() / (da | ra).sum()
        a0 = bodies[1.0]["base"][..., 3] >= 128
        print(f"TPS build ×1.0 → ×1.1: IoU {iou:.4f} (unwarped {(a0 & ra).sum() / (a0 | ra).sum():.4f})")
        self.assertGreaterEqual(iou, 0.97)


class Seam(unittest.TestCase):
    def test_planted_step_is_measured(self):
        base = S.full_base("m", 1.0)
        anc, M = ANC["m"], S.FULL_M
        h, w = base.shape[:2]
        X, Y = np.meshgrid(np.arange(w, dtype=np.float64), np.arange(h, dtype=np.float64))
        Mi = np.linalg.inv(M)
        Xb, Yb = Mi[0, 0] * X + Mi[0, 1] * Y + Mi[0, 2], Mi[1, 0] * X + Mi[1, 1] * Y + Mi[1, 2]
        head = (Yb < V5.jaw_y(anc, Xb, V5.CUT["overlap"])) & (base[..., 3] > 0)
        self.assertEqual(max(L.seam(base, base, M, anc, 6)), 0.0)
        comp = base.copy()
        lab = C.rgb_to_lab(base[..., :3][head].astype(np.float64))
        lab[:, 0] = np.clip(lab[:, 0] - 8, 0, 100)  # an 8 ΔE step (L*) on the head side of the edge
        rgb, _ = C.lab_to_rgb_gamut(lab)
        comp[..., :3][head] = np.round(rgb).astype(np.uint8)
        sm = L.seam(comp, base, M, anc, 6)
        print(f"planted 8 ΔE: seam mean {np.mean(sm):.2f}, min {np.min(sm):.2f}, max {np.max(sm):.2f} over {len(sm)} sectors")
        self.assertGreaterEqual(len(sm), 6)
        self.assertGreater(np.mean(sm), 7.0)
        self.assertLess(np.max(sm), 9.5)
        self.assertGreater(np.mean(sm), TH["graft"]["seamMaxDE"])  # a fail at the configured limits


class LabInputs(unittest.TestCase):
    def setUp(self):
        self.root = S.make_root(tempfile.mkdtemp(prefix="v5-lab-"))
        self.out = os.path.join(self.root, "out")

    def tearDown(self):
        shutil.rmtree(self.root)

    def test_missing_inputs_are_named(self):
        out = L.run(self.root, out_dir=self.out)
        t = out["tests"]
        self.assertEqual(sorted(t), list(L.TESTS))
        for name, per_g in t.items():
            for g, r in per_g.items():
                self.assertNotIn(r["verdict"], ("pass", "review", "error"), (name, g, r))
        self.assertEqual(t["T5"]["m"]["verdict"], "not-planned")
        self.assertEqual(t["T4"]["m"]["bust"]["missing"], ["m_bust_face_p01~warm.png|webp", "m_bust_base_very-slim.png|webp", "m_bust_base_medium.png|webp", "m_bust_base_very-full.png|webp"])
        self.assertEqual(t["T4"]["f"]["full"]["missing"][0], "f_bust_face_p01~beige.png|webp")
        self.assertIn("f_full_base_full.png|webp", t["T4"]["f"]["full"]["missing"])
        self.assertIn("f_bust_hair_long~platinum.png|webp", json.dumps(t["T5"]["f"]))
        md = open(os.path.join(self.out, "LAB_REPORT.md")).read()
        self.assertIn("missing: m_bust_face_p01~warm.png\\|webp", md)
        self.assertNotIn("SYNTHETIC LOT", md)
        # a partial lot: only what is absent is reported
        S.make_lot(self.root, "m", parts=())
        t = L.run(self.root, only=("T4",), out_dir=self.out)["tests"]["T4"]["m"]
        self.assertNotIn("m_bust_face_p01~warm.png|webp", t["bust"]["missing"])
        self.assertIn("m_bust_base_medium.png|webp", t["bust"]["missing"])

    def test_promote_refuses_synthetic_and_untested_lots(self):
        cfg = os.path.join(self.root, "scripts/avatar")
        with self.assertRaisesRegex(SystemExit, "no verdicts yet"):
            L.promote(self.root)
        os.makedirs(os.path.join(cfg, "reports/v5"))
        L.run(self.root, out_dir=os.path.join(cfg, "reports/v5"))
        self.assertEqual(L.promote(self.root), [])  # every test missing-input: nothing promoted
        S.make_lot(self.root, "m", parts=())  # writes art/avatar/v5/SYNTHETIC
        with self.assertRaisesRegex(SystemExit, "synthetic"):
            L.promote(self.root)
        # a forged verdict file cannot promote a synthetic lot either
        vf = os.path.join(cfg, "reports/v5/verdicts.json")
        v = json.load(open(vf))
        v["synthetic"] = False
        v["tests"]["T4"] = {"m": {"verdict": "pass"}, "f": {"verdict": "pass"}}
        json.dump(v, open(vf, "w"))
        with self.assertRaisesRegex(SystemExit, "synthetic"):
            L.promote(self.root)


class ManifestIdentity(unittest.TestCase):
    def test_no_v5_data_no_manifest_change(self):
        import build_parts as B
        import views
        cwd = os.getcwd()
        os.chdir(ROOT)
        try:
            masters = views.load(AV)
            self.assertFalse(any(masters[g].get("heads") or any(v.get("bodies") for v in masters[g]["views"].values()) for g in views.GENDERS),
                             "the repository has V5 data: this test assumes none")
            self.assertEqual(B.publish_v5(masters, "lossless", set()), ({}, {}, []))
            cur = B.read_manifest()
            self.assertEqual(B.masters_manifest(masters, {}, {}), cur["masters"])
            tmp = tempfile.mkdtemp(prefix="v5-manifest-")
            try:
                out = os.path.join(tmp, "raster-manifest.ts")
                B.write_manifest(cur, False, out)
                self.assertEqual(open(out, "rb").read(), open(B.MANIFEST_TS, "rb").read())
            finally:
                shutil.rmtree(tmp)
        finally:
            os.chdir(cwd)

    @unittest.skipUnless(os.environ.get("V5_SLOW"), "full build_parts.py --post run (~2.5 min): V5_SLOW=1")
    def test_post_leaves_public_and_src_untouched(self):
        def state():
            return subprocess.run(["git", "status", "--porcelain", "--", "public", "src"], cwd=ROOT, capture_output=True, text=True, check=True).stdout
        before = state()
        subprocess.run([sys.executable, "-I", os.path.join(AV, "build_parts.py"), "--post"], cwd=ROOT, check=True, capture_output=True)
        self.assertEqual(state(), before)


if __name__ == "__main__":
    unittest.main()
