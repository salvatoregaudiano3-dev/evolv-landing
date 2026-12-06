/**
 * Prints the catalogue option ids the engine accepts, per gender and slot, as JSON (used by
 * scripts/avatar/import_batch.py to validate `{slot}:{value}` of new variants).
 *
 *   node --experimental-strip-types --no-warnings scripts/avatar/catalog_ids.ts
 *
 * Nothing is listed by hand: asset-schema.ts catalogueOptionIds() takes every option id exported by catalog.ts
 * and lets the engine's own validator (`sanitize`) decide which slot and gender accept it.
 */
import { catalogueOptionIds } from "../../src/avatar-engine/asset-schema.ts";

console.log(JSON.stringify(catalogueOptionIds()));
