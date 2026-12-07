/**
 * Prints, as JSON, everything the Python validator (scripts/avatar/validate.py) needs from the engine: the asset
 * schema (layer order, slots, budgets), the catalogue and planned ids, the compat rules and the compat verdict on
 * each master's own look. Single source of truth: nothing here is copied into Python by hand.
 *
 *   node --experimental-strip-types --no-warnings scripts/avatar/schema_dump.ts
 */
import * as S from "../../src/avatar-engine/asset-schema.ts";
import { COMPAT_RULES, checkCompat, ruleValues } from "../../src/avatar-engine/compat.ts";
import { DEFAULTS, type AvatarConfig } from "../../src/avatar-engine/config.ts";
import { RASTER_MANIFEST } from "../../src/avatar-engine/raster-manifest.ts";

const masterRepairs: Record<string, unknown> = {};
for (const g of ["m", "f"] as const) {
  const look = { ...DEFAULTS[g], ...(RASTER_MANIFEST.masters[g]?.depicts ?? {}) } as AvatarConfig;
  const views = Object.keys(RASTER_MANIFEST.masters[g]?.views ?? {}) as S.AssetView[];
  masterRepairs[g] = views.flatMap((v) => checkCompat(look, v).repairs);
}

console.log(
  JSON.stringify({
    schemaVersion: S.ASSET_SCHEMA_VERSION,
    layerOrder: S.RASTER_LAYER_ORDER,
    viewCanvas: S.VIEW_CANVAS,
    slots: S.ASSET_SLOTS,
    budgets: S.FILE_BUDGETS,
    fullViewFactor: S.FULL_VIEW_FACTOR,
    budgetCanvas: S.BUDGET_CANVAS,
    catalogue: S.catalogueOptionIds(),
    planned: S.PLANNED_IDS,
    rules: COMPAT_RULES,
    ruleValues: ruleValues(),
    masterRepairs,
  }),
);
