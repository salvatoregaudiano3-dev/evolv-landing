/**
 * Renderer-agnostic contracts for consumers of the avatar engine (web today, React Native / Skia tomorrow).
 *
 * Types only (plus a version constant): no DOM, no React, no platform API. Engine shapes are IMPORTED from the
 * engine modules, never copied, so a change there (e.g. RasterLayer crop boxes) flows through the compiler.
 * The pure functions that produce these plans live in render-plan.ts. Docs: AVATAR_MOBILE_PORT.md.
 */
import type { AvatarConfig, SCHEMA } from "./config.ts";
import type { Pose } from "./animation.ts";
import type { RasterLayer, RasterManifest, RasterResult, RasterTier } from "./raster.ts";
import type { LayerId, Rig } from "./types.ts";

/** Bumped when a plan/contract shape below changes incompatibly (the app pins it in its checksum test). */
export const CONTRACT_VERSION = 1;

/* ───────────── serialisation ───────────── */

/** The JSON document exchanged between landing, storage, backend and app (`toJSON`/`fromJSON`). */
export type AvatarDocument = { schema: typeof SCHEMA; version: number; avatar: AvatarConfig };

export type DecodeResult = { config: AvatarConfig; warnings: string[] } | { error: string };

/** Serialisation contract: the app must never parse avatar JSON by hand, always through a codec. */
export interface AvatarCodec {
  encode(config: AvatarConfig): string;
  /** Never throws: invalid input returns `{ error }`, repaired input returns warnings. */
  decode(text: string): DecodeResult;
}

/* ───────────── geometry ───────────── */

/**
 * 2D affine matrix in SVG/canvas order [a, b, c, d, e, f]:
 *   x' = a·x + c·y + e,  y' = b·x + d·y + f.
 * Skia 3×3 (row-major) is [a, c, e, b, d, f, 0, 0, 1] — see `toMatrix3`.
 */
export type Mat2D = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

export type Rect = { x: number; y: number; w: number; h: number };

/* ───────────── vector draw list ───────────── */

export type PlanStop = { offset: number; color: string; opacity: number; /** precomputed "rgba(r, g, b, a)" */ rgba: string };

/** Paint, normalised so a renderer never re-interprets engine shorthands (string colours, `sy`). */
export type PlanPaint =
  | { kind: "solid"; color: string }
  | { kind: "linear"; start: [number, number]; end: [number, number]; stops: PlanStop[] }
  /** `matrix` is the gradient's local matrix (elliptical falloff), identity when the gradient is circular */
  | { kind: "radial"; center: [number, number]; r: number; matrix: Mat2D; stops: PlanStop[] };

/** One path to draw. Paints are indices into `VectorPlan.paints` (deduplicated, so shaders can be cached). */
export type PlanPath = {
  d: string;
  fill?: number;
  stroke?: number;
  strokeWidth: number;
  /** whole-path opacity (SVG `opacity`), 1 when absent */
  opacity: number;
};

/** Consecutive paths sharing one clip: the clip is applied once per run (engine `clipRuns`). */
export type PlanRun = { clip?: string; paths: PlanPath[] };

export type VectorPlanLayer = { id: LayerId; rig: Rig; runs: PlanRun[] };

/**
 * Draw list for the vector avatar. Coordinates: engine units (1000 × 2000 canvas). Clip paths live in the
 * layer's own (rig-transformed) space, exactly as SVG `clipPathUnits="userSpaceOnUse"` inside the rig group.
 */
export type VectorPlan = {
  kind: "vector";
  contract: typeof CONTRACT_VERSION;
  canvas: { w: number; h: number };
  paints: PlanPaint[];
  clips: Record<string, string>;
  layers: VectorPlanLayer[];
  /** stroke style shared by every stroked path */
  strokeCap: "round";
  strokeJoin: "round";
  /** rig matrices at the rest pose; animate by recomputing with `rigMatrices(model, pose)` */
  rest: Record<Rig, Mat2D>;
};

/* ───────────── raster draw list ───────────── */

export type RasterPlanLayer = {
  id: RasterLayer["id"];
  /** engine src (stable id: cache key, manifest key) */
  src: string;
  /** platform URI or module returned by the AssetResolver for the chosen tier */
  asset: ResolvedAsset;
  /** where the image is drawn, in FULL-canvas pixels (crop box when the manifest provides one) */
  box: Rect;
  rig: Rig;
  /** decoded RGBA bytes of the file at the chosen tier */
  decodedBytes: number;
  /**
   * V5 head group only: draw the image at `box` (bust-canvas px), then map it with this matrix (Skia: a Group with
   * `matrix` = toMatrix3(transform), or canvas.concat). Absent on every V4 layer, so V4 plans are unchanged.
   */
  transform?: Mat2D;
};

export type RasterPlan = {
  kind: "raster";
  contract: typeof CONTRACT_VERSION;
  canvas: RasterResult["canvas"];
  tier: RasterTier;
  layers: RasterPlanLayer[];
  missing: RasterResult["missing"];
  /** sum of `decodedBytes`: what the on-screen layers cost once decoded */
  decodedBytes: number;
};

export type RenderPlan = VectorPlan | RasterPlan;

/* ───────────── assets ───────────── */

/**
 * What a platform needs to load an image: a URI string (web URL, file://, CDN) or an opaque module handle
 * (React Native `require()` result is a number). The engine never interprets it.
 */
export type ResolvedAsset = { uri: string } | { module: unknown };

/** Maps an engine src (e.g. "/avatar/raster/m/bust_base.webp", already tiered) to a platform asset. */
export interface AssetResolver {
  resolve(src: string): ResolvedAsset | undefined;
}

/* ───────────── animation ───────────── */

/** Time source in SECONDS. Web: performance.now()/1000; RN: Reanimated frame timestamp/1000; tests: manual. */
export interface AnimationClock {
  now(): number;
}

/** What a renderer asks for each frame: a pose (engine channels) at a time. */
export type PoseSampler = (t: number) => Pose;

/* ───────────── loading / decode cache ───────────── */

/** Platform decoder (web: HTMLImageElement.decode; RN Skia: Skia.Data + MakeImageFromEncoded). */
export interface ImageDecoder<T> {
  decode(asset: ResolvedAsset, src: string): Promise<T>;
  /** free the native bitmap (Skia: image.dispose()); optional where the platform GC handles it */
  release?(image: T): void;
}

/** `peakBytes`: highest decoded total since creation (or the last clear): what a progressive load really held. */
export type DecodeCacheStats = { entries: number; bytes: number; maxBytes: number; maxEntries: number; pinned: number; evictions: number; peakBytes: number; decodes: number };

/** Bounded LRU of decoded images, by entry count and decoded bytes; pinned entries (on screen) are never evicted. */
export interface DecodeCache<T> {
  /** decode (or reuse) `src`; `bytes` is its decoded size (RasterPlanLayer.decodedBytes) */
  get(src: string, asset: ResolvedAsset, bytes: number): Promise<T>;
  has(src: string): boolean;
  /** replace the pinned set (the layers currently drawn) */
  pin(srcs: readonly string[]): void;
  stats(): DecodeCacheStats;
  clear(): void;
}

/** Loading plan for a platform loader: decode `now` before swapping, prefetch `soon` (engine `rasterPlan`). */
export type LoadPlan = { now: string[]; soon: string[] };

/** Manifest shape re-exported for consumers that ship it as JSON (split per gender, fetched at runtime). */
export type ManifestContract = RasterManifest;
