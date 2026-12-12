/**
 * Wide bust canvas (1536 × 1536) and smart cropping. Pure data + maths: no DOM, no Node API, no I/O, so the same
 * code runs in the browser, in Node (pipeline checks, benchmarks) and in React Native (Hermes).
 *
 * The bust canvas grows from 1024 × 1536 to 1536 × 1536 with 256 px of padding on each side: the head keeps its pixel
 * size and its pixels, so everything that lives in bust space (masters, anchors, parts, heads, eyes-closed overlays,
 * derived colour layers, bust bodies) moves by +256 px in x. The full-body view keeps 1024 × 2048: only the head
 * affines of its bodies change (they map bust px, which moved). The face view is the central 1024 × 1536 crop of
 * the bust (raster.ts rasterViewCrop), not a third canvas.
 *
 * Manifests declare the wide canvas per view (`canvas`, `origin`): a legacy manifest (1024 × 1536, no origin) is
 * read exactly as before. `widenRasterManifest` migrates a legacy manifest to the wide canvas without touching a
 * single file: every box moves, the files stay the same (with `cropBases`, the old full-canvas bases become a
 * cropped layer at [256, 0, 1024, 1536]). New wide art is published by the pipeline (build_parts.py) directly on
 * the wide canvas with its bases cropped to their content (`box` of the view).
 */
import type { Affine, Box, Pt, RasterGenderData, RasterManifest } from "./raster.ts";

/** Legacy bust canvas = the head space every head layer is drawn in. */
export const HEAD_SPACE = { w: 1024, h: 1536 } as const;
/** Wide bust canvas (product decision, Dec 2026). */
export const WIDE_BUST_CANVAS = { w: 1536, h: 1536 } as const;
/** Head space on the wide bust canvas: x 256–1280. 256 is on the 4 px grid and gives 192 md px. */
export const WIDE_BUST_ORIGIN: Pt = [256, 0];
/**
 * Chest line of the V6 wide busts (canvas px): alpha is 0 below it (3 px ramp). The pipeline writes it as the bust
 * view's `chestY`; rasterFrame("bust") then ends the frame there. Manifests without `chestY` keep today's framing.
 */
export const BUST_CHEST_Y = 1300;

/** Grid of crop boxes: 4 canvas px = 3 md px, so the md crop (box × 0.75) is integral. */
export const CROP_ALIGN = 4;

/** Head-space origin of a bust canvas: the declared one, else centred on the 4 px grid (legacy: [0, 0]). */
export function headSpaceOrigin(canvas: { w: number; h: number }, declared?: readonly number[]): Pt {
  if (declared) return [declared[0], declared[1]];
  return [Math.round((canvas.w - Math.min(canvas.w, HEAD_SPACE.w)) / 2 / CROP_ALIGN) * CROP_ALIGN, 0];
}

export const shiftPt = (p: readonly number[], dx: number, dy: number): Pt => [p[0] + dx, p[1] + dy];
export const shiftBox = (b: readonly number[], dx: number, dy: number): Box => [b[0] + dx, b[1] + dy, b[2], b[3]];

/**
 * A head affine (bust px → view px) after the bust canvas moved by (dx, dy): T · S⁻¹ (S = translate(dx, dy)).
 * Full view: e −= a·dx + c·dy, f −= b·dx + d·dy. When the target view is the bust itself, pass `alsoTarget`: S · T · S⁻¹.
 */
export function shiftAffine(t: readonly number[], dx: number, dy: number, alsoTarget = false): Affine {
  const [a, b, c, d, e, f] = t;
  const e1 = e - a * dx - c * dy + (alsoTarget ? dx : 0);
  const f1 = f - b * dx - d * dy + (alsoTarget ? dy : 0);
  return [a, b, c, d, e1, f1];
}

/**
 * Tight crop box of an image's opaque content (smart cropping of transparent layers). `alpha(x, y)` reads the
 * alpha of pixel (x, y) on a `w × h` canvas (> 0 = content). The box is grown by `pad` px (default 0; the pipeline
 * uses 12 so the md resampling taps stay inside), snapped OUTWARD to the `align` grid (default 4: × 0.75 stays
 * integral) and clamped to the canvas. Fully transparent → null (the layer can be dropped).
 * O(w·h) once per published file, at build time; never per frame.
 */
export function contentBox(alpha: (x: number, y: number) => number, w: number, h: number, opts: { pad?: number; align?: number } = {}): Box | null {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (alpha(x, y) > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return alignBox([x0, y0, x1 + 1, y1 + 1], { w, h }, opts);
}

/** A content rectangle [x0, y0, x1, y1) (exclusive ends) → crop box [x, y, w, h], padded, snapped outward to the grid, clamped. */
export function alignBox(r: readonly number[], canvas: { w: number; h: number }, opts: { pad?: number; align?: number } = {}): Box {
  const pad = opts.pad ?? 0;
  const g = opts.align ?? CROP_ALIGN;
  const x0 = Math.max(0, Math.floor((r[0] - pad) / g) * g);
  const y0 = Math.max(0, Math.floor((r[1] - pad) / g) * g);
  const x1 = Math.min(canvas.w, Math.ceil((r[2] + pad) / g) * g);
  const y1 = Math.min(canvas.h, Math.ceil((r[3] + pad) / g) * g);
  return [x0, y0, x1 - x0, y1 - y0];
}

/** Contentbox over an RGBA buffer (row-major, 4 bytes per pixel), e.g. a decoded PNG/WebP in a Node check. */
export const contentBoxRGBA = (rgba: ArrayLike<number>, w: number, h: number, opts?: { pad?: number; align?: number }): Box | null =>
  contentBox((x, y) => rgba[(y * w + x) * 4 + 3], w, h, opts);

/** Decoded RGBA bytes of a box at a linear tier scale (md = 0.75): what the cropped file costs once decoded. */
export const boxDecodedBytes = (box: readonly number[], scale = 1): number => Math.round(box[2] * scale) * Math.round(box[3] * scale) * 4;

/** True when a box is on the crop grid (so its md crop is box × 0.75 exactly). */
export const onCropGrid = (box: readonly number[], align = CROP_ALIGN, mdScale = 0.75): boolean =>
  box.every((v) => v % align === 0 && Number.isInteger(v * mdScale));

type Parts = RasterManifest["parts"];
type Blinks = NonNullable<RasterManifest["blinks"]>;

function widenParts(parts: Parts, dx: number, dy: number, legacyFull: Box | undefined): Parts {
  return parts.map((p) => {
    if ((p.view ?? "bust") !== "bust") return { ...p };
    const out = { ...p, box: shiftBox(p.box, dx, dy) };
    // a replacement base without baseBox covered the whole legacy canvas: say where it now is
    if (p.base) out.baseBox = p.baseBox ? shiftBox(p.baseBox, dx, dy) : legacyFull;
    return out;
  });
}
const widenBlinks = (bl: Blinks, dx: number, dy: number): Blinks => bl.map((b) => (b.view === "bust" ? { ...b, box: shiftBox(b.box, dx, dy) } : { ...b }));

export type WidenOptions = {
  /** new bust canvas (default 1536 × 1536) */
  canvas?: { w: number; h: number };
  /** head-space origin on it (default [256, 0]) */
  origin?: Pt;
  /**
   * true (default): the legacy full-canvas bases become cropped layers at their old box, shifted (the same files,
   * no padding decoded). false: model of a padded re-export (bases decoded at the whole wide canvas): benchmarks only.
   */
  cropBases?: boolean;
};

/**
 * A legacy (1024 × 1536 bust) manifest moved onto the wide bust canvas. Pure, deterministic, never touches a file
 * URL or hash. Throws on a manifest that is already wide (a second shift would misplace everything).
 */
export function widenRasterManifest(manifest: RasterManifest, opts: WidenOptions = {}): RasterManifest {
  const canvas = opts.canvas ?? WIDE_BUST_CANVAS;
  const [dx, dy] = opts.origin ?? WIDE_BUST_ORIGIN;
  const crop = opts.cropBases ?? true;
  const m = JSON.parse(JSON.stringify(manifest)) as RasterManifest;
  for (const [g, mm] of Object.entries(m.masters)) {
    const bust = mm.views.bust;
    if (!bust) throw new Error(`widen: no bust view for ${g}`);
    if (bust.origin || bust.canvas[0] !== HEAD_SPACE.w || bust.canvas[1] !== HEAD_SPACE.h) throw new Error(`widen: ${g} bust is not a legacy ${HEAD_SPACE.w}×${HEAD_SPACE.h} canvas`);
  }
  const legacyFull: Box = [dx, dy, HEAD_SPACE.w, HEAD_SPACE.h];
  const mdScale = m.tiers.md[0] / m.tiers.full[0];
  m.tiers = { full: [canvas.w, canvas.h], md: [Math.round(canvas.w * mdScale), Math.round(canvas.h * mdScale)] };
  for (const mm of Object.values(m.masters)) {
    for (const [name, v] of Object.entries(mm.views)) {
      if (name === "bust") {
        const oldBox = v.box ?? [0, 0, HEAD_SPACE.w, HEAD_SPACE.h];
        v.canvas = [canvas.w, canvas.h];
        v.origin = [dx, dy];
        v.anchors = Object.fromEntries(Object.entries(v.anchors).map(([k, p]) => [k, shiftPt(p, dx, dy)]));
        if (v.chestY !== undefined) v.chestY += dy;
        if (crop) v.box = shiftBox(oldBox, dx, dy);
        else delete v.box;
        for (const b of Object.values(v.bodies ?? {})) {
          b.box = shiftBox(b.box, dx, dy);
          b.anchors = Object.fromEntries(Object.entries(b.anchors).map(([k, p]) => [k, shiftPt(p, dx, dy)]));
          b.head = shiftAffine(b.head, dx, dy, true);
        }
      } else {
        // other views keep their canvas; their bodies' head affines read bust px, which moved
        for (const b of Object.values(v.bodies ?? {})) b.head = shiftAffine(b.head, dx, dy, false);
      }
    }
    for (const h of Object.values(mm.heads ?? {})) {
      h.box = shiftBox(h.box, dx, dy);
      h.anchors = Object.fromEntries(Object.entries(h.anchors).map(([k, p]) => [k, shiftPt(p, dx, dy)]));
    }
  }
  m.parts = widenParts(m.parts, dx, dy, crop ? legacyFull : undefined);
  if (m.blinks) m.blinks = widenBlinks(m.blinks, dx, dy);
  if (m.derived) m.derived = m.derived.map((d) => (d.view === "bust" ? { ...d, box: shiftBox(d.box, dx, dy) } : { ...d }));
  return m;
}

/** One gender's split data file moved onto the wide bust canvas (same rule as widenRasterManifest). */
export function widenGenderData(data: RasterGenderData, opts: WidenOptions = {}): RasterGenderData {
  const [dx, dy] = opts.origin ?? WIDE_BUST_ORIGIN;
  const crop = opts.cropBases ?? true;
  return { ...(JSON.parse(JSON.stringify(data)) as RasterGenderData), parts: widenParts(data.parts, dx, dy, crop ? [dx, dy, HEAD_SPACE.w, HEAD_SPACE.h] : undefined), ...(data.blinks ? { blinks: widenBlinks(data.blinks, dx, dy) } : {}) };
}
