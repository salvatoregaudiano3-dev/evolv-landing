"""Tests of the avatar asset pipeline (views schema, bulk import, eyes-closed extraction, QA report, split manifest).

  python3 -I -m unittest discover -s scripts/avatar/tests -v        # from the repository root (~3 min)

Every fixture is SYNTHETIC and lives in a temporary directory: copies of committed sources renamed, or images
drawn here. Nothing is written to art/, public/ or scripts/avatar/ of the repository (checked by a test).
"""
import copy, hashlib, io, json, os, shutil, subprocess, sys, tempfile, unittest
from contextlib import redirect_stdout, redirect_stderr

import numpy as np
from PIL import Image, ImageDraw

AV = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(AV))
sys.path.insert(0, AV)
import views  # noqa: E402
import extract_layer as X  # noqa: E402
import qa  # noqa: E402
import build_parts as B  # noqa: E402
import import_batch as I  # noqa: E402

MASTERS = json.load(open(os.path.join(AV, "masters.json")))
CAT = None


def catalogue():
    global CAT
    if CAT is None:
        cwd = os.getcwd()
        CAT = I.catalogue_ids()
        os.chdir(cwd)
    return CAT


def tree_hash(*dirs):
    h = hashlib.sha256()
    for d in dirs:
        for base, _, files in sorted(os.walk(d)):
            for f in sorted(files):
                p = os.path.join(base, f)
                h.update(p.encode() + open(p, "rb").read())
    return h.hexdigest()


def full_view():
    """A synthetic full-body view entry (anchors only: no image is needed to validate the schema)."""
    a = copy.deepcopy(MASTERS["m"]["views"]["bust"]["anchors"])
    a = {k: [x, y // 3] for k, (x, y) in a.items()}
    a.update({"shoulderL": [380, 360], "shoulderR": [640, 360], "waist": [512, 900], "wristL": [330, 980], "wristR": [690, 980], "kneeL": [470, 1500], "kneeR": [550, 1500], "ankleL": [470, 1900], "ankleR": [550, 1900], "ground": [512, 1990]})
    return {"master": "art/avatar/masters/m_full_master.webp", "base": "public/avatar/raster/m/full_base.webp", "canvas": [1024, 2048], "anchors": a}


class ViewsSchema(unittest.TestCase):
    def test_current_masters_valid(self):
        views.load(AV)
        self.assertEqual(views.view_of(MASTERS, "m")["canvas"], [1024, 1536])
        self.assertFalse(views.has_view(MASTERS, "m", "full"))
        with self.assertRaises(views.MastersError):
            views.view_of(MASTERS, "m", "full")

    def test_full_view_accepted_with_body_anchors_only(self):
        m = copy.deepcopy(MASTERS)
        m["m"]["views"]["full"] = full_view()
        views.validate(m)
        del m["m"]["views"]["full"]["anchors"]["ground"]
        with self.assertRaisesRegex(views.MastersError, "missing anchors ground"):
            views.validate(m)

    def test_bad_canvas_and_order_rejected(self):
        m = copy.deepcopy(MASTERS)
        m["f"]["views"]["bust"]["canvas"] = [1022, 1536]
        m["m"]["views"]["bust"]["anchors"]["chin"] = [522, 100]
        with self.assertRaises(views.MastersError) as e:
            views.validate(m)
        self.assertIn("multiple of 4", str(e.exception))
        self.assertIn("go down in this order", str(e.exception))


def draw_face(closed=False, size=(1024, 1536)):
    """Synthetic bust on a transparent canvas, drawn on the male master's anchors."""
    anc = MASTERS["m"]["views"]["bust"]["anchors"]
    im = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse((300, 180, 724, 760), fill=(200, 148, 118, 255))  # head
    d.rectangle((440, 700, 600, 960), fill=(190, 140, 110, 255))  # neck
    d.ellipse((120, 900, 904, 1800), fill=(30, 30, 34, 255))  # body
    d.pieslice((300, 160, 724, 520), 180, 360, fill=(40, 28, 22, 255))  # hair
    for x, y in (anc["eyeL"], anc["eyeR"]):
        d.line((x - 50, y - 44, x + 50, y - 46), fill=(50, 35, 28, 255), width=9)  # brow
        if closed:
            d.arc((x - 40, y - 22, x + 40, y + 14), 20, 160, fill=(45, 30, 25, 255), width=5)  # lid line + lashes
        else:
            d.ellipse((x - 38, y - 16, x + 38, y + 16), fill=(240, 236, 230, 255))
            d.ellipse((x - 15, y - 15, x + 15, y + 15), fill=(70, 45, 30, 255))
    d.polygon([(512, 450), (490, 540), (540, 540)], fill=(175, 125, 100, 255))  # nose
    d.ellipse((470, 570, 574, 606), fill=(170, 80, 80, 255))  # mouth
    # skin texture: vertical shading so the registration has a gradient to lock on
    a = np.asarray(im).astype(np.float32)
    shade = (1 - 0.15 * (np.arange(size[1])[:, None] / size[1]))[..., None]
    a[..., :3] *= shade
    return Image.fromarray(a.astype(np.uint8), "RGBA")


class EyesClosed(unittest.TestCase):
    """Extraction of an eyes-closed overlay on synthetic images: registration on the face, only the eyes kept."""

    @classmethod
    def setUpClass(cls):
        cls.anc = MASTERS["m"]["views"]["bust"]["anchors"]
        cls.master = draw_face()
        cls.truth = draw_face(closed=True)
        # the variant is re-rendered slightly bigger and shifted, as ChatGPT does
        cls.variant = X.warp(cls.truth, 1.03, 512, 440, 517, 433)
        cls.layer, cls.rep = X.extract("eyes-closed", cls.master, cls.variant, cls.anc)

    def test_registration_recovers_the_transform(self):
        # truth → variant: scale 1.03 around (512,440) to (517,433); the recovered warp maps the variant back
        self.assertAlmostEqual(self.rep["scale"], 1 / 1.03, delta=0.012)
        self.assertLess(self.rep["faceDiff"], 6)

    def test_only_the_eye_regions_are_kept(self):
        a = np.asarray(self.layer)[..., 3]
        region = X.eye_regions(self.anc, a.shape)
        self.assertGreater((a > 0).sum(), 2000)
        self.assertEqual(int(a[region == 0].max()), 0, "alpha outside the eye regions")

    def test_composite_shows_closed_eyes(self):
        comp = np.asarray(Image.alpha_composite(self.master, self.layer)).astype(np.int32)
        truth = np.asarray(self.truth).astype(np.int32)
        master = np.asarray(self.master).astype(np.int32)
        core = X.eye_regions(self.anc, comp.shape[:2], feather=False) > 0
        err = np.abs(comp[..., :3] - truth[..., :3]).mean(-1)[core].mean()
        before = np.abs(master[..., :3] - truth[..., :3]).mean(-1)[core].mean()
        self.assertLess(err, before * 0.35, f"closed-eye error {err:.1f} vs open {before:.1f}")

    def test_qa_metrics_and_thresholds(self):
        m = qa.metrics("eyes-closed", qa.rgba(self.master), qa.over(qa.rgba(self.master), qa.rgba(self.layer)), self.anc, self.rep)
        self.assertEqual(m["outsideChange"], 0.0)
        self.assertGreater(m["eyeChange"], 2)
        th = json.load(open(os.path.join(AV, "qa_thresholds.json")))
        self.assertEqual(qa.judge("eyes-closed", m, th), [])
        self.assertTrue(qa.judge("eyes-closed", {**m, "eyeChange": 0.1}, th))


class Manifest(unittest.TestCase):
    def test_split_manifest_round_trip(self):
        d = tempfile.mkdtemp(prefix="a3-split-")
        cwd = os.getcwd()
        try:
            os.chdir(d)
            src = open(os.path.join(ROOT, B.MANIFEST_TS)).read()
            man = json.loads(src.split("RASTER_MANIFEST: RasterManifest = ", 1)[1].rstrip().rstrip(";"))
            B.write_manifest(man, split=True, path="m.ts")
            core = json.loads(open("m.ts").read().split("= ", 1)[1].rstrip().rstrip(";"))
            self.assertEqual(core["parts"], [])
            self.assertEqual(core["split"], {"m": "/avatar/raster/m/manifest.json", "f": "/avatar/raster/f/manifest.json"})
            back = [p for g in "mf" for p in json.load(open(f"public/avatar/raster/{g}/manifest.json"))["parts"]]
            self.assertEqual(sorted(json.dumps(p) for p in back), sorted(json.dumps(p) for p in man["parts"]))
            B.write_manifest(man, split=False, path="m.ts")  # back inline: per-gender files removed
            self.assertFalse(os.path.exists("public/avatar/raster/m/manifest.json"))
        finally:
            os.chdir(cwd)
            shutil.rmtree(d)

    def test_qa_report_rows(self):
        md = B.qa_report_md([{"gender": "m", "view": "bust", "option": "hair:x", "kind": "hair", "status": "needs-fix", "failures": ["faceDiff 30 > 22"], "metrics": {"faceDiff": 30}, "full": 1.0, "md": 0.5, "thumb": None, "box": "[0, 0, 4, 4]", "decoded": "0.00 / 0.00"}])
        self.assertIn("**1 assets: 0 ok, 1 needs-fix.**", md)
        self.assertIn("| m | bust | hair:x | hair | **needs-fix** | faceDiff 30 > 22 |", md)


class Import(unittest.TestCase):
    """import_batch.py end to end in a temporary repository root (masters + one existing part copied there)."""

    @classmethod
    def setUpClass(cls):
        cls.repo_hash = tree_hash(os.path.join(ROOT, "art"), os.path.join(ROOT, "public/avatar"), os.path.join(AV, "reports"))
        cls.parts_before = open(os.path.join(AV, "parts.json")).read()
        T = cls.T = tempfile.mkdtemp(prefix="a3-import-")
        cp = lambda rel: (os.makedirs(os.path.dirname(os.path.join(T, rel)), exist_ok=True), shutil.copy(os.path.join(ROOT, rel), os.path.join(T, rel)))
        for rel in ["scripts/avatar/masters.json", "scripts/avatar/qa_thresholds.json", "scripts/avatar/reports/m_hair_slick.webp.json",
                    "art/avatar/masters/m_bust_master.webp", "art/avatar/masters/f_bust_master.webp", "art/avatar/variants/m_bust_hair_slick.webp",
                    "art/avatar/layers/m/hair_slick.webp", "public/avatar/raster/m/bust_base.webp", "public/avatar/raster/f/bust_base.webp"]:
            cp(rel)
        slick = [p for p in json.loads(cls.parts_before) if p["value"] == "slick"]
        open(os.path.join(T, "scripts/avatar/parts.json"), "w").write(json.dumps(slick, indent=2))
        inbox = cls.inbox = os.path.join(T, "art/avatar/inbox")
        os.makedirs(inbox)
        var = Image.open(os.path.join(ROOT, "art/avatar/variants/m_bust_hair_slick.webp"))
        var.save(os.path.join(inbox, "m_bust_hair_buzz.png"))  # valid: a renamed copy of a real variant
        var.save(os.path.join(inbox, "m_bust_hair_slick.png"))  # identical to the imported slick: skipped
        var.save(os.path.join(inbox, "m_bust_hair_mohawk.png"))  # not a catalogue id
        var.save(os.path.join(inbox, "f_bust_beard_short.png"))  # beard is not a female option
        var.resize((1024, 1024)).save(os.path.join(inbox, "m_full_hair_slick.png"))  # 1:1 on the full canvas (1:2 / 2:3 are fitted: test_v5_import.py)
        var.save(os.path.join(inbox, "m_bust_shoes_minimal.png"))  # no extraction kind for shoes
        var.save(os.path.join(inbox, "Hair Buzz.png"))  # bad name
        var.convert("RGB").save(os.path.join(inbox, "m_bust_beard_full.png"))  # no alpha
        var.resize((1024, 1024)).save(os.path.join(inbox, "m_bust_beard_goatee.png"))  # wrong aspect
        Image.new("RGBA", (1024, 1536), (20, 20, 20, 255)).save(os.path.join(inbox, "m_bust_beard_mustache.png"))  # opaque
        open(os.path.join(inbox, "m_bust_top_tee.png"), "wb").write(b"not an image")
        cls.cfg = os.path.join(T, "scripts/avatar")
        cat = os.path.join(T, "catalog.json")
        json.dump(catalogue(), open(cat, "w"))
        # legacy path (no registration step): the exact rows and layers of the pre-V4 importer; the aligned path is
        # covered by test_align_masking.py
        cls.args = ["--root", T, "--catalog", cat, "--no-align"]

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.T)

    def run_import(self, *extra):
        cwd = os.getcwd()
        out, err = io.StringIO(), io.StringIO()
        try:
            with redirect_stdout(out), redirect_stderr(err):
                code = I.main(self.args + list(extra))
        finally:
            os.chdir(cwd)
        return code, out.getvalue(), err.getvalue()

    def state(self):
        return tree_hash(*(os.path.join(self.T, d) for d in ("art/avatar/variants", "art/avatar/layers", "public", "scripts/avatar"))) + str(os.path.exists(os.path.join(self.T, "src")) and tree_hash(os.path.join(self.T, "src")))

    def test_1_dry_run_writes_nothing_and_flags_every_bad_input(self):
        before = self.state()
        code, out, _ = self.run_import("--dry-run")
        print("\n" + out)
        self.assertEqual(code, 2)
        self.assertEqual(self.state(), before)
        lines = {}  # first table (the plan); the verdict table that follows repeats the names
        for l in out.splitlines():
            if l.startswith(("m_", "f_", "Hair")):
                lines.setdefault(l.split()[0], l)
        self.assertIn("import", lines["m_bust_hair_buzz.png"])
        self.assertIn("already imported", lines["m_bust_hair_slick.png"])
        for f, why in {"m_bust_hair_mohawk.png": "not a catalogue id", "f_bust_beard_short.png": "not a catalogue id", "m_full_hair_slick.png": "differs from the master canvas 1024x2048",
                       "m_bust_shoes_minimal.png": "no extraction kind", "m_bust_beard_full.png": "no alpha", "m_bust_beard_goatee.png": "aspect",
                       "m_bust_beard_mustache.png": "background not transparent", "m_bust_top_tee.png": "not a readable image"}.items():
            self.assertIn("reject", lines[f], f)
            self.assertIn(why, lines[f], f)
        self.assertIn("name must be", [l for l in out.splitlines() if l.startswith("Hair")][0])

    def test_2_import_then_idempotent(self):
        code, out, err = self.run_import()
        print("\n" + out + err)
        self.assertEqual(code, 2, err)  # rejects are reported, the valid file is imported
        T = self.T
        parts = json.load(open(os.path.join(T, "scripts/avatar/parts.json")))
        self.assertEqual([p["value"] for p in parts], ["slick", "buzz"])
        self.assertEqual(parts[1], {"gender": "m", "key": "hair", "value": "buzz", "part": "hair", "variant": "art/avatar/variants/m_bust_hair_buzz.webp", "out": "public/avatar/raster/m/hair_buzz.webp"})
        # lossless: the variant decodes to the inbox pixels
        self.assertTrue(np.array_equal(I.rgba_pixels(os.path.join(T, parts[1]["variant"])), I.rgba_pixels(os.path.join(self.inbox, "m_bust_hair_buzz.png"))))
        for rel in ["public/avatar/raster/m/hair_buzz.webp", "public/avatar/raster/m/md/hair_buzz.webp", "public/avatar/raster/m/thumb/hair-buzz.webp", "art/avatar/layers/m/hair_buzz.webp", "scripts/avatar/reports/m_hair_buzz.webp.qa.json", "scripts/avatar/reports/QA_REPORT.md", "scripts/avatar/reports/last_import.json"]:
            self.assertTrue(os.path.exists(os.path.join(T, rel)), rel)
        man = open(os.path.join(T, B.MANIFEST_TS)).read()
        self.assertIn('"/avatar/raster/m/hair_buzz.webp"', man)
        self.assertIn('"hair:buzz"', man)
        self.assertIn("| m | bust | hair:buzz | hair |", open(os.path.join(T, "scripts/avatar/reports/QA_REPORT.md")).read())
        # same pixels as slick, same registration → same layer as the slick part
        self.assertTrue(np.array_equal(I.rgba_pixels(os.path.join(T, "art/avatar/layers/m/hair_buzz.webp")), I.rgba_pixels(os.path.join(T, "art/avatar/layers/m/hair_slick.webp"))))
        # second run: nothing to do, nothing written
        before = self.state()
        code, out, _ = self.run_import()
        self.assertEqual(code, 2)
        self.assertIn("0 to import, 0 staged (recognised, extraction pending), 2 already imported", out)
        self.assertEqual(self.state(), before)

    def test_3_failed_build_rolls_back(self):
        T = self.T
        before_parts = open(os.path.join(T, "scripts/avatar/parts.json")).read()
        # hair with no dark pixel (every colour lifted): the hair mask is empty → "empty layer" → the build fails
        a = np.asarray(Image.open(os.path.join(T, "art/avatar/variants/m_bust_hair_slick.webp")).convert("RGBA")).astype(np.int32)
        a[..., :3] = np.minimum(a[..., :3] + 120, 255)
        bad = os.path.join(self.inbox, "m_bust_hair_curls.png")
        Image.fromarray(a.astype(np.uint8), "RGBA").save(bad)
        try:
            code, out, err = self.run_import()
        finally:
            os.remove(bad)
        print("\n" + out + err)
        self.assertEqual(code, 1)
        self.assertIn("rolling back", err)
        self.assertEqual(open(os.path.join(T, "scripts/avatar/parts.json")).read(), before_parts)
        for rel in ["art/avatar/variants/m_bust_hair_curls.webp", "art/avatar/layers/m/hair_curls.webp", "public/avatar/raster/m/hair_curls.webp", "scripts/avatar/reports/m_hair_curls.webp.json"]:
            self.assertFalse(os.path.exists(os.path.join(T, rel)), rel)
        man = open(os.path.join(T, B.MANIFEST_TS)).read()
        self.assertNotIn("hair_curls", man)
        self.assertIn("hair_buzz", man)  # the earlier import survives the rollback

    def test_4_repository_untouched(self):
        self.assertEqual(tree_hash(os.path.join(ROOT, "art"), os.path.join(ROOT, "public/avatar"), os.path.join(AV, "reports")), self.repo_hash)
        self.assertEqual(open(os.path.join(AV, "parts.json")).read(), self.parts_before)


class Validation(unittest.TestCase):
    """validate.py on the real manifest (read-only), then on in-memory mutations of it."""

    @classmethod
    def setUpClass(cls):
        import validate as V
        cls.V = V
        cwd = os.getcwd()
        os.chdir(ROOT)
        try:
            cls.schema = V.schema_dump()
            cls.manifest = B.read_manifest()
        finally:
            os.chdir(cwd)
        cls.thresholds = json.load(open(os.path.join(AV, "qa_thresholds.json")))

    def run_v(self, manifest=None, schema=None, **kw):
        return self.V.validate(manifest or self.manifest, MASTERS, schema or self.schema, self.thresholds, os.path.join(AV, "reports"), root=ROOT, **kw)

    def test_real_manifest_passes(self):
        errors, warnings, stats = self.run_v()
        self.assertEqual(errors, [])
        self.assertEqual(stats["parts"], len(json.load(open(os.path.join(AV, "parts.json")))))
        self.assertTrue(any("needs-fix" in w for w in warnings))
        self.assertTrue(any("[qa]" in e for e in self.run_v(strict_qa=True)[0]))

    def test_each_error_class_is_caught(self):
        m = copy.deepcopy(self.manifest)
        p = m["parts"][0]
        p["box"] = [p["box"][0] + 2, p["box"][1], 2000, p["box"][3]]  # off grid, outside canvas, wrong file size
        m["parts"][1]["value"] = "mohawk"  # unknown id
        tank = next(x for x in m["parts"] if x["value"] == "tank")
        del tank["base"], tank["baseBox"]  # compat: tank requires its base
        m["files"][m["parts"][2]["src"]] = "000000000000"  # stale hash
        m["masters"]["m"]["views"]["bust"]["anchors"]["eyeL"] = [0, 0]  # anchors drift
        del m["thumbs"]["f"]["top:tee"]  # master look without thumbnail
        errors = self.run_v(m)[0]
        for cat in ("[box]", "[tier]", "[id]", "[compat]", "[hash]", "[anchor]", "[thumb]"):
            self.assertTrue(any(e.startswith(cat) for e in errors), cat + "\n" + "\n".join(errors))
        s = copy.deepcopy(self.schema)
        s["budgets"]["partBody"]["full"] = 1000
        self.assertTrue(any(e.startswith("[budget]") for e in self.run_v(schema=s)[0]))

    def test_versioning_and_changelog(self):
        m = copy.deepcopy(self.manifest)
        self.assertRegex(m["assetVersion"], "^[0-9a-f]{12}$")
        self.assertIsNone(B.changelog_entry(m, m))
        prev = copy.deepcopy(m)
        prev["assetVersion"] = "0" * 12
        u = sorted(prev["files"])[0]
        prev["files"][u] = "f" * 12
        e = B.changelog_entry(prev, m)
        self.assertIn("1 changed", e)
        self.assertIn(u, e)
        with tempfile.TemporaryDirectory() as d:
            f = os.path.join(d, "CL.md")
            self.assertTrue(B.write_changelog(e, m["assetVersion"], f))
            before = open(f).read()
            self.assertFalse(B.write_changelog(e, m["assetVersion"], f))  # same version: unchanged
            self.assertEqual(open(f).read(), before)

    def test_tint_study_is_deterministic_and_matches_report(self):
        import tint_study as T
        cwd = os.getcwd()
        os.chdir(ROOT)
        try:
            masters = views.load(AV)
            img = {g: Image.open(views.view_of(masters, g)["master"]) for g in views.GENDERS}
            anc = {g: views.view_of(masters, g)["anchors"] for g in views.GENDERS}
            skin = T.compare(T.skin_pixels(img["m"], anc["m"]), T.skin_pixels(img["f"], anc["f"]), T.FAR_SKIN)
        finally:
            os.chdir(cwd)
        rep = json.load(open(os.path.join(AV, "reports", "tint_study.json")))
        self.assertEqual(skin["methods"], rep["skin"]["methods"])
        self.assertGreater(skin["methods"]["multiply"]["meanBandDE"], 2.3)  # above JND: skin is per-render


if __name__ == "__main__":
    unittest.main()
