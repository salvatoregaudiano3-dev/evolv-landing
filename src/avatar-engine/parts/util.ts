import type { Paint, RadialGrad, Shape, Stop } from "../types.ts";

export const CX = 500;

const f = (n: number) => Math.round(n * 10) / 10;

export function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  return `M${f(cx - rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)} Z`;
}

/** Soft blob of light or shade: radial gradient from colour@opacity to transparent. */
export function glow(cx: number, cy: number, rx: number, ry: number, color: string, opacity: number, clip?: string): Shape {
  const g: RadialGrad = { t: "rad", cx, cy, r: rx, sy: ry / rx, stops: [[0, color, opacity], [0.55, color, opacity * 0.45], [1, color, 0]] };
  return { d: ellipse(cx, cy, rx, ry), fill: g, clip };
}

export const lin = (x1: number, y1: number, x2: number, y2: number, stops: Stop[]): Paint => ({ t: "lin", x1, y1, x2, y2, stops });

export const line = (pts: [number, number][]): string => "M" + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join(" L");

export const qcurve = (a: [number, number], c: [number, number], b: [number, number]) => `M${f(a[0])} ${f(a[1])} Q${f(c[0])} ${f(c[1])} ${f(b[0])} ${f(b[1])}`;

export const ccurve = (a: [number, number], c1: [number, number], c2: [number, number], b: [number, number]) =>
  `M${f(a[0])} ${f(a[1])} C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(b[0])} ${f(b[1])}`;

/** Key light comes from upper-left (viewer's left): a horizontal cylinder shading across [x0, x1]. */
export function cylinder(x0: number, x1: number, base: string, lit: string, dark: string): Paint {
  return lin(x0, 0, x1, 0, [
    [0, lit, 1],
    [0.38, base, 1],
    [0.78, dark, 1],
    [1, dark, 1],
  ]);
}

export const BLACK = "#000000";
export const WHITE = "#ffffff";
export const WARM = "#ffe7cf";
export const COOL = "#c9d6ff";
