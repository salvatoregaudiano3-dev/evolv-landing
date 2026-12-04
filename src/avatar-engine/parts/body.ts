import { limb, shade, smooth, symmetric, type Pt } from "../geometry.ts";
import type { Shape } from "../types.ts";
import { BLACK, CX, WHITE, cylinder, ellipse, glow, lin, qcurve } from "./util.ts";

export type BuildP = { shoulder: number; chest: number; waist: number; hip: number; arm: number; forearm: number; thigh: number; calf: number; neck: number; mass: number };

/** Body rig: every garment generator reads these joints, so clothes deform with the body. */
export function rig(b: BuildP, female: boolean) {
  const shoulderY = 574;
  const sx = b.shoulder - 16;
  const arm = (s: 1 | -1) => ({
    spine: [
      [CX + s * sx, 606],
      [CX + s * (sx + 8), 735],
      [CX + s * (sx + 15), 862],
      [CX + s * (sx + 21), 975],
      [CX + s * (sx + 25), 1082],
    ] as Pt[],
    widths: [b.arm + 5, b.arm, b.forearm + 1.5, b.forearm, b.forearm * 0.66],
    wrist: [CX + s * (sx + 25), 1082] as Pt,
  });
  const hj = b.hip * 0.5;
  const leg = (s: 1 | -1) => ({
    spine: [
      [CX + s * hj, 1035],
      [CX + s * (hj + 1), 1270],
      [CX + s * (hj + 3), 1452],
      [CX + s * (hj + 5), 1600],
      [CX + s * (hj + 8), 1852],
    ] as Pt[],
    widths: [b.thigh, b.thigh * 0.82, b.calf * 0.86, b.calf, b.calf * 0.5],
    ankle: [CX + s * (hj + 8), 1852] as Pt,
  });
  return { shoulderY, arm, leg, female };
}

/**
 * Sloped trapezius → rounded deltoid (right half, neck base to armpit). Shared by skin and every
 * top so garments sit on the same silhouette. `g` grows it outward for loose fabric.
 */
export function shoulderLine(b: BuildP, g = 0): Pt[] {
  const span = b.shoulder - b.neck;
  return [
    [CX + b.neck + 4 + g * 0.3, 516 - g * 0.4],
    [CX + b.neck + span * 0.35 + g, 540 - g * 0.5],
    [CX + b.neck + span * 0.72 + g, 558 - g * 0.5],
    [CX + b.shoulder - 10 + g, 574 - g * 0.4],
    [CX + b.shoulder + 4 + g, 604],
    [CX + b.shoulder + 2 + g, 640],
  ];
}

export function torsoOutline(b: BuildP, female: boolean, grow = 0): string {
  const g = grow;
  const half: Pt[] = [
    [CX, 400],
    [CX + b.neck * 0.9 + g * 0.3, 410],
    [CX + b.neck + g * 0.3, 485],
    ...shoulderLine(b, g),
    [CX + b.chest + g, 690],
    [CX + (b.chest + b.waist) / 2 + g + (female ? -4 : 0), 790],
    [CX + b.waist + g, 880],
    [CX + b.hip + g, 985],
    [CX + b.hip - 6 + g, 1050],
    [CX, 1072],
  ];
  return symmetric(half, CX);
}

export function neckOutline(b: BuildP): string {
  return smooth([
    [CX - b.neck * 0.9, 405],
    [CX + b.neck * 0.9, 405],
    [CX + b.neck, 485],
    [CX + b.neck + 14, 540],
    [CX - b.neck - 14, 540],
    [CX - b.neck, 485],
  ]);
}

export function torsoSkin(b: BuildP, skin: string, female: boolean): Shape[] {
  const d = torsoOutline(b, female);
  const s: Shape[] = [
    { d, fill: cylinder(CX - b.shoulder, CX + b.shoulder, skin, shade(skin, 0.08), shade(skin, -0.28)) },
    // collarbones, sternum, pecs (visible with the tank)
    { d: qcurve([CX - 8, 548], [CX - b.neck - 20, 540], [CX - b.shoulder + 30, 566]), stroke: shade(skin, -0.32), sw: 1.6, op: 0.45 },
    { d: qcurve([CX + 8, 548], [CX + b.neck + 20, 540], [CX + b.shoulder - 30, 566]), stroke: shade(skin, -0.32), sw: 1.6, op: 0.5 },
    glow(CX - b.neck - 24, 534, 18, 6, WHITE, 0.14),
    glow(CX + b.neck + 20, 552, 26, 10, BLACK, 0.12),
    // trapezius volume + neck tendons
    { d: qcurve([CX + b.neck - 6, 440], [CX + b.neck - 2, 500], [CX + 10, 545]), stroke: shade(skin, -0.25), sw: 1.4, op: 0.3 },
    { d: qcurve([CX - b.neck + 6, 440], [CX - b.neck + 2, 500], [CX - 10, 545]), stroke: shade(skin, -0.25), sw: 1.2, op: 0.18 },
    glow(CX + b.neck - 2, 480, 10, 36, BLACK, 0.16),
  ];
  if (!female && b.mass > 0.3) s.push({ d: qcurve([CX - b.chest + 14, 640], [CX - 30, 668 + b.mass * 6], [CX - 4, 650]), stroke: shade(skin, -0.3), sw: 1.4, op: 0.35 });
  return s;
}

function hand(s: 1 | -1, w: Pt, size: number, skin: string): Shape[] {
  const [x, y] = w;
  const k = size;
  const palm = limb(
    [
      [x, y - 4],
      [x + s * 2, y + 40 * k],
      [x + s * 1, y + 82 * k],
      [x - s * 4, y + 118 * k],
    ],
    [11 * k, 15.5 * k, 14 * k, 7 * k],
    true,
    true,
  );
  const thumb = limb(
    [
      [x - s * 6, y + 20 * k],
      [x - s * 13, y + 52 * k],
      [x - s * 14, y + 76 * k],
    ],
    [7.5 * k, 6.5 * k, 4.6 * k],
    false,
    true,
  );
  return [
    { d: palm, fill: cylinder(x - 16, x + 16, skin, shade(skin, 0.06), shade(skin, -0.25)) },
    { d: thumb, fill: shade(skin, -0.04) },
    { d: thumb, fill: lin(0, y + 20, 0, y + 80, [[0, BLACK, 0], [1, BLACK, 0.16]]) },
    ...[0, 1, 2].map((i): Shape => ({ d: qcurve([x + s * (i * 4 - 5), y + 84 * k], [x + s * (i * 4 - 4), y + 100 * k], [x + s * (i * 3 - 6), y + 112 * k]), stroke: shade(skin, -0.38), sw: 1, op: 0.45 })),
    glow(x + s * 4, y + 30 * k, 7, 16, WHITE, 0.1),
    { d: qcurve([x + s * 10, y + 8], [x + s * 15, y + 60 * k], [x + s * 8, y + 108 * k]), stroke: shade(skin, -0.4), sw: 1, op: 0.3 },
  ];
}

export function arms(b: BuildP, skin: string, female: boolean): Shape[] {
  const r = rig(b, female);
  const out: Shape[] = [];
  for (const s of [-1, 1] as const) {
    const a = r.arm(s);
    const x0 = a.spine[0][0];
    const fill = cylinder(x0 - s * 30 - 10, x0 + s * 40 + 10, skin, shade(skin, 0.07), shade(skin, -0.3));
    out.push({ d: limb(a.spine, a.widths, true, false), fill: s === -1 ? fill : cylinder(x0 - 28, x0 + 44, skin, shade(skin, 0.04), shade(skin, -0.34)) });
    // deltoid / biceps / elbow / forearm form
    out.push(glow(a.spine[0][0] + s * 4, 640, b.arm * 0.7, 40, WHITE, 0.07 + b.mass * 0.04));
    out.push(glow(a.spine[2][0] + s * 2, 862, b.forearm * 0.9, 10, BLACK, 0.1));
    out.push({ d: qcurve(a.spine[2], [a.spine[3][0] + s * b.forearm * 0.5, 930], a.spine[4]), stroke: shade(skin, -0.3), sw: 1.1, op: 0.22 });
    out.push(...hand(s, a.wrist, female ? 1.08 : 1.22, skin));
  }
  return out;
}

export function legs(b: BuildP, skin: string, female: boolean): Shape[] {
  const r = rig(b, female);
  const out: Shape[] = [];
  for (const s of [-1, 1] as const) {
    const l = r.leg(s);
    const x = l.spine[0][0];
    out.push({ d: limb(l.spine, l.widths, true, true), fill: cylinder(x - 46, x + 46, skin, shade(skin, 0.06), shade(skin, -0.3)) });
    out.push(glow(l.spine[2][0], 1452, b.calf * 0.7, 18, BLACK, 0.12)); // knee
    out.push(glow(l.spine[2][0] - 4, 1440, b.calf * 0.45, 10, WHITE, 0.12));
    out.push(glow(l.spine[3][0] - s * 6, 1590, b.calf * 0.5, 50, WHITE, 0.08));
  }
  return out;
}

export function groundShadow(b: BuildP): Shape[] {
  const w = b.hip + 110;
  return [glow(CX + 10, 1938, w, 26, BLACK, 0.55), glow(CX, 1936, w * 0.55, 10, BLACK, 0.5)];
}

export { ellipse };
