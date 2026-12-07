export * from "./catalog.ts";
export * from "./config.ts";
export * from "./compose.ts";
export * from "./animation.ts";
export * from "./raster.ts";
export { toSvgString } from "./svg.ts";
export { RASTER_MANIFEST } from "./raster-manifest.ts";
// explicit list instead of a wildcard type re-export (TS 5.0 syntax), which older Babel/Metro TypeScript transforms may reject (not verified)
export type { Anchors, Layer, LayerId, LinearGrad, Model, Paint, RadialGrad, Rig, Shape, Stop } from "./types.ts";
export * from "./contracts.ts";
export * from "./render-plan.ts";

import { HEAD_DROP, bodyScaleFor, headScaleFor } from "./compose.ts";
import type { Gender } from "./catalog.ts";

export type ViewId = "full" | "bust" | "face";

/**
 * Camera framings (SVG viewBox in engine units), derived from the rig so they follow
 * head/body scale per gender. Only front views exist: side views need dedicated assets.
 */
export function frame(view: ViewId, g: Gender): string {
  const hs = headScaleFor(g);
  const bs = bodyScaleFor(g);
  const head = (x: number, y: number): [number, number] => [500 + (x - 500) * hs, 452 + HEAD_DROP + (y - 452) * hs];
  const root = ([x, y]: [number, number]): [number, number] => [500 + (x - 500) * bs, 1938 + (y - 1938) * bs];
  const box = (a: [number, number], b: [number, number]) => `${a[0].toFixed(1)} ${a[1].toFixed(1)} ${(b[0] - a[0]).toFixed(1)} ${(b[1] - a[1]).toFixed(1)}`;
  if (view === "face") return box(root(head(340, 112)), root(head(660, 548)));
  if (view === "bust") return box(root([270, head(500, 100)[1]]), root([730, 820]));
  return "140 150 720 1830";
}

/** Static defaults (male framing) kept for consumers that don't know the gender. */
export const VIEWS: Record<ViewId, string> = { full: frame("full", "m"), bust: frame("bust", "m"), face: frame("face", "m") };
export * from "./evolution.ts";
export * from "./transitions.ts";
export * from "./asset-schema.ts";
export * from "./compat.ts";
export * from "./loading.ts";
export * from "./editor-model.ts";
export * from "./colour.ts";
export * from "./bust-canvas.ts";
