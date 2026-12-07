/**
 * Adapter: binds the vendored engine snapshot (`vendor/`, landing branch `claude/evolv-avatar-25d-v03`, raster
 * manifest v3) to `AvatarEnginePort`.
 *
 * Destination in evolv-app: `packages/avatar-engine/src/adapter-v04.ts` (next to `adapter-v03.ts`), then point
 * `createAvatarEngine` in `src/index.ts` at `createAvatarEngineV04`. Written in the landing repository
 * (`integration/evolv-app/`), verified there only by running the app's own conformance suite on a scratch copy.
 *
 * What changed upstream since v03, and how it is mapped (INTEGRATION.md, "Writing the next adapter"):
 * - cropped layers: every part file covers only its `box` on the canvas. Layers carry that box; `pixelWidth/Height`
 *   are the size of the file at the chosen tier (box × tier scale; boxes are multiples of 4, so md = × 0.75 is
 *   exact). `croppedLayers: true`;
 * - the raster engine is an instance over a manifest (`createRasterEngine`), so this adapter never reads the
 *   engine's module-level raster state and can be built over another manifest (tests, tools);
 * - per-gender split manifest (`manifest.split`): `ready(gender)` loads that gender's data file through the
 *   injected `loadManifest` (`lazyManifest: true`); before that, the gender's synchronous calls throw;
 * - full-figure masters (`views.full`): the `full` view becomes illustrated when BOTH bases have one (the port
 *   declares illustrated views for every gender at once); an option is illustrated only when it is drawn, with
 *   accepted art, in every illustrated view that shows its slot;
 * - eyes-closed overlays (`manifest.blinks`): exposed by the extension `overlays()`; port v1 has no field to hand
 *   an overlay to the app, so the illustrated blink clip stays "planned" and says exactly why;
 * - availability: "illustrated" = accepted raster art; otherwise "vector" while the procedural prototype is
 *   exposed (`vector !== false`), "planned" when it is not (then nothing at all can draw the value).
 * - derived colour layers (manifest `derived`, engine colour.ts): published iris recolours are merged into the raster
 *   engine as parts (key = slot, value = catalogue hex), so eye colours are illustrated options drawn by
 *   `resolveLayers` like any part, and listed in `assets.list()`;
 * - engine V5 (AVATAR_V5_CONTRACT.md, independent head and body): head-group layers carry `transform` (affine, bust
 *   canvas units → the plan's canvas; type `AvatarLayerV5`, not in port v1); heads and bodies are listed by
 *   `rasterSources`, so `assets.list()` and the bundler include them. Only "ok" V5 art is used (no experimental
 *   option here). implemented-untested: no V5 art exists yet and nothing was rendered on a device;
 * - editor extension (editor-port.ts, not part of port v1): `editor(config, view)` = the engine's V4 editor model
 *   (working / fixed / planned options, proven by plan diff) with thumbnails resolved through the app's resolver,
 *   `applyOption`, `colours`.
 */
import { err, ok } from "@evolv/contracts";
import type { AppError, AvatarAssetAvailability, AvatarConfigV1, AvatarDocument, AvatarGender, AvatarView, Result } from "@evolv/contracts";
import SOURCE from "../vendor/SOURCE.json";
import * as engine from "../vendor/src/avatar-engine/index.ts";
import type { AvatarEditorExtension, AvatarLayerV5, ColourDerivation, EditorModelV4, EditorOptionV4, EditorSlotId, EditorSlotV4, EditorView } from "./editor-port";
import { AVATAR_PORT_VERSION } from "./port";
import type {
  AssetDescriptor,
  AssetKey,
  AvatarBox,
  AvatarClipInfo,
  AvatarConfig,
  AvatarEngineInfo,
  AvatarEnginePort,
  AvatarFrame,
  AvatarLayer,
  AvatarOption,
  AvatarPose,
  AvatarSlot,
  AvatarSlotCatalog,
  AvatarThumbnail,
  AvatarTier,
  AvatarViewInfo,
  ClipStatus,
  CreateAvatarEngineOptions,
  LayerPlan,
  NotIllustrated,
  ResolveOptions,
  SanitizeResult,
} from "./port";

/* The engine's configuration type must be the contract type, in both directions (compile-time proof). */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;
export type EngineConfigIsContractConfig = Assert<Equal<engine.AvatarConfig, AvatarConfigV1>>;

export const ADAPTER_ID = "v04";

export type CreateAvatarEngineV04Options<S> = CreateAvatarEngineOptions<S> & {
  /** Raster manifest to bind (default: the vendored `RASTER_MANIFEST`). For tests and tools. */
  manifest?: engine.RasterManifest;
  /**
   * Loads one gender's data file of a split manifest. `file` is relative to `info.assetRoot`
   * (e.g. "m/manifest.json"). Only needed when the manifest is split; `ready(gender)` rejects without it.
   * Port v1 has no option for this: see the integration README (contract request).
   */
  loadManifest?: (file: string, gender: AvatarGender) => Promise<unknown>;
  /** Expose the procedural vector prototype (default true). When false, values without raster art are "planned". */
  vector?: boolean;
};

/** Extension of port v1 that only this adapter offers (pending a port addition, see README). */
export type AvatarOverlays<S> = {
  /** eyes-closed image of the look and view, drawn only while the eyelid pose is ≥ 0.5 (engine `rasterBlinkWindows`) */
  blink?: AvatarLayer<S>;
};
export type AvatarEnginePortV04<S> = AvatarEnginePort<S> &
  AvatarEditorExtension<S> & {
    overlays(config: AvatarConfig, view: AvatarView, pixelRatio: number, options?: ResolveOptions): AvatarOverlays<S>;
  };

/* The engine's editor types must fit the hand-written extension types (compile-time proof, both directions on ids). */
export type EngineEditorSlotIsPortSlot = Assert<Equal<engine.EditorSlotId, EditorSlotId>>;
export type EngineEditorViewIsPortView = Assert<Equal<engine.EditorView, EditorView>>;

/**
 * Published derived colour layers as raster parts. Only layers drawn over the base, for a slot the config stores as
 * a hex (eye colour today); a derived layer over a hair part (hair colour) would need the engine to compose it.
 */
export function derivedParts(manifest: engine.RasterManifest) {
  return (manifest.derived ?? [])
    .filter((d) => d.status === "derived" && d.over === "base" && d.slot === "eyeColor")
    .map((d) => ({ gender: d.gender, key: d.slot, value: d.value.toUpperCase(), view: d.view, layer: d.layer, src: d.src, box: d.box, qa: { status: "ok", failures: [] as string[] } }));
}

const GENDERS: AvatarGender[] = ["m", "f"];
const VIEWS: AvatarView[] = ["face", "bust", "full"];
const URL_PREFIX = "/avatar/raster/";
const ASSET_ROOT = "vendor/public/avatar/raster";
const DEFAULT_STAGE_WIDTH = 360;

type RasterView = engine.RasterView;
type ChoiceSlot = "build" | "face" | "ears" | "eyes" | "brows" | "nose" | "lips" | "hair" | "beard" | "top" | "bottom" | "shoes" | "expression";
type ColorSlot = "skin" | "eyeColor" | "hairColor" | "topColor" | "bottomColor" | "shoesColor";

const SLOTS: ({ slot: ChoiceSlot; kind: "choice"; list: engine.Opt[] } | { slot: ColorSlot; kind: "color"; list: engine.Swatch[] } | { slot: "accessories"; kind: "multi"; list: engine.Opt[] })[] = [
  { slot: "skin", kind: "color", list: engine.SKIN_TONES },
  { slot: "build", kind: "choice", list: engine.BUILDS },
  { slot: "face", kind: "choice", list: engine.FACE_SHAPES },
  { slot: "ears", kind: "choice", list: engine.EAR_SHAPES },
  { slot: "eyes", kind: "choice", list: engine.EYE_SHAPES },
  { slot: "eyeColor", kind: "color", list: engine.EYE_COLORS },
  { slot: "brows", kind: "choice", list: engine.BROW_SHAPES },
  { slot: "nose", kind: "choice", list: engine.NOSE_SHAPES },
  { slot: "lips", kind: "choice", list: engine.LIP_SHAPES },
  { slot: "hair", kind: "choice", list: engine.HAIR_STYLES },
  { slot: "hairColor", kind: "color", list: engine.HAIR_COLORS },
  { slot: "beard", kind: "choice", list: engine.BEARDS },
  { slot: "top", kind: "choice", list: engine.TOPS },
  { slot: "topColor", kind: "color", list: engine.GARMENT_COLORS },
  { slot: "bottom", kind: "choice", list: engine.BOTTOMS },
  { slot: "bottomColor", kind: "color", list: engine.GARMENT_COLORS },
  { slot: "shoes", kind: "choice", list: engine.SHOES },
  { slot: "shoesColor", kind: "color", list: engine.GARMENT_COLORS },
  { slot: "accessories", kind: "multi", list: engine.ACCESSORIES },
  { slot: "expression", kind: "choice", list: engine.EXPRESSIONS },
];
const COLOR_SLOTS = new Set<string>(SLOTS.filter((s) => s.kind === "color").map((s) => s.slot));

const fail = (message: string): never => {
  throw new Error(`avatar-engine adapter ${ADAPTER_ID}: ${message}`);
};

/** `/avatar/raster/m/md/top_tank.webp` → `m/md/top_tank.webp`. */
function fileOf(url: string): string {
  if (!url.startsWith(URL_PREFIX)) return fail(`unexpected asset path "${url}" (expected "${URL_PREFIX}…"). The engine changed: write a new adapter.`);
  return url.slice(URL_PREFIX.length);
}
const stem = (url: string) => fileOf(url).replace(/\.[a-z0-9]+$/i, "");
const layerKey = (url: string, tier: string): AssetKey => `layer:${stem(url)}@${tier}`;
const thumbKey = (url: string): AssetKey => `thumb:${stem(url)}`;

function parseBox(viewBox: string): AvatarBox {
  const [x, y, w, h] = viewBox.split(/\s+/).map(Number);
  if (x === undefined || y === undefined || w === undefined || h === undefined || ![x, y, w, h].every(Number.isFinite)) return fail(`bad viewBox "${viewBox}"`);
  return { x, y, w, h };
}

const validation = (message: string): Result<never, AppError> => err({ code: "validation", message });

/** Rig each engine channel animates. Illustrated layers sit on `upper` (parts default to it). */
const CHANNEL_RIGS = new Map<engine.Channel, string[]>([
  [engine.breathing, ["upper"]],
  [engine.blinking, ["lidL", "lidR"]],
  [engine.headIdle, ["head"]],
]);

type ViewStatus = "shown" | "hidden" | "missing" | "rejected";

export function createAvatarEngineV04<S>(options: CreateAvatarEngineV04Options<S>): AvatarEnginePortV04<S> {
  const resolver = options.assets;
  const manifest = options.manifest ?? engine.RASTER_MANIFEST;
  const vectorOn = options.vector !== false;
  const fallback: AvatarAssetAvailability = vectorOn ? "vector" : "planned";
  const R = engine.createRasterEngine(manifest);
  // derived colour layers of a gender join its parts once its data is in (inline: now; split: after ready(g))
  const DERIVED = derivedParts(manifest);
  const addDerived = (g: AvatarGender) => R.addRasterData({ parts: DERIVED.filter((p) => p.gender === g) });
  for (const g of GENDERS) if (R.rasterGenderLoaded(g)) addDerived(g);
  const ref = (g: AvatarGender): AvatarConfig => engine.DEFAULTS[g];

  /* ───────────── tiers ───────────── */

  const tierIds = Object.keys(manifest.tiers) as engine.RasterTier[];
  const baseWidth = manifest.tiers.full[0] ?? fail("manifest has no full tier");
  const TIERS: AvatarTier[] = tierIds
    .map((id) => ({ id, scale: (manifest.tiers[id][0] ?? fail(`tier "${id}" has no size`)) / baseWidth }))
    .sort((a, b) => a.scale - b.scale);
  const scaleOf = (id: string) => TIERS.find((t) => t.id === id)?.scale ?? fail(`unknown tier "${id}"`);

  /* ───────────── views ───────────── */

  /** A full-body master usable for framing (rasterFrame needs top and ground). */
  const hasFull = (g: AvatarGender) => {
    const v = R.RASTER_MASTERS[g].views.full;
    return !!v && !!v.anchors.top && !!v.anchors.ground;
  };
  // the port declares illustrated views for every gender at once: full only when both bases have it
  const fullIllustrated = GENDERS.every(hasFull);
  const RASTER_VIEWS: RasterView[] = fullIllustrated ? ["bust", "full"] : ["bust"];
  const illustratedViews = VIEWS.filter((v) => v !== "full" || fullIllustrated);
  const rasterViewOf = (v: AvatarView): RasterView => (v === "full" ? "full" : "bust");

  /* ───────────── lazy manifest ───────────── */

  const loading = new Map<AvatarGender, Promise<void>>();
  let generation = 0; // bumped when a gender's data is merged in: invalidates the caches below
  const need = (g: AvatarGender) => {
    if (!R.rasterGenderLoaded(g)) fail(`the "${g}" catalogue is loaded on demand: await ready("${g}") first`);
  };
  const loadGender = (g: AvatarGender): Promise<void> => {
    if (R.rasterGenderLoaded(g)) return Promise.resolve();
    const pending = loading.get(g);
    if (pending) return pending;
    const loader = options.loadManifest;
    if (!loader) return Promise.reject(new Error(`avatar-engine adapter ${ADAPTER_ID}: the manifest is split per gender and no loadManifest was given`));
    const p = R.loadRasterGender(g, (url) => loader(fileOf(url), g)).then(
      () => {
        addDerived(g);
        generation++;
        loading.delete(g);
      },
      (e: unknown) => {
        loading.delete(g);
        throw e;
      },
    );
    loading.set(g, p);
    return p;
  };

  /* ───────────── indexes (rebuilt after a load) ───────────── */

  let cache: { generation: number; parts: Map<string, engine.RasterPart>; assets: AssetDescriptor[]; byKey: Map<AssetKey, AssetDescriptor> } | undefined;
  const indexes = () => {
    if (cache?.generation === generation) return cache;
    const parts = new Map(R.RASTER_PARTS.map((p) => [`${p.gender}|${p.view}|${p.key}|${p.value}`, p] as const));
    const assets: AssetDescriptor[] = [];
    for (const g of GENDERS) {
      // masters always; parts, bases and overlays once the gender's data is merged in (split manifest)
      for (const url of new Set(R.rasterSources(g))) {
        const [, , w, h] = R.rasterBox(url);
        for (const t of TIERS) {
          assets.push({ key: layerKey(url, t.id), kind: "layer", gender: g, tier: t.id, file: fileOf(engine.rasterTier(url, t.id as engine.RasterTier)), width: Math.round(w * t.scale), height: Math.round(h * t.scale) });
        }
      }
      const seen = new Set<string>();
      for (const t of Object.values(thumbsOf(g))) {
        if (seen.has(t.src)) continue;
        seen.add(t.src);
        assets.push({ key: thumbKey(t.src), kind: "thumbnail", gender: g, file: fileOf(t.src), width: manifest.thumbSize, height: manifest.thumbSize });
      }
    }
    const byKey = new Map(assets.map((a) => [a.key, a]));
    if (byKey.size !== assets.length) fail("duplicate asset keys");
    cache = { generation, parts, assets, byKey };
    return cache;
  };
  /** Thumbnails of a gender: the inline manifest's, or (split) those merged by loadRasterGender, read back through rasterThumb. */
  function thumbsOf(g: AvatarGender): Record<string, { src: string; color: string }> {
    const out: Record<string, { src: string; color: string }> = {};
    for (const s of SLOTS) {
      const values = s.kind === "color" ? s.list.map((sw) => sw.hex) : engine.forGender(s.list, g).map((o) => o.id);
      for (const v of values) {
        const t = R.rasterThumb(g, s.slot, v) ?? R.rasterThumb(g, s.slot, v.toUpperCase());
        if (t) out[`${s.slot}:${v}`] = t;
      }
    }
    // thumbnails for values outside the catalogue are still files the engine ships
    for (const [k, t] of Object.entries(manifest.thumbs[g] ?? {})) out[k] ??= t;
    return out;
  }

  const resolveKey = (key: AssetKey): S | undefined => {
    const asset = indexes().byKey.get(key);
    return asset ? resolver(key, asset) : undefined;
  };

  /* ───────────── availability ───────────── */

  const partFor = (g: AvatarGender, slot: AvatarSlot, value: string, view: RasterView) => indexes().parts.get(`${g}|${view}|${slot}|${value}`);

  /** How one value fares in one raster view. */
  function viewStatus(g: AvatarGender, slot: AvatarSlot, value: string, view: RasterView): ViewStatus {
    const part = partFor(g, slot, value, view);
    if (part) return part.qa.status === "ok" ? "shown" : "rejected";
    const base = ref(g);
    // accessories: rasterHas is true when the accessory is not visible in the view at all
    if (slot === "accessories") return R.rasterHas(g, "accessories", value, base, view) ? "hidden" : "missing";
    if (R.rasterHas(g, slot, value, base, view)) return "shown";
    // either visible and not drawable (composeRaster reports it) or not shown by this view (bottom in the bust)
    const probe = R.composeRaster({ ...illustratedBase(g), [slot]: value }, base, view);
    return probe.missing.some((m) => m.key === slot) ? "missing" : "hidden";
  }

  /** The look the masters show (every slot at a value rasterHas accepts). */
  function illustratedBase(g: AvatarGender): AvatarConfig {
    const base = ref(g);
    const depicts = R.RASTER_MASTERS[g].depicts as Record<string, string | undefined>;
    const out: AvatarConfig = { ...base, accessories: [] };
    for (const s of SLOTS) if (s.slot !== "accessories" && depicts[s.slot] !== undefined) out[s.slot] = depicts[s.slot] as string;
    return out;
  }

  function rate(g: AvatarGender, slot: AvatarSlot, value: string): { availability: AvatarAssetAvailability; rejected?: string[] } {
    const statuses = RASTER_VIEWS.map((v) => viewStatus(g, slot, value, v));
    if (statuses.includes("rejected")) {
      const failures = RASTER_VIEWS.flatMap((v) => {
        const p = partFor(g, slot, value, v);
        return p && p.qa.status !== "ok" ? p.qa.failures : [];
      });
      return { availability: fallback, rejected: failures.length ? failures : ["rejected by QA"] };
    }
    if (statuses.includes("missing") || !statuses.includes("shown")) return { availability: fallback };
    return { availability: "illustrated" };
  }

  function isValid(g: AvatarGender, slot: AvatarSlot, value: string): boolean {
    const { config } = engine.sanitize({ ...engine.DEFAULTS[g], [slot]: slot === "accessories" ? [value] : value });
    if (slot === "accessories") return config.accessories.includes(value);
    return COLOR_SLOTS.has(slot) ? /^#[0-9a-fA-F]{6}$/.test(value) && config[slot] === value.toUpperCase() : config[slot] === value;
  }

  /* ───────────── looks ───────────── */

  /** Chosen values the illustrated views cannot draw (union over the illustrated raster views: one look for every view). */
  function notIllustrated(c: AvatarConfig): NotIllustrated[] {
    const out = new Map<string, NotIllustrated>();
    const base = ref(c.gender);
    for (const p of R.RASTER_PARTS) {
      if (p.gender !== c.gender || p.qa.status === "ok" || p.key === "gender" || !RASTER_VIEWS.includes(p.view)) continue;
      const chosen = p.key === "accessories" ? c.accessories.includes(p.value) : c[p.key] === p.value;
      if (chosen) out.set(`${p.key}|${p.value}`, { slot: p.key, value: p.value, reason: "qa-rejected" });
    }
    for (const v of RASTER_VIEWS) {
      for (const m of R.composeRaster(c, base, v).missing) {
        const k = `${m.key}|${m.value}`;
        if (!out.has(k)) out.set(k, { slot: m.key as AvatarSlot, value: m.value, reason: "no-art" });
      }
    }
    return [...out.values()];
  }

  function lookFor(c: AvatarConfig, drop: NotIllustrated[]): AvatarConfig {
    const shown = illustratedBase(c.gender);
    const out: AvatarConfig = { ...c, accessories: [...c.accessories] };
    for (const n of drop) {
      if (n.slot === "accessories") out.accessories = out.accessories.filter((a) => a !== n.value);
      else out[n.slot] = shown[n.slot];
    }
    return out;
  }

  /**
   * Substitution to a fixed point: replacing a non-illustrated choice can uncover another one (e.g. a top without art
   * falls back to the master's tee, which no longer hides a chain without art: compat `hoodie-hides-chain`). Returns
   * the drawable look and every choice it had to replace, so `illustratedLook` is idempotent.
   */
  function settle(c: AvatarConfig): { look: AvatarConfig; missing: NotIllustrated[] } {
    const all = new Map<string, NotIllustrated>();
    let look = c;
    for (let i = 0; i < 8; i++) {
      const drop = notIllustrated(look).filter((n) => !all.has(`${n.slot}|${n.value}`));
      if (!drop.length) break;
      for (const n of drop) all.set(`${n.slot}|${n.value}`, n);
      look = lookFor(look, drop);
    }
    return { look, missing: [...all.values()] };
  }

  const illustratedLook = (config: AvatarConfig): AvatarConfig => {
    const c = engine.sanitize(config).config;
    need(c.gender);
    return settle(c).look;
  };

  /* ───────────── framing and tiers ───────────── */

  const frame = (view: AvatarView, g: AvatarGender): AvatarFrame | undefined => {
    if (!illustratedViews.includes(view)) return undefined;
    const v = R.RASTER_MASTERS[g].views[rasterViewOf(view)] ?? fail(`no ${view} master for ${g}`);
    return { ...parseBox(R.rasterFrame(view, g)), canvas: { w: v.canvas.w, h: v.canvas.h } };
  };

  const pickTier = (f: AvatarFrame, pixelRatio: number, opts?: ResolveOptions): AvatarTier => {
    const ratio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
    const stageWidth = opts?.stageWidth !== undefined && Number.isFinite(opts.stageWidth) && opts.stageWidth > 0 ? opts.stageWidth : DEFAULT_STAGE_WIDTH;
    const id = engine.chooseTier(stageWidth * ratio, f.w, f.canvas.w);
    return { id, scale: scaleOf(id) };
  };

  const toLayer = (l: engine.RasterLayer, tier: AvatarTier, source: S): AvatarLayerV5<S> => {
    const key = layerKey(l.src, tier.id);
    const asset = indexes().byKey.get(key) ?? fail(`layer ${l.src} at tier ${tier.id} is not in the asset list`);
    // V5 head group: box in bust units + the body's head affine (absent on every V4 layer: plans are unchanged)
    return { id: l.id, key, source, x: l.x, y: l.y, w: l.w, h: l.h, rig: l.rig, pixelWidth: asset.width, pixelHeight: asset.height, ...(l.transform ? { transform: l.transform } : {}) };
  };

  const resolveLayers: AvatarEnginePort<S>["resolveLayers"] = (config, view, pixelRatio, opts): LayerPlan<S> => {
    const c = engine.sanitize(config).config;
    const gender = c.gender;
    need(gender);
    const f = frame(view, gender);
    if (!f) {
      return { status: "view-not-illustrated", view, gender, layers: [], notIllustrated: [], unresolved: [], reason: `No illustrated art exists for the "${view}" view for both bases in engine ${ADAPTER_ID} (illustrated views: ${illustratedViews.join(", ")}).` };
    }
    const { look, missing } = settle(c);
    const composed = R.composeRaster(look, ref(gender), rasterViewOf(view));
    for (const m of composed.missing) missing.push({ slot: m.key as AvatarSlot, value: m.value, reason: "no-art" });
    const tier = pickTier(f, pixelRatio, opts);
    const layers: AvatarLayer<S>[] = [];
    const unresolved: AssetKey[] = [];
    for (const l of composed.layers) {
      const key = layerKey(l.src, tier.id);
      const source = resolveKey(key);
      if (source === undefined) unresolved.push(key);
      else layers.push(toLayer(l, tier, source));
    }
    if (unresolved.length) {
      return { status: "assets-unresolved", view, gender, layers: [], notIllustrated: missing, unresolved, reason: `The asset resolver returned nothing for: ${unresolved.join(", ")}.` };
    }
    return { status: "ok", view, gender, canvas: { ...composed.canvas }, frame: { x: f.x, y: f.y, w: f.w, h: f.h }, tier, layers, notIllustrated: missing };
  };

  const overlays = (config: AvatarConfig, view: AvatarView, pixelRatio: number, opts?: ResolveOptions): AvatarOverlays<S> => {
    const c = illustratedLook(config);
    const f = frame(view, c.gender);
    if (!f) return {};
    const b = R.rasterBlink(c, rasterViewOf(view));
    if (!b) return {};
    const tier = pickTier(f, pixelRatio, opts);
    const source = resolveKey(layerKey(b.src, tier.id));
    return source === undefined ? {} : { blink: toLayer(b, tier, source) };
  };

  /* ───────────── catalogue ───────────── */

  const thumbnail = (g: AvatarGender, slot: AvatarSlot, value: string): AvatarThumbnail<S> | undefined => {
    need(g);
    if (rate(g, slot, value).availability !== "illustrated") return undefined;
    const t = R.rasterThumb(g, slot, value);
    if (!t) return undefined;
    const key = thumbKey(t.src);
    return { key, source: resolveKey(key), size: manifest.thumbSize, placeholderColor: t.color };
  };

  const option = (g: AvatarGender, slot: AvatarSlot, value: string, label: string): AvatarOption<S> => {
    const r = rate(g, slot, value);
    const thumb = thumbnail(g, slot, value);
    return { value, label, availability: r.availability, ...(r.rejected ? { rejected: r.rejected } : {}), ...(thumb ? { thumbnail: thumb } : {}) };
  };

  const catalog = (g: AvatarGender): AvatarSlotCatalog<S>[] => {
    need(g);
    return SLOTS.map((s) => ({
      slot: s.slot,
      kind: s.kind,
      options:
        s.kind === "color"
          ? s.list.map((sw) => option(g, s.slot, sw.hex.toUpperCase(), sw.label))
          : engine
              .forGender(s.list, g)
              .filter((o) => isValid(g, s.slot, o.id))
              .map((o) => option(g, s.slot, o.id, engine.optLabel(o, g))),
    }));
  };

  /* ───────────── views and animation ───────────── */

  const views = (): AvatarViewInfo[] =>
    VIEWS.map((view) => {
      if (illustratedViews.includes(view)) return { view, availability: "illustrated" };
      const lacking = GENDERS.filter((g) => !hasFull(g));
      return { view, availability: fallback, needs: `Illustrated full-figure masters (manifest views.full with body anchors) for: ${lacking.join(", ")}.${vectorOn ? " The procedural vector prototype can draw the full figure." : ""}` };
    });

  /** Does every base have an accepted eyes-closed overlay for its illustrated look, in every illustrated view? */
  const blinkArt = (): boolean =>
    GENDERS.every((g) => R.rasterGenderLoaded(g) && RASTER_VIEWS.every((v) => !!R.rasterBlink(settle(ref(g)).look, v)));

  function clipInfo(c: engine.ClipInfo): AvatarClipInfo {
    const vector: ClipStatus = c.status === "ready" ? (vectorOn ? "ready" : "planned") : "planned";
    const rigs = (c.channels ?? []).flatMap((ch) => CHANNEL_RIGS.get(ch) ?? ["?"]);
    const engineReady = c.status === "ready" && rigs.length > 0;
    const illustrated: ClipStatus = engineReady && rigs.every((r) => r === "upper") ? "ready" : "planned";
    const notes: string[] = [];
    if (c.status !== "ready") notes.push(c.needs ?? "Not implemented in the engine");
    else if (!rigs.length) notes.push(c.needs ?? "No pose channel: driven by the configuration");
    else if (illustrated === "planned") {
      if (rigs.includes("head")) notes.push("Illustrated layers are flattened on the upper rig: a separate head layer set is needed");
      if (rigs.includes("lidL"))
        notes.push(
          blinkArt()
            ? "Eyes-closed overlays exist (adapter v04 overlays()), but port v1 has no field to hand an overlay to the app"
            : "Eyes-closed overlay art (manifest blinks, QA ok) for every base and illustrated view, and a port field to hand it to the app",
        );
    }
    if (vector === "planned" && c.status === "ready" && !vectorOn) notes.push("The vector prototype is not exposed by this port instance");
    const needs = notes.join("; ");
    return { id: c.id, label: c.label, illustrated, vector, ...(illustrated === "planned" || vector === "planned" ? { needs: needs || "Not available" } : {}) };
  }

  const pose = (clipId: string, seconds: number): AvatarPose | undefined => {
    const clip = engine.CLIPS.find((c) => c.id === clipId);
    if (!clip || clip.status !== "ready" || !clip.channels?.length || !Number.isFinite(seconds)) return undefined;
    const info = clipInfo(clip);
    if (info.illustrated === "planned" && info.vector === "planned") return undefined;
    const p = engine.samplePose(seconds, clip.channels);
    return { breathScale: p.breathScale, breathOffsetY: p.breathY, headRotationDeg: p.headRot, headOffsetX: p.headDX, headOffsetY: p.headDY, eyelid: p.lid };
  };

  /* ───────────── editor extension (editor-port.ts) ───────────── */

  /** Square region of the bust canvas that shows a slot (same framing as the landing studio's crop thumbnails). */
  const regionOf = (slot: EditorSlotId, g: AvatarGender): AvatarBox => {
    const a = R.RASTER_MASTERS[g].anchors;
    const ex = (a.eyeL[0] + a.eyeR[0]) / 2;
    const ey = (a.eyeL[1] + a.eyeR[1]) / 2;
    const d = a.eyeR[0] - a.eyeL[0];
    const ear = a.earR[0] - a.earL[0];
    let [cx, cy, side] = [ex, (a.top[1] + a.chin[1]) / 2, (a.chin[1] - a.top[1]) * 1.15];
    if (slot === "eyeColor" || slot === "eyes") [cx, cy, side] = [ex, ey, d * 1.45];
    else if (slot === "brows") [cx, cy, side] = [ex, ey - d * 0.2, d * 1.6];
    else if (slot === "nose" || slot === "lips") [cx, cy, side] = [ex, (ey + a.chin[1]) / 2, ear * 0.9];
    else if (slot === "hair" || slot === "hairColor") [cx, cy, side] = [ex, a.top[1] + ear * 0.6, ear * 1.55];
    else if (slot === "beard") [cx, cy, side] = [a.mouth[0], a.mouth[1], ear * 1.15];
    else if (slot !== "preset" && slot !== "skin" && slot !== "face") [cx, cy, side] = [a.neck[0], a.neck[1] + ear * 0.5, ear * 2.4];
    return { x: cx - side / 2, y: cy - side / 2, w: side, h: side };
  };

  const editorOption = (g: AvatarGender, o: engine.EditorOption): EditorOptionV4<S> => {
    const { thumbnail: tk, patch, ...rest } = o;
    let thumbnail: AvatarThumbnail<S> | undefined;
    if (tk) {
      const i = tk.indexOf(":");
      const t = R.rasterThumb(g, tk.slice(0, i) as AvatarSlot, tk.slice(i + 1));
      if (t) {
        const key = thumbKey(t.src);
        thumbnail = { key, source: resolveKey(key), size: manifest.thumbSize, placeholderColor: t.color };
      }
    }
    const p: Partial<AvatarConfigV1> = patch;
    return { ...rest, patch: p, ...(thumbnail ? { thumbnail } : {}) };
  };

  const editor = (config: AvatarConfig, view: EditorView): EditorModelV4<S> => {
    const c = engine.sanitize(config).config;
    need(c.gender);
    const m = engine.editorModel(c, view, { engine: R });
    return {
      ...m,
      views: m.views.map((v) => ({ ...v, requires: [...v.requires] })),
      sections: m.sections.map((s) => ({
        id: s.id,
        label: s.label,
        slots: s.slots.map(
          ({ fixed, ...sl }): EditorSlotV4<S> => ({
            ...sl,
            working: sl.working.map((o) => editorOption(c.gender, o)),
            ...(fixed ? { fixed: editorOption(c.gender, fixed) } : {}),
            planned: sl.planned.map((o) => editorOption(c.gender, o)),
            region: regionOf(sl.id, c.gender),
          }),
        ),
      })),
    };
  };

  const colours = (g: AvatarGender, slot: ColourDerivation["slot"]): ColourDerivation[] =>
    engine.COLOUR_TARGETS[slot].map((id) => {
      const a = engine.colourAvailability(g, slot, id);
      const published = a.status === "derived" && (manifest.derived ?? []).some((d) => d.gender === g && d.slot === slot && d.id === id);
      return { slot, gender: g, id, value: a.value, status: a.status, published, ...(a.note ? { note: a.note } : {}) };
    });

  /* ───────────── configuration ───────────── */

  const sanitize = (input: unknown): SanitizeResult => engine.sanitize(input);
  const fromText = (text: string): Result<SanitizeResult, AppError> => {
    const r = engine.fromJSON(text);
    return "error" in r ? validation(r.error) : ok(r);
  };

  const croppedLayers = manifest.version >= 3 || R.RASTER_PARTS.some((p) => {
    const v = R.RASTER_MASTERS[p.gender].views[p.view];
    return !!v && (p.box[2] < v.canvas.w || p.box[3] < v.canvas.h);
  });

  const info: AvatarEngineInfo = {
    portVersion: AVATAR_PORT_VERSION,
    adapter: ADAPTER_ID,
    engine: { repo: SOURCE.repo, ref: SOURCE.ref, commit: SOURCE.commit, date: SOURCE.date },
    schema: { name: engine.SCHEMA, version: engine.VERSION },
    assetRoot: ASSET_ROOT,
    defaultStageWidth: DEFAULT_STAGE_WIDTH,
    capabilities: {
      illustratedViews: [...illustratedViews],
      vectorSvg: vectorOn,
      croppedLayers,
      tiers: TIERS.map((t) => ({ ...t })),
      layerOrder: ["base", ...engine.LAYER_ORDER],
      lazyManifest: !!manifest.split && GENDERS.some((g) => !!manifest.split?.[g]),
    },
  };

  const port: AvatarEnginePortV04<S> = {
    info,
    ready: async (g) => {
      for (const x of g ? [g] : GENDERS) await loadGender(x);
    },
    defaults: (g) => ({ ...engine.DEFAULTS[g], accessories: [...engine.DEFAULTS[g].accessories] }),
    sanitize,
    toDocument: (config): AvatarDocument => ({ schema: engine.SCHEMA, version: engine.VERSION, avatar: { ...config, accessories: [...config.accessories] } }),
    fromDocument: (document) => {
      let text: string | undefined;
      try {
        text = JSON.stringify(document);
      } catch {
        text = undefined;
      }
      return text === undefined ? validation("Not an EVOLV avatar document.") : fromText(text);
    },
    serialize: (config) => engine.toJSON(config),
    deserialize: fromText,
    catalog,
    availability: (g, slot, value) => {
      need(g);
      return isValid(g, slot, value) ? rate(g, slot, value).availability : undefined;
    },
    thumbnail,
    illustratedLook,
    resolveLayers,
    frame,
    views,
    clips: () => engine.CLIPS.map(clipInfo),
    pose,
    overlays,
    editor,
    applyOption: (config, slot, optionId) => engine.applyEditorOption(config, slot, optionId),
    colours,
    assets: {
      // split manifest: complete once ready() has loaded every gender (before that: masters + loaded genders)
      list: () => indexes().assets.map((a) => ({ ...a })),
      unresolved: () => {
        return indexes()
          .assets.filter((a) => resolver(a.key, a) === undefined)
          .map((a) => a.key);
      },
    },
  };
  if (vectorOn) {
    return {
      ...port,
      vector: {
        renderSvg: (config, view, o) => {
          const c = engine.sanitize(config).config;
          const viewBox = engine.frame(view, c.gender);
          return { svg: engine.toSvgString(c, viewBox, o), viewBox: parseBox(viewBox) };
        },
      },
    };
  }
  return port;
}
