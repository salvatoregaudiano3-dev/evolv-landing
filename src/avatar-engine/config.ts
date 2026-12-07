/**
 * Avatar configuration: versioned, serialisable, validated.
 * The same JSON travels between the landing, local storage and the future app.
 */
import {
  ACCESSORIES,
  BEARDS,
  BOTTOMS,
  BROW_SHAPES,
  BUILDS,
  EAR_SHAPES,
  EXPRESSIONS,
  EYE_COLORS,
  EYE_SHAPES,
  FACE_SHAPES,
  GARMENT_COLORS,
  HAIR_COLORS,
  HAIR_STYLES,
  LEGACY_BUILDS,
  LIP_SHAPES,
  NOSE_SHAPES,
  SHOES,
  SKIN_TONES,
  TOPS,
  forGender,
  type Gender,
  type Opt,
} from "./catalog.ts";
import { isHex } from "./geometry.ts";

export const SCHEMA = "evolv.avatar";
export const VERSION = 1;

export type AvatarConfig = {
  gender: Gender;
  skin: string; // hex
  build: string;
  face: string;
  ears: string;
  eyes: string;
  eyeColor: string; // hex
  brows: string;
  nose: string;
  lips: string;
  hair: string;
  hairColor: string; // hex (also brows and beard)
  beard: string;
  top: string;
  topColor: string; // hex
  bottom: string;
  bottomColor: string; // hex
  shoes: string;
  shoesColor: string; // hex
  accessories: string[];
  expression: string;
};

export const DEFAULTS: Record<Gender, AvatarConfig> = {
  m: {
    gender: "m",
    skin: "#C99270",
    build: "medium",
    face: "oval",
    ears: "standard",
    eyes: "almond",
    eyeColor: "#5A3820",
    brows: "straight",
    nose: "straight",
    lips: "balanced",
    hair: "crop",
    hairColor: "#2E2019",
    beard: "stubble",
    top: "tee",
    topColor: "#141416",
    bottom: "joggers",
    bottomColor: "#141416",
    shoes: "trainers",
    shoesColor: "#141416",
    accessories: ["watch"],
    expression: "neutral",
  },
  f: {
    gender: "f",
    skin: "#D3A07C",
    build: "medium",
    face: "heart",
    ears: "small",
    eyes: "almond",
    eyeColor: "#5A3820",
    brows: "soft",
    nose: "narrow",
    lips: "full",
    hair: "ponytail",
    hairColor: "#3D2A1E",
    beard: "none",
    top: "tank",
    topColor: "#141416",
    bottom: "leggings",
    bottomColor: "#141416",
    shoes: "trainers",
    shoesColor: "#141416",
    accessories: ["earrings"],
    expression: "neutral",
  },
};

type IdKey = "build" | "face" | "ears" | "eyes" | "brows" | "nose" | "lips" | "hair" | "beard" | "top" | "bottom" | "shoes" | "expression";
const LISTS: Record<IdKey, Opt[]> = {
  build: BUILDS,
  face: FACE_SHAPES,
  ears: EAR_SHAPES,
  eyes: EYE_SHAPES,
  brows: BROW_SHAPES,
  nose: NOSE_SHAPES,
  lips: LIP_SHAPES,
  hair: HAIR_STYLES,
  beard: BEARDS,
  top: TOPS,
  bottom: BOTTOMS,
  shoes: SHOES,
  expression: EXPRESSIONS,
};
const HEX_KEYS = ["skin", "eyeColor", "hairColor", "topColor", "bottomColor", "shoesColor"] as const;

/** Current id of a build id (former ids such as `lean`, `solid`, `broad` are migrated; anything else unchanged). */
export const migrateBuild = (id: string): string => (Object.hasOwn(LEGACY_BUILDS, id) ? LEGACY_BUILDS[id] : id);

const valid = (key: IdKey, id: unknown, g: Gender) => typeof id === "string" && forGender(LISTS[key], g).some((o) => o.id === id);

/** Coerce any input into a valid config. Unknown values fall back to the gender default and are reported. */
export function sanitize(input: unknown): { config: AvatarConfig; warnings: string[] } {
  const warnings: string[] = [];
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const g: Gender = raw.gender === "f" ? "f" : "m";
  if (raw.gender !== "m" && raw.gender !== "f") warnings.push("gender missing → male base");
  const d = DEFAULTS[g];
  const out: AvatarConfig = { ...d, accessories: [...d.accessories] };
  for (const k of Object.keys(LISTS) as IdKey[]) {
    if (raw[k] === undefined) continue;
    // former build ids load as their current id (catalog.ts LEGACY_BUILDS): a rename, not a repair, so no warning
    const v = k === "build" && typeof raw[k] === "string" ? migrateBuild(raw[k] as string) : raw[k];
    if (valid(k, v, g)) out[k] = v as string;
    else warnings.push(`${k}: "${String(raw[k])}" not available → "${d[k]}"`);
  }
  for (const k of HEX_KEYS) {
    if (raw[k] === undefined) continue;
    if (isHex(raw[k])) out[k] = (raw[k] as string).toUpperCase();
    else warnings.push(`${k}: invalid colour`);
  }
  if (g === "f" && out.beard !== "none") out.beard = "none";
  if (raw.accessories !== undefined) {
    if (Array.isArray(raw.accessories)) {
      out.accessories = [...new Set(raw.accessories.filter((a): a is string => typeof a === "string" && ACCESSORIES.some((o) => o.id === a)))];
      if (out.accessories.length !== raw.accessories.length) warnings.push("some accessories were not recognised");
    } else warnings.push("accessories must be a list");
  }
  return { config: out, warnings };
}

export function toJSON(c: AvatarConfig): string {
  return JSON.stringify({ schema: SCHEMA, version: VERSION, avatar: c }, null, 2);
}

export function fromJSON(text: string): { config: AvatarConfig; warnings: string[] } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "Not valid JSON." };
  }
  const d = data as { schema?: unknown; version?: unknown; avatar?: unknown };
  if (!d || d.schema !== SCHEMA) return { error: `Not an EVOLV avatar file (schema must be "${SCHEMA}").` };
  if (typeof d.version !== "number" || d.version > VERSION) return { error: `Unsupported version ${String(d.version)}.` };
  return sanitize(d.avatar);
}

/** Switch base gender keeping every compatible choice. */
export function switchGender(c: AvatarConfig, g: Gender): AvatarConfig {
  if (c.gender === g) return c;
  const keep = { ...c, gender: g } as Record<string, unknown>;
  const { config } = sanitize(keep);
  // Hairstyle not available for the new base → that base's default, not a random fallback.
  if (!valid("hair", c.hair, g)) config.hair = DEFAULTS[g].hair;
  return config;
}

/** Random but tasteful: garments stay in the EVOLV palette, mostly black. */
export function randomize(g: Gender, rand: () => number = Math.random): AvatarConfig {
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const id = (k: IdKey) => pick(forGender(LISTS[k], g)).id;
  const garment = () => (rand() < 0.65 ? GARMENT_COLORS[0].hex : pick(GARMENT_COLORS).hex);
  // Plausible combinations: deeper skin tones draw from the naturally common darker eye/hair colours.
  const si = Math.floor(rand() * SKIN_TONES.length);
  const deep = si >= SKIN_TONES.length * 0.55;
  const eyePool = deep || rand() < 0.55 ? EYE_COLORS.filter((e) => ["darkbrown", "brown", "black", "amber", "hazel"].includes(e.id)) : EYE_COLORS;
  const hairPool = deep ? HAIR_COLORS.slice(0, 5) : rand() < 0.15 ? HAIR_COLORS : HAIR_COLORS.slice(0, 10);
  return {
    gender: g,
    skin: SKIN_TONES[si].hex,
    build: id("build"),
    face: id("face"),
    ears: id("ears"),
    eyes: id("eyes"),
    eyeColor: pick(eyePool).hex,
    brows: id("brows"),
    nose: id("nose"),
    lips: id("lips"),
    hair: id("hair"),
    hairColor: pick(hairPool).hex,
    beard: g === "m" ? id("beard") : "none",
    top: id("top"),
    topColor: garment(),
    bottom: id("bottom"),
    bottomColor: garment(),
    shoes: id("shoes"),
    shoesColor: rand() < 0.5 ? "#141416" : pick(GARMENT_COLORS).hex,
    accessories: ACCESSORIES.filter(() => rand() > 0.72).map((a) => a.id),
    expression: "neutral",
  };
}
