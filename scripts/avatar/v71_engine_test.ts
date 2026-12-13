/**
 * V7.1 engine test (EXPERIMENTAL branch): loads a manifest written by v71_import.py into the unchanged engine API,
 * composes every gender × build × view (+ customisation combos), checks every plan against the files on disk, and
 * runs a soak of random customisation changes with a REAL decoder (sharp → raw RGBA buffers held by the engine's LRU
 * decode cache), measuring engine decoded bytes, cache peak, JS heap / external / process RSS, time per change, errors.
 *
 *   node --expose-gc --experimental-strip-types --no-warnings scripts/avatar/v71_engine_test.ts <out dir of v71_import.py> [steps=600] [seed=1]
 *
 * Writes <out>/engine/plans.json (render plans for v71_render.mjs) and <out>/engine/report.json.
 * The derived eye layers are merged as `eyeColor` parts exactly like the app adapter does (adapter-v04.ts derivedParts).
 * Node 22 on a shared 4-CPU container: NOT a phone measurement.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import * as E from "../../src/avatar-engine/index.ts";
import type { AvatarConfig, Gender, RasterManifest, RasterView } from "../../src/avatar-engine/index.ts";

const require = createRequire(import.meta.url);
const sharp = require("sharp");
sharp.cache(false);
sharp.concurrency(1);

const [outDir, stepsArg, seedArg, soakArg] = process.argv.slice(2);
/** which soaks to run (device/tier, comma separated); run one per process for a clean process RSS */
const SOAKS = (soakArg ?? "low/full,low/md,default/full").split(",").filter(Boolean).map((x) => x.split("/") as ["low" | "default", "full" | "md"]);
if (!outDir) throw new Error("usage: v71_engine_test.ts <out dir> [steps] [seed]");
const STEPS = Number(stepsArg ?? 600);
let seed = Number(seedArg ?? 1);
const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = <T>(a: readonly T[]): T => a[Math.floor(rand() * a.length)];
const gc = (globalThis as { gc?: () => void }).gc ?? (() => {});
fs.mkdirSync(`${outDir}/engine`, { recursive: true });

const man = JSON.parse(fs.readFileSync(`${outDir}/manifest.v71.json`, "utf8")) as RasterManifest;
const disk = (src: string) => `${outDir}/public${src}`;

/** adapter-v04.ts derivedParts(): published derived eye colours as parts (key eyeColor, value = upper-case hex) */
const derivedParts = (m: RasterManifest) =>
  (m.derived ?? []).filter((d) => d.status === "derived" && d.over === "base" && d.slot === "eyeColor").map((d) => ({ gender: d.gender, key: d.slot, value: d.value.toUpperCase(), view: d.view, layer: d.layer, src: d.src, box: d.box, qa: { status: "ok", failures: [] as string[] } }));

const t0 = performance.now();
const eng = E.createRasterEngine(man);
eng.addRasterData({ parts: derivedParts(man) });
const loadMs = performance.now() - t0;
const res = E.urlResolver();
const errors: string[] = [];

/* ───────────── option space per gender (what the manifest really offers) ───────────── */
const toneHex = (id: string) => E.SKIN_TONES.find((t) => t.id === id)!.hex;
const hairHex = (id: string) => E.HAIR_COLORS.find((t) => t.id === id)!.hex;
type Space = Record<string, string[]>;
const garmentHex = (id: string) => E.GARMENT_COLORS.find((t) => t.id === id)!.hex;
const garmentVariants = (parts: { key: string; value: string }[], k: string): [string, string][] =>
  [...new Set(parts.filter((p) => p.key === k && p.value.includes("~")).map((p) => p.value))].map((v) => v.split("~") as [string, string]);
const space = {} as Record<Gender, Space>;
for (const g of ["m", "f"] as Gender[]) {
  const M = man.masters[g];
  const parts = man.parts.filter((p) => p.gender === g);
  const vals = (k: string) => [...new Set(parts.filter((p) => p.key === k).map((p) => p.value.split("~")[0]))];
  const variants = [...new Set(parts.filter((p) => p.key === "hair" && p.value.includes("~")).map((p) => p.value.split("~")[1]))];
  space[g] = {
    view: ["bust", "full"],
    build: [...new Set(Object.values(M.views.bust.bodies ?? {}).map((b) => b.build))],
    // the default (master) tone first
    skin: [...new Set(Object.values(M.heads ?? {}).map((h) => h.tone))].map(toneHex).sort((a, b) => Number(b === E.DEFAULTS[g].skin) - Number(a === E.DEFAULTS[g].skin)),
    hair: [...new Set([E.DEFAULTS[g].hair, M.depicts.hair, ...vals("hair")].filter(Boolean))] as string[],
    hairColor: [E.DEFAULTS[g].hairColor, ...variants.map(hairHex)],
    beard: g === "m" ? ["stubble", "none", ...vals("beard")] : ["none"],
    top: ["tee", ...vals("top")],
    bottom: ["shorts", ...vals("bottom")],
    shoes: vals("shoes"),
    eyeColor: [E.DEFAULTS[g].eyeColor, ...(man.derived ?? []).filter((d) => d.gender === g).map((d) => d.value.toUpperCase())],
    acc: ["", "glasses", "watch", "glasses+watch"],
    // garment colours: the default (black) + every colour a `style~colour` part is delivered in
    ...Object.fromEntries((["top", "bottom", "shoes"] as const).map((k) => [`${k}Color`, [E.DEFAULTS[g][`${k}Color`], ...garmentVariants(parts, k).map(([, c]) => garmentHex(c))]])),
  };
}
const cfgOf = (g: Gender, s: Record<string, string>): AvatarConfig =>
  ({ ...E.DEFAULTS[g], skin: s.skin, build: s.build, hair: s.hair, hairColor: s.hairColor, beard: s.beard, top: s.top, bottom: s.bottom, shoes: s.shoes, eyeColor: s.eyeColor,
    ...(s.topColor ? { topColor: s.topColor } : {}), ...(s.bottomColor ? { bottomColor: s.bottomColor } : {}), ...(s.shoesColor ? { shoesColor: s.shoesColor } : {}), accessories: s.acc ? s.acc.split("+") : [] }) as AvatarConfig;
const BUDGET = E.LOOK_DECODED_BUDGET;

/* ───────────── 1. every gender × build × view, master look + combos ───────────── */
const combos = (g: Gender): Record<string, Partial<Record<string, string>>> => {
  const s = space[g];
  const base: Record<string, Partial<Record<string, string>>> = { master: {} };
  for (const k of ["hair", "beard", "top", "bottom", "shoes", "eyeColor", "skin", "hairColor"] as const)
    for (const v of s[k].slice(1)) {
      if (k !== "hairColor") base[`${k}:${v}`] = { [k]: v };
      else {
        const hair = s.hair.find((h) => man.parts.some((p) => p.gender === g && p.value === `${h}~${E.HAIR_COLORS.find((c) => c.hex === v)!.id}`)) ?? s.hair[0];
        base[`${k}:${v}`] = { hairColor: v, hair };
        if (g === "m") base[`${k}:${v}+beard:none`] = { hairColor: v, hair, beard: "none" };
      }
    }
  for (const k of ["top", "bottom", "shoes"] as const)
    for (const [style, c] of garmentVariants(man.parts.filter((p) => p.gender === g), k)) base[`${k}:${style}~${c}`] = { [k]: style, [`${k}Color`]: garmentHex(c) };
  base["acc:glasses"] = { acc: "glasses" };
  base["acc:watch"] = { acc: "watch" };
  return base;
};
const plans: unknown[] = [];
const rows: Record<string, unknown>[] = [];
const fileSize = new Map<string, [number, number]>();
async function sizeOf(src: string): Promise<[number, number]> {
  let s = fileSize.get(src);
  if (!s) {
    const m = await sharp(disk(src)).metadata();
    s = [m.width, m.height];
    fileSize.set(src, s);
  }
  return s;
}
for (const g of ["m", "f"] as Gender[]) {
  const s = space[g];
  const def: Record<string, string> = { skin: s.skin[0], build: "medium", hair: s.hair[0], hairColor: s.hairColor[0], beard: s.beard[0], top: "tee", bottom: "shorts", shoes: s.shoes[0] ?? E.DEFAULTS[g].shoes, eyeColor: s.eyeColor[0], acc: "" };
  for (const view of ["bust", "full"] as RasterView[]) {
    for (const build of s.build) {
      const looks = build === "medium" ? combos(g) : { master: {} };
      for (const [look, patch] of Object.entries(looks)) {
        const c = cfgOf(g, { ...def, build, ...patch } as Record<string, string>);
        const t = performance.now();
        const r = eng.composeRaster(c, E.DEFAULTS[g], view);
        const plan = E.rasterRenderPlan(r, "full", res, man);
        const md = E.rasterRenderPlan(r, "md", res, man);
        const us = (performance.now() - t) * 1000;
        // every layer: the full and md files exist and have the pixel size of the box the engine counts
        for (const [p, sc] of [[plan, 1], [md, 0.75]] as const)
          for (const l of p.layers) {
            if (!fs.existsSync(disk(l.src))) {
              errors.push(`missing file ${l.src}`);
              continue;
            }
            const [w, h] = await sizeOf(l.src);
            if (w !== Math.round(l.box.w * sc) || h !== Math.round(l.box.h * sc)) errors.push(`${l.src}: ${w}x${h} vs box ${l.box.w}x${l.box.h} × ${sc}`);
            if (l.decodedBytes !== w * h * 4) errors.push(`${l.src}: engine decodedBytes ${l.decodedBytes} ≠ file ${w * h * 4}`);
          }
        const id = `${g}/${view}/${build}/${look}`;
        rows.push({ id, g, view, build, look, v5: r.v5?.active ?? false, unmet: r.v5?.unmet, layers: r.layers.map((l) => l.id + (l.transform ? "*" : "")), missing: r.missing.map((m) => `${m.key}:${m.value}`), decodedFull: plan.decodedBytes, decodedMd: md.decodedBytes, overBudgetFull: plan.decodedBytes > BUDGET[view].full, overBudgetMd: md.decodedBytes > BUDGET[view].md, planUs: Math.round(us) });
        plans.push({ id, g, view, build, look, tone: E.SKIN_TONES.find((x) => x.hex === c.skin)?.id, canvas: plan.canvas, layers: plan.layers.map((l) => ({ id: l.id, src: l.src, box: l.box, transform: l.transform })) });
        // the split itself: only the body and the head of the engine plan (what must give back the delivered base)
        if (look === "master" || look.startsWith("skin:"))
          plans.push({ id: `${g}/${view}/${build}/split${look === "master" ? "" : "-" + look}`, g, view, build, look: "split", tone: E.SKIN_TONES.find((x) => x.hex === c.skin)?.id, canvas: plan.canvas, layers: plan.layers.filter((l) => l.id === "base" || l.id === "head").map((l) => ({ id: l.id, src: l.src, box: l.box, transform: l.transform })) });
      }
    }
  }
}
fs.writeFileSync(`${outDir}/engine/plans.json`, JSON.stringify(plans));
const notV5 = rows.filter((r) => !r.v5);
if (notV5.length) errors.push(`V5 not active on ${notV5.length} plans: ${notV5.slice(0, 5).map((r) => r.id).join(", ")}`);

/* ───────────── 2. soak: random customisation changes, real decoding ───────────── */
type Img = { data: Buffer; w: number; h: number };
/** the walk moves like an editor that offers only the bodies the manifest has (tone variants exist for some builds only) */
const hasBody = (g: Gender, build: string, skinHex: string) => {
  const tone = E.SKIN_TONES.find((t) => t.hex === skinHex)?.id;
  return (["bust", "full"] as const).every((v) => !!man.masters[g].views[v]?.bodies?.[`${build}~${tone}`]);
};
async function soak(device: "low" | "default", tier: "full" | "md", steps: number) {
  gc();
  const decoder = {
    decode: async (_a: unknown, src: string): Promise<Img> => {
      const { data, info } = await sharp(disk(src)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return { data, w: info.width, h: info.height };
    },
    release: (img: Img) => void ((img as { data?: Buffer }).data = undefined),
  };
  const cache = E.createDecodeCache<Img>(decoder, { device });
  let g: Gender = "m";
  const state: Record<Gender, Record<string, string>> = { m: {}, f: {} };
  for (const x of ["m", "f"] as Gender[]) state[x] = Object.fromEntries(Object.entries(space[x]).map(([k, v]) => [k, v[0]]));
  state.m.build = state.f.build = "medium";
  const mem0 = process.memoryUsage();
  const samples: Record<string, number>[] = [];
  const times: number[] = [];
  const planUs: number[] = [];
  let peakLook = 0;
  let overBudget = 0;
  let missingLooks = 0;
  let v4Fallback = 0; // V5 not active (no body of that build in that tone): the engine says so in `missing`, not an error
  let maxRss = 0;
  const errs: string[] = [];
  const keys = ["view", "build", "skin", "hair", "hairColor", "beard", "top", "topColor", "bottom", "bottomColor", "shoes", "shoesColor", "eyeColor", "acc", "gender"];
  for (let i = 0; i < steps; i++) {
    const k = pick(keys);
    if (k === "gender") g = g === "m" ? "f" : "m";
    else if (k === "build") state[g].build = pick(space[g].build.filter((b) => hasBody(g, b, state[g].skin)));
    else if (k === "skin") state[g].skin = pick(space[g].skin.filter((t) => hasBody(g, state[g].build, t)));
    else state[g][k] = pick(space[g][k]);
    try {
      const t = performance.now();
      const view = state[g].view as RasterView;
      const r = eng.composeRaster(cfgOf(g, state[g]), E.DEFAULTS[g], view);
      const plan = E.rasterRenderPlan(r, tier, res, man);
      planUs.push((performance.now() - t) * 1000);
      cache.pin(plan.layers.map((l) => l.src));
      const imgs = await Promise.all(plan.layers.map((l) => cache.get(l.src, l.asset, l.decodedBytes)));
      imgs.forEach((im, j) => {
        if (im.w * im.h * 4 !== plan.layers[j].decodedBytes) errs.push(`step ${i}: ${plan.layers[j].src} decoded ${im.w}x${im.h} ≠ engine ${plan.layers[j].decodedBytes} B`);
      });
      times.push(performance.now() - t);
      peakLook = Math.max(peakLook, plan.decodedBytes);
      if (plan.decodedBytes > BUDGET[view][tier]) overBudget++;
      if (r.missing.length) missingLooks++;
      if (!r.v5?.active) {
        v4Fallback++;
        if (!r.missing.some((m) => m.key === "build" || m.key === "skin")) errs.push(`step ${i}: V5 not active (${r.v5?.unmet}) and nothing reported missing`);
      }
    } catch (e) {
      errs.push(`step ${i}: ${(e as Error).message}`);
    }
    if (i % 25 === 24 || i === steps - 1) {
      gc();
      const m = process.memoryUsage();
      maxRss = Math.max(maxRss, m.rss);
      const st = cache.stats();
      samples.push({ step: i + 1, rssMB: +(m.rss / 1e6).toFixed(1), heapMB: +(m.heapUsed / 1e6).toFixed(1), externalMB: +(m.external / 1e6).toFixed(1), arrayBuffersMB: +(m.arrayBuffers / 1e6).toFixed(1), cacheMB: +(st.bytes / 1e6).toFixed(1), entries: st.entries });
    }
  }
  const st = cache.stats();
  const q = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
  const half = samples.slice(Math.floor(samples.length / 2));
  const slope = (ys: number[]) => {
    const n = ys.length;
    const xs = half.map((s) => s.step);
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    return xs.reduce((a, x, j) => a + (x - mx) * (ys[j] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  };
  cache.clear();
  gc();
  const after = process.memoryUsage();
  return {
    device, tier, steps, errors: errs.length, errorSamples: errs.slice(0, 10),
    msPerChange: { p50: +q(times, 0.5).toFixed(2), p95: +q(times, 0.95).toFixed(2), max: +Math.max(...times).toFixed(2) },
    planUs: { p50: Math.round(q(planUs, 0.5)), p95: Math.round(q(planUs, 0.95)), max: Math.round(Math.max(...planUs)) },
    peakLookMB: +(peakLook / 1e6).toFixed(2), looksOverBudget: overBudget, looksWithMissing: missingLooks, v4Fallback,
    cache: { peakMB: +(st.peakBytes / 1e6).toFixed(2), budgetMB: st.maxBytes / 1e6, decodes: st.decodes, evictions: st.evictions },
    process: { rssStartMB: +(mem0.rss / 1e6).toFixed(1), rssMaxMB: +(maxRss / 1e6).toFixed(1), rssAfterClearMB: +(after.rss / 1e6).toFixed(1), externalAfterClearMB: +(after.external / 1e6).toFixed(1), heapAfterClearMB: +(after.heapUsed / 1e6).toFixed(1) },
    rssSlopeMBper100: +(slope(half.map((s) => s.rssMB)) * 100).toFixed(2),
    externalSlopeMBper100: +(slope(half.map((s) => s.externalMB)) * 100).toFixed(2),
    samples,
  };
}

const soaks = [];
for (const [device, tier] of SOAKS) {
  const s = await soak(device, tier, STEPS);
  soaks.push(s);
  console.log(`soak ${device}/${tier}: ${s.steps} changes, errors ${s.errors}, V4 fallback ${s.v4Fallback}, looks with missing ${s.looksWithMissing}, ms/change p50 ${s.msPerChange.p50} p95 ${s.msPerChange.p95} max ${s.msPerChange.max}, plan µs p50 ${s.planUs.p50}, peak look ${s.peakLookMB} MB, cache peak ${s.cache.peakMB}/${s.cache.budgetMB} MB, decodes ${s.cache.decodes}, evictions ${s.cache.evictions}, RSS max ${s.process.rssMaxMB} MB, RSS slope ${s.rssSlopeMBper100} MB/100, ext slope ${s.externalSlopeMBper100} MB/100`);
}

/* ───────────── summary ───────────── */
const by = (f: (r: Record<string, unknown>) => boolean) => rows.filter(f);
const mb = (x: number) => +(x / 1e6).toFixed(2);
const memTable: Record<string, unknown> = {};
for (const g of ["m", "f"]) for (const view of ["bust", "full"]) {
  const rs = by((r) => r.g === g && r.view === view);
  const full = rs.map((r) => r.decodedFull as number);
  const md = rs.map((r) => r.decodedMd as number);
  memTable[`${g}/${view}`] = { looks: rs.length, fullMB: [mb(Math.min(...full)), mb(Math.max(...full))], mdMB: [mb(Math.min(...md)), mb(Math.max(...md))], budgetMB: [BUDGET[view as RasterView].full / 1e6, BUDGET[view as RasterView].md / 1e6], overBudget: rs.filter((r) => r.overBudgetFull || r.overBudgetMd).map((r) => r.id) };
}
const report = { loadMs: +loadMs.toFixed(1), manifestBytes: fs.statSync(`${outDir}/manifest.v71.json`).size, plans: rows.length, v5Active: rows.length - notV5.length, errors, memTable, missingByLook: Object.fromEntries(rows.filter((r) => (r.missing as string[]).length).map((r) => [r.id, r.missing])), rows, soaks, space };
fs.writeFileSync(`${outDir}/engine/report.json`, JSON.stringify(report, null, 1));
console.log(`engine load ${report.loadMs} ms; plans ${rows.length} (V5 active ${report.v5Active}); errors ${errors.length}${errors.length ? ": " + errors.slice(0, 5).join(" | ") : ""}`);
console.log("decoded per look:", JSON.stringify(memTable));
