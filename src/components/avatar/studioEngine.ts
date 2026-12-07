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

/** The editor model of the studio (always against ENG). */
export const studioModel = (c: AvatarConfig, view: EditorView): EditorModel => editorModel(c, view, { engine: ENG });

/** The engine draws derived eye colours for this base. */
export const hasDerivedEyes = (g: Gender, e: RasterEngine = ENG): boolean =>
  e.RASTER_PARTS.some((p) => p.gender === g && p.key === "eyeColor" && p.qa.status === "ok");
