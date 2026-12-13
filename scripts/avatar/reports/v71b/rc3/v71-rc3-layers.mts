// Scratch-only (NOT committed to evolv-app): the V7.1 manifest from v71_import (heads, bodies, PARTS) loaded by the RC3
// adapter over its vendored engine snapshot (landing 5e83b76). usage: node v71-rc3-layers.mts <import out dir> <out json>
import fs from "node:fs";
import path from "node:path";
import { createAvatarEngineV04 } from "../../../packages/avatar-engine/v6/src/adapter-v04.ts";
const [dir, out] = process.argv.slice(2);
const M = JSON.parse(fs.readFileSync(path.join(dir, "manifest.v71.json"), "utf8"));
const ROOT = path.join(dir, "public", "avatar", "raster");
const rep: any = { parts: (M.parts || []).length, partsWithTone: (M.parts || []).filter((p: any) => p.tone).length };
let E: any;
try {
  E = createAvatarEngineV04<string>({ assets: (_k: string, a: any) => (fs.existsSync(path.join(ROOT, a.file)) ? a.file : undefined), vector: false, manifest: M, experimental: true });
} catch (e: any) { rep.loadError = String(e?.message || e); fs.writeFileSync(out, JSON.stringify(rep, null, 1)); console.log(JSON.stringify(rep)); process.exit(1); }
rep.slots = {}; rep.looks = [];
let fails = 0, drawn = 0, tried = 0;
for (const g of ["m", "f"] as const) {
  for (const s of E.catalog(g)) {
    const ill = s.options.filter((o: any) => o.availability === "illustrated").map((o: any) => o.value);
    rep.slots[`${g}.${s.slot}`] = { illustrated: ill.length, total: s.options.length };
    if (["gender", "build", "skinTone"].includes(s.slot)) continue;
    for (const v of ill) for (const view of ["bust", "full"] as const) {
      tried++;
      const cfg = { ...E.defaults(g), [s.slot]: v };
      const base: any = E.resolveLayers(E.defaults(g), view, 2, { stageWidth: 390 });
      const p: any = E.resolveLayers(cfg, view, 2, { stageWidth: 390 });
      if (p.status !== "ok") { fails++; rep.looks.push({ g, slot: s.slot, v, view, status: p.status }); continue; }
      const changed = JSON.stringify(p.layers.map((l: any) => l.key)) !== JSON.stringify(base.status === "ok" ? base.layers.map((l: any) => l.key) : []);
      if (changed) drawn++;
      const missing = p.layers.filter((l: any) => l.source === undefined).length;
      if (missing) fails++;
      rep.looks.push({ g, slot: s.slot, v, view, layers: p.layers.length, changed, missing });
    }
  }
}
rep.tried = tried; rep.changedPlans = drawn; rep.fails = fails;
fs.writeFileSync(out, JSON.stringify(rep, null, 1));
console.log(JSON.stringify({ parts: rep.parts, partsWithTone: rep.partsWithTone, tried, changedPlans: drawn, fails, slots: rep.slots }));
