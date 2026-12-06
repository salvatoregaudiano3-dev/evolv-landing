// Long-session memory probe for the avatar studio (iPhone 15 emulation, Chromium headless, raw CDP: see
// tests/avatar-cdp.mjs for why not Playwright).
// Usage: node tests/avatar-soak.mjs <baseUrl> <scenario> [mode=public|dev] [actions=1000] [sampleEvery=10] [seed=1]
//   scenario: options    — consecutive male option changes (same 7 steps as tests/avatar-memory.mjs)
//             categories — repeated category (tab) switching
//             gender     — repeated Male/Female switching (+ one category of the new base)
//             camera     — repeated Face/Bust camera switching
//             mixed      — seeded random mix: 50% options, 25% tabs, 10% gender, 10% Randomize, 5% camera
// Every `sampleEvery` actions, after a forced GC: JS heap, DOM nodes, studio nodes, <img> count, renderer RSS.
// At start and end: a Chrome memory-infra dump (detailed) of the renderer — cc/image_memory, discardable,
// blink_gc, v8, partition_alloc, malloc, Blink object counts — so growth can be attributed.
// "stable" = least-squares slope of renderer RSS over the second half of the run below +0.5 MB per 100 actions.
// SOAK_SAMPLES=1 prints every sample; SOAK_PROGRESS=1 streams them to stderr.
// Desktop-class CPU in a container: NOT an iPhone/Safari measurement.
import { launch } from "./avatar-cdp.mjs";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const scenario = process.argv[3] ?? "options";
const mode = process.argv[4] ?? "public";
const N = Number(process.argv[5] ?? 1000);
const EVERY = Number(process.argv[6] ?? 10);
let seed = Number(process.argv[7] ?? 1);
const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (a) => a[Math.floor(rand() * a.length)];
if (!["options", "categories", "gender", "camera", "mixed"].includes(scenario)) throw new Error(`unknown scenario ${scenario}`);

const STUDIO = `document.querySelector('[data-testid="avatar-studio"]')`;
const layer = (id) => `(${STUDIO}?.querySelector('.card svg image[data-layer="${id}"]')?.getAttribute("href") ?? "")`;
const STEPS = [
  ["Top", "Tech zip hoodie", `${layer("top")}.endsWith("top_hoodie.webp")`],
  ["Top", "Training tank", `${layer("base")}.endsWith("bust_base_tank.webp")`],
  ["Top", "Performance tee", `${layer("top")} === "" && ${layer("base")}.endsWith("bust_base.webp")`],
  ["Hair", "Slick back", `${layer("hairFront")}.endsWith("hair_slick.webp")`],
  ["Hair", "Textured crop", `${layer("hairFront")} === ""`],
  ["Beard", "Short boxed", `${layer("beard")}.endsWith("beard_short.webp")`],
  ["Beard", "Stubble", `${layer("beard")} === ""`],
];
const byText = (sel, text) => `[...${STUDIO}.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim() === ${JSON.stringify(text)})`;
const tile = (label) => `[...${STUDIO}.querySelectorAll('[role="tabpanel"]:not([hidden]) button[aria-label]')].find((e) => e.getAttribute("aria-label") === ${JSON.stringify(label)})`;

const c = await launch();
await c.goto(`${base}/?studio=${mode === "dev" ? "dev" : "public"}`);
await c.waitFor(`!document.querySelector('[data-testid="intro"]')`, 15000);
await c.evaluate(`document.getElementById("avatar").scrollIntoView({ block: "start" })`);
if (!(await c.waitFor(`${layer("base")} !== ""`, 15000))) throw new Error("stage never drew");
await c.sleep(2500);
if (!(await c.findPagePid())) throw new Error("page renderer not found");
// thumbnail churn: how many <img> elements the studio creates, and how many src assignments it makes
await c.evaluate(`(() => {
  window.__imgCreated = 0;
  window.__srcSet = 0;
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === "attributes") { if (m.target.tagName === "IMG") window.__srcSet++; continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) window.__imgCreated += (n.tagName === "IMG" ? 1 : 0) + n.querySelectorAll("img").length;
    }
  }).observe(${STUDIO}, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] });
})()`);

const sample = async (i, ms) => {
  await c.gc();
  const m = await c.metrics();
  const dom = await c.evaluate(`(() => { const s = ${STUDIO}; return { studioNodes: s.querySelectorAll("*").length, imgs: s.querySelectorAll("img").length, imgsCreated: window.__imgCreated, srcSets: window.__srcSet }; })()`);
  return { actions: i, heapMB: +(m.JSHeapUsedSize / 2 ** 20).toFixed(1), nodes: m.Nodes, ...dom, rssMB: await c.rssMB(), medianMs: ms };
};

// ── actions ──
let gender = "m";
let tab = "";
let missed = 0;
const tabs = () => c.evaluate(`[...${STUDIO}.querySelectorAll('[role="tab"]')].map((e) => e.textContent.trim())`);
const openTab = async (t) => {
  await c.click(byText('[role="tab"]', t));
  tab = t;
  if (!(await c.waitFor(`[...document.querySelectorAll('[role="tabpanel"]')].some((e) => !e.hidden && e.getAttribute("aria-label") === ${JSON.stringify(`${t} options`)})`, 5000))) missed++;
};
const toGender = async (gw) => {
  await c.click(byText('[role="radio"]', gw === "m" ? "Male" : "Female"));
  gender = gw;
  tab = "";
  if (!(await c.waitFor(`${layer("base")}.includes("/raster/${gw}/")`, 8000))) missed++;
};
let stepIx = 0;
const optionStep = async ([t, name, test]) => {
  if (gender !== "m") await toGender("m");
  if (t !== tab) await openTab(t);
  await c.click(tile(name));
  if (!(await c.waitFor(test, 8000))) missed++;
};
const counts = {};
const act = async (i) => {
  let kind;
  if (scenario === "options") {
    kind = "option";
    await optionStep(STEPS[stepIx++ % STEPS.length]);
  } else if (scenario === "categories") {
    kind = "tab";
    const ts = await tabs();
    const others = ts.filter((x) => x !== tab);
    await openTab(others[i % others.length] ?? ts[0]);
  } else if (scenario === "camera") {
    kind = "camera";
    await c.click(byText('[role="radio"]', i % 2 ? "Face" : "Bust"));
    await c.sleep(1000);
  } else if (scenario === "gender") {
    // switch base, then browse one category of it (rotating), as a user comparing both bases would
    kind = "gender";
    await toGender(gender === "m" ? "f" : "m");
    const ts = await tabs();
    if (ts.length) await openTab(ts[Math.floor(i / 2) % ts.length]);
  } else {
    const r = rand();
    if (r < 0.5) {
      kind = "option";
      await optionStep(pick(STEPS));
    } else if (r < 0.75) {
      kind = "tab";
      const ts = await tabs();
      if (ts.length) await openTab(pick(ts));
      else counts.tabUnavailable = (counts.tabUnavailable ?? 0) + 1;
    } else if (r < 0.85) {
      kind = "gender";
      await toGender(gender === "m" ? "f" : "m");
    } else if (r < 0.95) {
      kind = "randomize";
      await c.click(byText("button", "Randomize"));
      await c.sleep(150);
    } else {
      kind = "camera";
      await c.click(byText('[role="radio"]', pick(["Face", "Bust"])));
      await c.sleep(150);
    }
  }
  counts[kind] = (counts[kind] ?? 0) + 1;
};

const t0 = Date.now();
await c.gc();
const infraStart = await c.memoryInfra();
const samples = [await sample(0, null)];
let lat = [];
for (let i = 1; i <= N; i++) {
  const t = Date.now();
  await act(i);
  lat.push(Date.now() - t);
  if (i % EVERY === 0 || i === N) {
    lat.sort((a, b) => a - b);
    samples.push(await sample(i, lat[lat.length >> 1]));
    lat = [];
    if (process.env.SOAK_PROGRESS) console.error(JSON.stringify(samples.at(-1)));
  }
}
// let thumbnail queues and idle work drain, then the final dump
await c.sleep(3000);
await c.gc();
const infraEnd = await c.memoryInfra();
if (process.env.SOAK_CC_DETAIL) {
  // every decoded-image entry of the page's renderer (cc/image_memory/.../at_raster/image_<n>_id_<paint image id>)
  const rows = [];
  for (const e of await c.traceDump()) {
    if (e.ph !== "v" || e.pid !== c.pagePid()) continue;
    for (const [n, v] of Object.entries(e.args?.dumps?.allocators ?? {}))
      if (/\/image_\d+_id_-?\d+$/.test(n)) rows.push([n.replace(/^.*\/(image_)/, "$1"), Object.fromEntries(Object.entries(v.attrs ?? {}).map(([k, a]) => [k, a.units === "bytes" ? +(parseInt(a.value, 16) / 1048576).toFixed(2) : a.value]))]);
  }
  console.error(JSON.stringify(rows));
}

const slope = (pts, key) => {
  const n = pts.length;
  if (n < 2) return 0;
  const mx = pts.reduce((a, s) => a + s.actions, 0) / n;
  const my = pts.reduce((a, s) => a + s[key], 0) / n;
  const num = pts.reduce((a, s) => a + (s.actions - mx) * (s[key] - my), 0);
  const den = pts.reduce((a, s) => a + (s.actions - mx) ** 2, 0);
  return +((num / den) * 100).toFixed(2);
};
const half = samples.filter((s) => s.actions >= N / 2);
const first = samples[1] ?? samples[0];
const last = samples.at(-1);
const summary = {
  scenario,
  mode,
  actions: N,
  counts,
  minutes: +((Date.now() - t0) / 60000).toFixed(1),
  waitsMissed: missed,
  pageErrors: c.errors.length,
  start: samples[0],
  afterFirst: first,
  end: last,
  peakRssMB: Math.max(...samples.map((s) => s.rssMB)),
  driftAfterFirstSample: { heapMB: +(last.heapMB - first.heapMB).toFixed(1), nodes: last.nodes - first.nodes, rssMB: +(last.rssMB - first.rssMB).toFixed(1) },
  slopePer100SecondHalf: { rssMB: slope(half, "rssMB"), heapMB: slope(half, "heapMB"), nodes: slope(half, "nodes") },
  memoryInfra: { start: infraStart, end: infraEnd },
};
summary.stable = summary.slopePer100SecondHalf.rssMB < 0.5;
console.log(JSON.stringify(process.env.SOAK_SAMPLES ? { ...summary, samples } : summary, null, 1));
c.close();
process.exit(0);
