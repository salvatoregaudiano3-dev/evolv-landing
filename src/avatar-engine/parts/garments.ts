import { limb, mix, shade, smooth, symmetric, type Pt } from "../geometry.ts";
import type { Shape } from "../types.ts";
import { rig, shoulderLine, type BuildP } from "./body.ts";
import { BLACK, CX, WHITE, ellipse, glow, lin, qcurve } from "./util.ts";

/** Fabric shading for any tint: lit edge (key light, left), deep core, cool rim on the right. */
function fabric(x0: number, x1: number, c: string): Shape["fill"] {
  const lift = c === "#141416" || shade(c, 0) === c ? 0.16 : 0.1;
  return lin(x0, 0, x1, 0, [
    [0, mix(c, "#5a5a62", lift + 0.06), 1],
    [0.3, mix(c, "#3a3a40", lift * 0.6), 1],
    [0.7, shade(c, -0.25), 1],
    [0.94, shade(c, -0.4), 1],
    [1, mix(shade(c, -0.2), "#7d8aa8", 0.18), 1],
  ]);
}

const fold = (a: Pt, c: Pt, b: Pt, op = 0.5, sw = 2.2): Shape => ({ d: qcurve(a, c, b), stroke: "#000000", sw, op });
const crease = (a: Pt, c: Pt, b: Pt, op = 0.08, sw = 1.6): Shape => ({ d: qcurve(a, c, b), stroke: "#ffffff", sw, op });

function sleeve(b: BuildP, female: boolean, s: 1 | -1, toIndex: number, extra: number, endY?: number): string {
  const a = rig(b, female).arm(s);
  const spine = a.spine.slice(0, toIndex + 1);
  const widths = a.widths.slice(0, toIndex + 1).map((w) => w + extra);
  if (endY !== undefined) {
    const p0 = spine[spine.length - 2];
    const p1 = spine[spine.length - 1];
    const t = (endY - p0[1]) / (p1[1] - p0[1]);
    spine[spine.length - 1] = [p0[0] + (p1[0] - p0[0]) * t, endY];
  }
  spine[0] = [spine[0][0] - s * 4, spine[0][1] - 10];
  widths[0] += 4;
  return limb(spine, widths, true, false);
}

export function top(kind: string, b: BuildP, c: string, female: boolean): Shape[] {
  const out: Shape[] = [];
  const x0 = CX - b.shoulder - 30;
  const x1 = CX + b.shoulder + 30;
  const loose = kind === "hoodie" ? 14 : kind === "tank" ? 4 : kind === "longsleeve" ? 4 : 8;
  const hem = kind === "hoodie" ? 1040 : 1020;

  // sleeves first (under the body panel at the shoulder seam)
  if (kind !== "tank") {
    for (const s of [-1, 1] as const) {
      const long = kind === "hoodie" || kind === "longsleeve";
      const d = long ? sleeve(b, female, s, 4, kind === "hoodie" ? 9 : 3, 1066) : sleeve(b, female, s, 1, female ? 2 : 4, 770);
      out.push({ d, fill: fabric(CX + s * (b.shoulder - 40) - 30, CX + s * (b.shoulder + 30) + 30, c) });
      const a = rig(b, female).arm(s);
      if (long) {
        out.push(fold([a.spine[1][0] - s * 8, 760], [a.spine[2][0] + s * 6, 820], [a.spine[2][0] - s * 6, 880], 0.45));
        out.push(fold([a.spine[3][0] - s * 10, 990], [a.spine[3][0] + s * 4, 1010], [a.spine[3][0] + s * 12, 1000], 0.4));
        out.push(crease([a.spine[2][0] - s * 12, 900], [a.spine[3][0] - s * 6, 940], [a.spine[3][0] - s * 8, 980]));
        if (kind === "hoodie") out.push({ d: limb([[a.spine[4][0], 1040], [a.spine[4][0] + s * 1, 1072]], [b.forearm * 0.66 + 7, b.forearm * 0.66 + 6], true, true), fill: shade(c, -0.12) });
      } else {
        out.push({ d: qcurve([a.spine[1][0] - s * (b.arm + 8), 762], [a.spine[1][0], 772], [a.spine[1][0] + s * (b.arm + 8), 760]), stroke: mix(c, "#ffffff", 0.08), sw: 2, op: 0.5 });
        out.push(fold([a.spine[0][0] - s * 10, 650], [a.spine[0][0] - s * 2, 700], [a.spine[1][0] - s * 14, 740], 0.35));
      }
    }
  }

  // body panel
  const g = loose;
  let half: Pt[];
  if (kind === "tank") {
    half = [
      [CX, female ? 612 : 600],
      [CX + b.neck * 0.9, female ? 590 : 578],
      [CX + b.neck + 8, 540],
      [CX + b.neck + (female ? 22 : 30), 542],
      [CX + b.chest - (female ? 10 : 4), 672],
      [CX + b.chest + 2, 720],
      [CX + (b.chest + b.waist) / 2 + 4 + (female ? -4 : 0), 790],
      [CX + b.waist + g, 880],
      [CX + b.hip + g, 985],
      [CX + b.hip + g, hem],
      [CX, hem + 6],
    ];
  } else {
    half = [
      [CX, kind === "hoodie" ? 552 : 548],
      [CX + b.neck * 0.75, 542],
      ...shoulderLine(b, g * 0.6),
      [CX + b.chest + g, 700],
      [CX + (b.chest + b.waist) / 2 + g, 790],
      [CX + Math.max(b.waist, b.chest - 14) + g, 880],
      [CX + b.hip + g, 985],
      [CX + b.hip + g + 1, hem - 6],
      [CX + b.hip + g - 2, hem],
      [CX, hem + 4],
    ];
  }
  const body = symmetric(half, CX);
  out.push({ d: body, fill: fabric(x0, x1, c) });
  out.push({ d: body, fill: lin(0, 540, 0, hem, [[0, WHITE, 0.05], [0.2, WHITE, 0], [1, BLACK, 0.18]]) });

  // chest form + folds (tint-neutral)
  if (female) {
    // soft bust volume: light on top, gentle under-shadow, no hard lines
    out.push(glow(CX - 40, 662, 40, 26, WHITE, 0.06));
    out.push(glow(CX + 40, 666, 40, 26, WHITE, 0.03));
    out.push(glow(CX - 38, 712, 44, 9, BLACK, 0.16));
    out.push(glow(CX + 38, 712, 44, 9, BLACK, 0.2));
  } else {
    out.push(glow(CX - 40, 640, 46, 30, WHITE, 0.05 + b.mass * 0.04));
    out.push(fold([CX - b.chest + 26, 690 + b.mass * 6], [CX - 30, 700 + b.mass * 6], [CX - 4, 680], 0.22 + b.mass * 0.15, 1.6));
  }
  out.push(fold([CX + b.chest - 6, 700], [CX + b.chest - 30, 760], [CX + b.waist - 4, 850], 0.55));
  out.push(fold([CX - b.waist + 10, 930], [CX - 20, 952], [CX + 30, 940], 0.35, 1.8));
  out.push(fold([CX + b.hip - 4, 960], [CX + b.hip - 30, 990], [CX + b.hip - 50, 1012], 0.4, 1.8));
  out.push(crease([CX - b.chest - 4, 710], [CX - b.chest + 14, 790], [CX - b.waist, 870], 0.1, 2));
  out.push({ d: qcurve([CX - b.hip - g + 4, hem - 2], [CX, hem + 8], [CX + b.hip + g - 4, hem - 2]), stroke: "#000000", sw: 2, op: 0.4 });

  // necklines and details
  if (kind === "tee" || kind === "longsleeve") {
    out.push({ d: qcurve([CX - b.neck - 12, 527], [CX, 566], [CX + b.neck + 12, 527]), stroke: mix(c, "#ffffff", 0.1), sw: 6, op: 0.55 });
    out.push({ d: qcurve([CX - b.neck - 12, 527], [CX, 566], [CX + b.neck + 12, 527]), stroke: "#000000", sw: 1.4, op: 0.5 });
  }
  if (kind === "tank") {
    out.push({ d: qcurve([CX - b.neck - 8, 540], [CX, female ? 640 : 626], [CX + b.neck + 8, 540]), stroke: mix(c, "#ffffff", 0.1), sw: 3, op: 0.5 });
    for (const s of [-1, 1]) out.push({ d: qcurve([CX + s * (b.neck + 28), 543], [CX + s * (b.chest - 12), 600], [CX + s * (b.chest - 2), 680]), stroke: mix(c, "#ffffff", 0.1), sw: 3, op: 0.45 });
  }
  if (kind === "hoodie") {
    // hood collar around the neck
    for (const s of [-1, 1] as const) {
      const hood = smooth([
        [CX + s * (b.neck - 2), 470],
        [CX + s * (b.neck + 22), 470],
        [CX + s * (b.neck + 52), 528],
        [CX + s * (b.neck + 40), 556],
        [CX + s * 8, 566],
        [CX + s * (b.neck + 8), 520],
      ]);
      out.push({ d: hood, fill: fabric(CX - 90, CX + 90, shade(c, -0.05)) });
      out.push({ d: qcurve([CX + s * (b.neck + 2), 478], [CX + s * (b.neck + 30), 500], [CX + s * 10, 560]), stroke: "#000000", sw: 2, op: 0.45 });
    }
    out.push({ d: `M${CX} 556 L${CX} ${hem}`, stroke: "#000000", sw: 3, op: 0.6 });
    out.push({ d: `M${CX - 1.5} 556 L${CX - 1.5} ${hem}`, stroke: "#9a9aa2", sw: 0.8, op: 0.5 });
    out.push({ d: ellipse(CX + 2, 612, 3.2, 9), fill: "#9fa0a6" });
    for (const s of [-1, 1]) {
      out.push({ d: qcurve([CX + s * 14, 560], [CX + s * 18, 610], [CX + s * 16, 660]), stroke: mix(c, "#d8d4cc", 0.35), sw: 2.4 });
      out.push({ d: ellipse(CX + s * 16, 666, 2.4, 6), fill: "#b9b6ae" });
      out.push(fold([CX + s * (b.waist - 6), 900], [CX + s * (b.waist - 26), 950], [CX + s * (b.waist - 30), 1000], 0.45));
    }
  }

  return out;
}

export function bottom(kind: string, b: BuildP, c: string, female: boolean): Shape[] {
  const out: Shape[] = [];
  const r = rig(b, female);
  const add = kind === "leggings" ? 3 : kind === "shorts" ? 16 : 13;
  const waistY = kind === "leggings" ? 950 : 975;
  for (const s of [-1, 1] as const) {
    const l = r.leg(s);
    let spine = l.spine.map((p) => [...p] as Pt);
    let widths = l.widths.map((w, i) => w + add - (i === 4 && kind === "joggers" ? 2 : 0));
    if (kind === "shorts") {
      spine = [spine[0], spine[1], [spine[1][0] + s * 1, 1262]];
      widths = [widths[0], widths[1] + 2, widths[1] + 3];
    }
    if (kind === "joggers") {
      spine[4] = [spine[4][0], 1846];
    }
    spine[0] = [spine[0][0], spine[0][1] - 40];
    const x = l.spine[0][0];
    out.push({ d: limb(spine, widths, true, kind === "shorts" ? false : true), fill: fabric(x - 60, x + 60, c) });
    if (kind === "joggers") {
      out.push({ d: limb([[l.ankle[0], 1800], [l.ankle[0], 1846]], [b.calf * 0.5 + 8, b.calf * 0.5 + 6], true, true), fill: shade(c, -0.1) });
      out.push(fold([x - s * 14, 1420], [x + s * 6, 1450], [x + s * 26, 1436], 0.45));
      out.push(fold([x - s * 18, 1730], [x, 1760], [x + s * 20, 1748], 0.45));
      out.push(fold([x - s * 18, 1770], [x + s * 2, 1792], [x + s * 22, 1780], 0.4));
      out.push(crease([x - s * 22, 1100], [x - s * 26, 1300], [x - s * 18, 1500], 0.08, 2.4));
    }
    if (kind === "leggings") {
      out.push(crease([x - s * 18, 1080], [x - s * 24, 1290], [x - s * 10, 1470], 0.12, 3));
      out.push(crease([x - s * 8, 1560], [x - s * 14, 1640], [x - s * 6, 1760], 0.1, 2.4));
    }
    if (kind === "shorts") {
      out.push({ d: qcurve([x - (b.thigh + add), 1254], [x, 1268], [x + (b.thigh + add), 1254]), stroke: "#000000", sw: 2, op: 0.5 });
      out.push(fold([x + s * 20, 1150], [x + s * 4, 1200], [x - s * 10, 1230], 0.35));
    }
  }
  const pelvis = symmetric(
    [
      [CX, waistY - 4],
      [CX + b.hip + add - 2, waistY],
      [CX + b.hip + add + 2, 1040],
      [CX + b.hip * 0.5 + 10, 1100],
      [CX, 1090],
    ],
    CX,
  );
  out.push({ d: pelvis, fill: fabric(CX - b.hip - 30, CX + b.hip + 30, c) });
  out.push({ d: qcurve([CX - 4, 1050], [CX - 2, 1078], [CX - 10, 1094]), stroke: "#000000", sw: 2, op: 0.5 });
  // waistband
  const wb = symmetric([[CX, waistY - 6], [CX + b.hip + add, waistY - 2], [CX + b.hip + add + 1, waistY + 24], [CX, waistY + 22]], CX);
  out.push({ d: wb, fill: shade(c, -0.08) });
  out.push({ d: qcurve([CX - b.hip - add, waistY + 24], [CX, waistY + 30], [CX + b.hip + add, waistY + 24]), stroke: "#000000", sw: 1.6, op: 0.5 });
  if (kind !== "leggings") for (const s of [-1, 1]) out.push(fold([CX + s * (b.hip - 10), waistY + 30], [CX + s * (b.hip - 4), waistY + 60], [CX + s * (b.hip + 6), waistY + 90], 0.45, 1.8));
  return out;
}

export function shoes(kind: string, b: BuildP, c: string, female: boolean): Shape[] {
  const out: Shape[] = [];
  const r = rig(b, female);
  const sole = kind === "minimal" ? "#E9E4DA" : kind === "high" ? "#E4DFD4" : "#ECE7DD";
  for (const s of [-1, 1] as const) {
    const [ax] = r.leg(s).ankle;
    const x = ax + s * 6;
    const w = female ? 36 : 41;
    const topY = kind === "high" ? 1786 : 1838;
    const upper = smooth([
      [x - w * 0.62, topY],
      [x + w * 0.62, topY],
      [x + w * 0.9, 1880],
      [x + w, 1916],
      [x + w * 0.96, 1928],
      [x - w * 0.96, 1928],
      [x - w, 1916],
      [x - w * 0.9, 1880],
    ]);
    out.push({ d: upper, fill: fabric(x - w, x + w, c) });
    // midsole
    const soleH = kind === "trainers" ? 16 : kind === "high" ? 12 : 9;
    out.push({ d: smooth([[x - w - 1, 1928 - soleH], [x + w + 1, 1928 - soleH], [x + w + 3, 1934], [x + w, 1940], [x - w, 1940], [x - w - 3, 1934]]), fill: lin(0, 1920 - soleH, 0, 1940, [[0, sole, 1], [1, shade(sole, -0.25), 1]]) });
    // toe cap highlight + laces
    out.push(glow(x - 6, 1904, w * 0.55, 10, WHITE, 0.1));
    const lacesFrom = kind === "high" ? 1796 : 1846;
    for (let i = 0; i < (kind === "high" ? 6 : 3); i++) {
      const y = lacesFrom + i * 11;
      out.push({ d: qcurve([x - 9, y], [x, y + 3], [x + 9, y]), stroke: mix(c, "#dcd7ce", 0.55), sw: 1.8, op: 0.75 });
    }
    out.push({ d: `M${x - w * 0.58} ${topY + 2} Q${x} ${topY + 10} ${x + w * 0.58} ${topY + 2}`, stroke: "#000000", sw: 2, op: 0.5 });
    if (kind === "trainers") out.push({ d: qcurve([x - w * 0.9, 1898], [x - w * 0.3, 1886], [x + w * 0.2, 1908]), stroke: mix(c, "#ffffff", 0.2), sw: 2.2, op: 0.5 });
  }
  return out;
}
