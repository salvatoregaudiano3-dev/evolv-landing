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
