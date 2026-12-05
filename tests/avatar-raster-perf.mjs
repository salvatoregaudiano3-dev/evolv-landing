// Illustrated (raster) avatar performance probe: headless Chromium, iPhone 15 emulation.
// Usage: node tests/avatar-raster-perf.mjs <baseUrl> [cpuThrottle] [runs]
// Desktop-class CPU in a container, optionally throttled via CDP: NOT an iPhone/Safari measurement.
// Reports, per run:
// - images fetched before any interaction (count, transfer KB);
// - option swap latency: click → the new layer set is in the DOM and two frames have painted;
// - long frames during a scripted session (option swaps, gender swap, tab switches with camera moves);
// - renderer memory: RSS of Chromium's renderer processes (Linux /proc), after load and after the session.
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const base = process.argv[2] ?? "http://localhost:3000";
const throttle = Number(process.argv[3] ?? 4);
const runs = Number(process.argv[4] ?? 3);

const rendererRssMB = () => {
  // sum VmRSS of every renderer process (one browser per run, closed between runs)
  const out = execSync("ps -eo rss,args | grep -- '--type=renderer' | grep -v grep || true").toString();
  return +(out.split("\n").filter(Boolean).reduce((a, l) => a + Number(l.trim().split(/\s+/)[0]), 0) / 1024).toFixed(1);
};

async function run() {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices["iPhone 15"] });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await p.goto(base, { waitUntil: "networkidle" });
  await p.waitForSelector('[data-testid="intro"]', { state: "detached", timeout: 15000 }).catch(() => {});
  await p.locator("#avatar").scrollIntoViewIfNeeded();
  await p.waitForTimeout(2500);
  const r = { throttle };
  const imgs = await p.evaluate(() => performance.getEntriesByType("resource").filter((e) => e.name.includes("/avatar/raster/")));
  r.rasterImagesOnLoad = imgs.length;
  r.rasterKBOnLoad = +(imgs.reduce((a, e) => a + (e.transferSize || e.encodedBodySize || 0), 0) / 1024).toFixed(1);
  r.rendererRssAfterLoadMB = rendererRssMB();
  if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });

  // frame recorder for the whole session
  await p.evaluate(() => {
    window.__frames = [];
    let last = performance.now();
    const f = (t) => {
      window.__frames.push(t - last);
      last = t;
      if (!window.__stop) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  const pick = async (tab, name) => {
    await p.getByRole("tab", { name: tab }).click();
    await p.getByRole("button", { name, exact: true }).click();
  };
  // tap → wait until the base/top layers match the expectation → two frames
  // timed from the tap (pointerdown), as a finger would: Playwright's click sends the real pointer sequence
  const swap = async (tab, name, test) => {
    await p.getByRole("tab", { name: tab }).click();
    const btn = p.getByRole("button", { name, exact: true });
    await btn.scrollIntoViewIfNeeded();
    await btn.evaluate((el) => el.addEventListener("pointerdown", () => (window.__t = performance.now()), { once: true, capture: true }));
    await btn.click();
    await p.waitForFunction(test, null, { timeout: 10000 });
    return p.evaluate(
      () =>
        new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res(+(performance.now() - window.__t).toFixed(1))))),
    );
  };
  const href = (layer) => `[...document.querySelectorAll('[data-testid="avatar-studio"] .card svg image[data-layer="${layer}"]')].map((i) => i.getAttribute('href')).join()`;
  const lat = {};
  lat.tank = await swap("Top", "Training tank", `${href("base")}.endsWith("bust_base_tank.webp")`);
  lat.hoodie = await swap("Top", "Tech zip hoodie", `${href("top")}.endsWith("top_hoodie.webp")`);
  lat.tee = await swap("Top", "Performance tee", `${href("top")} === ""`);
  lat.slick = await swap("Hair", "Slick back", `${href("hairFront")}.endsWith("hair_slick.webp")`);
  lat.beard = await swap("Beard", "Short boxed", `${href("beard")}.endsWith("beard_short.webp")`);
  r.swapToPaintMs = lat;
  // the rest of the session: tab switches with camera moves, gender swap, female tank
  for (const tab of ["Face", "Body", "Hair", "Top", "Face"]) {
    if (!(await p.getByRole("tab", { name: tab }).count())) continue; // the public studio has no vector-only tabs
    await p.getByRole("tab", { name: tab }).click();
    await p.waitForTimeout(500);
  }
  await p.getByRole("radio", { name: "Female", exact: true }).click();
  await p.waitForTimeout(600);
  // the female tank (Sports bra) is only offered where it is available: the public studio hides QA-flagged parts
  if (await p.getByRole("tab", { name: "Top" }).count()) {
    await p.getByRole("tab", { name: "Top" }).click();
    for (const n of ["Sports bra", "Training tank"])
      if (await p.getByRole("button", { name: n, exact: true }).count()) {
        r.swapToPaintMs.femaleTank = await swap("Top", n, `${href("base")}.endsWith("f/bust_base_tank.webp")`);
        await pick("Top", "Performance tee");
        await p.waitForTimeout(400);
        break;
      }
  }
  await p.getByRole("radio", { name: "Male", exact: true }).click();
  await p.waitForTimeout(600);
  for (const tab of ["Face", "Body", "Face"]) {
    if (!(await p.getByRole("tab", { name: tab }).count())) continue;
    await p.getByRole("tab", { name: tab }).click();
    await p.waitForTimeout(500);
  }
  const fr = await p.evaluate(() => ((window.__stop = true), window.__frames.slice(1)));
  const sorted = [...fr].sort((a, b) => a - b);
  r.session = {
    frames: fr.length,
    p95FrameMs: +sorted[Math.floor(sorted.length * 0.95)].toFixed(1),
    worstFrameMs: +sorted.at(-1).toFixed(1),
    framesOver50ms: fr.filter((d) => d > 50).length,
    framesOver100ms: fr.filter((d) => d > 100).length,
  };
  const all = await p.evaluate(() => performance.getEntriesByType("resource").filter((e) => e.name.includes("/avatar/raster/")).length);
  r.rasterImagesAfterSession = all;
  r.rendererRssAfterSessionMB = rendererRssMB();
  await b.close();
  return r;
}

const results = [];
for (let i = 0; i < runs; i++) results.push(await run());
console.log(JSON.stringify(results, null, 1));
