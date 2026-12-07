/**
 * Pure producers of the renderer-agnostic plans declared in contracts.ts. No rendering, no DOM, no platform API:
 * they turn engine output (compose → Model, composeRaster → RasterResult, samplePose → Pose) into numbers and
 * strings any renderer (SVG, Canvas, react-native-skia) can draw. Docs: AVATAR_MOBILE_PORT.md.
 */
import { CLIPS, REST, samplePose, type Pose } from "./animation.ts";
import { clipRuns } from "./compose.ts";
import { fromJSON, toJSON, type AvatarConfig } from "./config.ts";
import { hashString, hexToRgb } from "./geometry.ts";
import { RASTER_MANIFEST } from "./raster-manifest.ts";
import { rasterTier, type RasterManifest, type RasterResult, type RasterTier } from "./raster.ts";
import { MEMORY_BUDGET, type DeviceClass } from "./loading.ts";
import type { Model, Paint, Rig, Stop } from "./types.ts";
import {
  CONTRACT_VERSION,
  type AnimationClock,
  type AssetResolver,
  type AvatarCodec,
  type Rect,
  type DecodeCache,
  type ImageDecoder,
  type Mat2D,
  type PlanPaint,
  type PlanPath,
  type PlanStop,
  type PoseSampler,
  type RasterPlan,
  type ResolvedAsset,
  type VectorPlan,
} from "./contracts.ts";

/* ───────────── serialisation ───────────── */

/** The engine codec (schema "evolv.avatar"): the only way the app should read/write avatar JSON. */
export const avatarCodec: AvatarCodec = { encode: toJSON, decode: fromJSON };

/* ───────────── matrices ───────────── */

export const IDENTITY: Mat2D = [1, 0, 0, 1, 0, 0];

/** m · n (apply n first, then m) — same order as an SVG transform list "m n". */
export function multiply(m: Mat2D, n: Mat2D): Mat2D {
  const [a, b, c, d, e, f] = m;
  const [A, B, C, D, E, F] = n;
  return [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f];
}

export const translate = (x: number, y: number): Mat2D => [1, 0, 0, 1, x, y];
export const scale = (sx: number, sy: number = sx): Mat2D => [sx, 0, 0, sy, 0, 0];
export function rotate(deg: number): Mat2D {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, s, -s, c, 0, 0];
}
/** Matrix product of a list, left to right (like an SVG transform list). */
export const chain = (...ms: Mat2D[]): Mat2D => ms.reduce((acc, m) => multiply(acc, m), IDENTITY);
/** Transform `m` applied around pivot (px, py). */
export const about = (px: number, py: number, m: Mat2D): Mat2D => chain(translate(px, py), m, translate(-px, -py));

export const applyMat = (m: Mat2D, [x, y]: [number, number]): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Skia / 3×3 row-major form [a, c, e, b, d, f, 0, 0, 1]. */
export const toMatrix3 = (m: Mat2D): number[] => [m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1];

/**
 * Numeric rig matrices for a pose: the same maths as `rigTransforms` (animation.ts), without SVG strings, so a
 * native renderer can feed them to a Group matrix (or recompute them in a worklet). Equivalence is tested.
 */
export function rigMatrices(m: Model, p: Pose): Record<Rig, Mat2D> {
  const [gx, gy] = m.anchors.ground;
  const root = m.scale === 1 ? IDENTITY : about(gx, gy, scale(m.scale));
  const [wx, wy] = m.anchors.waist;
  const upper = chain(root, translate(0, p.breathY), about(wx, wy, scale(1, p.breathScale)));
  const [nx, ny] = m.anchors.neck;
  const head = chain(upper, translate(p.headDX, p.headDY + m.headDrop), about(nx, ny, rotate(p.headRot)), about(nx, ny, scale(m.headScale)));
  const lid = (a: [number, number]) => chain(head, about(a[0], a[1], scale(1, Math.max(0.001, p.lid))));
  return { root, upper, head, lidL: lid(m.anchors.lidL), lidR: lid(m.anchors.lidR) };
}

/**
 * Rig matrices for the RASTER avatar. The masters are flattened busts, so every rig (base, hair, top…) moves
 * together: only breathing exists, as a vertical scale around `pivot` (default: bottom centre of the canvas),
 * with the same amplitude as the web renderer (RasterAvatar: 0.7 × the vector breath).
 */
export function rasterRigMatrices(canvas: { w: number; h: number }, p: Pose, opts: { amplitude?: number; pivot?: [number, number] } = {}): Record<Rig, Mat2D> {
  const k = opts.amplitude ?? 0.7;
  const [px, py] = opts.pivot ?? [canvas.w / 2, canvas.h];
  const upper = about(px, py, scale(1, 1 + (p.breathScale - 1) * k));
  return { root: IDENTITY, upper, head: upper, lidL: upper, lidR: upper };
}

/* ───────────── view boxes ───────────── */

/** "x y w h" (engine `frame`, `rasterFrame`) → Rect. */
export function parseViewBox(vb: string): Rect {
  const [x, y, w, h] = vb.trim().split(/[\s,]+/).map(Number);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) throw new Error(`invalid viewBox "${vb}"`);
  return { x, y, w, h };
}

/** Matrix that fits a view box into a w × h surface, centred (SVG preserveAspectRatio="xMidYMid meet"). */
export function fitViewBox(vb: Rect, w: number, h: number): Mat2D {
  const s = Math.min(w / vb.w, h / vb.h);
  return chain(translate((w - vb.w * s) / 2, (h - vb.h * s) / 2), scale(s), translate(-vb.x, -vb.y));
}

/* ───────────── vector plan ───────────── */

export const VECTOR_CANVAS = { w: 1000, h: 2000 };

export function rgba(hex: string, opacity = 1): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${+opacity.toFixed(4)})`;
}

const planStops = (stops: Stop[]): PlanStop[] => stops.map(([offset, color, opacity]) => ({ offset, color, opacity, rgba: rgba(color, opacity) }));

export function planPaint(p: Exclude<Paint, undefined>): PlanPaint {
  if (typeof p === "string") return { kind: "solid", color: p };
  if (p.t === "lin") return { kind: "linear", start: [p.x1, p.y1], end: [p.x2, p.y2], stops: planStops(p.stops) };
  const sy = p.sy ?? 1;
  return { kind: "radial", center: [p.cx, p.cy], r: p.r, matrix: sy === 1 ? IDENTITY : about(0, p.cy, scale(1, sy)), stops: planStops(p.stops) };
}

/**
 * Model → VectorPlan: deduplicated paints, clip runs, rest rig matrices. Empty layers are dropped
 * (as the SVG renderers do). Same draw order as the SVG output.
 */
export function vectorPlan(m: Model): VectorPlan {
  const paints: PlanPaint[] = [];
  const index = new Map<string, number>();
  const ref = (p: Paint | undefined): number | undefined => {
    if (p === undefined) return undefined;
    const key = typeof p === "string" ? p : JSON.stringify(p);
    let i = index.get(key);
    if (i === undefined) {
      i = paints.length;
      paints.push(planPaint(p));
      index.set(key, i);
    }
    return i;
  };
  const layers = m.layers
    .filter((l) => l.shapes.length)
    .map((l) => ({
      id: l.id,
      rig: l.rig,
      runs: clipRuns(l.shapes, m.clips).map((run) => ({
        ...(run.clip ? { clip: run.clip } : {}),
        paths: run.shapes.map((s): PlanPath => {
          const fill = ref(s.fill);
          const stroke = ref(s.stroke);
          return { d: s.d, ...(fill !== undefined ? { fill } : {}), ...(stroke !== undefined ? { stroke } : {}), strokeWidth: s.sw ?? 1, opacity: s.op ?? 1 };
        }),
      })),
    }));
  return { kind: "vector", contract: CONTRACT_VERSION, canvas: VECTOR_CANVAS, paints, clips: { ...m.clips }, layers, strokeCap: "round", strokeJoin: "round", rest: rigMatrices(m, REST) };
}

/* ───────────── raster plan ───────────── */

/** Linear scale of a tier relative to `full` (md = 0.75 today), read from the manifest. */
export function tierScale(tier: RasterTier, manifest: RasterManifest = RASTER_MANIFEST): number {
  return tier === "full" ? 1 : manifest.tiers[tier][0] / manifest.tiers.full[0];
}

/** Decoded RGBA bytes of a box drawn from a tier file (the file is the box scaled by the tier). */
export const decodedBytes = (box: { w: number; h: number }, tier: RasterTier, manifest: RasterManifest = RASTER_MANIFEST): number => {
  const s = tierScale(tier, manifest);
  return Math.round(box.w * s) * Math.round(box.h * s) * 4;
};

/**
 * RasterResult (composeRaster) → RasterPlan for one tier. Boxes are passed through from the engine's
 * RasterLayer x/y/w/h (full-canvas pixels), so crop boxes added to the manifest need no change here.
 * Throws when the resolver does not know a src: a missing bundled asset must fail loudly in dev.
 */
export function rasterRenderPlan(r: RasterResult, tier: RasterTier, resolver: AssetResolver, manifest: RasterManifest = RASTER_MANIFEST): RasterPlan {
  const layers = r.layers.map((l) => {
    const tiered = rasterTier(l.src, tier);
    const asset = resolver.resolve(tiered);
    if (!asset) throw new Error(`asset resolver: no asset for "${tiered}"`);
    const box: Rect = { x: l.x, y: l.y, w: l.w, h: l.h };
    return { id: l.id, src: tiered, asset, box, rig: l.rig, decodedBytes: decodedBytes(box, tier, manifest), ...(l.transform ? { transform: [...l.transform] as Mat2D } : {}) };
  });
  return { kind: "raster", contract: CONTRACT_VERSION, canvas: r.canvas, tier, layers, missing: r.missing, decodedBytes: layers.reduce((s, l) => s + l.decodedBytes, 0) };
}

/* ───────────── asset resolvers ───────────── */

/** Web / remote: prefix engine srcs with a base URL ("" = same origin, "https://cdn…/v3" = CDN). */
export function urlResolver(base = ""): AssetResolver {
  const b = base.replace(/\/$/, "");
  return { resolve: (src) => ({ uri: b + src }) };
}

/**
 * Bundled assets (React Native): a table src → module, typically generated as
 * `{ "/avatar/raster/m/bust_base.webp": require("../assets/avatar/raster/m/bust_base.webp"), … }`.
 */
export function mapResolver(table: Readonly<Record<string, unknown>>): AssetResolver {
  return { resolve: (src) => (src in table ? { module: table[src] } : undefined) };
}

/** First resolver that knows the src wins (e.g. bundled masters, then CDN for downloadable parts). */
export function chainResolvers(...rs: AssetResolver[]): AssetResolver {
  return {
    resolve: (src) => {
      for (const r of rs) {
        const a = r.resolve(src);
        if (a) return a;
      }
      return undefined;
    },
  };
}

/* ───────────── animation ───────────── */

/** Pose sampler for a registered clip ("idle", "breathing"…). Planned clips and reduced motion → rest pose. */
export function clipSampler(clipId: string, opts: { reducedMotion?: boolean } = {}): PoseSampler {
  const channels = CLIPS.find((c) => c.id === clipId && c.status === "ready")?.channels;
  if (!channels || opts.reducedMotion) return () => ({ ...REST });
  return (t) => samplePose(t, channels);
}

/** Clock for tests and offline rendering: time only moves when told to. */
export function manualClock(start = 0): AnimationClock & { advance(dt: number): void; set(t: number): void } {
  let t = start;
  return { now: () => t, advance: (dt) => void (t += dt), set: (v) => void (t = v) };
}

/** Clock from any millisecond source (web: () => performance.now(); RN: the frame timestamp), zeroed at creation. */
export function msClock(nowMs: () => number): AnimationClock {
  const t0 = nowMs();
  return { now: () => (nowMs() - t0) / 1000 };
}

/* ───────────── decode cache ───────────── */

/**
 * Platform-neutral LRU of decoded images, bounded by entries AND decoded bytes. Eviction is least-recently-used
 * first (a `get` hit refreshes an entry). Pinned srcs (the layers on screen: the current look) are never evicted,
 * so the budget can be exceeded only by what is actually drawn. Failed decodes are not cached. The platform
 * supplies the decoder (and `release` where bitmaps need explicit disposal: Skia `SkImage.dispose()`, called
 * exactly once per decoded image, also for images that finish decoding after being evicted).
 *
 * Budget: `maxBytes`, or `device` = "low" (48 MB) / "default" (96 MB) from loading.ts MEMORY_BUDGET.
 */
export function createDecodeCache<T>(decoder: ImageDecoder<T>, opts: { maxBytes?: number; maxEntries?: number; device?: DeviceClass }): DecodeCache<T> {
  const maxBytes = opts.maxBytes ?? MEMORY_BUDGET[opts.device ?? "default"];
  const maxEntries = opts.maxEntries ?? Infinity;
  const entries = new Map<string, { p: Promise<T>; bytes: number; image?: T }>();
  let pinned = new Set<string>();
  let bytes = 0;
  let peakBytes = 0;
  let evictions = 0;
  let decodes = 0;
  const drop = (src: string) => {
    const e = entries.get(src);
    if (!e) return;
    entries.delete(src);
    bytes -= e.bytes;
    // still decoding: the decode callback sees the entry is gone and releases the image itself
    if (e.image !== undefined) decoder.release?.(e.image);
  };
  const evict = () => {
    for (const src of [...entries.keys()]) {
      if (bytes <= maxBytes && entries.size <= maxEntries) return;
      if (pinned.has(src)) continue;
      drop(src);
      evictions++;
    }
  };
  return {
    get(src: string, asset: ResolvedAsset, size: number) {
      const hit = entries.get(src);
      if (hit) {
        entries.delete(src);
        entries.set(src, hit); // most recently used last
        return hit.p;
      }
      const entry = { bytes: size } as { p: Promise<T>; bytes: number; image?: T };
      decodes++;
      entry.p = decoder.decode(asset, src).then(
        (img) => {
          if (entries.get(src) === entry) entry.image = img;
          else decoder.release?.(img); // evicted or cleared while decoding
          return img;
        },
        (err: unknown) => {
          if (entries.get(src) === entry) {
            entries.delete(src);
            bytes -= entry.bytes;
          }
          throw err;
        },
      );
      entries.set(src, entry);
      bytes += size;
      evict();
      peakBytes = Math.max(peakBytes, bytes);
      return entry.p;
    },
    has: (src) => entries.has(src),
    pin(srcs) {
      pinned = new Set(srcs);
      evict();
    },
    stats: () => ({ entries: entries.size, bytes, maxBytes, maxEntries, pinned: pinned.size, evictions, peakBytes, decodes }),
    clear() {
      for (const src of [...entries.keys()]) drop(src);
      peakBytes = bytes;
    },
  };
}

/* ───────────── sync ───────────── */

/**
 * Stable fingerprint (FNV-1a, hex) of the raster manifest: the app stores it next to its bundled assets and
 * a test fails when the landing's manifest changed but the app's copy did not.
 */
export const manifestFingerprint = (manifest: RasterManifest = RASTER_MANIFEST): string => hashString(JSON.stringify(manifest)).toString(16).padStart(8, "0");

/** Encode/decode round-trip helper for consumers validating stored documents. */
export function roundTrip(c: AvatarConfig): AvatarConfig {
  const r = avatarCodec.decode(avatarCodec.encode(c));
  if ("error" in r) throw new Error(r.error);
  return r.config;
}
