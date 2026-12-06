/**
 * Animation system: channels write into a Pose (transforms per rig). Channels are pure
 * functions of time, so they're cheap (no allocation-heavy tweening) and testable.
 * Clips that need new art (side views, limb rigs) are registered as "planned" with their
 * asset requirements, so the app can query what is actually available.
 */
import type { Model, Rig } from "./types.ts";

export type Pose = {
  /** vertical translate + vertical scale of the upper body around the waist */
  breathY: number;
  breathScale: number;
  /** head rotation (deg) and small translate */
  headRot: number;
  headDX: number;
  headDY: number;
  /** eyelid closure 0 (open) → 1 (closed) */
  lid: number;
};

export const REST: Pose = { breathY: 0, breathScale: 1, headRot: 0, headDX: 0, headDY: 0, lid: 0 };

export type Channel = (t: number, pose: Pose) => void;

/** ~14 breaths/min, chest rises ~2 units, shoulders follow. */
export const breathing: Channel = (t, p) => {
  const s = (1 - Math.cos((t * 2 * Math.PI) / 4.3)) / 2; // 0..1
  p.breathY = -2.2 * s;
  p.breathScale = 1 + 0.006 * s;
};

/** Natural blink: ~150 ms, irregular 2.5–5.5 s intervals, occasional double blink. Deterministic per time. */
export function blinkAt(t: number): number {
  const period = 4.1;
  const k = Math.floor(t / period);
  const jitter = ((Math.sin(k * 12.9898) * 43758.5453) % 1 + 1) % 1; // stable pseudo-random per cycle
  const start = k * period + jitter * 1.6;
  const local = t - start;
  const one = (x: number) => (x < 0 || x > 0.16 ? 0 : x < 0.06 ? x / 0.06 : 1 - (x - 0.06) / 0.1);
  let v = one(local);
  if (jitter > 0.8) v = Math.max(v, one(local - 0.28)); // double blink
  return Math.max(0, Math.min(1, v));
}

export const blinking: Channel = (t, p) => {
  p.lid = blinkAt(t);
};

/** Slow, small head drift (Lissajous) — reads as alive without looking robotic. */
export const headIdle: Channel = (t, p) => {
  p.headRot = 1.1 * Math.sin(t * 0.37) + 0.5 * Math.sin(t * 0.91 + 1.3);
  p.headDX = 0.8 * Math.sin(t * 0.29 + 0.4);
  p.headDY = 0.6 * Math.sin(t * 0.53);
};

export type ClipStatus = "ready" | "planned";
export type ClipInfo = { id: string; label: string; status: ClipStatus; channels?: Channel[]; needs?: string };

/** Registry of behaviours the EVOLV app will drive from real-life activities. */
export const CLIPS: ClipInfo[] = [
  { id: "idle", label: "Idle (breathing + blink + head)", status: "ready", channels: [breathing, blinking, headIdle] },
  { id: "breathing", label: "Breathing", status: "ready", channels: [breathing] },
  { id: "blink", label: "Blink", status: "ready", channels: [blinking] },
  { id: "head", label: "Head movement", status: "ready", channels: [headIdle] },
  { id: "expressions", label: "Facial expressions", status: "ready", needs: "Parametric (smile / focused) via config.expression; more need mouth & brow keyposes" },
  { id: "walk", label: "Walk cycle", status: "planned", needs: "Side-view (profile) assets + leg/arm limb rig with knee/elbow joints" },
  { id: "run", label: "Run cycle", status: "planned", needs: "Side-view assets, run keyposes (contact/down/pass/up)" },
  { id: "workout", label: "Training", status: "planned", needs: "Exercise keyposes per movement (squat, press, curl)" },
  { id: "reading", label: "Reading", status: "planned", needs: "Seated pose assets + book prop + head-down keypose" },
  { id: "study", label: "Study", status: "planned", needs: "Seated desk pose + laptop/notebook props" },
  { id: "meditation", label: "Meditation", status: "planned", needs: "Cross-legged seated base + closed-eye lid preset" },
  { id: "rest", label: "Rest", status: "planned", needs: "Lying / reclined base pose" },
];

export function samplePose(t: number, channels: Channel[]): Pose {
  const p = { ...REST };
  for (const c of channels) c(t, p);
  return p;
}

/** SVG transform string per rig for a pose (renderer-agnostic maths, string output for SVG). */
export function rigTransforms(m: Model, p: Pose): Record<Rig, string> {
  const [gx, gy] = m.anchors.ground;
  const root = m.scale === 1 ? "" : `translate(${gx} ${gy}) scale(${m.scale}) translate(${-gx} ${-gy})`;
  const [wx, wy] = m.anchors.waist;
  const upper = `${root} translate(0 ${p.breathY.toFixed(2)}) translate(${wx} ${wy}) scale(1 ${p.breathScale.toFixed(4)}) translate(${-wx} ${-wy})`;
  const [nx, ny] = m.anchors.neck;
  const hs = m.headScale;
  const head = `${upper} translate(${p.headDX.toFixed(2)} ${(p.headDY + m.headDrop).toFixed(2)}) rotate(${p.headRot.toFixed(2)} ${nx} ${ny}) translate(${nx} ${ny}) scale(${hs}) translate(${-nx} ${-ny})`;
  const lidT = (a: [number, number]) => `${head} translate(${a[0]} ${a[1]}) scale(1 ${Math.max(0.001, p.lid).toFixed(3)}) translate(${-a[0]} ${-a[1]})`;
  return { root, upper, head, lidL: lidT(m.anchors.lidL), lidR: lidT(m.anchors.lidR) };
}

/* ───────────── raster idle (layered art) ───────────── */

/**
 * Idle motion for the RASTER avatar. Today every raster layer sits on the upper rig (the masters are flattened
 * busts), so only motions that move the WHOLE figure are `ready`: breathing, a slow weight shift, and blinking
 * through the eyes-closed overlay windows (only for looks whose overlay exists and passed QA). Head sway needs a
 * separate head layer (and a partial-closure blink needs separate eyelid layers): `planned` until that art exists.
 *
 * Everything is a pure function of (time, seed): no state, no frame counter, so sampling is frame-rate independent
 * (a 24 fps and a 120 fps renderer see the same pose at the same t) and every value is clamped to a fixed range.
 */
export type IdleClipId = "breathing" | "blinkOverlay" | "weightShift" | "headSway" | "eyelidBlink";
export type IdleClipInfo = {
  id: IdleClipId;
  label: string;
  status: ClipStatus;
  /** rigs the clip moves; on today's art every rig resolves to the same matrix */
  rigs: Rig[];
  /** art the clip depends on; a `ready` clip with a requirement is skipped per look while that art is missing */
  needs?: string;
};

export const RASTER_IDLE_CLIPS: readonly IdleClipInfo[] = [
  { id: "breathing", label: "Breathing (whole figure lift, no scaling)", status: "ready", rigs: ["upper"] },
  { id: "weightShift", label: "Weight shift (whole figure, tiny sway around the bottom edge)", status: "ready", rigs: ["upper"] },
  { id: "blinkOverlay", label: "Blink via eyes-closed overlay windows", status: "ready", rigs: ["upper"], needs: "eyesClosed overlay for the look (RasterResult.blink); without it the clip does nothing" },
  { id: "headSway", label: "Subtle head sway", status: "planned", rigs: ["head"], needs: "Separate head layer per look/view (face + hair front cut from the body) with a neck pivot" },
  { id: "eyelidBlink", label: "Partial-closure eyelid blink", status: "planned", rigs: ["lidL", "lidR"], needs: "Separate upper-eyelid layers per eye shape and skin tone" },
];

export type IdlePose = {
  /**
   * Legacy: vertical scale of the figure around the bottom pivot (1 = rest). sampleIdle keeps it at 1: on a
   * flattened bust a non-uniform scale stretches the FACE too (AVATAR_STUDIO_V4.md §1.4). Still honoured by
   * rasterIdleMatrices for callers that set it.
   */
  breathScale: number;
  /** breathing: vertical lift of the whole figure in canvas px (≤ 0 = up), no deformation */
  breathLift: number;
  /** weight shift: horizontal offset (canvas px) and rotation (deg) around the bottom pivot */
  swayX: number;
  swayRot: number;
  /** head rotation (deg) around the neck; only used when a separate head layer exists */
  headRot: number;
  /** 1 while the eyes-closed overlay should be drawn, else 0 (overlays are binary: no partial lid art) */
  blink: 0 | 1;
};

export const IDLE_REST: IdlePose = { breathScale: 1, breathLift: 0, swayX: 0, swayRot: 0, headRot: 0, blink: 0 };

/**
 * Breathing lift amplitude (canvas px, bust canvas 1024 × 1536): head and shoulders rise together by ≤ 3 px
 * (≈ 1 pt on a 390 pt-wide phone showing the bust), a rigid move that never changes face proportions. A chest-only
 * rise (shoulders up, head still) needs a split torso layer: planned with the head layer (headSway).
 */
export const BREATH_LIFT_PX = 3;

/** Hard bounds of every idle channel (tests and renderers can rely on them). */
export const IDLE_BOUNDS = { breathScale: [1, 1.006], breathLift: [-BREATH_LIFT_PX, 0], swayX: [-1.2, 1.2], swayRot: [-0.25, 0.25], headRot: [-1.6, 1.6] } as const;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Stable hash → [0, 1) for (seed, k). Integer maths only, identical on every JS engine. */
export function hash01(seed: number, k: number): number {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(k | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const BLINK_SLOT = 4; // s; one blink per slot, jittered start → intervals 2.5–5.5 s
const BLINK_CLOSED = 0.12; // s the overlay stays on (one blink)
const DOUBLE_GAP = 0.26; // s between the two blinks of a double blink

/**
 * Seeded blink windows [start, end) in seconds intersecting [t0, t0 + horizon]. Each 4 s slot holds one blink whose
 * start is jittered by 1.5 s, so consecutive blinks are 2.5–5.5 s apart; ~15 % of them are double blinks.
 * Different seeds (e.g. per avatar) desynchronise several avatars on one screen.
 */
export function seededBlinkWindows(seed: number, t0: number, horizon: number): [number, number][] {
  const out: [number, number][] = [];
  const t1 = t0 + Math.max(0, horizon);
  for (let k = Math.floor(t0 / BLINK_SLOT) - 1; k * BLINK_SLOT <= t1; k++) {
    const start = k * BLINK_SLOT + 0.5 + hash01(seed, k) * 1.5;
    const ws: [number, number][] = [[start, start + BLINK_CLOSED]];
    if (hash01(seed ^ 0x5bd1e995, k) < 0.15) ws.push([start + BLINK_CLOSED + DOUBLE_GAP, start + 2 * BLINK_CLOSED + DOUBLE_GAP]);
    for (const w of ws) if (w[1] > t0 && w[0] <= t1) out.push(w);
  }
  return out;
}

/** Whether the eyes-closed overlay is on at time t for this seed (pure, O(1)). */
export function seededBlinkOn(seed: number, t: number): boolean {
  return seededBlinkWindows(seed, t, 0).some(([a, b]) => t >= a && t < b);
}

export type IdleOptions = {
  seed?: number;
  /** clips to run; art-dependent clips run only when `art` says their layers exist */
  clips?: readonly IdleClipId[];
  /** which optional art exists for this look */
  art?: { blinkOverlay?: boolean; headLayer?: boolean; eyelidLayers?: boolean };
  reducedMotion?: boolean;
};

const DEFAULT_IDLE: readonly IdleClipId[] = ["breathing", "weightShift", "blinkOverlay", "headSway"];

/** Idle clips that actually run for this art: art-free ready clips, plus art-dependent ones whose layers exist. */
export function activeIdleClips(opts: IdleOptions = {}): IdleClipId[] {
  const art = opts.art ?? {};
  return (opts.clips ?? DEFAULT_IDLE).filter((id) => {
    if (id === "blinkOverlay") return !!art.blinkOverlay;
    if (id === "headSway") return !!art.headLayer;
    if (id === "eyelidBlink") return !!art.eyelidLayers;
    return true;
  });
}

/** Pure idle pose at time t (seconds). Reduced motion → rest pose (no blink either: nothing moves). */
export function sampleIdle(t: number, opts: IdleOptions = {}): IdlePose {
  if (opts.reducedMotion || !Number.isFinite(t)) return { ...IDLE_REST };
  const seed = opts.seed ?? 1;
  const on = new Set(activeIdleClips(opts));
  const p: IdlePose = { ...IDLE_REST };
  // phase offset per seed so avatars side by side don't breathe in lockstep
  const ph = hash01(seed, -7) * 2 * Math.PI;
  if (on.has("breathing")) p.breathLift = clamp(-BREATH_LIFT_PX * ((1 - Math.cos((t * 2 * Math.PI) / 4.3 + ph)) / 2), -BREATH_LIFT_PX, 0);
  if (on.has("weightShift")) {
    const s = 0.75 * Math.sin((t * 2 * Math.PI) / 11.5 + ph) + 0.25 * Math.sin((t * 2 * Math.PI) / 4.7 + 2 * ph);
    p.swayX = clamp(1.2 * s, -1.2, 1.2);
    p.swayRot = clamp(0.25 * s, -0.25, 0.25);
  }
  if (on.has("headSway")) p.headRot = clamp(1.1 * Math.sin(t * 0.37 + ph) + 0.5 * Math.sin(t * 0.91 + 1.3), -1.6, 1.6);
  if (on.has("blinkOverlay") || on.has("eyelidBlink")) p.blink = seededBlinkOn(seed, t) ? 1 : 0;
  return p;
}

type M6 = [number, number, number, number, number, number];
const mul = (m: M6, n: M6): M6 => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const aboutPt = (x: number, y: number, m: M6): M6 => mul(mul([1, 0, 0, 1, x, y], m), [1, 0, 0, 1, -x, -y]);
const rot = (deg: number): M6 => {
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
};

/**
 * Per-rig affine matrices ([a b c d e f], same layout as render-plan Mat2D) for an idle pose on the raster canvas.
 * Without a separate head layer (today's art) every non-root rig gets the same whole-figure matrix; `headRot` is ignored.
 */
export function rasterIdleMatrices(
  canvas: { w: number; h: number },
  p: IdlePose,
  opts: { pivot?: [number, number]; neck?: [number, number]; headLayer?: boolean } = {},
): Record<Rig, M6> {
  const [px, py] = opts.pivot ?? [canvas.w / 2, canvas.h];
  const body = mul([1, 0, 0, 1, p.swayX, p.breathLift ?? 0], aboutPt(px, py, mul(rot(p.swayRot), [1, 0, 0, p.breathScale, 0, 0])));
  const [nx, ny] = opts.neck ?? [canvas.w / 2, canvas.h * 0.55];
  const head = opts.headLayer ? mul(body, aboutPt(nx, ny, rot(p.headRot))) : body;
  return { root: [1, 0, 0, 1, 0, 0], upper: body, head, lidL: head, lidR: head };
}
