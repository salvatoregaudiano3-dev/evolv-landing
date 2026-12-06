/**
 * Avatar evolution: a pure, deterministic mapping from app-side progress aggregates to VISUAL "expressions of
 * progress" (stage, posture, expression hint, ambient light/aura, environment tier, unlocks, badges/titles).
 *
 * Binding rules (encoded in the types below and checked by tests/avatar-evolution.test.ts):
 *  1. Physique is NEVER automatic. `build` is a customization the user chooses; nothing here reads or writes it, and
 *     `EvolutionState` has no body field. Visuals are motivational illustration, never a prediction of the body.
 *  2. No punitive downgrade. XP is never negative (app ledger); the stage never goes below the peak already reached,
 *     posture/environment/badges only grow. Missed days cost nothing.
 *  3. Rest counts positively: a logged rest day or a streak freeze keeps the avatar "fresh" like an active day.
 *  4. Inactivity only fades the AMBIENT effects (aura/light), gently, down to a floor, and reversibly: the fade is a
 *     function of the current inputs, so one check-in restores it fully. No stored decay.
 *  5. Missing data never penalises: a null signal is excluded, not counted as zero.
 *  6. The user can opt out entirely, hide single dimensions, and pick a goal theme (tint only).
 *
 * Inputs are injected (no clock, no randomness): the caller computes day counts in the user's time zone.
 * Shapes mirror evolv-app packages/contracts (gamification.ts, sleep.ts, goals.ts, avatar.ts) as read from its
 * working tree (branch main); fields that don't exist there are marked CONTRACT-REQUEST.
 */

/** Mirrors contracts/avatar.ts AvatarAssetAvailability. */
export type AssetAvailability = "illustrated" | "vector" | "planned";

/** Mirrors contracts/gamification.ts AvatarStage. */
export type AvatarStageDef = { stage: StageId; title: string; minLevel: number };
export type StageId = 1 | 2 | 3 | 4 | 5;

/**
 * Default stage table, mirroring AVATAR_STAGES of the app (packages/gamification/src/levels.ts, integration/redesign-v2 a599345);
 * the app marks those thresholds as design choices awaiting the product owner.
 * CONTRACT-REQUEST — the app should export the authoritative `AvatarStage[]` table from packages/gamification;
 * pass it as `stages` and this default is ignored.
 */
export const DEFAULT_STAGES: readonly AvatarStageDef[] = [
  { stage: 1, title: "Day One", minLevel: 1 },
  { stage: 2, title: "Finding Rhythm", minLevel: 5 },
  { stage: 3, title: "Building", minLevel: 12 },
  { stage: 4, title: "Established", minLevel: 25 },
  { stage: 5, title: "Evolved", minLevel: 40 },
];

/** Mirrors contracts/gamification.ts UnlockCondition. */
export type UnlockConditionLike =
  | { type: "level"; level: number }
  | { type: "area-level"; area: string; level: number }
  | { type: "streak"; days: number }
  | { type: "achievement"; achievementId: string }
  | { type: "premium" };

/** Mirrors contracts/gamification.ts RewardDefinition (subset). */
export type RewardLike = {
  id: string;
  kind: "avatar-item" | "streak-freeze" | "environment" | "title";
  title: string;
  avatarItem: string | null;
  availability: AssetAvailability | null;
  condition: UnlockConditionLike;
};

export type EvolutionInputs = {
  /** contracts LevelState.level / totalXp (derived from the append-only ledger: never negative) */
  level: number;
  totalXp: number;
  /** contracts Streak (kind "daily-activity", scope "global") */
  streak: { current: number; longest: number; freezesAvailable: number };
  /**
   * Days since the user last did ANYTHING that counts: activity, habit, logged rest day or a freeze-covered day.
   * 0 = today. null = unknown (no fade).
   * CONTRACT-REQUEST: not a field today; derivable from Streak.lastActiveDate + freezesUsedOn + rest days in the
   * user's time zone. Rest days must count as active.
   */
  daysSinceLastCheckIn: number | null;
  /** contracts PeriodSummary(week).habitCompletionRate, 0..1, null when no scheduled habits */
  habitCompletionRate: number | null;
  /** CONTRACT-REQUEST: planned rest days logged in the last 7 days (no "rest day" record exists yet). */
  restDaysLast7: number | null;
  /** contracts RecoverySnapshot.inputs.consistency, 0..1 (sleep regularity; descriptive, not medical) */
  sleepConsistency: number | null;
  /** contracts GoalView aggregates */
  goals: { active: number; completed: number; averageProgress: number | null };
  /** contracts UserAchievement ids */
  achievementsUnlocked: readonly string[];
  /** contracts RewardDefinition catalogue + UserReward ids */
  rewards: readonly RewardLike[];
  unlockedRewardIds: readonly string[];
};

export const EVOLUTION_DIMENSIONS = ["posture", "expression", "ambient", "environment", "outfit", "badges"] as const;
export type EvolutionDimension = (typeof EVOLUTION_DIMENSIONS)[number];
export type GoalTheme = "balanced" | "strength" | "endurance" | "mind" | "rest" | "learning";

/**
 * User preferences. CONTRACT-REQUEST: persist next to AvatarRecord (e.g. `evolutionPrefs` column) — they are NOT part
 * of AvatarConfigV1 (whose shape is binding). There is deliberately no physique/build option here: build is edited in
 * the customizer only.
 */
export type EvolutionPrefs = { enabled: boolean; dimensions: Record<EvolutionDimension, boolean>; goalTheme: GoalTheme };

export const DEFAULT_PREFS: EvolutionPrefs = {
  enabled: true,
  dimensions: { posture: true, expression: true, ambient: true, environment: true, outfit: true, badges: true },
  goalTheme: "balanced",
};

/** What the app persists between evaluations so the stage never drops. CONTRACT-REQUEST: store `peakStage`. */
export type EvolutionMemory = { peakStage: StageId; peakPosture: PostureLevel };

export type PostureLevel = 0 | 1 | 2 | 3;
export const POSTURES = ["relaxed", "open", "confident", "proud"] as const;
/** Ids of the existing catalog expressions (catalog.ts EXPRESSIONS) the hint may suggest. Never a negative one. */
export type ExpressionHint = "neutral" | "smile" | "focused";
export type AmbientTint = "dawn" | "ember" | "tide" | "dusk" | "moon" | "paper";

export const THEME_TINT: Record<GoalTheme, AmbientTint> = { balanced: "dawn", strength: "ember", endurance: "tide", mind: "dusk", rest: "moon", learning: "paper" };

export type UnlockView = {
  rewardId: string;
  kind: RewardLike["kind"];
  title: string;
  avatarItem: string | null;
  /** equippable: unlocked and illustrated; coming-soon: unlocked but art planned (shown as such, never faked); locked: not yet */
  status: "equippable" | "coming-soon" | "locked";
  /** "how to get it", for locked ones */
  condition: UnlockConditionLike;
};

/** Physique policy as a type: the only allowed source of a body change is the user. */
export type PhysiqueSource = "user-choice";
export const PHYSIQUE_POLICY = { automatic: false, source: "user-choice" } as const satisfies { automatic: false; source: PhysiqueSource };

export type EvolutionState = {
  version: 1;
  stage: StageId;
  stageTitle: string;
  /** progress inside the stage towards the next one, 0..1 (1 at stage 5) */
  stageProgress: number;
  posture: PostureLevel;
  expressionHint: ExpressionHint;
  ambient: {
    /** aura/rim-light intensity 0..1 after the inactivity fade */
    aura: number;
    /** warmth of the key light 0..1 */
    warmth: number;
    tint: AmbientTint;
    /** 1 = full, ≥ AMBIENT_FADE_FLOOR; purely a function of daysSinceLastCheckIn */
    freshness: number;
  };
  /** 0..4: backdrop tier (stage environments + unlocked environment rewards) */
  environmentTier: 0 | 1 | 2 | 3 | 4;
  unlocks: UnlockView[];
  badges: string[];
  title: string;
  /** which dimensions the renderer should show (prefs applied) */
  visible: Record<EvolutionDimension, boolean>;
  physique: typeof PHYSIQUE_POLICY;
  /** memory to persist for the next evaluation */
  memory: EvolutionMemory;
};

export const AMBIENT_FADE_FLOOR = 0.6;
/** Days of inactivity tolerated before any fade, and days to reach the floor. */
export const FADE_GRACE_DAYS = 2;
export const FADE_FULL_DAYS = 14;
export const STREAK_BADGES = [7, 30, 100, 365] as const;

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const nonNeg = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);

export function stageForLevel(level: number, stages: readonly AvatarStageDef[] = DEFAULT_STAGES): AvatarStageDef {
  const sorted = [...stages].sort((a, b) => a.minLevel - b.minLevel);
  let s = sorted[0];
  for (const st of sorted) if (nonNeg(level) >= st.minLevel) s = st;
  return s;
}

/** Ambient freshness: 1 within the grace period, then a linear, gentle fade to the floor. Reversible by design. */
export function ambientFreshness(daysSinceLastCheckIn: number | null): number {
  if (daysSinceLastCheckIn === null || !Number.isFinite(daysSinceLastCheckIn)) return 1;
  const d = nonNeg(daysSinceLastCheckIn);
  if (d <= FADE_GRACE_DAYS) return 1;
  const k = Math.min(1, (d - FADE_GRACE_DAYS) / (FADE_FULL_DAYS - FADE_GRACE_DAYS));
  return 1 - k * (1 - AMBIENT_FADE_FLOOR);
}

/**
 * Momentum 0..1 from the available signals (null ones excluded). Rest days add, they never subtract. Only used to
 * brighten the ambient a little above the stage base; it never lowers anything below the stage.
 */
export function momentum(i: EvolutionInputs): number {
  const sig: number[] = [];
  sig.push(clamp01(nonNeg(i.streak.current) / 30));
  if (i.habitCompletionRate !== null && Number.isFinite(i.habitCompletionRate)) sig.push(clamp01(i.habitCompletionRate)); // NaN = missing, not 0
  if (i.sleepConsistency !== null) sig.push(clamp01(i.sleepConsistency));
  if (i.goals.averageProgress !== null && i.goals.active > 0) sig.push(clamp01(i.goals.averageProgress));
  const base = sig.reduce((a, b) => a + b, 0) / sig.length;
  const rest = i.restDaysLast7 === null ? 0 : Math.min(2, nonNeg(i.restDaysLast7)) * 0.05; // up to +0.1
  return clamp01(base + rest);
}

function unlockViews(i: EvolutionInputs): UnlockView[] {
  const have = new Set(i.unlockedRewardIds);
  return i.rewards.map((r) => ({
    rewardId: r.id,
    kind: r.kind,
    title: r.title,
    avatarItem: r.avatarItem,
    status: !have.has(r.id) ? "locked" : r.kind === "avatar-item" && r.availability !== "illustrated" ? "coming-soon" : "equippable",
    condition: r.condition,
  }));
}

/** Pure evolution evaluation. `memory` is what the previous call returned (absent on first run). */
export function evaluateEvolution(
  inputs: EvolutionInputs,
  opts: { prefs?: EvolutionPrefs; memory?: EvolutionMemory; stages?: readonly AvatarStageDef[] } = {},
): EvolutionState {
  const prefs = opts.prefs ?? DEFAULT_PREFS;
  const stages = [...(opts.stages ?? DEFAULT_STAGES)].sort((a, b) => a.minLevel - b.minLevel);
  const byLevel = stageForLevel(inputs.level, stages);
  const peak = Math.max(byLevel.stage, opts.memory?.peakStage ?? 1) as StageId;
  const stageDef = stages.find((s) => s.stage === peak) ?? byLevel;
  const next = stages.find((s) => s.stage === peak + 1);
  const stageProgress = next ? clamp01((nonNeg(inputs.level) - stageDef.minLevel) / (next.minLevel - stageDef.minLevel)) : 1;

  // posture: grows with stage and the LONGEST streak (never decreases), kept at its peak
  const longest = nonNeg(Math.max(inputs.streak.longest, inputs.streak.current));
  const postureRaw = Math.min(3, Math.floor((peak - 1) * 0.75 + (longest >= 30 ? 1 : longest >= 7 ? 0.5 : 0)));
  const posture = Math.max(postureRaw, opts.memory?.peakPosture ?? 0) as PostureLevel;

  const fresh = ambientFreshness(inputs.daysSinceLastCheckIn);
  const recentlyActive = inputs.daysSinceLastCheckIn !== null && inputs.daysSinceLastCheckIn <= 1;
  const expressionHint: ExpressionHint = recentlyActive ? "smile" : inputs.goals.active > 0 && prefs.goalTheme !== "rest" ? "focused" : "neutral";

  const auraBase = [0.1, 0.25, 0.45, 0.65, 0.85][peak - 1];
  const aura = clamp01((auraBase + 0.1 * momentum(inputs)) * fresh);
  const warmth = clamp01((0.35 + 0.1 * peak) * (0.85 + 0.15 * fresh));

  const envUnlocked = inputs.rewards.filter((r) => r.kind === "environment" && inputs.unlockedRewardIds.includes(r.id)).length;
  const environmentTier = Math.min(4, Math.max(peak - 1, Math.min(peak, envUnlocked))) as EvolutionState["environmentTier"];

  const badges = [
    ...STREAK_BADGES.filter((d) => longest >= d).map((d) => `streak-${d}`),
    ...(inputs.goals.completed > 0 ? ["goal-finisher"] : []),
    ...[...inputs.achievementsUnlocked].sort(),
  ];
  const titleRewards = inputs.rewards.filter((r) => r.kind === "title" && inputs.unlockedRewardIds.includes(r.id));
  const title = titleRewards.length ? titleRewards[titleRewards.length - 1].title : stageDef.title;

  const visible = Object.fromEntries(EVOLUTION_DIMENSIONS.map((d) => [d, prefs.enabled && prefs.dimensions[d]])) as Record<EvolutionDimension, boolean>;
  const memory: EvolutionMemory = { peakStage: peak, peakPosture: posture };

  return {
    version: 1,
    stage: peak,
    stageTitle: stageDef.title,
    stageProgress,
    posture: visible.posture ? posture : 0,
    expressionHint: visible.expression ? expressionHint : "neutral",
    ambient: visible.ambient ? { aura, warmth, tint: THEME_TINT[prefs.goalTheme], freshness: fresh } : { aura: 0, warmth: 0.5, tint: "dawn", freshness: 1 },
    environmentTier: visible.environment ? environmentTier : 0,
    unlocks: visible.outfit ? unlockViews(inputs) : [],
    badges: visible.badges ? badges : [],
    title: visible.badges ? title : "",
    visible,
    physique: PHYSIQUE_POLICY,
    memory,
  };
}

/**
 * Equip an unlocked, illustrated accessory: a USER action. Returns a new config with the item added, or the same
 * config when the item isn't equippable. Only `accessories` can change; build and every other field are untouched.
 */
export function equipUnlockedAccessory<C extends { accessories: string[] }>(config: C, state: EvolutionState, avatarItem: string): C {
  const u = state.unlocks.find((x) => x.avatarItem === avatarItem && x.status === "equippable");
  const [slot, value] = avatarItem.split(":");
  if (!u || slot !== "accessories" || !value || config.accessories.includes(value)) return config;
  return { ...config, accessories: [...config.accessories, value] };
}

/* ───────────── copy (English UI) ───────────── */

/** UI strings for evolution moments. Motivational illustration only: no body or health promises. */
export const EVOLUTION_COPY = {
  label: "Motivational illustration — your avatar reflects your consistency, not your body.",
  physiqueNote: "Your avatar's build is your choice. Change it anytime in the editor.",
  stageUp: (title: string) => `New stage reached: ${title}. Your consistency unlocked a new look for your world.`,
  restDay: "Rest day logged. Recovery is part of the plan — your streak is safe.",
  welcomeBack: "Welcome back. Pick up where you left off — nothing was lost.",
  comingSoon: "Unlocked — the illustration is coming soon.",
  optOut: "Evolution effects are off. Your progress is still saved.",
} as const;

/** Phrases the copy must never contain (checked in tests; reuse in app copy reviews). */
export const FORBIDDEN_COPY = [
  /you will look/i,
  /you'll look/i,
  /lose (weight|fat|kg|pounds)/i,
  /get (ripped|shredded|lean|toned)/i,
  /burn fat/i,
  /your (future|real) body/i,
  /guarantee/i,
  /\b(cures?|treat(s|ment)?|diagnos\w*)\b/i,
  /you lost|you failed|you broke/i,
];

export function copyViolations(text: string): string[] {
  return FORBIDDEN_COPY.filter((re) => re.test(text)).map((re) => re.source);
}
