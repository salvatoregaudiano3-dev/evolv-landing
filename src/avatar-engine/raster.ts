/**
 * Raster (illustrated) layer support. Pure data + maths, no DOM: the web renders it with SVG <image>,
 * React Native can render the same layers with Skia <Image> on the same anchors.
 *
 * Raster assets live on their own canvas per camera view (the ChatGPT masters: bust = 1024 × 1536; an optional
 * full-body master brings its own canvas). They do NOT share the vector engine's 1000 × 2000 space: framings and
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
import type { Gender } from "./catalog.ts";
import type { AvatarConfig } from "./config.ts";
import type { Rig } from "./types.ts";
import { blinkAt } from "./animation.ts";
import { RASTER_LAYER_ORDER, type RasterLayerName } from "./asset-schema.ts";
import { checkCompat, type Repair } from "./compat.ts";
import { RASTER_MANIFEST } from "./raster-manifest.ts";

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
};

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
};

/** Rectangle on the raster canvas: [x, y, w, h] in canvas pixels (multiples of 4, so × 0.75 stays integer). */
export type Box = [number, number, number, number];

/** Raster layer ids: the vector LayerIds plus the master base, the eyes-closed overlay and the full-figure extras (asset-schema.ts). */
export type RasterLayerId = RasterLayerName;

/**
 * One image layer, already resolved for a config. Coordinates are raster-canvas pixels at every tier: the
 * image file covers exactly x, y, w, h (a cropped part: its box; the master: the whole canvas).
 */
export type RasterLayer = { id: RasterLayerId; src: string; x: number; y: number; w: number; h: number; rig: Rig };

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

type ManifestPart = { gender: string; key: string; value: string; view?: string; build?: string; layer: string; src: string; box: number[]; base?: string; baseBox?: number[]; qa: { status: string; failures: string[] } };
type ManifestBlink = { gender: string; view: string; layer: string; src: string; box: number[]; when?: Record<string, string>; qa: { status: string; failures: string[] } };
type ManifestThumb = { src: string; color: string };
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
  masters: Record<string, { depicts: Record<string, string>; views: Record<string, { src: string; canvas: number[]; anchors: Record<string, number[]> }> }>;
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

/** Bust canvas (the manifest `tiers.full`): unknown URLs and budgets default to it. */
const BUST = { w: 1024, h: 1536 };

const GENDERS: Gender[] = ["m", "f"];
const asBox = (b: number[]): Box => [b[0], b[1], b[2], b[3]];
const asPt = (p: number[]): Pt => [p[0], p[1]];
const asView = (v: string | undefined): RasterView => (v === "full" ? "full" : "bust");
const asQa = (q: { status: string; failures: string[] }): RasterPart["qa"] => ({ status: q.status === "ok" ? "ok" : "needs-fix", failures: q.failures });

function mastersOf(manifest: RasterManifest): Record<Gender, RasterMaster> {
  const out = {} as Record<Gender, RasterMaster>;
  for (const g of GENDERS) {
    const m = manifest.masters[g];
    if (!m?.views.bust) throw new Error(`raster manifest: no bust master for ${g}`);
    const views = {} as RasterMaster["views"];
    for (const [name, v] of Object.entries(m.views)) {
      const anchors = Object.fromEntries(Object.entries(v.anchors).map(([k, p]) => [k, asPt(p)])) as RasterViewInfo["anchors"];
      views[asView(name)] = { view: asView(name), canvas: { w: v.canvas[0], h: v.canvas[1] }, src: v.src, anchors };
    }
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
    };
  }
  return out;
}

/** Decoded size of a full-canvas raster image (RGBA 1024 × 1536): the worst case for one bust layer (a master base). */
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
};

/**
 * The raster engine over one manifest. The module exports below are the instance built on the generated
 * RASTER_MANIFEST; tests and tools build others (e.g. a synthetic 500-part catalogue).
 */
export function createRasterEngine(manifest: RasterManifest) {
  const MASTERS = mastersOf(manifest);
  const MD_SCALE = manifest.tiers.md[0] / manifest.tiers.full[0];
  const PARTS: RasterPart[] = [];
  // indexes (built once, extended by addRasterData): O(1) per lookup whatever the catalogue size
  const byOption = new Map<string, RasterPart>(); // g|view|key|value[@build]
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
  for (const m of Object.values(MASTERS)) for (const v of Object.values(m.views)) if (v) boxOf.set(v.src, [0, 0, v.canvas.w, v.canvas.h]);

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
        ...(q.base ? { base: q.base, baseBox: asBox(q.baseBox ?? [0, 0, MASTERS[q.gender as Gender].views[asView(q.view)]?.canvas.w ?? BUST.w, MASTERS[q.gender as Gender].views[asView(q.view)]?.canvas.h ?? BUST.h]) } : {}),
        qa: asQa(q.qa),
      };
      const id = `${p.gender}|${p.view}|${p.key}|${p.value}${p.build ? `@${p.build}` : ""}`;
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
    ...Object.values(MASTERS[g].views).flatMap((v) => (v ? [v.src] : [])),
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
    return boxOf.get(src) ?? boxOf.get(src.replace(/\/md\/([^/]+)$/, "/$1")) ?? [0, 0, BUST.w, BUST.h];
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
  const rasterHasView = (g: Gender, view: RasterView | "face"): boolean => (view === "face" ? true : !!MASTERS[g].views[view]);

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
    const parts = (bySlot.get(`${g}|${view}|${key}`) ?? []).filter((p) => p.qa.status === "ok").map((p) => p.value);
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
    const exists = anyBuild.has(`${g}|${view}|${key}|${value}`);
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

  /**
   * Resolve a config to ordered image layers for a view (default bust; "full" needs a full-body master, see
   * rasterHasView). Values without an illustration are reported in `missing` (the UI must say so) instead of
   * being silently drawn as something else.
   */
  function composeRaster(input: AvatarConfig, reference: AvatarConfig, view: RasterView = "bust"): RasterResult {
    const v = MASTERS[input.gender].views[view];
    if (!v) throw new Error(`no ${view} master for gender ${input.gender} (check rasterHasView first)`);
    const compat = checkCompat(input, view);
    const c = compat.config;
    const hiddenLayers = new Set(compat.hiddenLayers);
    const layers: RasterLayer[] = [{ id: "base", src: v.src, x: 0, y: 0, w: v.canvas.w, h: v.canvas.h, rig: "upper" }];
    const missing: RasterResult["missing"] = [];
    for (const key of KEYS[view]) {
      const val = c[key] as string;
      if (rasterHas(c.gender, key, val, reference, view)) {
        // a garment variant chosen by a compat rule (top tucked into leggings), when its art exists
        const variant = key === "top" && compat.variants.top ? partFor(c.gender, key, `${val}~${compat.variants.top}`, view, c.build) : undefined;
        const p = variant ?? partFor(c.gender, key, val, view, c.build);
        if (p && hiddenLayers.has(p.layer)) continue;
        // drawn only for other builds (garments-per-build): not illustrated for this body
        if (!p && anyBuild.has(`${c.gender}|${view}|${key}|${val}`)) missing.push({ key, value: val });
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
        const p = partFor(c.gender, "accessories", a, view, c.build);
        if (p && !hiddenLayers.has(p.layer)) layers.push(partLayer(p, p.src, p.box));
        else if (!p && anyBuild.has(`${c.gender}|${view}|accessories|${a}`)) missing.push({ key: "accessories", value: a });
      }
    }
    layers.sort((a, b) => rasterLayerZ(a.id) - rasterLayerZ(b.id));
    const blink = rasterBlink(c, view);
    return { canvas: v.canvas, layers, missing, repairs: compat.repairs, hidden: { layers: compat.hiddenLayers, accessories: compat.hiddenAccessories }, ...(blink ? { blink } : {}) };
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
      ...(r.blink ? [r.blink.src] : []),
    ].filter((s) => !onScreen.has(s));
    return { now, soon: [...new Set(soon)] };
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
    if (view === "face") {
      const y0 = a.top[1] - 45;
      const h = a.chin[1] + 95 - y0;
      const w = h * 0.8;
      return `${(cx - w / 2).toFixed(1)} ${y0.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
    }
    const w = W;
    const h = w * 1.25;
    return `0 ${(a.top[1] - 55).toFixed(1)} ${w} ${h}`;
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
    rasterFrame,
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
  rasterFrame,
} = ENGINE;
