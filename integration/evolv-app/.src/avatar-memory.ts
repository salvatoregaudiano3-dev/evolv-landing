/**
 * avatar-memory — ONE decode point for avatar raster layers on React Native + Skia: the engine's LRU decode cache
 * (bounded by decoded bytes, layers on screen pinned) owning the SkImages, plus selective prefetch of the editor's
 * neighbouring options. Destination: `packages/avatar-engine/src/avatar-memory.ts` (next to adapter-v04.ts, so it can
 * import the vendored engine). Skia is passed in (`SkiaLike`), so the package gains no native dependency.
 *
 * implemented-untested: no device/simulator here, never type-checked against @shopify/react-native-skia in this
 * repository (dot-folder, skipped by the landing's tsc). The engine side (createDecodeCache with `device`,
 * rasterNeighbours, planLoading, chooseTier, toMatrix3) is tested in the landing (tests/avatar-bust1536.test.ts),
 * including an SkImage-like object disposed exactly once and never while on screen.
 *
 * Why: `useImage` per layer (rn/AvatarLayersSkia.tsx) decodes every source on its own and keeps it while mounted;
 * with editor tiles + stage that is a second, unbounded cache next to the engine's. Decode here, pass SkImages down.
 *
 * Memory (landing AVATAR_ENGINE_BUST1536.md): a typical male look is 10.9 MB decoded at the full tier (legacy bust,
 * and the wide 1536 bust with cropped bases), 14.0–15.7 MB on the wide bust without cropping. Budgets: low-end
 * phones 48 MB, others 96 MB (engine MEMORY_BUDGET). Which device class a phone is: the app decides (e.g. total RAM
 * ≤ 3 GB → "low"); not measured here.
 */
import * as engine from "../vendor/src/avatar-engine/index.ts";

export type DeviceClass = engine.DeviceClass;

/** The few Skia calls used here (pass `Skia` from @shopify/react-native-skia). */
export type SkiaLike<I> = {
  Data: { fromBytes(bytes: Uint8Array): unknown };
  Image: { MakeImageFromEncoded(data: never): I | null };
  XYWHRect(x: number, y: number, w: number, h: number): unknown;
};
/** What the cache needs from an SkImage. */
export type ImageLike = { width(): number; height(): number; dispose(): void };

/** Encoded bytes of an asset the platform resolved (Metro module or URI). Platform I/O. */
export type LoadEncoded = (asset: engine.ResolvedAsset, src: string) => Promise<ArrayBuffer | Uint8Array>;

/**
 * The engine's LRU decode cache over Skia: decode = MakeImageFromEncoded, release = SkImage.dispose() (exactly once).
 * `get(src, asset, bytes)` with `bytes` = RasterPlanLayer.decodedBytes (= tier image width × height × 4).
 */
export function createSkiaDecodeCache<I extends ImageLike>(skia: SkiaLike<I>, load: LoadEncoded, device: DeviceClass = "default"): engine.DecodeCache<I> {
  return engine.createDecodeCache<I>(
    {
      async decode(asset, src) {
        const buf = await load(asset, src);
        const data = skia.Data.fromBytes(buf instanceof Uint8Array ? buf : new Uint8Array(buf));
        const img = skia.Image.MakeImageFromEncoded(data as never);
        if (!img) throw new Error(`avatar: cannot decode ${src}`);
        return img;
      },
      release: (img) => img.dispose(),
    },
    { device },
  );
}

/**
 * Decode the look on screen (pinned: never evicted while drawn) at the tier the stage needs, then return what to
 * PREFETCH (network only, md tier): the neighbours of the selected option in the open editor tab, nearest first, two
 * on each side. Never every variant of a slot; a neighbour is decoded only on intent (press / hover).
 * `options`: the tab's option ids in display order.
 */
export async function loadLook<I extends ImageLike>(
  raster: engine.RasterEngine,
  cache: engine.DecodeCache<I>,
  resolver: engine.AssetResolver,
  look: engine.AvatarConfig,
  reference: engine.AvatarConfig,
  stage: { widthPx: number; frameW: number },
  browsing?: { key: keyof engine.AvatarConfig; options: readonly string[] },
  view: engine.RasterView = "bust",
): Promise<{ plan: engine.RasterPlan; images: I[]; prefetch: string[]; fallbackMd: string[] }> {
  const composed = raster.composeRaster(look, reference, view);
  const tier = engine.chooseTier(stage.widthPx, stage.frameW, composed.canvas.w);
  const plan = engine.rasterRenderPlan(composed, tier, resolver);
  cache.pin(plan.layers.map((l) => l.src));
  const images = await Promise.all(plan.layers.map((l) => cache.get(l.src, l.asset, l.decodedBytes)));
  const neighbours = browsing ? raster.rasterNeighbours(look, reference, browsing.key, browsing.options, 2, view) : [];
  const items = engine.planLoading({
    current: composed.layers.map((l) => l.src),
    tier,
    neighbours,
    have: new Set(plan.layers.map((l) => l.src)),
    toMd: (u) => engine.rasterTier(u, "md"),
    decodedBytes: (u) => raster.rasterDecodedBytes(u),
  });
  // fallbackMd: the md copies of the look on screen (network only), what to swap to under memory pressure
  const urls = (phase: engine.LoadPhase) => items.filter((i) => i.phase === phase && !i.decode).map((i) => i.url);
  return { plan, images, prefetch: urls("neighbours"), fallbackMd: urls("currentMd") };
}

/**
 * Draw one plan layer on a Skia canvas (inside the group that maps canvas px → points: fitViewBox of the frame):
 * drawImageRect(image, src = whole image, dst = box); a V5 head-group layer first concatenates its affine (toMatrix3).
 */
export function drawPlanLayer<I extends ImageLike>(
  skia: SkiaLike<I>,
  canvas: { save(): number; restore(): void; concat(m: number[]): void; drawImageRect(img: I, src: unknown, dst: unknown, paint: unknown): void },
  l: engine.RasterPlanLayer,
  img: I,
  paint: unknown,
): void {
  canvas.save();
  if (l.transform) canvas.concat(engine.toMatrix3(l.transform));
  canvas.drawImageRect(img, skia.XYWHRect(0, 0, img.width(), img.height()), skia.XYWHRect(l.box.x, l.box.y, l.box.w, l.box.h), paint);
  canvas.restore();
}
