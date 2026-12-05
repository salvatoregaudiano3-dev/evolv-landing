/**
 * EVOLV avatar engine — catalogue (v1 starter set).
 *
 * Shapes are PARAMETRIC: a face shape, a nose or a build is a set of numbers that deforms
 * shared base geometry along fixed anchors. Colours are TINTS applied at render time, with
 * neutral (black/white alpha) shading, so 15 hair colours cost 15 hex values, not 15 drawings.
 * Hand-authored parts (hairstyles, garments) are generators anchored to the same rig.
 */

export type Gender = "m" | "f";

export type Opt<P = Record<string, number>> = {
  id: string;
  label: string;
  p: P;
  genders?: Gender[];
  /** gender-specific display name (same option id, different garment name), e.g. tank → "Sports bra" for f */
  labels?: Partial<Record<Gender, string>>;
};
export type Swatch = { id: string; label: string; hex: string };

/* ───────────── colours (tints) ───────────── */

export const SKIN_TONES: Swatch[] = [
  ["porcelain", "Porcelain", "#F6DCC9"],
  ["ivory", "Ivory", "#EDCBB0"],
  ["fair", "Fair", "#E6BD9C"],
  ["light", "Light", "#DCAE8A"],
  ["beige", "Beige", "#D3A07C"],
  ["warm", "Warm", "#C99270"],
  ["honey", "Honey", "#BC8460"],
  ["olive", "Olive", "#B07D58"],
  ["tan", "Tan", "#A06E4C"],
  ["caramel", "Caramel", "#915F40"],
  ["bronze", "Bronze", "#825336"],
  ["brown", "Brown", "#70452C"],
  ["mocha", "Mocha", "#5F3A25"],
  ["deep", "Deep", "#4E2F1F"],
  ["ebony", "Ebony", "#3E2519"],
].map(([id, label, hex]) => ({ id, label, hex }));

export const HAIR_COLORS: Swatch[] = [
  ["jet", "Jet black", "#0F0E0D"],
  ["black", "Soft black", "#1E1915"],
  ["espresso", "Espresso", "#2E2019"],
  ["darkbrown", "Dark brown", "#3D2A1E"],
  ["brown", "Brown", "#5A3C28"],
  ["chestnut", "Chestnut", "#6E4430"],
  ["auburn", "Auburn", "#7A3A24"],
  ["copper", "Copper", "#9A5232"],
  ["lightbrown", "Light brown", "#80603F"],
  ["ash", "Ash blonde", "#A08C6E"],
  ["honey", "Honey blonde", "#B48A55"],
  ["sand", "Sand blonde", "#C9A877"],
  ["platinum", "Platinum", "#DCCFB8"],
  ["silver", "Silver", "#A7A6A3"],
  ["white", "White", "#DAD8D3"],
].map(([id, label, hex]) => ({ id, label, hex }));

export const EYE_COLORS: Swatch[] = [
  ["darkbrown", "Dark brown", "#3A2418"],
  ["brown", "Brown", "#5A3820"],
  ["amber", "Amber", "#8A5A22"],
  ["hazel", "Hazel", "#6E5E2E"],
  ["olive", "Olive", "#5C5E34"],
  ["green", "Green", "#46653F"],
  ["teal", "Teal", "#3F6466"],
  ["blue", "Blue", "#41618A"],
  ["steel", "Steel blue", "#5B7186"],
  ["grey", "Grey", "#6E7377"],
  ["slate", "Slate", "#4C5259"],
  ["black", "Near black", "#1E1714"],
].map(([id, label, hex]) => ({ id, label, hex }));

/** Garments are black by default (EVOLV line); a few tints for contrast pieces. */
export const GARMENT_COLORS: Swatch[] = [
  ["black", "Black", "#141416"],
  ["graphite", "Graphite", "#26272B"],
  ["stone", "Stone", "#8E8981"],
  ["ivory", "Ivory", "#E8E2D6"],
  ["olive", "Olive", "#3B3F33"],
  ["navy", "Midnight", "#1C2130"],
].map(([id, label, hex]) => ({ id, label, hex }));

/* ───────────── parametric shapes ───────────── */

/**
 * Face: half-widths (units) and vertical positions relative to the head rig.
 * cheek = half width at cheekbones, jaw = half width at jaw angle, chin = half width of chin,
 * jawY / chinY = vertical offsets, temple = half width at temples.
 */
export const FACE_SHAPES: Opt[] = [
  { id: "oval", label: "Oval", p: { temple: 64, cheek: 68, jaw: 55, jawY: 0, chin: 19, chinY: 0 } },
  { id: "square", label: "Square", p: { temple: 66, cheek: 69, jaw: 63, jawY: 6, chin: 26, chinY: -2 } },
  { id: "round", label: "Round", p: { temple: 65, cheek: 72, jaw: 60, jawY: -6, chin: 24, chinY: -8 } },
  { id: "angular", label: "Angular", p: { temple: 62, cheek: 70, jaw: 52, jawY: 10, chin: 17, chinY: 6 } },
  { id: "long", label: "Long", p: { temple: 61, cheek: 64, jaw: 53, jawY: 12, chin: 19, chinY: 14 } },
  { id: "heart", label: "Heart", p: { temple: 67, cheek: 70, jaw: 50, jawY: 2, chin: 15, chinY: 4 } },
];

export const EAR_SHAPES: Opt[] = [
  { id: "standard", label: "Standard", p: { size: 1, out: 1 } },
  { id: "small", label: "Small", p: { size: 0.86, out: 0.8 } },
  { id: "prominent", label: "Prominent", p: { size: 1.06, out: 1.5 } },
];

/** w = half width, h = half height of the opening, tilt = outer-corner lift, lid = upper-lid fold visibility. */
export const EYE_SHAPES: Opt[] = [
  { id: "almond", label: "Almond", p: { w: 15, h: 6.2, tilt: 1.5, lid: 1 } },
  { id: "round", label: "Round", p: { w: 14, h: 7.6, tilt: 0, lid: 1.1 } },
  { id: "hooded", label: "Hooded", p: { w: 15, h: 5.2, tilt: 0.5, lid: 0.2 } },
  { id: "upturned", label: "Upturned", p: { w: 15, h: 6, tilt: 3.4, lid: 0.9 } },
  { id: "monolid", label: "Monolid", p: { w: 15.5, h: 5, tilt: 2.2, lid: 0 } },
];

/** arch = peak lift, thick = max thickness, len = half length, y = vertical offset. */
export const BROW_SHAPES: Opt[] = [
  { id: "straight", label: "Straight", p: { arch: 2, thick: 6.5, len: 19, y: 0, taper: 0.5 } },
  { id: "soft", label: "Soft arch", p: { arch: 6, thick: 6, len: 19, y: -1, taper: 0.45 } },
  { id: "high", label: "High arch", p: { arch: 10, thick: 5, len: 18, y: -3, taper: 0.4 } },
  { id: "thick", label: "Bold", p: { arch: 4, thick: 8.5, len: 20, y: 0, taper: 0.6 } },
  { id: "fine", label: "Fine", p: { arch: 7, thick: 3.6, len: 18, y: -2, taper: 0.35 } },
];

/** w = nostril half width, len = bridge length, tip = tip roundness, bridge = bridge width. */
export const NOSE_SHAPES: Opt[] = [
  { id: "straight", label: "Straight", p: { w: 17, len: 1, tip: 1, bridge: 7 } },
  { id: "button", label: "Button", p: { w: 15, len: 0.88, tip: 1.25, bridge: 6 } },
  { id: "wide", label: "Wide", p: { w: 22, len: 0.96, tip: 1.2, bridge: 8.5 } },
  { id: "aquiline", label: "Aquiline", p: { w: 16, len: 1.08, tip: 0.85, bridge: 7.5 } },
  { id: "narrow", label: "Narrow", p: { w: 14, len: 1.04, tip: 0.9, bridge: 5.5 } },
];

/** w = half width, up/low = upper/lower lip fullness. */
export const LIP_SHAPES: Opt[] = [
  { id: "balanced", label: "Balanced", p: { w: 23, up: 6, low: 8 } },
  { id: "thin", label: "Thin", p: { w: 22, up: 4, low: 5.5 } },
  { id: "full", label: "Full", p: { w: 24, up: 8.5, low: 11 } },
  { id: "wide", label: "Wide", p: { w: 27, up: 5.5, low: 7.5 } },
  { id: "bow", label: "Cupid's bow", p: { w: 21, up: 7.5, low: 9 } },
];

/** Half-widths in units at fixed anchors; the garment generators read the same numbers. */
export const BUILDS: Opt[] = [
  { id: "slim", label: "Slim", p: { shoulder: 153.4, chest: 111.5, waist: 92.4, hip: 113.1, arm: 21.2, forearm: 16.1, thigh: 48.1, calf: 29.3, neck: 33.6, mass: 0 } },
  { id: "athletic", label: "Athletic", p: { shoulder: 170.4, chest: 125.1, waist: 98, hip: 116, arm: 26.5, forearm: 19, thigh: 53.3, calf: 32.9, neck: 38.1, mass: 0.5 } },
  { id: "muscular", label: "Muscular", p: { shoulder: 187.4, chest: 138.7, waist: 106.4, hip: 121.8, arm: 31.9, forearm: 21.8, thigh: 58.5, calf: 36.6, neck: 42.6, mass: 1 } },
  { id: "solid", label: "Solid", p: { shoulder: 178.9, chest: 141.4, waist: 131.6, hip: 139.2, arm: 30.7, forearm: 21.3, thigh: 62.4, calf: 36.6, neck: 42.6, mass: 0.6 } },
];

export const HAIR_STYLES: Opt[] = [
  { id: "crop", label: "Textured crop", p: { len: 1 }, genders: ["m"] },
  { id: "slick", label: "Slick back", p: { len: 1 }, genders: ["m"] },
  { id: "buzz", label: "Buzz cut", p: { len: 0.2 }, genders: ["m"] },
  { id: "curls", label: "Curly top", p: { len: 1 }, genders: ["m", "f"] },
  { id: "long", label: "Long straight", p: { len: 1 }, genders: ["f", "m"] },
  { id: "ponytail", label: "Sleek ponytail", p: { len: 1 }, genders: ["f"] },
  { id: "bob", label: "Bob", p: { len: 1 }, genders: ["f"] },
  { id: "bun", label: "Top bun", p: { len: 1 }, genders: ["f", "m"] },
];

export const BEARDS: Opt[] = [
  { id: "none", label: "Clean", p: { a: 0 } },
  { id: "stubble", label: "Stubble", p: { a: 0.28 } },
  { id: "mustache", label: "Moustache", p: { a: 1 } },
  { id: "goatee", label: "Goatee", p: { a: 1 } },
  { id: "short", label: "Short boxed", p: { a: 1 } },
  { id: "full", label: "Full", p: { a: 1 } },
];

export const TOPS: Opt[] = [
  { id: "tee", label: "Performance tee", p: {} },
  { id: "hoodie", label: "Tech zip hoodie", p: {} },
  { id: "tank", label: "Training tank", labels: { f: "Sports bra" }, p: {} },
  { id: "longsleeve", label: "Long-sleeve base", p: {} },
];

export const BOTTOMS: Opt[] = [
  { id: "joggers", label: "Tapered joggers", p: {} },
  { id: "shorts", label: "Training shorts", p: {} },
  { id: "leggings", label: "Leggings", p: {} },
];

export const SHOES: Opt[] = [
  { id: "trainers", label: "Runner", p: {} },
  { id: "minimal", label: "Minimal court", p: {} },
  { id: "high", label: "High-top", p: {} },
];

export const ACCESSORIES: Opt[] = [
  { id: "watch", label: "Watch", p: {} },
  { id: "glasses", label: "Glasses", p: {} },
  { id: "chain", label: "Chain", p: {} },
  { id: "earrings", label: "Studs", p: {} },
  { id: "headphones", label: "Headphones", p: {} },
];

export const EXPRESSIONS: Opt[] = [
  { id: "neutral", label: "Neutral", p: { smile: 0, brow: 0 } },
  { id: "smile", label: "Smile", p: { smile: 1, brow: 0.3 } },
  { id: "focused", label: "Focused", p: { smile: -0.25, brow: -1 } },
];

/** Display name of an option for a gender. */
export const optLabel = (o: Opt, g: Gender) => o.labels?.[g] ?? o.label;
export const forGender = (list: Opt[], g: Gender) => list.filter((o) => !o.genders || o.genders.includes(g));
export const find = <T extends { id: string }>(list: T[], id: string): T => list.find((o) => o.id === id) ?? list[0];

/** Size of the planned full catalogue (brief) vs the v1 starter set, for docs/tests. */
export const CATALOG_TARGET = {
  bases: [2, 2],
  faceShapes: [12, FACE_SHAPES.length],
  hairStylesPerGender: [30, 5],
  hairColors: [15, HAIR_COLORS.length],
  browShapes: [10, BROW_SHAPES.length],
  eyeShapes: [10, EYE_SHAPES.length],
  eyeColors: [12, EYE_COLORS.length],
  noseShapes: [10, NOSE_SHAPES.length],
  lipShapes: [10, LIP_SHAPES.length],
  beards: [15, BEARDS.length - 1],
  skinTones: [15, SKIN_TONES.length],
  builds: [8, BUILDS.length],
  tops: [30, TOPS.length],
  bottoms: [20, BOTTOMS.length],
  shoes: [20, SHOES.length],
  accessories: [30, ACCESSORIES.length],
} as const;
