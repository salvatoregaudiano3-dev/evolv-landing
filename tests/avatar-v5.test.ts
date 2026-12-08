/**
 * Engine V5 (AVATAR_V5_CONTRACT.md): independent head and body, 8 builds, p08 "Full".
 *
 * Every manifest below is SYNTHETIC test data (paths under /avatar/raster/synthetic-v5/, no file behind them): it
 * proves the composition rule on data shaped like the contract, it is not art and is never shipped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUILDS,
  DEFAULTS,
  FACE_FEATURE_KEYS,
  FACE_PRESETS,
  HEAD_GROUP_LAYERS,
  LEGACY_BUILDS,
  RASTER_MANIFEST,
  STUDIO_CATALOG,
  affineDecompose,
  applyAffine,
  applyEditorOption,
  checkCompat,
  createRasterEngine,
  editorModel,
  editorOptions,
  equipUnlockedAccessory,
  evaluateEvolution,
  forGender,
  fromJSON,
  migrateBuild,
  presetOf,
  randomize,
  rasterLayerBounds,
  rasterLayerZ,
  sanitize,
  studioOptions,
  switchGender,
  toJSON,
  type Affine,
  type AvatarConfig,
  type EditorView,
  type RasterManifest,
  type RasterResult,
} from "../src/avatar-engine/index.ts";
import { createAvatarCustomizer, ENVELOPE_SCHEMA, type CustomizerEngine } from "../integration/evolv-app/state.ts";

/* ───────────── synthetic V5 manifest ───────────── */

const SYN = "/avatar/raster/synthetic-v5";
const BUST_HEAD: Affine = [1, 0, 0, 1, 0, 6];
const FULL_HEAD: Affine = [0.3, 0, 0, 0.3, 358, 52];
type Status = "ok" | "experimental" | "needs-fix" | "derived";
const headRec = (g: string, preset: string, tone: string, status: Status) => ({
  src: `${SYN}/${g}_bust_head_${preset}~${tone}.webp`,
  box: [340, 160, 344, 420],
  preset,
  tone,
  status,
  anchors: { eyeL: [434, 439], eyeR: [590, 439], top: [512, 170], chin: [512, 560], earL: [352, 450], earR: [672, 450] },
});
const bodyRec = (g: string, view: string, build: string, tone: string, status: Exclude<Status, "derived">, head: Affine) => ({
  build,
  tone,
  src: `${SYN}/${g}_${view}_base_${build}~${tone}.webp`,
  box: view === "bust" ? [0, 540, 1024, 996] : [200, 160, 624, 1880],
  head,
  anchors: (view === "bust" ? { neck: [512, 640], shoulderL: [300, 760], shoulderR: [724, 760] } : { neck: [512, 230], ground: [512, 2000] }) as Record<string, number[]>,
  status,
});
const part = (g: string, view: "bust" | "full", key: string, value: string, layer: string, build?: string) => ({
  gender: g,
  key,
  value,
  view,
  ...(build ? { build } : {}),
  layer,
  src: `${SYN}/${g}_${view}_${key}_${value}${build ? `~${build}` : ""}.webp`.replace("#", ""),
  box: [200, 400, 600, 800],
  qa: { status: "ok", failures: [] as string[] },
});

/**
 * The real manifest (V4 masters and parts) plus SYNTHETIC V5 data for the male base: a full-figure view, heads
 * (p01/p02 warm ok, p01 fair ok, p03 experimental, p04 needs-fix), bust and full bodies of several builds and
 * statuses, per-build garments, a head-group hair / glasses / derived-iris part and an eyes-closed overlay.
 */
function v5Manifest(): RasterManifest {
  const m = structuredClone(RASTER_MANIFEST) as RasterManifest;
  const M = m.masters.m;
  M.views.full = {
    src: `${SYN}/m_full_master.webp`,
    canvas: [1024, 2048],
    anchors: { ...M.views.bust.anchors, top: [512, 120], shoulderL: [380, 360], shoulderR: [640, 360], waist: [512, 900], wristL: [330, 980], wristR: [690, 980], kneeL: [470, 1500], kneeR: [550, 1500], ankleL: [470, 1900], ankleR: [550, 1900], ground: [512, 1990] },
  };
  M.heads = {
    "p01~warm": headRec("m", "p01", "warm", "ok"),
    "p02~warm": headRec("m", "p02", "warm", "derived"),
    "p01~fair": headRec("m", "p01", "fair", "ok"),
    "p03~warm": headRec("m", "p03", "warm", "experimental"),
    "p04~warm": headRec("m", "p04", "warm", "needs-fix"),
  };
  M.views.bust.bodies = {
    "medium~warm": bodyRec("m", "bust", "medium", "warm", "ok", BUST_HEAD),
    athletic: bodyRec("m", "bust", "athletic", "warm", "ok", BUST_HEAD), // keyed by build only: valid for its own tone
    "medium~fair": bodyRec("m", "bust", "medium", "fair", "ok", BUST_HEAD),
    "slim~warm": bodyRec("m", "bust", "slim", "warm", "experimental", BUST_HEAD),
    "full~warm": bodyRec("m", "bust", "full", "warm", "needs-fix", BUST_HEAD),
  };
  M.views.full.bodies = {
    "medium~warm": bodyRec("m", "full", "medium", "warm", "ok", FULL_HEAD),
    "athletic~warm": bodyRec("m", "full", "athletic", "warm", "ok", FULL_HEAD),
  };
  m.parts.push(
    part("m", "bust", "hair", "crop", "hairFront"),
    part("m", "bust", "accessories", "glasses", "headAcc"),
    part("m", "bust", "eyeColor", "#41618A", "eyes"), // as studioEngine derivedParts() registers a derived iris
    part("m", "bust", "top", "tee", "top", "medium"),
    part("m", "bust", "top", "tee", "top", "athletic"),
    part("m", "full", "top", "tee", "top", "medium"),
    part("m", "full", "bottom", "joggers", "bottom", "medium"),
    part("m", "full", "shoes", "trainers", "shoes", "medium"),
    part("m", "full", "accessories", "watch", "bodyAcc", "medium"),
  );
  m.blinks = [...(m.blinks ?? []), { gender: "m", view: "bust", layer: "eyesClosed", src: `${SYN}/m_bust_eyes-closed.webp`, box: [400, 400, 224, 80], qa: { status: "ok", failures: [] } }];
  return m;
}

/** The same manifest with every V5 field removed (what a V4 build of the pipeline emits). */
function stripV5(m: RasterManifest): RasterManifest {
  const out = structuredClone(m);
  for (const g of Object.keys(out.masters)) {
    delete out.masters[g].heads;
    for (const [name, v] of Object.entries(out.masters[g].views)) {
      // per-build parts of a view with V5 bodies belong to those bodies: without V5 they do not exist for the V4 master
      if (v.bodies) out.parts = out.parts.filter((p) => !(p.gender === g && (p.view ?? "bust") === name && p.build));
      delete v.bodies;
    }
  }
  return out;
}

const M0: AvatarConfig = { ...DEFAULTS.m, beard: "none", accessories: [] }; // p01, warm, medium, crop, tee
const srcs = (r: RasterResult) => r.layers.map((l) => l.src);
const byId = (r: RasterResult, id: string) => r.layers.find((l) => l.id === id);
const allConfigs = (): AvatarConfig[] => {
  const out: AvatarConfig[] = [];
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const g of ["m", "f"] as const) {
    out.push(DEFAULTS[g]);
    for (const b of BUILDS) out.push(sanitize({ ...DEFAULTS[g], build: b.id }).config);
    for (const p of FACE_PRESETS[g]) out.push(applyEditorOption(DEFAULTS[g], "preset", p.id));
    for (const t of STUDIO_CATALOG.skin) out.push({ ...DEFAULTS[g], skin: t.hex as string });
    for (let i = 0; i < 150; i++) out.push(randomize(g, rand));
  }
  return out;
};

/* ───────────── legacy identity ───────────── */

test("legacy identity: a manifest without V5 data composes exactly as V4 (no transform, no v5 field)", () => {
  const e = createRasterEngine(RASTER_MANIFEST);
  for (const c of allConfigs()) {
    const r = e.composeRaster(c, DEFAULTS[c.gender], "bust");
    assert.equal(r.v5, undefined);
    assert.ok(r.layers.every((l) => l.transform === undefined));
    assert.equal(e.rasterV5(c, "bust"), undefined);
  }
  assert.equal(e.rasterHasBodies("m", "bust"), false);
});

test("legacy identity: V5 data the gate refuses (experimental for the public engine) changes nothing, any view", () => {
  // every head and body experimental → the public engine must compose byte-for-byte as with no V5 data at all
  const m = v5Manifest();
  for (const h of Object.values(m.masters.m.heads ?? {})) h.status = "experimental";
  for (const v of Object.values(m.masters.m.views)) for (const b of Object.values(v.bodies ?? {})) b.status = "experimental";
  const pub = createRasterEngine(m);
  const v4 = createRasterEngine(stripV5(m));
  for (const c of allConfigs())
    for (const view of c.gender === "m" ? (["bust", "full"] as const) : (["bust"] as const)) {
      assert.deepEqual(pub.composeRaster(c, DEFAULTS[c.gender], view), v4.composeRaster(c, DEFAULTS[c.gender], view), `${view} ${JSON.stringify(c)}`);
      assert.deepEqual(pub.rasterPlan(c, DEFAULTS[c.gender], "hair", view), v4.rasterPlan(c, DEFAULTS[c.gender], "hair", view));
      for (const ev of ["face", "bust", "full"] as EditorView[]) if (c === DEFAULTS[c.gender]) assert.deepEqual(editorModel(c, ev, { engine: pub }), editorModel(c, ev, { engine: v4 }));
    }
  // the lab engine does use them
  assert.equal(createRasterEngine(m, { experimental: true }).composeRaster(M0, DEFAULTS.m, "bust").v5?.active, true);
});

/* ───────────── selection ───────────── */

test("V5 selection: body by build~tone (or build with matching tone), head by preset~tone, exact catalogue hex", () => {
  const e = createRasterEngine(v5Manifest());
  const r = e.composeRaster(M0, DEFAULTS.m, "bust");
  assert.equal(r.v5?.active, true);
  assert.equal(r.v5?.head, "p01~warm");
  assert.equal(r.v5?.body, "medium~warm");
  assert.equal(byId(r, "base")?.src, `${SYN}/m_bust_base_medium~warm.webp`);
  assert.deepEqual([byId(r, "base")?.x, byId(r, "base")?.y, byId(r, "base")?.w, byId(r, "base")?.h], [0, 540, 1024, 996]);
  assert.equal(byId(r, "base")?.transform, undefined, "the body is never transformed");
  assert.equal(byId(r, "head")?.src, `${SYN}/m_bust_head_p01~warm.webp`);
  // build keyed alone: used because its tone is the config's tone
  assert.equal(e.composeRaster({ ...M0, build: "athletic" }, DEFAULTS.m, "bust").v5?.body, "athletic");
  // ...and never for another tone
  const fair = { ...M0, skin: "#E6BD9C", build: "athletic" };
  assert.equal(e.composeRaster(fair, DEFAULTS.m, "bust").v5?.active, false);
  // tone
  const fr = e.composeRaster({ ...M0, skin: "#E6BD9C" }, DEFAULTS.m, "bust");
  assert.deepEqual([fr.v5?.head, fr.v5?.body], ["p01~fair", "medium~fair"]);
  assert.equal(e.composeRaster({ ...M0, skin: "#e6bd9c" }, DEFAULTS.m, "bust").v5?.active, true, "hex case does not matter");
  const off = e.composeRaster({ ...M0, skin: "#C99271" }, DEFAULTS.m, "bust");
  assert.equal(off.v5?.active, false, "an off-catalogue hex never selects V5");
  assert.ok(off.v5?.unmet.includes("tone"));
  assert.equal(srcs(off)[0], RASTER_MANIFEST.masters.m.views.bust.src, "V4 composition instead");
  // preset
  const p02 = applyEditorOption(M0, "preset", "p02");
  assert.equal(e.composeRaster(p02, DEFAULTS.m, "bust").v5?.head, "p02~warm", "derived heads are allowed");
  const custom = { ...M0, nose: "wide" };
  assert.equal(presetOf(custom), undefined);
  const cr = e.composeRaster(custom, DEFAULTS.m, "bust");
  assert.equal(cr.v5?.active, false);
  assert.ok(cr.v5?.unmet.includes("preset"));
});

test("V5 status gate: ok (+ derived heads) public; experimental only with { experimental: true }; needs-fix never", () => {
  const pub = createRasterEngine(v5Manifest());
  const lab = createRasterEngine(v5Manifest(), { experimental: true });
  assert.equal(pub.experimental, false);
  assert.equal(lab.experimental, true);
  const p03 = applyEditorOption(M0, "preset", "p03");
  assert.equal(pub.composeRaster(p03, DEFAULTS.m, "bust").v5?.active, false);
  assert.equal(lab.composeRaster(p03, DEFAULTS.m, "bust").v5?.head, "p03~warm");
  const slim = { ...M0, build: "slim" };
  assert.equal(pub.composeRaster(slim, DEFAULTS.m, "bust").v5?.active, false);
  assert.equal(lab.composeRaster(slim, DEFAULTS.m, "bust").v5?.body, "slim~warm");
  const p04 = applyEditorOption(M0, "preset", "p04");
  const full = { ...M0, build: "full" };
  for (const e of [pub, lab]) {
    assert.equal(e.composeRaster(p04, DEFAULTS.m, "bust").v5?.active, false);
    assert.equal(e.composeRaster(full, DEFAULTS.m, "bust").v5?.active, false);
  }
  // a view whose only bodies are refused is a V4 view for that engine
  const m = v5Manifest();
  for (const b of Object.values(m.masters.m.views.full?.bodies ?? {})) b.status = "experimental";
  assert.equal(createRasterEngine(m).rasterHasBodies("m", "full"), false);
  assert.equal(createRasterEngine(m, { experimental: true }).rasterHasBodies("m", "full"), true);
});

/* ───────────── missing, never passed off ───────────── */

test("V5 missing: build without a body, garments without a version for the build, no other body drawn instead", () => {
  const e = createRasterEngine(v5Manifest());
  // no body of this build in the view: reported, and the V4 master is drawn (never another build's body)
  const vs = e.composeRaster({ ...M0, build: "very-slim" }, DEFAULTS.m, "bust");
  assert.equal(vs.v5?.active, false);
  assert.ok(vs.v5?.unmet.includes("build"));
  assert.deepEqual(vs.missing.filter((x) => x.key === "build"), [{ key: "build", value: "very-slim" }]);
  assert.ok(!srcs(vs).some((s) => s.includes("_base_")), "no body of another build");
  // a body exists for the build but V5 cannot activate (no head for this tone/preset): build still reported
  const nohead = e.composeRaster({ ...applyEditorOption(M0, "preset", "p05") }, DEFAULTS.m, "bust");
  assert.ok(nohead.v5?.unmet.includes("head") && !nohead.v5?.unmet.includes("build"));
  assert.ok(nohead.missing.some((x) => x.key === "build"), "the V4 master is not the chosen body");
  // garments: only the version for this build (bust tee exists for medium and athletic, not for very-full)
  const tee = e.composeRaster(M0, DEFAULTS.m, "bust");
  assert.equal(byId(tee, "top")?.src, `${SYN}/m_bust_top_tee~medium.webp`);
  assert.equal(byId(tee, "top")?.transform, undefined, "garments are not in the head group");
  assert.equal(byId(e.composeRaster({ ...M0, build: "athletic" }, DEFAULTS.m, "bust"), "top")?.src, `${SYN}/m_bust_top_tee~athletic.webp`);
  // the V4 build-agnostic hoodie and the tank's reduced base do not apply in V5
  const hood = e.composeRaster({ ...M0, top: "hoodie" }, DEFAULTS.m, "bust");
  assert.ok(hood.missing.some((x) => x.key === "top" && x.value === "hoodie"));
  assert.ok(!hood.layers.some((l) => l.id === "top"));
  const tank = e.composeRaster({ ...M0, top: "tank" }, DEFAULTS.m, "bust");
  assert.equal(byId(tank, "base")?.src, `${SYN}/m_bust_base_medium~warm.webp`, "no V4 reduced base");
  assert.ok(tank.missing.some((x) => x.key === "top"));
  // full view: per-build garments and body accessories
  const full = e.composeRaster({ ...M0, accessories: ["watch"] }, DEFAULTS.m, "full");
  assert.equal(full.v5?.body, "medium~warm");
  for (const id of ["top", "bottom", "shoes", "bodyAcc"]) assert.ok(byId(full, id)?.src.endsWith("~medium.webp"), id);
  const ath = e.composeRaster({ ...M0, build: "athletic", accessories: ["watch"] }, DEFAULTS.m, "full");
  assert.equal(ath.v5?.body, "athletic~warm");
  for (const k of ["top", "bottom", "shoes"]) assert.ok(ath.missing.some((x) => x.key === k), `${k} has no athletic version in the full view`);
  assert.ok(ath.missing.some((x) => x.key === "accessories" && x.value === "watch"));
  assert.ok(!ath.layers.some((l) => ["top", "bottom", "shoes", "bodyAcc"].includes(l.id)), "never drawn from another silhouette");
  // hair / beard: a V5 head depicts neither; a part draws them ("none" needs none)
  const stub = e.composeRaster({ ...M0, beard: "stubble" }, DEFAULTS.m, "bust");
  assert.ok(stub.missing.some((x) => x.key === "beard" && x.value === "stubble"));
  assert.ok(!e.composeRaster(M0, DEFAULTS.m, "bust").missing.some((x) => x.key === "beard"));
  assert.ok(e.composeRaster({ ...M0, hair: "buzz" }, DEFAULTS.m, "bust").missing.some((x) => x.key === "hair"));
  // what the head and body resolve is never "missing"
  for (const k of ["skin", "build", ...FACE_FEATURE_KEYS]) assert.ok(!full.missing.some((x) => x.key === k), k);
});

/* ───────────── affine ───────────── */

test("V5 affine: head-group layers (head, hair, glasses, derived iris, blink) carry body.head in bust and full", () => {
  const e = createRasterEngine(v5Manifest());
  const c = { ...M0, eyeColor: "#41618A", accessories: ["glasses"] };
  for (const [view, T] of [["bust", BUST_HEAD], ["full", FULL_HEAD]] as const) {
    const r = e.composeRaster(c, DEFAULTS.m, view);
    assert.equal(r.v5?.active, true, view);
    for (const id of ["head", "hairFront", "headAcc", "eyes"]) {
      const l = byId(r, id);
      assert.ok(l, `${view} ${id}`);
      assert.deepEqual(l.transform, T, `${view} ${id}`);
    }
    // boxes stay in bust canvas px whatever the view; only the transform differs
    assert.deepEqual([byId(r, "head")?.x, byId(r, "head")?.y, byId(r, "head")?.w, byId(r, "head")?.h], [340, 160, 344, 420]);
    // every head-group layer is transformed, every other one is not
    for (const l of r.layers) assert.equal(!!l.transform, (HEAD_GROUP_LAYERS as readonly string[]).includes(l.id), `${view} ${l.id}`);
    // blink: from the bust, same transform, drawn at the eyelids' depth
    assert.equal(r.blink?.src, `${SYN}/m_bust_eyes-closed.webp`);
    assert.deepEqual(r.blink?.transform, T);
    // order unchanged: RASTER_LAYER_ORDER
    const z = r.layers.map((l) => rasterLayerZ(l.id));
    assert.deepEqual(z, [...z].sort((p, q) => p - q));
    assert.equal(r.layers[0].id, "base");
  }
  // the full-view head sits where the transform puts it: bust head box → full canvas
  const fl = byId(e.composeRaster(c, DEFAULTS.m, "full"), "head");
  assert.ok(fl);
  const [x, y, w, h] = rasterLayerBounds(fl);
  assert.deepEqual([x, y, w, h].map((n) => +n.toFixed(3)), [0.3 * 340 + 358, 0.3 * 160 + 52, 0.3 * 344, 0.3 * 420].map((n) => +n.toFixed(3)));
  // compat occlusions apply in V5 exactly as in V4 (same hidden lists; a hidden layer is never drawn)
  for (const look of [{ ...c, top: "hoodie" }, { ...c, top: "longsleeve", accessories: ["watch", "glasses"] }]) {
    const r = e.composeRaster(look, DEFAULTS.m, "full");
    assert.equal(r.v5?.active, true);
    assert.deepEqual(r.hidden, { layers: checkCompat(look, "full").hiddenLayers, accessories: checkCompat(look, "full").hiddenAccessories });
    assert.ok(!r.layers.some((l) => r.hidden.layers.includes(l.id)));
  }
});

test("affine helpers: apply, bounds, decomposition into translate · rotate · skewX · scale", () => {
  assert.deepEqual(applyAffine([2, 0, 0, 3, 10, 20], [1, 1]), [12, 23]);
  assert.deepEqual(rasterLayerBounds({ x: 1, y: 2, w: 3, h: 4 }), [1, 2, 3, 4]);
  const cases: Affine[] = [FULL_HEAD, BUST_HEAD, [0.29, 0.02, -0.02, 0.29, 360, 40], [1.2, 0.3, 0.5, 0.9, -7, 11], [1, 0, 0, -1, 0, 100]];
  for (const t of cases) {
    const d = affineDecompose(t);
    // rebuild M = T · R · K · S
    const [cos, sin, k] = [Math.cos(d.rotate), Math.sin(d.rotate), Math.tan(d.skewAngle)];
    const back = [cos * d.scaleX, sin * d.scaleX, (cos * k - sin) * d.scaleY, (sin * k + cos) * d.scaleY, d.translateX, d.translateY];
    back.forEach((v, i) => assert.ok(Math.abs(v - t[i]) < 1e-9, `${t} [${i}] ${v}`));
    assert.ok(Math.abs(d.skew - k) < 1e-9);
  }
  const sim = affineDecompose(FULL_HEAD);
  assert.deepEqual([sim.rotate, sim.skew, sim.scaleX, sim.scaleY], [0, 0, 0.3, 0.3]);
  assert.throws(() => affineDecompose([0, 0, 0, 0, 1, 1]));
  // a malformed head transform is refused when the manifest is read
  const bad = v5Manifest();
  (bad.masters.m.views.bust.bodies as Record<string, { head: number[] }>)["medium~warm"].head = [1, 0, 0, 1];
  assert.throws(() => createRasterEngine(bad), /6 finite numbers/);
});

/* ───────────── sources, plan, decoded bytes ───────────── */

test("V5 files are listed by rasterSources and planned / sized by rasterPlan / rasterDecodedBytes", () => {
  const m = v5Manifest();
  const e = createRasterEngine(m);
  const all = e.rasterSources("m");
  for (const h of Object.values(m.masters.m.heads ?? {})) assert.ok(all.includes(h.src), h.src);
  for (const v of Object.values(m.masters.m.views)) for (const b of Object.values(v.bodies ?? {})) assert.ok(all.includes(b.src), b.src);
  assert.equal(new Set(all).size, all.length);
  const plan = e.rasterPlan(M0, DEFAULTS.m, "build", "bust");
  assert.ok(plan.now.includes(`${SYN}/m_bust_head_p01~warm.webp`) && plan.now.includes(`${SYN}/m_bust_base_medium~warm.webp`));
  assert.ok(plan.soon.includes(`${SYN}/m_bust_base_athletic~warm.webp`), "other builds of this tone, prefetched");
  assert.ok(!plan.soon.some((s) => s.includes("slim~warm")), "refused statuses are never fetched");
  assert.ok(e.rasterPlan(M0, DEFAULTS.m, "face", "bust").soon.includes(`${SYN}/m_bust_head_p02~warm.webp`));
  assert.ok(e.rasterPlan(M0, DEFAULTS.m, "hair", "full").soon.every((s) => !s.includes("_full_hair")));
  assert.equal(e.rasterDecodedBytes(`${SYN}/m_bust_head_p01~warm.webp`), 344 * 420 * 4);
  assert.equal(e.rasterDecodedBytes(`${SYN}/md/m_full_base_medium~warm.webp`), 468 * 1410 * 4);
  assert.deepEqual(e.rasterBox(`${SYN}/m_full_base_medium~warm.webp`), [200, 160, 624, 1880]);
});

/* ───────────── editor model ───────────── */

test("editor model: build / skin / preset availability follows V5 heads and bodies; planned never selectable", () => {
  const e = createRasterEngine(v5Manifest());
  const slotOf = (c: AvatarConfig, view: EditorView, id: string) => editorModel(c, view, { engine: e }).sections.flatMap((s) => s.slots).find((s) => s.id === id)!;
  // build: working = builds with a body of the view in this tone and an allowed status
  const bust = slotOf(M0, "bust", "build");
  assert.equal(bust.inView, true, "a bust with bodies shows the build");
  assert.deepEqual(bust.working.map((o) => o.id).sort(), ["athletic", "medium"]);
  assert.ok(bust.planned.every((o) => !o.selectable));
  assert.ok(bust.planned.find((o) => o.id === "slim")?.requires.includes("m_bust_base_slim~warm"));
  assert.deepEqual(slotOf(M0, "full", "build").working.map((o) => o.id).sort(), ["athletic", "medium"]);
  assert.equal(slotOf(M0, "face", "build").inView, false);
  // 8 options per gender, in width order, none locked
  assert.deepEqual([...bust.working, ...bust.planned].map((o) => o.id).sort(), studioOptions("build", "m").map((o) => o.id).sort());
  // with the lab engine the experimental slim body becomes working
  const lab = createRasterEngine(v5Manifest(), { experimental: true });
  assert.ok(editorModel(M0, "bust", { engine: lab }).sections.flatMap((s) => s.slots).find((s) => s.id === "build")!.working.some((o) => o.id === "slim"));
  // skin: tones with both a head (p01) and a body (medium) → warm and fair
  assert.deepEqual(slotOf(M0, "bust", "skin").working.map((o) => o.id).sort(), ["fair", "warm"]);
  // preset: heads of this tone with an allowed status → p01, p02 (p03 experimental, p04 needs-fix)
  const pre = slotOf(M0, "bust", "preset");
  assert.deepEqual(pre.working.map((o) => o.id), ["p01", "p02"]);
  assert.ok(pre.planned.find((o) => o.id === "p03")?.requires.includes("m_bust_face_p03~warm"));
  // honesty: every working option changes the plan, every planned one is disabled
  for (const view of ["face", "bust", "full"] as EditorView[]) {
    const model = editorModel(M0, view, { engine: e });
    for (const x of editorOptions(model)) {
      if (x.group === "planned") assert.equal(x.option.selectable, false);
      if (x.group !== "working" || x.slot === "accessories") continue;
      const after = e.composeRaster(applyEditorOption(M0, x.slot, x.option.id), DEFAULTS.m, view === "full" ? "full" : "bust");
      assert.ok(!after.missing.some((mm) => mm.key === x.slot), `${view} ${x.slot}:${x.option.id} working but missing`);
    }
  }
  // no V5 data: the build stays a full-view slot, planned (no full master), exactly as before
  const v4 = editorModel(DEFAULTS.m, "bust").sections.flatMap((s) => s.slots).find((s) => s.id === "build")!;
  assert.equal(v4.inView, false);
  assert.equal(v4.working.length, 0);
  assert.equal(v4.planned.length, 8);
});

/* ───────────── builds: catalogue, migration, evolution ───────────── */

test("builds: 8 per gender, neutral labels in width order, default medium, none locked", () => {
  const order = { m: ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"], f: ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"] };
  const labels: Record<string, string> = { "very-slim": "Very slim", slim: "Slim", medium: "Medium", athletic: "Athletic", muscular: "Muscular", stocky: "Stocky", curvy: "Curvy", full: "Full", "very-full": "Very full" };
  for (const g of ["m", "f"] as const) {
    assert.deepEqual(studioOptions("build", g).map((o) => o.id), order[g]);
    assert.deepEqual(forGender(BUILDS, g).map((o) => o.id), order[g], "the stored list matches the studio list");
    for (const o of studioOptions("build", g)) assert.equal(o.label, labels[o.id]);
    assert.equal(DEFAULTS[g].build, "medium");
    for (const id of order[g]) assert.equal(sanitize({ ...DEFAULTS[g], build: id }).config.build, id, `${g} ${id} storable`);
  }
  for (const o of BUILDS) assert.ok(!/fit|healthy|ideal|goal|lean|strong|toned/i.test(o.label), o.label);
});

test("builds: legacy ids keep loading (sanitize, fromJSON, customizer state), without a warning", async () => {
  const expected: Record<string, string> = { slim: "slim", lean: "medium", athletic: "athletic", muscular: "muscular", solid: "full", broad: "stocky", curvy: "curvy" };
  for (const [from, to] of Object.entries(expected)) {
    assert.equal(migrateBuild(from), to);
    const g = from === "curvy" ? "f" : "m";
    const r = sanitize({ ...DEFAULTS[g], build: from });
    assert.equal(r.config.build, to, from);
    assert.deepEqual(r.warnings, [], from);
    const doc = fromJSON(JSON.stringify({ schema: "evolv.avatar", version: 1, avatar: { ...DEFAULTS[g], build: from } }));
    assert.ok("config" in doc && doc.config.build === to);
  }
  assert.deepEqual(LEGACY_BUILDS, { lean: "medium", solid: "full", broad: "stocky" });
  // gendered ids: a female `broad` has no female `stocky` → repaired to the default, reported
  const fb = sanitize({ ...DEFAULTS.f, build: "broad" });
  assert.equal(fb.config.build, "medium");
  assert.equal(fb.warnings.length, 1);
  assert.equal(switchGender({ ...DEFAULTS.f, build: "curvy" }, "m").build, "medium");
  assert.equal(migrateBuild("constructor"), "constructor", "no prototype lookups");
  // customizer-state (integration/evolv-app/state.ts) loads a stored legacy look through the engine's sanitize
  const engine: CustomizerEngine<AvatarConfig> = {
    defaults: (g) => ({ ...DEFAULTS[g], accessories: [...DEFAULTS[g].accessories] }),
    sanitize,
    toDocument: (c) => JSON.parse(toJSON(c)),
    fromDocument: (doc) => {
      const r = fromJSON(JSON.stringify(doc));
      return "error" in r ? { ok: false, error: { message: r.error } } : { ok: true, value: r };
    },
  };
  const stored = JSON.stringify({ schema: ENVELOPE_SCHEMA, version: 1, gender: "m", documents: { m: { schema: "evolv.avatar", version: 1, avatar: { ...DEFAULTS.m, build: "solid" } }, f: { schema: "evolv.avatar", version: 1, avatar: { ...DEFAULTS.f, build: "lean" } } } });
  const data = new Map([[ENVELOPE_SCHEMA, stored]]);
  const cz = createAvatarCustomizer({ engine, storage: { getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) } });
  const rep = await cz.load();
  assert.equal(rep.status, "loaded");
  assert.equal(cz.snapshot().config.build, "full");
  assert.equal(cz.snapshot().looks.f?.build, "medium");
  // a save rewrites the legacy ids with the current ones (a reload never needs the migration again)
  assert.equal((await cz.save()).ok, true);
  const saved = JSON.parse(data.get(ENVELOPE_SCHEMA)!) as { documents: Record<string, { avatar: { build: string } }> };
  assert.deepEqual([saved.documents.m?.avatar.build, saved.documents.f?.avatar.build], ["full", "medium"]);
});

test("builds: every build id of both genders survives customizer set → save → load in a new session", async () => {
  const engine: CustomizerEngine<AvatarConfig> = {
    defaults: (g) => ({ ...DEFAULTS[g], accessories: [...DEFAULTS[g].accessories] }),
    sanitize,
    toDocument: (c) => JSON.parse(toJSON(c)),
    fromDocument: (doc) => {
      const r = fromJSON(JSON.stringify(doc));
      return "error" in r ? { ok: false, error: { message: r.error } } : { ok: true, value: r };
    },
  };
  for (const g of ["m", "f"] as const) {
    const ids = forGender(BUILDS, g).map((b) => b.id);
    assert.equal(ids.length, 8, g);
    for (const id of ids) {
      const data = new Map<string, string>();
      const storage = { getItem: async (k: string) => data.get(k) ?? null, setItem: async (k: string, v: string) => void data.set(k, v) };
      const a = createAvatarCustomizer({ engine, storage });
      await a.load();
      if (g === "f") a.switchGender("f");
      a.set("build", id);
      assert.equal(a.snapshot().config.build, id, `${g} ${id} set`);
      assert.equal((await a.save()).ok, true);
      const b = createAvatarCustomizer({ engine, storage });
      const rep = await b.load();
      assert.equal(rep.status, "loaded");
      assert.equal(b.snapshot().config.gender, g);
      assert.equal(b.snapshot().config.build, id, `${g} ${id} reloaded`);
      assert.equal(b.snapshot().dirty, false);
    }
  }
});

test("evolution never reads or writes the build, whatever the build", () => {
  const s = evaluateEvolution({
    level: 60,
    totalXp: 99999,
    streak: { current: 400, longest: 400, freezesAvailable: 3 },
    daysSinceLastCheckIn: 0,
    habitCompletionRate: 1,
    restDaysLast7: 2,
    sleepConsistency: 1,
    goals: { active: 3, completed: 9, averageProgress: 1 },
    achievementsUnlocked: [],
    rewards: [{ id: "r-watch", kind: "avatar-item", title: "Watch", avatarItem: "accessories:watch", availability: "illustrated", condition: { type: "level", level: 3 } }],
    unlockedRewardIds: ["r-watch"],
  });
  assert.ok(!JSON.stringify(s).includes('"build'));
  for (const g of ["m", "f"] as const)
    for (const b of forGender(BUILDS, g)) {
      const cfg = { ...DEFAULTS[g], build: b.id, accessories: [] as string[] };
      assert.equal(equipUnlockedAccessory(cfg, s, "accessories:watch").build, b.id);
      for (const other of forGender(BUILDS, g)) assert.equal(equipUnlockedAccessory(cfg, s, `build:${other.id}`), cfg, "no build change through evolution");
    }
});

/* ───────────── p08 ───────────── */

test("face presets: p08 is Full (m round/almond/soft/wide/full, f round/round/soft/button/full), tuples unique", () => {
  const m8 = FACE_PRESETS.m.find((p) => p.id === "p08")!;
  const f8 = FACE_PRESETS.f.find((p) => p.id === "p08")!;
  assert.equal(m8.label, "Full");
  assert.equal(f8.label, "Full");
  assert.deepEqual(FACE_FEATURE_KEYS.map((k) => m8.features[k]), ["round", "almond", "soft", "wide", "full"]);
  assert.deepEqual(FACE_FEATURE_KEYS.map((k) => f8.features[k]), ["round", "round", "soft", "button", "full"]);
  for (const g of ["m", "f"] as const) {
    const tuples = FACE_PRESETS[g].map((p) => FACE_FEATURE_KEYS.map((k) => p.features[k]).join("/"));
    assert.equal(new Set(tuples).size, 8, g);
    assert.ok(!FACE_PRESETS[g].some((p) => p.label === "Gentle"));
    const c = applyEditorOption(DEFAULTS[g], "preset", "p08");
    assert.equal(presetOf(c)?.id, "p08", "storable and round-trips");
    assert.equal(c.build, DEFAULTS[g].build, "a face preset never touches the build");
  }
});

test("V5 body depicts: the minimal base already wears the tank / sports bra; no layer, not missing", () => {
  const m = v5Manifest();
  for (const v of Object.values(m.masters.m.views)) for (const b of Object.values(v.bodies ?? {})) (b as { depicts?: Record<string, string> }).depicts = { top: "tank" };
  const e = createRasterEngine(m);
  const tank = e.composeRaster({ ...M0, top: "tank" }, DEFAULTS.m, "bust");
  assert.equal(tank.v5?.active, true);
  assert.ok(!tank.missing.some((x) => x.key === "top"), "the base wears it");
  assert.ok(!tank.layers.some((l) => l.id === "top"), "no extra layer");
  // anything else the base does not wear is still a per-build part or missing
  assert.ok(e.composeRaster({ ...M0, top: "hoodie" }, DEFAULTS.m, "bust").missing.some((x) => x.key === "top"));
});

test("V5-only view (manifest v5: true, no V4 master): closed while its bodies are refused, never drawn as V4", () => {
  const m = v5Manifest();
  const full = m.masters.m.views.full!;
  full.v5 = true;
  for (const b of Object.values(full.bodies ?? {})) b.status = "experimental";
  const pub = createRasterEngine(m);
  const lab = createRasterEngine(m, { experimental: true });
  // public studio: an experimental-only lot never opens the full figure (its base carries a generated head)
  assert.equal(pub.rasterHasView("m", "full"), false);
  assert.equal(pub.rasterHasView("m", "bust"), true);
  // lab: open, V5 composition for a head + body it has
  assert.equal(lab.rasterHasView("m", "full"), true);
  assert.equal(lab.composeRaster(M0, DEFAULTS.m, "full").v5?.active, true);
  // lab, a preset without a head: the fallback reports the face as missing instead of passing the base's head off
  const p05 = applyEditorOption(M0, "preset", "p05");
  const r = lab.composeRaster(p05, DEFAULTS.m, "full");
  assert.equal(r.v5?.active, false);
  assert.ok(r.missing.some((x) => x.key === "face"));
  // a V4 view is unaffected by the flag's absence
  const v4 = createRasterEngine(v5Manifest());
  assert.equal(v4.rasterHasView("m", "full"), true);
});
