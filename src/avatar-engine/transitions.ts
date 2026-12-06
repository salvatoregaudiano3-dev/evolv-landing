/**
 * Transitions between two avatar looks (evolution state + layer plan): a renderer-agnostic timeline of tracks
 * (per-layer crossfades, posture/ambient interpolation, environment crossfade, level-up moment) and a pure sampler.
 *
 * Invariants (tests/avatar-evolution.test.ts):
 *  - deterministic: same inputs → same timeline and samples;
 *  - bounded: opacities and mixes in [0, 1], every value between its endpoints;
 *  - monotonic: each track moves one way only (fade-in rises, fade-out falls, interpolations don't overshoot);
 *  - z-order is fixed for the whole transition (computed once; a replaced layer's incoming image sits directly
 *    above its outgoing image, at the same depth relative to the other layers);
 *  - reduced motion: "fade" → one short linear crossfade, no level-up pulse; "instant" → the end state at t = 0.
 */
import type { RasterPlan } from "./contracts.ts";
import type { AmbientTint, EvolutionState, PostureLevel } from "./evolution.ts";

export type Easing = "linear" | "easeInOutCubic" | "easeOutCubic";
export const ease = (e: Easing, x: number): number => {
  const t = x <= 0 ? 0 : x >= 1 ? 1 : x;
  if (e === "linear") return t;
  if (e === "easeOutCubic") return 1 - (1 - t) ** 3;
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
};

/** A drawable layer, renderer-agnostic: `key` is the slot (layer id), `src` the image, `z` its draw order. */
export type TransitionLayer = { key: string; src: string; z: number };

/** Layers of a raster plan in draw order (index = z). */
export const layersFromPlan = (plan: Pick<RasterPlan, "layers">): TransitionLayer[] => plan.layers.map((l, z) => ({ key: String(l.id), src: l.src, z }));

export type LookSnapshot = { state: EvolutionState; layers: readonly TransitionLayer[] };

export type OpacityTrack = { key: string; src: string; from: number; to: number; start: number; duration: number; easing: Easing; role: "hold" | "in" | "out" };
export type ScalarTrack = { from: number; to: number; start: number; duration: number; easing: Easing };

export type TransitionTimeline = {
  duration: number;
  /** draw order, fixed for the whole transition (back → front) */
  layers: OpacityTrack[];
  posture: ScalarTrack;
  aura: ScalarTrack;
  warmth: ScalarTrack;
  tint: { from: AmbientTint; to: AmbientTint; mix: ScalarTrack };
  environment: { from: number; to: number; mix: ScalarTrack };
  /** level-up moment: pulse intensity rises then falls; null when the stage didn't increase or reduced motion */
  levelUp: { fromStage: number; toStage: number; start: number; duration: number } | null;
  reducedMotion: "none" | "fade" | "instant";
};

export type TransitionOptions = {
  reducedMotion?: "none" | "fade" | "instant";
  /** seconds; defaults: total 1.6 (2.4 with a level-up), crossfade 0.5, reduced fade 0.2 */
  crossfade?: number;
};

const REDUCED_FADE = 0.2;

export function buildTransition(a: LookSnapshot, b: LookSnapshot, opts: TransitionOptions = {}): TransitionTimeline {
  const rm = opts.reducedMotion ?? "none";
  const stageUp = b.state.stage > a.state.stage;
  const total = rm === "instant" ? 0 : rm === "fade" ? REDUCED_FADE : stageUp ? 2.4 : 1.6;
  const xf = rm === "none" ? Math.min(opts.crossfade ?? 0.5, total) : total;
  const xfStart = rm === "none" ? (stageUp ? 1.0 : 0.4) : 0; // with a level-up, the swap happens at the pulse peak
  const lin: Easing = rm === "none" ? "easeInOutCubic" : "linear";

  // fixed draw order: union of slots, ordered by their z in B (new look), slots only in A keep their A depth.
  const aBy = new Map(a.layers.map((l) => [l.key, l]));
  const bBy = new Map(b.layers.map((l) => [l.key, l]));
  const keys = [...new Set([...a.layers.map((l) => l.key), ...b.layers.map((l) => l.key)])];
  const depth = (k: string) => {
    const lb = bBy.get(k);
    if (lb) return lb.z;
    // only in A: place it just after the B layer that preceded it in A (stable, no jumps)
    const la = aBy.get(k)!;
    const before = a.layers.filter((l) => l.z < la.z && bBy.has(l.key)).sort((x, y) => y.z - x.z)[0];
    return (before ? bBy.get(before.key)!.z : -1) + 0.5 + la.z / 1e6;
  };
  keys.sort((x, y) => depth(x) - depth(y) || x.localeCompare(y));

  const track = (key: string, src: string, from: number, to: number, role: OpacityTrack["role"]): OpacityTrack => ({ key, src, from, to, start: xfStart, duration: xf, easing: lin, role });
  const layers: OpacityTrack[] = [];
  for (const k of keys) {
    const la = aBy.get(k);
    const lb = bBy.get(k);
    if (la && lb && la.src === lb.src) layers.push(track(k, lb.src, 1, 1, "hold"));
    else {
      if (la) layers.push(track(k, la.src, 1, 0, "out"));
      if (lb) layers.push(track(k, lb.src, 0, 1, "in"));
    }
  }

  const scalar = (from: number, to: number, start: number, duration: number): ScalarTrack => ({ from, to, start, duration, easing: rm === "none" ? "easeInOutCubic" : "linear" });
  const amb = { start: 0, dur: total };
  return {
    duration: total,
    layers,
    posture: scalar(a.state.posture, b.state.posture, xfStart, xf),
    aura: scalar(a.state.ambient.aura, b.state.ambient.aura, amb.start, amb.dur),
    warmth: scalar(a.state.ambient.warmth, b.state.ambient.warmth, amb.start, amb.dur),
    tint: { from: a.state.ambient.tint, to: b.state.ambient.tint, mix: scalar(0, a.state.ambient.tint === b.state.ambient.tint ? 0 : 1, amb.start, amb.dur) },
    environment: { from: a.state.environmentTier, to: b.state.environmentTier, mix: scalar(0, a.state.environmentTier === b.state.environmentTier ? 0 : 1, xfStart, xf) },
    levelUp: stageUp && rm === "none" ? { fromStage: a.state.stage, toStage: b.state.stage, start: 0.4, duration: 1.4 } : null,
    reducedMotion: rm,
  };
}

const at = (tr: { from: number; to: number; start: number; duration: number; easing: Easing }, t: number): number => {
  if (tr.duration <= 0) return t >= tr.start ? tr.to : tr.from;
  return tr.from + (tr.to - tr.from) * ease(tr.easing, (t - tr.start) / tr.duration);
};

export type TransitionSample = {
  t: number;
  done: boolean;
  /** draw order back → front; drop entries with opacity 0 when drawing */
  layers: { key: string; src: string; opacity: number }[];
  /** continuous posture blend between the two posture keyposes (PostureLevel values) */
  posture: number;
  postureFrom: PostureLevel;
  postureTo: PostureLevel;
  aura: number;
  warmth: number;
  tint: { from: AmbientTint; to: AmbientTint; mix: number };
  environment: { from: number; to: number; mix: number };
  /** 0..1 level-up glow (sin bump), 0 outside the moment */
  levelUpPulse: number;
};

/** Pure sample of a timeline at time t (seconds since the transition started; clamped to [0, duration]). */
export function sampleTransition(tl: TransitionTimeline, t: number): TransitionSample {
  const tt = Number.isFinite(t) ? Math.min(Math.max(t, 0), tl.duration) : tl.duration;
  const lu = tl.levelUp;
  const pulse = lu ? (tt < lu.start || tt > lu.start + lu.duration ? 0 : Math.sin((Math.PI * (tt - lu.start)) / lu.duration)) : 0;
  return {
    t: tt,
    done: tt >= tl.duration,
    layers: tl.layers.map((l) => ({ key: l.key, src: l.src, opacity: Math.min(1, Math.max(0, at(l, tt))) })),
    posture: at(tl.posture, tt),
    postureFrom: tl.posture.from as PostureLevel,
    postureTo: tl.posture.to as PostureLevel,
    aura: at(tl.aura, tt),
    warmth: at(tl.warmth, tt),
    tint: { from: tl.tint.from, to: tl.tint.to, mix: at(tl.tint.mix, tt) },
    environment: { from: tl.environment.from, to: tl.environment.to, mix: at(tl.environment.mix, tt) },
    levelUpPulse: Math.min(1, Math.max(0, pulse)),
  };
}
