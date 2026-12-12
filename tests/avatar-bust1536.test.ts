/**
 * Wide bust canvas (1536 × 1536), smart cropping, LRU decode cache and selective loading (AVATAR_ENGINE_BUST1536.md).
 *
 * The wide manifests below are the SHIPPED legacy manifest moved onto the wide canvas by widenRasterManifest (same
 * files, boxes + 256 px) or SYNTHETIC V5 data (paths under /avatar/raster/synthetic-wide/, no file behind them):
 * they prove the geometry and the budgets, they are not art.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../src/avatar-engine/index.ts";
import { planDigest } from "../scripts/avatar/plan_digest.ts";
import { buildsManifest, v5Legacy } from "../scripts/avatar/wide_fixtures.ts";
import type { AvatarConfig, RasterResult } from "../src/avatar-engine/index.ts";

const LEGACY = E.RASTER_MANIFEST;
const WIDE = E.widenRasterManifest(LEGACY);
const WIDE_NOCROP = E.widenRasterManifest(LEGACY, { cropBases: false });
const legacy = E.createRasterEngine(LEGACY);
const wide = E.createRasterEngine(WIDE);
const nums = (vb: string) => vb.split(" ").map(Number);

/* ───────────── legacy identity ───────────── */

test("legacy manifest: every plan byte-identical to the engine before the wide bust (pinned digest)", () => {
  // digest computed with scripts/avatar/plan_digest.ts on the engine of fb6d64a (before this change), same manifest
  const { digest, plans } = planDigest(E);
  assert.equal(plans, 287);
  assert.equal(digest, "2982ad32d19daf7f");
  // the legacy manifest declares no origin / box: nothing new appears on the masters
  for (const g of ["m", "f"] as const) {
    assert.equal(E.RASTER_MASTERS[g].views.bust.origin, undefined);
    assert.equal(E.RASTER_MASTERS[g].views.bust.box, undefined);
    assert.equal(E.rasterFrame("bust", g).split(" ")[0], "0");
    assert.deepEqual(E.rasterViewCrop("face", g), [0, 0, 1024, 1536], "legacy face crop = the whole legacy bust");
  }
  assert.deepEqual(E.bustCanvasOf(LEGACY), { w: 1024, h: 1536 });
  assert.equal(E.RASTER_DECODED_BYTES, 1024 * 1536 * 4);
});

/* ───────────── wide canvas geometry ───────────── */

test("wide manifest: canvas, origin, tiers; every bust box moved by +256, files untouched", () => {
  assert.deepEqual(WIDE.tiers, { full: [1536, 1536], md: [1152, 1152] });
  for (const g of ["m", "f"] as const) {
    const v = WIDE.masters[g].views.bust;
    assert.deepEqual(v.canvas, [1536, 1536]);
    assert.deepEqual(v.origin, [256, 0]);
    assert.deepEqual(v.box, [256, 0, 1024, 1536], "the legacy base is a cropped layer on the wide canvas");
    for (const [k, p] of Object.entries(v.anchors)) assert.deepEqual(p, [LEGACY.masters[g].views.bust.anchors[k][0] + 256, LEGACY.masters[g].views.bust.anchors[k][1]], k);
  }
  assert.deepEqual(WIDE.files, LEGACY.files);
  assert.equal(WIDE.parts.length, LEGACY.parts.length);
  WIDE.parts.forEach((p, i) => {
    assert.equal(p.src, LEGACY.parts[i].src);
    assert.deepEqual(p.box, [LEGACY.parts[i].box[0] + 256, ...LEGACY.parts[i].box.slice(1)]);
    assert.ok(E.onCropGrid(p.box), `${p.src} on the 4 px grid`);
  });
  (WIDE.derived ?? []).forEach((d, i) => assert.deepEqual(d.box, [LEGACY.derived![i].box[0] + 256, ...LEGACY.derived![i].box.slice(1)]));
  assert.throws(() => E.widenRasterManifest(WIDE), /not a legacy/, "a wide manifest is never shifted twice");
});

test("wide manifest: same layers, same order, every layer at its legacy box + 256 (all configs, both genders)", () => {
  const configs: AvatarConfig[] = [];
  let seed = 5;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const g of ["m", "f"] as const) {
    configs.push(E.DEFAULTS[g], E.masterLook(E.DEFAULTS[g], E.DEFAULTS[g]));
    for (const p of E.RASTER_PARTS.filter((x) => x.gender === g)) configs.push({ ...E.masterLook(E.DEFAULTS[g], E.DEFAULTS[g]), [p.key]: p.value });
    for (let i = 0; i < 60; i++) configs.push(E.randomize(g, rand));
  }
  for (const c of configs) {
    const a = legacy.composeRaster(c, E.DEFAULTS[c.gender]);
    const b = wide.composeRaster(c, E.DEFAULTS[c.gender]);
    assert.deepEqual(b.layers.map((l) => [l.id, l.src]), a.layers.map((l) => [l.id, l.src]));
    assert.deepEqual(b.missing, a.missing);
    b.layers.forEach((l, i) => assert.deepEqual([l.x, l.y, l.w, l.h], [a.layers[i].x + 256, a.layers[i].y, a.layers[i].w, a.layers[i].h]));
    assert.deepEqual(b.canvas, { w: 1536, h: 1536 });
    // cropped: a wide look costs exactly what the legacy look costs
    for (const tier of ["full", "md"] as const) {
      const pa = E.rasterRenderPlan(a, tier, E.urlResolver(), LEGACY);
      const pb = E.rasterRenderPlan(b, tier, E.urlResolver(), WIDE);
      assert.equal(pb.decodedBytes, pa.decodedBytes);
    }
  }
});

test("bust framing: fixed 1024-wide frame on the face axis: same head size and eye position (≤ 0.5 px)", () => {
  for (const g of ["m", "f"] as const) {
    const [x0, y0, w0, h0] = nums(legacy.rasterFrame("bust", g));
    const [x1, y1, w1, h1] = nums(wide.rasterFrame("bust", g));
    assert.deepEqual([w1, h1, y1], [w0, h0, y0], "same frame size and height");
    assert.equal(x1, x0 + 256);
    const a0 = legacy.RASTER_MASTERS[g].anchors;
    const a1 = wide.RASTER_MASTERS[g].anchors;
    // stage of 390 pt: on-screen px of the head and of the eyes
    const S = 390;
    const k0 = S / w0;
    const k1 = S / w1;
    const head0 = (a0.chin[1] - a0.top[1]) * k0;
    const head1 = (a1.chin[1] - a1.top[1]) * k1;
    assert.ok(Math.abs(head1 - head0) <= 0.5, `${g} head ${head0} vs ${head1}`);
    for (const e of ["eyeL", "eyeR"] as const) {
      assert.ok(Math.abs((a1[e][0] - x1) * k1 - (a0[e][0] - x0) * k0) <= 0.5, `${g} ${e} x`);
      assert.ok(Math.abs((a1[e][1] - y1) * k1 - (a0[e][1] - y0) * k0) <= 0.5, `${g} ${e} y`);
    }
    // what the former rule (frame as wide as the canvas) would have done: the head at 2/3 of its size
    assert.ok(Math.abs(((a1.chin[1] - a1.top[1]) * S) / 1536 / head0 - 2 / 3) < 1e-9);
    // the frame stays inside the canvas and keeps the 4:5 aspect
    assert.ok(x1 >= 0 && x1 + w1 <= 1536 && Math.abs(w1 / h1 - 0.8) < 1e-9);
    // face framing: anchor-based, moved by +256, inside the face crop
    const f0 = nums(legacy.rasterFrame("face", g));
    const f1 = nums(wide.rasterFrame("face", g));
    assert.ok(Math.abs(f1[0] - f0[0] - 256) < 0.11 && f1[1] === f0[1] && f1[2] === f0[2] && f1[3] === f0[3]);
    const crop = wide.rasterViewCrop("face", g);
    assert.deepEqual(crop, [256, 0, 1024, 1536]);
    assert.ok(f1[0] >= crop[0] && f1[0] + f1[2] <= crop[0] + crop[2]);
    assert.deepEqual(wide.rasterViewCrop("bust", g), [0, 0, 1536, 1536]);
  }
});

test("chooseTier: the same tier on the wide canvas for the same on-screen framing", () => {
  for (const px of [420, 780, 1080, 1290])
    for (const vb of [1024, 600, 500]) assert.equal(E.chooseTier(px, vb, 1536), E.chooseTier(px, vb, 1024), `${px}/${vb}`);
});

/* ───────────── V5 head group on the wide canvas ───────────── */

test("V5 on the wide canvas: head group lands exactly where it did (full view) or +256 (bust view)", () => {
  const L = E.createRasterEngine(v5Legacy());
  const W = E.createRasterEngine(E.widenRasterManifest(v5Legacy()));
  const c: AvatarConfig = { ...E.DEFAULTS.m, beard: "none", accessories: [], hair: "crop" };
  for (const view of ["bust", "full"] as const) {
    const a: RasterResult = L.composeRaster(c, E.DEFAULTS.m, view);
    const b: RasterResult = W.composeRaster(c, E.DEFAULTS.m, view);
    assert.ok(a.v5?.active && b.v5?.active, view);
    assert.deepEqual(b.layers.map((l) => l.id), a.layers.map((l) => l.id));
    const dx = view === "bust" ? 256 : 0;
    for (const [i, l] of b.layers.entries()) {
      const ba = E.rasterLayerBounds(a.layers[i]);
      const bb = E.rasterLayerBounds(l);
      for (let k = 0; k < 4; k++) assert.ok(Math.abs(bb[k] - ba[k] - (k === 0 ? dx : 0)) < 1e-9, `${view} ${l.id} bound ${k}: ${ba} → ${bb}`);
    }
    for (const k of [0, 1, 2, 3]) assert.ok(Math.abs(E.rasterLayerBounds(b.blink!)[k] - E.rasterLayerBounds(a.blink!)[k] - (k === 0 ? dx : 0)) < 1e-9);
    // the render plan carries the head affine for the head group only (Skia: Group matrix)
    const plan = E.rasterRenderPlan(b, "full", E.urlResolver(), E.widenRasterManifest(v5Legacy()));
    for (const l of plan.layers) assert.equal(!!l.transform, E.isHeadGroupLayer(l.id), `${view} ${l.id}`);
  }
});

/* ───────────── smart cropping ───────────── */

test("smart cropping: tight box on the 4 px grid, md integral, decoded bytes from the box", () => {
  const w = 1536;
  const h = 1536;
  // a body base 1164 px wide (measured medium male width), from y 190 to the bottom edge
  const alpha = (x: number, y: number) => (x >= 186 && x < 1350 && y >= 190 ? 255 : 0);
  const box = E.contentBox(alpha, w, h)!;
  assert.deepEqual(box, [184, 188, 1168, 1348]);
  assert.ok(E.onCropGrid(box));
  assert.deepEqual(box.map((v) => v * 0.75), [138, 141, 876, 1011]);
  assert.equal(E.boxDecodedBytes(box), 1168 * 1348 * 4);
  assert.ok(E.boxDecodedBytes(box) < 1536 * 1536 * 4 * 0.67);
  // padded like the pipeline (12 px for the md resampling taps), clamped to the canvas
  assert.deepEqual(E.contentBox(alpha, w, h, { pad: 12 }), [172, 176, 1192, 1360]);
  assert.equal(E.contentBox(() => 0, 8, 8), null, "fully transparent: nothing to draw");
  const rgba = new Uint8Array(16 * 8 * 4);
  rgba[(3 * 16 + 5) * 4 + 3] = 1;
  assert.deepEqual(E.contentBoxRGBA(rgba, 16, 8), [4, 0, 4, 4]);
  // the engine accounts the cropped base, not the canvas
  for (const g of ["m", "f"] as const) {
    const src = WIDE.masters[g].views.bust.src;
    assert.equal(wide.rasterDecodedBytes(src), 1024 * 1536 * 4);
    assert.equal(wide.rasterDecodedBytes(E.rasterTier(src, "md")), 768 * 1152 * 4);
    assert.equal(E.createRasterEngine(WIDE_NOCROP).rasterDecodedBytes(src), 1536 * 1536 * 4);
    assert.equal(wide.rasterDecodedBytes("/avatar/raster/unknown.webp"), 1536 * 1536 * 4, "unknown URLs: one whole wide canvas (conservative)");
  }
});

test("colour: derived eye layers in head space, moved by the origin on the wide bust", () => {
  for (const g of ["m", "f"] as const) {
    const a = E.derivedColourLayers(g, "eyeColor");
    const b = E.derivedColourLayers(g, "eyeColor", [256, 0]);
    assert.deepEqual(E.derivedColourLayers(g, "eyeColor", [0, 0]), a);
    b.forEach((l, i) => assert.deepEqual([l.x, l.y, l.w, l.h], [a[i].x + 256, a[i].y, a[i].w, a[i].h]));
    assert.deepEqual(E.EYE_BOX_HEAD_SPACE[g].slice(0, 2), [a[0].x, a[0].y]);
  }
});

test("asset schema: wide bust target, face = crop of the bust, budgets scale from the legacy canvas", () => {
  assert.deepEqual(E.VIEW_CANVAS.bust, [1536, 1536]);
  assert.deepEqual(E.VIEW_CANVAS.full, [1024, 2048]);
  assert.deepEqual(E.FACE_VIEW, { of: "bust", box: [256, 0, 1024, 1536] });
  assert.ok(Math.abs(E.FULL_VIEW_FACTOR - 4 / 3) < 1e-12, "does not invert to 8/9");
  assert.equal(E.budgetFactor("bust", [1024, 1536], "base"), 1);
  assert.equal(E.budgetFactor("bust", [1536, 1536], "base"), 1.5);
  assert.equal(E.budgetFactor("bust", [1536, 1536], "partFace"), 1, "the head does not grow");
  assert.equal(E.budgetFactor("full", [1024, 2048], "partFace"), E.FULL_VIEW_FACTOR);
});

/* ───────────── LRU decode cache ───────────── */

type Img = { src: string; disposed: number };
function fakeDecoder() {
  const made: Img[] = [];
  return {
    made,
    decoder: {
      decode: async (_a: unknown, src: string) => {
        const i = { src, disposed: 0 };
        made.push(i);
        return i;
      },
      release: (i: Img) => void i.disposed++,
    },
  };
}

test("decode cache: LRU order, pinned never evicted, device budgets, peak, every image disposed once", async () => {
  const { made, decoder } = fakeDecoder();
  assert.equal(E.createDecodeCache(decoder, { device: "low" }).stats().maxBytes, 48_000_000);
  assert.equal(E.createDecodeCache(decoder, {}).stats().maxBytes, 96_000_000);
  const c = E.createDecodeCache(decoder, { maxBytes: 30 });
  const a = { uri: "x" };
  await c.get("a", a, 10);
  await c.get("b", a, 10);
  await c.get("c", a, 10);
  await c.get("a", a, 10); // refresh a: b is now the least recent
  c.pin(["c"]);
  await c.get("d", a, 10);
  assert.ok(!c.has("b") && c.has("a") && c.has("c") && c.has("d"), "least-recently-used evicted first");
  await c.get("e", a, 10);
  assert.ok(!c.has("a") && c.has("c"), "pinned survives even when oldest");
  c.pin(["c", "d", "e", "f"]);
  await c.get("f", a, 10); // all pinned: over budget only by what is drawn
  assert.equal(c.stats().bytes, 40);
  assert.equal(c.stats().peakBytes, 40);
  c.clear();
  assert.equal(c.stats().bytes, 0);
  assert.ok(made.every((i) => i.disposed === 1), "Skia-style dispose exactly once");
});

/* ───────────── selective loading ───────────── */

test("selective loading: neighbours only (never all variants), nearest first", () => {
  assert.deepEqual(E.neighbourIndices(10, 4, 2), [5, 3, 6, 2]);
  assert.deepEqual(E.neighbourIndices(3, 0, 2), [1, 2]);
  assert.deepEqual(E.neighbourIndices(5, -1, 2), [0, 1]);
  const look = E.masterLook(E.DEFAULTS.m, E.DEFAULTS.m);
  const tops = ["tee", "tank", "hoodie"];
  const n = wide.rasterNeighbours(look, E.DEFAULTS.m, "top", tops, 1);
  assert.deepEqual(n, [["/avatar/raster/m/bust_base_tank.webp", "/avatar/raster/m/top_tank.webp"]], "radius 1 from tee: only tank");
});

/**
 * An editor session on the wide manifest: browse every option of every slot of both genders (and every build of a
 * synthetic 8-build V5 bust), decode the on-screen look through the LRU cache with the low-end budget, prefetch
 * the neighbours at md WITHOUT decoding. Proves: decoded bytes never exceed the budget except by the pinned look,
 * no look decodes more than its own layers, and never all variants of a slot at once.
 */
test("selective loading: switching options and builds stays within 48 MB and never loads every variant", async () => {
  const man = buildsManifest();
  const eng = E.createRasterEngine(man);
  const { decoder } = fakeDecoder();
  const cache = E.createDecodeCache(decoder, { device: "low" });
  const decoded = new Set<string>();
  const fetched = new Set<string>();
  const toMd = (u: string) => E.rasterTier(u, "md");
  let maxPinned = 0;
  const visit = async (c: AvatarConfig, key: keyof AvatarConfig, options: string[]) => {
    const r = eng.composeRaster(c, E.DEFAULTS[c.gender]);
    const plan = E.rasterRenderPlan(r, "full", E.urlResolver(), man);
    assert.ok(plan.decodedBytes <= E.LOOK_DECODED_BUDGET.bust.full, `look ${plan.decodedBytes} B within the look budget`);
    cache.pin(plan.layers.map((l) => l.src));
    maxPinned = Math.max(maxPinned, plan.decodedBytes);
    for (const l of plan.layers) {
      await cache.get(l.src, l.asset, l.decodedBytes);
      decoded.add(l.src);
    }
    const st = cache.stats();
    assert.ok(st.bytes <= Math.max(st.maxBytes, plan.decodedBytes), `cache ${st.bytes} B`);
    const items = E.planLoading({ current: r.layers.map((l) => l.src), tier: "full", neighbours: eng.rasterNeighbours(c, E.DEFAULTS[c.gender], key, options, 2), toMd, decodedBytes: (u) => eng.rasterDecodedBytes(u) });
    for (const it of items.filter((i) => i.phase === "neighbours")) {
      assert.equal(it.decode, false, "neighbours are network prefetch only");
      fetched.add(it.url);
    }
    assert.ok(items.filter((i) => i.phase === "neighbours").length <= 4 * 2, "at most 4 neighbours (2 files each)");
  };
  for (const g of ["m", "f"] as const) {
    const look = E.masterLook(E.DEFAULTS[g], E.DEFAULTS[g]);
    for (const key of ["hair", "beard", "top"] as const) {
      const options = [...new Set([look[key] as string, ...eng.RASTER_PARTS.filter((p) => p.gender === g && p.key === key).map((p) => p.value)])];
      for (const v of options) await visit({ ...look, [key]: v }, key, options);
    }
  }
  const builds = E.BUILDS.map((b) => b.id);
  const m0: AvatarConfig = { ...E.DEFAULTS.m, beard: "none", accessories: [], hair: "crop" };
  // browse only the first three builds: the 5 other bodies must never be decoded nor all prefetched
  for (const b of builds.slice(0, 3)) await visit({ ...m0, build: b }, "build", builds);
  const bodies = Object.values(man.masters.m.views.bust.bodies ?? {}).map((b) => b.src);
  const decodedBodies = bodies.filter((s) => decoded.has(s));
  assert.equal(decodedBodies.length, 3, "only the visited bodies are decoded");
  assert.ok(bodies.filter((s) => fetched.has(E.rasterTier(s, "md"))).length < bodies.length - 3, "never every variant prefetched");
  assert.ok(cache.stats().peakBytes <= 48_000_000, `peak ${cache.stats().peakBytes}`);
  assert.ok(maxPinned <= E.LOOK_DECODED_BUDGET.bust.full);
});

/* ───────────── React Native + Skia compatibility (static: no device here) ───────────── */

test("Skia: renderer code paths use no DOM / Node / non-Hermes API (static scan)", async () => {
  const fs = await import("node:fs");
  // modules a Skia renderer calls: composition, plans, loading, cache, wide canvas, colour
  const files = ["raster.ts", "render-plan.ts", "loading.ts", "bust-canvas.ts", "contracts.ts", "colour.ts", "asset-schema.ts", "compat.ts", "animation.ts"];
  const forbidden = /\b(window|document|navigator|HTMLImageElement|HTMLCanvasElement|Image|ImageBitmap|createImageBitmap|OffscreenCanvas|structuredClone|performance|fetch|process|Buffer|require|setTimeout|setInterval|queueMicrotask|globalThis|TextDecoder|TextEncoder|WeakRef|FinalizationRegistry)\b/;
  for (const f of files) {
    const code = fs
      .readFileSync(new URL(`../src/avatar-engine/${f}`, import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'`])\/\/.*$/gm, "$1")
      .replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""'); // string contents (ids like "head", messages) are not code
    const hit = code.match(forbidden);
    assert.equal(hit, null, `${f}: ${hit?.[1]}`);
  }
});

test("Skia: every plan layer maps to drawImageRect(image, src = whole tier image, dst = box) with integral tier pixels", () => {
  for (const [man, eng] of [[LEGACY, legacy], [WIDE, wide]] as const) {
    for (const g of ["m", "f"] as const) {
      const look = E.masterLook(E.DEFAULTS[g], E.DEFAULTS[g]);
      for (const c of [look, ...E.RASTER_PARTS.filter((p) => p.gender === g).map((p) => ({ ...look, [p.key]: p.value }))]) {
        const r = eng.composeRaster(c, E.DEFAULTS[g]);
        for (const tier of ["full", "md"] as const) {
          const s = E.tierScale(tier, man);
          for (const l of E.rasterRenderPlan(r, tier, E.urlResolver(), man).layers) {
            const src = { x: 0, y: 0, width: l.box.w * s, height: l.box.h * s }; // the decoded SkImage size
            assert.ok(Number.isInteger(src.width) && Number.isInteger(src.height), `${l.src} ${tier}`);
            assert.equal(l.decodedBytes, src.width * src.height * 4, "SkImage width × height × 4");
            assert.ok(l.box.x >= 0 && l.box.y >= 0 && l.box.x + l.box.w <= r.canvas.w && l.box.y + l.box.h <= r.canvas.h);
          }
        }
      }
    }
  }
});

test("Skia: head affines map to a 3×3 Matrix (toMatrix3) that places the box exactly like the engine", () => {
  const man = E.widenRasterManifest(v5Legacy());
  const r = E.createRasterEngine(man).composeRaster({ ...E.DEFAULTS.m, beard: "none", accessories: [], hair: "crop" }, E.DEFAULTS.m, "full");
  const plan = E.rasterRenderPlan(r, "full", E.urlResolver(), man);
  let n = 0;
  for (const [i, l] of plan.layers.entries()) {
    if (!l.transform) continue;
    n++;
    const M = E.toMatrix3(l.transform); // Skia.Matrix rows: [scaleX, skewX, transX, skewY, scaleY, transY, 0, 0, 1]
    const ap = ([x, y]: [number, number]) => [M[0] * x + M[1] * y + M[2], M[3] * x + M[4] * y + M[5]];
    const pts = [ap([l.box.x, l.box.y]), ap([l.box.x + l.box.w, l.box.y]), ap([l.box.x, l.box.y + l.box.h]), ap([l.box.x + l.box.w, l.box.y + l.box.h])];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const b = E.rasterLayerBounds(r.layers[i]);
    assert.ok(Math.abs(Math.min(...xs) - b[0]) < 1e-9 && Math.abs(Math.min(...ys) - b[1]) < 1e-9, l.id);
    assert.ok(Math.abs(Math.max(...xs) - b[0] - b[2]) < 1e-9 && Math.abs(Math.max(...ys) - b[1] - b[3]) < 1e-9, l.id);
  }
  assert.ok(n >= 2, "head + hair transformed");
});

test("Skia: the LRU cache owns SkImage-like objects: dispose once, never while pinned on screen", async () => {
  class FakeSkImage {
    disposed = 0;
    w: number;
    h: number;
    constructor(w: number, h: number) {
      this.w = w;
      this.h = h;
    }
    width() { return this.w; }
    height() { return this.h; }
    dispose() { this.disposed++; }
  }
  const made = new Map<string, FakeSkImage>();
  const cache = E.createDecodeCache<FakeSkImage>(
    {
      decode: async (_asset, src) => {
        const [w, h] = src.split(":").slice(1).map(Number);
        const im = new FakeSkImage(w, h);
        made.set(src, im);
        return im;
      },
      release: (im) => im.dispose(),
    },
    { maxBytes: 20_000_000 },
  );
  const look1 = ["base:1024:1536", "hair:432:336"];
  const look2 = ["base2:1168:1348", "hair2:432:336"];
  const bytes = (s: string) => s.split(":").slice(1).map(Number).reduce((a, b) => a * b, 4);
  cache.pin(look1);
  for (const s of look1) assert.equal((await cache.get(s, { uri: s }, bytes(s))).width() * made.get(s)!.height() * 4, bytes(s));
  cache.pin(look2);
  for (const s of look2) await cache.get(s, { uri: s }, bytes(s));
  for (const s of look2) assert.equal(made.get(s)!.disposed, 0, "on screen: never disposed");
  await cache.get("big:1536:1536", { uri: "x" }, 1536 * 1536 * 4); // pushes the old look out
  assert.equal(made.get("base:1024:1536")!.disposed, 1);
  cache.clear();
  for (const im of made.values()) assert.equal(im.disposed, 1, "each SkImage disposed exactly once");
});

/* ───────────── V6 chest line (optional `chestY` of the bust view) ───────────── */

const withChest = (m: E.RasterManifest, chestY: number): E.RasterManifest => {
  const out = JSON.parse(JSON.stringify(m)) as E.RasterManifest;
  for (const mm of Object.values(out.masters)) mm.views.bust.chestY = chestY;
  return out;
};

test("chestY absent: frames and plans byte-identical to the engine before the chest line (pinned digests)", () => {
  // digests and frames computed with scripts/avatar/plan_digest.ts on the engine of bffa4b7 (before chestY)
  const pinned: [string, E.RasterManifest, string, number][] = [
    ["published", LEGACY, "2982ad32d19daf7f", 287],
    ["wide", WIDE, "fd1c099c89813665", 287],
    ["wide, uncropped", WIDE_NOCROP, "07676f616aa65758", 287],
    ["V5 legacy fixture", v5Legacy(), "7458a12f3b741f24", 432],
    ["V5 wide fixture", E.widenRasterManifest(v5Legacy()), "becd8409c2c1d9aa", 432],
    ["builds fixture", buildsManifest(), "39e13ce4f0063147", 287],
  ];
  for (const [name, m, digest, plans] of pinned) {
    const eng = E.createRasterEngine(m);
    assert.deepEqual(planDigest(E, eng), { digest, plans }, name);
    for (const g of ["m", "f"] as const) assert.equal(eng.RASTER_MASTERS[g].views.bust.chestY, undefined, `${name}: no chestY`);
  }
  const frames = (eng: ReturnType<typeof E.createRasterEngine>) => (["m", "f"] as const).flatMap((g) => (["face", "bust"] as const).map((v) => eng.rasterFrame(v, g)));
  assert.deepEqual(frames(legacy), ["266.2 158.0 509.6 637.0", "0 148.0 1024 1280", "215.5 113.0 616.0 770.0", "0 103.0 1024 1280"]);
  assert.deepEqual(frames(wide), ["522.2 158.0 509.6 637.0", "256 148.0 1024 1280", "471.5 113.0 616.0 770.0", "256 103.0 1024 1280"]);
});

test("chestY present: same width, 4:5 and x0; the bust frame ends on the chest line; plans unchanged", () => {
  assert.equal(E.BUST_CHEST_Y, 1300);
  const W6 = withChest(WIDE, E.BUST_CHEST_Y);
  const w6 = E.createRasterEngine(W6);
  for (const g of ["m", "f"] as const) {
    assert.equal(w6.RASTER_MASTERS[g].views.bust.chestY, 1300);
    const [x0, , w0, h0] = nums(wide.rasterFrame("bust", g));
    const [x1, y1, w1, h1] = nums(w6.rasterFrame("bust", g));
    assert.deepEqual([x1, w1, h1], [x0, w0, h0], "same x0, width and height");
    assert.equal(y1 + h1, 1300, "bottom edge on the chest line");
    assert.ok(y1 <= w6.RASTER_MASTERS[g].anchors.top[1], "face top inside the frame");
    assert.equal(w6.rasterFrame("face", g), wide.rasterFrame("face", g), "face framing untouched");
    assert.deepEqual(w6.rasterViewCrop("face", g), wide.rasterViewCrop("face", g));
  }
  // only the framing changes: every composed layer, render plan and loading plan stays the same
  for (const g of ["m", "f"] as const) {
    const d = E.DEFAULTS[g];
    for (const c of [d, E.masterLook(d, d)]) {
      assert.deepEqual(w6.composeRaster(c, d), wide.composeRaster(c, d));
      assert.deepEqual(w6.rasterPlan(c, d, "hair"), wide.rasterPlan(c, d, "hair"));
    }
  }
  // legacy 1024-wide canvas: the same rule (width = canvas)
  const l6 = E.createRasterEngine(withChest(LEGACY, 1300));
  assert.equal(l6.rasterFrame("bust", "m"), "0 20.0 1024 1280");
});

test("chestY that would cut the head: today's framing is kept", () => {
  for (const g of ["m", "f"] as const) {
    const top = wide.RASTER_MASTERS[g].anchors.top[1];
    // frame top exactly on the face top: still accepted
    assert.equal(nums(E.createRasterEngine(withChest(WIDE, top + 1280)).rasterFrame("bust", g))[1], top);
    // one px lower would cut the head: fallback to top − 55
    assert.equal(E.createRasterEngine(withChest(WIDE, top + 1281)).rasterFrame("bust", g), wide.rasterFrame("bust", g));
  }
  // widen keeps the chest line (moved by the origin's dy, 0 for the wide bust)
  assert.equal(E.widenRasterManifest(withChest(LEGACY, 1300)).masters.m.views.bust.chestY, 1300);
  assert.equal(E.widenRasterManifest(withChest(LEGACY, 1300), { origin: [256, 8] }).masters.m.views.bust.chestY, 1308);
});
