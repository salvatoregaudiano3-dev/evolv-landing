"use client";

import {
  RASTER_DERIVED,
  RASTER_MANIFEST,
  createRasterEngine,
  editorModel,
  type AvatarConfig,
  type EditorModel,
  type EditorView,
  type Gender,
  type RasterDerivedLayer,
  type RasterEngine,
} from "@/avatar-engine";

/**
 * Published derived colour layers (manifest `derived`, V4-B colour.py → V4-C pipeline) as raster parts, so the
 * engine composes them like any other part: composeRaster draws the iris layer over the base, editorModel proves
 * it changes the picture (working option), thumbnails/prefetch/decode use the same plan. Only layers drawn over
 * the base of a colour slot the config stores as a hex (eye colour today) are converted.
 * Part contract: key = slot, value = the catalogue hex (upper case), layer = the derived layer id ("eyes").
 */
export function derivedParts(layers: readonly RasterDerivedLayer[] = RASTER_DERIVED) {
  return layers
    .filter((d) => d.status === "derived" && d.over === "base" && d.slot === "eyeColor")
    .map((d) => ({
      gender: d.gender,
      key: d.slot,
      value: d.value.toUpperCase(),
      view: d.view,
      layer: d.layer,
      src: d.src,
      box: d.box,
      qa: { status: "ok", failures: [] as string[] },
    }));
}

/**
 * The studio's raster engine: ONE instance shared by the stage (composeRaster) and the editor model (editorModel
 * `engine` option), built on the generated manifest plus its derived colour layers.
 */
export const ENG: RasterEngine = createRasterEngine(RASTER_MANIFEST);
ENG.addRasterData({ parts: derivedParts() });

/**
 * V5 lab (dev studio only): the same manifest with "experimental" V5 heads and bodies accepted
 * (createRasterEngine `{ experimental: true }`, AVATAR_V5_CONTRACT.md §2.4), so imported experimental art can be
 * reviewed on the stage. The public studio never uses it.
 */
export const ENG_LAB: RasterEngine = createRasterEngine(RASTER_MANIFEST, { experimental: true });
ENG_LAB.addRasterData({ parts: derivedParts() });

/** The studio's engine: ENG, or ENG_LAB while the dev "V5 lab" toggle is on. */
export const studioEngine = (lab: boolean): RasterEngine => (lab ? ENG_LAB : ENG);

/** The editor model of the studio (against ENG unless another studio engine is passed). */
export const studioModel = (c: AvatarConfig, view: EditorView, e: RasterEngine = ENG): EditorModel => editorModel(c, view, { engine: e });

/** V5 heads / bodies in the manifest (any status), for the dev status line. */
export const v5DataCount = (g: Gender): { heads: number; bodies: number } => {
  const m = RASTER_MANIFEST.masters[g];
  return { heads: Object.keys(m?.heads ?? {}).length, bodies: Object.values(m?.views ?? {}).reduce((n, v) => n + Object.keys(v.bodies ?? {}).length, 0) };
};

/** The engine draws derived eye colours for this base. */
export const hasDerivedEyes = (g: Gender, e: RasterEngine = ENG): boolean =>
  e.RASTER_PARTS.some((p) => p.gender === g && p.key === "eyeColor" && p.qa.status === "ok");
