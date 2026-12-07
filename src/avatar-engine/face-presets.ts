/**
 * Face presets (V4 face model). Pure data + helpers, no I/O.
 *
 * Decision (AVATAR_STUDIO_V4.md §2.2): the face is produced as COHERENT PRESETS, not as independent eye / nose /
 * lip layers. A preset = face shape + eye shape + brows + nose + lips, illustrated as ONE `head` layer per skin
 * tone (and per view), generated on that tone's master so lighting, skin texture and proportions stay one
 * painting. Reason: on a photoreal illustrated face, an independent feature layer has to match skin texture,
 * shading and the surrounding anatomy at its edges; any mismatch reads as a pasted sticker. Presets keep the
 * count bounded (presets × tones) and every face reviewable as a whole.
 *
 * A preset is stored in AvatarConfigV1 through the existing fields (face, eyes, brows, nose, lips): nothing new
 * in the JSON. Every preset uses ids `sanitize` already accepts, so a chosen preset can always be saved.
 *
 * Independent features stay possible per feature once V4-B (colour system + face-feature separation experiment)
 * proves a feature can be swapped without artefacts: pass its verdict as `FeatureVerdict` to editor-model.ts.
 * Until then the per-feature slots are listed as planned (fine-tune) and never offered as working.
 */
import type { Gender } from "./catalog.ts";
import type { AvatarConfig } from "./config.ts";

/** Config fields a face preset writes. */
export const FACE_FEATURE_KEYS = ["face", "eyes", "brows", "nose", "lips"] as const;
export type FaceFeatureKey = (typeof FACE_FEATURE_KEYS)[number];
export type FaceFeatures = Record<FaceFeatureKey, string>;

export type FacePreset = {
  /** stable, file-name safe: the `head` asset of a preset is `{g}_{view}_face_{id}~{tone}` */
  id: string;
  label: string;
  gender: Gender;
  features: FaceFeatures;
  /** the master image already shows this face (no head layer needed on the master tone) */
  master?: boolean;
  /** production priority of its head layers (AVATAR_ASSET_PRODUCTION_LIST.md) */
  priority: "P0" | "P1" | "P2";
};

const P = (gender: Gender, id: string, label: string, f: [string, string, string, string, string], priority: FacePreset["priority"], master = false): FacePreset => ({
  id,
  label,
  gender,
  features: { face: f[0], eyes: f[1], brows: f[2], nose: f[3], lips: f[4] },
  ...(master ? { master: true } : {}),
  priority,
});

/**
 * 8 presets per gender (6 face shapes covered, every eye / brow / nose / lip shape used at least once).
 * p01 = the master's face (config.ts DEFAULTS). Labels describe the face, never ethnicity. p08 "Full" (full cheeks,
 * soft rounded jaw; AVATAR_INCLUSIVE_PLAN.md §3.3, approved) replaced p08 "Gentle": a full face is offered whatever
 * the build, never coupled to it.
 */
export const FACE_PRESETS: Record<Gender, FacePreset[]> = {
  m: [
    P("m", "p01", "Classic", ["oval", "almond", "straight", "straight", "balanced"], "P0", true),
    P("m", "p02", "Chiselled", ["angular", "hooded", "straight", "aquiline", "thin"], "P0"),
    P("m", "p03", "Broad", ["square", "almond", "thick", "wide", "balanced"], "P0"),
    P("m", "p04", "Soft", ["round", "round", "soft", "button", "full"], "P0"),
    P("m", "p05", "Long", ["long", "upturned", "fine", "narrow", "wide"], "P1"),
    P("m", "p06", "Calm", ["oval", "monolid", "straight", "narrow", "balanced"], "P1"),
    P("m", "p07", "Strong", ["square", "hooded", "thick", "wide", "full"], "P2"),
    P("m", "p08", "Full", ["round", "almond", "soft", "wide", "full"], "P2"),
  ],
  f: [
    P("f", "p01", "Classic", ["heart", "almond", "soft", "narrow", "full"], "P0", true),
    P("f", "p02", "Bright", ["oval", "round", "high", "button", "bow"], "P0"),
    P("f", "p03", "Defined", ["angular", "upturned", "fine", "straight", "thin"], "P0"),
    P("f", "p04", "Soft", ["round", "almond", "soft", "wide", "full"], "P0"),
    P("f", "p05", "Long", ["long", "hooded", "straight", "aquiline", "balanced"], "P1"),
    P("f", "p06", "Calm", ["oval", "monolid", "fine", "narrow", "balanced"], "P1"),
    P("f", "p07", "Strong", ["square", "almond", "thick", "straight", "wide"], "P2"),
    P("f", "p08", "Full", ["round", "round", "soft", "button", "full"], "P2"),
  ],
};

/** The preset a config's face fields match, if any (otherwise the look is a custom combination). */
export function presetOf(c: Pick<AvatarConfig, "gender" | FaceFeatureKey>): FacePreset | undefined {
  return (FACE_PRESETS[c.gender] ?? []).find((p) => FACE_FEATURE_KEYS.every((k) => p.features[k] === c[k]));
}

/** Config patch that selects a preset (the five face fields). */
export const presetPatch = (p: FacePreset): Partial<AvatarConfig> => ({ ...p.features });

/** Asset id (file stem accepted by import_batch.py, staged as `head`) of a preset's head layer for a tone and view. */
export const headAssetId = (g: Gender, presetId: string, tone: string, view: "bust" | "full" = "bust"): string => `${g}_${view}_face_${presetId}~${tone}`;

/**
 * V4-B verdict hook: per face feature, whether an independent layer was proven artefact-free (and on what
 * evidence). Absent / false = not proven: the feature is only changed through presets.
 */
export type FeatureVerdict = Partial<Record<FaceFeatureKey, { independent: boolean; evidence: string }>>;
/** Default until V4-B reports: nothing proven independent. */
export const FEATURE_VERDICT_NONE: FeatureVerdict = {};
export const isIndependent = (v: FeatureVerdict | undefined, k: FaceFeatureKey): boolean => !!v?.[k]?.independent;
