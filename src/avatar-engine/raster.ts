/**
 * Raster (illustrated) layer support. Pure data + maths, no DOM: the web renders it with SVG <image>,
 * React Native can render the same layers with Skia <Image> on the same anchors.
 *
 * Raster assets live on their own canvas per camera view, read from the manifest (bust: 1024 × 1536 legacy or
 * 1536 × 1536 wide, see bust-canvas.ts; an optional full-body master brings its own canvas, 1024 × 2048). They do NOT share the vector engine's 1000 × 2000 space: framings and
 * anchors are measured on the masters (docs: AVATAR_AI_ASSET_LIST.md §2, §19). A part image (hair, top, beard…)
 * is generated on the same canvas as its master, aligned to it, so layers stack without any offset. The published
 * file of a part is cropped to its content (`box`, canvas px): it is drawn at that box, so only the pixels it
 * covers are decoded.
 *
 * Everything here is read from the generated manifest (raster-manifest.ts ← scripts/avatar/build_parts.py):
 * masters, views, parts, eyes-closed overlays, thumbnails. Lookups go through indexes built once
 * (by gender/view/key/value and by URL), so the cost of a call does not grow with the catalogue. When the
 * catalogue is split (manifest.split, above SPLIT_PARTS parts) a gender's data is merged in with
 * loadRasterGender() before its first render; below the threshold everything is inline and synchronous.
 */
import { GARMENT_COLORS, studioSwatchOf, type Gender } from "./catalog.ts";
import type { AvatarConfig } from "./config.ts";
import { presetOf } from "./face-presets.ts";
import type { Rig } from "./types.ts";
import { blinkAt } from "./animation.ts";
import { RASTER_LAYER_ORDER, type RasterLayerName } from "./asset-schema.ts";
import { checkCompat, type Repair } from "./compat.ts";
import { RASTER_MANIFEST } from "./raster-manifest.ts";
import { neighbourIndices } from "./loading.ts";

export type Pt = [number, number];

export type RasterAnchors = {
  /** pupils (left/right as seen in the image) */
  eyeL: Pt;
  eyeR: Pt;
  /** highest opaque pixel on the face axis (top of hair) */
  top: Pt;
  mouth: Pt;
  chin: Pt;
  earL: Pt;
  earR: Pt;
  /** jugular notch: pivot for head/neck parts */
  neck: Pt;
};

/** Extra anchors a full-body master must carry (scripts/avatar/views.py BODY_ANCHORS; docs §19). */
export type RasterBodyAnchors = RasterAnchors & {
  shoulderL: Pt;
  shoulderR: Pt;
  /** navel height, body axis */
  waist: Pt;
  wristL: Pt;
  wristR: Pt;
  kneeL: Pt;
  kneeR: Pt;
  ankleL: Pt;
  ankleR: Pt;
  /** lowest opaque pixel between the feet (the floor line) */
  ground: Pt;
};

/** Camera views with their own master image: `bust` always, `full` once a full-body master is delivered. */
export type RasterView = "bust" | "full";

export type RasterViewInfo = {
  view: RasterView;
  canvas: { w: number; h: number };
  src: string;
  anchors: RasterAnchors & Partial<RasterBodyAnchors>;
  /** V5 (AVATAR_V5_CONTRACT.md §1): body bases of this view, by build id or `${build}~${tone}`. Absent = V4 view. */
  bodies?: Record<string, RasterBody>;
  /**
   * V5 only (manifest `"v5": true`): the view has no V4 master; `src` is a V5 body base that still carries its own
   * generated head. It exists for this engine only while it has allowed bodies, and is drawn only in V5 mode.
   */
  v5Only?: boolean;
  /**
   * Where the head space (the legacy 1024 × 1536 bust area every head layer was drawn in) sits on this view's canvas:
   * [dx, dy] canvas px. Present only when the manifest declares it (wide bust: [256, 0]); absent = [0, 0] or, on a
   * canvas wider than the head space, centred (bust-canvas.ts headSpaceOrigin). The face view is this crop.
   */
  origin?: Pt;
  /**
   * Crop box of the view's base file on the canvas (smart cropping: transparent margins trimmed on the 4 px grid).
   * Absent = the base covers the whole canvas (every legacy manifest).
   */
  box?: Box;
  /**
   * Bust only, optional: the chest line in canvas px (V6 wide busts end there: alpha 0 below it; bust-canvas.ts
   * BUST_CHEST_Y = 1300). Present = the bust framing ends at this line (rasterFrame). Absent = today's framing.
   */
  chestY?: number;
};

/**
 * 2D affine transform [a, b, c, d, e, f] in SVG `matrix()` order: x' = a·x + c·y + e, y' = b·x + d·y + f.
 * V5: maps bust-canvas pixels onto the canvas of a view (a body's `head`).
 */
export type Affine = [number, number, number, number, number, number];

/** Review status of a V5 head or body (contract §1). Only `ok` (and `derived` for heads) reach the public studio. */
export type V5Status = "ok" | "experimental" | "needs-fix" | "derived";

/** V5 head layer of a face preset in a skin tone, on the BUST canvas (contract §1, `masters[g].heads`). */
export type RasterHead = {
  /** manifest key: `${preset}~${tone}` */
  key: string;
  preset: string;
  tone: string;
  src: string;
  box: Box;
  status: V5Status;
  /** eyeL, eyeR, top, chin, earL, earR (bust px) */
  anchors: Record<string, Pt>;
  /**
   * V7.1 (optional): what the head layer itself shows (the master head carries its own hair and beard, e.g.
   * m `{ hair: "crop", beard: "stubble" }`): such an option needs no part and is not reported missing.
   * Absent = V5 behaviour (hair and beard always need a part).
   */
  depicts?: Partial<Record<keyof AvatarConfig, string>>;
};

/** V5 body base of a view: the base WITHOUT its head, plus where the head stack goes (contract §1). */
export type RasterBody = {
  /** manifest key: build id or `${build}~${tone}` */
  key: string;
  build: string;
  tone: string;
  src: string;
  box: Box;
  /** bust px → px of this view (applied to every head-group layer) */
  head: Affine;
  anchors: Record<string, Pt>;
  status: Exclude<V5Status, "derived">;
  /** garments the base itself wears (minimal base: m `top: "tank"`, f `top: "tank"` = sports bra): shown with no extra layer */
  depicts?: Partial<Record<keyof AvatarConfig, string>>;
};

/**
 * Layers of the V5 head group (contract §1): registered on the bust view, drawn in every view through the chosen
 * body's `head` affine. Derived layers over them (eye colour) and the eyes-closed overlay follow the same transform.
 */
export const HEAD_GROUP_LAYERS = ["hairBack", "ears", "head", "eyes", "lidL", "lidR", "eyesClosed", "brows", "nose", "lips", "beard", "hairFront", "headAcc"] as const satisfies readonly RasterLayerName[];
const HEAD_GROUP = new Set<string>(HEAD_GROUP_LAYERS);
/** True when a raster layer id belongs to the V5 head group. */
export const isHeadGroupLayer = (id: string): boolean => HEAD_GROUP.has(id);

/** A point through an affine. */
export const applyAffine = (t: Affine, [x, y]: Pt): Pt => [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]];

/** Axis-aligned bounds [x, y, w, h] of a layer on its view's canvas: its box, through its `transform` when it has one. */
export function rasterLayerBounds(l: { x: number; y: number; w: number; h: number; transform?: Affine }): [number, number, number, number] {
  if (!l.transform) return [l.x, l.y, l.w, l.h];
  const pts = ([[l.x, l.y], [l.x + l.w, l.y], [l.x, l.y + l.h], [l.x + l.w, l.y + l.h]] as Pt[]).map((p) => applyAffine(l.transform as Affine, p));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return [x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0];
}

/**
 * An affine as the transform list of renderers without a matrix primitive (React Native styles):
 * translate(e, f) · rotate(rotate) · skewX(atan(skewX)) · scale(scaleX, scaleY), applied right to left, i.e.
 * M = T · R · K · S with K = [[1, k], [0, 1]]. `rotate` and `skewAngle` in radians, `skew` = k (the tangent).
 * Exact for any invertible affine (a similarity gives skew 0 and scaleX = scaleY).
 */
export function affineDecompose(t: Affine): { translateX: number; translateY: number; rotate: number; skew: number; skewAngle: number; scaleX: number; scaleY: number } {
  const [a, b, c, d, e, f] = t;
  const scaleX = Math.hypot(a, b);
  if (scaleX === 0) throw new Error("affineDecompose: degenerate transform");
  const rotate = Math.atan2(b, a);
  const scaleY = (a * d - b * c) / scaleX;
  const skew = scaleY === 0 ? 0 : (a * c + b * d) / (scaleX * scaleY);
  return { translateX: e, translateY: f, rotate, skew, skewAngle: Math.atan(skew), scaleX, scaleY };
}

export type RasterMaster = {
  gender: Gender;
  /** the bust view, flattened (canvas/src/anchors below = views.bust) for existing callers */
  view: "bust";
  canvas: { w: number; h: number };
  src: string;
  anchors: RasterAnchors;
  /** what the master images already show; anything else in the config is "not illustrated yet" */
  depicts: Partial<AvatarConfig>;
  /** every view with a master (bust always; full optional) */
  views: { bust: RasterViewInfo } & Partial<Record<RasterView, RasterViewInfo>>;
  /** V5 (contract §1): head layers by `${preset}~${tone}`, on the bust canvas. Absent = V4 manifest. */
  heads?: Record<string, RasterHead>;
};

/** Rectangle on the raster canvas: [x, y, w, h] in canvas pixels (multiples of 4, so × 0.75 stays integer). */
export type Box = [number, number, number, number];

/** Raster layer ids: the vector LayerIds plus the master base, the eyes-closed overlay and the full-figure extras (asset-schema.ts). */
export type RasterLayerId = RasterLayerName;

/**
 * One image layer, already resolved for a config. Coordinates are raster-canvas pixels at every tier: the
 * image file covers exactly x, y, w, h (a cropped part: its box; the master: the whole canvas).
 */
export type RasterLayer = {
  id: RasterLayerId;
  src: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rig: Rig;
  /**
   * V5 head group only (contract §2): the image is drawn at its box in BUST canvas px, then this affine maps it onto
   * the view's canvas. Absent = drawn at its box on the view's canvas (every V4 layer). md tiers change only the file.
   */
  transform?: Affine;
};

/**
 * A part asset that replaces/overlays the master for one option. Registered as assets arrive;
 * `layer` decides z-order (LAYER_ORDER); the image is cropped to `box` on the canvas.
 */
export type RasterPart = {
  gender: Gender;
  key: keyof AvatarConfig;
  value: string;
  /** the master (camera view) the part was registered on */
  view: RasterView;
  layer: RasterLayerId;
  src: string;
  /** where `src` sits on the canvas (the file is this crop of the full-canvas layer) */
  box: Box;
  rig?: Rig;
  /** body build the part was drawn for (full-view garments, compat rule garments-per-build); absent = any build */
  build?: string;
  /**
   * V7.1 (optional): skin tone the part was drawn for (a garment or beard over visible skin, pre-baked per tone).
   * Used only by the V5 composition, before the tone-agnostic part of the same option; never an option of its own.
   */
  tone?: string;
  /**
   * Replacement base for parts that reveal what the master covers (a tank shows the shoulders the tee
   * hid). A layer can only add pixels, so the pipeline also exports the master without its tee.
   */
  base?: string;
  /** where `base` sits on the canvas */
  baseBox?: Box;
  /** geometric acceptance (scripts/avatar/qa.py): only "ok" parts reach the public studio */
  qa: { status: "ok" | "needs-fix"; failures: string[] };
};

/**
 * Eyes-closed overlay of a view (extracted from an eyes-closed variant, registered on the face, cropped to the
 * eye region). Shown briefly by the renderer on the blink timing (animation.ts blinkAt). `when`: config values the
 * overlay was drawn for (e.g. a hairstyle whose fringe reaches the eyes); absent = any look.
 */
export type RasterBlink = {
  gender: Gender;
  view: RasterView;
  src: string;
  box: Box;
  when?: Partial<Record<keyof AvatarConfig, string>>;
  qa: { status: "ok" | "needs-fix"; failures: string[] };
};

type ManifestPart = { gender: string; key: string; value: string; view?: string; build?: string; tone?: string; layer: string; src: string; box: number[]; base?: string; baseBox?: number[]; qa: { status: string; failures: string[] } };
type ManifestBlink = { gender: string; view: string; layer: string; src: string; box: number[]; when?: Record<string, string>; qa: { status: string; failures: string[] } };
type ManifestThumb = { src: string; color: string };
type ManifestHead = { src: string; box: number[]; preset: string; tone: string; status: string; anchors: Record<string, number[]>; depicts?: Record<string, string> };
type ManifestBody = { build: string; tone: string; src: string; box: number[]; head: number[]; anchors: Record<string, number[]>; status: string; depicts?: Record<string, string> };
/**
 * A derived colour layer (scripts/avatar/colour.py derive(), published by build_parts.py): a measured recolour of an
 * approved render (today: the 7 non-rendered eye colours per gender, over the bust base). Same record as colour.ts
 * DerivedColourLayer, plus where the file is published (`src`, `box` on the 4 px grid, md tier = box × 0.75).
 */
export type RasterDerivedLayer = {
  gender: string;
  view: string;
  slot: string;
  id: string;
  value: string;
  layer: string;
  over: string;
  src: string;
  box: number[];
  derivedFrom: string;
  status: "derived";
  metrics: Record<string, number | string>;
};

/** Shape of src/avatar-engine/raster-manifest.ts, generated by scripts/avatar/build_parts.py. */
export type RasterManifest = {
  version: number;
  /** content version of the published files: changes iff any file's bytes change (build_parts.py) */
  assetVersion?: string;
  /** published URL (every tier and thumbnail) → content hash (12 hex of sha256): cache-busting keys */
  files?: Record<string, string>;
  /** canvas size of each resolution tier (bust view); tier files live in `<dir>/md/<file>`; md = × 0.75 in every view */
  tiers: { full: number[]; md: number[] };
  thumbSize: number;
  /** per gender: the look the masters show, and one master per view (bust; full when delivered) */
  masters: Record<
    string,
    {
      depicts: Record<string, string>;
      /** V5 (AVATAR_V5_CONTRACT.md §1): head layers by `${preset}~${tone}` on the bust canvas */
      heads?: Record<string, ManifestHead>;
      /** `bodies` (V5): body bases of the view by build id or `${build}~${tone}` */
      /** `origin` (optional): head-space position on the canvas; `box` (optional): crop box of the base file */
      views: Record<string, { src: string; canvas: number[]; anchors: Record<string, number[]>; bodies?: Record<string, ManifestBody>; v5?: boolean; origin?: number[]; box?: number[]; chestY?: number }>;
    }
  >;
  /** `box` / `baseBox`: [x, y, w, h] of the cropped file on its view's canvas; the md file is the same box × 0.75 */
  parts: ManifestPart[];
  /** eyes-closed overlays (RasterBlink) */
  blinks?: ManifestBlink[];
  /** per gender, "key:value" → 288 px thumbnail + its average colour (placeholder while it loads) */
  thumbs: Record<string, Record<string, ManifestThumb>>;
  /** split catalogue: per gender, URL of its data file (RasterGenderData); parts/blinks/thumbs above are then empty */
  split?: Record<string, string>;
  /** derived colour layers (colour.py derive()): looked up by gender + slot + colour id, see rasterDerived() */
  derived?: RasterDerivedLayer[];
};

/** One gender's data file of a split manifest (public/avatar/raster/{g}/manifest.json). */
export type RasterGenderData = { version: number; gender: string; parts: ManifestPart[]; blinks?: ManifestBlink[]; thumbs: Record<string, ManifestThumb>; files?: Record<string, string> };

/**
 * Bust canvas of a manifest: the largest bust canvas of its masters (both genders share it in practice). Unknown URLs,
 * budgets and the default tier maths read it from here, never from a constant (legacy 1024 × 1536, wide 1536 × 1536).
 */
export function bustCanvasOf(manifest: RasterManifest): { w: number; h: number } {
  const vs = Object.values(manifest.masters)
    .map((m) => m?.views?.bust?.canvas)
    .filter((c): c is number[] => Array.isArray(c));
  if (!vs.length) return { w: manifest.tiers.full[0], h: manifest.tiers.full[1] };
  return { w: Math.max(...vs.map((c) => c[0])), h: Math.max(...vs.map((c) => c[1])) };
}
/** Bust canvas of the shipped manifest. */
const BUST = bustCanvasOf(RASTER_MANIFEST);
/** Width of the bust framing and of the face crop: the head space (legacy bust canvas width). Fixed: the head never shrinks. */
export const BUST_FRAME_W = 1024;

const GENDERS: Gender[] = ["m", "f"];
const asBox = (b: number[]): Box => [b[0], b[1], b[2], b[3]];
const asPt = (p: number[]): Pt => [p[0], p[1]];
const asView = (v: string | undefined): RasterView => (v === "full" ? "full" : "bust");
const asQa = (q: { status: string; failures: string[] }): RasterPart["qa"] => ({ status: q.status === "ok" ? "ok" : "needs-fix", failures: q.failures });
const asPts = (a: Record<string, number[]> | undefined): Record<string, Pt> => Object.fromEntries(Object.entries(a ?? {}).map(([k, p]) => [k, asPt(p)]));
/** Unknown statuses read as "needs-fix": never shown. */
const asStatus = (s: string): V5Status => (s === "ok" || s === "experimental" || s === "derived" ? s : "needs-fix");
const asAffine = (m: number[]): Affine => {
  if (!Array.isArray(m) || m.length !== 6 || !m.every(Number.isFinite)) throw new Error(`raster manifest: a body head transform must be 6 finite numbers, got ${JSON.stringify(m)}`);
  return [m[0], m[1], m[2], m[3], m[4], m[5]];
};

function mastersOf(manifest: RasterManifest): Record<Gender, RasterMaster> {
  const out = {} as Record<Gender, RasterMaster>;
  for (const g of GENDERS) {
    const m = manifest.masters[g];
    if (!m?.views.bust) throw new Error(`raster manifest: no bust master for ${g}`);
    const views = {} as RasterMaster["views"];
    for (const [name, v] of Object.entries(m.views)) {
      const anchors = Object.fromEntries(Object.entries(v.anchors).map(([k, p]) => [k, asPt(p)])) as RasterViewInfo["anchors"];
      const bodies = v.bodies
        ? Object.fromEntries(
            Object.entries(v.bodies).map(([key, b]): [string, RasterBody] => {
              const st = asStatus(b.status);
              return [key, { key, build: b.build, tone: b.tone, src: b.src, box: asBox(b.box), head: asAffine(b.head), anchors: asPts(b.anchors), status: st === "derived" ? "needs-fix" : st, ...(b.depicts ? { depicts: b.depicts as RasterBody["depicts"] } : {}) }];
            }),
          )
        : undefined;
      views[asView(name)] = {
        view: asView(name),
        canvas: { w: v.canvas[0], h: v.canvas[1] },
        src: v.src,
        anchors,
        ...(bodies ? { bodies } : {}),
        ...(v.v5 ? { v5Only: true } : {}),
        ...(v.origin ? { origin: asPt(v.origin) } : {}),
        ...(v.box ? { box: asBox(v.box) } : {}),
        ...(typeof v.chestY === "number" ? { chestY: v.chestY } : {}),
      };
    }
    const heads = m.heads
      ? Object.fromEntries(Object.entries(m.heads).map(([key, h]): [string, RasterHead] => [key, { key, preset: h.preset, tone: h.tone, src: h.src, box: asBox(h.box), status: asStatus(h.status), anchors: asPts(h.anchors), ...(h.depicts ? { depicts: h.depicts as RasterHead["depicts"] } : {}) }]))
      : undefined;
    const bust = views.bust;
    const { eyeL, eyeR, top, mouth, chin, earL, earR, neck } = bust.anchors;
    out[g] = {
      gender: g,
      view: "bust",
      canvas: bust.canvas,
      src: bust.src,
      anchors: { eyeL, eyeR, top, mouth, chin, earL, earR, neck },
      depicts: m.depicts as Partial<AvatarConfig>,
      views,
      ...(heads ? { heads } : {}),
    };
  }
  return out;
}

/** Decoded size of a full-canvas bust image of the shipped manifest (RGBA, 1024 × 1536 legacy): the worst case for one bust layer. */
export const RASTER_DECODED_BYTES = BUST.w * BUST.h * 4;

export type RasterTier = "full" | "md";

/** URL of a layer at a resolution tier (`md` copies sit in an `md/` folder next to the full image). */
export const rasterTier = (src: string, tier: RasterTier): string => (tier === "full" ? src : src.replace(/\/([^/]+)$/, "/md/$1"));

/** Slots the public studio can offer: one image per option exists for these. */
export const PUBLIC_KEYS: (keyof AvatarConfig)[] = ["hair", "beard", "top"];

/** Config keys a bust image can show. Bottom, shoes and the wrist watch are below the frame. */
const BUST_KEYS: (keyof AvatarConfig)[] = ["skin", "face", "ears", "eyes", "eyeColor", "brows", "nose", "lips", "hair", "hairColor", "beard", "top", "topColor", "expression"];
const BUST_ACCESSORIES = ["glasses", "chain", "studs", "headphones"];
/** A full-body image shows everything the bust does, plus the lower body and the watch. */
const FULL_KEYS: (keyof AvatarConfig)[] = [...BUST_KEYS, "build", "bottom", "bottomColor", "shoes", "shoesColor"];
const FULL_ACCESSORIES = [...BUST_ACCESSORIES, "watch"];
const KEYS: Record<RasterView, (keyof AvatarConfig)[]> = { bust: BUST_KEYS, full: FULL_KEYS };
const ACCESSORY_IDS: Record<RasterView, string[]> = { bust: BUST_ACCESSORIES, full: FULL_ACCESSORIES };

/**
 * z of a raster layer (asset-schema.ts RASTER_LAYER_ORDER, full figure included). For the layers the bust
 * parts use the order is the former one: base < top < eyesClosed < beard < hairFront (tests/avatar-assets.test.ts).
 */
export const rasterLayerZ = (id: RasterLayerId): number => (RASTER_LAYER_ORDER as readonly string[]).indexOf(id);

/**
 * Intervals (seconds, [start, end)) within [t0, t0 + horizon) where the blink (animation.ts blinkAt) is at least
 * half closed: when a renderer with a single eyes-closed image shows it. Sampled every 10 ms (blinks last ~160 ms).
 */
export function rasterBlinkWindows(t0: number, horizon: number, step = 0.01): [number, number][] {
  const out: [number, number][] = [];
  let start: number | null = null;
  const n = Math.ceil(horizon / step);
  for (let i = 0; i <= n; i++) {
    const t = t0 + i * step;
    const closed = i < n && blinkAt(t) >= 0.5;
    if (closed && start === null) start = t;
    if (!closed && start !== null) {
      out.push([start, t]);
      start = null;
    }
  }
  return out;
}

/**
 * Smallest tier that still gives ≥ 1 image pixel per device pixel (10 % slack): `stageDevicePx` is the stage
 * width in device pixels, `viewBoxW` the framed width on the canvas. Phones at DPR 3 need `full` even for
 * the bust; a 1× desktop bust and DPR 2 small phones get `md` (3.4 MB decoded instead of 6.3 MB).
 */
export function chooseTier(stageDevicePx: number, viewBoxW: number, canvasW: number = BUST.w): RasterTier {
  // canvasW cancels out (needed ≤ 0.825 · canvasW ⇔ stageDevicePx / viewBoxW ≤ 0.825): any canvas gives the same tier
  const mdW = canvasW * 0.75;
  const needed = stageDevicePx * (canvasW / viewBoxW);
  return needed <= mdW * 1.1 ? "md" : "full";
}

export type RasterResult = {
  canvas: { w: number; h: number };
  layers: RasterLayer[];
  missing: { key: keyof AvatarConfig; value: string }[];
  /** compat.ts: exclusions repaired for drawing (the caller decides whether to persist them) */
  repairs: Repair[];
  /** compat.ts occlusions: layers and accessories selected but not drawn for this look */
  hidden: { layers: RasterLayerId[]; accessories: string[] };
  /** eyes-closed overlay for this look and view, when one exists and passed QA (drawn only while blinking) */
  blink?: RasterLayer;
  /** V5 selection (contract §2): present only when the view has body bases with an allowed status */
  v5?: RasterV5;
};

/** Engine options. */
export type RasterEngineOptions = {
  /**
   * Also accept V5 heads and bodies with status "experimental" (dev / lab review only, never the public studio).
   * Default false: only "ok" (and "derived" heads).
   */
  experimental?: boolean;
};

/**
 * How a config resolves against the V5 data of a view (AVATAR_V5_CONTRACT.md §2). `active`: drawn as head + body;
 * otherwise the V4 composition is used and `unmet` says why (`build`: no body of this build in the view;
 * `tone`: the skin hex is not a catalogue tone; `preset`: the face fields match no preset; `head`: no head for
 * preset~tone; `body`: no body for build~tone).
 */
export type RasterV5 = {
  active: boolean;
  tone?: string;
  preset?: string;
  /** manifest keys of the chosen head / body */
  head?: string;
  body?: string;
  unmet: ("tone" | "preset" | "head" | "build" | "body")[];
};

/**
 * The raster engine over one manifest. The module exports below are the instance built on the generated
 * RASTER_MANIFEST; tests and tools build others (e.g. a synthetic 500-part catalogue).
 */
export function createRasterEngine(manifest: RasterManifest, options: RasterEngineOptions = {}) {
  const MASTERS = mastersOf(manifest);
  const EXPERIMENTAL = options.experimental === true;
  /** V5 status gate (contract §2.4) */
  const headAllowed = (h: RasterHead | undefined): h is RasterHead => !!h && (h.status === "ok" || h.status === "derived" || (EXPERIMENTAL && h.status === "experimental"));
  const bodyAllowed = (b: RasterBody | undefined): b is RasterBody => !!b && (b.status === "ok" || (EXPERIMENTAL && b.status === "experimental"));
  const MD_SCALE = manifest.tiers.md[0] / manifest.tiers.full[0];
  /** this manifest's bust canvas (unknown URLs count as one full bust image) */
  const BUST_C = bustCanvasOf(manifest);
  const PARTS: RasterPart[] = [];
  // indexes (built once, extended by addRasterData): O(1) per lookup whatever the catalogue size
  const byOption = new Map<string, RasterPart>(); // g|view|key|value[@build]
  const byTone = new Map<string, RasterPart>(); // g|view|key|value[@build]%tone (V7.1 tone variants)
  const anyBuild = new Set<string>(); // g|view|key|value: an image exists for at least one build
  const bySlot = new Map<string, RasterPart[]>(); // g|view|key
  const byGender = new Map<string, RasterPart[]>(); // g
  const boxOf = new Map<string, Box>(); // full-tier URL → box
  const thumbs: Record<string, Record<string, ManifestThumb>> = { m: {}, f: {} };
  const blinks = new Map<string, RasterBlink[]>(); // g|view
  const files = new Map<string, string>(); // published URL → content hash
  const loaded = new Set<Gender>();
  const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
    const l = m.get(k);
    if (l) l.push(v);
    else m.set(k, [v]);
  };
  for (const m of Object.values(MASTERS)) {
    for (const v of Object.values(m.views)) {
      if (!v) continue;
      boxOf.set(v.src, v.box ?? [0, 0, v.canvas.w, v.canvas.h]);
      for (const b of Object.values(v.bodies ?? {})) boxOf.set(b.src, b.box);
    }
    for (const h of Object.values(m.heads ?? {})) boxOf.set(h.src, h.box);
  }

  /** Merge parts / overlays / thumbnails (the inline manifest, or one gender's split file). Idempotent. */
  function addRasterData(data: { parts: ManifestPart[]; blinks?: ManifestBlink[]; thumbs?: Record<string, Record<string, ManifestThumb>> | Record<string, ManifestThumb>; gender?: string; files?: Record<string, string> }) {
    for (const [u, h] of Object.entries(data.files ?? {})) files.set(u, h);
    for (const q of data.parts) {
      const p: RasterPart = {
        gender: q.gender as Gender,
        key: q.key as keyof AvatarConfig,
        value: q.value,
        view: asView(q.view),
        layer: q.layer as RasterLayerId,
        src: q.src,
        box: asBox(q.box),
        ...(q.build ? { build: q.build } : {}),
        ...(q.tone ? { tone: q.tone } : {}),
        ...(q.base ? { base: q.base, baseBox: asBox(q.baseBox ?? [0, 0, MASTERS[q.gender as Gender].views[asView(q.view)]?.canvas.w ?? BUST_C.w, MASTERS[q.gender as Gender].views[asView(q.view)]?.canvas.h ?? BUST_C.h]) } : {}),
        qa: asQa(q.qa),
      };
      const id = `${p.gender}|${p.view}|${p.key}|${p.value}${p.build ? `@${p.build}` : ""}`;
      if (p.tone) {
        // tone variant (V7.1): looked up only by the V5 composition, listed as a source, never an option
        if (byTone.has(`${id}%${p.tone}`)) continue;
        byTone.set(`${id}%${p.tone}`, p);
        push(byGender, p.gender, p);
        PARTS.push(p);
        boxOf.set(p.src, p.box);
        continue;
      }
      if (byOption.has(id)) continue;
      byOption.set(id, p);
      anyBuild.add(`${p.gender}|${p.view}|${p.key}|${p.value}`);
      push(bySlot, `${p.gender}|${p.view}|${p.key}`, p);
      push(byGender, p.gender, p);
      PARTS.push(p);
      boxOf.set(p.src, p.box);
      if (p.base && p.baseBox) boxOf.set(p.base, p.baseBox);
    }
    for (const b of data.blinks ?? []) {
      const k = `${b.gender}|${asView(b.view)}`;
      if (blinks.get(k)?.some((x) => x.src === b.src)) continue;
      push(blinks, k, { gender: b.gender as Gender, view: asView(b.view), src: b.src, box: asBox(b.box), ...(b.when ? { when: b.when as RasterBlink["when"] } : {}), qa: asQa(b.qa) });
      boxOf.set(b.src, asBox(b.box));
    }
    if (data.thumbs) {
      if (data.gender) Object.assign((thumbs[data.gender] ??= {}), data.thumbs as Record<string, ManifestThumb>);
      else for (const [g, t] of Object.entries(data.thumbs as Record<string, Record<string, ManifestThumb>>)) Object.assign((thumbs[g] ??= {}), t);
    }
  }
  addRasterData(manifest);
  for (const g of GENDERS) if (!manifest.split?.[g]) loaded.add(g);

  /** True when a gender's catalogue data is available (always, unless the manifest is split and it is not loaded yet). */
  const rasterGenderLoaded = (g: Gender) => loaded.has(g);

  /** Load one gender's data of a split manifest (no-op when inline or already loaded). `fetchJson` is platform I/O. */
  async function loadRasterGender(g: Gender, fetchJson: (url: string) => Promise<unknown>): Promise<void> {
    if (loaded.has(g)) return;
    const data = (await fetchJson(manifest.split![g])) as RasterGenderData;
    if (data.gender !== g || data.version !== manifest.version) throw new Error(`raster data for ${g}: expected version ${manifest.version}, got ${data.gender}/${data.version}`);
    addRasterData({ ...data, gender: g });
    loaded.add(g);
  }

  /** The part of an option: the one drawn for `build` when registered per build, else the build-agnostic one. */
  const partFor = (g: Gender, key: keyof AvatarConfig, value: string, view: RasterView = "bust", build?: string) =>
    (build ? byOption.get(`${g}|${view}|${key}|${value}@${build}`) : undefined) ?? byOption.get(`${g}|${view}|${key}|${value}`);

  /**
   * V4 path in a view that has V5 bodies (any status): per-build parts belong to those bodies (drawn on a minimal
   * base, registered on a V5 body) and never go on the V4 master; only build-agnostic parts exist for it.
   */
  const viewHasBodies = (g: Gender, view: RasterView) => !!MASTERS[g].views[view]?.bodies;
  const v4Part = (g: Gender, key: keyof AvatarConfig, value: string, view: RasterView, build?: string): RasterPart | undefined =>
    viewHasBodies(g, view) ? byOption.get(`${g}|${view}|${key}|${value}`) : partFor(g, key, value, view, build);
  const v4Exists = (g: Gender, view: RasterView, key: keyof AvatarConfig, value: string): boolean =>
    viewHasBodies(g, view) ? byOption.has(`${g}|${view}|${key}|${value}`) : anyBuild.has(`${g}|${view}|${key}|${value}`);

  /** Content hash of a published file (any tier or thumbnail URL), when the manifest carries hashes. */
  const rasterFileHash = (url: string): string | undefined => files.get(url);
  /**
   * Opaque cache key of a published file for the app's resolver: content-addressed (same bytes → same key, any
   * change → new key). A URL without a hash (older manifest) is keyed by the manifest's asset version.
   */
  const rasterAssetKey = (url: string): string => {
    const h = files.get(url);
    return h ? `r1:${h}` : `r1:${manifest.assetVersion ?? `v${manifest.version}`}:${url}`;
  };
  /** URL with a cache-busting query (`?v=<hash>`), for HTTP caches; unchanged when no hash is known. */
  const rasterVersionedUrl = (url: string): string => {
    const h = files.get(url);
    return h ? `${url}?v=${h}` : url;
  };

  /** Every image URL of a gender (masters + parts + replacement bases). Used by tests and the build manifest. */
  const rasterSources = (g: Gender): string[] => [
    ...Object.values(MASTERS[g].views).flatMap((v) => (v ? [v.src, ...Object.values(v.bodies ?? {}).map((b) => b.src)] : [])),
    ...Object.values(MASTERS[g].heads ?? {}).map((h) => h.src),
    ...(byGender.get(g) ?? []).flatMap((p) => (p.base ? [p.src, p.base] : [p.src])),
    ...[...blinks.entries()].filter(([k]) => k.startsWith(`${g}|`)).flatMap(([, l]) => l.map((b) => b.src)),
  ];

  /** Image URLs one option needs on top of the current look (its layer, and its base when it swaps it). */
  const rasterOptionSources = (g: Gender, key: keyof AvatarConfig, value: string, view: RasterView = "bust"): string[] => {
    const p = partFor(g, key, value, view);
    return p ? (p.base ? [p.src, p.base] : [p.src]) : [];
  };

  /** Canvas box of a raster file (either tier's URL); the bust canvas for an unknown URL. */
  function rasterBox(src: string): Box {
    return boxOf.get(src) ?? boxOf.get(src.replace(/\/md\/([^/]+)$/, "/$1")) ?? [0, 0, BUST_C.w, BUST_C.h];
  }

  /**
   * Decoded size (RGBA bytes) of one raster file, at the tier its URL names (`…/md/…` = × 0.75 per side):
   * what the image costs in memory once drawn. Accepts a URL or a resolved layer. Unknown URLs count as a
   * full bust canvas (RASTER_DECODED_BYTES), so budgets stay conservative.
   */
  function rasterDecodedBytes(srcOrLayer: string | Pick<RasterLayer, "src">): number {
    const src = typeof srcOrLayer === "string" ? srcOrLayer : srcOrLayer.src;
    const [, , w, h] = rasterBox(src);
    const s = /\/md\/[^/]+$/.test(src) ? MD_SCALE : 1;
    return Math.round(w * s) * Math.round(h * s) * 4;
  }

  /** Static thumbnail of an illustrated option (generated from the assets), if any. */
  const rasterThumb = (g: Gender, key: keyof AvatarConfig, value: string): ManifestThumb | undefined => thumbs[g]?.[`${key}:${value}`];

  /** True when the gender has a master for this camera view (`full` only once a full-body master is delivered). */
  /** A V5-only view (no V4 master) exists only while it has allowed bodies: experimental bodies never open it publicly. */
  const rasterHasView = (g: Gender, view: RasterView | "face"): boolean => {
    if (view === "face") return true;
    const v = MASTERS[g].views[view];
    return !!v && (!v.v5Only || allowedBodies(g, view).length > 0);
  };

  /** True when an option really works illustrated: the master's own look, or a part that passed QA. */
  function isPublicOption(g: Gender, key: keyof AvatarConfig, value: string, view: RasterView = "bust"): boolean {
    if (!PUBLIC_KEYS.includes(key)) return false;
    if (MASTERS[g].depicts[key] === value) return true;
    return partFor(g, key, value, view)?.qa.status === "ok";
  }

  /** Values offered in the public studio for a slot (master's look first). Fewer than 2 = nothing to choose. */
  function publicOptions(g: Gender, key: keyof AvatarConfig, view: RasterView = "bust"): string[] {
    if (!PUBLIC_KEYS.includes(key)) return [];
    const own = (MASTERS[g].depicts[key] as string | undefined) ?? [];
    // a value with `~` is a variant of an option (garment variant, V7.1 colour variant), never an option of its own
    const parts = (bySlot.get(`${g}|${view}|${key}`) ?? []).filter((p) => p.qa.status === "ok" && !p.value.includes("~")).map((p) => p.value);
    return [...new Set([own, ...parts].flat())];
  }

  /**
   * The master's own look applied on top of a config (lets the user align the config with the illustration).
   * `reference` supplies the morphology the master stands for (face, eyes, nose… = the base defaults).
   */
  function masterLook(c: AvatarConfig, reference: AvatarConfig): AvatarConfig {
    const m = MASTERS[c.gender];
    const out: AvatarConfig = { ...c, accessories: c.accessories.filter((a) => !BUST_ACCESSORIES.includes(a)) };
    for (const k of BUST_KEYS) (out as Record<string, unknown>)[k] = m.depicts[k] ?? reference[k];
    // a full-body master may also depict the lower body (bottom, shoes…): its look includes them
    for (const k of FULL_KEYS) if (!BUST_KEYS.includes(k) && m.depicts[k] !== undefined) (out as Record<string, unknown>)[k] = m.depicts[k];
    return out;
  }

  /** The look the public studio shows: the master, plus the user's choices where they are public options. */
  function publicLook(c: AvatarConfig, reference: AvatarConfig): AvatarConfig {
    const out = masterLook(c, reference);
    for (const k of PUBLIC_KEYS) if (isPublicOption(c.gender, k, c[k] as string)) (out as Record<string, unknown>)[k] = c[k];
    return out;
  }

  /** Random look among the public options only. */
  function randomPublic(c: AvatarConfig, reference: AvatarConfig, rand: () => number = Math.random): AvatarConfig {
    const out = masterLook(c, reference);
    for (const k of PUBLIC_KEYS) {
      const opts = publicOptions(c.gender, k);
      if (opts.length > 1) (out as Record<string, unknown>)[k] = opts[Math.floor(rand() * opts.length)];
    }
    return out;
  }

  /** True when the option can be shown illustrated in a view (it is the master's own look, or a part image exists). */
  function rasterHas(g: Gender, key: keyof AvatarConfig, value: string, base: AvatarConfig, view: RasterView = "bust"): boolean {
    const keys = KEYS[view];
    if (!keys.includes(key) && key !== "accessories") return false;
    const exists = v4Exists(g, view, key, value);
    if (key === "accessories") return !ACCESSORY_IDS[view].includes(value) || exists;
    const m = MASTERS[g];
    const shown = (m.depicts[key] as string | undefined) ?? (base[key] as string);
    return shown.toLowerCase() === value.toLowerCase() || exists;
  }

  const partLayer = (p: RasterPart, src: string, [x, y, w, h]: Box): RasterLayer => ({ id: p.layer, src, x, y, w, h, rig: p.rig ?? "upper" });

  /** Eyes-closed overlay for a look and view: the first QA-accepted one whose `when` matches the config. */
  function rasterBlink(c: AvatarConfig, view: RasterView = "bust"): RasterLayer | undefined {
    const b = (blinks.get(`${c.gender}|${view}`) ?? []).find((x) => x.qa.status === "ok" && Object.entries(x.when ?? {}).every(([k, v]) => (c as Record<string, unknown>)[k] === v));
    if (!b) return undefined;
    const [x, y, w, h] = b.box;
    return { id: "eyesClosed", src: b.src, x, y, w, h, rig: "head" };
  }

  /* ───────────── V5: independent head and body (AVATAR_V5_CONTRACT.md §2) ───────────── */

  /** Body bases of a view that pass the status gate. */
  const allowedBodies = (g: Gender, view: RasterView): RasterBody[] => Object.values(MASTERS[g].views[view]?.bodies ?? {}).filter(bodyAllowed);
  /** True when a view composes V5 bodies for this engine (it has body bases with an allowed status). */
  const rasterHasBodies = (g: Gender, view: RasterView = "bust"): boolean => allowedBodies(g, view).length > 0;
  /** The V5 body of a build in a tone for a view, when one passes the status gate (contract §2.3). */
  const rasterBody = (g: Gender, view: RasterView, build: string, tone: string): RasterBody | undefined => {
    const bodies = MASTERS[g].views[view]?.bodies ?? {};
    const byBuild = bodies[build];
    return [bodies[`${build}~${tone}`], byBuild?.tone === tone && byBuild.build === build ? byBuild : undefined].find(bodyAllowed);
  };
  /** The V5 head of a preset in a tone, when it passes the status gate. */
  const rasterHead = (g: Gender, preset: string, tone: string): RasterHead | undefined => {
    const h = MASTERS[g].heads?.[`${preset}~${tone}`];
    return headAllowed(h) ? h : undefined;
  };
  /** V5 heads that pass the status gate. */
  const allowedHeads = (g: Gender): RasterHead[] => Object.values(MASTERS[g].heads ?? {}).filter(headAllowed);

  /**
   * The V5 selection of a config in a view (contract §2.1–2.4); undefined when the view has no allowed bodies (V4).
   * Pass the config after compat repairs (composeRaster does).
   */
  function rasterV5(c: AvatarConfig, view: RasterView = "bust"): RasterV5 | undefined {
    const v = MASTERS[c.gender].views[view];
    if (!v || !rasterHasBodies(c.gender, view)) return undefined;
    // 1. tone: the catalogue tone whose hex is exactly the config's skin (an off-catalogue hex never selects V5)
    const tone = studioSwatchOf("skin", c.skin)?.id;
    // 2. preset: the face fields' preset
    const preset = presetOf(c)?.id;
    // 3. head and body
    const head = tone && preset ? rasterHead(c.gender, preset, tone) : undefined;
    const body = tone ? rasterBody(c.gender, view, c.build, tone) : undefined;
    const unmet: RasterV5["unmet"] = [];
    if (!tone) unmet.push("tone");
    if (!preset) unmet.push("preset");
    if (!headAllowed(head)) unmet.push("head");
    if (!allowedBodies(c.gender, view).some((b) => b.build === c.build)) unmet.push("build");
    if (!body) unmet.push("body");
    // 4. activation: head AND body exist with an allowed status
    const active = headAllowed(head) && !!body;
    return { active, ...(tone ? { tone } : {}), ...(preset ? { preset } : {}), ...(active ? { head: head.key, body: body.key } : {}), unmet };
  }

  /** Config keys V5 resolves through the chosen head (preset, tone) and body (build, tone): never parts. */
  const V5_SELECTED = new Set<keyof AvatarConfig>(["skin", "build", "face", "eyes", "brows", "nose", "lips"]);
  /** Keys a V5 head or body never depicts: drawn only by a part (the beard "none" needs none). */
  const V5_PART_ONLY = new Set<keyof AvatarConfig>(["hair", "beard", "top", "bottom", "shoes"]);
  /** A head-group part of an option: registered on the bust view, build-agnostic, on a head-group layer. */
  const headPart = (g: Gender, key: keyof AvatarConfig, value: string, tone?: string): RasterPart | undefined => {
    const p = (tone ? byTone.get(`${g}|bust|${key}|${value}%${tone}`) : undefined) ?? byOption.get(`${g}|bust|${key}|${value}`);
    return p && HEAD_GROUP.has(p.layer) ? p : undefined;
  };
  /** A body part of an option in a view: only the version drawn for exactly this build (contract §2.5). */
  const bodyPart = (g: Gender, view: RasterView, key: keyof AvatarConfig, value: string, build: string, tone?: string): RasterPart | undefined => {
    const p = (tone ? byTone.get(`${g}|${view}|${key}|${value}@${build}%${tone}`) : undefined) ?? byOption.get(`${g}|${view}|${key}|${value}@${build}`);
    return p && !HEAD_GROUP.has(p.layer) ? p : undefined;
  };

  /** V5 composition (contract §2.5): body base, head + head group through `body.head`, garments of this build only. */
  function composeV5(c: AvatarConfig, compat: ReturnType<typeof checkCompat>, reference: AvatarConfig, view: RasterView, v: RasterViewInfo, sel: RasterV5): RasterResult {
    const g = c.gender;
    const body = (v.bodies ?? {})[sel.body as string];
    const head = (MASTERS[g].heads ?? {})[sel.head as string];
    const T = body.head;
    const hiddenLayers = new Set(compat.hiddenLayers);
    const [bx, by, bw, bh] = body.box;
    const [hx, hy, hw, hh] = head.box;
    const layers: RasterLayer[] = [
      { id: "base", src: body.src, x: bx, y: by, w: bw, h: bh, rig: "upper" },
      { id: "head", src: head.src, x: hx, y: hy, w: hw, h: hh, rig: "upper", transform: [...T] },
    ];
    const missing: RasterResult["missing"] = [];
    const add = (p: RasterPart) => {
      if (hiddenLayers.has(p.layer)) return;
      const l = partLayer(p, p.src, p.box);
      layers.push(HEAD_GROUP.has(p.layer) ? { ...l, transform: [...T] } : l);
    };
    // V7.1 (optional, backwards compatible): colour variants of parts, value `${style}~${colourId}` (pre-baked
    // recolours): hair and beard in the hair colour, garments in their garment colour. A colour slot counts as shown
    // when every layer it colours is the variant of the chosen colour, or when nothing is recoloured and the head /
    // body / master depicts that colour (the rule before V7.1).
    const COLOUR_OF: Partial<Record<keyof AvatarConfig, keyof AvatarConfig>> = { hair: "hairColor", beard: "hairColor", top: "topColor", bottom: "bottomColor", shoes: "shoesColor" };
    const COLOUR_SLOTS = new Set(Object.values(COLOUR_OF));
    const colourId = (slot: keyof AvatarConfig): string | undefined => {
      const hex = String(c[slot]).toUpperCase();
      return (slot === "hairColor" ? studioSwatchOf("hairColor", hex)?.id : GARMENT_COLORS.find((s) => s.hex.toUpperCase() === hex)?.id) ?? undefined;
    };
    const coloured = new Map<keyof AvatarConfig, boolean[]>();
    const mark = (key: keyof AvatarConfig, recoloured: boolean) => {
      const slot = COLOUR_OF[key];
      if (slot) coloured.set(slot, [...(coloured.get(slot) ?? []), recoloured]);
    };
    const colourAt = new Map<keyof AvatarConfig, number>(); // position of each colour slot in `missing` (order as before)
    for (const key of KEYS[view]) {
      if (V5_SELECTED.has(key)) continue;
      if (COLOUR_SLOTS.has(key)) {
        colourAt.set(key, missing.length);
        continue;
      }
      const val = c[key] as string;
      const cid = COLOUR_OF[key] ? colourId(COLOUR_OF[key]!) : undefined;
      if (cid) {
        const variant = key === "hair" || key === "beard" ? headPart(g, key, `${val}~${cid}`, sel.tone) : bodyPart(g, view, key, `${val}~${cid}`, c.build, sel.tone);
        if (variant) {
          add(variant);
          mark(key, true);
          continue;
        }
      }
      if (key === "top" || key === "bottom" || key === "shoes") {
        // garments: only the version drawn for this build, in this view (no build-agnostic fallback, no V4 reduced base)
        const variant = key === "top" && compat.variants.top ? bodyPart(g, view, key, `${val}~${compat.variants.top}`, c.build, sel.tone) : undefined;
        const p = variant ?? bodyPart(g, view, key, val, c.build, sel.tone);
        if (p) {
          add(p);
          mark(key, false);
        } else if (body.depicts?.[key] !== val) missing.push({ key, value: val });
        else mark(key, false); // the base wears it: nothing to add, in the base's colour
        continue;
      }
      const p = headPart(g, key, val, sel.tone);
      if (p) {
        add(p);
        mark(key, false);
        continue;
      }
      if (V5_PART_ONLY.has(key)) {
        if (head.depicts?.[key] === val) {
          mark(key, false); // drawn by the head itself, in the head's colour
          continue;
        }
        if (!(key === "beard" && val === "none")) missing.push({ key, value: val });
        continue;
      }
      // colours, ears, expression: what the V4 master stands for (depicts / reference), or missing
      const shown = (MASTERS[g].depicts[key] as string | undefined) ?? (reference[key] as string);
      if (String(shown).toLowerCase() !== String(val).toLowerCase()) missing.push({ key, value: val });
    }
    // colour slots, inserted where the loop met them (descending positions keep the earlier ones valid)
    for (const [slot, at] of [...colourAt.entries()].sort((a, b) => b[1] - a[1])) {
      const marks = coloured.get(slot) ?? [];
      const shown = (head.depicts?.[slot] ?? body.depicts?.[slot] ?? MASTERS[g].depicts[slot] ?? reference[slot]) as string;
      const depicted = String(shown).toLowerCase() === String(c[slot]).toLowerCase();
      const ok = marks.length > 0 && marks.every(Boolean) ? true : depicted && !marks.some(Boolean);
      if (!ok) missing.splice(at, 0, { key: slot, value: c[slot] as string });
    }
    for (const a of c.accessories) {
      if (compat.hiddenAccessories.includes(a)) continue; // occluded: not drawn, and not "missing" either
      const p = headPart(g, "accessories", a, sel.tone) ?? bodyPart(g, view, "accessories", a, c.build, sel.tone);
      if (p) add(p);
      else if (ACCESSORY_IDS[view].includes(a) || anyBuild.has(`${g}|${view}|accessories|${a}`)) missing.push({ key: "accessories", value: a });
    }
    layers.sort((a, b) => rasterLayerZ(a.id) - rasterLayerZ(b.id));
    const lids = rasterBlink(c, "bust");
    const blink = lids ? { ...lids, transform: [...T] as Affine } : undefined;
    return { canvas: v.canvas, layers, missing, repairs: compat.repairs, hidden: { layers: compat.hiddenLayers, accessories: compat.hiddenAccessories }, ...(blink ? { blink } : {}), v5: sel };
  }

  /**
   * Resolve a config to ordered image layers for a view (default bust; "full" needs a full-body master, see
   * rasterHasView). Values without an illustration are reported in `missing` (the UI must say so) instead of
   * being silently drawn as something else.
   *
   * V5 (AVATAR_V5_CONTRACT.md §2): when the view has body bases and the config's head (preset~tone) and body
   * (build[~tone]) both exist with an allowed status, the look is drawn as body + head group (composeV5).
   * Otherwise the V4 composition below runs unchanged; in a view with bodies it also reports `build` missing unless
   * the master itself depicts that build (the V4 master is not the chosen body: never passed off as it).
   */
  function composeRaster(input: AvatarConfig, reference: AvatarConfig, view: RasterView = "bust"): RasterResult {
    const v = MASTERS[input.gender].views[view];
    if (!v) throw new Error(`no ${view} master for gender ${input.gender} (check rasterHasView first)`);
    const compat = checkCompat(input, view);
    const c = compat.config;
    const sel = rasterV5(c, view);
    if (sel?.active) return composeV5(c, compat, reference, view, v, sel);
    const hiddenLayers = new Set(compat.hiddenLayers);
    const [vx, vy, vw, vh] = v.box ?? [0, 0, v.canvas.w, v.canvas.h];
    const layers: RasterLayer[] = [{ id: "base", src: v.src, x: vx, y: vy, w: vw, h: vh, rig: "upper" }];
    const missing: RasterResult["missing"] = [];
    for (const key of KEYS[view]) {
      const val = c[key] as string;
      if (rasterHas(c.gender, key, val, reference, view)) {
        // a garment variant chosen by a compat rule (top tucked into leggings), when its art exists
        const variant = key === "top" && compat.variants.top ? v4Part(c.gender, key, `${val}~${compat.variants.top}`, view, c.build) : undefined;
        const p = variant ?? v4Part(c.gender, key, val, view, c.build);
        if (p && hiddenLayers.has(p.layer)) continue;
        // drawn only for other builds (garments-per-build): not illustrated for this body
        if (!p && v4Exists(c.gender, view, key, val)) missing.push({ key, value: val });
        if (p) {
          layers.push(partLayer(p, p.src, p.box));
          if (p.base) {
            const [x, y, w, h] = p.baseBox ?? [0, 0, v.canvas.w, v.canvas.h];
            layers[0] = { ...layers[0], src: p.base, x, y, w, h };
          }
        }
      } else missing.push({ key, value: val });
    }
    for (const a of c.accessories) {
      if (compat.hiddenAccessories.includes(a)) continue; // occluded: not drawn, and not "missing" either
      if (!rasterHas(c.gender, "accessories", a, reference, view)) missing.push({ key: "accessories", value: a });
      else {
        const p = v4Part(c.gender, "accessories", a, view, c.build);
        if (p && !hiddenLayers.has(p.layer)) layers.push(partLayer(p, p.src, p.box));
        else if (!p && v4Exists(c.gender, view, "accessories", a)) missing.push({ key: "accessories", value: a });
      }
    }
    layers.sort((a, b) => rasterLayerZ(a.id) - rasterLayerZ(b.id));
    const blink = rasterBlink(c, view);
    if (sel && MASTERS[c.gender].depicts.build !== c.build && !missing.some((m) => m.key === "build")) missing.push({ key: "build", value: c.build });
    // a V5-only view has no V4 master: its base carries a generated head, never the chosen face. Say what is unmet.
    if (v.v5Only && sel) {
      const UNMET: Record<string, keyof AvatarConfig> = { tone: "skin", preset: "face", head: "face", build: "build", body: "build" };
      for (const u of sel.unmet) {
        const key = UNMET[u];
        if (key && !missing.some((m) => m.key === key)) missing.push({ key, value: c[key] as string });
      }
    }
    return { canvas: v.canvas, layers, missing, repairs: compat.repairs, hidden: { layers: compat.hiddenLayers, accessories: compat.hiddenAccessories }, ...(blink ? { blink } : {}), ...(sel ? { v5: sel } : {}) };
  }

  /** V5 files a browsed slot may swap in: bodies of other builds / heads of other presets, in the current tone. */
  function v5Soon(c: AvatarConfig, browsing: keyof AvatarConfig, view: RasterView, sel: RasterV5): string[] {
    const g = c.gender;
    if (browsing === "build") return allowedBodies(g, view).filter((b) => b.tone === sel.tone).map((b) => b.src);
    if (browsing === "skin")
      return [...allowedHeads(g).filter((h) => h.preset === sel.preset).map((h) => h.src), ...allowedBodies(g, view).filter((b) => b.build === c.build).map((b) => b.src)];
    if (browsing === "face" || browsing === "eyes" || browsing === "brows" || browsing === "nose" || browsing === "lips") return allowedHeads(g).filter((h) => h.tone === sel.tone).map((h) => h.src);
    // head-group parts live on the bust view
    return view === "bust" ? [] : (bySlot.get(`${g}|bust|${browsing}`) ?? []).filter((p) => HEAD_GROUP.has(p.layer)).map((p) => p.src);
  }

  /**
   * Loading plan, most urgent first. Nothing is preloaded wholesale:
   * - `now`: the layers on screen (decode before swapping them in, so the stage never shows a blank layer);
   * - `soon`: the illustrated options of the category being browsed (network prefetch only: ~100 KB each, no
   *   decoded bitmap until the user shows intent on a tile), and the eyes-closed overlay of the look.
   */
  function rasterPlan(c: AvatarConfig, reference: AvatarConfig, browsing?: keyof AvatarConfig, view: RasterView = "bust"): { now: string[]; soon: string[] } {
    const r = composeRaster(c, reference, view);
    const now = r.layers.map((l) => l.src);
    const onScreen = new Set(now);
    const soon = [
      ...(browsing ? (bySlot.get(`${c.gender}|${view}|${browsing}`) ?? []).flatMap((p) => (p.base ? [p.src, p.base] : [p.src])) : []),
      ...(browsing && r.v5?.active ? v5Soon(c, browsing, view, r.v5) : []),
      ...(r.blink ? [r.blink.src] : []),
    ].filter((s) => !onScreen.has(s));
    return { now, soon: [...new Set(soon)] };
  }

  /**
   * Selective prefetch (editor): for the options next to the selected one in `options` (the tab's display order),
   * nearest first, alternating after / before, at most `radius` on each side, the files each would ADD to the
   * current look (its own layer, a swapped base, another body or head). Never every variant of a slot: feed it to
   * loading.ts planLoading `neighbours` (fetched at md, decoded only on intent). String-valued keys only.
   */
  function rasterNeighbours(c: AvatarConfig, reference: AvatarConfig, key: keyof AvatarConfig, options: readonly string[], radius = 2, view: RasterView = "bust"): string[][] {
    const onScreen = new Set(composeRaster(c, reference, view).layers.map((l) => l.src));
    return neighbourIndices(options.length, options.indexOf(c[key] as string), radius).map((j) =>
      composeRaster({ ...c, [key]: options[j] } as AvatarConfig, reference, view)
        .layers.map((l) => l.src)
        .filter((s) => !onScreen.has(s)),
    );
  }

  /** Camera framings on the raster canvas (4:5, same aspect as the stage). `full` needs a full-body master. */
  function rasterFrame(view: "face" | "bust" | "full", g: Gender): string {
    if (view === "full") {
      const v = MASTERS[g].views.full;
      if (!v) throw new Error(`no full-body master for gender ${g} (check rasterHasView(g, "full"))`);
      const a = v.anchors as RasterBodyAnchors;
      const span = a.ground[1] - a.top[1];
      const y0 = a.top[1] - 0.05 * span;
      const h = span * 1.1;
      const w = h * 0.8;
      return `${(a.ground[0] - w / 2).toFixed(1)} ${y0.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
    }
    const a = MASTERS[g].anchors;
    const { w: W } = MASTERS[g].canvas;
    const cx = (a.eyeL[0] + a.eyeR[0]) / 2;
    // the face framing is anchor-based: on a wide canvas it falls inside the face crop (rasterViewCrop) by itself
    if (view === "face") {
      const y0 = a.top[1] - 45;
      const h = a.chin[1] + 95 - y0;
      const w = h * 0.8;
      return `${(cx - w / 2).toFixed(1)} ${y0.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
    }
    // A fixed head-space-wide frame (BUST_FRAME_W) centred on the face axis (`top` = highest opaque pixel ON the face
    // axis), kept inside the canvas. Legacy 1024-wide canvas: the clamp range is [0, 0], so the frame is the former
    // one byte for byte. Wide 1536 canvas (everything shifted by +256): x0 = 256, same size and eye position in frame.
    const w = Math.min(W, BUST_FRAME_W);
    const h = w * 1.25;
    const x0 = Math.min(Math.max(a.top[0] - w / 2, 0), W - w);
    // Chest line (optional, V6 wide busts): same width, aspect and x0, but the frame's bottom edge sits on `chestY`, so
    // the cut of the art is the edge of the frame. If that would put the face's top (`top`) above the frame, keep the
    // default top (top − 55) instead: the head is never cut; the chest line then falls inside the frame.
    // Absent `chestY` (every manifest before V6): the expression below is the former one, byte for byte.
    const chestY = MASTERS[g].views.bust.chestY;
    const y0 = chestY !== undefined && chestY - h <= a.top[1] ? chestY - h : a.top[1] - 55;
    return `${+x0.toFixed(1)} ${y0.toFixed(1)} ${w} ${h}`;
  }

  /**
   * Region of the bust canvas a view shows as its own canvas: `face` = the central head-space crop of the bust
   * (x 256–1280 on a 1536-wide bust; the whole canvas on a legacy one), `bust` / `full` = their whole canvas.
   * Not a third canvas: the face view draws the bust plan, clipped to this box.
   */
  function rasterViewCrop(view: "face" | "bust" | "full", g: Gender): Box {
    if (view === "full") {
      const v = MASTERS[g].views.full;
      if (!v) throw new Error(`no full-body master for gender ${g} (check rasterHasView(g, "full"))`);
      return [0, 0, v.canvas.w, v.canvas.h];
    }
    const b = MASTERS[g].views.bust;
    if (view === "bust") return [0, 0, b.canvas.w, b.canvas.h];
    const w = Math.min(b.canvas.w, BUST_FRAME_W);
    const [dx, dy] = b.origin ?? [Math.round((b.canvas.w - w) / 2 / 4) * 4, 0];
    return [dx, dy, w, b.canvas.h - dy];
  }

  return {
    RASTER_MASTERS: MASTERS,
    RASTER_PARTS: PARTS,
    addRasterData,
    loadRasterGender,
    rasterGenderLoaded,
    rasterSources,
    rasterOptionSources,
    rasterFileHash,
    rasterAssetKey,
    rasterVersionedUrl,
    rasterBox,
    rasterDecodedBytes,
    rasterThumb,
    rasterHasView,
    isPublicOption,
    publicOptions,
    masterLook,
    publicLook,
    randomPublic,
    rasterHas,
    rasterBlink,
    composeRaster,
    rasterPlan,
    rasterNeighbours,
    rasterFrame,
    rasterViewCrop,
    rasterV5,
    rasterHasBodies,
    rasterBody,
    rasterHead,
    /** true when this instance also accepts "experimental" V5 heads and bodies (dev / lab) */
    experimental: EXPERIMENTAL,
  };
}

export type RasterEngine = ReturnType<typeof createRasterEngine>;

/** Content version of the published raster files (manifest `assetVersion`). */
export const RASTER_ASSET_VERSION: string | undefined = RASTER_MANIFEST.assetVersion;

/** Published derived colour layers (manifest `derived`). */
export const RASTER_DERIVED: readonly RasterDerivedLayer[] = RASTER_MANIFEST.derived ?? [];

/**
 * The published file of a derived colour layer: pass colour.ts colourAvailability(...).layer (or any record with
 * gender, slot, id). undefined when that colour is not published (rendered by the master, or needs a render).
 */
export const rasterDerived = (l: { gender: string; slot: string; id: string | null }, view = "bust"): RasterDerivedLayer | undefined =>
  RASTER_DERIVED.find((d) => d.gender === l.gender && d.slot === l.slot && d.id === l.id && d.view === view);

const ENGINE: RasterEngine = createRasterEngine(RASTER_MANIFEST);

/** Measured masters per gender (from masters.json via the manifest): bust fields flattened, every view in `views`. */
export const RASTER_MASTERS: Record<Gender, RasterMaster> = ENGINE.RASTER_MASTERS;
/**
 * Part images, from the generated manifest (one line per part in scripts/avatar/parts.json). Each is extracted
 * from a ChatGPT variant with scripts/avatar/extract_layer.py (registered on the master, then masked), so it
 * sits on the master canvas, and carries its QA verdict. Grows in place when a split gender is loaded.
 */
export const RASTER_PARTS: RasterPart[] = ENGINE.RASTER_PARTS;
export const {
  addRasterData,
  loadRasterGender,
  rasterGenderLoaded,
  rasterSources,
  rasterOptionSources,
  rasterFileHash,
  rasterAssetKey,
  rasterVersionedUrl,
  rasterBox,
  rasterDecodedBytes,
  rasterThumb,
  rasterHasView,
  isPublicOption,
  publicOptions,
  masterLook,
  publicLook,
  randomPublic,
  rasterHas,
  rasterBlink,
  composeRaster,
  rasterPlan,
  rasterNeighbours,
  rasterFrame,
  rasterViewCrop,
  rasterV5,
  rasterHasBodies,
  rasterBody,
  rasterHead,
} = ENGINE;
