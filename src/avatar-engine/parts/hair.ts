import { hashString, mix, rng, shade, smooth, symmetric, type Pt } from "../geometry.ts";
import type { Shape } from "../types.ts";
import type { FaceP } from "./head.ts";
import { BLACK, CX, WHITE, ellipse, glow, lin, qcurve } from "./util.ts";

type HairOut = { front: Shape[]; back: Shape[]; clips: Record<string, string> };

const sheen = (top: number, bottom: number): Shape["fill"] =>
  lin(0, top, 0, bottom, [
    [0, WHITE, 0.0],
    [0.22, WHITE, 0.16],
    [0.36, WHITE, 0.02],
    [1, BLACK, 0.28],
  ]);

/** Procedural strands following a flow field, clipped to the hair mass. */
function strands(seed: string, clip: string, n: number, area: [number, number, number, number], flow: (x: number, y: number) => [number, number], len: number, color: string, light: string): Shape[] {
  const r = rng(hashString(seed));
  const out: Shape[] = [];
  const [x0, y0, x1, y1] = area;
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0);
    const y = y0 + r() * (y1 - y0);
    const [dx, dy] = flow(x, y);
    const L = len * (0.6 + r() * 0.8);
    const bend = (r() - 0.5) * L * 0.35;
    const mx = x + dx * L * 0.5 - dy * bend;
    const my = y + dy * L * 0.5 + dx * bend;
    const ex = x + dx * L;
    const ey = y + dy * L;
    const isLight = r() < 0.4;
    out.push({ d: qcurve([x, y], [mx, my], [ex, ey]), stroke: isLight ? light : color, sw: 0.7 + r() * 1.1, op: isLight ? 0.22 : 0.42, clip });
  }
  return out;
}

function capPoints(p: FaceP, lift: number, hairline: number, sideBottom: number, sideIn: number): Pt[] {
  const t = p.temple;
  return [
    [CX, 168 - lift],
    [CX + 46, 172 - lift * 0.9],
    [CX + t + 6, 200 - lift * 0.4],
    [CX + t + 14, 248],
    [CX + t + 10, sideBottom],
    [CX + t + 1 - sideIn, sideBottom + 6],
    [CX + t - 6 - sideIn, 262],
    [CX + t - 16, hairline + 16],
    [CX + 24, hairline + 2],
    [CX, hairline],
  ];
}

/** `detail` (0–1] scales procedural strand counts: 1 for the hero render, ~0.25 for thumbnails. */
export function hair(style: string, p: FaceP, color: string, female: boolean, detail = 1): HairOut {
  const N = (n: number) => Math.max(1, Math.round(n * detail));
  const dark = shade(color, -0.45);
  const light = mix(color, "#f3e2c4", 0.35);
  const base = color;
  const back: Shape[] = [];
  const front: Shape[] = [];
  const clips: Record<string, string> = {};
  const seed = style + color;

  const addMass = (id: string, d: string, area: [number, number, number, number], flow: (x: number, y: number) => [number, number], n: number, len: number, target: Shape[]) => {
    clips[id] = d;
    target.push({ d, fill: base });
    target.push({ d, fill: sheen(area[1], area[3]) });
    target.push({ d, fill: lin(CX - 90, 0, CX + 90, 0, [[0, WHITE, 0.06], [0.5, WHITE, 0], [1, BLACK, 0.3]]) });
    target.push(...strands(seed + id, id, N(n), area, flow, len, dark, light));
  };

  const fromCrown = (cx: number, cy: number) => (x: number, y: number): [number, number] => {
    const dx = x - cx;
    const dy = y - cy;
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  };

  switch (style) {
    case "buzz": {
      const d = symmetric(capPoints(p, -2, 214, 300, 6), CX);
      clips.hair = d;
      front.push({ d, fill: base, op: 0.55 });
      front.push({ d, fill: sheen(166, 300), op: 0.6 });
      const r = rng(hashString(seed));
      for (let i = 0; i < N(420); i++) {
        const x = CX - 80 + r() * 160;
        const y = 168 + r() * 130;
        front.push({ d: ellipse(x, y, 0.7, 0.7), fill: dark, op: 0.5, clip: "hair" });
      }
      break;
    }
    case "crop": {
      const pts = capPoints(p, 16, 224, 296, 4);
      // natural male hairline: slight temple recession, soft irregularity (no zig-zag)
      const fr: Pt[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = 1 - i / 6;
        const x = CX + (p.temple - 16) * t;
        fr.push([x, 232 - 10 * t * t + Math.sin(i * 2.3) * 1.6]);
      }
      const half = [...pts.slice(0, 7), ...fr];
      addMass("hair", symmetric(half, CX), [CX - 90, 140, CX + 90, 300], fromCrown(CX + 6, 185), 160, 26, front);
      front.push(glow(CX - 20, 178, 40, 14, WHITE, 0.12, "hair"));
      // soften the hairline: short wisps crossing the edge
      const rw = rng(hashString(seed + "w"));
      for (let i = 0; i < N(70); i++) {
        const t = rw() * 2 - 1;
        const x = CX + t * (p.temple - 16);
        const y = 232 - 10 * t * t - 3 + rw() * 2;
        const L = 2.5 + rw() * 3.5;
        front.push({ d: qcurve([x, y], [x + t * 1.5, y + L * 0.5], [x + t * 3 + (rw() - 0.5) * 2, y + L]), stroke: base, sw: 0.5 + rw() * 0.6, op: 0.4 });
      }
      break;
    }
    case "slick": {
      const d = symmetric(capPoints(p, 14, 214, 292, 6), CX);
      addMass("hair", d, [CX - 90, 130, CX + 90, 300], (x) => [x > CX ? 0.25 : -0.25, -1], 170, 40, front);
      front.push({ d: qcurve([CX - 30, 218], [CX - 10, 170], [CX + 20, 150]), stroke: light, sw: 2, op: 0.35, clip: "hair" });
      break;
    }
    case "curls": {
      // tight curls: a rounded mass built from many small coils, darker in the core
      const lift = female ? 24 : 20;
      const outline = symmetric(capPoints(p, lift, female ? 228 : 222, female ? 330 : 300, female ? -4 : 2), CX);
      clips.hair = outline;
      front.push({ d: outline, fill: shade(base, -0.15) });
      const r = rng(hashString(seed + "c"));
      const coil = (x: number, y: number, rad: number, clip: string, into: Shape[]) => {
        into.push({ d: ellipse(x, y, rad, rad * 0.86), fill: { t: "rad", cx: x - rad * 0.35, cy: y - rad * 0.4, r: rad * 1.3, stops: [[0, mix(base, light, 0.55), 1], [0.5, base, 1], [1, dark, 1]] }, clip });
        into.push({ d: qcurve([x - rad * 0.7, y + rad * 0.1], [x - rad * 0.1, y - rad * 0.8], [x + rad * 0.65, y - rad * 0.05]), stroke: dark, sw: 0.9, op: 0.55, clip });
      };
      const pts: [number, number, number][] = [];
      for (let i = 0; i < N(female ? 210 : 150); i++) {
        const x = CX + (r() * 2 - 1) * (p.temple + 22);
        const y = 150 - lift + r() * (female ? 190 : 140);
        pts.push([x, y, 5.5 + r() * 4.5]);
      }
      pts.sort((a, b) => a[1] - b[1]);
      for (const [x, y, rad] of pts) coil(x, y, rad, "hair", front);
      front.push({ d: outline, fill: lin(CX - 90, 0, CX + 90, 0, [[0, WHITE, 0.05], [0.5, WHITE, 0], [1, BLACK, 0.3]]) });
      front.push({ d: outline, fill: lin(0, 150 - lift, 0, 300, [[0, WHITE, 0.06], [1, BLACK, 0.18]]) });
      if (female) {
        const bd = smooth([[CX - 70, 220], [CX - 112, 280], [CX - 120, 380], [CX - 96, 450], [CX - 40, 470], [CX + 40, 470], [CX + 96, 450], [CX + 120, 380], [CX + 112, 280], [CX + 70, 220]]);
        clips.hairBack = bd;
        back.push({ d: bd, fill: shade(base, -0.3) });
        const rb = rng(hashString(seed + "cb"));
        for (let i = 0; i < N(160); i++) coil(CX + (rb() * 2 - 1) * 120, 220 + rb() * 250, 6 + rb() * 4, "hairBack", back);
        back.push({ d: bd, fill: lin(0, 260, 0, 470, [[0, BLACK, 0.1], [1, BLACK, 0.4]]) });
      }
      break;
    }
    case "long": {
      const cap = capPoints(p, 18, 226, 330, -2);
      // side part, curtains falling in front of the shoulders
      const right: Pt[] = [[CX - 12, 150], [CX + 40, 156], [CX + p.temple + 10, 196], [CX + p.temple + 20, 262], [CX + p.cheek + 18, 380], [CX + p.cheek + 26, 520], [CX + p.cheek + 34, 640], [CX + p.cheek + 6, 650], [CX + p.cheek - 4, 520], [CX + p.cheek - 8, 380], [CX + p.temple - 8, 272], [CX + 30, 228], [CX - 6, 222]];
      const left: Pt[] = [[CX - 12, 150], [CX - 6, 222], [CX - 40, 232], [CX - p.temple + 6, 280], [CX - p.cheek + 4, 380], [CX - p.cheek + 2, 520], [CX - p.cheek - 2, 630], [CX - p.cheek - 30, 640], [CX - p.cheek - 24, 520], [CX - p.cheek - 16, 380], [CX - p.temple - 20, 262], [CX - p.temple - 10, 196], [CX - 46, 158]];
      addMass("hair", smooth(right), [CX - 20, 140, CX + 110, 650], (x, y) => [x > CX + 40 ? 0.08 : 0.5, y < 240 ? 0.4 : 1], 150, 60, front);
      addMass("hairL", smooth(left), [CX - 120, 140, CX, 650], (x, y) => [x < CX - 40 ? -0.08 : -0.5, y < 240 ? 0.4 : 1], 150, 60, front);
      void cap;
      const b = symmetric([[CX, 200], [CX + 96, 240], [CX + 108, 420], [CX + 112, 650], [CX, 670]], CX);
      clips.hairBack = b;
      back.push({ d: b, fill: shade(base, -0.3) });
      back.push(...strands(seed + "b", "hairBack", N(120), [CX - 110, 240, CX + 110, 660], () => [0, 1], 70, shade(dark, -0.2), shade(base, -0.05)));
      break;
    }
    case "ponytail":
    case "bun": {
      const d = symmetric(capPoints(p, 8, 220, 300, 4), CX);
      addMass("hair", d, [CX - 90, 150, CX + 90, 300], (x, y) => [(CX - x) * 0.006 + (x > CX ? 0.1 : -0.1), y < 200 ? -0.6 : -1], 150, 34, front);
      // sleek parting line
      front.push({ d: qcurve([CX, 222], [CX - 2, 200], [CX + 2, 170]), stroke: dark, sw: 1.2, op: 0.5, clip: "hair" });
      if (style === "bun") {
        const bd = ellipse(CX, 136, 36, 30);
        clips.bun = bd;
        front.unshift({ d: bd, fill: { t: "rad", cx: CX - 10, cy: 126, r: 40, stops: [[0, light, 1], [0.5, base, 1], [1, dark, 1]] } });
        front.splice(1, 0, ...strands(seed + "bun", "bun", N(60), [CX - 36, 106, CX + 36, 166], (x, y) => [-(y - 136) / 30, (x - CX) / 36], 20, dark, light));
      } else {
        const pd = smooth([[CX + 64, 300], [CX + 92, 340], [CX + 104, 450], [CX + 96, 560], [CX + 80, 600], [CX + 70, 520], [CX + 74, 420], [CX + 58, 330]]);
        clips.pony = pd;
        back.push({ d: pd, fill: shade(base, -0.15) });
        back.push(...strands(seed + "p", "pony", N(50), [CX + 56, 300, CX + 106, 600], () => [0.05, 1], 60, dark, light));
      }
      break;
    }
    case "bob": {
      const right: Pt[] = [[CX - 20, 150], [CX + 44, 156], [CX + p.temple + 14, 200], [CX + p.cheek + 18, 290], [CX + p.cheek + 16, 400], [CX + p.jaw + 18, 452], [CX + p.jaw - 6, 456], [CX + p.cheek - 8, 380], [CX + p.temple - 10, 268], [CX + 20, 236], [CX - 30, 246], [CX - p.temple + 2, 280], [CX - p.cheek + 4, 380], [CX - p.jaw + 4, 452], [CX - p.jaw - 18, 452], [CX - p.cheek - 16, 400], [CX - p.cheek - 18, 290], [CX - p.temple - 14, 200], [CX - 50, 160]];
      addMass("hair", smooth(right), [CX - 110, 140, CX + 110, 460], (x, y) => [x > CX ? 0.25 : -0.25, y < 220 ? 0.3 : 1], 220, 50, front);
      back.push({ d: symmetric([[CX, 260], [CX + 100, 300], [CX + 104, 450], [CX, 470]], CX), fill: shade(base, -0.35) });
      break;
    }
  }
  return { front, back, clips };
}
