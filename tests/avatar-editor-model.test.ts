import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BREATH_LIFT_PX,
  DEFAULTS,
  FACE_FEATURE_KEYS,
  FACE_PRESETS,
  IDLE_BOUNDS,
  RASTER_MANIFEST,
  STUDIO_CATALOG,
  STUDIO_COMPAT,
  STUDIO_TARGET,
  applyEditorOption,
  createRasterEngine,
  editorModel,
  editorOptions,
  forGender,
  presetOf,
  rasterIdleMatrices,
  sampleIdle,
  studioAccepted,
  studioOptions,
  type AvatarConfig,
  type ColourHook,
  type EditorModel,
  type EditorView,
  type RasterEngine,
  type RasterManifest,
  type StudioSlot,
} from "../src/avatar-engine/index.ts";
import { HAIR_STYLES, TOPS, BOTTOMS, SHOES, ACCESSORIES, BEARDS, BUILDS } from "../src/avatar-engine/catalog.ts";

const G = ["m", "f"] as const;
const VIEWS: EditorView[] = ["face", "bust", "full"];
const ENGINE = createRasterEngine(RASTER_MANIFEST);

/** The composed plan of a config, as the renderer sees it (layers + blink overlay). */
const planSig = (e: RasterEngine, c: AvatarConfig, view: "bust" | "full") => {
  const r = e.composeRaster(c, DEFAULTS[c.gender], view);
  return JSON.stringify([r.layers.map((l) => [l.id, l.src, l.x, l.y, l.w, l.h]), r.blink?.src ?? null]);
};

/** Visual options really change the plan: pairwise distinct within a slot (accessories: on ≠ off). */
function assertVisualProven(m: EditorModel, base: AvatarConfig, e: RasterEngine) {
  if (!m.viewAvailable) return;
  for (const s of m.sections)
    for (const sl of s.slots) {
      const at = sl.evaluatedIn;
      if (!at) {
        assert.equal(sl.working.length, 0, `${sl.id}: working options without a master`);
        continue;
      }
      if (sl.id === "accessories") {
        for (const o of sl.working) {
          const on = { ...base, accessories: [...new Set([...base.accessories, o.id])] };
          const off = { ...base, accessories: base.accessories.filter((a) => a !== o.id) };
          assert.notEqual(planSig(e, on, at), planSig(e, off, at), `accessory ${o.id} is a no-op`);
        }
        continue;
      }
      const sigs = sl.working.map((o) => planSig(e, applyEditorOption(base, sl.id, o.id), at));
      assert.equal(new Set(sigs).size, sigs.length, `${m.gender} ${m.view} ${sl.id}: two working options draw the same plan`);
      assert.ok(sl.working.length !== 1, `${sl.id}: a single working option cannot be a choice`);
    }
}

const ASSET_ID = /^(?:[mf]_(?:bust|full)_(?:master(?:_[a-z]+)?|[a-z]+_[a-z0-9]+(?:-[a-z0-9]+)*(?:~[a-z]+)?)|engine:[a-z:0-9-]+|verdict:[a-z0-9-]+|colour:[a-zA-Z]+:[a-z]+)$/;

test("studio catalogue: targets met per gender, stable file-safe unique ids, legacy ids all declared", () => {
  for (const g of G)
    for (const slot of Object.keys(STUDIO_TARGET) as StudioSlot[]) {
      const list = studioOptions(slot, g);
      const n = slot === "beard" ? list.filter((o) => o.id !== "none").length : list.length;
      assert.equal(n, STUDIO_TARGET[slot][g], `${g} ${slot}`);
      const ids = list.map((o) => o.id);
      assert.equal(new Set(ids).size, ids.length, `${g} ${slot} duplicate id`);
      for (const id of ids) assert.match(id, slot === "skin" || slot === "hairColor" || slot === "eyeColor" ? /^[a-z]+$/ : /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  // every id a saved config can hold today is declared in the V4 catalogue (nothing is orphaned)
  const legacy: [StudioSlot, { id: string; genders?: string[] }[]][] = [["hair", HAIR_STYLES], ["top", TOPS], ["bottom", BOTTOMS], ["shoes", SHOES], ["accessories", ACCESSORIES], ["beard", BEARDS], ["build", BUILDS]];
  for (const g of G)
    for (const [slot, list] of legacy)
      for (const o of slot === "accessories" ? list : forGender(list as never, g)) {
        if (slot === "beard" && g === "f" && o.id !== "none") continue;
        assert.ok(studioOptions(slot, g).some((s) => s.id === o.id), `${g} ${slot}:${o.id} not declared`);
      }
  // masters' colours are catalogue swatches (so their option is the illustrated one)
  for (const g of G) {
    const d = RASTER_MANIFEST.masters[g].depicts as Record<string, string>;
    for (const k of ["skin", "hairColor", "eyeColor"] as const) assert.ok(STUDIO_CATALOG[k].some((o) => o.hex === d[k]), `${g} master ${k}`);
  }
});

test("face presets: distinct, storable, p01 = the master's face", () => {
  for (const g of G) {
    const tuples = FACE_PRESETS[g].map((p) => FACE_FEATURE_KEYS.map((k) => p.features[k]).join("/"));
    assert.equal(new Set(tuples).size, tuples.length);
    for (const p of FACE_PRESETS[g]) for (const k of FACE_FEATURE_KEYS) assert.ok(studioAccepted(k, g, p.features[k]), `${g} ${p.id} ${k}`);
    assert.equal(presetOf(DEFAULTS[g])?.id, "p01");
    const c = applyEditorOption(DEFAULTS[g], "preset", "p03");
    assert.equal(presetOf(c)?.id, "p03");
    assert.deepEqual(Object.keys(c).sort(), Object.keys(DEFAULTS[g]).sort(), "AvatarConfigV1 shape unchanged");
  }
});

test("editor model: deterministic, planned options grouped apart with required asset ids, working ones proven by plan diff", () => {
  for (const g of G)
    for (const v of VIEWS) {
      const a = editorModel(DEFAULTS[g], v);
      assert.deepEqual(editorModel(DEFAULTS[g], v), a, "deterministic");
      assert.deepEqual(editorModel(JSON.parse(JSON.stringify(DEFAULTS[g])), v), a);
      for (const { group, option, slot } of editorOptions(a)) {
        if (group === "working") {
          assert.ok(option.selectable && option.effect === "visual" && option.accepted && option.availability === "illustrated", `${slot}:${option.id}`);
          assert.deepEqual(option.requires, []);
        } else {
          assert.equal(option.selectable, false, `${slot}:${option.id}`);
          assert.equal(option.effect, "none");
        }
        if (group === "planned" && option.availability !== "illustrated") {
          assert.ok(option.requires.length > 0, `${g} ${v} ${slot}:${option.id} lists no required asset`);
          for (const r of option.requires) assert.match(r, ASSET_ID, `${slot}:${option.id} → ${r}`);
        }
      }
      assertVisualProven(a, DEFAULTS[g], ENGINE);
    }
});

test("editor model today: only the real art is offered; full view needs its master", () => {
  const m = editorModel(DEFAULTS.m, "bust");
  const working = editorOptions(m).filter((x) => x.group === "working").map((x) => `${x.slot}:${x.option.id}`);
  assert.deepEqual(working.sort(), ["beard:short", "beard:stubble", "hair:crop", "hair:slick", "top:hoodie", "top:tank", "top:tee"]);
  // f tank failed QA: not offered; nothing else is illustrated for f yet
  const f = editorModel(DEFAULTS.f, "bust");
  assert.equal(f.counts.working, 0);
  const tank = f.sections.flatMap((s) => s.slots).find((s) => s.id === "top")!.planned.find((o) => o.id === "tank")!;
  assert.equal(tank.reason, "rejected by QA");
  for (const g of G) {
    const full = editorModel(DEFAULTS[g], "full");
    assert.equal(full.viewAvailable, false);
    assert.deepEqual(full.views.find((v) => v.view === "full")!.requires, [`${g}_full_master`]);
    assert.equal(full.counts.working, 0);
  }
  // face view: the top is evaluated in the bust (not visible in the face framing)
  const face = editorModel(DEFAULTS.m, "face").sections.flatMap((s) => s.slots).find((s) => s.id === "top")!;
  assert.equal(face.inView, false);
  assert.equal(face.evaluatedIn, "bust");
});

test("editor model follows the art: a new QA-accepted part turns its option into a working one", () => {
  const manifest = JSON.parse(JSON.stringify(RASTER_MANIFEST)) as RasterManifest;
  const slick = manifest.parts.find((p) => p.key === "hair" && p.value === "slick")!;
  manifest.parts.push({ ...slick, gender: "f", value: "bob", src: "/avatar/raster/f/hair_bob.webp" });
  manifest.parts.push({ ...slick, gender: "f", value: "afro", src: "/avatar/raster/f/hair_afro.webp", qa: { status: "needs-fix", failures: ["synthetic"] } });
  const e = createRasterEngine(manifest);
  const m = editorModel(DEFAULTS.f, "bust", { engine: e });
  const hair = m.sections.flatMap((s) => s.slots).find((s) => s.id === "hair")!;
  assert.deepEqual(hair.working.map((o) => o.id), ["ponytail", "bob"]);
  assert.equal(hair.planned.find((o) => o.id === "afro")!.reason, "rejected by QA");
  assertVisualProven(m, DEFAULTS.f, e);
});

test("colour hook (V4-B) and feature verdict: only declared transforms make a swatch visual", () => {
  const dark = new Set(["#0F0E0D", "#1E1915", "#2E2019", "#3D2A1E"]);
  const hook: ColourHook = (_g, key, hex) => (key === "hairColor" && dark.has(hex.toUpperCase()) ? { key, from: "#2E2019", to: hex.toUpperCase(), method: "hsl" } : undefined);
  const m = editorModel(DEFAULTS.m, "bust", { colour: hook });
  const hc = m.sections.flatMap((s) => s.slots).find((s) => s.id === "hairColor")!;
  assert.deepEqual(hc.working.map((o) => o.id).sort(), ["black", "darkbrown", "espresso", "jet"]);
  assert.ok(hc.working.every((o) => o.swatch && dark.has(o.swatch)));
  const without = editorModel(DEFAULTS.m, "bust").sections.flatMap((s) => s.slots).find((s) => s.id === "hairColor")!;
  assert.equal(without.working.length, 0);
  assert.ok(without.planned.some((o) => o.availability === "derivable"));
  const fm = editorModel(DEFAULTS.m, "bust", { features: { eyes: { independent: true, evidence: "synthetic" } } });
  assert.equal(fm.faceModel, "presets+features");
  const eyes = fm.sections.flatMap((s) => s.slots).find((s) => s.id === "eyes")!;
  assert.ok(eyes.advanced && eyes.planned.every((o) => !o.requires.includes("verdict:v4b-feature-eyes")));
});

test("breathing on the flattened raster: rigid lift, no scaling of the face", () => {
  for (let t = 0; t < 60; t += 0.13) {
    const p = sampleIdle(t, { seed: 5, clips: ["breathing"] });
    assert.equal(p.breathScale, 1);
    assert.ok(p.breathLift >= IDLE_BOUNDS.breathLift[0] && p.breathLift <= IDLE_BOUNDS.breathLift[1]);
    const m = rasterIdleMatrices({ w: 1024, h: 1536 }, p).upper;
    assert.deepEqual([m[0], m[1], m[2], m[3]], [1, 0, 0, 1], "pure translation: face proportions preserved");
  }
  const peak = Math.min(...Array.from({ length: 500 }, (_, i) => sampleIdle(i * 0.01, { seed: 5, clips: ["breathing"] }).breathLift));
  assert.ok(peak < -BREATH_LIFT_PX * 0.95, "the full amplitude is reached");
});

test("applyEditorOption: accessories toggle, unknown option is a no-op, output always sanitized", () => {
  const on = applyEditorOption(DEFAULTS.m, "accessories", "glasses");
  assert.ok(on.accessories.includes("glasses"));
  assert.ok(!applyEditorOption(on, "accessories", "glasses").accessories.includes("glasses"));
  assert.deepEqual(applyEditorOption(DEFAULTS.m, "hair", "zzz"), DEFAULTS.m);
  // a declared-but-not-promoted id cannot be stored (sanitize falls back): it is never offered as working
  assert.equal(applyEditorOption(DEFAULTS.m, "hair", "afro").hair, DEFAULTS.m.hair);
  assert.equal(applyEditorOption(DEFAULTS.m, "skin", "olive").skin, "#B07D58");
});

test("V4 compatibility matrix names only declared studio ids", () => {
  const declared = (slot: string, id: string) => (slot === "preset" ? FACE_PRESETS.m.some((p) => p.id === id) : G.some((g) => studioOptions(slot as StudioSlot, g).some((o) => o.id === id)));
  for (const r of STUDIO_COMPAT) {
    const named: [string, string][] = [];
    if ("when" in r) for (const [k, v] of Object.entries(r.when)) if (k !== "view" && k !== "gender") for (const x of [v].flat() as string[]) named.push([k, x]);
    if (r.kind === "exclude") for (const a of r.fix.removeAccessories ?? []) named.push(["accessories", a]);
    if (r.kind === "hide") for (const a of r.hide.accessories ?? []) named.push(["accessories", a]);
    for (const [k, x] of named) assert.ok(declared(k, x), `${r.id}: ${k}:${x}`);
  }
});
