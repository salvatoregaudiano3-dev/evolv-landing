"use client";

import { rasterLayerBounds, type RasterLayer } from "@/avatar-engine";
import { decode, decodedImage } from "./rasterCache";

/**
 * Client-side option thumbnails for options without a generated tile (e.g. derived eye colours): the composed
 * layers of the option's look are drawn once into a small canvas around a region of the bust canvas, encoded to a
 * WebP blob and shown as an ordinary lazy <img>. Memory: one 192 px bitmap per visible tile (≈ 0.15 MB decoded);
 * the source layers are the stage's own md-tier files (rasterCache pins them, nothing new is decoded for the base).
 * Encoded blobs are kept in a small LRU (MAX_CROPS) and revoked on eviction.
 */
export const CROP_PX = 192;
const MAX_CROPS = 64;
const crops = new Map<string, string>();
const jobs = new Map<string, Promise<string | undefined>>();

/** [x, y, side] square region on the bust canvas. */
export type Region = [number, number, number];

export function cropThumb(all: RasterLayer[], region: Region): Promise<string | undefined> {
  // only the layers the region shows: the key (and the decoded sources) ignore everything outside the crop
  const [qx, qy, qs] = region;
  // (V5 head-group layers: their bounds through the head transform)
  const layers = all.filter((l) => {
    const [x, y, w, h] = rasterLayerBounds(l);
    return x < qx + qs && x + w > qx && y < qy + qs && y + h > qy;
  });
  const key = `${region.join(",")}|${layers.map((l) => `${l.src}@${l.x},${l.y}${l.transform ? `*${l.transform.join(",")}` : ""}`).join(";")}`;
  const hit = crops.get(key);
  if (hit) {
    crops.delete(key);
    crops.set(key, hit); // most recently used last
    return Promise.resolve(hit);
  }
  const running = jobs.get(key);
  if (running) return running;
  const job = Promise.all(layers.map((l) => decode(l.src))).then(async () => {
    const cv = document.createElement("canvas");
    cv.width = cv.height = CROP_PX;
    const ctx = cv.getContext("2d");
    if (!ctx) return undefined;
    const [rx, ry, rs] = region;
    const k = CROP_PX / rs;
    ctx.fillStyle = "#1b1b1e";
    ctx.fillRect(0, 0, CROP_PX, CROP_PX);
    for (const l of layers) {
      const img = decodedImage(l.src);
      if (!img || !img.naturalWidth) continue;
      // boxes are on the full canvas whatever the file's tier (md files are drawn scaled up into their box)
      if (!l.transform) {
        ctx.drawImage(img, (l.x - rx) * k, (l.y - ry) * k, l.w * k, l.h * k);
        continue;
      }
      // V5 head group: box in bust px, then the head affine onto this canvas, then the crop
      ctx.save();
      ctx.setTransform(k, 0, 0, k, -rx * k, -ry * k);
      ctx.transform(...l.transform);
      ctx.drawImage(img, l.x, l.y, l.w, l.h);
      ctx.restore();
    }
    const blob = await new Promise<Blob | null>((r) => cv.toBlob(r, "image/webp", 0.86));
    cv.width = cv.height = 0; // release the canvas backing store now
    if (!blob) return undefined;
    const url = URL.createObjectURL(blob);
    crops.set(key, url);
    if (crops.size > MAX_CROPS) {
      const [old, u] = crops.entries().next().value as [string, string];
      crops.delete(old);
      URL.revokeObjectURL(u);
    }
    return url;
  });
  jobs.set(key, job);
  return job.finally(() => jobs.delete(key));
}

export const cropStats = () => ({ crops: crops.size, max: MAX_CROPS });
