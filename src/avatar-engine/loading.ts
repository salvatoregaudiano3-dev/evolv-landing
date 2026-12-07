/**
 * Progressive loading plan and memory eviction for raster layers (pure: no fetch, no decode, no timers).
 * The platform (web <img>/decode(), React Native Skia) executes the plan; this module only orders and budgets.
 *
 * Priority (lower = sooner):
 *   0 current   the layers of the look on screen at the tier the stage needs (decode before swapping in);
 *   1 currentMd the same layers at `md` when the stage needs `full` (network only: the fallback the loader drops
 *               to under memory pressure, and what a slow network shows first when `progressive` is set — then
 *               it moves before `current`);
 *   2 thumbs    thumbnails of the tab being browsed (decoded: they are on screen);
 *   3 neighbours the layers of the options next to the selected one in that tab (network only, md tier: ~100 KB
 *               each; decoded only on intent, e.g. hover / press).
 * Eviction (decoded bytes over `budget`): never an entry classified `current` — the caller must reclassify the
 * previous look's entries (e.g. as `neighbour`) when the look changes, otherwise stale bitmaps stay pinned; first neighbour bitmaps, then thumbnails not
 * visible, then md copies the full tier already covers, each class least-recently-used first.
 */

export type LoadPhase = "current" | "currentMd" | "thumbs" | "neighbours";
export const PHASE_PRIORITY: Record<LoadPhase, number> = { current: 0, currentMd: 1, thumbs: 2, neighbours: 3 };

export type LoadItem = {
  url: string;
  phase: LoadPhase;
  /** order within the plan (0 = first) */
  rank: number;
  /** decode to a bitmap now (on screen) or only fetch into the HTTP cache */
  decode: boolean;
  /** decoded RGBA size, bytes (0 for fetch-only items until decoded) */
  decodedBytes: number;
};

export type LoadInput = {
  /** layer URLs of the current look at the full tier, back to front */
  current: string[];
  /** tier the stage needs (raster.ts chooseTier) */
  tier: "full" | "md";
  /** thumbnail URLs of the visible tab, in display order */
  visibleThumbs?: string[];
  /** per neighbour option (nearest first), the full-tier URLs it adds to the look */
  neighbours?: string[][];
  /** how many neighbours to prefetch (default 4: two each side) */
  maxNeighbours?: number;
  /** show md first, then full (slow networks) */
  progressive?: boolean;
  /** URLs already decoded / cached: skipped */
  have?: ReadonlySet<string>;
  /** full URL → md URL (raster.ts rasterTier) */
  toMd: (url: string) => string;
  /** decoded bytes of a URL (raster.ts rasterDecodedBytes; thumbnails: thumbSize² × 4) */
  decodedBytes: (url: string) => number;
};

/** Ordered, de-duplicated loading plan. */
export function planLoading(i: LoadInput): LoadItem[] {
  const out: LoadItem[] = [];
  const seen = new Set<string>(i.have ?? []);
  const add = (url: string, phase: LoadPhase, decode: boolean) => {
    if (seen.has(url)) return;
    seen.add(url);
    out.push({ url, phase, rank: 0, decode, decodedBytes: decode ? i.decodedBytes(url) : 0 });
  };
  const cur = i.current.map((u) => (i.tier === "md" ? i.toMd(u) : u));
  const md = i.tier === "full" ? i.current.map(i.toMd) : [];
  if (i.progressive && md.length) {
    md.forEach((u) => add(u, "currentMd", true));
    cur.forEach((u) => add(u, "current", true));
  } else {
    cur.forEach((u) => add(u, "current", true));
    md.forEach((u) => add(u, "currentMd", false));
  }
  (i.visibleThumbs ?? []).forEach((u) => add(u, "thumbs", true));
  (i.neighbours ?? []).slice(0, i.maxNeighbours ?? 4).forEach((n) => n.forEach((u) => add(i.toMd(u), "neighbours", false)));
  out.forEach((it, k) => (it.rank = k));
  return out;
}

export type CacheEntry = {
  url: string;
  decodedBytes: number;
  /** monotonic last-use stamp (higher = more recent) */
  lastUsed: number;
  phase: LoadPhase;
};

/** Eviction class (lower = evicted first). Current-look bitmaps are never evicted. */
const EVICT_CLASS: Record<LoadPhase, number> = { neighbours: 0, thumbs: 1, currentMd: 2, current: 99 };

/**
 * URLs to evict so the decoded total fits `budget` bytes. `onScreen` (current look + visible thumbnails) is
 * protected; if the protected set alone exceeds the budget, everything else is evicted and `overBudget` reports
 * by how much (the caller should drop to the md tier).
 */
export function evictionPlan(cache: CacheEntry[], budget: number, onScreen: ReadonlySet<string>): { evict: string[]; total: number; overBudget: number } {
  let total = cache.reduce((s, e) => s + e.decodedBytes, 0);
  const candidates = cache
    .filter((e) => !onScreen.has(e.url) && EVICT_CLASS[e.phase] < 99)
    .sort((a, b) => EVICT_CLASS[a.phase] - EVICT_CLASS[b.phase] || a.lastUsed - b.lastUsed || (a.url < b.url ? -1 : 1));
  const evict: string[] = [];
  for (const e of candidates) {
    if (total <= budget) break;
    evict.push(e.url);
    total -= e.decodedBytes;
  }
  return { evict, total, overBudget: Math.max(0, total - budget) };
}

/** Default decoded-memory budgets (bytes): low-end phones / others. A bust look at full tier is ≤ 16 MB (asset-schema LOOK_DECODED_BUDGET). */
export const MEMORY_BUDGET = { low: 48_000_000, default: 96_000_000 } as const;
export type DeviceClass = keyof typeof MEMORY_BUDGET;

/**
 * Indices of the neighbours of `selected` in a list of `n` options, nearest first, alternating after / before:
 * i+1, i−1, i+2, i−2 … at most `radius` on each side. `selected` = −1 (not in the list): the first `radius` options.
 */
export function neighbourIndices(n: number, selected: number, radius = 2): number[] {
  if (selected < 0) return Array.from({ length: Math.min(n, radius) }, (_, k) => k);
  const out: number[] = [];
  for (let d = 1; d <= radius; d++) {
    if (selected + d < n) out.push(selected + d);
    if (selected - d >= 0) out.push(selected - d);
  }
  return out;
}

/**
 * Peak decoded bytes of a progressive load (md shown first, then full): both tiers are held until the full tier is
 * decoded and swapped in, then the md copies may go. `layers`: full-tier decoded bytes per layer; `mdScale` 0.75.
 */
export function progressivePeakBytes(layers: readonly number[], mdBytes: readonly number[]): { md: number; full: number; peak: number } {
  const md = mdBytes.reduce((s, b) => s + b, 0);
  const full = layers.reduce((s, b) => s + b, 0);
  return { md, full, peak: md + full };
}
