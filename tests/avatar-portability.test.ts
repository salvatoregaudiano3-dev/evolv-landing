/**
 * Portability of src/avatar-engine (web → React Native): no DOM / browser / Node globals at import or run time,
 * no non-relative imports, and the renderer-agnostic plans (render-plan.ts) match the engine's own SVG output.
 *
 * Engine modules are imported DYNAMICALLY, after the global traps below are installed: static imports would be
 * evaluated before the traps exist. node --test runs each file in its own process, so the traps stay local.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/* ───────────── traps: record any touch of a browser global ───────────── */

const BROWSER_GLOBALS = [
  "window",
  "document",
  "self",
  "localStorage",
  "sessionStorage",
  "navigator",
  "location",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "matchMedia",
  "performance",
  "fetch",
  "XMLHttpRequest",
  "Image",
  "HTMLImageElement",
  "IntersectionObserver",
  "createImageBitmap",
  "OffscreenCanvas",
] as const;
const touched = new Set<string>();
const saved = new Map<string, PropertyDescriptor | undefined>();
for (const name of BROWSER_GLOBALS) {
  saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, {
    configurable: true,
    get() {
      touched.add(name);
      return undefined;
    },
    set() {
      touched.add(name);
    },
  });
}
const restoreGlobals = () => {
  for (const [name, d] of saved) {
    if (d) Object.defineProperty(globalThis, name, d);
    else delete (globalThis as Record<string, unknown>)[name];
  }
};

const ENGINE_DIR = path.join(import.meta.dirname, "..", "src", "avatar-engine");
async function engineFiles(dir = ENGINE_DIR): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await engineFiles(p)));
    else if (e.name.endsWith(".ts")) out.push(p);
  }
  return out.sort();
}

type Engine = typeof import("../src/avatar-engine/index.ts");
let engine: Engine;

test("isolation: every engine module imports and runs with no browser global touched", async () => {
  const files = await engineFiles();
  assert.ok(files.length >= 15, `found ${files.length} engine files`);
  for (const f of files) await import(f);
  engine = await import("../src/avatar-engine/index.ts");
  const e = engine;
  const resolver = e.urlResolver("");
  for (const g of ["m", "f"] as const) {
    const c = e.DEFAULTS[g];
    const m = e.compose(c);
    e.compose(c, { lod: "low" });
    e.toSvgString(c, e.frame("full", g), { idPrefix: "p" });
    e.rigTransforms(m, e.samplePose(1.3, e.CLIPS[0].channels!));
    e.vectorPlan(m);
    e.rigMatrices(m, e.samplePose(2.1, e.CLIPS[0].channels!));
    const r = e.composeRaster(c, e.DEFAULTS[g]);
    e.rasterRenderPlan(r, "md", resolver);
    e.rasterRenderPlan(r, "full", resolver);
    e.rasterPlan(c, e.DEFAULTS[g], "top");
    e.randomize(g, e.manualClock(0.5).now);
    e.fromJSON(e.toJSON(c));
  }
  const cache = e.createDecodeCache({ decode: async () => 1 }, { maxBytes: 10 });
  await cache.get("a", { uri: "a" }, 4);
  e.manifestFingerprint();
  restoreGlobals();
  assert.deepEqual([...touched], [], `engine touched browser globals: ${[...touched].join(", ")}`);
});

/* ───────────── static checks ───────────── */

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

test("isolation: engine sources use only relative .ts imports and no platform identifiers", async () => {
  const forbidden = /\b(window|document|localStorage|sessionStorage|navigator|requestAnimationFrame|requestIdleCallback|performance|fetch|XMLHttpRequest|HTMLImageElement|HTMLCanvasElement|process|Buffer|require|__dirname|__filename|setTimeout|setInterval|globalThis)\b/;
  for (const f of await engineFiles()) {
    const rel = path.relative(ENGINE_DIR, f);
    const code = stripComments(await readFile(f, "utf8"));
    for (const m of code.matchAll(/\b(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']/g)) {
      const spec = m[1] ?? m[2];
      assert.match(spec, /^\.\.?\/.*\.ts$/, `${rel}: non-relative or extensionless import "${spec}"`);
    }
    assert.doesNotMatch(code, /["']use client["']|["']use server["']/, `${rel}: React directive`);
    const hit = code.match(forbidden);
    assert.equal(hit, null, `${rel}: platform identifier "${hit?.[1]}"`);
  }
});

test("isolation: index re-exports every type of types.ts by name (no `export type *` for older Babel)", async () => {
  const types = await readFile(path.join(ENGINE_DIR, "types.ts"), "utf8");
  const index = await readFile(path.join(ENGINE_DIR, "index.ts"), "utf8");
  const listed = index.match(/export type \{([^}]*)\} from "\.\/types\.ts"/)?.[1].split(",").map((s) => s.trim()) ?? [];
  for (const [, name] of types.matchAll(/^export type (\w+)/gm)) assert.ok(listed.includes(name), `index.ts must re-export type ${name}`);
  assert.doesNotMatch(index, /export type \*/);
});

/* ───────────── rig matrices = rigTransforms ───────────── */

type M = readonly number[];
function parseSvgTransform(s: string): M {
  const e = engine;
  let m: M = e.IDENTITY;
  for (const [, fn, args] of s.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const a = args.trim().split(/[\s,]+/).map(Number);
    const t =
      fn === "translate"
        ? e.translate(a[0], a[1] ?? 0)
        : fn === "scale"
          ? e.scale(a[0], a[1] ?? a[0])
          : fn === "rotate"
            ? e.about(a[1] ?? 0, a[2] ?? 0, e.rotate(a[0]))
            : assert.fail(`unexpected transform ${fn}`);
    m = e.multiply(m as never, t);
  }
  return m;
}

test("rigMatrices: numerically equal to the SVG rigTransforms for every rig, gender and pose", () => {
  const e = engine;
  const idle = e.CLIPS.find((c) => c.id === "idle")!.channels!;
  for (const g of ["m", "f"] as const) {
    const m = e.compose(e.DEFAULTS[g]);
    for (const t of [0, 0.7, 1.9, 3.3, 12.05]) {
      const pose = e.samplePose(t, idle);
      const svg = e.rigTransforms(m, pose);
      // rigTransforms prints the pose rounded (2–4 decimals): feed the same rounded pose to the numeric version
      const r = (v: number, d: number) => +v.toFixed(d);
      const rounded = { breathY: r(pose.breathY, 2), breathScale: r(pose.breathScale, 4), headRot: r(pose.headRot, 2), headDX: r(pose.headDX, 2), headDY: r(pose.headDY, 2), lid: r(pose.lid, 3) };
      const num = e.rigMatrices(m, rounded);
      for (const rig of ["root", "upper", "head", "lidL", "lidR"] as const) {
        const ref = parseSvgTransform(svg[rig]);
        for (const pt of [[500, 452], [0, 0], [1000, 2000], [430, 318]] as [number, number][]) {
          const [x1, y1] = e.applyMat(ref as never, pt);
          const [x2, y2] = e.applyMat(num[rig], pt);
          assert.ok(Math.abs(x1 - x2) < 1e-6 && Math.abs(y1 - y2) < 1e-6, `${g} t=${t} ${rig} ${pt}: ${x1},${y1} vs ${x2},${y2}`);
        }
      }
    }
  }
});

test("matrices: Skia 3×3 layout, fitViewBox centres like xMidYMid meet", () => {
  const e = engine;
  assert.deepEqual(e.toMatrix3([1, 2, 3, 4, 5, 6]), [1, 3, 5, 2, 4, 6, 0, 0, 1]);
  const vb = e.parseViewBox(e.frame("bust", "m"));
  const fit = e.fitViewBox(vb, 400, 500);
  const [x0, y0] = e.applyMat(fit, [vb.x, vb.y]);
  const [x1, y1] = e.applyMat(fit, [vb.x + vb.w, vb.y + vb.h]);
  assert.ok(x0 >= -1e-9 && y0 >= -1e-9 && x1 <= 400 + 1e-9 && y1 <= 500 + 1e-9);
  assert.ok(Math.abs(x0 + x1 - 400) < 1e-6 && Math.abs(y0 + y1 - 500) < 1e-6, "centred");
  assert.throws(() => e.parseViewBox("0 0 -1 5"));
});

/* ───────────── vector plan ───────────── */

test("vectorPlan: same layers, paths, clips and gradients as the SVG serialisation", () => {
  const e = engine;
  for (const g of ["m", "f"] as const) {
    for (const c of [e.DEFAULTS[g], e.randomize(g, e.manualClock(0.37).now)]) {
      const m = e.compose(c);
      const plan = e.vectorPlan(m);
      assert.equal(plan.kind, "vector");
      assert.equal(plan.contract, e.CONTRACT_VERSION);
      assert.deepEqual(
        plan.layers.map((l) => l.id),
        m.layers.filter((l) => l.shapes.length).map((l) => l.id),
      );
      const paths = plan.layers.flatMap((l) => l.runs.flatMap((r) => r.paths));
      assert.equal(paths.length, m.layers.reduce((n, l) => n + l.shapes.length, 0));
      for (const p of paths) {
        for (const i of [p.fill, p.stroke]) if (i !== undefined) assert.ok(i >= 0 && i < plan.paints.length);
        assert.ok(p.fill !== undefined || p.stroke !== undefined, "a path paints something");
        assert.ok(p.opacity > 0 && p.opacity <= 1 && p.strokeWidth > 0);
      }
      for (const r of plan.layers.flatMap((l) => l.runs)) if (r.clip) assert.ok(plan.clips[r.clip], `clip ${r.clip}`);
      // paints are deduplicated exactly like the SVG gradient defs
      const svg = e.toSvgString(c, e.frame("full", g));
      const gradDefs = (svg.match(/<(linear|radial)Gradient /g) ?? []).length;
      assert.equal(plan.paints.filter((p) => p.kind !== "solid").length, gradDefs);
      const svgPaths = (svg.match(/<path /g) ?? []).length - Object.keys(m.clips).length;
      assert.equal(paths.length, svgPaths);
      const clipGroups = (svg.match(/clip-path="url/g) ?? []).length;
      assert.equal(plan.layers.flatMap((l) => l.runs).filter((r) => r.clip).length, clipGroups);
      assert.equal(JSON.stringify(plan).includes("NaN"), false);
    }
  }
});

test("vectorPlan: paints are normalised (rgba stops, elliptical radial matrix)", () => {
  const e = engine;
  const solid = e.planPaint("#C99270");
  assert.deepEqual(solid, { kind: "solid", color: "#C99270" });
  const rad = e.planPaint({ t: "rad", cx: 10, cy: 100, r: 40, sy: 0.5, stops: [[0, "#ff0000", 0.5], [1, "#000000", 0]] });
  assert.equal(rad.kind, "radial");
  if (rad.kind !== "radial") return;
  assert.equal(rad.stops[0].rgba, "rgba(255, 0, 0, 0.5)");
  // the centre stays put, a point 40 below the centre is drawn 20 below (sy = 0.5)
  assert.deepEqual(e.applyMat(rad.matrix, [10, 100]), [10, 100]);
  assert.deepEqual(e.applyMat(rad.matrix, [10, 140]), [10, 120]);
  const circ = e.planPaint({ t: "rad", cx: 0, cy: 5, r: 1, stops: [] });
  assert.deepEqual(circ.kind === "radial" && circ.matrix, e.IDENTITY);
});

/* ───────────── raster plan, resolvers, budget ───────────── */

test("rasterRenderPlan: tiered srcs through the resolver, boxes from the engine, decoded bytes per tier", () => {
  const e = engine;
  const c = { ...e.DEFAULTS.m, top: "tank" };
  const r = e.composeRaster(c, e.DEFAULTS.m);
  const full = e.rasterRenderPlan(r, "full", e.urlResolver("https://cdn.example/v1/"));
  const md = e.rasterRenderPlan(r, "md", e.urlResolver());
  assert.equal(full.layers.length, r.layers.length);
  full.layers.forEach((l, i) => {
    assert.equal(l.src, r.layers[i].src);
    assert.deepEqual(l.asset, { uri: "https://cdn.example/v1" + r.layers[i].src });
    assert.deepEqual(l.box, { x: r.layers[i].x, y: r.layers[i].y, w: r.layers[i].w, h: r.layers[i].h });
    assert.equal(l.rig, r.layers[i].rig);
  });
  for (const l of md.layers) assert.match(l.src, /\/md\/[^/]+$/);
  const [fw, fh] = e.RASTER_MANIFEST.tiers.full;
  const [mw, mh] = e.RASTER_MANIFEST.tiers.md;
  assert.equal(e.tierScale("md"), mw / fw);
  // full-canvas layers today: each costs exactly one tier canvas once decoded
  const fullCanvas = (l: { box: { w: number; h: number } }) => l.box.w === fw && l.box.h === fh;
  for (const l of full.layers.filter(fullCanvas)) assert.equal(l.decodedBytes, fw * fh * 4);
  for (const l of md.layers.filter(fullCanvas)) assert.equal(l.decodedBytes, mw * mh * 4);
  assert.equal(full.decodedBytes, full.layers.reduce((s, l) => s + l.decodedBytes, 0));
  assert.ok(md.decodedBytes < full.decodedBytes);
  // a cropped box costs proportionally less (ready for per-layer crop boxes in the manifest)
  assert.equal(e.decodedBytes({ w: 400, h: 300 }, "md"), Math.round(400 * 0.75) * Math.round(300 * 0.75) * 4);
});

test("resolvers: bundled map first, CDN fallback; unknown src fails loudly", () => {
  const e = engine;
  const r = e.composeRaster(e.DEFAULTS.f, e.DEFAULTS.f);
  const base = e.rasterTier(e.RASTER_MASTERS.f.src, "md");
  const bundled = e.mapResolver({ [base]: 42 });
  assert.deepEqual(bundled.resolve(base), { module: 42 });
  assert.equal(bundled.resolve("/nope.webp"), undefined);
  assert.throws(() => e.rasterRenderPlan({ ...r, layers: [...r.layers, { ...r.layers[0], src: "/nope.webp" }] }, "md", bundled), /no asset/);
  const both = e.chainResolvers(bundled, e.urlResolver("https://cdn.example"));
  assert.deepEqual(both.resolve(base), { module: 42 });
  assert.deepEqual(both.resolve("/x.webp"), { uri: "https://cdn.example/x.webp" });
});

/* ───────────── decode cache ───────────── */

test("decode cache: LRU by bytes and entries, pinned layers survive, failures not cached, release called once", async () => {
  const e = engine;
  const released: string[] = [];
  let decodes = 0;
  const decoder = {
    decode: async (_a: unknown, src: string) => {
      decodes++;
      if (src === "bad") throw new Error("corrupt");
      return src.toUpperCase();
    },
    release: (img: string) => void released.push(img),
  };
  const cache = e.createDecodeCache(decoder, { maxBytes: 10, maxEntries: 3 });
  const asset = { uri: "x" };
  assert.equal(await cache.get("a", asset, 4), "A");
  await Promise.all([cache.get("b", asset, 4), cache.get("b", asset, 4)]);
  assert.equal(decodes, 2, "concurrent gets share one decode");
  cache.pin(["a"]);
  await cache.get("c", asset, 4); // 12 bytes > 10: evict LRU not pinned → b
  assert.deepEqual(released, ["B"]);
  assert.ok(cache.has("a") && !cache.has("b") && cache.has("c"));
  await assert.rejects(cache.get("bad", asset, 1), /corrupt/);
  assert.equal(cache.has("bad"), false);
  assert.equal(cache.stats().bytes, 8);
  // evicted while decoding: the image is released when it arrives, not leaked
  cache.pin([]);
  const p = cache.get("d", asset, 9);
  assert.equal(cache.has("a"), false);
  cache.clear();
  await p;
  assert.ok(released.includes("D"));
  assert.equal(new Set(released).size, released.length, "no double release");
  assert.equal(cache.stats().entries, 0);
  assert.equal(cache.stats().bytes, 0);
});

/* ───────────── animation, codec, sync ───────────── */

test("animation contracts: clip sampler = samplePose, planned clip and reduced motion rest", () => {
  const e = engine;
  const clock = e.manualClock();
  const idle = e.clipSampler("idle");
  clock.advance(2.5);
  assert.deepEqual(idle(clock.now()), e.samplePose(2.5, e.CLIPS.find((c) => c.id === "idle")!.channels!));
  assert.deepEqual(e.clipSampler("walk")(3), e.REST);
  assert.deepEqual(e.clipSampler("idle", { reducedMotion: true })(3), e.REST);
  let ms = 1000;
  const c2 = e.msClock(() => ms);
  ms += 1500;
  assert.equal(c2.now(), 1.5);
  const canvas = e.RASTER_MASTERS.m.canvas;
  const rest = e.rasterRigMatrices(canvas, e.REST);
  assert.deepEqual(e.applyMat(rest.upper, [100, 200]), [100, 200]);
  const breath = e.rasterRigMatrices(canvas, { ...e.REST, breathScale: 1.006 });
  assert.deepEqual(e.applyMat(breath.upper, [512, canvas.h]), [512, canvas.h], "pivot at the bottom centre");
  assert.ok(e.applyMat(breath.upper, [512, 0])[1] < 0, "top moves up");
});

test("codec and sync: lossless round-trip, stable manifest fingerprint", () => {
  const e = engine;
  for (const g of ["m", "f"] as const) assert.deepEqual(e.roundTrip(e.DEFAULTS[g]), e.DEFAULTS[g]);
  const bad = e.avatarCodec.decode("{");
  assert.ok("error" in bad);
  const doc = JSON.parse(e.avatarCodec.encode(e.DEFAULTS.m)) as import("../src/avatar-engine/index.ts").AvatarDocument;
  assert.equal(doc.schema, e.SCHEMA);
  const fp = e.manifestFingerprint();
  assert.match(fp, /^[0-9a-f]{8}$/);
  assert.equal(e.manifestFingerprint(), fp);
  assert.notEqual(e.manifestFingerprint({ ...e.RASTER_MANIFEST, version: e.RASTER_MANIFEST.version + 1 }), fp);
});
