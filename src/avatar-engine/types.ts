/** Render-agnostic draw model produced by the engine (consumed by SVG today, Skia tomorrow). */

export type Stop = [offset: number, color: string, opacity: number];
export type LinearGrad = { t: "lin"; x1: number; y1: number; x2: number; y2: number; stops: Stop[] };
/** sy squashes the radial gradient vertically around (cx, cy) for elliptical falloff. */
export type RadialGrad = { t: "rad"; cx: number; cy: number; r: number; sy?: number; stops: Stop[] };
export type Paint = string | LinearGrad | RadialGrad;

export type Shape = {
  d: string;
  fill?: Paint;
  stroke?: Paint;
  sw?: number;
  op?: number;
  /** id of a clip path registered in Model.clips */
  clip?: string;
  /** stroke caps/joins default to round */
};

/**
 * Rigs = animation attachment points. Layers stay in global z-order; the renderer applies the
 * rig's transform to each layer, so e.g. back hair (under the body) still moves with the head.
 */
export type Rig = "root" | "upper" | "head" | "lidL" | "lidR";

export type LayerId =
  | "shadow"
  | "hairBack"
  | "legs"
  | "shoes"
  | "bottom"
  | "torso"
  | "arms"
  | "top"
  | "bodyAcc"
  | "ears"
  | "head"
  | "eyes"
  | "lidL"
  | "lidR"
  | "brows"
  | "nose"
  | "lips"
  | "beard"
  | "hairFront"
  | "headAcc";

export type Layer = { id: LayerId; rig: Rig; shapes: Shape[] };

export type Anchors = {
  neck: [number, number]; // head pivot
  waist: [number, number]; // breathing pivot
  lidL: [number, number]; // upper-lid pivot (blink)
  lidR: [number, number];
  ground: [number, number];
  face: [number, number]; // face-view centre
};

export type Model = {
  layers: Layer[];
  clips: Record<string, string>;
  anchors: Anchors;
  /** uniform scale of the whole figure (female base is 0.94) around anchors.ground */
  scale: number;
  /** extra scale of the head rig around anchors.neck */
  headScale: number;
  /** head rig offset (engine units) applied before rotation: seats the head on the neck */
  headDrop: number;
};
