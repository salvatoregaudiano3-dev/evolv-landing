/**
 * Prints the shipped raster manifest moved onto the wide bust canvas (widenRasterManifest, in memory), as JSON, plus
 * the head-space eye boxes of colour.ts and the catalogue swatches the V7.1 importer needs. Read-only.
 *
 *   node --experimental-strip-types --no-warnings scripts/avatar/v71_shipped.ts > shipped.json
 */
import * as E from "../../src/avatar-engine/index.ts";

console.log(
  JSON.stringify({
    manifest: E.widenRasterManifest(E.RASTER_MANIFEST),
    eyeBoxHeadSpace: E.EYE_BOX_HEAD_SPACE,
    origin: E.WIDE_BUST_ORIGIN,
    chestY: E.BUST_CHEST_Y,
    swatches: { skin: E.SKIN_TONES, hairColor: E.HAIR_COLORS, eyeColor: E.EYE_COLORS },
    defaults: E.DEFAULTS,
  }),
);
