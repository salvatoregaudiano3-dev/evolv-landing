// Memory stability probe: N consecutive option changes in the illustrated studio (iPhone 15 emulation).
// Usage: node tests/avatar-memory.mjs <baseUrl> [changes=120] [reduced]   (reduced: prefers-reduced-motion)
// Every change waits until the stage shows the expected layer set (decode-gated swap), so each one is a
// complete swap, not a click storm. Every 10 changes, after a forced GC: JS heap, DOM nodes, renderer RSS.
// Desktop-class CPU in a container: NOT an iPhone/Safari measurement.
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const base = process.argv[2] ?? "http://localhost:3000";
const N = Number(process.argv[3] ?? 120);
const reduced = process.argv[4] === "reduced";

const rssMB = () => {
  const out = execSync("ps -eo rss,args | grep -- '--type=renderer' | grep -v grep || true").toString();
  return +(out.split("\n").filter(Boolean).reduce((a, l) => a + Number(l.trim().split(/\s+/)[0]), 0) / 1024).toFixed(1);
};
const layer = (id) => `(document.querySelector('[data-testid="avatar-studio"] .card svg image[data-layer="${id}"]')?.getAttribute("href") ?? "")`;
// male options that exist in every build: [tab, button, condition once the stage has swapped]
const STEPS = [
  ["Top", "Tech zip hoodie", `${layer("top")}.endsWith("top_hoodie.webp")`],
  ["Top", "Training tank", `${layer("base")}.endsWith("bust_base_tank.webp")`],
  ["Top", "Performance tee", `${layer("top")} === "" && ${layer("base")}.endsWith("bust_base.webp")`],
  ["Hair", "Slick back", `${layer("hairFront")}.endsWith("hair_slick.webp")`],
  ["Hair", "Textured crop", `${layer("hairFront")} === ""`],
  ["Beard", "Short boxed", `${layer("beard")}.endsWith("beard_short.webp")`],
  ["Beard", "Stubble", `${layer("beard")} === ""`],
];

const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["iPhone 15"], ...(reduced ? { reducedMotion: "reduce" } : {}) });
const p = await ctx.newPage();
const cdp = await ctx.newCDPSession(p);
await cdp.send("Performance.enable");
await p.goto(base, { waitUntil: "networkidle" });
await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 15000 }).catch(() => {});
await p.locator("#avatar").scrollIntoViewIfNeeded();
await p.waitForTimeout(2000);
const sample = async (i, ms) => {
  await cdp.send("HeapProfiler.collectGarbage");
  const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
  return { changes: i, heapMB: +(m.JSHeapUsedSize / 2 ** 20).toFixed(1), nodes: m.Nodes, studioNodes: await p.locator('[data-testid="avatar-studio"]').evaluate((e) => e.querySelectorAll("*").length), rssMB: rssMB(), swapMs: ms };
};
const samples = [await sample(0, null)];
let tab = "";
let failed = 0;
let lat = [];
for (let i = 1; i <= N; i++) {
  const [t, name, test] = STEPS[(i - 1) % STEPS.length];
  if (t !== tab) {
    await p.getByRole("tab", { name: t }).click();
    tab = t;
  }
  const t0 = Date.now();
  await p.getByRole("button", { name, exact: true }).click();
  await p.waitForFunction(test, null, { timeout: 8000 }).catch(() => failed++);
  lat.push(Date.now() - t0);
  if (i % 10 === 0) {
    lat.sort((a, c) => a - c);
    samples.push(await sample(i, lat[lat.length >> 1]));
    lat = [];
  }
}
const first = samples[1];
const last = samples.at(-1);
console.log(
  JSON.stringify(
    {
      changes: N,
      swapsNotReached: failed,
      samples,
      driftAfterFirst10: { heapMB: +(last.heapMB - first.heapMB).toFixed(1), nodes: last.nodes - first.nodes, rssMB: +(last.rssMB - first.rssMB).toFixed(1) },
      peakRssMB: Math.max(...samples.map((s) => s.rssMB)),
    },
    null,
    1,
  ),
);
await b.close();
