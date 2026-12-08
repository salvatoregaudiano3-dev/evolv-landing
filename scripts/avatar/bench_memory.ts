/**
 * Memory & rendering benchmark of the raster engine: legacy 1024 × 1536 bust vs wide 1536 × 1536 bust, with and
 * without smart cropping (AVATAR_ENGINE_BUST1536.md §4).
 *
 *   node --experimental-strip-types scripts/avatar/bench_memory.ts            # prints the markdown tables
 *   node --experimental-strip-types scripts/avatar/bench_memory.ts --write    # also rewrites the doc's bench section
 *
 * Everything is computed by the engine itself (composeRaster → rasterRenderPlan decodedBytes, LRU decode cache with a
 * fake decoder): decoded bytes are exact for the boxes given. What is MODELLED (no wide art exists yet) is the size
 * of the wide boxes: see SCENARIOS. Nothing here runs on a phone: timings are this machine's Node, not a device.
 */
import * as E from "../../src/avatar-engine/index.ts";
import type { AvatarConfig, RasterManifest } from "../../src/avatar-engine/index.ts";

const MB = (b: number) => (b / 1e6).toFixed(2);
const LEGACY = E.RASTER_MANIFEST;

/** The derived eye colours as parts (what the app adapter does with manifest `derived`) + a synthetic blink box. */
function withEyes(m: RasterManifest): RasterManifest {
  const out = JSON.parse(JSON.stringify(m)) as RasterManifest;
  for (const d of out.derived ?? []) out.parts.push({ gender: d.gender, key: "eyeColor", value: d.value, view: d.view, layer: "eyes", src: d.src, box: d.box, qa: { status: "ok", failures: [] } });
  // no eyes-closed overlay is published yet: model one the size of the eye region + lids (ipotesi), per gender
  out.blinks = [
    { gender: "m", view: "bust", layer: "eyesClosed", src: "/avatar/raster/bench/m_blink.webp", box: [400, 396, 240, 92], qa: { status: "ok", failures: [] } },
    { gender: "f", view: "bust", layer: "eyesClosed", src: "/avatar/raster/bench/f_blink.webp", box: [396, 456, 248, 100], qa: { status: "ok", failures: [] } },
  ];
  return out;
}

/** Content width of the wide busts (chest row, px on 1536; AVATAR_BODY_V4.md §3.1). f medium interpolated (ipotesi). */
const BODY_W: Record<"m" | "f", number> = { m: 1164, f: 994 };

/** Wide art modelled from the measured widths: base and wide garments span the body, the head parts do not grow. */
function wideArt(m: RasterManifest, crop: boolean): RasterManifest {
  const out = JSON.parse(JSON.stringify(m)) as RasterManifest;
  const C = { w: 1536, h: 1536 };
  for (const g of ["m", "f"] as const) {
    const v = out.masters[g].views.bust;
    const top = v.anchors.top[1];
    if (crop) v.box = E.alignBox([768 - BODY_W[g] / 2, top - 4, 768 + BODY_W[g] / 2, 1536], C, { pad: 12 });
    else delete v.box;
  }
  for (const p of out.parts) {
    if ((p.view ?? "bust") !== "bust" || p.layer !== "top") continue;
    const g = p.gender as "m" | "f";
    const [, y, , h] = p.box;
    p.box = crop ? E.alignBox([768 - BODY_W[g] / 2, y, 768 + BODY_W[g] / 2, y + h], C, { pad: 12 }) : [0, y, 1536, h];
    if (p.base) {
      const [, by, , bh] = p.baseBox ?? [0, 0, 1024, 1536];
      p.baseBox = crop ? E.alignBox([768 - BODY_W[g] / 2, by, 768 + BODY_W[g] / 2, by + bh], C, { pad: 12 }) : [0, 0, 1536, 1536];
    }
  }
  return out;
}

type Scenario = { id: string; label: string; manifest: RasterManifest; tag: string };
const eyes = withEyes(LEGACY);
export const SCENARIOS: Scenario[] = [
  { id: "A", label: "1024×1536 attuale (manifest pubblicato)", manifest: eyes, tag: "[Certo]" },
  { id: "B1", label: "1536×1536 senza ritaglio: base estesa a tutta la tela, capi come oggi", manifest: E.widenRasterManifest(eyes, { cropBases: false }), tag: "[Certo] (aritmetica dei byte)" },
  { id: "B2", label: "1536×1536 senza ritaglio, capi larghi quanto la tela", manifest: wideArt(E.widenRasterManifest(eyes, { cropBases: false }), false), tag: "[Certo] l'aritmetica, [ipotesi] la larghezza dei capi" },
  { id: "C1", label: "1536×1536 con ritaglio intelligente, arte attuale spostata (+256)", manifest: E.widenRasterManifest(eyes), tag: "[Certo]" },
  { id: "C2", label: "1536×1536 con ritaglio intelligente, arte larga (larghezza del corpo misurata sulle guide)", manifest: wideArt(E.widenRasterManifest(eyes), true), tag: "[Probabile]" },
];

const looks = (eng: E.RasterEngine): { name: string; c: AvatarConfig }[] => {
  const m = E.masterLook(E.DEFAULTS.m, E.DEFAULTS.m);
  const f = E.masterLook(E.DEFAULTS.f, E.DEFAULTS.f);
  void eng;
  return [
    { name: "uomo: base, capelli, barba, felpa, occhi, ammiccamento", c: { ...m, hair: "slick", beard: "short", top: "hoodie", eyeColor: "#41618A" } },
    { name: "uomo: canotta (base scoperta), capelli, barba, occhi, ammiccamento", c: { ...m, hair: "slick", beard: "short", top: "tank", eyeColor: "#41618A" } },
    { name: "donna: canotta (base scoperta), occhi, ammiccamento", c: { ...f, top: "tank", eyeColor: "#41618A" } },
    { name: "donna: look della master (base, occhi, ammiccamento)", c: { ...f, eyeColor: "#41618A" } },
  ];
};

export type Row = { scenario: string; look: string; full: number; md: number; peak: number; low: number; def: number; lowMd: number; planUs: number; layers: number };

function eyeHex(g: "m" | "f", m: RasterManifest): string {
  return (m.derived ?? []).find((d) => d.gender === g && d.id === "blue")?.value ?? "#41618A";
}

export function run(iterations = 400): Row[] {
  const rows: Row[] = [];
  for (const s of SCENARIOS) {
    const eng = E.createRasterEngine(s.manifest);
    for (const { name, c: c0 } of looks(eng)) {
      const c = { ...c0, eyeColor: eyeHex(c0.gender, s.manifest) };
      const ref = E.DEFAULTS[c.gender];
      const r = eng.composeRaster(c, ref);
      const layers = [...r.layers, ...(r.blink ? [r.blink] : [])];
      const rb = { ...r, layers };
      const full = E.rasterRenderPlan(rb, "full", E.urlResolver(), s.manifest);
      const md = E.rasterRenderPlan(rb, "md", E.urlResolver(), s.manifest);
      const peak = E.progressivePeakBytes(full.layers.map((l) => l.decodedBytes), md.layers.map((l) => l.decodedBytes)).peak;
      for (let i = 0; i < 100; i++) eng.composeRaster(c, ref); // warm-up (JIT), not timed
      const t0 = performance.now();
      for (let i = 0; i < iterations; i++) {
        const x = eng.composeRaster(c, ref);
        E.rasterRenderPlan(x, "full", E.urlResolver(), s.manifest);
        E.rasterRenderPlan(x, "md", E.urlResolver(), s.manifest);
      }
      const planUs = ((performance.now() - t0) / iterations) * 1000;
      rows.push({
        scenario: s.id,
        look: name,
        full: full.decodedBytes,
        md: md.decodedBytes,
        peak,
        low: Math.floor(E.MEMORY_BUDGET.low / full.decodedBytes),
        def: Math.floor(E.MEMORY_BUDGET.default / full.decodedBytes),
        lowMd: Math.floor(E.MEMORY_BUDGET.low / md.decodedBytes),
        planUs,
        layers: layers.length,
      });
    }
  }
  return rows;
}

/** LRU session: browse every option of the illustrated slots, low-end budget; returns peak and decodes per scenario. */
export async function session(s: Scenario): Promise<{ peak: number; decodes: number; evictions: number; maxPinned: number }> {
  const eng = E.createRasterEngine(s.manifest);
  const cache = E.createDecodeCache({ decode: async () => ({}), release: () => {} }, { device: "low" });
  let maxPinned = 0;
  for (const g of ["m", "f"] as const) {
    const look = { ...E.masterLook(E.DEFAULTS[g], E.DEFAULTS[g]), eyeColor: eyeHex(g, s.manifest) };
    for (const key of ["hair", "beard", "top", "eyeColor"] as const) {
      const opts = [...new Set([look[key] as string, ...eng.RASTER_PARTS.filter((p) => p.gender === g && p.key === key).map((p) => p.value)])];
      for (const v of opts) {
        const r = eng.composeRaster({ ...look, [key]: v }, E.DEFAULTS[g]);
        const plan = E.rasterRenderPlan(r, "full", E.urlResolver(), s.manifest);
        cache.pin(plan.layers.map((l) => l.src));
        maxPinned = Math.max(maxPinned, plan.decodedBytes);
        for (const l of plan.layers) await cache.get(l.src, l.asset, l.decodedBytes);
      }
    }
  }
  const st = cache.stats();
  return { peak: st.peakBytes, decodes: st.decodes, evictions: st.evictions, maxPinned };
}

export async function markdown(): Promise<string> {
  const rows = run();
  const head = "| Scenario | Look | Livelli | Decodificato piena (MB) | Decodificato md (MB) | Picco progressivo md+piena (MB) | Look in 48 MB (piena / md) | Look in 96 MB (piena) | Calcolo del piano (µs, compose + 2 piani) |\n|---|---|---:|---:|---:|---:|---:|---:|---:|";
  const body = rows.map((r) => `| ${r.scenario} | ${r.look} | ${r.layers} | ${MB(r.full)} | ${MB(r.md)} | ${MB(r.peak)} | ${r.low} / ${r.lowMd} | ${r.def} | ${r.planUs.toFixed(0)} |`).join("\n");
  const legend = SCENARIOS.map((s) => `- **${s.id}** ${s.tag}: ${s.label}`).join("\n");
  const sess: string[] = [];
  for (const s of SCENARIOS) {
    const x = await session(s);
    sess.push(`| ${s.id} | ${MB(x.maxPinned)} | ${MB(x.peak)} | ${x.decodes} | ${x.evictions} |`);
  }
  const sessT = "| Scenario | Look più pesante a schermo (MB) | Picco della cache (MB, budget 48) | Decodifiche | Espulsioni |\n|---|---:|---:|---:|---:|\n" + sess.join("\n");
  return `${legend}\n\n${head}\n${body}\n\n**Sessione editor (cache LRU, budget 48 MB, tutte le opzioni illustrate di capelli, barba, top e occhi, entrambi i generi, look senza ammiccamento):**\n\n${sessT}\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const md = await markdown();
  console.log(md);
  if (process.argv.includes("--write")) {
    const fs = await import("node:fs");
    const p = new URL("../../AVATAR_ENGINE_BUST1536.md", import.meta.url);
    const doc = fs.readFileSync(p, "utf8");
    const a = "<!-- bench:start -->";
    const b = "<!-- bench:end -->";
    if (!doc.includes(a) || !doc.includes(b)) throw new Error("bench markers missing in AVATAR_ENGINE_BUST1536.md");
    fs.writeFileSync(p, doc.slice(0, doc.indexOf(a) + a.length) + "\n" + md + doc.slice(doc.indexOf(b)));
    console.log("written", p.pathname);
  }
}
