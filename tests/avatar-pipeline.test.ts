/**
 * Raster pipeline ↔ engine: scalability (synthetic 500-part catalogue, in memory), full-body views, eyes-closed
 * overlays and split (per-gender) manifests. Every catalogue here is SYNTHETIC: built from the real manifest in
 * memory, no file is read or written beyond the committed sources.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { performance } from "node:perf_hooks";

const E = await import("../src/avatar-engine/index.ts");
const R = await import("../src/avatar-engine/raster.ts");
type Manifest = import("../src/avatar-engine/raster.ts").RasterManifest;
type Config = import("../src/avatar-engine/config.ts").AvatarConfig;

const KEYS = ["hair", "beard", "top"] as const;

/** The real manifest plus `n` synthetic parts (spread over genders and slots), with a thumbnail each. */
function synthetic(n: number): Manifest {
  const m: Manifest = structuredClone(E.RASTER_MANIFEST) as Manifest;
  for (let i = 0; i < n; i++) {
    const g = i % 2 ? "f" : "m";
    const key = KEYS[i % 3];
    if (g === "f" && key === "beard") continue;
    const value = `syn${i}`;
    const reveal = key === "top" && i % 4 === 0;
    m.parts.push({
      gender: g,
      key,
      value,
      view: "bust",
      layer: key === "hair" ? "hairFront" : key,
      src: `/avatar/raster/${g}/${key}_${value}.webp`,
      box: [296, 152, 432, 336],
      ...(reveal ? { base: `/avatar/raster/${g}/bust_base_${value}.webp`, baseBox: [296, 184, 452, 724] } : {}),
      qa: { status: i % 7 ? "ok" : "needs-fix", failures: i % 7 ? [] : ["straightEdge 0.94 > 0.7"] },
    });
    m.thumbs[g][`${key}:${value}`] = { src: `/avatar/raster/${g}/thumb/${key}-${value}.webp`, color: "#7e513c" };
  }
  return m;
}

/** Mean time per call (ms) over `reps` calls. */
function time(reps: number, fn: (i: number) => unknown): number {
  for (let i = 0; i < 50; i++) fn(i);
  const t0 = performance.now();
  for (let i = 0; i < reps; i++) fn(i);
  return (performance.now() - t0) / reps;
}

test("scalability: 500 synthetic parts — O(1) lookups, timings and manifest size measured", (t) => {
  const N = 600; // 600 generated → 500 kept (female beards are skipped)
  const m = synthetic(N);
  const added = m.parts.length - E.RASTER_MANIFEST.parts.length;
  assert.equal(added, 500);
  const eng = R.createRasterEngine(m);
  assert.equal(eng.RASTER_PARTS.length, m.parts.length);
  const base: Config = eng.masterLook(E.DEFAULTS.m, E.DEFAULTS.m);
  const values = m.parts.filter((p) => p.gender === "m" && p.key === "hair").map((p) => p.value);
  // same answers as the small catalogue for the real parts
  assert.deepEqual(eng.composeRaster({ ...base, hair: "slick", top: "tank" }, E.DEFAULTS.m), E.composeRaster({ ...base, hair: "slick", top: "tank" }, E.DEFAULTS.m));
  const last = values[values.length - 1];
  assert.deepEqual(eng.composeRaster({ ...base, hair: last }, E.DEFAULTS.m).layers.map((l) => l.src), ["/avatar/raster/m/bust_base.webp", `/avatar/raster/m/hair_${last}.webp`]);
  const compose = time(5000, (i) => eng.composeRaster({ ...base, hair: values[i % values.length] }, E.DEFAULTS.m));
  const options = time(5000, (i) => eng.publicOptions(i % 2 ? "f" : "m", KEYS[i % 3]));
  const plan = time(5000, (i) => eng.rasterPlan({ ...base, hair: values[i % values.length] }, E.DEFAULTS.m, "top"));
  const box = time(20000, (i) => eng.rasterDecodedBytes(m.parts[i % m.parts.length].src));
  const json = JSON.stringify(m);
  const gz = gzipSync(json).length;
  const perGender = (g: string) => JSON.stringify({ parts: m.parts.filter((p) => p.gender === g), thumbs: m.thumbs[g] });
  const small = JSON.stringify(E.RASTER_MANIFEST);
  t.diagnostic(
    `500 parts: composeRaster ${(compose * 1000).toFixed(1)} µs, publicOptions ${(options * 1000).toFixed(1)} µs, rasterPlan ${(plan * 1000).toFixed(1)} µs, rasterDecodedBytes ${(box * 1000).toFixed(2)} µs; ` +
      `manifest ${(json.length / 1024).toFixed(1)} KB (${(gz / 1024).toFixed(1)} KB gzip), per gender m ${(perGender("m").length / 1024).toFixed(1)} KB / f ${(perGender("f").length / 1024).toFixed(1)} KB; ` +
      `today ${(small.length / 1024).toFixed(1)} KB (${(gzipSync(small).length / 1024).toFixed(1)} KB gzip)`,
  );
  // generous bounds (shared CI machines): the point is that nothing scans the catalogue per call
  assert.ok(compose < 0.5, `composeRaster ${compose} ms`);
  assert.ok(options < 0.5, `publicOptions ${options} ms`);
  assert.ok(plan < 1, `rasterPlan ${plan} ms`);
  // public options only list QA-accepted parts of the slot
  const pub = eng.publicOptions("m", "hair");
  assert.equal(pub[0], "crop");
  assert.ok(pub.every((v) => v === "crop" || v === "slick" || m.parts.some((p) => p.gender === "m" && p.key === "hair" && p.value === v && p.qa.status === "ok")));
});

test("split manifest: a gender's data loads on demand and gives the same answers as inline", async () => {
  const inline = synthetic(60);
  const files: Record<string, unknown> = {};
  const core: Manifest = { ...inline, parts: [], blinks: [], thumbs: {}, split: {} };
  for (const g of ["m", "f"]) {
    core.split![g] = `/avatar/raster/${g}/manifest.json`;
    files[core.split![g]] = { version: inline.version, gender: g, parts: inline.parts.filter((p) => p.gender === g), blinks: [], thumbs: inline.thumbs[g] };
  }
  const a = R.createRasterEngine(inline);
  const b = R.createRasterEngine(core);
  assert.equal(b.rasterGenderLoaded("m"), false);
  assert.deepEqual(b.publicOptions("m", "hair"), ["crop"]); // before loading: only the master's own look
  const fetched: string[] = [];
  const fetchJson = async (url: string) => (fetched.push(url), files[url]);
  await b.loadRasterGender("m", fetchJson);
  await b.loadRasterGender("m", fetchJson); // idempotent
  assert.deepEqual(fetched, ["/avatar/raster/m/manifest.json"]);
  assert.equal(b.rasterGenderLoaded("m"), true);
  assert.equal(b.rasterGenderLoaded("f"), false);
  for (const k of KEYS) assert.deepEqual(b.publicOptions("m", k), a.publicOptions("m", k));
  const look = { ...a.masterLook(E.DEFAULTS.m, E.DEFAULTS.m), hair: "syn3", top: "tank" };
  assert.deepEqual(b.composeRaster(look, E.DEFAULTS.m), a.composeRaster(look, E.DEFAULTS.m));
  assert.deepEqual(b.rasterThumb("m", "hair", "syn3"), a.rasterThumb("m", "hair", "syn3"));
  await assert.rejects(b.loadRasterGender("f", async () => ({ version: 99, gender: "f", parts: [], thumbs: {} })), /expected version/);
  // the generated manifest is inline today (below the split threshold)
  assert.equal(E.RASTER_MANIFEST.split, undefined);
  assert.equal(E.rasterGenderLoaded("m") && E.rasterGenderLoaded("f"), true);
});

/** The real manifest with a synthetic full-body master for m (anchors only: no image is needed by the engine). */
function withFullBody(): Manifest {
  const m: Manifest = structuredClone(E.RASTER_MANIFEST) as Manifest;
  const bust = m.masters.m.views.bust.anchors;
  const a: Record<string, number[]> = Object.fromEntries(Object.entries(bust).map(([k, [x, y]]) => [k, [x, Math.round(y / 3)]]));
  Object.assign(a, { shoulderL: [380, 360], shoulderR: [640, 360], waist: [512, 900], wristL: [330, 980], wristR: [690, 980], kneeL: [470, 1500], kneeR: [550, 1500], ankleL: [470, 1900], ankleR: [550, 1900], ground: [512, 1990] });
  m.masters.m.views.full = { src: "/avatar/raster/m/full_base.webp", canvas: [1024, 2048], anchors: a };
  m.parts.push({ gender: "m", key: "hair", value: "slick", view: "full", layer: "hairFront", src: "/avatar/raster/m/full_hair_slick.webp", box: [380, 40, 260, 200], qa: { status: "ok", failures: [] } });
  return m;
}

test("full body: only with a full master — views, frame, composition and missing lower-body choices", () => {
  // today: bust only
  for (const g of ["m", "f"] as const) {
    assert.equal(E.rasterHasView(g, "full"), false);
    assert.equal(E.rasterHasView(g, "bust"), true);
    assert.throws(() => E.rasterFrame("full", g), /no full-body master/);
    assert.throws(() => E.composeRaster(E.DEFAULTS[g], E.DEFAULTS[g], "full"), /no full master/);
    assert.deepEqual(Object.keys(E.RASTER_MASTERS[g].views), ["bust"]);
    assert.equal(E.RASTER_MASTERS[g].views.bust.src, E.RASTER_MASTERS[g].src);
  }
  const eng = R.createRasterEngine(withFullBody());
  assert.equal(eng.rasterHasView("m", "full"), true);
  assert.equal(eng.rasterHasView("f", "full"), false);
  const [x, y, w, h] = eng.rasterFrame("full", "m").split(" ").map(Number);
  assert.ok(Math.abs(w / h - 0.8) < 0.001);
  assert.ok(y < 203 / 3 && y + h > 1990, "head to feet in frame");
  assert.ok(Math.abs(x + w / 2 - 512) < 1);
  // bust framing unchanged by the extra view
  assert.equal(eng.rasterFrame("bust", "m"), E.rasterFrame("bust", "m"));
  const look = eng.masterLook(E.DEFAULTS.m, E.DEFAULTS.m);
  const full = eng.composeRaster({ ...look, hair: "slick" }, E.DEFAULTS.m, "full");
  assert.deepEqual(full.canvas, { w: 1024, h: 2048 });
  assert.deepEqual(full.layers.map((l) => l.src), ["/avatar/raster/m/full_base.webp", "/avatar/raster/m/full_hair_slick.webp"]);
  // a bust-only part is "missing" in the full view, not drawn from the bust canvas
  assert.deepEqual(eng.composeRaster({ ...look, top: "hoodie", accessories: [] }, E.DEFAULTS.m, "full").missing, [{ key: "top", value: "hoodie" }]);
  // the watch is visible full body: an unillustrated one is reported there only
  assert.deepEqual(eng.composeRaster({ ...look, accessories: ["watch"] }, E.DEFAULTS.m, "full").missing, [{ key: "accessories", value: "watch" }]);
  assert.deepEqual(eng.composeRaster({ ...look, accessories: ["watch"] }, E.DEFAULTS.m).missing, []);
  assert.deepEqual(eng.rasterBox("/avatar/raster/m/full_base.webp"), [0, 0, 1024, 2048]);
  assert.equal(eng.rasterDecodedBytes("/avatar/raster/m/md/full_base.webp"), 768 * 1536 * 4);
  assert.deepEqual(eng.rasterOptionSources("m", "hair", "slick", "full"), ["/avatar/raster/m/full_hair_slick.webp"]);
});

test("eyes-closed overlay: only when one exists for the look, QA-accepted, in z-order under the front hair", () => {
  for (const g of ["m", "f"] as const) assert.equal(E.composeRaster(E.masterLook(E.DEFAULTS[g], E.DEFAULTS[g]), E.DEFAULTS[g]).blink, undefined, "no eyes-closed layer delivered yet");
  const m: Manifest = structuredClone(E.RASTER_MANIFEST) as Manifest;
  m.blinks = [
    { gender: "m", view: "bust", layer: "eyesClosed", src: "/avatar/raster/m/eyes_closed_slick.webp", box: [348, 392, 344, 96], when: { hair: "slick" }, qa: { status: "ok", failures: [] } },
    { gender: "m", view: "bust", layer: "eyesClosed", src: "/avatar/raster/m/eyes_closed_base.webp", box: [348, 392, 344, 96], qa: { status: "ok", failures: [] } },
    { gender: "f", view: "bust", layer: "eyesClosed", src: "/avatar/raster/f/eyes_closed_base.webp", box: [360, 452, 332, 96], qa: { status: "needs-fix", failures: ["eyeChange 0.4 < 2"] } },
  ];
  const eng = R.createRasterEngine(m);
  const look = eng.masterLook(E.DEFAULTS.m, E.DEFAULTS.m);
  const r = eng.composeRaster({ ...look, hair: "slick" }, E.DEFAULTS.m);
  assert.equal(r.blink?.src, "/avatar/raster/m/eyes_closed_slick.webp");
  assert.deepEqual([r.blink?.x, r.blink?.y, r.blink?.w, r.blink?.h, r.blink?.id], [348, 392, 344, 96, "eyesClosed"]);
  assert.equal(eng.composeRaster(look, E.DEFAULTS.m).blink?.src, "/avatar/raster/m/eyes_closed_base.webp");
  assert.equal(eng.composeRaster(eng.masterLook(E.DEFAULTS.f, E.DEFAULTS.f), E.DEFAULTS.f).blink, undefined, "needs-fix overlays never show");
  // the overlay is not a layer of the look (nothing changes visually until a blink), but it is prefetched
  assert.ok(!r.layers.some((l) => l.id === "eyesClosed"));
  assert.ok(eng.rasterPlan({ ...look, hair: "slick" }, E.DEFAULTS.m).soon.includes("/avatar/raster/m/eyes_closed_slick.webp"));
  assert.deepEqual(eng.rasterBox("/avatar/raster/m/md/eyes_closed_base.webp"), [348, 392, 344, 96]);
  // z: above the base, top and beard, under the front hair
  assert.ok(R.rasterLayerZ("top") < R.rasterLayerZ("eyesClosed"));
  assert.ok(R.rasterLayerZ("eyesClosed") < R.rasterLayerZ("hairFront"));
  assert.ok(R.rasterLayerZ("base") < R.rasterLayerZ("eyesClosed"));
});

test("blink windows follow the shared blink timing (animation.ts blinkAt)", () => {
  const w = R.rasterBlinkWindows(0, 60);
  assert.ok(w.length >= 60 / 5.7 && w.length <= (60 / 4.1) * 2 + 1, `${w.length} windows in 60 s`);
  for (const [a, b] of w) {
    assert.ok(b - a > 0.04 && b - a < 0.12, `window ${a}–${b}`);
    assert.ok(E.blinkAt(a + 0.005) >= 0.5 - 0.1);
    assert.ok(E.blinkAt(a - 0.02) < 0.5 && E.blinkAt(b + 0.005) < 0.5);
  }
  // deterministic and windowed: a later horizon reproduces the same windows
  const later = R.rasterBlinkWindows(30, 30).map(([a]) => Math.round(a * 100));
  assert.deepEqual(later, w.filter(([a]) => a >= 30).map(([a]) => Math.round(a * 100)));
});

test("manifest v3: masters come from masters.json (no anchors written by hand in TypeScript)", async () => {
  const fs = await import("node:fs");
  const masters = JSON.parse(fs.readFileSync(new URL("../scripts/avatar/masters.json", import.meta.url), "utf8"));
  assert.equal(E.RASTER_MANIFEST.version, 3);
  for (const g of ["m", "f"] as const) {
    assert.deepEqual(E.RASTER_MANIFEST.masters[g].depicts, masters[g].depicts);
    assert.deepEqual(E.RASTER_MANIFEST.masters[g].views.bust.anchors, masters[g].views.bust.anchors);
    assert.equal(`public${E.RASTER_MANIFEST.masters[g].views.bust.src}`, masters[g].views.bust.base);
  }
  for (const p of E.RASTER_PARTS) assert.equal(p.view, "bust");
  const src = fs.readFileSync(new URL("../src/avatar-engine/raster.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /eyeL: \[\d+/, "anchors must not be duplicated in raster.ts");
});
