"use client";

import { rasterDecodedBytes } from "@/avatar-engine";

/**
 * Cache of raster layer images (browser only).
 *
 * - `decode(src)`: fetch + decode off the main thread (HTMLImageElement.decode). The most recent MAX_DECODED
 *   are the "warm" set (what the stage is about to draw).
 * - Every element ever decoded stays referenced (`pinned`), warm or not. Holding an <img> only holds the
 *   encoded file (tens to a few hundred KB), not a bitmap, and it keeps the browser's image resource for
 *   that URL alive, so the stage's <image> elements reuse it. Releasing it let the resource be garbage
 *   collected: the next use of the same URL created a new image with a new id, and Chromium's decoded-image
 *   cache kept a fresh set of bitmaps for it next to the old, unused ones (measured: renderer RSS +26 MB per
 *   100 actions in a mixed session, cc/image_memory 10 → 300 MB, five 6 MB copies of the same few masters).
 *   The pinned set is bounded by the manifest (every layer file × resolution tier).
 * - `prefetch(src)`: network only (HTTP cache), no decoded bitmap.
 */
export const MAX_DECODED = 6;

type Entry = { img: HTMLImageElement; ready: Promise<void> };
const pinned = new Map<string, Entry>();
const warm: string[] = [];
const prefetched = new Set<string>();

export function decode(src: string): Promise<void> {
  const i = warm.indexOf(src);
  if (i >= 0) warm.splice(i, 1);
  warm.push(src); // most recently used last
  if (warm.length > MAX_DECODED) warm.shift();
  const hit = pinned.get(src);
  if (hit) return hit.ready;
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  // a failed decode must not block the swap: the <image> element will show what it can
  const ready = img.decode().catch(() => undefined);
  pinned.set(src, { img, ready });
  prefetched.add(src);
  return ready;
}

export function prefetch(src: string): void {
  if (prefetched.has(src) || pinned.has(src)) return;
  prefetched.add(src);
  const l = document.createElement("link");
  l.rel = "prefetch";
  l.as = "image";
  l.href = src;
  document.head.appendChild(l);
}

/** Run when the main thread is idle (falls back to a short timeout where requestIdleCallback is missing). */
export function whenIdle(fn: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(fn, { timeout: 1500 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(fn, 200);
  return () => window.clearTimeout(id);
}

/** For diagnostics / tests: what the cache currently holds (`decoded` = warm set, `pinned` = images kept alive). */
export const cacheStats = () => ({
  decoded: [...warm],
  pinned: pinned.size,
  prefetched: prefetched.size,
  approxDecodedMB: +(warm.reduce((a, s) => a + rasterDecodedBytes(s), 0) / 1048576).toFixed(1),
});

/** The decoded element of a layer (after `decode(src)` resolved), to draw it into a thumbnail canvas. */
export const decodedImage = (src: string): HTMLImageElement | undefined => pinned.get(src)?.img;
