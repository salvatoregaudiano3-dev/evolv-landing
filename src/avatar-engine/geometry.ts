/**
 * Geometry helpers for the EVOLV 2.5D avatar engine.
 * Pure functions, no DOM: shared by the web (SVG) renderer and a future React Native
 * (react-native-skia) renderer, which accepts the same SVG path strings.
 */

export type Pt = [number, number];

const f = (n: number) => Math.round(n * 10) / 10;

/** Smooth path through points (Catmull-Rom → cubic Bézier). */
export function smooth(pts: Pt[], closed = true, tension = 1): string {
  if (pts.length < 2) return "";
  const n = pts.length;
  const get = (i: number): Pt => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const t = tension / 6;
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) * t, p1[1] + (p2[1] - p0[1]) * t];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) * t, p2[1] - (p3[1] - p1[1]) * t];
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? d + " Z" : d;
}

/** Mirror points around the vertical axis x = cx. */
export const mirror = (pts: Pt[], cx: number): Pt[] => pts.map(([x, y]) => [2 * cx - x, y]);

/** Right half (top → bottom) + mirrored left half (bottom → top) as one closed outline. */
export function symmetric(rightHalf: Pt[], cx: number, tension = 1): string {
  const left = mirror(rightHalf, cx).reverse();
  return smooth([...rightHalf, ...left.slice(1, -1)], true, tension);
}

/**
 * Tapered limb along a spine of points with a half-width per point (controlled deformation:
 * the same spine with different widths gives lean/athletic/strong limbs).
 */
export function limb(spine: Pt[], widths: number[], capStart = false, capEnd = true): string {
  const L: Pt[] = [];
  const R: Pt[] = [];
  for (let i = 0; i < spine.length; i++) {
    const a = spine[Math.max(0, i - 1)];
    const b = spine[Math.min(spine.length - 1, i + 1)];
    let nx = -(b[1] - a[1]);
    let ny = b[0] - a[0];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    const w = widths[i];
    L.push([spine[i][0] + nx * w, spine[i][1] + ny * w]);
    R.push([spine[i][0] - nx * w, spine[i][1] - ny * w]);
  }
  const pts: Pt[] = [...L];
  if (capEnd) {
    const e = spine[spine.length - 1];
    const p = spine[spine.length - 2];
    const dx = e[0] - p[0];
    const dy = e[1] - p[1];
    const l = Math.hypot(dx, dy) || 1;
    const w = widths[widths.length - 1] * 0.7;
    pts.push([e[0] + (dx / l) * w, e[1] + (dy / l) * w]);
  }
  pts.push(...R.reverse());
  if (capStart) {
    const s = spine[0];
    const q = spine[1];
    const dx = s[0] - q[0];
    const dy = s[1] - q[1];
    const l = Math.hypot(dx, dy) || 1;
    pts.push([s[0] + (dx / l) * widths[0] * 0.6, s[1] + (dy / l) * widths[0] * 0.6]);
  }
  return smooth(pts, true);
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const lerpPt = (a: Pt, b: Pt, t: number): Pt => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

/** Deterministic PRNG (mulberry32) — procedural detail must be identical on server and client. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/* ───────────── colour ───────────── */

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(v, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: [number, number, number]): string {
  const c = (x: number) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgbToHex([lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)]);
}

/** amt < 0 darkens towards a warm shadow, amt > 0 lightens towards a warm highlight. */
export function shade(hex: string, amt: number): string {
  return amt < 0 ? mix(hex, "#1a0d08", -amt) : mix(hex, "#fff3e6", amt);
}

export const isHex = (s: unknown): s is string => typeof s === "string" && /^#[0-9a-fA-F]{6}$/.test(s);
