/**
 * Raster asset schema for the full roadmap (pure data + small pure helpers, no I/O).
 *
 * What it declares, for the pipeline (scripts/avatar/schema_dump.ts → validate.py) and the engine (raster.ts):
 * - RASTER_LAYER_ORDER: back-to-front z of every raster layer, full figure included (accessories behind/in front,
 *   tucked tops, shoes under bottoms). It contains the vector LAYER_ORDER (compose.ts) as a subsequence, so every
 *   layer the 5 existing parts use keeps its relative order (tested);
 * - ASSET_SLOTS: one entry per slot of the roadmap — which config key it illustrates, its layer, views, whether a
 *   file is needed per gender / per body build, how its colour variants are produced, and its status today;
 * - COLOUR_POLICY: per-render vs tint, decided from measurements on the approved masters
 *   (scripts/avatar/tint_study.py → scripts/avatar/reports/tint_study.json; AVATAR_ASSET_PRODUCTION_LIST.md §2);
 * - FILE_BUDGETS: file-size budgets per asset class and tier (validate.py fails CI above them);
 * - catalogueOptionIds(): the option ids the engine accepts per gender and slot (catalog.ts through sanitize);
 *   PLANNED_IDS: ids the roadmap declares that the catalogue does not offer yet (compat rules may name them).
 * Nothing here is drawn or generated: a slot with status "planned" has NO image; the engine reports it missing.
 */
import * as catalog from "./catalog.ts";
import type { Gender } from "./catalog.ts";
import { DEFAULTS, sanitize, type AvatarConfig } from "./config.ts";
import type { LayerId } from "./types.ts";

export const ASSET_SCHEMA_VERSION = 1;

/**
 * Camera views with their own canvas: bust 1536 × 1536 (product decision Dec 2026: 256 px of padding each side of
 * the former 1024 × 1536, same head pixels), full 1024 × 2048 (§19). Engine and pipeline read the canvas of each
 * view from the manifest / masters.json: a legacy 1024 × 1536 bust manifest keeps working unchanged
 * (LEGACY_BUST_CANVAS). These are the targets new art is generated on.
 */
export type AssetView = "bust" | "full";
export const VIEW_CANVAS: Record<AssetView, [number, number]> = { bust: [1536, 1536], full: [1024, 2048] };
/** Former bust canvas = the head space (heads, head parts, blinks, derived layers are drawn in it). */
export const LEGACY_BUST_CANVAS: [number, number] = [1024, 1536];
/**
 * The face view is NOT a canvas: it is the central crop of the bust canvas (x 256–1280 on the wide bust, the whole
 * legacy bust), so face and bust share the same head pixels. raster.ts rasterViewCrop gives it per manifest.
 */
export const FACE_VIEW = { of: "bust" as AssetView, box: [256, 0, 1024, 1536] as [number, number, number, number] };

/** Raster-only layers beyond the vector LayerId set. */
export type RasterOnlyLayer = "base" | "eyesClosed" | "accBack" | "accFront" | "topTucked";
export type RasterLayerName = LayerId | RasterOnlyLayer;

/**
 * Back to front. `base` = the body render of a view (skin tone × build), with the master's head; `head` = a face
 * preset drawn over it; `topTucked` sits under the bottom's waistband (a top variant chosen by a compat rule);
 * shoes sit under the bottom (cuffs and hems fall over them); `accBack` (e.g. a backpack strap behind the body)
 * and `hairBack` are behind the base; `headAcc` (glasses, headphones, caps) over the front hair; `accFront`
 * over everything (e.g. a towel on the shoulder). Vector-only ids (arms, torso, legs, ears, lids) keep their
 * relative place so a mixed renderer sorts consistently.
 */
export const RASTER_LAYER_ORDER = [
  "shadow",
  "accBack",
  "hairBack",
  "base",
  "arms",
  "torso",
  "legs",
  "topTucked",
  "shoes",
  "bottom",
  "top",
  "bodyAcc",
  "ears",
  "head",
  "eyes",
  "lidL",
  "lidR",
  "eyesClosed",
  "brows",
  "nose",
  "lips",
  "beard",
  "hairFront",
  "headAcc",
  "accFront",
] as const satisfies readonly RasterLayerName[];

/** How the colour variants of a slot are produced. */
export type ColourStrategy =
  /** one render per colour (no runtime recolouring) */
  | "per-render"
  /** runtime tint from the nearest RENDERED colour, only within COLOUR_POLICY limits; otherwise a render */
  | "tint-near"
  /** the slot has no colour axis */
  | "none";

export type ColourKey = "skin" | "hairColor" | "eyeColor" | "topColor" | "bottomColor" | "shoesColor";

/**
 * Decided on the masters (tint_study.json, Dec 2026):
 * - skin: per-render. One catalogue step (m warm → f beige, ΔE76 6.5 between the two real renders): HSL tint
 *   leaves a mean band error of 8.9 (worse than not tinting: 8.5), multiply 5.9 (max 7.5), all above the ~2.3 JND;
 *   only a Reinhard transfer FED WITH THE REAL TARGET'S statistics reaches 3.2 — i.e. it needs the render anyway.
 *   Far tones break outright: porcelain clips 23–39 % of pixels, deep/ebony by multiply halve the luminance
 *   spread (σL 12.6 → 6.3) and the 8-bit levels (56 → 28: banding), by HSL blow the highlights (sheen 2.4–2.75
 *   vs 1.3–1.5 real).
 * - hairColor: tint-near, dark family only. Between the two real dark renders (rendered means ΔE 1.0) HSL tint
 *   errs 1.35 mean / 2.2 max (≤ JND); towards copper/sand/platinum/silver every method fails (multiply clips
 *   7–24 %, Reinhard 9–17 %; HSL keeps 0 % clipping but flattens the hair: σL 9 → 6.7–7.5, sheen 2.5 → 1.2–1.3).
 *   Limits below: target lightness and swatch distance from a rendered colour.
 * - garment colours: per-render. Every garment rendered so far is near-black (#141416): the same failure as dark
 *   hair → blond. [Hypothesis] a mid-grey "dye" render could be tinted: re-run tint_study.py on the first
 *   real pair of colour renders before switching.
 * - eyeColor: tint-near within the iris only (small region, anchors eyeL/eyeR) — [Hypothesis] not measured.
 */
export const COLOUR_POLICY: Record<ColourKey, { strategy: ColourStrategy; maxDeltaE?: number; maxL?: number; method?: "hsl"; evidence: string }> = {
  skin: { strategy: "per-render", evidence: "tint_study.json skin: best runtime tint 5.9 mean band ΔE on one step; far tones clip/band" },
  hairColor: { strategy: "tint-near", maxDeltaE: 7, maxL: 25, method: "hsl", evidence: "tint_study.json hair: HSL 1.35 mean / 2.2 max between dark renders; light colours fail" },
  eyeColor: { strategy: "tint-near", maxDeltaE: 40, method: "hsl", evidence: "[Hypothesis] iris-only recolour, not measured" },
  topColor: { strategy: "per-render", evidence: "near-black garments: same failure as dark → light hair" },
  bottomColor: { strategy: "per-render", evidence: "as topColor" },
  shoesColor: { strategy: "per-render", evidence: "as topColor" },
};

export type SlotId =
  | "body"
  | "head"
  | "hairBack"
  | "hairFront"
  | "beard"
  | "eyes"
  | "expression"
  | "eyesClosed"
  | "top"
  | "topTucked"
  | "bottom"
  | "shoes"
  | "headAcc"
  | "bodyAcc"
  | "accBack"
  | "accFront";

export type SlotSpec = {
  id: SlotId;
  /** config key the slot illustrates (accessories: one file per accessory id) */
  key: keyof AvatarConfig;
  /** what a file of this slot is: the body render, a layer over it, or an animation/expression overlay */
  kind: "base" | "part" | "overlay";
  layer: (typeof RASTER_LAYER_ORDER)[number];
  views: AssetView[];
  /** separate file per body build (the garment / body follows the silhouette), per view */
  perBuild: Partial<Record<AssetView, boolean>>;
  /** colour axis and its strategy (COLOUR_POLICY) */
  colour?: ColourKey;
  /** a 288 px tile for the studio grid */
  thumb: boolean;
  /** accessory ids this slot holds (accessories only) */
  accessories?: string[];
  /** "illustrated": at least one real image exists today; "planned": declared, no image */
  status: "illustrated" | "planned";
  note: string;
};

export const ASSET_SLOTS: SlotSpec[] = [
  { id: "body", key: "build", kind: "base", layer: "base", views: ["bust", "full"], perBuild: { bust: true, full: true }, colour: "skin", thumb: true, status: "illustrated", note: "one base render per gender × view × build × skin tone (masters today: athletic, 1 tone per gender, bust only)" },
  { id: "head", key: "face", kind: "part", layer: "head", views: ["bust", "full"], perBuild: {}, colour: "skin", thumb: true, status: "planned", note: "face preset (face + eyes + brows + nose + lips as drawn), per skin tone; the master face is the default preset" },
  { id: "hairFront", key: "hair", kind: "part", layer: "hairFront", views: ["bust", "full"], perBuild: {}, colour: "hairColor", thumb: true, status: "illustrated", note: "m slick illustrated" },
  { id: "hairBack", key: "hair", kind: "part", layer: "hairBack", views: ["bust", "full"], perBuild: {}, colour: "hairColor", thumb: false, status: "planned", note: "long hair / ponytail behind the shoulders: second file of the same hairstyle" },
  { id: "beard", key: "beard", kind: "part", layer: "beard", views: ["bust", "full"], perBuild: {}, colour: "hairColor", thumb: true, status: "illustrated", note: "m short illustrated; male only" },
  { id: "eyes", key: "eyeColor", kind: "overlay", layer: "eyes", views: ["bust"], perBuild: {}, colour: "eyeColor", thumb: false, status: "planned", note: "iris recolour mask (no image needed beyond the master; full view: too small to matter)" },
  { id: "expression", key: "expression", kind: "overlay", layer: "lips", views: ["bust", "full"], perBuild: {}, colour: "skin", thumb: true, status: "planned", note: "mouth + brows region per expression and skin tone" },
  { id: "eyesClosed", key: "expression", kind: "overlay", layer: "eyesClosed", views: ["bust", "full"], perBuild: {}, colour: "skin", thumb: false, status: "planned", note: "blink overlay (§20), per skin tone" },
  { id: "top", key: "top", kind: "part", layer: "top", views: ["bust", "full"], perBuild: { full: true }, colour: "topColor", thumb: true, status: "illustrated", note: "m hoodie, m tank, f tank (needs-fix); tank/sports bra reveals skin → needs a reduced base" },
  { id: "topTucked", key: "top", kind: "part", layer: "topTucked", views: ["full"], perBuild: { full: true }, colour: "topColor", thumb: false, status: "planned", note: "tucked variant of a top (value `<top>~tucked`), chosen by compat rule top-tucked-in-leggings" },
  { id: "bottom", key: "bottom", kind: "part", layer: "bottom", views: ["full"], perBuild: { full: true }, colour: "bottomColor", thumb: true, status: "planned", note: "full view only" },
  { id: "shoes", key: "shoes", kind: "part", layer: "shoes", views: ["full"], perBuild: {}, colour: "shoesColor", thumb: true, status: "planned", note: "full view only; feet do not change with build" },
  { id: "headAcc", key: "accessories", kind: "part", layer: "headAcc", views: ["bust", "full"], perBuild: {}, thumb: true, accessories: ["glasses", "headphones", "earrings", "cap"], status: "planned", note: "over the front hair" },
  { id: "bodyAcc", key: "accessories", kind: "part", layer: "bodyAcc", views: ["bust", "full"], perBuild: { full: true }, thumb: true, accessories: ["chain", "watch"], status: "planned", note: "watch: full view only (wrist out of the bust frame)" },
  { id: "accBack", key: "accessories", kind: "part", layer: "accBack", views: ["full"], perBuild: { full: true }, thumb: true, accessories: ["backpack"], status: "planned", note: "behind the body (planned id)" },
  { id: "accFront", key: "accessories", kind: "part", layer: "accFront", views: ["bust", "full"], perBuild: {}, thumb: true, accessories: ["towel"], status: "planned", note: "over everything (planned id)" },
];

/** Ids the roadmap names that the catalogue does not offer yet (no config can select them today). */
export const PLANNED_IDS: Partial<Record<keyof AvatarConfig, string[]>> = { accessories: ["cap", "backpack", "towel"] };

/** Slot of a part from its config key, layer and (accessories) id. */
export function slotOf(key: string, layer: string, value?: string): SlotSpec | undefined {
  return ASSET_SLOTS.find((s) => s.key === key && s.layer === layer && (!s.accessories || !value || s.accessories.includes(value)));
}

/** Layer an accessory id is drawn on. */
export const accessoryLayer = (id: string): (typeof RASTER_LAYER_ORDER)[number] | undefined => ASSET_SLOTS.find((s) => s.accessories?.includes(id))?.layer;

/**
 * File-size budgets (bytes) per asset class and tier, bust canvas. Set ~15–40 % above the largest current file
 * of the class (QA_REPORT.md, Dec 2026: base 81 KB / md 51 KB; reduced base 274 / 162; part 420 / 197; thumb
 * 15 KB) so a regression or an unexpectedly noisy render fails CI. Full view: × FULL_VIEW_FACTOR (canvas area).
 */
export const FILE_BUDGETS = {
  base: { full: 160_000, md: 100_000 },
  baseReveal: { full: 400_000, md: 240_000 },
  partFace: { full: 220_000, md: 130_000 },
  partBody: { full: 480_000, md: 280_000 },
  overlay: { full: 80_000, md: 50_000 },
  thumb: { thumb: 24_000 },
} as const;
/** Canvas the FILE_BUDGETS were measured on (the legacy bust): budgets scale from it, never from VIEW_CANVAS.bust. */
export const BUDGET_CANVAS: [number, number] = LEGACY_BUST_CANVAS;
/** Full view budgets: × canvas area ratio vs BUDGET_CANVAS (4/3; it would invert to 8/9 if taken from the wide bust). */
export const FULL_VIEW_FACTOR = (VIEW_CANVAS.full[0] * VIEW_CANVAS.full[1]) / (BUDGET_CANVAS[0] * BUDGET_CANVAS[1]);
/**
 * Factor of a budget class on a view's canvas. Full view: FULL_VIEW_FACTOR for every class (as before). Bust: the
 * classes whose content can span the canvas (bases, wide garments) scale with its width (1.5 on 1536 wide, 1 on the
 * legacy canvas); face parts, overlays and thumbnails do not grow (the head keeps its size).
 */
export function budgetFactor(view: AssetView, canvas: readonly number[], cls: keyof typeof FILE_BUDGETS): number {
  if (view === "full") return FULL_VIEW_FACTOR;
  return cls === "base" || cls === "baseReveal" || cls === "partBody" ? Math.max(1, canvas[0] / BUDGET_CANVAS[0]) : 1;
}

/** Budget class of a manifest file. */
export function budgetClass(kind: "base" | "baseReveal" | "part" | "overlay", layer?: string): keyof typeof FILE_BUDGETS {
  if (kind !== "part") return kind;
  return layer && ["top", "topTucked", "bottom", "shoes", "accBack", "bodyAcc"].includes(layer) ? "partBody" : "partFace";
}

/**
 * Decoded-bytes budget of one look (all its layers at a tier): what the loader may keep pinned on screen. Unchanged
 * for the wide bust: with smart cropping (bases trimmed to their content) a typical wide look stays under it
 * (AVATAR_ENGINE_BUST1536.md, measured on the widened manifest); without cropping the worst case is at the limit.
 */
export const LOOK_DECODED_BUDGET = { bust: { full: 16_000_000, md: 9_000_000 }, full: { full: 21_000_000, md: 12_000_000 } } as const;

/**
 * Option ids the engine accepts, per gender and slot: every option id of catalog.ts that `sanitize` keeps
 * without warning (scripts/avatar/catalog_ids.ts prints this; nothing is listed by hand).
 */
export function catalogueOptionIds(): Record<Gender, Partial<Record<keyof AvatarConfig, string[]>>> {
  const candidates = new Set<string>();
  for (const v of Object.values(catalog))
    if (Array.isArray(v)) for (const o of v as unknown[]) if (o && typeof o === "object" && typeof (o as { id?: unknown }).id === "string") candidates.add((o as { id: string }).id);
  const out = {} as Record<Gender, Partial<Record<keyof AvatarConfig, string[]>>>;
  for (const g of ["m", "f"] as const) {
    const d = DEFAULTS[g];
    const slots: Partial<Record<keyof AvatarConfig, string[]>> = {};
    for (const key of Object.keys(d) as (keyof AvatarConfig)[]) {
      if (key === "gender") continue;
      const ok = [...candidates].filter((id) => {
        if (key === "accessories") return sanitize({ ...d, accessories: [id] }).config.accessories.includes(id);
        if (typeof d[key] !== "string" || (d[key] as string).startsWith("#")) return false;
        const { config, warnings } = sanitize({ ...d, [key]: id });
        return warnings.length === 0 && config[key] === id;
      });
      if (ok.length) slots[key] = ok.sort();
    }
    out[g] = slots;
  }
  return out;
}

/** Colour swatches of a colour key (hex), from the catalogue. */
export function swatches(key: ColourKey): string[] {
  const list = key === "skin" ? catalog.SKIN_TONES : key === "hairColor" ? catalog.HAIR_COLORS : key === "eyeColor" ? catalog.EYE_COLORS : catalog.GARMENT_COLORS;
  return list.map((s) => s.hex.toUpperCase());
}

/* ───────── colour maths (CIELAB, D65) ───────── */

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fLab = (t: number) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);

/** CIELAB of a #RRGGBB colour (same constants as tint_study.py). */
export function hexToLab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089;
  return [116 * fLab(y) - 16, 500 * (fLab(x) - fLab(y)), 200 * (fLab(y) - fLab(z))];
}

export const deltaE76 = (a: string, b: string): number => {
  const [p, q] = [hexToLab(a), hexToLab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

/**
 * How a colour value is obtained given the colours already rendered for a part: the render itself, a tint
 * from the nearest rendered colour (only where COLOUR_POLICY allows it), or "missing" (needs a render).
 */
export function colourPlan(key: ColourKey, target: string, rendered: string[]): { use: "render"; from: string } | { use: "tint"; from: string; deltaE: number } | { use: "missing" } {
  const t = target.toUpperCase();
  const r = rendered.map((x) => x.toUpperCase());
  if (r.includes(t)) return { use: "render", from: t };
  const p = COLOUR_POLICY[key];
  if (p.strategy !== "tint-near" || !r.length) return { use: "missing" };
  const [best] = r.map((x) => ({ x, d: deltaE76(x, t) })).sort((a, b) => a.d - b.d);
  const light = Math.max(hexToLab(t)[0], hexToLab(best.x)[0]);
  if (best.d <= (p.maxDeltaE ?? 0) && (p.maxL === undefined || light <= p.maxL)) return { use: "tint", from: best.x, deltaE: Math.round(best.d * 100) / 100 };
  return { use: "missing" };
}

/**
 * Minimum number of renders a colour key needs so every catalogue swatch is covered (greedy cover under
 * colourPlan: per-render keys = one render per swatch). Used for the production estimates.
 */
export function rendersNeeded(key: ColourKey): string[] {
  const all = swatches(key);
  if (COLOUR_POLICY[key].strategy !== "tint-near") return all;
  const chosen: string[] = [];
  const uncovered = new Set(all);
  while (uncovered.size) {
    let best = "";
    let cover: string[] = [];
    for (const c of all) {
      const cv = [...uncovered].filter((u) => colourPlan(key, u, [c]).use !== "missing");
      if (cv.length > cover.length) [best, cover] = [c, cv];
    }
    chosen.push(best);
    for (const u of cover) uncovered.delete(u);
  }
  return chosen;
}
