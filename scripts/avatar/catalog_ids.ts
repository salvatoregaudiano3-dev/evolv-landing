/**
 * Prints the catalogue option ids the engine accepts, per gender and slot, as JSON (used by
 * scripts/avatar/import_batch.py to validate `{slot}:{value}` of new variants).
 *
 *   node --experimental-strip-types --no-warnings scripts/avatar/catalog_ids.ts
 *
 * Nothing is listed by hand: every option id exported by catalog.ts is a candidate, and the engine's own
 * validator (`sanitize`) decides which slot and gender accept it, so this can never drift from the engine.
 */
import * as catalog from "../../src/avatar-engine/catalog.ts";
import { DEFAULTS, sanitize, type AvatarConfig } from "../../src/avatar-engine/config.ts";

const candidates = new Set<string>();
for (const v of Object.values(catalog))
  if (Array.isArray(v))
    for (const o of v as unknown[]) if (o && typeof o === "object" && typeof (o as { id?: unknown }).id === "string") candidates.add((o as { id: string }).id);

const out: Record<string, Record<string, string[]>> = {};
for (const g of ["m", "f"] as const) {
  const d = DEFAULTS[g];
  const slots: Record<string, string[]> = {};
  for (const key of Object.keys(d) as (keyof AvatarConfig)[]) {
    if (key === "gender") continue;
    const ok = [...candidates].filter((id) => {
      if (key === "accessories") return sanitize({ ...d, accessories: [id] }).config.accessories.includes(id);
      if (typeof d[key] !== "string" || (d[key] as string).startsWith("#")) return false;
      const { config, warnings } = sanitize({ ...d, [key]: id });
      return warnings.length === 0 && config[key] === id;
    });
    if (ok.length) slots[key] = ok.sort();
  }
  out[g] = slots;
}
console.log(JSON.stringify(out));
