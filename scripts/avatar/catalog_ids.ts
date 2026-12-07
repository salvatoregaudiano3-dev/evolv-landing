/**
 * Prints the catalogue option ids the engine accepts, per gender and slot, as JSON (used by
 * scripts/avatar/import_batch.py to validate `{slot}:{value}` of new variants).
 *
 *   node --experimental-strip-types --no-warnings scripts/avatar/catalog_ids.ts
 *
 * Nothing is listed by hand: asset-schema.ts catalogueOptionIds() takes every option id exported by catalog.ts
 * and lets the engine's own validator (`sanitize`) decide which slot and gender accept it (`m`, `f`: saveable
 * today). `studio`: every id the V4 studio catalogue declares (catalog.ts studioOptionIds()); an id listed there but
 * not under `m`/`f` is valid but not saveable yet, and the importer stages it. `presets`: face preset ids
 * (face-presets.ts FACE_PRESETS).
 */
import { catalogueOptionIds } from "../../src/avatar-engine/asset-schema.ts";
import { studioOptionIds } from "../../src/avatar-engine/catalog.ts";
import { FACE_PRESETS } from "../../src/avatar-engine/face-presets.ts";

const presets = { m: FACE_PRESETS.m.map((p) => p.id), f: FACE_PRESETS.f.map((p) => p.id) };
console.log(JSON.stringify({ ...catalogueOptionIds(), studio: studioOptionIds(), presets }));
