/**
 * Raster (illustrated) layer support. Pure data + maths, no DOM: the web renders it with SVG <image>,
 * React Native can render the same layers with Skia <Image> on the same anchors.
 *
 * Raster assets live on their own canvas (the ChatGPT masters: 1024 × 1536, bust framing). They do NOT
 * share the vector engine's 1000 × 2000 space: framings and anchors below are measured on the masters
 * (docs: AVATAR_AI_ASSET_LIST.md §2). A part image (hair, top, beard…) must be generated on the same
 * canvas, aligned to its master, so layers stack without any offset.
 */
import type { Gender } from "./catalog.ts";
import type { AvatarConfig } from "./config.ts";
import type { LayerId, Rig } from "./types.ts";
import { LAYER_ORDER } from "./compose.ts";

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

export type RasterMaster = {
  gender: Gender;
  view: "bust";
  canvas: { w: number; h: number };
  src: string;
  anchors: RasterAnchors;
  /** what the master image already shows; anything else in the config is "not illustrated yet" */
  depicts: Partial<AvatarConfig>;
};

/** One image layer, already resolved for a config. Coordinates are raster-canvas pixels. */
export type RasterLayer = { id: LayerId | "base"; src: string; x: number; y: number; w: number; h: number; rig: Rig };

/**
 * A part asset that replaces/overlays the master for one option. Registered as assets arrive;
 * `layer` decides z-order (LAYER_ORDER), the image is full-canvas so x/y default to 0.
 */
export type RasterPart = {
  gender: Gender;
  key: keyof AvatarConfig;
  value: string;
  layer: LayerId;
  src: string;
  rig?: Rig;
  /**
   * Replacement base for parts that reveal what the master covers (a tank shows the shoulders the tee
   * hid). A layer can only add pixels, so the pipeline also exports the master without its tee.
   */
  base?: string;
};

const C = { w: 1024, h: 1536 };

/** Anchors measured on the delivered masters (Male_Adult_01 / Female_Adult_01, Dec 2026). */
export const RASTER_MASTERS: Record<Gender, RasterMaster> = {
  m: {
    gender: "m",
    view: "bust",
    canvas: C,
    src: "/avatar/raster/m/bust_base.webp",
    anchors: { eyeL: [434, 439], eyeR: [608, 437], top: [512, 203], mouth: [522, 588], chin: [522, 700], earL: [333, 535], earR: [710, 530], neck: [525, 930] },
    depicts: { hair: "crop", hairColor: "#2E2019", beard: "stubble", top: "tee", topColor: "#141416", skin: "#C99270", eyeColor: "#5A3820" },
  },
  f: {
    gender: "f",
    view: "bust",
    canvas: C,
    src: "/avatar/raster/f/bust_base.webp",
    anchors: { eyeL: [442, 502], eyeR: [605, 494], top: [512, 158], mouth: [524, 678], chin: [524, 788], earL: [328, 565], earR: [722, 560], neck: [525, 985] },
    depicts: { hair: "ponytail", hairColor: "#3D2A1E", beard: "none", top: "tee", topColor: "#141416", skin: "#D3A07C", eyeColor: "#5A3820" },
  },
};

/**
 * Part images registered so far. Each is extracted from a ChatGPT variant with
 * scripts/avatar/extract_layer.py (registered on the master, then masked), so it sits on the master canvas.
 * A hair part must cover the master's own hair (the master's crop stays underneath).
 */
export const RASTER_PARTS: RasterPart[] = [
  { gender: "m", key: "hair", value: "slick", layer: "hairFront", src: "/avatar/raster/m/hair_slick.webp" },
  { gender: "m", key: "beard", value: "short", layer: "beard", src: "/avatar/raster/m/beard_short.webp" },
  { gender: "m", key: "top", value: "hoodie", layer: "top", src: "/avatar/raster/m/top_hoodie.webp" },
  { gender: "m", key: "top", value: "tank", layer: "top", src: "/avatar/raster/m/top_tank.webp", base: "/avatar/raster/m/bust_base_tank.webp" },
  { gender: "f", key: "top", value: "tank", layer: "top", src: "/avatar/raster/f/top_tank.webp", base: "/avatar/raster/f/bust_base_tank.webp" },
];

/** Every image URL of a gender (master + parts + replacement bases). Used by tests and the build manifest. */
export const rasterSources = (g: Gender): string[] => [RASTER_MASTERS[g].src, ...RASTER_PARTS.filter((p) => p.gender === g).flatMap((p) => (p.base ? [p.src, p.base] : [p.src]))];

/** Image URLs one option needs on top of the current look (its layer, and its base when it swaps it). */
export const rasterOptionSources = (g: Gender, key: keyof AvatarConfig, value: string): string[] => {
  const p = RASTER_PARTS.find((q) => q.gender === g && q.key === key && q.value === value);
  return p ? (p.base ? [p.src, p.base] : [p.src]) : [];
};

/** Approximate decoded size of one raster layer (RGBA, full canvas): what an image costs in memory once drawn. */
export const RASTER_DECODED_BYTES = C.w * C.h * 4;

/**
 * Loading plan, most urgent first. Nothing is preloaded wholesale:
 * - `now`: the layers on screen (decode before swapping them in, so the stage never shows a blank layer);
 * - `soon`: the illustrated options of the category being browsed (network prefetch only: ~100 KB each, no
 *   decoded bitmap until the user shows intent on a tile).
 */
export function rasterPlan(c: AvatarConfig, reference: AvatarConfig, browsing?: keyof AvatarConfig): { now: string[]; soon: string[] } {
  const now = composeRaster(c, reference).layers.map((l) => l.src);
  const soon = browsing
    ? RASTER_PARTS.filter((p) => p.gender === c.gender && p.key === browsing)
        .flatMap((p) => (p.base ? [p.src, p.base] : [p.src]))
        .filter((s) => !now.includes(s))
    : [];
  return { now, soon: [...new Set(soon)] };
}

/** Config keys a bust image can show. Bottom, shoes and the wrist watch are below the frame. */
const BUST_KEYS: (keyof AvatarConfig)[] = ["skin", "face", "ears", "eyes", "eyeColor", "brows", "nose", "lips", "hair", "hairColor", "beard", "top", "topColor", "expression"];
const BUST_ACCESSORIES = ["glasses", "chain", "studs", "headphones"];

const partFor = (g: Gender, key: keyof AvatarConfig, value: string) => RASTER_PARTS.find((p) => p.gender === g && p.key === key && p.value === value);

/** True when the option can be shown illustrated (it is the master's own look, or a part image exists). */
export function rasterHas(g: Gender, key: keyof AvatarConfig, value: string, base: AvatarConfig): boolean {
  if (!BUST_KEYS.includes(key) && key !== "accessories") return false;
  if (key === "accessories") return !BUST_ACCESSORIES.includes(value) || !!partFor(g, key, value);
  const m = RASTER_MASTERS[g];
  const shown = (m.depicts[key] as string | undefined) ?? (base[key] as string);
  return shown.toLowerCase() === value.toLowerCase() || !!partFor(g, key, value);
}

/**
 * The master's own look applied on top of a config (lets the user align the config with the illustration).
 * `reference` supplies the morphology the master stands for (face, eyes, nose… = the base defaults).
 */
export function masterLook(c: AvatarConfig, reference: AvatarConfig): AvatarConfig {
  const m = RASTER_MASTERS[c.gender];
  const out: AvatarConfig = { ...c, accessories: c.accessories.filter((a) => !BUST_ACCESSORIES.includes(a)) };
  for (const k of BUST_KEYS) (out as Record<string, unknown>)[k] = m.depicts[k] ?? reference[k];
  return out;
}

export type RasterResult = { canvas: { w: number; h: number }; layers: RasterLayer[]; missing: { key: keyof AvatarConfig; value: string }[] };

/**
 * Resolve a config to ordered image layers. Values without an illustration are reported in `missing`
 * (the UI must say so) instead of being silently drawn as something else.
 */
export function composeRaster(c: AvatarConfig, reference: AvatarConfig): RasterResult {
  const m = RASTER_MASTERS[c.gender];
  const layers: RasterLayer[] = [{ id: "base", src: m.src, x: 0, y: 0, w: m.canvas.w, h: m.canvas.h, rig: "upper" }];
  const missing: RasterResult["missing"] = [];
  for (const key of BUST_KEYS) {
    const v = c[key] as string;
    if (rasterHas(c.gender, key, v, reference)) {
      const p = partFor(c.gender, key, v);
      if (p) {
        layers.push({ id: p.layer, src: p.src, x: 0, y: 0, w: m.canvas.w, h: m.canvas.h, rig: p.rig ?? "upper" });
        if (p.base) layers[0] = { ...layers[0], src: p.base };
      }
    } else missing.push({ key, value: v });
  }
  for (const a of c.accessories) {
    if (!rasterHas(c.gender, "accessories", a, reference)) missing.push({ key: "accessories", value: a });
    else {
      const p = partFor(c.gender, "accessories", a);
      if (p) layers.push({ id: p.layer, src: p.src, x: 0, y: 0, w: m.canvas.w, h: m.canvas.h, rig: p.rig ?? "upper" });
    }
  }
  const z = (id: RasterLayer["id"]) => (id === "base" ? -1 : LAYER_ORDER.indexOf(id));
  layers.sort((a, b) => z(a.id) - z(b.id));
  return { canvas: m.canvas, layers, missing };
}

/** Camera framings on the raster canvas (4:5, same aspect as the stage). */
export function rasterFrame(view: "face" | "bust", g: Gender): string {
  const a = RASTER_MASTERS[g].anchors;
  const { w: W } = RASTER_MASTERS[g].canvas;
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
