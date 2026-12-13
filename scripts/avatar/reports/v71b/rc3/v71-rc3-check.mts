// Scratch-only check (NOT committed to evolv-app): loads a pack built by build-avatar-experimental-pack.mjs into the RC3
// V6 engine and plans every gender x view x build at both tiers. usage: node v71-rc3-check.mts <pack dir> <out json>
import fs from "node:fs";
import path from "node:path";
import { assembleAvatarAssetPack, createAvatarEngineV6 } from "@evolv/avatar-engine/v6";
const [dir, out] = process.argv.slice(2);
const P = JSON.parse(fs.readFileSync(path.join(dir, "pack.json"), "utf8"));
const M = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const desc = P.descriptor ?? P;
const PUB = path.resolve("../../packages/avatar-engine/v6/vendor/public/avatar/raster");
const exists = (f: string) => fs.existsSync(path.join(dir, "files", f)) || fs.existsSync(path.join(PUB, f)) ? f : undefined;
const pack = assembleAvatarAssetPack<string>(desc, M, exists);
const t0 = performance.now();
const r = createAvatarEngineV6(pack, { device: { class: "default", basis: "override", measured: false, detail: "check" } });
const rep: any = { pack: desc.id, status: desc.status, createMs: +(performance.now() - t0).toFixed(1) };
if (!r.ok) { rep.error = r.error; fs.writeFileSync(out, JSON.stringify(rep, null, 1)); console.log(JSON.stringify(rep)); process.exit(1); }
const E = r.value;
rep.looks = []; let fails = 0;
for (const g of ["m", "f"] as const) {
  const builds = E.catalog(g).find((s: any) => s.slot === "build")?.options.filter((o: any) => o.availability === "illustrated").map((o: any) => o.value) ?? [];
  rep[`builds_${g}`] = builds;
  for (const view of ["bust", "full"] as const) for (const b of builds) {
    const cfg = { ...E.defaults(g), build: b };
    const t = performance.now();
    const p: any = E.resolveLayers(cfg, view, 3, { stageWidth: 390 });
    const ms = performance.now() - t;
    if (p.status !== "ok") { fails++; rep.looks.push({ g, view, b, status: p.status }); continue; }
    const md: any = E.retier(p, "md");
    const decoded = p.layers.reduce((s: number, l: any) => s + l.pixelWidth * l.pixelHeight * 4, 0);
    const pre = E.prefetchPlan(cfg, view);
    const missing = p.layers.filter((l: any) => l.source === undefined).length;
    if (missing || !md) fails++;
    rep.looks.push({ g, view, b, tier: p.tier.id, layers: p.layers.length, keys: p.layers.map((l: any) => l.key), decodedMB: +(decoded / 2 ** 20).toFixed(1), mdOk: !!md, missing, prefetch: pre.layers.length, planMs: +ms.toFixed(2) });
  }
}
rep.fails = fails; rep.lookCount = rep.looks.length;
fs.writeFileSync(out, JSON.stringify(rep, null, 1));
console.log(JSON.stringify({ fails, looks: rep.lookCount, builds_m: rep.builds_m.length, builds_f: rep.builds_f.length, maxDecodedMB: Math.max(...rep.looks.map((l: any) => l.decodedMB || 0)) }));
