/**
 * Adapter v04 (raster manifest v3) behind the port. Destination: `packages/avatar-engine/tests/adapter-v04.test.ts`.
 *
 * 1. The generic conformance suite on the vendored engine, with the on-disk and resolver checks.
 * 2. What is specific to this snapshot: cropped boxes, real file sizes per tier, tiers, views, clips.
 * 3. The paths the vendored manifest does not exercise yet (split per gender, full-figure masters, eyes-closed
 *    overlays, `vector: false`), on synthetic manifests derived from the real one (test data only: those files
 *    do not exist, so the on-disk check is skipped for them). The conformance suite runs on them too.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { AvatarGender } from "@evolv/contracts";
import { createAvatarEngineV04 } from "../src/adapter-v04";
import { editorExtension } from "../src/editor-port";
import type { AssetResolver } from "../src/port";
import SOURCE from "../vendor/SOURCE.json";
import * as engine from "../vendor/src/avatar-engine/index.ts";
import { runAvatarEngineConformance } from "./conformance";

const PKG = fileURLToPath(new URL("..", import.meta.url));
const byFile: AssetResolver<string> = (_key, asset) => asset.file;
const port = createAvatarEngineV04({ assets: byFile });
const assetPath = (file: string) => join(PKG, port.info.assetRoot, file);

runAvatarEngineConformance(port, {
  name: "vendored engine v04 (manifest v3)",
  create: (assets) => createAvatarEngineV04({ assets }),
  fileExists: (file) => existsSync(assetPath(file)),
});

/** Pixel size of a WebP file, read from its header (VP8, VP8L or VP8X). */
function webpSize(file: string): [number, number] {
  const b = readFileSync(file);
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WEBP") throw new Error(`${file}: not a WebP file`);
  const chunk = b.toString("ascii", 12, 16);
  if (chunk === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (chunk === "VP8L") {
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (chunk === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  throw new Error(`${file}: unknown WebP chunk ${chunk}`);
}

const walk = (dir: string, base = dir): string[] =>
  readdirSync(dir)
    .sort()
    .flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n), base) : [join(dir, n).slice(base.length + 1)]));

describe("adapter v04 — this engine version", () => {
  it("reports provenance and capabilities", () => {
    expect(port.info.adapter).toBe("v04");
    expect(port.info.engine).toEqual({ repo: SOURCE.repo, ref: SOURCE.ref, commit: SOURCE.commit, date: SOURCE.date });
    expect(port.info.capabilities).toMatchObject({
      illustratedViews: ["face", "bust"],
      vectorSvg: true,
      croppedLayers: true,
      lazyManifest: false,
      tiers: [
        { id: "md", scale: 0.75 },
        { id: "full", scale: 1 },
      ],
    });
    expect(port.info.capabilities.layerOrder).toEqual(["base", ...engine.LAYER_ORDER]);
    expect(port.views()).toMatchObject([{ view: "face", availability: "illustrated" }, { view: "bust", availability: "illustrated" }, { view: "full", availability: "vector" }]);
  });

  it("every listed asset has the pixel size of the real file (WebP header), and every raster image is listed", () => {
    const listed = port.assets.list();
    for (const a of listed) expect(webpSize(assetPath(a.file)), a.file).toEqual([a.width, a.height]);
    const images = walk(join(PKG, port.info.assetRoot)).filter((f) => /\.(webp|png|jpg)$/.test(f));
    expect(listed.map((a) => a.file).sort()).toEqual(images.sort());
  });

  it("parts are drawn at their cropped box, and the plan matches the engine's own composition", () => {
    const c = { ...port.defaults("m"), hair: "slick", beard: "short", top: "hoodie" };
    for (const [ratio, tier] of [
      [3, "full"],
      [1, "md"],
    ] as const) {
      const plan = port.resolveLayers(c, "bust", ratio);
      if (plan.status !== "ok") throw new Error(plan.reason);
      expect(plan.tier.id).toBe(tier);
      const expected = engine.composeRaster(port.illustratedLook(c), engine.DEFAULTS.m);
      expect(plan.layers.map((l) => [l.id, l.x, l.y, l.w, l.h, l.source])).toEqual(expected.layers.map((l) => [l.id, l.x, l.y, l.w, l.h, engine.rasterTier(l.src, tier).replace("/avatar/raster/", "")]));
      const parts = plan.layers.filter((l) => l.id !== "base");
      expect(parts.length).toBe(3);
      // canvas from the plan (1024 × 1536 legacy bust, 1536 × 1536 wide bust): never a constant
      for (const l of parts) expect(l.w * l.h).toBeLessThan(plan.canvas.w * plan.canvas.h);
    }
  });

  it("decodes less memory than full-canvas layers would (what v03 assumed)", () => {
    const bytes = (p: ReturnType<typeof port.resolveLayers>) => (p.status === "ok" ? p.layers.reduce((s, l) => s + l.pixelWidth * l.pixelHeight * 4, 0) : Number.NaN);
    const c = { ...port.defaults("m"), hair: "slick", beard: "short", top: "hoodie" };
    const plan = port.resolveLayers(c, "bust", 3);
    if (plan.status !== "ok") throw new Error(plan.reason);
    expect(bytes(plan)).toBeLessThan(plan.layers.length * plan.canvas.w * plan.canvas.h * 4);
    // the engine's own per-file budget agrees with the port's pixel sizes
    expect(bytes(plan)).toBe(plan.layers.reduce((s, l) => s + engine.rasterDecodedBytes(`/avatar/raster/${l.source}`), 0));
  });

  it("the blink overlay is not shipped yet: the illustrated blink clip says what it needs", () => {
    const clips = Object.fromEntries(port.clips().map((c) => [c.id, c]));
    expect(clips.breathing).toMatchObject({ illustrated: "ready", vector: "ready" });
    expect(clips.blink).toMatchObject({ illustrated: "planned", vector: "ready" });
    expect(clips.blink?.needs).toMatch(/Eyes-closed overlay art/);
    expect(port.overlays(port.defaults("m"), "bust", 3)).toEqual({});
  });
});

/* ───────────── synthetic manifests (test data) ───────────── */

type Manifest = engine.RasterManifest;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const G: AvatarGender[] = ["m", "f"];

/** The vendored manifest plus full-figure masters (both bases), full-view copies of every part but `skip`, and blinks. */
function withFullAndBlinks(skip?: string): Manifest {
  const m = clone(engine.RASTER_MANIFEST);
  for (const g of G) {
    const master = m.masters[g];
    if (!master) throw new Error("no master");
    const bust = master.views.bust;
    if (!bust) throw new Error("no bust");
    master.views.full = {
      src: `/avatar/raster/${g}/full_base.webp`,
      canvas: [1024, 2048],
      anchors: { ...bust.anchors, top: [512, 100], ground: [512, 1980], shoulderL: [380, 700], shoulderR: [644, 700], waist: [512, 1100], wristL: [300, 1200], wristR: [724, 1200], kneeL: [460, 1550], kneeR: [564, 1550], ankleL: [470, 1900], ankleR: [554, 1900] },
    };
  }
  const full = m.parts
    .filter((p) => `${p.gender}:${p.key}:${p.value}` !== skip)
    .map((p) => ({ ...p, view: "full", src: p.src.replace(/\/([^/]+)$/, "/full_$1"), ...(p.base ? { base: p.base.replace(/\/([^/]+)$/, "/full_$1") } : {}) }));
  m.parts.push(...full);
  m.blinks = G.flatMap((g) => (["bust", "full"] as const).map((view) => ({ gender: g, view, layer: "eyesClosed", src: `/avatar/raster/${g}/blink_${view}.webp`, box: [400, 400, 240, 80], qa: { status: "ok", failures: [] } })));
  return m;
}

/** Same data, split per gender: the inline manifest keeps the masters only. */
function split(m: Manifest): { manifest: Manifest; files: Record<string, unknown> } {
  const files: Record<string, unknown> = {};
  for (const g of G) files[`${g}/manifest.json`] = { version: m.version, gender: g, parts: m.parts.filter((p) => p.gender === g), blinks: (m.blinks ?? []).filter((b) => b.gender === g), thumbs: m.thumbs[g] ?? {} };
  return { manifest: { ...m, parts: [], blinks: [], thumbs: {}, split: { m: "/avatar/raster/m/manifest.json", f: "/avatar/raster/f/manifest.json" } }, files };
}

const full = withFullAndBlinks();
runAvatarEngineConformance(createAvatarEngineV04({ assets: byFile, manifest: full }), { name: "v04 on a synthetic manifest: full figure + blinks", create: (assets) => createAvatarEngineV04({ assets, manifest: full }) });

const sp = split(full);
const loadManifest = (file: string) => (file in sp.files ? Promise.resolve(clone(sp.files[file])) : Promise.reject(new Error(`no ${file}`)));
runAvatarEngineConformance(createAvatarEngineV04({ assets: byFile, manifest: sp.manifest, loadManifest }), {
  name: "v04 on a synthetic manifest: split per gender",
  create: (assets) => createAvatarEngineV04({ assets, manifest: sp.manifest, loadManifest }),
});

runAvatarEngineConformance(createAvatarEngineV04({ assets: byFile, vector: false }), { name: "v04 without the vector prototype", create: (assets) => createAvatarEngineV04({ assets, vector: false }) });

describe("adapter v04 — paths the vendored manifest does not exercise yet (synthetic data)", () => {
  it("a full-figure master for both bases makes the full view illustrated, on its own canvas", () => {
    const p = createAvatarEngineV04({ assets: byFile, manifest: full });
    expect(p.info.capabilities.illustratedViews).toEqual(["face", "bust", "full"]);
    const plan = p.resolveLayers({ ...p.defaults("m"), hair: "slick" }, "full", 3, { stageWidth: 480 });
    if (plan.status !== "ok") throw new Error(plan.reason);
    expect(plan.canvas).toEqual({ w: 1024, h: 2048 });
    expect(plan.layers[0]).toMatchObject({ id: "base", source: "m/full_base.webp", x: 0, y: 0, w: 1024, h: 2048, pixelWidth: 1024, pixelHeight: 2048 });
    expect(plan.layers.map((l) => l.source)).toContain("m/full_hair_slick.webp");
    expect(p.frame("full", "f")?.canvas).toEqual({ w: 1024, h: 2048 });
  });

  it("an option with bust art but no full-figure art is not illustrated once the full view is", () => {
    const p = createAvatarEngineV04({ assets: byFile, manifest: withFullAndBlinks("m:hair:slick") });
    expect(p.availability("m", "hair", "slick")).toBe("vector");
    expect(p.availability("m", "hair", "crop")).toBe("illustrated");
    const plan = p.resolveLayers({ ...p.defaults("m"), hair: "slick" }, "bust", 3);
    expect(plan.notIllustrated).toContainEqual({ slot: "hair", value: "slick", reason: "no-art" });
  });

  it("a full-figure master for one base only keeps the full view out of the illustrated views", () => {
    const m = withFullAndBlinks();
    delete m.masters.f?.views.full;
    const p = createAvatarEngineV04({ assets: byFile, manifest: m });
    expect(p.info.capabilities.illustratedViews).toEqual(["face", "bust"]);
    expect(p.views().find((v) => v.view === "full")?.needs).toMatch(/for: f\./);
  });

  it("eyes-closed overlays: exposed by overlays(), listed as assets, and the clip says the port lacks a field", () => {
    const p = createAvatarEngineV04({ assets: byFile, manifest: full });
    const o = p.overlays(p.defaults("f"), "bust", 1);
    expect(o.blink).toMatchObject({ id: "eyesClosed", rig: "head", x: 400, y: 400, w: 240, h: 80, source: "f/md/blink_bust.webp", pixelWidth: 180, pixelHeight: 60 });
    expect(p.assets.list().map((a) => a.file)).toContain("m/blink_full.webp");
    const blink = p.clips().find((c) => c.id === "blink");
    expect(blink).toMatchObject({ illustrated: "planned", vector: "ready" });
    expect(blink?.needs).toMatch(/port v1 has no field/);
  });

  it("split manifest: lazy, loaded per gender through loadManifest, and refused before ready()", async () => {
    const seen: string[] = [];
    const p = createAvatarEngineV04({ assets: byFile, manifest: sp.manifest, loadManifest: (file, g) => (seen.push(`${g}:${file}`), loadManifest(file)) });
    expect(p.info.capabilities.lazyManifest).toBe(true);
    expect(() => p.catalog("m")).toThrow(/ready\("m"\)/);
    const before = p.assets.list().length;
    await p.ready("m");
    await p.ready("m");
    expect(seen).toEqual(["m:m/manifest.json"]);
    expect(p.catalog("m").length).toBeGreaterThan(0);
    expect(() => p.resolveLayers(p.defaults("f"), "bust", 2)).toThrow(/ready\("f"\)/);
    await p.ready();
    expect(seen).toEqual(["m:m/manifest.json", "f:f/manifest.json"]);
    const inline = createAvatarEngineV04({ assets: byFile, manifest: full });
    expect(p.catalog("f")).toEqual(inline.catalog("f"));
    expect(p.assets.list()).toEqual(inline.assets.list());
    expect(before).toBeLessThan(p.assets.list().length);
  });

  it("split manifest without a loader: ready() rejects with a readable reason; a failed load can be retried", async () => {
    await expect(createAvatarEngineV04({ assets: byFile, manifest: sp.manifest }).ready("m")).rejects.toThrow(/no loadManifest/);
    let calls = 0;
    const flaky = createAvatarEngineV04({ assets: byFile, manifest: sp.manifest, loadManifest: (file) => (++calls === 1 ? Promise.reject(new Error("offline")) : loadManifest(file)) });
    await expect(flaky.ready("m")).rejects.toThrow(/offline/);
    await expect(flaky.ready("m")).resolves.toBeUndefined();
  });

  it("vector: false — values without raster art are planned, and no vector renderer is exposed", () => {
    const p = createAvatarEngineV04({ assets: byFile, vector: false });
    expect(p.vector).toBeUndefined();
    expect(p.info.capabilities.vectorSvg).toBe(false);
    expect(p.availability("m", "hair", "buzz")).toBe("planned");
    expect(p.availability("m", "hair", "slick")).toBe("illustrated");
    expect(p.views().find((v) => v.view === "full")?.availability).toBe("planned");
    expect(p.clips().find((c) => c.id === "breathing")).toMatchObject({ illustrated: "ready", vector: "planned" });
  });
});

describe("adapter v04 — editor extension (editor-port.ts) and derived colour layers", () => {
  const ed = editorExtension(port);
  it("is offered by this adapter, and the guard refuses an engine without it", () => {
    expect(ed).toBeDefined();
    const { editor: _e, applyOption: _a, colours: _c, ...bare } = port;
    void _e;
    void _a;
    void _c;
    expect(editorExtension(bare as typeof port)).toBeUndefined();
  });
  it("published derived eye colours are illustrated options drawn by resolveLayers (iris layer, real file)", () => {
    for (const g of ["m", "f"] as AvatarGender[]) {
      const derived = (engine.RASTER_MANIFEST.derived ?? []).filter((d) => d.gender === g && d.slot === "eyeColor");
      expect(derived.length).toBe(7);
      for (const d of derived) {
        expect(port.availability(g, "eyeColor", d.value.toUpperCase())).toBe("illustrated");
        const plan = port.resolveLayers({ ...port.illustratedLook(port.defaults(g)), eyeColor: d.value.toUpperCase() }, "face", 3);
        expect(plan.status).toBe("ok");
        if (plan.status !== "ok") continue;
        const eyes = plan.layers.find((l) => l.id === "eyes");
        expect(eyes?.source).toMatch(new RegExp(`${g}/(md/)?eye_${d.id}\\.webp$`));
        expect(existsSync(assetPath(eyes?.source as string))).toBe(true);
      }
    }
  });
  it("editor model: working options change the plan, planned ones carry what they need and are never selectable", () => {
    for (const g of ["m", "f"] as AvatarGender[]) {
      const base = port.illustratedLook(port.defaults(g));
      const m = ed!.editor(base, "bust");
      expect(m.views.find((v) => v.view === "full")?.available).toBe(false);
      const eye = m.sections.flatMap((s) => s.slots).find((s) => s.id === "eyeColor");
      expect(eye?.working.length).toBe(8);
      expect(eye?.region.w).toBeGreaterThan(0);
      const sig = (c: typeof base) => {
        const p = port.resolveLayers(c, "bust", 3);
        return p.status === "ok" ? p.layers.map((l) => `${l.id}:${l.key}`).join() : p.status;
      };
      for (const s of m.sections)
        for (const sl of s.slots) {
          for (const o of sl.planned) {
            expect(o.selectable).toBe(false);
            expect(o.requires.length + (o.reason ? 1 : 0)).toBeGreaterThan(0);
          }
          if (sl.kind === "multi") continue;
          const sigs = new Set(sl.working.map((o) => sig(ed!.applyOption(base, sl.id, o.id))));
          expect(sigs.size).toBe(sl.working.length);
          for (const o of sl.working) {
            expect(o.selectable).toBe(true);
            if (o.thumbnail) expect(o.thumbnail.source).toBeDefined();
          }
        }
      expect(m.counts.working).toBe(g === "m" ? 15 : 8);
    }
  });
  it("colours: eye colours 8/8 realised (1 rendered + 7 derived and published), hair needs renders", () => {
    for (const g of ["m", "f"] as AvatarGender[]) {
      const eyes = ed!.colours(g, "eyeColor");
      expect(eyes.filter((c) => c.status === "rendered" || c.published).length).toBe(8);
      expect(ed!.colours(g, "hairColor").filter((c) => c.status === "derived").length).toBe(0);
    }
  });
});
