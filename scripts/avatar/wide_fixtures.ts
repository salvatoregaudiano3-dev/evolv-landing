/**
 * SYNTHETIC fixtures for the wide bust canvas (tests/avatar-bust1536.test.ts, scripts/avatar/bench_memory.ts). Paths
 * under /avatar/raster/synthetic-wide/ have no file behind them: geometry and budgets only, never art, never shipped.
 */
import * as E from "../../src/avatar-engine/index.ts";
import type { Affine, RasterManifest } from "../../src/avatar-engine/index.ts";

const LEGACY = E.RASTER_MANIFEST;

const SYN = "/avatar/raster/synthetic-wide";
/** Shipped legacy manifest + SYNTHETIC V5 male data (head p01~warm, medium bust and full bodies, hair part, blink). */
export function v5Legacy(): RasterManifest {
  const m = JSON.parse(JSON.stringify(LEGACY)) as RasterManifest;
  const M = m.masters.m;
  M.views.full = {
    src: `${SYN}/m_full_master.webp`,
    canvas: [1024, 2048],
    anchors: { ...M.views.bust.anchors, top: [512, 120], ground: [512, 1990] },
  };
  const head = { src: `${SYN}/m_head.webp`, box: [340, 160, 344, 420], preset: "p01", tone: "warm", status: "ok", anchors: { eyeL: [434, 439], eyeR: [590, 439], top: [512, 170], chin: [512, 560] } };
  M.heads = { "p01~warm": head };
  const body = (view: string, h: Affine) => ({
    build: "medium",
    tone: "warm",
    src: `${SYN}/m_${view}_body.webp`,
    box: view === "bust" ? [0, 540, 1024, 996] : [200, 160, 624, 1880],
    head: h,
    anchors: view === "bust" ? { neck: [512, 640] } : { neck: [512, 230] },
    status: "ok",
  });
  M.views.bust.bodies = { "medium~warm": body("bust", [1, 0, 0, 1, 0, 6]) };
  M.views.full.bodies = { "medium~warm": body("full", [0.3, 0.01, -0.01, 0.3, 358, 52]) };
  m.parts.push({ gender: "m", key: "hair", value: "crop", view: "bust", layer: "hairFront", src: `${SYN}/m_hair_crop.webp`, box: [300, 120, 424, 360], qa: { status: "ok", failures: [] } });
  m.blinks = [{ gender: "m", view: "bust", layer: "eyesClosed", src: `${SYN}/m_blink.webp`, box: [400, 400, 224, 80], qa: { status: "ok", failures: [] } }];
  return m;
}

/**
 * Wide manifest (shipped legacy, widened) + SYNTHETIC V5 male bust: one head, 8 bodies (one per build) cropped like
 * real wide busts: content width = the chest widths measured on the 1536 guides (AVATAR_BODY_V4.md §3.1: very-slim
 * 986, medium 1164, very-full 1350; the others interpolated), from the shoulders (y 540) to the bottom edge.
 */
export function buildsManifest(): RasterManifest {
  const m = E.widenRasterManifest(v5Legacy());
  const M = m.masters.m;
  delete M.views.full;
  const widths: Record<string, number> = { "very-slim": 986, slim: 1040, medium: 1164, athletic: 1200, muscular: 1290, stocky: 1290, full: 1320, "very-full": 1350 };
  M.views.bust.bodies = Object.fromEntries(
    E.BUILDS.map((b) => {
      const box = E.alignBox([768 - (widths[b.id] ?? 1164) / 2, 540, 768 + (widths[b.id] ?? 1164) / 2, 1536], { w: 1536, h: 1536 }, { pad: 12 });
      return [`${b.id}~warm`, { build: b.id, tone: "warm", src: `${SYN}/m_bust_body_${b.id}.webp`, box, head: [1, 0, 0, 1, 256, 6], anchors: { neck: [768, 640] }, status: "ok" }];
    }),
  );
  return m;
}
