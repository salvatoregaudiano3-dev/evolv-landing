/**
 * V6 variant of v5_kit_check.ts: the same check on the V6 body images (wide busts 1536×1536 and full figures
 * 1024×2048, 8 builds per gender). Not a test of art quality, never a production manifest.
 *
 *   python3 -I scripts/avatar/v6_kit_measure.py <rgba dir> public/avatar/raster <tmp>/measure.json
 *   node --experimental-strip-types scripts/avatar/v6_kit_check.ts <tmp>/measure.json <tmp> [per-body]
 *   python3 -I scripts/avatar/v5_kit_composite.py <rgba dir> public/avatar/raster <tmp>
 *   python3 -I scripts/avatar/v6_kit_frame.py <rgba dir> <tmp>
 *
 * V6 differences: the bust view of the TEST manifest declares the chest line (`chestY` = BUST_CHEST_Y), so
 * rasterFrame("bust") ends there; the frames are written to report.json (`frames`) for v6_kit_frame.py.
 *
 * The TEST manifest is written to <tmp>/manifest.test.json only: the shipped manifest is widened in memory
 * (widenRasterManifest), each validation image is registered as a V5 body with status "ok", and the head layer is
 * the head rectangle of the shipped bust master (the V5 images carry that master head pixel for pixel).
 * Bust bodies get the identity head affine (contract: same head pixels at +256); full bodies get ONE affine per gender,
 * measured on the medium build, so the error on the other builds is a real measurement (with `per-body`: each full
 * body gets its own measured affine, as the pipeline should publish them).
 * Results: <tmp>/plans.json (every composed plan) and <tmp>/report.json (alignment, memory, switch timings).
 */
import fs from "node:fs";
import * as E from "../../src/avatar-engine/index.ts";
import type { Affine, AvatarConfig, Gender, RasterManifest, RasterView } from "../../src/avatar-engine/index.ts";

const [measurePath, outDir, mode] = process.argv.slice(2);
/** "per-body": each full body gets its own measured head affine (what the pipeline should publish) */
const PER_BODY = mode === "per-body";
if (!measurePath || !outDir) throw new Error("usage: v5_kit_check.ts <measure.json> <outDir>");
type M = { headRect: number[] } & Record<string, { dx?: number; dy?: number; affine?: number[]; box: number[]; size: number[] }>;
const measure = JSON.parse(fs.readFileSync(measurePath, "utf8")) as Record<Gender, M>;

const TEST = "/avatar/raster/v5-test";
const BUILD_IDS: Record<Gender, string[]> = {
  m: ["very-slim", "slim", "medium", "athletic", "muscular", "stocky", "full", "very-full"],
  f: ["very-slim", "slim", "medium", "athletic", "muscular", "curvy", "full", "very-full"],
};
const toneOf = (hex: string) => E.SKIN_TONES.find((t) => t.hex.toLowerCase() === hex.toLowerCase())?.id;

/* ───────────── TEST manifest (temp dir only) ───────────── */
const man: RasterManifest = E.widenRasterManifest(E.RASTER_MANIFEST);
for (const g of ["m", "f"] as Gender[]) {
  const d = E.DEFAULTS[g];
  const tone = toneOf(d.skin);
  const preset = E.presetOf(d)?.id;
  if (!tone || !preset) throw new Error(`${g}: defaults have no catalogue tone / preset`);
  const M = man.masters[g];
  const [hx, hy, hw, hh] = measure[g].headRect;
  M.heads = { [`${preset}~${tone}`]: { src: `${TEST}/${g}_head.png`, box: [hx, hy, hw, hh], preset, tone, status: "ok", anchors: M.views.bust.anchors } };
  M.views.bust.chestY = E.BUST_CHEST_Y;
  M.views.bust.bodies = Object.fromEntries(
    BUILD_IDS[g].map((b) => [`${b}~${tone}`, { build: b, tone, src: `${TEST}/${g}_wbust_${b}.png`, box: measure[g][`bust:${b}`].box, head: [1, 0, 0, 1, 0, 0], anchors: {}, status: "ok", depicts: { top: "tee" } }]),
  );
  const fullHead = measure[g]["full:medium"].affine as Affine;
  M.views.full = {
    src: `${TEST}/${g}_full_medium.png`,
    canvas: [1024, 2048],
    anchors: {},
    v5: true,
    bodies: Object.fromEntries(
      BUILD_IDS[g].map((b) => [`${b}~${tone}`, { build: b, tone, src: `${TEST}/${g}_full_${b}.png`, box: measure[g][`full:${b}`].box, head: PER_BODY ? (measure[g][`full:${b}`].affine as Affine) : fullHead, anchors: {}, status: "ok", depicts: { top: "tee" } }]),
    ),
  };
}
fs.writeFileSync(`${outDir}/manifest.test.json`, JSON.stringify(man, null, 1));
const eng = E.createRasterEngine(man);
const res = E.urlResolver();

/* ───────────── composition per build, view and look ───────────── */
const looks = (g: Gender): Record<string, Partial<AvatarConfig>> =>
  g === "m"
    ? { master: {}, slick: { hair: "slick" }, beard: { beard: "short" }, slickBeard: { hair: "slick", beard: "short" }, hoodie: { top: "hoodie" }, tank: { top: "tank" } }
    : { master: {}, tank: { top: "tank" } };
const plans: unknown[] = [];
const rows: Record<string, unknown>[] = [];
for (const g of ["m", "f"] as Gender[]) {
  for (const view of ["bust", "full"] as RasterView[]) {
    for (const b of BUILD_IDS[g]) {
      for (const [look, patch] of Object.entries(looks(g))) {
        const c = { ...E.DEFAULTS[g], ...patch, build: b } as AvatarConfig;
        const r = eng.composeRaster(c, E.DEFAULTS[g], view);
        const plan = E.rasterRenderPlan(r, "full", res, man);
        const head = r.layers.find((l) => l.id === "head");
        const hair = r.layers.filter((l) => E.isHeadGroupLayer(l.id) && l.id !== "head");
        rows.push({
          g, view, build: b, look, v5: r.v5?.active ?? false, body: r.v5?.body,
          layers: r.layers.map((l) => l.id), missing: r.missing.map((m) => `${m.key}:${m.value}`),
          headBounds: head ? E.rasterLayerBounds(head) : null,
          headGroup: hair.map((l) => ({ id: l.id, src: l.src, bounds: E.rasterLayerBounds(l), transform: l.transform })),
          decodedFull: plan.decodedBytes, decodedMd: E.rasterRenderPlan(r, "md", res, man).decodedBytes,
        });
        plans.push({ g, view, build: b, look, plan: { canvas: plan.canvas, layers: plan.layers.map((l) => ({ id: l.id, src: l.src, box: l.box, transform: l.transform })) } });
      }
    }
  }
}
fs.writeFileSync(`${outDir}/plans.json`, JSON.stringify(plans));

/* ───────────── build switching: plan time, decode cache, prefetch ───────────── */
const switchTimes: Record<string, number[]> = {};
const cacheRuns: Record<string, unknown> = {};
const prefetch: Record<string, unknown> = {};
const now = () => Number(process.hrtime.bigint()) / 1e3; // µs
for (const g of ["m", "f"] as Gender[]) {
  for (const view of ["bust", "full"] as RasterView[]) {
    const base = { ...E.DEFAULTS[g], ...(g === "m" ? { hair: "slick", beard: "short" } : {}) } as AvatarConfig;
    // cold: first plan after engine creation (fresh engine, no warm JIT for this path)
    const cold = E.createRasterEngine(man);
    let t = now();
    E.rasterRenderPlan(cold.composeRaster({ ...base, build: "medium" }, E.DEFAULTS[g], view), "full", res, man);
    const coldUs = now() - t;
    const ts: number[] = [];
    for (let rep = 0; rep < 50; rep++)
      for (const b of BUILD_IDS[g]) {
        t = now();
        E.rasterRenderPlan(eng.composeRaster({ ...base, build: b }, E.DEFAULTS[g], view), "full", res, man);
        ts.push(now() - t);
      }
    ts.sort((a, b) => a - b);
    switchTimes[`${g}:${view}`] = [Math.round(coldUs), Math.round(ts[Math.floor(ts.length / 2)]), Math.round(ts[Math.floor(ts.length * 0.95)]), Math.round(ts[ts.length - 1])];
    for (const device of ["low", "default"] as const) {
      for (const tier of ["full", "md"] as const) {
        const decoder = { decode: async () => ({}), release: () => {} };
        const cache = E.createDecodeCache(decoder, { device });
        const perLook: number[] = [];
        let newDecodes = 0;
        // two rounds through all 8 builds: the second round shows what the LRU kept
        const rounds: number[] = [];
        for (let round = 0; round < 2; round++) {
          const before = cache.stats().decodes;
          for (const b of BUILD_IDS[g]) {
            const plan = E.rasterRenderPlan(eng.composeRaster({ ...base, build: b }, E.DEFAULTS[g], view), tier, res, man);
            perLook.push(plan.decodedBytes);
            cache.pin(plan.layers.map((l) => l.src));
            for (const l of plan.layers) await cache.get(l.src, l.asset, l.decodedBytes);
          }
          newDecodes = cache.stats().decodes - before;
          rounds.push(newDecodes);
        }
        const st = cache.stats();
        cacheRuns[`${g}:${view}:${device}:${tier}`] = { lookMB: [Math.min(...perLook) / 1e6, Math.max(...perLook) / 1e6].map((x) => +x.toFixed(2)), peakMB: +(st.peakBytes / 1e6).toFixed(2), residentMB: +(st.bytes / 1e6).toFixed(2), entries: st.entries, evictions: st.evictions, decodesRound1: rounds[0], decodesRound2: rounds[1] };
      }
    }
    const c = { ...base, build: "medium" } as AvatarConfig;
    const n = eng.rasterNeighbours(c, E.DEFAULTS[g], "build", BUILD_IDS[g], 2, view);
    prefetch[`${g}:${view}`] = { neighbours: n, mdBytes: n.flat().map((s) => eng.rasterDecodedBytes(E.rasterTier(s, "md"))) };
  }
}

/* ───────────── alignment (plan geometry vs measured head in each image) ───────────── */
const align: Record<string, unknown>[] = [];
for (const r of rows.filter((x) => x.look === "master")) {
  const g = r.g as Gender;
  const m = measure[g][`${r.view}:${r.build}`];
  const hb = r.headBounds as number[] | null;
  if (!hb) {
    align.push({ g, view: r.view, build: r.build, error: "no head layer (V5 not active)" });
    continue;
  }
  // [x, y, w, h] (rasterLayerBounds). Measured head rect in the image: bust = headRect + (dx, dy); full = its own measured affine applied to headRect
  const [x, y, w, h] = measure[g].headRect;
  let meas: number[];
  if (r.view === "bust") meas = [x + m.dx!, y + m.dy!, w, h];
  else {
    const A = m.affine as Affine;
    const p0 = E.applyAffine(A, [x, y]);
    const p1 = E.applyAffine(A, [x + w, y + h]);
    meas = [p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]];
  }
  const err = hb.map((v, i) => Math.abs(v - meas[i]));
  align.push({ g, view: r.view, build: r.build, planHead: hb.map((v) => +v.toFixed(2)), measuredHead: meas.map((v) => +v.toFixed(2)), maxErrPx: +Math.max(...err).toFixed(2) });
}

const frames = Object.fromEntries((["m", "f"] as Gender[]).map((g) => [g, { bust: eng.rasterFrame("bust", g), face: eng.rasterFrame("face", g), bustWithoutChest: E.createRasterEngine(E.widenRasterManifest(E.RASTER_MANIFEST)).rasterFrame("bust", g) }]));
const report = { rows, align, switchTimes, cacheRuns, prefetch, frames };
fs.writeFileSync(`${outDir}/report.json`, JSON.stringify(report, null, 1));
const v5ok = rows.filter((r) => r.v5).length;
console.log(`plans: ${rows.length} (V5 active ${v5ok})`);
console.log("frames:", JSON.stringify(frames));
console.log("alignment max error px:", align.map((a) => `${a.g}/${a.view}/${a.build}=${a.maxErrPx ?? a.error}`).join(" "));
console.log("switch µs [cold, p50, p95, max]:", JSON.stringify(switchTimes));
console.log("cache:", JSON.stringify(cacheRuns, null, 0));
console.log("missing by look:", JSON.stringify([...new Set(rows.map((r) => `${r.g}/${r.view}/${r.look}: ${(r.missing as string[]).join(",") || "-"} layers=${(r.layers as string[]).join("+")}`))]));
