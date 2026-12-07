"""Tests of align.py (registration + exposure), masking.py (priors, masks) and the aligned import path.

  python3 -I -m pytest scripts/avatar/tests/test_align_masking.py -q     # from the repository root (~4 min)

SYNTHETIC ONLY: the real masters / variants are moved by known similarities with colour jitter, or edited with
drawn shapes (glasses, a face change); every file lives in a temporary directory (never committed). Nothing here
proves the masking kinds on real deliveries: that calibration waits for the first real image of each kind
(AVATAR_PIPELINE.md §5).
"""
import io, json, math, os, re, shutil, sys, tempfile, unittest, zipfile
from contextlib import redirect_stdout, redirect_stderr

import numpy as np
from PIL import Image, ImageDraw

AV = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(AV))
sys.path.insert(0, AV)
import align as A  # noqa: E402
import build_parts as B  # noqa: E402
import import_batch as I  # noqa: E402
import masking  # noqa: E402
import views  # noqa: E402
from test_pipeline import catalogue, full_view, tree_hash  # noqa: E402

MASTERS = views.load(AV)
BUST = MASTERS["m"]["views"]["bust"]
ANC = BUST["anchors"]
W, H = BUST["canvas"]


def master():
    return Image.open(os.path.join(ROOT, BUST["master"])).convert("RGBA")


def with_glasses(im):
    """Synthetic accessory: dark rims + lenses over both eyes and a bridge (drawn on the master)."""
    out = im.copy()
    d = ImageDraw.Draw(out)
    io_ = ANC["eyeR"][0] - ANC["eyeL"][0]
    for ex, ey in (ANC["eyeL"], ANC["eyeR"]):
        box = (ex - 0.42 * io_, ey - 0.22 * io_, ex + 0.42 * io_, ey + 0.24 * io_)
        d.rounded_rectangle(box, radius=int(0.1 * io_), outline=(18, 18, 20, 255), width=9, fill=(40, 55, 70, 255))
    d.line((ANC["eyeL"][0] + 0.42 * io_, ANC["eyeL"][1] - 0.05 * io_, ANC["eyeR"][0] - 0.42 * io_, ANC["eyeR"][1] - 0.05 * io_), fill=(18, 18, 20, 255), width=8)
    return out


def glasses_truth(im):
    return np.abs(np.asarray(with_glasses(im)).astype(int) - np.asarray(im).astype(int)).max(-1) > 10


def corner_err(Te, T):
    return Te.max_disp(W, H, T)


class Align(unittest.TestCase):
    """Known perturbations of the real m master: shift ±12 px, scale ±3 %, rotation ±2°, colour jitter."""

    CASES = [(1.0, 0.0, 12, -8, (1.04, 0.97, 1.0), (5, -4, 3)),
             (0.97, 2.0, -12, 10, (0.96, 1.03, 1.02), (-6, 3, 0)),
             (1.03, -2.0, 7, 12, (1.0, 1.0, 1.05), (0, 0, -5))]

    @classmethod
    def setUpClass(cls):
        cls.M = master()

    def test_recovers_known_similarity_within_1px_and_0_2pct(self):
        for kind in ("hair", "top"):
            prior = masking.stable_prior(kind, ANC, (H, W))
            for s, r, tx, ty, g, o in self.CASES:
                P, T = A.perturb(self.M, s, r, tx, ty, g, o)
                Te, met, _ = A.estimate(self.M, P, prior)
                err, serr = corner_err(Te, T), abs(Te.scale - T.scale) / T.scale
                print(f"{kind} case {(s, r, tx, ty)}: corner error {err:.3f} px, scale error {100 * serr:.4f} %, residual {met['residual']}")
                self.assertLessEqual(err, 1.0)
                self.assertLessEqual(serr, 0.002)
                self.assertLess(abs(Te.rotation - r), 0.05)

    def test_aligned_image_matches_master_and_exposure_is_normalised(self):
        P, _ = A.perturb(self.M, 1.02, -1.5, 9, -11, (1.06, 1.06, 1.06), (6, 6, 6))
        out, rep = A.align(self.M, P, "hair", ANC)
        self.assertEqual(rep["verdict"], "warn")  # 1.5° > the 1° warning
        self.assertTrue(rep["exposureCorrected"])
        a, m = np.asarray(out).astype(int), np.asarray(self.M).astype(int)
        core = masking.Geo(ANC, (H, W)).face_core() > 0.5
        diff = np.abs(a[..., :3] - m[..., :3]).mean(-1)[core]
        print("face core after alignment + exposure: mean |diff|", round(float(diff.mean()), 2), "exposure", rep["exposure"])
        self.assertLess(float(diff.mean()), 3.0)

    def test_identity_is_snapped_and_untouched(self):
        out, rep = A.align(self.M, self.M, "hair", ANC)
        self.assertTrue(rep["snapped"])
        self.assertFalse(rep["exposureCorrected"])
        self.assertEqual(rep["verdict"], "ok")
        self.assertTrue(np.array_equal(np.asarray(out), np.asarray(self.M)))

    def test_rejections(self):
        P, _ = A.perturb(self.M, 1.0, 7.0, 0, 0)
        _, rep = A.align(self.M, P, "hair", ANC)
        self.assertEqual(rep["verdict"], "reject")
        self.assertTrue(any("rotation" in r for r in rep["reasons"]))
        P, _ = A.perturb(self.M, 1.0, 0, 0, 0, (1.5, 1.5, 1.5), (30, 30, 30))
        _, rep = A.align(self.M, P, "hair", ANC)
        self.assertEqual(rep["verdict"], "reject")
        self.assertTrue(any("exposure" in r for r in rep["reasons"]), rep)
        # a skin-tone base keeps its colours: exposure is reported, never corrected
        _, rep = A.align(self.M, P, "master-tone", ANC)
        self.assertFalse(rep["exposureCorrected"])

    def test_changed_region_does_not_drag_the_registration(self):
        """A large edit (glasses) inside the face reference + a known shift: still recovered."""
        P, T = A.perturb(with_glasses(self.M), 1.0, 1.0, -10, 6)
        Te, _, robust = A.estimate(self.M, P, masking.stable_prior("acc-head", ANC, (H, W)))
        self.assertLessEqual(corner_err(Te, T), 1.0)


class Masking(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.M = master()

    def test_status_covers_every_layer_kind(self):
        for kind in B.LAYER_OF:
            self.assertIn(kind, masking.STATUS, kind)
            st = masking.STATUS[kind]
            self.assertTrue(st["extract"] in ("legacy", "masking") or st.get("blocked"), kind)
        for kind in I.ACC_KIND.values():
            self.assertIn(kind, masking.STATUS)

    def test_priors(self):
        shape = (H, W)
        for kind in ("hair", "beard", "eyes-closed", "head", "top", "acc-head", "acc-body", "acc-front"):
            ch, st = masking.change_prior(kind, ANC, shape), masking.stable_prior(kind, ANC, shape)
            self.assertEqual(ch.shape, shape)
            self.assertGreater(float(st.sum()), 1000, kind)
            self.assertTrue(0 <= ch.min() and ch.max() <= 1, kind)
        for kind in ("bottom", "shoes"):
            with self.assertRaises(ValueError):
                masking.change_prior(kind, ANC, shape)
        fv = full_view()["anchors"]
        b, s = masking.change_prior("bottom", fv, (2048, 1024)), masking.change_prior("shoes", fv, (2048, 1024))
        rows = lambda m: np.where(m.max(1) > 0.5)[0]  # noqa: E731
        self.assertLess(rows(b).min(), rows(s).min())
        self.assertGreater(rows(s).max(), rows(b).max() - 1)

    def test_glasses_mask_matches_the_drawn_accessory(self):
        """SYNTHETIC: glasses drawn on the master, delivered shifted / rotated / jittered."""
        truth = glasses_truth(self.M)
        P, _ = A.perturb(with_glasses(self.M), 0.98, -1.5, 11, -9, (1.03, 0.98, 1.0), (4, -3, 2))
        aligned, rep = A.align(self.M, P, "acc-head", ANC)
        self.assertNotEqual(rep["verdict"], "reject")
        layer, mrep = masking.extract("acc-head", self.M, aligned, ANC)
        alpha = np.asarray(layer)[..., 3] > 127
        recall = float((alpha & truth).sum() / truth.sum())
        precision = float((alpha & truth).sum() / max(alpha.sum(), 1))
        print("glasses: recall", round(recall, 3), "precision", round(precision, 3), mrep["mask"])
        self.assertGreater(recall, 0.9)
        self.assertGreater(precision, 0.8)
        # extraction after alignment ≈ the unperturbed extraction
        ref, _ = masking.extract("acc-head", self.M, with_glasses(self.M), ANC)
        d = np.abs(np.asarray(layer)[..., 3].astype(int) - np.asarray(ref)[..., 3].astype(int))
        print("alpha vs unperturbed extraction: max", int(d.max()), "mean", round(float(d.mean()), 4))
        self.assertLess(float(d.mean()), 0.5)

    def test_face_preset_head_layer(self):
        """SYNTHETIC face preset: features redrawn (darker brows, different lips); the layer is the whole face."""
        v = self.M.copy()
        d = ImageDraw.Draw(v)
        io_ = ANC["eyeR"][0] - ANC["eyeL"][0]
        for ex, ey in (ANC["eyeL"], ANC["eyeR"]):
            d.line((ex - 0.35 * io_, ey - 0.3 * io_, ex + 0.35 * io_, ey - 0.33 * io_), fill=(30, 20, 15, 255), width=12)
        mx, my = ANC["mouth"]
        d.ellipse((mx - 0.4 * io_, my - 0.1 * io_, mx + 0.4 * io_, my + 0.12 * io_), fill=(150, 70, 70, 255))
        P, _ = A.perturb(v, 1.01, 0.8, -6, 5)
        aligned, rep = A.align(self.M, P, "head", ANC)
        self.assertNotEqual(rep["verdict"], "reject")
        layer, mrep = masking.extract("head", self.M, aligned, ANC)
        a = np.asarray(layer)[..., 3]
        g = masking.Geo(ANC, (H, W))
        self.assertGreater(float((a[g.face_core() > 0.9] > 200).mean()), 0.95)  # the whole face is in the layer
        self.assertEqual(float((a[g.band(g.neck + 0.8 * io_, H, 1) > 0.5] > 0).mean()), 0.0)  # nothing on the torso
        self.assertLess(mrep["uncovered"], 0.01)

    def test_unchanged_delivery_is_an_empty_layer(self):
        with self.assertRaises(ValueError):
            masking.extract("acc-head", self.M, self.M, ANC)


class ImportAligned(unittest.TestCase):
    """import_batch.py with alignment (default) in a temporary root: a synthetic accessory delivered drifted."""

    @classmethod
    def setUpClass(cls):
        cls.repo_hash = tree_hash(os.path.join(ROOT, "art"), os.path.join(ROOT, "public/avatar"), os.path.join(AV, "reports"))
        T = cls.T = tempfile.mkdtemp(prefix="v4c-import-")
        for rel in ["scripts/avatar/masters.json", "scripts/avatar/qa_thresholds.json", "art/avatar/masters/m_bust_master.webp", "art/avatar/masters/f_bust_master.webp",
                    "public/avatar/raster/m/bust_base.webp", "public/avatar/raster/f/bust_base.webp"]:
            os.makedirs(os.path.dirname(os.path.join(T, rel)), exist_ok=True)
            shutil.copy(os.path.join(ROOT, rel), os.path.join(T, rel))
        open(os.path.join(T, "scripts/avatar/parts.json"), "w").write("[]")
        cls.delivery = os.path.join(T, "delivery")
        os.makedirs(cls.delivery)
        P, _ = A.perturb(with_glasses(master()), 1.015, 1.2, 8, -10, (1.03, 1.0, 0.98), (3, 0, -2))
        P.save(os.path.join(cls.delivery, "M-Bust-Acc-Glasses (1).PNG"))  # messy download name
        r, _ = A.perturb(master(), 1.0, 9.0, 0, 0)
        r.save(os.path.join(cls.delivery, "m_bust_acc_headphones.png"))  # rotated 9°: rejected by alignment
        master().save(os.path.join(cls.delivery, "m_bust_hairback_long.png"))  # staged (needs a real sample)
        cls.zip = os.path.join(T, "delivery.zip")
        with zipfile.ZipFile(cls.zip, "w") as z:
            for f in os.listdir(cls.delivery):
                z.write(os.path.join(cls.delivery, f), "batch/" + f)
        cat = os.path.join(T, "catalog.json")
        json.dump(catalogue(), open(cat, "w"))
        cls.args = ["--root", T, "--catalog", cat]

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

    def test_1_dry_run_from_zip(self):
        code, out, _ = self.run_import("--from", self.zip, "--dry-run")
        print("\n" + out)
        self.assertEqual(code, 2)
        lines = {}
        for l in out.splitlines():  # first line per file = the plan (the summary table repeats the names)
            if l[:1] in "mM" and " " in l:
                lines.setdefault(l.split()[0], l)
        self.assertIn("import", lines["M-Bust-Acc-Glasses"])
        self.assertIn("read as m_bust_acc_glasses.png", out)
        self.assertIn("acc-head → public/avatar/raster/m/acc_glasses.webp", out)
        self.assertIn("reject", lines["m_bust_acc_headphones.png"])
        self.assertIn("alignment rotation", lines["m_bust_acc_headphones.png"])
        self.assertIn("stage", lines["m_bust_hairback_long.png"])
        self.assertIn("per kind:", out)
        self.assertFalse(os.path.exists(os.path.join(self.T, "art/avatar/staging")))

    def test_2_import_aligned_then_idempotent(self):
        code, out, err = self.run_import("--from", self.delivery)
        print("\n" + out + err)
        self.assertEqual(code, 2, err)
        T = self.T
        parts = json.load(open(os.path.join(T, "scripts/avatar/parts.json")))
        self.assertEqual(parts, [{"gender": "m", "key": "accessories", "value": "glasses", "part": "acc-head", "variant": "art/avatar/variants/m_bust_acc_glasses.webp",
                                  "out": "public/avatar/raster/m/acc_glasses.webp", "align": True}])
        rep = json.load(open(os.path.join(T, "scripts/avatar/reports/m_acc_glasses.webp.json")))
        self.assertIn("align", rep)
        self.assertLess(abs(rep["align"]["transform"]["rotationDeg"] - 1.2), 0.05)
        last = json.load(open(os.path.join(T, "scripts/avatar/reports/last_import.json")))
        by = {e["file"]: e for e in last["items"]}
        e = by["M-Bust-Acc-Glasses (1).PNG"]
        self.assertEqual(e["kind"], "acc-head")
        self.assertIn(e["verdict"], ("ok", "warn"))
        for k in ("shiftPx", "scale", "rotationDeg", "residual", "exposureDelta"):
            self.assertIn(k, e["align"])
        self.assertIn("alignResidual", e["qa"]["metrics"])
        self.assertEqual(by["m_bust_acc_headphones.png"]["verdict"], "rejected")
        self.assertEqual(by["m_bust_hairback_long.png"]["verdict"], "staged")
        qa_md = open(os.path.join(T, "scripts/avatar/reports/QA_REPORT.md")).read()
        self.assertIn("## Alignment (align.py)", qa_md)
        self.assertIn("| m | bust | accessories:glasses | acc-head |", qa_md)
        man = open(os.path.join(T, B.MANIFEST_TS)).read()
        self.assertIn('"layer": "headAcc"', man)
        # the published layer is the glasses, on the master's frame
        layer = Image.open(os.path.join(T, "art/avatar/layers/m/acc_glasses.webp")).convert("RGBA")
        alpha = np.asarray(layer)[..., 3] > 127
        truth = glasses_truth(master())
        self.assertGreater(float((alpha & truth).sum() / truth.sum()), 0.85)
        # second run: nothing to do
        before = tree_hash(os.path.join(T, "art/avatar/variants"), os.path.join(T, "public"))
        code, out, _ = self.run_import("--from", self.delivery)
        self.assertIn("0 to import", out)
        self.assertIn("1 already imported", out)
        self.assertEqual(tree_hash(os.path.join(T, "art/avatar/variants"), os.path.join(T, "public")), before)

    def test_3_repository_untouched(self):
        self.assertEqual(tree_hash(os.path.join(ROOT, "art"), os.path.join(ROOT, "public/avatar"), os.path.join(AV, "reports")), self.repo_hash)


# one example value per placeholder of the production list's name patterns
PLACEHOLDER = {"g": ["m", "f"], "view": ["bust"], "tone": ["fair", "tan", "deep"], "build": ["athletic", "slim"], "style": ["curls"], "colour": ["black"],
               "preset": ["p02"], "tone master": ["warm"], "tag": ["base"], "x": ["tan"],
               "ref": ["long"]}  # hair colour reference style (m shoulder / f long; long exists for both)


def expand(p):
    """`{g}_full_top_{hoodie,tank}` / `shorts,leggings|joggers` / `{tone}` → every concrete name."""
    m = re.search(r"\{([^{}]*)\}", p)
    if m:
        opts = PLACEHOLDER.get(m[1]) or re.split(r"[,|]", m[1])
        return [x for o in opts for x in expand(p[: m.start()] + o.strip() + p[m.end():])]
    m = re.search(r"[a-z0-9]+(?:\|[a-z0-9]+)+", p)
    if m:
        return [x for o in m[0].split("|") for x in expand(p[: m.start()] + o + p[m.end():])]
    return [p]


class ProductionListNames(unittest.TestCase):
    """Every file name of AVATAR_ASSET_PRODUCTION_LIST.md is recognised without a sidecar (imported or staged)."""

    def test_studio_ids_staged_or_extracted(self):
        ids = catalogue()
        k = lambda f: (I.stage_kind(f, MASTERS, ids) or ("extract",))[0]  # noqa: E731
        self.assertEqual(k("m_bust_hair_fade.png"), "declared-hair")  # studio id, not saveable yet
        self.assertEqual(k("m_bust_hair_buzz.png"), "extract")
        self.assertEqual(k("m_bust_face_p02.png"), "extract")  # face preset → head (masking)
        self.assertEqual(k("m_bust_face_p02~warm.png"), "variant-warm")
        self.assertEqual(k("f_full_body_slim.png"), "master-build")
        self.assertEqual(k("m_bust_acc_backpack.png"), "acc-back")
        self.assertEqual(k("m_bust_hair_mohawk.png"), "extract")  # → rejected on the normal path
        self.assertEqual(I.id_status(ids, "m", "hair", "mohawk"), "unknown")
        for g in ("m", "f"):
            self.assertEqual(sorted(set(ids["studio"][g]["accessories"]) - set(I.ACC_KIND)), [])

    def test_every_listed_name_is_recognised(self):
        doc = open(os.path.join(ROOT, "AVATAR_ASSET_PRODUCTION_LIST.md")).read()
        tokens = set(re.findall(r"`(\{?[mfg]\}?_(?:bust|full|\{?view\}?)_[^`\s]*)`", doc))
        tokens = {t for t in tokens if not re.search(r"\{(slot|id)\}", t)}  # the generic naming rule itself
        names = set()
        for t in tokens:
            for n in expand(t):
                n = n if n.endswith((".png", ".webp")) else n + ".png"
                if re.fullmatch(r"[mf]_(bust|full)_[a-z0-9_~.-]+\.png", n):
                    names.add(n)
        # rows that list bare ids: "| Capelli busto | m: `curls, long, …` (18); f: `…` |", "| Top busto | per genere: `…` |"
        for row in doc.splitlines():
            slot = next((s for label, s in (("| Capelli busto", "hair"), ("| Top busto", "top")) if row.startswith(label)), None)
            if not slot:
                continue
            # only lists introduced by "m:", "f:" or "per genere:" are deliveries (other lists in the row are notes)
            for who, _, ids in re.findall(r"(?:(m|f): |(per genere): )`([a-z0-9-]+(?:, [a-z0-9-]+)+)`", row):
                for g in (who or "mf"):
                    names |= {f"{g}_bust_{slot}_{i}.png" for i in ids.split(", ")}
        existing = {os.path.basename(v["master"]).replace(".webp", ".png") for g in ("m", "f") for v in MASTERS[g]["views"].values()}
        names -= existing  # references to the approved masters, not deliveries
        self.assertGreater(len(names), 50)  # 56 since the V5 plan reduced the list (9884b0c)
        tmp = tempfile.mkdtemp(prefix="v4c-names-")
        try:
            for n in names:
                Image.new("RGBA", (8, 12) if "_bust_" in n else (8, 16)).save(os.path.join(tmp, n))
            items = I.plan(tmp, MASTERS, json.load(open(os.path.join(AV, "parts.json"))), catalogue(), "art/avatar/variants")
        finally:
            shutil.rmtree(tmp)
        bad = [(it["file"], it["reasons"]) for it in items if any(k in r for r in it["reasons"] for k in ("name must be", "no extraction kind", "not a catalogue id", "no layer known"))]
        print(f"{len(names)} production-list names; unrecognised: {bad}")
        self.assertEqual(bad, [])

    def test_v5_lot_names_are_recognised(self):
        """The 53 files of the experimental V5 lot (AVATAR_V5_CONTRACT.md) are planned as V5 sources, none rejected."""
        from test_v5_import import lot_names
        names = [n + ".png" for n in lot_names()]
        self.assertEqual(len(names), 53)
        tmp = tempfile.mkdtemp(prefix="v5-names-")
        try:
            fig = Image.new("RGBA", (256, 384))
            ImageDraw.Draw(fig).ellipse((64, 40, 192, 360), fill=(150, 110, 90, 255))  # a subject (the alpha checks need one)
            for n in names:
                fig.save(os.path.join(tmp, n))
            items = I.plan(tmp, MASTERS, json.load(open(os.path.join(AV, "parts.json"))), catalogue(), "art/avatar/variants")
        finally:
            shutil.rmtree(tmp)
        bad = [(it["file"], it.get("kind"), it["reasons"]) for it in items if not str(it.get("kind", "")).startswith("v5-")
               or any(k in r for r in it["reasons"] for k in ("name must be", "no extraction kind", "not a catalogue id", "no layer known"))]
        print(f"{len(items)} V5 lot names; unrecognised: {bad}")
        self.assertEqual(len(items), 53)
        self.assertEqual(bad, [])


if __name__ == "__main__":
    unittest.main()
