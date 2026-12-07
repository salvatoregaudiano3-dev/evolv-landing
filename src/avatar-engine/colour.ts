/**
 * Colour realisation records (pure data + lookups): for every catalogue colour of the colour slots, whether the
 * approved art RENDERS it, a DERIVED layer (computed at build time from approved art by
 * scripts/avatar/colour.py — never invented art) realises it, or it NEEDS A RENDER (no image: the engine/editor
 * must not offer it as illustrated).
 *
 * Source of truth for the numbers: scripts/avatar/reports/colour/colour_study.json (`colour.py study`) and the
 * derive() output `derived.json`; tests/avatar-colour.test.ts checks this file against both. AVATAR_COLOUR.md
 * explains the methods and thresholds.
 *
 * Verdicts (Dec 2026, measured on the two bust masters):
 * - eyeColor: iris-only recolour, production-ready for 7 colours per gender (the 8th, brown, is the rendered one).
 * - hairColor / brows: NOT derived. The only check available (one real dark render tinted towards the other)
 *   errs 2.08–2.39 mean band ΔE76, worse than not tinting (1.02): the two renders are the same colour in
 *   practice (f "darkbrown" measures as dark as m "espresso"), so a dark-family tint cannot be validated; light
 *   colours clip/flatten. Every hair colour except the depicted one needs a render; brows follow.
 * - skin: per tone render (guided Lab transfer, one adjacent step: 6.1–6.3 mean band ΔE vs 8.55 untinted).
 * - topColor: per render; graphite and navy pass the grain/clipping metrics on the masters' tee ("candidate"),
 *   but no garment mask/derive step exists yet, so they are not realised.
 */
import { EYE_COLORS, GARMENT_COLORS, HAIR_COLORS, SKIN_TONES, type Gender, type Swatch } from "./catalog.ts";

export type ColourSlot = "eyeColor" | "hairColor" | "browColor" | "skin" | "topColor";
export type ColourRealisation = "rendered" | "derived" | "needs-render";

/** One derived layer, as colour.py derive() writes it in derived.json (src relative to the derive output dir). */
export type DerivedColourLayer = {
  gender: Gender;
  slot: ColourSlot;
  id: string;
  value: string;
  src: string;
  /** bust-canvas px (1024 × 1536), source-over on top of `over` */
  x: number;
  y: number;
  w: number;
  h: number;
  /** "base" = the bust base / master; "hair:<key>" = over that hair part */
  over: "base" | `hair:${string}`;
  derivedFrom: string;
  status: "derived";
  metrics: Record<string, number | string>;
};

export type ColourAvailability = {
  slot: ColourSlot;
  gender: Gender;
  id: string | null;
  value: string;
  status: ColourRealisation;
  /** derived layer to composite (status "derived" only) */
  layer?: DerivedColourLayer;
  /** "candidate" = passes the measurements but no derive step realises it yet (still needs-render) */
  note?: string;
};

/** What each master renders (masters.json `depicts`). */
export const RENDERED_COLOURS: Record<Gender, Partial<Record<ColourSlot, string>>> = {
  m: { eyeColor: "#5A3820", hairColor: "#2E2019", browColor: "#2E2019", skin: "#C99270", topColor: "#141416" },
  f: { eyeColor: "#5A3820", hairColor: "#3D2A1E", browColor: "#3D2A1E", skin: "#D3A07C", topColor: "#141416" },
};

/** Option targets of this study (catalogue ids): 8 eye colours, 12 hair colours, 10 skin tones. */
export const COLOUR_TARGETS = {
  eyeColor: ["darkbrown", "brown", "amber", "hazel", "green", "blue", "grey", "black"],
  hairColor: ["jet", "black", "espresso", "darkbrown", "brown", "chestnut", "auburn", "copper", "ash", "sand", "platinum", "silver"],
  skin: ["porcelain", "ivory", "fair", "light", "beige", "warm", "honey", "tan", "brown", "deep"],
} as const;

/**
 * Measured eye region per gender, in HEAD-SPACE px (the legacy 1024 × 1536 bust canvas, where the derive step ran).
 * On a wide bust canvas (1536 × 1536) the region sits at + origin ([256, 0]): use derivedColourLayers(g, slot, origin).
 */
export const EYE_BOX_HEAD_SPACE: Record<Gender, readonly [number, number, number, number]> = { m: [426, 423, 188, 36], f: [422, 481, 204, 41] };
const eyeBox = EYE_BOX_HEAD_SPACE;

/** [id, outsideDE, catchlightDE, lumaCorr, lumaStdRatio, gamutMappedPct, clipPct, achievedDE] per gender. */
const EYE_METRICS: Record<Gender, [string, number, number, number, number, number, number, number][]> = {
  m: [
    ["darkbrown", 0, 0, 0.9695, 0.653, 0, 0, 0.83],
    ["amber", 0, 0, 0.9891, 1.575, 3.67, 0, 1.57],
    ["hazel", 0, 0, 0.9907, 1.499, 0, 0, 1.46],
    ["green", 0, 0, 0.9898, 1.478, 13.56, 0, 2.68],
    ["blue", 0, 0, 0.988, 1.519, 29.38, 0, 4.58],
    ["grey", 0, 0, 0.9831, 1.793, 0, 0, 2.05],
    ["black", 0, 0, 0.9532, 0.601, 0, 0, 1.4],
  ],
  f: [
    ["darkbrown", 0, 0, 0.9503, 0.608, 0, 0, 0.92],
    ["amber", 0, 0, 0.9867, 1.653, 0, 0, 1.53],
    ["hazel", 0, 0, 0.9886, 1.566, 0, 0, 1.33],
    ["green", 0, 0, 0.9879, 1.55, 0.59, 0, 2.12],
    ["blue", 0, 0, 0.9857, 1.604, 12.77, 0, 3.37],
    ["grey", 0, 0, 0.9802, 1.903, 0, 0, 2.09],
    ["black", 0, 0, 0.9193, 0.552, 0, 0, 1.5],
  ],
};

const hexOf = (list: Swatch[], id: string) => list.find((s) => s.id === id)?.hex ?? "";

/** Every derived layer realised today (eye colour only). */
export const DERIVED_COLOUR_LAYERS: readonly DerivedColourLayer[] = (["m", "f"] as Gender[]).flatMap((g) =>
  EYE_METRICS[g].map(([id, outsideDE, catchlightDE, lumaCorr, lumaStdRatio, gamutMappedPct, clipPct, achievedDE]) => {
    const [x, y, w, h] = eyeBox[g];
    return {
      gender: g, slot: "eyeColor" as const, id, value: hexOf(EYE_COLORS, id), src: `${g}_bust_eye_${id}.webp`, x, y, w, h,
      over: "base" as const, derivedFrom: `art/avatar/masters/${g}_bust_master.webp`, status: "derived" as const,
      metrics: { outsideDE, catchlightDE, lumaCorr, lumaStdRatio, gamutMappedPct, clipPct, achievedDE },
    };
  }),
);

/** Measured "candidates" that are NOT realised (no derive step): still needs-render, reported with a note. */
export const COLOUR_CANDIDATES: Partial<Record<ColourSlot, Record<string, string>>> = {
  topColor: {
    graphite: "candidate: tint of the black tee passes (grain ×1.8, 0 % clipping); needs a garment mask + derive step",
    navy: "candidate: tint of the black tee passes (grain ×1.5, ≤ 0.9 % gamut-mapped); needs a garment mask + derive step",
  },
};

const SWATCHES: Record<ColourSlot, Swatch[]> = {
  eyeColor: EYE_COLORS, hairColor: HAIR_COLORS, browColor: HAIR_COLORS, skin: SKIN_TONES, topColor: GARMENT_COLORS,
};

const norm = (v: string) => v.trim().toUpperCase();

/** Resolve a value (catalogue id or hex) of a slot to its swatch. */
export function resolveColour(slot: ColourSlot, value: string): Swatch | undefined {
  const list = SWATCHES[slot];
  return list.find((s) => s.id === value) ?? list.find((s) => norm(s.hex) === norm(value));
}

/**
 * How `value` (catalogue id or hex) of `slot` is realised for `gender`. browColor follows hairColor (brows are
 * drawn in the hair colour; no brow colour is derived today).
 */
export function colourAvailability(gender: Gender, slot: ColourSlot, value: string): ColourAvailability {
  const sw = resolveColour(slot, value);
  const hex = sw ? sw.hex : value;
  const base = { slot, gender, id: sw?.id ?? null, value: hex };
  const rendered = RENDERED_COLOURS[gender][slot];
  if (rendered && norm(rendered) === norm(hex)) return { ...base, status: "rendered" };
  const layer = DERIVED_COLOUR_LAYERS.find((l) => l.gender === gender && l.slot === slot && norm(l.value) === norm(hex));
  if (layer) return { ...base, status: "derived", layer };
  const note = sw ? COLOUR_CANDIDATES[slot]?.[sw.id] : undefined;
  return note ? { ...base, status: "needs-render", note } : { ...base, status: "needs-render" };
}

/**
 * The derived layers of one gender (what a manifest builder publishes; `src` is relative to its output dir).
 * `origin`: head-space origin on the bust canvas of the target manifest ([256, 0] on the wide bust); default [0, 0]
 * gives the head-space records exactly as before.
 */
export function derivedColourLayers(gender: Gender, slot?: ColourSlot, origin: readonly [number, number] = [0, 0]): DerivedColourLayer[] {
  const out = DERIVED_COLOUR_LAYERS.filter((l) => l.gender === gender && (!slot || l.slot === slot));
  const [dx, dy] = origin;
  return dx === 0 && dy === 0 ? out : out.map((l) => ({ ...l, x: l.x + dx, y: l.y + dy }));
}

/** Counts per status for a slot over its targets (editor summaries / QA). */
export function colourCoverage(gender: Gender, slot: "eyeColor" | "hairColor" | "skin"): Record<ColourRealisation, string[]> {
  const out: Record<ColourRealisation, string[]> = { rendered: [], derived: [], "needs-render": [] };
  for (const id of COLOUR_TARGETS[slot]) out[colourAvailability(gender, slot, id).status].push(id);
  return out;
}
