// V7.1 engine test, browser half (EXPERIMENTAL branch): the real engine (src/avatar-engine, transpiled on the fly) runs
// IN Chromium (Playwright, headless), loads the V7.1 manifest over HTTP, and the plans are drawn with canvas 2D
// (drawImage in the layer box, the V5 head affine via setTransform: what RasterAvatar does with SVG matrix()).
//
//   node scripts/avatar/v71_render.mjs <out dir of v71_import.py> [render|soak|both] [steps=600] [device=low] [tier=full] [seed=1]
//
// render: every plan of <out>/engine/plans.json (v71_engine_test.ts) drawn at its canvas size → <out>/render/<id>.png
//         (compare with v71_render_compare.py: vs the delivered base, and vs an independent numpy compositor)
// soak:   N random customisation changes in the page: compose → plan → decode (fetch + createImageBitmap, the engine's
//         LRU decode cache, ImageBitmap.close() on eviction) → draw on a 4:5 stage of 600 × 750 CSS px at DPR 3
//         (1800 × 2250 device px). Every 25 changes, after a forced GC: JS heap (CDP), renderer and GPU process RSS
//         (/proc of the browser's own processes), cache bytes. Writes <out>/render/soak_<device>_<tier>.json.
// Desktop Chromium in a 4-CPU container, software GPU: NOT a phone measurement.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { chromium } = require("playwright");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE = path.resolve(HERE, "../../src/avatar-engine");
const [outDir, mode = "both", stepsArg = "600", device = "low", tier = "full", seedArg = "1"] = process.argv.slice(2);
if (!outDir) throw new Error("usage: v71_render.mjs <out dir> [render|soak|both] [steps] [device] [tier] [seed]");
const OUT = path.resolve(outDir);
fs.mkdirSync(`${OUT}/render`, { recursive: true });

/* ───────────── server: published files + engine modules (TS → JS on the fly) ───────────── */
const tsCache = new Map();
const PAGE = `<!doctype html><html><body style="margin:0;background:#111"><canvas id="stage" width="1800" height="2250" style="width:600px;height:750px"></canvas>
<script type="module">
import * as E from "/engine/index.ts";
window.E = E;
window.ready = fetch("/manifest.json").then((r) => r.json()).then((m) => { window.MAN = m; });
</script></body></html>`;
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  try {
    if (u === "/") return res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
    if (u === "/manifest.json") return res.writeHead(200, { "content-type": "application/json" }).end(fs.readFileSync(`${OUT}/manifest.v71.json`));
    if (u.startsWith("/engine/")) {
      const f = path.join(ENGINE, u.slice("/engine/".length));
      if (!f.startsWith(ENGINE)) throw new Error("outside");
      let js = tsCache.get(f);
      if (!js) {
        js = ts.transpileModule(fs.readFileSync(f, "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false } }).outputText;
        tsCache.set(f, js);
      }
      return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
    }
    const f = path.join(OUT, "public", u);
    if (!f.startsWith(path.join(OUT, "public")) || !fs.existsSync(f)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": f.endsWith(".webp") ? "image/webp" : "application/octet-stream", "cache-control": "no-store" }).end(fs.readFileSync(f));
  } catch (e) {
    res.writeHead(500).end(String(e));
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ deviceScaleFactor: 1 });
const page = await ctx.newPage();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));
page.on("console", (m) => m.type() === "error" && pageErrors.push(m.text()));
await page.goto(`${base}/`);
await page.evaluate(() => window.ready);

/* ───────────── render check ───────────── */
if (mode === "render" || mode === "both") {
  const plans = JSON.parse(fs.readFileSync(`${OUT}/engine/plans.json`, "utf8"));
  const t0 = Date.now();
  for (const p of plans) {
    const png = await page.evaluate(async (plan) => {
      const c = document.createElement("canvas");
      c.width = plan.canvas.w;
      c.height = plan.canvas.h;
      const g = c.getContext("2d");
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = "high";
      for (const l of plan.layers) {
        const bmp = await createImageBitmap(await (await fetch(l.src)).blob());
        const t = l.transform ?? [1, 0, 0, 1, 0, 0];
        g.setTransform(t[0], t[1], t[2], t[3], t[4], t[5]);
        g.drawImage(bmp, l.box.x, l.box.y, l.box.w, l.box.h);
        bmp.close();
      }
      return c.toDataURL("image/png");
    }, p);
    fs.writeFileSync(`${OUT}/render/${p.id.replaceAll("/", "__").replaceAll(":", "=").replaceAll("#", "")}.png`, Buffer.from(png.split(",")[1], "base64"));
  }
  console.log(`render: ${plans.length} plans drawn in ${((Date.now() - t0) / 1000).toFixed(1)} s, page errors ${pageErrors.length}`);
}

/* ───────────── browser soak ───────────── */
if (mode === "soak" || mode === "both") {
  const steps = Number(stepsArg);
  const cdp = await page.context().newCDPSession(page);
  const bcdp = await browser.newBrowserCDPSession();
  await cdp.send("HeapProfiler.enable");
  const rss = async () => {
    const out = { renderer: 0, gpu: 0, browser: 0, other: 0 };
    for (const x of (await bcdp.send("SystemInfo.getProcessInfo")).processInfo) {
      let kb = 0;
      try {
        kb = Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${x.id}/status`, "utf8"))?.[1] ?? 0);
      } catch {
        /* exited */
      }
      out[x.type in out ? x.type : "other"] += kb / 1024;
    }
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, +v.toFixed(1)]));
  };
  await page.evaluate(
    ({ device, tier, seed }) => {
      const E = window.E;
      const man = window.MAN;
      const eng = E.createRasterEngine(man);
      eng.addRasterData({ parts: (man.derived ?? []).filter((d) => d.slot === "eyeColor" && d.over === "base").map((d) => ({ gender: d.gender, key: d.slot, value: d.value.toUpperCase(), view: d.view, layer: d.layer, src: d.src, box: d.box, qa: { status: "ok", failures: [] } })) });
      const res = E.urlResolver();
      let s = seed;
      const rand = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
      const pick = (a) => a[Math.floor(rand() * a.length)];
      const space = {};
      for (const g of ["m", "f"]) {
        const M = man.masters[g];
        const parts = man.parts.filter((p) => p.gender === g);
        const vals = (k) => [...new Set(parts.filter((p) => p.key === k).map((p) => p.value.split("~")[0]))];
        const variants = [...new Set(parts.filter((p) => p.key === "hair" && p.value.includes("~")).map((p) => p.value.split("~")[1]))];
        space[g] = {
          view: ["bust", "full"], build: [...new Set(Object.values(M.views.bust.bodies).map((b) => b.build))],
          skin: [...new Set(Object.values(M.heads).map((h) => h.tone))].map((id) => E.SKIN_TONES.find((t) => t.id === id).hex).sort((a, b) => Number(b === E.DEFAULTS[g].skin) - Number(a === E.DEFAULTS[g].skin)),
          hair: [...new Set([E.DEFAULTS[g].hair, ...vals("hair")])], hairColor: [E.DEFAULTS[g].hairColor, ...variants.map((id) => E.HAIR_COLORS.find((c) => c.id === id).hex)],
          beard: g === "m" ? ["stubble", "none", ...vals("beard")] : ["none"], top: ["tee", ...vals("top")], bottom: ["shorts", ...vals("bottom")], shoes: vals("shoes"),
          eyeColor: [E.DEFAULTS[g].eyeColor, ...(man.derived ?? []).filter((d) => d.gender === g).map((d) => d.value.toUpperCase())], acc: ["", "glasses", "watch", "glasses+watch"],
        };
        for (const k of ["top", "bottom", "shoes"])
          space[g][`${k}Color`] = [E.DEFAULTS[g][`${k}Color`], ...new Set(parts.filter((p) => p.key === k && p.value.includes("~")).map((p) => E.GARMENT_COLORS.find((c) => c.id === p.value.split("~")[1]).hex))];
      }
      const hasBody = (g, build, hex) => {
        const tone = E.SKIN_TONES.find((t) => t.hex === hex)?.id;
        return ["bust", "full"].every((v) => !!man.masters[g].views[v]?.bodies?.[`${build}~${tone}`]);
      };
      const state = { m: {}, f: {} };
      for (const g of ["m", "f"]) for (const [k, v] of Object.entries(space[g])) state[g][k] = v[0];
      state.m.build = state.f.build = "medium";
      let g = "m";
      const cfg = (g, st) => ({ ...E.DEFAULTS[g], skin: st.skin, build: st.build, hair: st.hair, hairColor: st.hairColor, beard: st.beard, top: st.top, bottom: st.bottom, shoes: st.shoes, eyeColor: st.eyeColor, topColor: st.topColor, bottomColor: st.bottomColor, shoesColor: st.shoesColor, accessories: st.acc ? st.acc.split("+") : [] });
      const live = { bitmaps: 0 };
      const cache = E.createDecodeCache(
        {
          decode: async (asset) => {
            const bmp = await createImageBitmap(await (await fetch(asset.uri)).blob());
            live.bitmaps++;
            return bmp;
          },
          release: (bmp) => {
            bmp.close();
            live.bitmaps--;
          },
        },
        { device },
      );
      const stage = document.getElementById("stage").getContext("2d");
      const keys = ["view", "build", "skin", "hair", "hairColor", "beard", "top", "topColor", "bottom", "bottomColor", "shoes", "shoesColor", "eyeColor", "acc", "gender"];
      const times = [];
      const errors = [];
      let missing = 0;
      let fallback = 0;
      let peakLook = 0;
      let overBudget = 0;
      let i = 0;
      window.soakStep = async (n) => {
        for (let k = 0; k < n; k++, i++) {
          const key = pick(keys);
          if (key === "gender") g = g === "m" ? "f" : "m";
          else if (key === "build") state[g].build = pick(space[g].build.filter((b) => hasBody(g, b, state[g].skin)));
          else if (key === "skin") state[g].skin = pick(space[g].skin.filter((t) => hasBody(g, state[g].build, t)));
          else state[g][key] = pick(space[g][key]);
          const t = performance.now();
          try {
            const view = state[g].view;
            const r = eng.composeRaster(cfg(g, state[g]), E.DEFAULTS[g], view);
            const plan = E.rasterRenderPlan(r, tier, res, man);
            cache.pin(plan.layers.map((l) => l.src));
            const bmps = await Promise.all(plan.layers.map((l) => cache.get(l.src, l.asset, l.decodedBytes)));
            // stage: the engine framing of the view (4:5), drawn at device px; layer boxes are full-tier canvas px
            const [fx, fy, fw] = eng.rasterFrame(view, g).split(" ").map(Number);
            const sc = 1800 / fw;
            stage.setTransform(1, 0, 0, 1, 0, 0);
            stage.clearRect(0, 0, 1800, 2250);
            plan.layers.forEach((l, j) => {
              const T = l.transform ?? [1, 0, 0, 1, 0, 0];
              // stage ∘ T: canvas px → device px, then the layer's own affine
              stage.setTransform(sc * T[0], sc * T[1], sc * T[2], sc * T[3], sc * (T[4] - fx), sc * (T[5] - fy));
              if (bmps[j].width !== Math.round(l.box.w * (tier === "md" ? 0.75 : 1)) || bmps[j].height !== Math.round(l.box.h * (tier === "md" ? 0.75 : 1))) errors.push(`${l.src}: bitmap ${bmps[j].width}x${bmps[j].height} vs box`);
              stage.drawImage(bmps[j], l.box.x, l.box.y, l.box.w, l.box.h);
            });
            stage.getImageData(900, 1000, 1, 1); // force the draw to complete before timing
            times.push(performance.now() - t);
            peakLook = Math.max(peakLook, plan.decodedBytes);
            if (plan.decodedBytes > E.LOOK_DECODED_BUDGET[view][tier]) overBudget++;
            if (r.missing.length) missing++;
            if (!r.v5?.active) fallback++;
          } catch (e) {
            errors.push(`step ${i}: ${e.message}`);
          }
        }
        const st = cache.stats();
        return { step: i, cacheMB: +(st.bytes / 1e6).toFixed(2), peakMB: +(st.peakBytes / 1e6).toFixed(2), decodes: st.decodes, evictions: st.evictions, liveBitmaps: live.bitmaps, entries: st.entries };
      };
      window.soakSummary = () => {
        const q = (p) => [...times].sort((a, b) => a - b)[Math.min(times.length - 1, Math.floor(times.length * p))];
        return { errors: errors.length, errorSamples: errors.slice(0, 10), missing, fallback, peakLookMB: +(peakLook / 1e6).toFixed(2), overBudget, msPerChange: { p50: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), max: +Math.max(...times).toFixed(2) } };
      };
    },
    { device, tier, seed: Number(seedArg) },
  );
  const samples = [];
  const t0 = Date.now();
  for (let done = 0; done < steps; ) {
    const n = Math.min(25, steps - done);
    const st = await page.evaluate((n) => window.soakStep(n), n);
    done += n;
    await cdp.send("HeapProfiler.collectGarbage");
    const heap = await cdp.send("Runtime.getHeapUsage");
    samples.push({ ...st, heapMB: +(heap.usedSize / 1e6).toFixed(2), ...(await rss()) });
    if (process.env.SOAK_PROGRESS) console.error(JSON.stringify(samples.at(-1)));
  }
  const summary = await page.evaluate(() => window.soakSummary());
  const half = samples.slice(Math.floor(samples.length / 2));
  const slope = (k) => {
    const xs = half.map((s) => s.step);
    const ys = half.map((s) => s[k]);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    return +((xs.reduce((a, x, j) => a + (x - mx) * (ys[j] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0)) * 100).toFixed(2);
  };
  const max = (k) => Math.max(...samples.map((s) => s[k]));
  const out = { device, tier, steps, seconds: (Date.now() - t0) / 1000, ...summary, pageErrors, rendererRssMaxMB: max("renderer"), gpuRssMaxMB: max("gpu"), heapMaxMB: max("heapMB"), cachePeakMB: samples.at(-1).peakMB, liveBitmapsMax: max("liveBitmaps"), slopesPer100: { renderer: slope("renderer"), gpu: slope("gpu"), heapMB: slope("heapMB") }, first: samples[0], last: samples.at(-1), samples };
  fs.writeFileSync(`${OUT}/render/soak_${device}_${tier}.json`, JSON.stringify(out, null, 1));
  const { samples: _s, ...brief } = out;
  console.log("soak:", JSON.stringify(brief));
}
await browser.close();
server.close();
