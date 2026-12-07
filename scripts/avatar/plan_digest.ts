/**
 * Digest of every raster plan the engine produces on a manifest: composeRaster (layers, boxes, transforms, missing,
 * blink, v5), rasterRenderPlan at both tiers, rasterPlan (now / soon) per browsed slot, and the camera framings.
 * Used to prove that a legacy manifest gives byte-identical plans across engine changes
 * (tests/avatar-bust1536.test.ts pins the digest computed on the engine before the wide-bust change).
 *
 *   node --experimental-strip-types scripts/avatar/plan_digest.ts [path/to/avatar-engine/index.ts]
 *
 * Pure: no file is read except the engine module itself.
 */
type Cfg = Record<string, unknown> & { gender: "m" | "f" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Engine = any;

/** FNV-1a over a string, 2 × 32 bit (collision-safe enough for a regression pin). */
function fnv(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

/** Deterministic set of configs: defaults, master looks, every part option, every build/preset/skin, seeded randoms. */
export function digestConfigs(E: Engine): Cfg[] {
  const out: Cfg[] = [];
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const g of ["m", "f"] as const) {
    const d = E.DEFAULTS[g];
    const look = E.masterLook(d, d);
    out.push(d, look);
    for (const p of E.RASTER_PARTS.filter((x: { gender: string }) => x.gender === g)) out.push({ ...look, [p.key]: p.key === "accessories" ? [p.value] : p.value });
    for (const b of E.BUILDS) out.push(E.sanitize({ ...d, build: b.id }).config);
    for (const t of E.STUDIO_CATALOG.skin) out.push({ ...d, skin: t.hex });
    for (let i = 0; i < 120; i++) out.push(E.randomize(g, rand));
  }
  return out;
}

export function planDigest(E: Engine, engine: Engine = E): { digest: string; plans: number } {
  const resolver = E.urlResolver("");
  const chunks: string[] = [];
  let plans = 0;
  for (const c of digestConfigs(E)) {
    const ref = E.DEFAULTS[c.gender];
    for (const view of ["bust", "full"] as const) {
      if (!engine.rasterHasView(c.gender, view)) continue;
      const r = engine.composeRaster(c, ref, view);
      chunks.push(JSON.stringify(r));
      for (const tier of ["full", "md"] as const) chunks.push(JSON.stringify(E.rasterRenderPlan(r, tier, resolver)));
      for (const k of [undefined, "hair", "beard", "top", "build", "skin", "face"]) chunks.push(JSON.stringify(engine.rasterPlan(c, ref, k, view)));
      plans++;
    }
  }
  for (const g of ["m", "f"] as const) for (const v of ["face", "bust"] as const) chunks.push(engine.rasterFrame(v, g));
  return { digest: fnv(chunks.join("\n")), plans };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const path = process.argv[2] ?? new URL("../../src/avatar-engine/index.ts", import.meta.url).pathname;
  const E = await import(path);
  console.log(JSON.stringify(planDigest(E)));
}
