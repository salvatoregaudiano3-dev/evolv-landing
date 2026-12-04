import { hashString, mix, rng, shade, symmetric, type Pt } from "../geometry.ts";
import type { Shape } from "../types.ts";
import { rig, type BuildP } from "./body.ts";
import { H, type FaceP, type LipP } from "./head.ts";
import { BLACK, CX, WHITE, ellipse, glow, lin, qcurve } from "./util.ts";

/* ───────────── facial hair ───────────── */

export function beard(kind: string, p: FaceP, l: LipP, hair: string, detail = 1): { shapes: Shape[]; clips: Record<string, string> } {
  if (kind === "none") return { shapes: [], clips: {} };
  const col = mix(hair, "#1c130e", 0.15);
  const chin = H.chinY + p.chinY;
  const jawY = 410 + p.jawY;
  const y = H.mouthY;
  const shapes: Shape[] = [];
  const clips: Record<string, string> = {};
  const r = rng(hashString(kind + hair));

  const fullArea = (drop: number, k = 1): string =>
    symmetric(
      ([
        [CX, y - l.up - 11],
        [CX + l.w * 0.55, y - l.up - 10],
        [CX + l.w + 8, y - 4],
        [CX + p.cheek - 22, 366],
        [CX + p.temple - 2, 318],
        [CX + p.cheek + 1, 340],
        [CX + p.jaw + 3, jawY + 2],
        [CX + p.chin + 14, chin + drop * 0.6],
        [CX, chin + 4 + drop],
      ] as Pt[]).map(([x, yy]) => [CX + (x - CX) * k, 400 + (yy - 400) * k] as Pt),
      CX,
    );
  const mustache = symmetric(
    [
      [CX, y - l.up - 12],
      [CX + l.w * 0.6, y - l.up - 10],
      [CX + l.w + 6, y - 1],
      [CX + l.w + 2, y + 2],
      [CX + l.w * 0.5, y - l.up - 1],
      [CX, y - l.up - 2],
    ],
    CX,
  );
  const goatee = symmetric(
    [
      [CX, y + l.low + 1],
      [CX + l.w * 0.55, y + l.low - 2],
      [CX + l.w * 0.6, chin - 6],
      [CX + p.chin, chin + 2],
      [CX, chin + 8],
    ],
    CX,
  );

  const texture = (clip: string, area: [number, number, number, number], n: number, len: number) => {
    for (let i = 0; i < Math.max(1, Math.round(n * detail)); i++) {
      const x = area[0] + r() * (area[2] - area[0]);
      const yy = area[1] + r() * (area[3] - area[1]);
      const dir = (x - CX) / 120;
      shapes.push({ d: qcurve([x, yy], [x + dir * len * 0.5, yy + len * 0.5], [x + dir * len, yy + len]), stroke: r() < 0.3 ? shade(col, 0.3) : shade(col, -0.3), sw: 0.8 + r() * 0.6, op: 0.55, clip });
    }
  };

  if (kind === "stubble") {
    // shadow-like stubble: stacked insets fake a soft edge, cool-tinted, then fine grain
    clips.beard = fullArea(0);
    const tone = mix(col, "#3a4250", 0.35);
    for (const [k, op] of [[1.02, 0.07], [0.98, 0.08], [0.93, 0.09], [0.86, 0.08]] as const) shapes.push({ d: fullArea(0, k), fill: tone, op });
    for (let i = 0; i < Math.round(520 * detail); i++) {
      const x = CX - p.cheek + r() * p.cheek * 2;
      const yy = 330 + r() * (chin - 326);
      shapes.push({ d: ellipse(x, yy, 0.45, 0.45), fill: col, op: 0.3, clip: "beard" });
    }
  } else if (kind === "short" || kind === "full") {
    const d = fullArea(kind === "full" ? 26 : 8);
    clips.beard = d;
    shapes.push({ d, fill: col, op: kind === "full" ? 1 : 0.85 });
    shapes.push({ d, fill: lin(CX - 80, 0, CX + 80, 0, [[0, WHITE, 0.08], [0.5, WHITE, 0], [1, BLACK, 0.35]]) });
    shapes.push({ d, fill: lin(0, 340, 0, chin + 30, [[0, BLACK, 0], [1, BLACK, 0.3]]) });
    texture("beard", [CX - p.cheek, 330, CX + p.cheek, chin + 26], kind === "full" ? 380 : 220, kind === "full" ? 12 : 6);
    // keep the lips readable: soft opening
    shapes.push(glow(CX, y + 2, l.w + 2, l.low + 2, BLACK, 0.0));
  }
  if (kind === "mustache" || kind === "goatee" || kind === "short" || kind === "full") {
    clips.mustache = mustache;
    shapes.push({ d: mustache, fill: col });
    shapes.push({ d: mustache, fill: lin(CX - 30, 0, CX + 30, 0, [[0, WHITE, 0.1], [1, BLACK, 0.3]]) });
    texture("mustache", [CX - l.w - 6, y - l.up - 12, CX + l.w + 6, y], 70, 5);
  }
  if (kind === "goatee") {
    clips.goatee = goatee;
    shapes.push({ d: goatee, fill: col });
    shapes.push({ d: goatee, fill: lin(0, y, 0, chin + 8, [[0, WHITE, 0.06], [1, BLACK, 0.3]]) });
    texture("goatee", [CX - l.w, y + l.low - 2, CX + l.w, chin + 8], 90, 6);
  }
  return { shapes, clips };
}

/* ───────────── accessories ───────────── */

export function bodyAccessories(list: string[], b: BuildP, female: boolean, topKind: string): Shape[] {
  const out: Shape[] = [];
  if (list.includes("watch")) {
    const [wx] = rig(b, female).arm(-1).wrist;
    const w = b.forearm * 0.66 + (topKind === "hoodie" ? 9 : 3);
    const y = topKind === "hoodie" || topKind === "longsleeve" ? 1086 : 1068;
    out.push({ d: `M${wx - w} ${y - 9} L${wx + w} ${y - 11} L${wx + w} ${y + 9} L${wx - w} ${y + 11} Z`, fill: "#101012" });
    out.push({ d: ellipse(wx - 2, y, 9, 11), fill: lin(wx - 10, 0, wx + 8, 0, [[0, "#3b3c42", 1], [1, "#0d0d0f", 1]]) });
    out.push({ d: ellipse(wx - 2, y, 6.6, 8.4), fill: "#08080a" });
    out.push({ d: ellipse(wx - 4, y - 3, 2.5, 2), fill: WHITE, op: 0.25 });
    out.push({ d: qcurve([wx - 5, y + 2], [wx - 2, y - 1], [wx + 2, y + 1]), stroke: "#c8a27a", sw: 1, op: 0.8 });
  }
  if (list.includes("chain")) {
    const yb = topKind === "tank" ? (female ? 600 : 590) : 572;
    out.push({ d: qcurve([CX - b.neck - 8, 528], [CX, yb + 24], [CX + b.neck + 8, 528]), stroke: "#d6c7a8", sw: 2.4 });
    out.push({ d: qcurve([CX - b.neck - 8, 528], [CX, yb + 24], [CX + b.neck + 8, 528]), stroke: "#6e5a3a", sw: 0.8, op: 0.7 });
    out.push(glow(CX - 12, yb + 6, 8, 3, WHITE, 0.5));
  }
  return out;
}

export function headAccessories(list: string[], p: FaceP, hairStyle: string): Shape[] {
  const out: Shape[] = [];
  if (list.includes("earrings")) {
    for (const s of [-1, 1]) {
      const x = CX + s * (p.cheek + 8);
      out.push({ d: ellipse(x, 352, 3.2, 3.2), fill: lin(x - 3, 0, x + 3, 0, [[0, "#f4ead2", 1], [1, "#a88f62", 1]]) });
    }
  }
  if (list.includes("glasses")) {
    for (const s of [-1, 1] as const) {
      const cx = CX + s * H.eyeDX;
      const lens = symmetricLens(cx);
      out.push({ d: lens, fill: "#a9b6c8", op: 0.1 });
      out.push({ d: lens, stroke: "#0c0c0e", sw: 4 });
      out.push({ d: qcurve([cx - 14, 306], [cx - 4, 302], [cx + 6, 306]), stroke: WHITE, sw: 1.4, op: 0.35 });
      out.push({ d: `M${cx + s * 25} ${310} L${CX + s * (p.temple + 4)} ${306}`, stroke: "#0c0c0e", sw: 3.4 });
    }
    out.push({ d: qcurve([CX - 9, 312], [CX, 306], [CX + 9, 312]), stroke: "#0c0c0e", sw: 3.2 });
  }
  if (list.includes("headphones")) {
    const top = hairStyle === "bun" ? 108 : hairStyle === "curls" ? 132 : 150;
    out.push({ d: `M${CX - p.cheek - 12} 318 C${CX - p.cheek - 22} ${top - 20} ${CX + p.cheek + 22} ${top - 20} ${CX + p.cheek + 12} 318`, stroke: "#121214", sw: 9 });
    out.push({ d: `M${CX - p.cheek - 12} 318 C${CX - p.cheek - 22} ${top - 20} ${CX + p.cheek + 22} ${top - 20} ${CX + p.cheek + 12} 318`, stroke: "#5c5d63", sw: 1.4, op: 0.6 });
    for (const s of [-1, 1]) {
      const x = CX + s * (p.cheek + 12);
      out.push({ d: ellipse(x, 336, 17, 30), fill: lin(x - 17, 0, x + 17, 0, [[0, "#2c2d31", 1], [1, "#0b0b0d", 1]]) });
      out.push({ d: ellipse(x - 4, 326, 5, 10), fill: WHITE, op: 0.08 });
    }
  }
  return out;
}

function symmetricLens(cx: number): string {
  const pts: Pt[] = [
    [cx - 24, 304],
    [cx + 24, 302],
    [cx + 23, 322],
    [cx + 10, 334],
    [cx - 12, 334],
    [cx - 23, 322],
  ];
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i % pts.length];
    d += ` Q${a[0]} ${a[1]} ${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2}`;
  }
  return d + " Z";
}
