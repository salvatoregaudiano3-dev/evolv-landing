"use client";

import { rasterDecodedBytes } from "@/avatar-engine";

/**
 * Bounded cache of decoded raster layers (browser only).
 *
 * - `decode(src)`: fetch + decode off the main thread (HTMLImageElement.decode), keep the element so the
 *   bitmap stays warm. At most MAX_DECODED elements are held (least recently used dropped first); a dropped
 *   element only releases our reference: the browser frees the bitmap when nothing else draws it.
 * - `prefetch(src)`: network only (HTTP cache, ~100 KB), no decoded bitmap.
 *
 * Budget: at most 6 warm images; worst case 6 × 6.3 MB (full-canvas masters), cropped parts 0.25–3.4 MB each.
 */
export const MAX_DECODED = 6;

const decoded = new Map<string, { img: HTMLImageElement; ready: Promise<void> }>();
const prefetched = new Set<string>();

export function decode(src: string): Promise<void> {
  const hit = decoded.get(src);
  if (hit) {
    decoded.delete(src);
    decoded.set(src, hit); // most recently used last
    return hit.ready;
  }
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  // a failed decode must not block the swap: the <image> element will show what it can
  const ready = img.decode().catch(() => undefined);
  decoded.set(src, { img, ready });
  prefetched.add(src);
  while (decoded.size > MAX_DECODED) decoded.delete(decoded.keys().next().value as string);
  return ready;
}

export function prefetch(src: string): void {
  if (prefetched.has(src) || decoded.has(src)) return;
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

/** For diagnostics / tests: what the cache currently holds. */
export const cacheStats = () => ({ decoded: [...decoded.keys()], prefetched: prefetched.size, approxDecodedMB: +([...decoded.keys()].reduce((a, s) => a + rasterDecodedBytes(s), 0) / 1048576).toFixed(1) });
