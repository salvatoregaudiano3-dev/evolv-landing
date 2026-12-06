import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AMBIENT_FADE_FLOOR,
  DEFAULT_PREFS,
  DEFAULT_STAGES,
  EVOLUTION_COPY,
  EVOLUTION_DIMENSIONS,
  ambientFreshness,
  buildTransition,
  copyViolations,
  equipUnlockedAccessory,
  evaluateEvolution,
  layersFromPlan,
  sampleTransition,
  stageForLevel,
  DEFAULTS,
  type EvolutionInputs,
  type EvolutionState,
  type RewardLike,
  type TransitionLayer,
} from "../src/avatar-engine/index.ts";

const REWARDS: RewardLike[] = [
  { id: "r-watch", kind: "avatar-item", title: "Watch", avatarItem: "accessories:watch", availability: "illustrated", condition: { type: "level", level: 3 } },
  { id: "r-head", kind: "avatar-item", title: "Headphones", avatarItem: "accessories:headphones", availability: "planned", condition: { type: "streak", days: 7 } },
  { id: "r-env", kind: "environment", title: "Rooftop", avatarItem: null, availability: null, condition: { type: "level", level: 10 } },
  { id: "r-title", kind: "title", title: "Early riser", avatarItem: null, availability: null, condition: { type: "achievement", achievementId: "a1" } },
];

const base = (o: Partial<EvolutionInputs> = {}): EvolutionInputs => ({
  level: 1,
  totalXp: 0,
  streak: { current: 0, longest: 0, freezesAvailable: 0 },
  daysSinceLastCheckIn: 0,
  habitCompletionRate: null,
  restDaysLast7: null,
  sleepConsistency: null,
  goals: { active: 0, completed: 0, averageProgress: null },
  achievementsUnlocked: [],
  rewards: REWARDS,
  unlockedRewardIds: [],
  ...o,
});

test("stages align with AvatarStage: 5 stages, increasing minLevel, stage 1 from level 1", () => {
  assert.deepEqual(DEFAULT_STAGES.map((s) => s.stage), [1, 2, 3, 4, 5]);
  for (let i = 1; i < 5; i++) assert.ok(DEFAULT_STAGES[i].minLevel > DEFAULT_STAGES[i - 1].minLevel);
  assert.equal(DEFAULT_STAGES[0].minLevel, 1);
  let prev = 1;
  for (let l = 0; l <= 80; l++) {
    const s = stageForLevel(l).stage;
    assert.ok(s >= prev, "monotonic in level");
    prev = s;
  }
  assert.equal(stageForLevel(80).stage, 5);
  // app-provided table wins
  const custom = [1, 2, 3, 4, 5].map((stage) => ({ stage: stage as 1, title: `S${stage}`, minLevel: stage * 10 - 9 }));
  assert.equal(evaluateEvolution(base({ level: 21 }), { stages: custom }).stage, 3);
});

test("deterministic and pure", () => {
  const i = base({ level: 14, streak: { current: 9, longest: 31, freezesAvailable: 1 }, habitCompletionRate: 0.7 });
  assert.deepEqual(evaluateEvolution(i), evaluateEvolution(structuredClone(i)));
});

test("no punitive downgrade: stage and posture never drop below the stored peak", () => {
  const high = evaluateEvolution(base({ level: 40, streak: { current: 50, longest: 50, freezesAvailable: 0 } }));
  assert.equal(high.stage, 5);
  // e.g. ledger entries voided later → lower level; broken streak; long inactivity
  const later = evaluateEvolution(base({ level: 3, streak: { current: 0, longest: 0, freezesAvailable: 0 }, daysSinceLastCheckIn: 60, habitCompletionRate: 0 }), { memory: high.memory });
  assert.equal(later.stage, 5);
  assert.ok(later.posture >= high.posture);
  assert.ok(later.environmentTier >= high.environmentTier);
});

test("inactivity only fades ambient, gently, to a floor, reversibly; rest counts positively", () => {
  assert.equal(ambientFreshness(0), 1);
  assert.equal(ambientFreshness(2), 1);
  assert.equal(ambientFreshness(null), 1, "unknown never fades");
  let prev = 1;
  for (let d = 0; d <= 100; d++) {
    const f = ambientFreshness(d);
    assert.ok(f <= prev && f >= AMBIENT_FADE_FLOOR);
    assert.ok(prev - f <= 0.04 + 1e-9, "gentle per-day step");
    prev = f;
  }
  const i = base({ level: 15, streak: { current: 0, longest: 12, freezesAvailable: 0 } });
  const active = evaluateEvolution(i);
  const away = evaluateEvolution({ ...i, daysSinceLastCheckIn: 30 });
  const back = evaluateEvolution({ ...i, daysSinceLastCheckIn: 0 });
  assert.ok(away.ambient.aura < active.ambient.aura && away.ambient.aura >= active.ambient.aura * AMBIENT_FADE_FLOOR - 1e-9);
  for (const k of ["stage", "posture", "environmentTier", "badges", "unlocks", "title"] as const) assert.deepEqual(away[k], active[k], `${k} not affected by inactivity`);
  assert.deepEqual(back, active, "one check-in restores everything");
  // rest days add, they never subtract
  const rest = evaluateEvolution({ ...i, restDaysLast7: 2 });
  assert.ok(rest.ambient.aura >= active.ambient.aura);
  // missing data never penalises
  const withNulls = evaluateEvolution(base({ level: 15, habitCompletionRate: null, sleepConsistency: null }));
  const withZero = evaluateEvolution(base({ level: 15, habitCompletionRate: 0, sleepConsistency: 0 }));
  assert.ok(withNulls.ambient.aura >= withZero.ambient.aura);
});

test("physique is never automatic: no body field, build untouched, equip is a user action on accessories only", () => {
  const s = evaluateEvolution(base({ level: 50, streak: { current: 400, longest: 400, freezesAvailable: 3 }, unlockedRewardIds: ["r-watch", "r-head"] }));
  assert.deepEqual(s.physique, { automatic: false, source: "user-choice" });
  const flat = JSON.stringify(s);
  for (const w of ["build", "mass", "muscle", "weight", "bodyFat", "physique\":{\"automatic\":true"]) assert.ok(!flat.includes(`"${w}`) || w === "physique", w);
  const cfg = { ...DEFAULTS.m, accessories: [] as string[] };
  const out = equipUnlockedAccessory(cfg, s, "accessories:watch");
  assert.deepEqual(out.accessories, ["watch"]);
  assert.equal(out.build, cfg.build);
  assert.deepEqual({ ...out, accessories: [] }, cfg, "only accessories change");
  assert.equal(equipUnlockedAccessory(cfg, s, "accessories:headphones"), cfg, "planned art is never equipped");
  assert.equal(equipUnlockedAccessory(cfg, s, "build:muscular"), cfg, "no slot other than accessories");
});

test("unlocks keep honest availability: planned art is 'coming-soon', locked shows its condition", () => {
  const s = evaluateEvolution(base({ unlockedRewardIds: ["r-watch", "r-head", "r-title"] }));
  const by = Object.fromEntries(s.unlocks.map((u) => [u.rewardId, u]));
  assert.equal(by["r-watch"].status, "equippable");
  assert.equal(by["r-head"].status, "coming-soon");
  assert.equal(by["r-env"].status, "locked");
  assert.deepEqual(by["r-env"].condition, { type: "level", level: 10 });
  assert.equal(s.title, "Early riser");
});

test("badges grow with the longest streak (freezes keep it), never removed by a broken current streak", () => {
  const s = evaluateEvolution(base({ streak: { current: 0, longest: 31, freezesAvailable: 0 }, goals: { active: 1, completed: 1, averageProgress: 0.4 }, achievementsUnlocked: ["b", "a"] }));
  assert.deepEqual(s.badges, ["streak-7", "streak-30", "goal-finisher", "a", "b"]);
});

test("personalisation: opt-out, hidden dimensions, goal theme tint; stage still tracked", () => {
  const i = base({ level: 20, unlockedRewardIds: ["r-watch"], streak: { current: 8, longest: 8, freezesAvailable: 0 } });
  const off = evaluateEvolution(i, { prefs: { ...DEFAULT_PREFS, enabled: false } });
  for (const d of EVOLUTION_DIMENSIONS) assert.equal(off.visible[d], false);
  assert.equal(off.ambient.aura, 0);
  assert.equal(off.unlocks.length, 0);
  assert.equal(off.stage, evaluateEvolution(i).stage);
  const noAmb = evaluateEvolution(i, { prefs: { ...DEFAULT_PREFS, dimensions: { ...DEFAULT_PREFS.dimensions, ambient: false } } });
  assert.equal(noAmb.visible.ambient, false);
  assert.equal(noAmb.visible.outfit, true);
  assert.equal(evaluateEvolution(i, { prefs: { ...DEFAULT_PREFS, goalTheme: "rest" } }).ambient.tint, "moon");
  assert.equal(evaluateEvolution(i, { prefs: { ...DEFAULT_PREFS, goalTheme: "strength" } }).ambient.tint, "ember");
});

test("expression hint is never negative and all values bounded", () => {
  for (let l = 0; l < 60; l += 7)
    for (const d of [0, 1, 3, 20, null])
      for (const h of [null, 0, 0.5, 1]) {
        const s = evaluateEvolution(base({ level: l, daysSinceLastCheckIn: d, habitCompletionRate: h, goals: { active: 1, completed: 0, averageProgress: 0.2 } }));
        assert.ok(["neutral", "smile", "focused"].includes(s.expressionHint));
        for (const v of [s.ambient.aura, s.ambient.warmth, s.ambient.freshness, s.stageProgress]) assert.ok(v >= 0 && v <= 1);
        assert.ok(s.environmentTier >= 0 && s.environmentTier <= 4);
      }
  // garbage in → bounded out
  const g = evaluateEvolution(base({ level: NaN, streak: { current: -5, longest: Infinity, freezesAvailable: 0 }, habitCompletionRate: 7 }));
  assert.ok(g.stage >= 1 && g.ambient.aura <= 1);
});

test("copy guidelines: English strings carry no body/health promises", () => {
  const strings = Object.values(EVOLUTION_COPY).map((v) => (typeof v === "function" ? v("Identity") : v));
  for (const s of strings) assert.deepEqual(copyViolations(s), [], s);
  assert.ok(EVOLUTION_COPY.label.toLowerCase().includes("motivational illustration"));
  assert.ok(copyViolations("In 90 days you will look like this").length > 0);
  assert.ok(copyViolations("Burn fat fast").length > 0);
});

/* ───────────── transitions ───────────── */

const L = (key: string, src: string, z: number): TransitionLayer => ({ key, src, z });
const stateAt = (level: number, theme: "balanced" | "mind" = "balanced"): EvolutionState => evaluateEvolution(base({ level, streak: { current: 10, longest: 40, freezesAvailable: 0 } }), { prefs: { ...DEFAULT_PREFS, goalTheme: theme } });
const A = { state: stateAt(4), layers: [L("base", "base.webp", 0), L("top", "hoodie.webp", 1), L("hairFront", "crop.webp", 2), L("headAcc", "cap.webp", 3)] };
const B = { state: stateAt(12, "mind"), layers: [L("base", "base.webp", 0), L("bodyAcc", "watch.webp", 1), L("top", "tee.webp", 2), L("hairFront", "crop.webp", 3)] };

test("transition: tracks per layer key, fixed z-order, bounded and monotonic, deterministic", () => {
  const tl = buildTransition(A, B);
  assert.deepEqual(tl, buildTransition(A, B));
  assert.ok(tl.levelUp, "stage 1 → 2 has a level-up moment");
  const order = tl.layers.map((l) => `${l.key}:${l.src}`);
  assert.deepEqual(order, ["base:base.webp", "bodyAcc:watch.webp", "top:hoodie.webp", "top:tee.webp", "hairFront:crop.webp", "headAcc:cap.webp"]);
  let prev = sampleTransition(tl, 0);
  assert.deepEqual(prev.layers.map((l) => l.opacity), [1, 0, 1, 0, 1, 1]);
  for (let i = 1; i <= 240; i++) {
    const s = sampleTransition(tl, (i / 240) * tl.duration);
    assert.deepEqual(s.layers.map((l) => `${l.key}:${l.src}`), order, "z-order constant");
    s.layers.forEach((l, k) => {
      assert.ok(l.opacity >= 0 && l.opacity <= 1);
      const d = l.opacity - prev.layers[k].opacity;
      const role = tl.layers[k].role;
      if (role === "in") assert.ok(d >= -1e-12);
      if (role === "out") assert.ok(d <= 1e-12);
      if (role === "hold") assert.equal(l.opacity, 1);
    });
    for (const k of ["posture", "aura", "warmth"] as const) {
      const lo = Math.min(tl[k].from, tl[k].to), hi = Math.max(tl[k].from, tl[k].to);
      assert.ok(s[k] >= lo - 1e-12 && s[k] <= hi + 1e-12, k);
      assert.ok(tl[k].to >= tl[k].from ? s[k] >= prev[k] - 1e-12 : s[k] <= prev[k] + 1e-12, `${k} monotonic`);
    }
    assert.ok(s.levelUpPulse >= 0 && s.levelUpPulse <= 1);
    prev = s;
  }
  const end = sampleTransition(tl, tl.duration);
  assert.ok(end.done);
  assert.deepEqual(end.layers.map((l) => l.opacity), [1, 1, 0, 1, 1, 0]);
  assert.equal(end.tint.mix, 1);
  assert.ok(sampleTransition(tl, tl.levelUp!.start + tl.levelUp!.duration / 2).levelUpPulse > 0.99);
  assert.deepEqual(sampleTransition(tl, 99), end, "clamped");
  // mid-crossfade a replaced slot never shows a hole: out + in ≥ 0.5 everywhere (eased crossfade, symmetric)
  for (let i = 0; i <= 100; i++) {
    const s = sampleTransition(tl, (i / 100) * tl.duration);
    assert.ok(s.layers[2].opacity + s.layers[3].opacity >= 1 - 1e-9);
  }
});

test("transition: reduced motion → short linear fade without pulse, or instant", () => {
  const fade = buildTransition(A, B, { reducedMotion: "fade" });
  assert.ok(fade.duration <= 0.25);
  assert.equal(fade.levelUp, null);
  assert.equal(sampleTransition(fade, fade.duration / 2).layers[3].opacity, 0.5);
  assert.equal(sampleTransition(fade, 0.1).levelUpPulse, 0);
  const inst = buildTransition(A, B, { reducedMotion: "instant" });
  assert.equal(inst.duration, 0);
  const s = sampleTransition(inst, 0);
  assert.ok(s.done);
  assert.deepEqual(s.layers.map((l) => l.opacity), [1, 1, 0, 1, 1, 0]);
  assert.equal(s.aura, B.state.ambient.aura);
});

test("transition: same look holds everything; no level-up without a stage increase; layersFromPlan keeps draw order", () => {
  const tl = buildTransition(B, B);
  assert.equal(tl.levelUp, null);
  assert.ok(tl.layers.every((l) => l.role === "hold"));
  assert.equal(buildTransition(B, A).levelUp, null, "a lower stage (not reachable via evaluateEvolution) never celebrates");
  const ls = layersFromPlan({ layers: [{ id: "base", src: "a", box: { x: 0, y: 0, w: 1, h: 1 }, rig: "upper", asset: { uri: "a" }, decodedBytes: 4 }, { id: "top", src: "b", box: { x: 0, y: 0, w: 1, h: 1 }, rig: "upper", asset: { uri: "b" }, decodedBytes: 4 }] });
  assert.deepEqual(ls, [{ key: "base", src: "a", z: 0 }, { key: "top", src: "b", z: 1 }]);
});
