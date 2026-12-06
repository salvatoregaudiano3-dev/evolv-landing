/**
 * QA6 (independent QA, not part of `npm test`): fuzz sanitize → checkCompat → composeRaster → rasterRenderPlan and
 * the integration customizer's save/load round trip with 10k random configs; probe loading.ts eviction and
 * transitions.ts bounds. Run: node --test --experimental-strip-types tests/avatar-qa6-fuzz.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import * as E from "../src/avatar-engine/index.ts";
import { createAvatarCustomizer, ENVELOPE_SCHEMA, type CustomizerEngine, type KeyValueStorage } from "../integration/evolv-app/state.ts";

let seed = 0x9e3779b9;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const GARBAGE: unknown[] = [null, undefined, 42, "", "zzz", "#GGGGGG", "#abc", NaN, {}, [], true, "__proto__", "constructor"];
const LISTS: Record<string, readonly { id: string }[]> = {
  build: E.BUILDS, face: E.FACE_SHAPES, ears: E.EAR_SHAPES, eyes: E.EYE_SHAPES, brows: E.BROW_SHAPES, nose: E.NOSE_SHAPES, lips: E.LIP_SHAPES,
  hair: E.HAIR_STYLES, beard: E.BEARDS, top: E.TOPS, bottom: E.BOTTOMS, shoes: E.SHOES, expression: E.EXPRESSIONS,
};
const HEX: Record<string, readonly { hex: string }[]> = { skin: E.SKIN_TONES, eyeColor: E.EYE_COLORS, hairColor: E.HAIR_COLORS, topColor: E.GARMENT_COLORS, bottomColor: E.GARMENT_COLORS, shoesColor: E.GARMENT_COLORS };
// values compat rules name (planned ids like cap/bun/longsleeve) are included so the rules fire
const RULE_VALUES = E.ruleValues();

function randomInput(): unknown {
  const g = rnd() < 0.5 ? "m" : "f";
  const o: Record<string, unknown> = { gender: rnd() < 0.03 ? pick(GARBAGE) : g };
  for (const [k, l] of Object.entries(LISTS)) {
    const r = rnd();
    o[k] = r < 0.05 ? pick(GARBAGE) : r < 0.2 && RULE_VALUES[k] ? pick(RULE_VALUES[k]) : pick(l).id;
  }
  for (const [k, l] of Object.entries(HEX)) o[k] = rnd() < 0.05 ? pick(GARBAGE) : rnd() < 0.5 ? pick(l).hex.toLowerCase() : pick(l).hex;
  const accPool = [...E.ACCESSORIES.map((a) => a.id), ...(RULE_VALUES.accessories ?? []), "zzz"];
  o.accessories = rnd() < 0.05 ? pick(GARBAGE) : Array.from({ length: Math.floor(rnd() * 5) }, () => pick(accPool));
  if (rnd() < 0.02) delete o.top;
  return rnd() < 0.01 ? pick(GARBAGE) : o;
}

const fileResolver: E.AssetResolver = { resolve: (src) => (existsSync(`public${src}`) ? { uri: src } : undefined) };

test("qa6 fuzz: 10k random configs through sanitize → compat → composeRaster → rasterRenderPlan", () => {
  const issues = new Map<string, number>();
  const note = (k: string) => issues.set(k, (issues.get(k) ?? 0) + 1);
  let plans = 0;
  for (let n = 0; n < 10_000; n++) {
    const input = randomInput();
    try {
      const { config } = E.sanitize(input);
      if (JSON.stringify(E.sanitize(config).config) !== JSON.stringify(config)) note("sanitize not idempotent");
      for (const view of ["bust", "full"] as const) {
        const cc = E.checkCompat(config, view);
        if (E.checkCompat(cc.config, view).repairs.length) note(`compat not a fixed point (${view})`);
        if (cc.config.build !== config.build) note("compat changed build");
        if (!E.RASTER_MASTERS[config.gender].views[view]) continue;
        const ref = E.DEFAULTS[config.gender];
        const r = E.composeRaster(config, ref, view);
        const zs = r.layers.map((l) => E.rasterLayerZ(l.id));
        if (zs.some((z, i) => z < 0 || (i && z < zs[i - 1]))) note(`z-order broken (${view})`);
        if (new Set(r.layers.map((l) => l.id)).size !== r.layers.length) note(`duplicate layer id (${view}) ${r.layers.map((l) => l.id).join(",")}`);
        for (const l of r.layers) {
          if (l.w <= 0 || l.h <= 0 || l.x < 0 || l.y < 0 || l.x + l.w > r.canvas.w || l.y + l.h > r.canvas.h) note(`layer outside canvas (${view})`);
          if ([l.x, l.y, l.w, l.h].some((v) => v % 4)) note(`box not multiple of 4 (${view})`);
        }
        for (const a of r.hidden.accessories) if (r.layers.some((l) => l.src.includes(a))) note("hidden accessory drawn");
        for (const m of r.missing) {
          const v = m.key === "accessories" ? cc.config.accessories.includes(m.value) : (cc.config as Record<string, unknown>)[m.key] === m.value;
          if (!v) note("missing reports a value not chosen");
        }
        // engine-side analogue of adapter illustratedLook idempotence: publicLook(publicLook(c)) === publicLook(c)
        const pl = E.publicLook(config, ref);
        if (JSON.stringify(E.publicLook(pl, ref)) !== JSON.stringify(pl)) note("publicLook not idempotent");
        for (const tier of ["full", "md"] as const) {
          const p = E.rasterRenderPlan(r, tier, fileResolver);
          plans++;
          const budget = E.LOOK_DECODED_BUDGET[view][tier];
          if (p.decodedBytes > budget) note(`plan over LOOK_DECODED_BUDGET (${view}/${tier})`);
        }
      }
    } catch (e) {
      note(`THROW ${(e as Error).message.slice(0, 120)}`);
    }
  }
  console.log("QA6 fuzz plans", plans, "issues", JSON.stringify([...issues]));
  assert.deepEqual([...issues], []);
});

function memory(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
}
const port: CustomizerEngine<E.AvatarConfig> = {
  defaults: (g) => ({ ...E.DEFAULTS[g], accessories: [...E.DEFAULTS[g].accessories] }),
  sanitize: E.sanitize,
  toDocument: (c) => JSON.parse(E.toJSON(c)),
  fromDocument: (doc) => {
    const r = E.fromJSON(JSON.stringify(doc) ?? "");
    return "error" in r ? { ok: false, error: { message: r.error } } : { ok: true, value: r };
  },
};

test("qa6 fuzz: customizer save/load round trip for 10k random configs (both genders)", async () => {
  const issues = new Map<string, number>();
  const note = (k: string) => issues.set(k, (issues.get(k) ?? 0) + 1);
  for (let n = 0; n < 10_000; n++) {
    const storage = memory();
    const a = createAvatarCustomizer({ engine: port, storage });
    try {
      await a.load();
      const input = randomInput();
      const patch = input && typeof input === "object" ? { ...(input as object) } : {};
      delete (patch as Record<string, unknown>).gender;
      a.apply(patch as never);
      if (rnd() < 0.5) a.switchGender(a.snapshot().gender === "m" ? "f" : "m");
      if (rnd() < 0.3) a.toggleAccessory(pick(E.ACCESSORIES).id);
      const before = a.snapshot();
      const s = await a.save();
      if (!s.ok) note(`save failed ${s.reason}`);
      if (a.snapshot().dirty) note("dirty after save");
      const b = createAvatarCustomizer({ engine: port, storage });
      const rep = await b.load();
      if (rep.status !== "loaded") note(`load status ${rep.status}`);
      const after = b.snapshot();
      if (JSON.stringify(after.looks) !== JSON.stringify(before.looks) || after.gender !== before.gender) note("round trip changed the looks");
      if (after.dirty) note("dirty after load");
      if (JSON.parse(storage.data.get(ENVELOPE_SCHEMA)!).schema !== ENVELOPE_SCHEMA) note("envelope schema");
    } catch (e) {
      note(`THROW ${(e as Error).message.slice(0, 120)}`);
    }
  }
  console.log("QA6 state issues", JSON.stringify([...issues]));
  assert.deepEqual([...issues], []);
});

test("qa6 probe: eviction respects the budget; stale 'current' entries", () => {
  // random caches: whenever overBudget is 0 the kept total must be ≤ budget, and protected urls never evicted
  let broken = 0;
  for (let n = 0; n < 2000; n++) {
    const cache: E.CacheEntry[] = Array.from({ length: 1 + Math.floor(rnd() * 30) }, (_, i) => ({ url: `u${i}`, decodedBytes: Math.floor(rnd() * 8e6), lastUsed: Math.floor(rnd() * 100), phase: pick(["current", "currentMd", "thumbs", "neighbours"] as const) }));
    const onScreen = new Set(cache.filter(() => rnd() < 0.2).map((e) => e.url));
    const budget = Math.floor(rnd() * 60e6);
    const r = E.evictionPlan(cache, budget, onScreen);
    const kept = cache.filter((e) => !r.evict.includes(e.url)).reduce((s, e) => s + e.decodedBytes, 0);
    if (kept !== r.total) broken++;
    if (r.evict.some((u) => onScreen.has(u))) broken++;
    if (r.overBudget === 0 && kept > budget) broken++;
    if (r.overBudget > 0 && kept - budget !== r.overBudget) broken++;
  }
  // a previous look's bitmaps (phase "current", no longer on screen) cannot be evicted
  const stale = E.evictionPlan(
    [
      { url: "old-look", decodedBytes: 40e6, lastUsed: 1, phase: "current" },
      { url: "new-look", decodedBytes: 10e6, lastUsed: 2, phase: "current" },
    ],
    30e6,
    new Set(["new-look"]),
  );
  console.log("QA6 eviction broken", broken, "stale-current", JSON.stringify(stale));
  assert.equal(broken, 0);
});

test("qa6 probe: transitions deterministic, bounded, fixed z-order on random plans", () => {
  const ids = [...E.RASTER_LAYER_ORDER];
  const st = (stage: number, posture: number): E.EvolutionState =>
    E.evaluateEvolution(
      { level: [1, 5, 12, 25, 40][stage - 1], totalXp: 0, streak: { current: 0, longest: posture * 10, freezesAvailable: 0 }, daysSinceLastCheckIn: Math.floor(rnd() * 20), habitCompletionRate: rnd(), restDaysLast7: null, sleepConsistency: null, goals: { active: 0, completed: 0, averageProgress: null }, achievementsUnlocked: [], rewards: [], unlockedRewardIds: [] },
      {},
    );
  let bad = 0;
  for (let n = 0; n < 2000; n++) {
    const mk = () => ids.filter(() => rnd() < 0.5).map((k, z) => ({ key: k, src: `${k}-${Math.floor(rnd() * 2)}`, z }));
    const a = { state: st(1 + Math.floor(rnd() * 5), Math.floor(rnd() * 4)), layers: mk() };
    const b = { state: st(1 + Math.floor(rnd() * 5), Math.floor(rnd() * 4)), layers: mk() };
    const rm = pick(["none", "fade", "instant"] as const);
    const tl = E.buildTransition(a, b, { reducedMotion: rm });
    if (JSON.stringify(tl) !== JSON.stringify(E.buildTransition(a, b, { reducedMotion: rm }))) bad++;
    const order = tl.layers.map((l) => `${l.key}|${l.src}`).join(",");
    let prev: number[] | null = null;
    for (let k = 0; k <= 20; k++) {
      const t = (tl.duration * k) / 20;
      const s = E.sampleTransition(tl, t);
      if (s.layers.map((l) => `${l.key}|${l.src}`).join(",") !== order) bad++;
      if (s.layers.some((l) => l.opacity < 0 || l.opacity > 1) || s.levelUpPulse < 0 || s.levelUpPulse > 1) bad++;
      const lo = (x: number, y: number) => Math.min(x, y) - 1e-9, hi = (x: number, y: number) => Math.max(x, y) + 1e-9;
      if (s.aura < lo(a.state.ambient.aura, b.state.ambient.aura) || s.aura > hi(a.state.ambient.aura, b.state.ambient.aura)) bad++;
      if (s.posture < lo(a.state.posture, b.state.posture) || s.posture > hi(a.state.posture, b.state.posture)) bad++;
      const ops = s.layers.map((l) => l.opacity);
      if (prev) tl.layers.forEach((l, i) => { if ((l.role === "in" && ops[i] < prev![i] - 1e-9) || (l.role === "out" && ops[i] > prev![i] + 1e-9)) bad++; });
      prev = ops;
    }
    const end = E.sampleTransition(tl, tl.duration);
    const endVisible = end.layers.filter((l) => l.opacity > 0.999).map((l) => `${l.key}|${l.src}`);
    if (JSON.stringify(endVisible) !== JSON.stringify(b.layers.map((l) => `${l.key}|${l.src}`))) bad++;
  }
  console.log("QA6 transitions bad", bad);
  assert.equal(bad, 0);
});
