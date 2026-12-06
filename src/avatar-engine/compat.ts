/**
 * Declarative compatibility / occlusion rules between avatar options (pure, no I/O, never throws).
 *
 * The same rule list is checked
 * - at build time by the pipeline (scripts/avatar/schema_dump.ts → validate.py): rule ids/values must be known
 *   catalogue or planned ids, asset rules (a tank needs its reduced base, full-view garments need a build) hold
 *   on the manifest, and every master's own look passes without repair;
 * - at runtime by checkCompat(): returns the config to draw plus the repairs it made, the layers / accessories
 *   to hide and the garment variants to use. The user's saved config is never rewritten by the engine: the app
 *   decides whether to persist `config` (repairs) — occlusions only affect drawing.
 *
 * Rule kinds:
 * - exclude:  two choices cannot coexist; `fix` says which side yields (deterministic, idempotent);
 * - hide:     a choice covers a layer or an accessory (the option stays selected, it is just not drawn);
 * - variant:  a pair of choices selects a garment variant (top tucked into leggings → part `<top>~tucked`);
 * - requiresBase: asset rule — a part revealing skin must ship the reduced base it uncovers (top-reveal);
 * - perBuild: asset rule — parts of these slots in these views must be registered per body build.
 */
import type { AvatarConfig } from "./config.ts";
import type { AssetView, RasterLayerName } from "./asset-schema.ts";

type Key = Exclude<keyof AvatarConfig, "gender" | "accessories">;
/** Condition on a config: every listed key must match (one value or any of several); `accessories` = all present. */
export type Cond = Partial<Record<Key, string | string[]>> & { accessories?: string[]; gender?: "m" | "f"; view?: AssetView };

export type CompatRule =
  | { id: string; kind: "exclude"; when: Cond; fix: { set?: Partial<Record<Key, string>>; removeAccessories?: string[] }; why: string }
  | { id: string; kind: "hide"; when: Cond; hide: { layers?: RasterLayerName[]; accessories?: string[] }; why: string }
  | { id: string; kind: "variant"; when: Cond; variant: { top?: "tucked" }; why: string }
  | { id: string; kind: "requiresBase"; key: Key; values: string[]; why: string }
  | { id: string; kind: "perBuild"; keys: Key[]; views: AssetView[]; why: string };

export const COMPAT_RULES: CompatRule[] = [
  { id: "hood-over-long-hair", kind: "hide", when: { top: "hoodie", hair: ["long", "ponytail"] }, hide: { layers: ["hairBack"] }, why: "the lowered hood sits over the nape: back hair below it is covered (front strands stay)" },
  { id: "cap-hides-front-hair", kind: "hide", when: { accessories: ["cap"] }, hide: { layers: ["hairFront"] }, why: "a cap covers the crown and fringe; the hairstyle's front layer is not drawn (planned accessory)" },
  { id: "cap-vs-bun", kind: "exclude", when: { accessories: ["cap"], hair: "bun" }, fix: { removeAccessories: ["cap"] }, why: "a top bun cannot fit under a cap: the cap yields (planned accessory)" },
  { id: "long-hair-hides-earrings", kind: "hide", when: { hair: ["long"], accessories: ["earrings"] }, hide: { accessories: ["earrings"] }, why: "long straight hair covers the ear lobes" },
  { id: "hoodie-hides-chain", kind: "hide", when: { top: "hoodie", accessories: ["chain"] }, hide: { accessories: ["chain"] }, why: "the zipped hoodie closes over the chain" },
  { id: "sleeves-hide-watch", kind: "hide", when: { top: ["hoodie", "longsleeve"], accessories: ["watch"], view: "full" }, hide: { accessories: ["watch"] }, why: "long sleeves cover the wrist (AVATAR_AI_ASSET_LIST.md §3.2)" },
  { id: "top-tucked-in-leggings", kind: "variant", when: { top: ["tee", "longsleeve"], bottom: "leggings", view: "full" }, variant: { top: "tucked" }, why: "art direction: fitted tops tucked into high-waist leggings (falls back to untucked while no tucked art exists)" },
  { id: "tank-requires-base", kind: "requiresBase", key: "top", values: ["tank"], why: "a tank / sports bra uncovers shoulders the master's tee hides: a layer can only add pixels, so the reduced base must ship" },
  { id: "garments-per-build", kind: "perBuild", keys: ["top", "bottom"], views: ["full"], why: "full-body garments follow the silhouette: one file per build (bust parts are build-agnostic today)" },
];

export type Repair = { rule: string; key: keyof AvatarConfig; from: string; to: string };
export type CompatResult = {
  /** config to draw (exclusions repaired) */
  config: AvatarConfig;
  repairs: Repair[];
  /** layers not drawn for this look (occlusion) */
  hiddenLayers: RasterLayerName[];
  /** accessories selected but not drawn (occlusion) */
  hiddenAccessories: string[];
  variants: { top?: "tucked" };
};

function matches(c: AvatarConfig, w: Cond, view: AssetView): boolean {
  for (const [k, v] of Object.entries(w)) {
    if (v === undefined) continue;
    if (k === "view") {
      if (v !== view) return false;
    } else if (k === "accessories") {
      const acc = Array.isArray(c.accessories) ? c.accessories : [];
      if (!(v as string[]).every((a) => acc.includes(a))) return false;
    } else {
      const cur = (c as Record<string, unknown>)[k];
      if (Array.isArray(v) ? !v.includes(cur as string) : cur !== v) return false;
    }
  }
  return true;
}

/**
 * Apply the rules to a config for a view. Pure and total: any input shape gives a result (unknown values are left
 * to `sanitize`); exclusions are applied to a fixed point (bounded), so checkCompat(checkCompat(c).config) makes
 * no further repair.
 */
export function checkCompat(input: AvatarConfig, view: AssetView = "bust", rules: CompatRule[] = COMPAT_RULES): CompatResult {
  const c: AvatarConfig = { ...input, accessories: Array.isArray(input?.accessories) ? [...input.accessories] : [] };
  const repairs: Repair[] = [];
  for (let pass = 0; pass < rules.length + 1; pass++) {
    let changed = false;
    for (const r of rules) {
      if (r.kind !== "exclude" || !matches(c, r.when, view)) continue;
      for (const [k, v] of Object.entries(r.fix.set ?? {})) {
        const from = String((c as Record<string, unknown>)[k]);
        if (from === v) continue;
        (c as Record<string, unknown>)[k] = v;
        repairs.push({ rule: r.id, key: k as keyof AvatarConfig, from, to: v as string });
        changed = true;
      }
      for (const a of r.fix.removeAccessories ?? []) {
        if (!c.accessories.includes(a)) continue;
        c.accessories = c.accessories.filter((x) => x !== a);
        repairs.push({ rule: r.id, key: "accessories", from: a, to: "" });
        changed = true;
      }
    }
    if (!changed) break;
  }
  const hiddenLayers = new Set<RasterLayerName>();
  const hiddenAccessories = new Set<string>();
  const variants: CompatResult["variants"] = {};
  for (const r of rules) {
    if (r.kind === "hide" && matches(c, r.when, view)) {
      for (const l of r.hide.layers ?? []) hiddenLayers.add(l);
      for (const a of r.hide.accessories ?? []) hiddenAccessories.add(a);
    } else if (r.kind === "variant" && matches(c, r.when, view)) Object.assign(variants, r.variant);
  }
  return { config: c, repairs, hiddenLayers: [...hiddenLayers], hiddenAccessories: [...hiddenAccessories], variants };
}

/** Manifest-level asset rules (requiresBase, perBuild) as violations, for the pipeline and tests. */
export function assetViolations(parts: { gender: string; key: string; value: string; view?: string; base?: string; build?: string }[], rules: CompatRule[] = COMPAT_RULES): string[] {
  const out: string[] = [];
  for (const p of parts) {
    const view = p.view ?? "bust";
    for (const r of rules) {
      if (r.kind === "requiresBase" && r.key === p.key && r.values.includes(p.value.split("~")[0]) && !p.base) out.push(`${r.id}: ${p.gender} ${view} ${p.key}:${p.value} has no reduced base`);
      if (r.kind === "perBuild" && (r.keys as string[]).includes(p.key) && (r.views as string[]).includes(view) && !p.build) out.push(`${r.id}: ${p.gender} ${view} ${p.key}:${p.value} has no build`);
    }
  }
  return out;
}

/** Every option value a rule names, per config key (for unknown-id validation). */
export function ruleValues(rules: CompatRule[] = COMPAT_RULES): Record<string, string[]> {
  const out: Record<string, Set<string>> = {};
  const add = (k: string, v: string | string[] | undefined) => {
    if (v === undefined || k === "view" || k === "gender") return;
    for (const x of Array.isArray(v) ? v : [v]) (out[k] ??= new Set()).add(x);
  };
  for (const r of rules) {
    if ("when" in r) for (const [k, v] of Object.entries(r.when)) add(k, v as string | string[]);
    if (r.kind === "exclude") {
      for (const [k, v] of Object.entries(r.fix.set ?? {})) add(k, v);
      add("accessories", r.fix.removeAccessories);
    }
    if (r.kind === "hide") add("accessories", r.hide.accessories);
    if (r.kind === "requiresBase") add(r.key, r.values);
  }
  return Object.fromEntries(Object.entries(out).map(([k, s]) => [k, [...s].sort()]));
}
