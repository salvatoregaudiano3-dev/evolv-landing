import { mix, shade, symmetric, limb, type Pt } from "../geometry.ts";
import type { Shape } from "../types.ts";
import { BLACK, CX, WHITE, ccurve, ellipse, glow, lin, qcurve } from "./util.ts";

export type FaceP = { temple: number; cheek: number; jaw: number; jawY: number; chin: number; chinY: number };
export type EyeP = { w: number; h: number; tilt: number; lid: number };
export type BrowP = { arch: number; thick: number; len: number; y: number; taper: number };
export type NoseP = { w: number; len: number; tip: number; bridge: number };
export type LipP = { w: number; up: number; low: number };

/** Head rig constants (male reference; female uses a head scale). */
export const H = { top: 168, eyeY: 318, eyeDX: 33, browY: 294, noseTop: 322, mouthY: 405, chinY: 460, neckTop: 420 };

export function headOutline(p: FaceP): string {
  const half: Pt[] = [
    [CX, H.top],
    [CX + 40, H.top + 6],
    [CX + 61, H.top + 30],
    [CX + p.temple + 6, H.top + 68],
    [CX + p.temple + 2, 284],
    [CX + p.cheek, 336],
    [CX + p.cheek - 4, 372],
    [CX + p.jaw, 410 + p.jawY],
    [CX + (p.jaw + p.chin) / 2 + 3, 441 + (p.jawY + p.chinY) / 2],
    [CX + p.chin, H.chinY - 3 + p.chinY],
    [CX, H.chinY + 2 + p.chinY],
  ];
  return symmetric(half, CX);
}

export function ears(p: FaceP, size: number, out: number, skin: string): Shape[] {
  const shapes: Shape[] = [];
  for (const s of [1, -1]) {
    const x = CX + s * (p.cheek - 4);
    const h = 54 * size;
    const top = 302;
    const w = (13 + out * 3) * size;
    const pts: Pt[] = [
      [x, top + 4],
      [x + s * w * 0.7, top - 2],
      [x + s * w, top + h * 0.25],
      [x + s * w * 0.85, top + h * 0.6],
      [x + s * w * 0.4, top + h * 0.95],
      [x - s * 2, top + h * 0.92],
    ];
    shapes.push({ d: symmetricOpen(pts), fill: s === 1 ? shade(skin, -0.1) : skin });
    // helix rim + concha shadow + lobe warmth
    shapes.push({ d: qcurve([x + s * w * 0.35, top + 4], [x + s * w * 1.05, top + h * 0.2], [x + s * w * 0.55, top + h * 0.72]), stroke: shade(skin, -0.35), sw: 2, op: 0.7 });
    shapes.push(glow(x + s * w * 0.42, top + h * 0.45, w * 0.32, h * 0.2, BLACK, 0.28));
    shapes.push(glow(x + s * w * 0.35, top + h * 0.85, w * 0.35, h * 0.1, "#c2554a", 0.18));
  }
  return shapes;
}

function symmetricOpen(pts: Pt[]): string {
  // small closed blob through the given points
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    d += ` Q${a[0]} ${a[1]} ${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2}`;
  }
  return d + ` Q${pts[pts.length - 1][0]} ${pts[pts.length - 1][1]} ${pts[0][0]} ${pts[0][1]} Z`;
}

/** Skin, form shading and neutral highlights, all tint-independent except the base fill. */
export function headSkin(p: FaceP, skin: string, female: boolean): Shape[] {
  const d = headOutline(p);
  const chin = H.chinY + p.chinY;
  return [
    { d, fill: skin },
    // key light from upper-left, form turning away on the right
    { d, fill: lin(CX - 80, 0, CX + 80, 0, [[0, WHITE, 0.1], [0.42, WHITE, 0], [0.7, BLACK, 0.06], [1, BLACK, 0.26]]) },
    // top-down falloff: forehead lit, jaw slightly darker
    { d, fill: lin(0, H.top, 0, chin, [[0, WHITE, 0.05], [0.55, WHITE, 0], [1, BLACK, 0.1]]), clip: "head" },
    glow(CX - 14, 246, 52, 34, WHITE, 0.13, "head"), // forehead
    glow(CX + p.cheek - 8, 300, 22, 40, BLACK, 0.1, "head"), // temple
    glow(CX + p.cheek - 16, 392 + p.jawY / 2, 26, 34, BLACK, 0.13, "head"), // under cheekbone R
    glow(CX - p.cheek + 18, 392 + p.jawY / 2, 20, 28, BLACK, 0.05, "head"), // under cheekbone L
    glow(CX - 38, 352, 24, 16, WHITE, 0.09, "head"), // cheekbone light
    glow(CX - 34, 372, 22, 15, "#c4584c", female ? 0.13 : 0.08, "head"), // warmth
    glow(CX + 36, 372, 22, 15, "#c4584c", female ? 0.12 : 0.07, "head"),
    glow(CX - 4, chin - 12, 16, 10, WHITE, 0.1, "head"), // chin
    glow(CX + p.jaw - 6, 420 + p.jawY, 18, 26, BLACK, 0.14, "head"), // jaw turn
    // eye sockets / brow ridge
    glow(CX - H.eyeDX, 314, 27, 17, BLACK, 0.11, "head"),
    glow(CX + H.eyeDX, 314, 27, 17, BLACK, 0.15, "head"),
    // rim light (cool) on the far side
    { d: qcurve([CX + p.temple + 4, 250], [CX + p.cheek + 3, 330], [CX + p.jaw + 1, 410 + p.jawY]), stroke: "#d9e2ff", sw: 2, op: 0.16 },
  ];
}

/** Shadow the jaw casts on the neck (lives in the head rig, clipped to the neck). */
export function neckShadow(p: FaceP): Shape[] {
  return [glow(CX + 6, 446 + p.jawY / 2, p.jaw * 0.95, 40, BLACK, 0.42, "neck")];
}

/* ───────────── eyes ───────────── */

export function eyeOpening(cx: number, side: 1 | -1, e: EyeP): { d: string; upper: string; lower: string; top: number; inner: Pt; outer: Pt } {
  const y = H.eyeY;
  const inner: Pt = [cx - side * e.w, y + 1.2];
  const outer: Pt = [cx + side * e.w, y - e.tilt];
  const up1: Pt = [cx - side * e.w * 0.55, y - e.h * 1.55];
  const up2: Pt = [cx + side * e.w * 0.45, y - e.h * 1.55 - e.tilt * 0.4];
  const lo1: Pt = [cx + side * e.w * 0.5, y + e.h * 1.15 - e.tilt * 0.3];
  const lo2: Pt = [cx - side * e.w * 0.45, y + e.h * 1.15];
  const upper = ccurve(inner, up1, up2, outer);
  const lower = ccurve(outer, lo1, lo2, inner);
  const d = upper + lower.replace(/^M[^C]+/, " ") + " Z";
  return { d, upper, lower, top: y - e.h * 1.2 - e.tilt * 0.3, inner, outer };
}

export function eyes(e: EyeP, eyeColor: string, female: boolean): { shapes: Shape[]; clips: Record<string, string> } {
  const shapes: Shape[] = [];
  const clips: Record<string, string> = {};
  for (const side of [-1, 1] as const) {
    const cx = CX + side * H.eyeDX;
    const o = eyeOpening(cx, side, e);
    const clip = side === -1 ? "eyeL" : "eyeR";
    clips[clip] = o.d;
    shapes.push({ d: o.d, fill: "#ECE4DA" });
    shapes.push({ d: o.d, fill: lin(0, o.top - 2, 0, H.eyeY + e.h, [[0, BLACK, 0.45], [0.45, BLACK, 0.08], [1, BLACK, 0.12]]) });
    const ir = Math.max(6.4, e.h * 0.95 + 2.2);
    const ix = cx + side * 0.6;
    const iy = H.eyeY + 0.4;
    shapes.push({
      d: ellipse(ix, iy, ir, ir),
      fill: { t: "rad", cx: ix, cy: iy, r: ir, stops: [[0, mix(eyeColor, "#d9b27a", 0.25), 1], [0.55, eyeColor, 1], [0.86, shade(eyeColor, -0.45), 1], [1, "#120b08", 1]] },
      clip,
    });
    shapes.push({ d: ellipse(ix, iy, ir * 0.38, ir * 0.38), fill: "#0A0706", clip });
    shapes.push({ d: o.d, fill: lin(0, o.top - 2, 0, H.eyeY + 2, [[0, BLACK, 0.5], [0.5, BLACK, 0]]) }); // lid cast shadow
    shapes.push({ d: ellipse(ix - 2.6, iy - 2.4, 1.7, 1.5), fill: WHITE, op: 0.9, clip });
    shapes.push({ d: ellipse(ix + 2.4, iy + 2.2, 0.9, 0.8), fill: WHITE, op: 0.35, clip });
    // caruncle
    shapes.push({ d: ellipse(o.inner[0] + side * 2.2, o.inner[1] - 0.3, 2.2, 1.6), fill: "#c97c72", op: 0.6 });
    // lash line + lower lid
    shapes.push({ d: o.upper, stroke: "#160e0a", sw: female ? 2.8 : 2.2 });
    shapes.push({ d: o.lower, stroke: "#5a3428", sw: 0.9, op: 0.35 });
    if (female) {
      for (let i = 0; i < 6; i++) {
        const t = 0.45 + i * 0.1;
        const x = o.inner[0] + (o.outer[0] - o.inner[0]) * t;
        const y = H.eyeY - e.h * 1.15 * Math.sin(Math.PI * Math.min(t, 0.92)) - e.tilt * t;
        shapes.push({ d: qcurve([x, y], [x + side * 3, y - 4], [x + side * 6.5, y - 5.5 + t * 2]), stroke: "#130c09", sw: 1.1 });
      }
    }
  }
  return { shapes, clips };
}

/** Skin-coloured lid sweep for blinking: scaled from 0 (open) to 1 (closed) around its top edge. */
export function lid(side: 1 | -1, e: EyeP, skin: string, female: boolean): Shape[] {
  const cx = CX + side * H.eyeDX;
  const o = eyeOpening(cx, side, e);
  return [
    { d: o.d, fill: shade(skin, -0.06) },
    { d: o.lower, stroke: "#160e0a", sw: female ? 2.6 : 2 },
  ];
}

export const lidPivot = (side: 1 | -1, e: EyeP): Pt => [CX + side * H.eyeDX, H.eyeY - e.h * 1.25 - e.tilt * 0.4];

/** Crease and socket detail around the eye (static, drawn above eyes). */
export function eyeDetail(e: EyeP): Shape[] {
  const shapes: Shape[] = [];
  for (const side of [-1, 1] as const) {
    const cx = CX + side * H.eyeDX;
    const y = H.eyeY - e.h * 1.55 - 4.5 * e.lid;
    if (e.lid > 0.1) shapes.push({ d: qcurve([cx - side * e.w * 0.85, y + 4], [cx + side * 1, y - 3], [cx + side * e.w * 1.02, y + 3 - e.tilt]), stroke: "#4a2a1e", sw: 1.3, op: 0.35 * Math.min(1, e.lid) });
    shapes.push(glow(cx + side * 2, H.eyeY + e.h * 1.6 + 3, e.w * 0.8, 3.5, BLACK, 0.08)); // under-eye
  }
  return shapes;
}

/* ───────────── brows ───────────── */

export function brows(b: BrowP, hair: string, browLift: number): Shape[] {
  const col = mix(shade(hair, -0.12), "#2c1e16", 0.3);
  const shapes: Shape[] = [];
  for (const side of [-1, 1] as const) {
    const cx = CX + side * (H.eyeDX + 1);
    const y = H.browY + b.y - browLift * 3;
    const spine: Pt[] = [
      [cx - side * b.len * 0.95, y + 3 + Math.max(0, -browLift) * 1.5],
      [cx - side * b.len * 0.3, y - b.arch * 0.55],
      [cx + side * b.len * 0.3, y - b.arch],
      [cx + side * b.len, y + 2 - b.arch * 0.25],
    ];
    const t = b.thick / 2;
    shapes.push({ d: limb(spine, [t * 1.05, t, t * 0.8, t * b.taper], true, true), fill: col, op: 0.92 });
    for (let i = 0; i < 7; i++) {
      const k = i / 6;
      const x = spine[0][0] + (spine[3][0] - spine[0][0]) * k;
      const yy = spine[0][1] + (spine[3][1] - spine[0][1]) * k - Math.sin(k * Math.PI) * b.arch * 0.8;
      shapes.push({ d: qcurve([x, yy + t * 0.6], [x + side * 2.5, yy], [x + side * 5.5, yy - t * 0.6]), stroke: shade(col, 0.25), sw: 0.7, op: 0.5 });
    }
  }
  return shapes;
}

/* ───────────── nose ───────────── */

export function nose(n: NoseP, skin: string): Shape[] {
  const tip = H.noseTop + 50 * n.len;
  const dark = "#4a2418";
  return [
    { d: `M${CX + n.bridge * 0.5} ${H.noseTop} Q${CX + n.bridge + 2} ${tip - 22} ${CX + n.w * 0.8} ${tip - 5} L${CX + 3} ${tip - 4} Q${CX + 3} ${tip - 26} ${CX + 2} ${H.noseTop} Z`, fill: lin(CX, 0, CX + n.w, 0, [[0, BLACK, 0], [0.6, BLACK, 0.13], [1, BLACK, 0.2]]) },
    glow(CX - 3, H.noseTop + 26 * n.len, 3.4, 18 * n.len, WHITE, 0.18), // bridge light
    glow(CX - 2, tip - 7, 6.5 * n.tip, 5.5 * n.tip, WHITE, 0.2), // tip light
    glow(CX + 2, tip + 3, n.w * 0.75, 5, dark, 0.28), // under-tip
    { d: qcurve([CX - n.w, tip - 7], [CX - n.w - 3, tip + 2], [CX - n.w * 0.5, tip + 2]), stroke: dark, sw: 1.5, op: 0.5 },
    { d: qcurve([CX + n.w, tip - 7], [CX + n.w + 3, tip + 2], [CX + n.w * 0.5, tip + 2]), stroke: dark, sw: 1.7, op: 0.65 },
    { d: ellipse(CX - n.w * 0.45, tip + 1.2, 3.6, 1.8), fill: "#2a120c", op: 0.6 },
    { d: ellipse(CX + n.w * 0.45, tip + 1.2, 3.6, 1.8), fill: "#2a120c", op: 0.7 },
    glow(CX + 5, tip + 13, n.w * 0.9, 4.5, BLACK, 0.12), // cast shadow on philtrum
    { d: qcurve([CX + n.bridge * 0.55, H.noseTop + 4], [CX + n.bridge * 0.9, tip - 26], [CX + n.w * 0.7, tip - 8]), stroke: shade(skin, -0.4), sw: 1, op: 0.3 },
  ];
}

/* ───────────── lips ───────────── */

export function lips(l: LipP, skin: string, smile: number, female: boolean): Shape[] {
  const y = H.mouthY;
  const lift = smile * 3.2;
  const w = l.w + smile * 2;
  const base = mix(skin, female ? "#b2504c" : "#a5554c", female ? 0.5 : 0.36);
  const L: Pt = [CX - w, y - lift];
  const R: Pt = [CX + w, y - lift];
  const upper = `M${L[0]} ${L[1]} C${CX - w * 0.6} ${y - l.up * 0.7} ${CX - w * 0.35} ${y - l.up - 0.5} ${CX - w * 0.18} ${y - l.up} Q${CX} ${y - l.up + 2.2} ${CX + w * 0.18} ${y - l.up} C${CX + w * 0.35} ${y - l.up - 0.5} ${CX + w * 0.6} ${y - l.up * 0.7} ${R[0]} ${R[1]} Q${CX} ${y + 1.5 - smile} ${L[0]} ${L[1]} Z`;
  const lower = `M${L[0]} ${L[1]} Q${CX} ${y + 1.5 - smile} ${R[0]} ${R[1]} C${CX + w * 0.6} ${y + l.low * 0.8 - lift * 0.4} ${CX + w * 0.3} ${y + l.low + 0.5} ${CX} ${y + l.low + 0.5} C${CX - w * 0.3} ${y + l.low + 0.5} ${CX - w * 0.6} ${y + l.low * 0.8 - lift * 0.4} ${L[0]} ${L[1]} Z`;
  return [
    glow(CX, y + l.low + 7, w * 0.6, 5, BLACK, 0.14), // shadow under lower lip
    { d: upper, fill: shade(base, -0.14) },
    { d: lower, fill: base },
    { d: lower, fill: lin(CX - w, 0, CX + w, 0, [[0, WHITE, 0.08], [0.5, WHITE, 0], [1, BLACK, 0.15]]) },
    glow(CX - 4, y + l.low * 0.45, w * 0.35, l.low * 0.25, WHITE, female ? 0.3 : 0.2),
    { d: `M${L[0]} ${L[1]} Q${CX - w * 0.5} ${y + 1 - smile * 1.8} ${CX} ${y + 1.2 - smile * 1.2} Q${CX + w * 0.5} ${y + 1 - smile * 1.8} ${R[0]} ${R[1]}`, stroke: "#3d1812", sw: 1.6, op: 0.7 },
    glow(L[0] + 1, L[1], 3, 3, BLACK, 0.22),
    glow(R[0] - 1, R[1], 3, 3, BLACK, 0.28),
    // philtrum
    glow(CX, y - l.up - 9, 5, 7, BLACK, 0.06),
  ];
}
