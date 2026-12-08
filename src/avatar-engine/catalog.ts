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
  { id: "full", label: "Full", p: { w: 24, up: 8.5, low: 11, shoulder: 177.8, chest: 138.4, waist: 123.7, hip: 135.5, arm: 29.9, thigh: 60.8, calf: 36.2, neck: 41.7, forearm: 20.9 } },
  { id: "wide", label: "Wide", p: { w: 27, up: 5.5, low: 7.5 } },
  { id: "bow", label: "Cupid's bow", p: { w: 21, up: 7.5, low: 9 } },
];

/**
 * Half-widths in units at fixed anchors; the garment generators read the same numbers. 8 builds per gender
 * (AVATAR_INCLUSIVE_PLAN.md §1, §5): neutral labels, ordered by silhouette width (never by "progress"), none
 * locked, default `medium`. `stocky` is male only, `curvy` female only. slim / athletic / muscular keep their
 * former numbers and `full` takes the former `solid` ones; the other builds are interpolated between them so the
 * vector prototype keeps drawing every id. Former ids are migrated by config.ts sanitize (LEGACY_BUILDS).
 */
// V5 (AVATAR_BODY_V5.md §1): medium × the ratios MPFB2 reached within ±3 % (builds_fit_report_v5.json, mean of m/f);
// where the fit missed (very-full shoulder, waist, neck) the target ratio of builds_targets_v5.json.
export const BUILDS: Opt[] = [
  { id: "very-slim", label: "Very slim", p: { shoulder: 141.2, chest: 98.2, waist: 80.1, hip: 101.2, arm: 16.1, forearm: 13.3, thigh: 38.7, calf: 24.2, neck: 29.6, mass: 0 } },
  { id: "slim", label: "Slim", p: { shoulder: 151.7, chest: 108.3, waist: 87, hip: 107.7, arm: 19.7, forearm: 15.3, thigh: 44.7, calf: 27.7, neck: 32.7, mass: 0 } },
  { id: "medium", label: "Medium", p: { shoulder: 161.9, chest: 118.3, waist: 95.2, hip: 114.6, arm: 23.9, forearm: 17.6, thigh: 50.7, calf: 31.1, neck: 35.9, mass: 0.25 } },
  { id: "athletic", label: "Athletic", p: { shoulder: 176.6, chest: 130.4, waist: 92.3, hip: 114.6, arm: 28.7, forearm: 20.3, thigh: 55.9, calf: 34.3, neck: 39.4, mass: 0.5 } },
  { id: "muscular", label: "Muscular", p: { shoulder: 192.1, chest: 144.4, waist: 101.9, hip: 121.1, arm: 33.8, forearm: 23.1, thigh: 61.9, calf: 38, neck: 44.9, mass: 1 } },
  { id: "stocky", label: "Stocky", genders: ["m"], p: { shoulder: 183.6, chest: 146.6, waist: 126.7, hip: 137.9, arm: 31.2, forearm: 21.6, thigh: 62.8, calf: 37.5, neck: 44.6, mass: 0.8 } },
  { id: "curvy", label: "Curvy", genders: ["f"], p: { shoulder: 159.8, chest: 132.6, waist: 100.1, hip: 148.8, arm: 25.7, forearm: 18.6, thigh: 62, calf: 34.8, neck: 35.9, mass: 0.3 } },
  { id: "full", label: "Full", p: { shoulder: 178.9, chest: 141.4, waist: 131.6, hip: 139.2, arm: 30.7, forearm: 21.3, thigh: 62.4, calf: 36.6, neck: 42.6, mass: 0.6 } },
  { id: "very-full", label: "Very full", p: { shoulder: 189.4, chest: 156, waist: 148.6, hip: 157.7, arm: 35.3, forearm: 23.9, thigh: 70.8, calf: 40.5, neck: 45.2, mass: 0.6 } },
];

/** Former build ids → current ids (saved looks keep loading; AVATAR_INCLUSIVE_PLAN.md §1). Unlisted ids are unchanged. */
export const LEGACY_BUILDS: Readonly<Record<string, string>> = { lean: "medium", solid: "full", broad: "stocky" };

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

/**
 * Size of the catalogue: [V4 target per gender, legacy options `sanitize` accepts today (vector prototype set)].
 * The V4 options themselves are declared one by one in STUDIO_CATALOG below.
 */
export const CATALOG_TARGET = {
  bases: [2, 2],
  faceShapes: [6, FACE_SHAPES.length],
  hairStylesPerGender: [20, 5],
  hairColors: [12, HAIR_COLORS.length],
  browShapes: [6, BROW_SHAPES.length],
  eyeShapes: [6, EYE_SHAPES.length],
  eyeColors: [8, EYE_COLORS.length],
  noseShapes: [6, NOSE_SHAPES.length],
  lipShapes: [6, LIP_SHAPES.length],
  beards: [10, BEARDS.length - 1],
  skinTones: [10, SKIN_TONES.length],
  builds: [8, BUILDS.length],
  tops: [15, TOPS.length],
  bottoms: [10, BOTTOMS.length],
  shoes: [8, SHOES.length],
  accessories: [15, ACCESSORIES.length],
} as const;

/* ───────────── V4 studio catalogue (targets, stable ids per gender) ───────────── */

/**
 * Editor slots of the V4 studio. Each maps to an existing AvatarConfigV1 field (config.ts is unchanged): option
 * values are strings, colours are written into the config as hex. A face preset (face-presets.ts) is not a slot of
 * its own: it writes face + eyes + brows + nose + lips at once.
 */
export type StudioSlot =
  | "skin"
  | "face"
  | "eyes"
  | "eyeColor"
  | "brows"
  | "nose"
  | "lips"
  | "hair"
  | "hairColor"
  | "beard"
  | "build"
  | "top"
  | "bottom"
  | "shoes"
  | "accessories";

/**
 * One option of the V4 catalogue. `id` is stable and file-name safe (`[a-z0-9]+(-[a-z0-9]+)*`; colour ids `[a-z]+`,
 * as import_batch.py's MASTER `_{tone}` and `~{colour}` suffixes require), so it is also the stem of its asset ids.
 * `hex` = the value written into the config for colour slots. Ids that `sanitize` does not accept yet are DECLARED
 * only (planned): they cannot be saved until their art passes QA and the id is promoted into the legacy list above
 * (AVATAR_STUDIO_V4.md §2.3).
 */
export type StudioOption = { id: string; label: string; genders: Gender[]; hex?: string; labels?: Partial<Record<Gender, string>> };

/** V4 targets per gender (the brief). `beard` counts styles without "none"; the female beard slot is "none" only. */
export const STUDIO_TARGET: Record<StudioSlot, Record<Gender, number>> = {
  skin: { m: 10, f: 10 },
  face: { m: 6, f: 6 },
  eyes: { m: 6, f: 6 },
  eyeColor: { m: 8, f: 8 },
  brows: { m: 6, f: 6 },
  nose: { m: 6, f: 6 },
  lips: { m: 6, f: 6 },
  hair: { m: 20, f: 20 },
  hairColor: { m: 12, f: 12 },
  beard: { m: 10, f: 0 },
  build: { m: 8, f: 8 },
  top: { m: 15, f: 15 },
  bottom: { m: 10, f: 10 },
  shoes: { m: 8, f: 8 },
  accessories: { m: 15, f: 15 },
};

const MF: Gender[] = ["m", "f"];
const opts = (rows: [string, string, Gender[]?, Partial<Record<Gender, string>>?][]): StudioOption[] =>
  rows.map(([id, label, genders, labels]) => ({ id, label, genders: genders ?? MF, ...(labels ? { labels } : {}) }));
const swatchOpts = (rows: [string, string, string][]): StudioOption[] => rows.map(([id, label, hex]) => ({ id, label, genders: MF, hex }));

export const STUDIO_CATALOG: Record<StudioSlot, StudioOption[]> = {
  // 10 tones, each a per-render base (asset-schema COLOUR_POLICY.skin). warm = m master, beige = f master.
  skin: swatchOpts([
    ["porcelain", "Porcelain", "#F6DCC9"],
    ["fair", "Fair", "#E6BD9C"],
    ["light", "Light", "#DCAE8A"],
    ["beige", "Beige", "#D3A07C"],
    ["warm", "Warm", "#C99270"],
    ["olive", "Olive", "#B07D58"],
    ["tan", "Tan", "#A06E4C"],
    ["bronze", "Bronze", "#825336"],
    ["mocha", "Mocha", "#5F3A25"],
    ["deep", "Deep", "#4E2F1F"],
  ]),
  face: opts([["oval", "Oval"], ["square", "Square"], ["round", "Round"], ["angular", "Angular"], ["long", "Long"], ["heart", "Heart"]]),
  eyes: opts([["almond", "Almond"], ["round", "Round"], ["hooded", "Hooded"], ["upturned", "Upturned"], ["monolid", "Monolid"], ["downturned", "Downturned"]]),
  eyeColor: swatchOpts([
    ["darkbrown", "Dark brown", "#3A2418"],
    ["brown", "Brown", "#5A3820"],
    ["amber", "Amber", "#8A5A22"],
    ["hazel", "Hazel", "#6E5E2E"],
    ["green", "Green", "#46653F"],
    ["blue", "Blue", "#41618A"],
    ["grey", "Grey", "#6E7377"],
    ["black", "Near black", "#1E1714"],
  ]),
  brows: opts([["straight", "Straight"], ["soft", "Soft arch"], ["high", "High arch"], ["thick", "Bold"], ["fine", "Fine"], ["angled", "Angled"]]),
  nose: opts([["straight", "Straight"], ["button", "Button"], ["wide", "Wide"], ["aquiline", "Aquiline"], ["narrow", "Narrow"], ["upturned", "Upturned"]]),
  lips: opts([["balanced", "Balanced"], ["thin", "Thin"], ["full", "Full"], ["wide", "Wide"], ["bow", "Cupid's bow"], ["soft", "Soft"]]),
  hair: opts([
    // shared ids (same hairstyle family, one file per gender)
    ["curls", "Curly top"],
    ["long", "Long straight"],
    ["bun", "Top bun"],
    ["afro", "Afro"],
    ["locs", "Locs"],
    ["waves", "Waves"],
    ["cornrows", "Cornrows"],
    ["twists", "Twists"],
    ["buzz", "Buzz cut"],
    // male
    ["crop", "Textured crop", ["m"]],
    ["slick", "Slick back", ["m"]],
    ["fade", "Skin fade", ["m"]],
    ["quiff", "Quiff", ["m"]],
    ["side-part", "Side part", ["m"]],
    ["undercut", "Undercut", ["m"]],
    ["fringe", "Textured fringe", ["m"]],
    ["taper", "Taper", ["m"]],
    ["pompadour", "Pompadour", ["m"]],
    ["shoulder", "Shoulder length", ["m"]],
    ["shaved", "Shaved", ["m"]],
    // female
    ["ponytail", "Sleek ponytail", ["f"]],
    ["bob", "Bob", ["f"]],
    ["pixie", "Pixie", ["f"]],
    ["lob", "Long bob", ["f"]],
    ["braid", "Single braid", ["f"]],
    ["box-braids", "Box braids", ["f"]],
    ["high-ponytail", "High ponytail", ["f"]],
    ["low-bun", "Low bun", ["f"]],
    ["half-up", "Half up", ["f"]],
    ["shag", "Shag", ["f"]],
    ["bangs", "Curtain bangs", ["f"]],
  ]),
  hairColor: swatchOpts([
    ["jet", "Jet black", "#0F0E0D"],
    ["black", "Soft black", "#1E1915"],
    ["espresso", "Espresso", "#2E2019"],
    ["darkbrown", "Dark brown", "#3D2A1E"],
    ["brown", "Brown", "#5A3C28"],
    ["chestnut", "Chestnut", "#6E4430"],
    ["auburn", "Auburn", "#7A3A24"],
    ["copper", "Copper", "#9A5232"],
    ["ash", "Ash blonde", "#A08C6E"],
    ["honey", "Honey blonde", "#B48A55"],
    ["platinum", "Platinum", "#DCCFB8"],
    ["silver", "Silver", "#A7A6A3"],
  ]),
  beard: opts([
    ["none", "Clean"],
    ["stubble", "Stubble", ["m"]],
    ["heavy-stubble", "Heavy stubble", ["m"]],
    ["mustache", "Moustache", ["m"]],
    ["goatee", "Goatee", ["m"]],
    ["circle", "Circle beard", ["m"]],
    ["van-dyke", "Van Dyke", ["m"]],
    ["short", "Short boxed", ["m"]],
    ["corporate", "Corporate", ["m"]],
    ["full", "Full", ["m"]],
    ["long", "Long", ["m"]],
  ]),
  // 8 per gender, ordered by silhouette width (never by "progress"); default medium; none locked (plan §5)
  build: opts([
    ["very-slim", "Very slim"],
    ["slim", "Slim"],
    ["medium", "Medium"],
    ["athletic", "Athletic"],
    ["muscular", "Muscular"],
    ["stocky", "Stocky", ["m"]],
    ["curvy", "Curvy", ["f"]],
    ["full", "Full"],
    ["very-full", "Very full"],
  ]),
  top: opts([
    ["tee", "Performance tee"],
    ["hoodie", "Tech zip hoodie"],
    ["tank", "Training tank", MF, { f: "Sports bra" }],
    ["longsleeve", "Long-sleeve base"],
    ["oversized-tee", "Oversized tee"],
    ["compression", "Compression top"],
    ["crewneck", "Crewneck sweatshirt"],
    ["quarter-zip", "Quarter zip"],
    ["henley", "Henley"],
    ["polo", "Polo"],
    ["oxford", "Oxford shirt"],
    ["track-jacket", "Track jacket"],
    ["bomber", "Bomber"],
    ["windbreaker", "Windbreaker"],
    ["gilet", "Gilet"],
  ]),
  bottom: opts([
    ["joggers", "Tapered joggers"],
    ["shorts", "Training shorts"],
    ["leggings", "Leggings"],
    ["track-pants", "Track pants"],
    ["jeans", "Jeans"],
    ["chinos", "Chinos"],
    ["cargo", "Cargo pants"],
    ["running-shorts", "Running shorts"],
    ["biker-shorts", "Biker shorts"],
    ["wide-leg", "Wide-leg pants"],
  ]),
  shoes: opts([
    ["trainers", "Runner"],
    ["minimal", "Minimal court"],
    ["high", "High-top"],
    ["trail", "Trail runner"],
    ["training", "Cross trainer"],
    ["slip-on", "Slip-on"],
    ["boots", "Boots"],
    ["slides", "Slides"],
  ]),
  accessories: opts([
    ["watch", "Watch"],
    ["glasses", "Glasses"],
    ["chain", "Chain"],
    ["earrings", "Studs"],
    ["headphones", "Headphones"],
    ["cap", "Cap"],
    ["beanie", "Beanie"],
    ["sunglasses", "Sunglasses"],
    ["earbuds", "Earbuds"],
    ["headband", "Headband"],
    ["bracelet", "Bracelet"],
    ["ring", "Ring"],
    ["backpack", "Backpack"],
    ["towel", "Towel"],
    ["bucket-hat", "Bucket hat"],
  ]),
};

/** Legacy lists `sanitize` validates against (config.ts LISTS), per studio slot. Colour slots: any hex. */
const LEGACY: Partial<Record<StudioSlot, Opt[]>> = {
  face: FACE_SHAPES,
  eyes: EYE_SHAPES,
  brows: BROW_SHAPES,
  nose: NOSE_SHAPES,
  lips: LIP_SHAPES,
  hair: HAIR_STYLES,
  beard: BEARDS,
  build: BUILDS,
  top: TOPS,
  bottom: BOTTOMS,
  shoes: SHOES,
  accessories: ACCESSORIES,
};

/** Options of a slot for a gender, in catalogue order. */
export const studioOptions = (slot: StudioSlot, g: Gender): StudioOption[] => STUDIO_CATALOG[slot].filter((o) => o.genders.includes(g));
/** Display name of a studio option for a gender. */
export const studioLabel = (o: StudioOption, g: Gender): string => o.labels?.[g] ?? o.label;

/**
 * True when AvatarConfigV1 `sanitize` keeps this value today (it can be saved). Colour slots take any hex. Mirrors
 * config.ts (gender filter; female beard forced to "none"; accessories not gendered) without importing it.
 */
export function studioAccepted(slot: StudioSlot, g: Gender, id: string): boolean {
  if (slot === "skin" || slot === "eyeColor" || slot === "hairColor") return true;
  if (slot === "beard" && g === "f") return id === "none";
  const list = LEGACY[slot] ?? [];
  return (slot === "accessories" ? list : forGender(list, g)).some((o) => o.id === id);
}

/** Every declared studio id per gender and slot (import validation, docs). Colour slots list colour ids. */
export function studioOptionIds(): Record<Gender, Record<StudioSlot, string[]>> {
  const out = {} as Record<Gender, Record<StudioSlot, string[]>>;
  for (const g of MF) {
    const row = {} as Record<StudioSlot, string[]>;
    for (const slot of Object.keys(STUDIO_CATALOG) as StudioSlot[]) row[slot] = studioOptions(slot, g).map((o) => o.id);
    out[g] = row;
  }
  return out;
}

/** Studio colour option of a hex value (case-insensitive), if it is a catalogue swatch. */
export const studioSwatchOf = (slot: "skin" | "eyeColor" | "hairColor", hex: string): StudioOption | undefined =>
  STUDIO_CATALOG[slot].find((o) => o.hex !== undefined && o.hex.toUpperCase() === String(hex).toUpperCase());
