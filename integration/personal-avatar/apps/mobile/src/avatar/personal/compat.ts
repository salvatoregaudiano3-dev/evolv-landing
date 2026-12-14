/**
 * Which catalog customizations make sense for a personal avatar. The personal avatar IS the user's appearance (face,
 * skin, hair, beard, eyes, outfit, build come from the photo and the approved style), so every appearance control of
 * the catalog editor is disabled while it is active: catalog hair/beard/outfit layers are drawn for the master
 * geometry and would not fit the user's head and body. The catalog config is kept untouched underneath: deleting the
 * personal avatar brings the catalog avatar back exactly as it was.
 */
import type { AvatarConfigV1 } from "@evolv/contracts";

export type CatalogField = Exclude<keyof AvatarConfigV1, "gender">;

/** Every appearance field of AvatarConfigV1 (the contract's fields minus `gender`). Keep in sync with the contract. */
export const CATALOG_FIELDS: readonly CatalogField[] = [
  "skin", "build", "face", "ears", "eyes", "eyeColor", "brows", "nose", "lips", "hair", "hairColor", "beard",
  "top", "topColor", "bottom", "bottomColor", "shoes", "shoesColor", "accessories", "expression",
] as const;

/** Disabled while a personal avatar is active: all of them. Reason shown in the editor. */
export const DISABLED_WITH_PERSONAL: ReadonlySet<CatalogField> = new Set(CATALOG_FIELDS);

export const PERSONAL_EDITOR_NOTE = "Il tuo avatar personale nasce dalla tua foto: aspetto e abbigliamento non si modificano dal catalogo. Puoi rigenerarlo o eliminarlo.";

export function isCatalogFieldEditable(field: CatalogField, personalActive: boolean): boolean {
  return !(personalActive && DISABLED_WITH_PERSONAL.has(field));
}

/**
 * Features of the catalog avatar that a personal avatar does not support, and what the app does instead.
 * (Checked against RC3: the catalog editor, V6 build switching and head placement, catalog hair/beard layers.)
 */
export const PERSONAL_FEATURE_MATRIX = {
  catalogEditor: "hidden: replaced by Rigenera / Elimina",
  buildSwitching: "not available: one neutral (or declared) build; no per-build layers",
  layeredHairBeardOutfit: "not available: the generated images are single layers",
  views: "face (round crop of the bust), bust, full",
  idle2_5D: "AvatarIdle (breathing + parallax tilt) and AvatarStage breathing: same as the catalog avatar",
  widgets: "the widget host captures PersonalAvatarImage like AvatarView",
} as const;
